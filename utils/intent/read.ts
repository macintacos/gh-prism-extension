import type { FilesRoute } from "../github/files-route";
import {
  addedFileText,
  type HeadLineSpan,
  hunkHeadSpan,
  hunkLineCounts,
  type LineCounts,
  type PrFileDiff,
  type PrHunk,
  parsePrHunks,
} from "../github/pr-diff";
import type { PrDataClient } from "../github/pr-port";
import { type DiffPin, type DiffRef, isPrHeadSha, type PrRef } from "../github/pr-ref";
import type { PrDataProblem, PrFileContentResult, PrFilesResult } from "../github/pr-source";
import { commentLineCounts, type DocVerdict, docHunkVerdicts } from "../hunk-rules/doc-intent";
import { markerVerdict, patchMarkerVerdict } from "../hunk-rules/generated";
import { headFromOutline, type ScannedHead, scanHeadText } from "../hunk-rules/head-scan";
import { inlineTestHunkVerdicts, inlineTestRuleApplies } from "../hunk-rules/inline-tests";
import { classify, SECTIONS, type SectionKey } from "../sections";
import type { HeadOutline } from "../structural/outline";
import type { FileIntentStore, IntentCache, LandedIntent } from "./cache";
import { sectionOf, sum } from "./landing";

/**
 * The most files `readIntent` places at once, and so the most heads it reads at once. Head reads
 * are network-bound: 56 at once took 0.45 s where six at a time took 2.7–3.3 s, and none of 280
 * reads at that width was rate-limited, so 24 stays well inside what GitHub served (EXC-1964).
 */
export const HEAD_READS_AT_ONCE = 24;

/** Why the view keeps path-only sections. */
export type PathOnlyReason = PrDataProblem | "commit-filtered";
/**
 * The sections a rule can claim a file or hunk for, whatever its path says. Generated claims only
 * whole files.
 */
export type IntentSection = Extract<SectionKey, "docs" | "tests" | "generated">;

/** One section's part of a file whose hunks span several sections. */
export interface SectionShare {
  readonly section: SectionKey;
  /** The head-file lines of each hunk placed here, in diff order; `undefined` for a hunk with none. */
  readonly hunks: readonly (HeadLineSpan | undefined)[];
  /** Lines the hunks placed here add and remove. */
  readonly lines: LineCounts;
}

/** A file's whole-diff line counts, or `"binary"` for a binary file such as an image. */
export type FileLines = LineCounts | "binary";

/** How far `readIntent` has got: `checked` of the diff's `total` files placed. */
export interface IntentProgress {
  readonly checked: number;
  readonly total: number;
}

/** Where intent moves one file: whole to a rule section, or across sections hunk by hunk. */
export type Placement =
  | { readonly kind: "whole"; readonly section: IntentSection }
  | { readonly kind: "split"; readonly shares: readonly SectionShare[] };

/** Where the changed files land, or why the view keeps path-only sections. */
export type IntentResult =
  | {
      ok: true;
      /** Keyed by path; a file absent here keeps its path section. Split shares are in `SECTIONS` order. */
      placements: ReadonlyMap<string, Placement>;
      /** Every file in the PR's diff, keyed by path. */
      lines: ReadonlyMap<string, FileLines>;
      /**
       * Keyed by path: the file's comment lines, in its hunks that stay in its path section. A
       * file with none is absent.
       */
      commentLines: ReadonlyMap<string, LineCounts>;
    }
  | { ok: false; problem: PathOnlyReason };

const isDocs = (verdict: DocVerdict) => verdict === "docs";

/** Where `readIntent` reads a file's head and prefix, and, when given, its head's outline. */
type FileReads = Pick<PrDataClient, "filePrefix"> & {
  readonly fileContent: (path: string) => Promise<PrFileContentResult>;
  readonly headOutline?: (path: string) => Promise<HeadOutline | undefined>;
};

async function readHead(
  client: Pick<FileReads, "fileContent" | "headOutline">,
  file: PrFileDiff,
): Promise<ScannedHead | undefined> {
  const text = await headText(client, file);
  if (text === undefined) return undefined;
  if (client.headOutline === undefined) return scanHeadText(file.path, text);

  const outline = await outlineOrNone(client.headOutline, file.path);
  return outline === undefined
    ? scanHeadText(file.path, text)
    : headFromOutline(file.path, text, outline);
}

/** `file`'s head text, read unless the file is added: an added file's patch holds all of it. */
async function headText(
  client: Pick<FileReads, "fileContent">,
  file: PrFileDiff,
): Promise<string | undefined> {
  const added =
    file.kind === "text" && file.status === "added" ? addedFileText(file.patch) : undefined;
  if (added !== undefined) return added;

  const content = await client.fileContent(file.path);
  return content.ok ? content.text : undefined;
}

/** `path`'s outline from `read`, or `undefined` when `read` throws or rejects. */
async function outlineOrNone(
  read: (path: string) => Promise<HeadOutline | undefined>,
  path: string,
): Promise<HeadOutline | undefined> {
  try {
    return await read(path);
  } catch {
    return undefined;
  }
}

const sumHunkLines = (hunks: readonly PrHunk[]): LineCounts => sum(hunks.map(hunkLineCounts));

/** Where one file lands, and the comment lines in its hunks that stay in its path section. */
export interface FileIntent {
  /** `undefined` keeps the file in its path section. */
  readonly placement: Placement | undefined;
  readonly commentLines: LineCounts;
}

const NO_LINES: LineCounts = { added: 0, removed: 0 };
const GENERATED: FileIntent = {
  placement: { kind: "whole", section: "generated" },
  commentLines: NO_LINES,
};

/** The complete lines of `file`'s prefix: a prefix read can cut its last line short. */
async function prefixLines(
  client: Pick<PrDataClient, "filePrefix">,
  file: PrFileDiff,
): Promise<string[] | undefined> {
  const prefix = await client.filePrefix(file.path);
  return prefix.ok ? prefix.text.split("\n").slice(0, -1) : undefined;
}

/**
 * `file`'s placement and comment lines; whole in Generated when the patch, the shared head, or one
 * prefix read (none after a failed head read) shows a generator's marker. The head is read only
 * when the patch can't settle every hunk as docs and a rule or a comment count needs it. A file
 * whose every hunk is docs moves whole to Docs & Comments; otherwise a hunk in a test block counts
 * as Tests even when it only edits a doc comment, and a file whose section keeps comment lines and
 * that keeps a code hunk outside its test blocks keeps its other docs hunks too, counting their
 * comment lines. A head read for any reason settles every unclaimed hunk's count, as it is the more
 * accurate scan; a hunk whose comment lines only the unread head could confirm counts none.
 */
async function fileIntent(client: FileReads, file: PrFileDiff): Promise<FileIntent> {
  const marker = patchMarkerVerdict(file);
  if (marker === "generated") return GENERATED;

  const patchVerdicts = docHunkVerdicts(file);
  const allDocs = patchVerdicts.every(isDocs); // also true for binary or renamed
  const hunks = hunksOf(file);
  const countsComments = keepsCommentLines(file.path);
  const patchCounts = countsComments ? hunks.map((hunk) => commentLineCounts(file.path, hunk)) : [];
  const needsHead =
    !allDocs &&
    (inlineTestRuleApplies(file) ||
      patchVerdicts.includes("needs-content") ||
      patchCounts.includes("needs-content"));
  const head = needsHead ? await readHead(client, file) : undefined;

  if (marker === "needs-content") {
    const lines = needsHead ? head?.lines : await prefixLines(client, file);
    if (lines && markerVerdict(file.path, lines) === "generated") return GENERATED;
  }

  if (allDocs) {
    return {
      placement: placementOf(
        file,
        patchVerdicts.map(() => "docs"),
      ),
      commentLines: NO_LINES,
    };
  }
  const sections =
    head === undefined ? patchSections(file.path, patchVerdicts) : headSections(file, head);
  const placement = placementOf(file, sections);
  if (!countsComments) return { placement, commentLines: NO_LINES };
  const counts = hunks.map((hunk, i) => {
    if (sections[i] !== undefined) return NO_LINES;
    if (head !== undefined) return commentLineCounts(file.path, hunk, head);
    const count = patchCounts[i];
    return count === undefined || count === "needs-content" ? NO_LINES : count;
  });
  return { placement, commentLines: sum(counts) };
}

/**
 * Whether `path`'s section keeps the docs hunks beside its code, counting their comment lines
 * toward Docs & Comments.
 */
const keepsCommentLines = (path: string): boolean => {
  const section = classify(path);
  return section === "implementation" || section === "tests";
};

/**
 * Where a docs hunk goes in a file that doesn't move whole: its path section if
 * `keepsCommentLines`, else Docs & Comments.
 */
const docsHunkSection = (path: string): IntentSection | undefined =>
  keepsCommentLines(path) ? undefined : "docs";

const patchSections = (path: string, verdicts: readonly DocVerdict[]) =>
  verdicts.map((verdict) => (isDocs(verdict) ? docsHunkSection(path) : undefined));

function headSections(file: PrFileDiff, head: ScannedHead): (IntentSection | undefined)[] {
  const headVerdicts = docHunkVerdicts(file, head);
  if (headVerdicts.every(isDocs)) return headVerdicts.map(() => "docs");
  const inTests = inlineTestHunkVerdicts(file, head);
  const keepsCode = headVerdicts.some((verdict, i) => !inTests[i] && !isDocs(verdict));
  const docsSection = keepsCode ? docsHunkSection(file.path) : "docs";
  return headVerdicts.map((verdict, i) =>
    inTests[i] ? "tests" : isDocs(verdict) ? docsSection : undefined,
  );
}

const shareOf = (section: SectionKey, hunks: readonly PrHunk[]): SectionShare => ({
  section,
  hunks: hunks.map((hunk) => hunkHeadSpan(hunk)),
  lines: sumHunkLines(hunks),
});

const hunksOf = (file: PrFileDiff): PrHunk[] =>
  file.kind === "text" ? parsePrHunks(file.patch) : [];

const linesOf = (file: PrFileDiff): FileLines =>
  file.kind === "binary" ? "binary" : sumHunkLines(hunksOf(file));

/**
 * Once each unclaimed hunk takes the path section, a split when the hunks span two or more
 * sections; a whole move when every hunk is claimed by one rule section; otherwise nothing, so the
 * file keeps its path section.
 */
function placementOf(
  file: PrFileDiff,
  sections: readonly (IntentSection | undefined)[],
): Placement | undefined {
  const resolved = sections.map((section) => sectionOf(file.path, section));
  if (new Set(resolved).size > 1) {
    const hunks = hunksOf(file); // non-empty sections ⇒ a text file that wasn't renamed
    return {
      kind: "split",
      shares: SECTIONS.flatMap((key) => {
        const placed = hunks.filter((_, i) => resolved[i] === key);
        return placed.length > 0 ? [shareOf(key, placed)] : [];
      }),
    };
  }
  const [first] = sections;
  return first !== undefined && sections.every((section) => section === first)
    ? { kind: "whole", section: first }
    : undefined;
}

/** Maps `items` through `fn` with at most `limit` calls pending at once, keeping input order. */
async function mapAtMost<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  // Every worker pulls from this one iterator, so each item is taken exactly once.
  const queue = items.entries();
  const worker = async () => {
    for (const [i, item] of queue) results[i] = await fn(item);
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}

/**
 * Reads the PR's files and places each one's hunks. A file whose head can't be read keeps the hunks
 * its patch settles, and the rest stay in its path section; only a `files()` failure makes the
 * result not ok. Each file `known` holds by path lands as it says, unread. `onProgress` reports
 * once after `files()` succeeds, with the known files already checked, then once per other file as
 * it is placed. At most `HEAD_READS_AT_ONCE` files are placed at once.
 */
export async function readIntent(
  client: FileReads & { files(): Promise<PrFilesResult> },
  onProgress?: (progress: IntentProgress) => void,
  known: ReadonlyMap<string, FileIntent> = new Map(),
): Promise<IntentResult> {
  const listed = await client.files();
  if (!listed.ok) return listed;

  const total = listed.files.length;
  let checked = listed.files.filter((file) => known.has(file.path)).length;
  onProgress?.({ checked, total });
  const placeCounted = async (file: PrFileDiff) => {
    const intent = await fileIntent(client, file);
    checked += 1;
    onProgress?.({ checked, total });
    return intent;
  };
  const placed = await mapAtMost(listed.files, HEAD_READS_AT_ONCE, async (file) => ({
    path: file.path,
    ...(known.get(file.path) ?? (await placeCounted(file))),
  }));

  const placements = new Map<string, Placement>();
  const commentLines = new Map<string, LineCounts>();
  for (const { path, placement, commentLines: counts } of placed) {
    if (placement !== undefined) placements.set(path, placement);
    if (counts.added + counts.removed > 0) commentLines.set(path, counts);
  }

  const lines = new Map<string, FileLines>();
  for (const file of listed.files) lines.set(file.path, linesOf(file));
  return { ok: true, placements, lines, commentLines };
}

/** Where `intentFor` reads a diff, and where it keeps what it read. */
export interface IntentSources {
  readonly connect: (diff: DiffRef) => PrDataClient;
  readonly cache: IntentCache;
  /**
   * Each pull request's latest per-file results: a read that misses `cache` reuses each file whose
   * key this holds, reading only the rest. Unset, and on a commit, every file is placed afresh.
   */
  readonly files?: FileIntentStore;
  /**
   * What the page says pins `diff`: a revisit with the same pin lands from `cache` without reading
   * the diff.
   */
  readonly pinOf?: (diff: DiffRef) => DiffPin | undefined;
  /** Paths the page says GitHub marks generated: each lands whole in Generated, unread. */
  readonly generatedOf?: (diff: DiffRef) => ReadonlySet<string>;
  /**
   * A parse's outline of `path` at `headSha`, the revision the head text is read at; set only
   * while structural mode is on. A supplier with nothing to say for a file (no grammar, a refusal)
   * resolves `undefined`, never an empty outline, whose test blocks would replace the line scan's;
   * a throw or rejection counts as `undefined`. Unset, the head is line-scanned.
   */
  readonly headOutline?: (
    diff: DiffRef,
    headSha: string,
    path: string,
  ) => Promise<HeadOutline | undefined>;
}

/** Problems a later read of a file may not hit. */
const PASSING: ReadonlySet<PrDataProblem> = new Set(["rate-limited", "failed"]);

/** What one read's head and prefix reads showed about keeping what it placed, by path. */
interface ReadsSeen {
  /** Files a read failed for: the per-file store skips them. */
  readonly failed: Set<string>;
  /** Files a passing problem cut short: the read isn't cached whole. */
  readonly cutShort: Set<string>;
  /**
   * Files whose head's blob id doesn't start with the diff's head blob, so the head was read at
   * another commit than the diff describes: nothing from the read is kept.
   */
  readonly stale: Set<string>;
}

/** `client`'s head and prefix reads for `listed`, noting in `seen` what each answer showed. */
function watchedReads(
  client: Pick<PrDataClient, "fileContent" | "filePrefix">,
  listed: readonly PrFileDiff[],
  seen: ReadsSeen,
): Pick<FileReads, "fileContent" | "filePrefix"> {
  const headBlobs = new Map(listed.map(({ path, headBlob }) => [path, headBlob]));
  const noteFailure = (path: string, result: PrFileContentResult) => {
    if (result.ok) return;
    // Every read of a blob too large to send fails alike, so its placement holds.
    // ponytail: it shows no blob id, so a read at a stale head stores that head's failure; wrong
    // only if the file crossed the size cap between the heads.
    if (result.problem !== "too-large") seen.failed.add(path);
    if (PASSING.has(result.problem)) seen.cutShort.add(path);
  };

  return {
    async fileContent(path) {
      const head = await client.fileContent(path);
      noteFailure(path, head);
      const headBlob = headBlobs.get(path);
      if (head.ok && headBlob !== undefined && !head.blob.startsWith(headBlob))
        seen.stale.add(path);
      return head;
    },
    // ponytail: a prefix is too little of its file to check against the diff, so a prefix read at
    // a stale head, in a read with no whole head to show the staleness, files that head's marker
    // verdict under the diff's key. A pure rename or mode-only change, keyed with no head blob,
    // carries that verdict to later heads, where a main-branch merge can change its content while
    // its diff still changes no line. Either is wrong only if the generator marker in the leading
    // comment block changed between the two heads, outside the patch's first hunk; check the
    // prefix's lines against the patch's head-side lines where they overlap if that bites.
    async filePrefix(path) {
      const prefix = await client.filePrefix(path);
      noteFailure(path, prefix);
      return prefix;
    },
  };
}

/** How heads were read: `""` line-scanned, `"outline"` with an outline. Marks every cache key. */
type HeadReading = "" | "outline";

/** `value`'s JSON, hashed with SHA-256, in hex. */
async function hashOf(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * A key for `files` read at `headSha` with the page's `generated` flags and `reading`: a diff
 * whose head, patches, flags, or head reading change gets a new one.
 */
function diffKey(
  headSha: string,
  files: readonly PrFileDiff[],
  generated: ReadonlySet<string>,
  reading: HeadReading,
): Promise<string> {
  const parts = [headSha, files, [...generated].sort()];
  return hashOf(reading ? [...parts, reading] : parts);
}

/** The commit `diff` names by its full SHA; an abbreviated one may come to name another commit. */
const fullCommitSha = (diff: DiffRef): string | undefined =>
  diff.kind === "commit" && isPrHeadSha(diff.headSha) ? diff.headSha : undefined;

/**
 * A key for the commit `sha`, a full SHA, read with the page's `generated` flags and `reading`. The
 * flags go in because a commit's own page flags files that a pull request's page doesn't.
 */
const commitKey = (
  sha: string,
  generated: ReadonlySet<string>,
  reading: HeadReading,
): Promise<string> => hashOf([sha, [...generated].sort(), reading]);

/**
 * A key for `file`'s intent under `reading`. Its path, previous path, status, kind, patch, and
 * head blob all go in: the same patch can sit in another head once the merge base moves, and the
 * head decides comment scans and test blocks.
 */
const fileKey = (file: PrFileDiff, reading: HeadReading): Promise<string> =>
  hashOf([reading, file]);

/** One read's part of a pull request's per-file store. */
interface StoreSlice {
  /** What the store holds for each listed file, by path. */
  readonly known: ReadonlyMap<string, FileIntent>;
  /** Replaces the store's files with `result`'s intent for each listed file `keeps` accepts. */
  readonly keep: (result: LandedIntent, keeps: (file: PrFileDiff) => boolean) => Promise<void>;
}

/** A commit's part: its diff never changes, so its whole read's one cache entry covers it. */
const UNSTORED: StoreSlice = { known: new Map(), keep: () => Promise.resolve() };

const intentOf = (result: LandedIntent, path: string): FileIntent => ({
  placement: result.placements.get(path),
  commentLines: result.commentLines.get(path) ?? NO_LINES,
});

/** `listed`'s files in `pr`'s per-file store `files`, each under its key for `reading`. */
async function storeSlice(
  files: FileIntentStore,
  pr: PrRef,
  listed: readonly PrFileDiff[],
  reading: HeadReading,
): Promise<StoreSlice> {
  const keyed = await Promise.all(
    listed.map(async (file) => [file, await fileKey(file, reading)] as const),
  );
  const kept = await files.get(pr);

  const known = new Map<string, FileIntent>();
  for (const [{ path }, key] of keyed) {
    const intent = kept.get(key);
    if (intent) known.set(path, intent);
  }
  return {
    known,
    keep: (result, keeps) => {
      const keeping = keyed.filter(([file]) => keeps(file));
      return files.set(
        pr,
        new Map(keeping.map(([{ path }, key]) => [key, intentOf(result, path)])),
      );
    },
  };
}

const pinKey = ({ baseSha, headSha }: DiffPin, reading: HeadReading) =>
  `${baseSha}...${headSha}${reading && `#${reading}`}`;

/** Files `intent` under each key in turn: concurrent sets race on the cache's index. */
async function keepUnder(
  cache: IntentCache,
  intent: LandedIntent,
  keys: readonly (string | undefined)[],
): Promise<void> {
  for (const key of keys) if (key) await cache.set(key, intent);
}

/**
 * Where a diff's files land: from `cache` when it holds this very diff, else read and cached.
 * The diff and commit keys cover the page's generated flags, so a change in them reads the diff
 * again; every key marks a read made with `headOutline`, so outlined and line-scanned reads never
 * answer each other. The cache is checked first by the page's pin, or by a commit's full SHA, and a
 * hit there connects nothing. Such a commit's read is cached under that key alone. A read that a
 * file's passing problem cut short isn't cached whole. On a pull request, a read reuses each
 * file `files` holds and then stores every file the page doesn't flag generated whose diff names
 * its head blob, or that changes no line, and whose reads all succeeded but for a head too large
 * to send. A read that found a head whose blob id isn't the diff's caches nothing. A
 * commit-filtered route connects nothing; otherwise the client is closed when `signal` aborts.
 * Never rejects; once `signal` aborts it may never settle.
 */
export async function intentFor(
  route: FilesRoute,
  signal: AbortSignal,
  { connect, cache, files, pinOf, generatedOf, headOutline }: IntentSources,
  onProgress?: (progress: IntentProgress) => void,
): Promise<IntentResult> {
  if (route.commitFiltered) return { ok: false, problem: "commit-filtered" };

  const reading: HeadReading = headOutline === undefined ? "" : "outline";
  const pin = pinOf?.(route.diff);
  // No flags in the pin key: the pin and the flags come from the same route data, so a pinned
  // page always carries its flags.
  const pinned = pin && pinKey(pin, reading);

  // A pull request's flags wait for its pin to miss: parsing a large one's page data is slow.
  const flagsOf = () => generatedOf?.(route.diff) ?? new Set<string>();
  const sha = fullCommitSha(route.diff);
  const commitFlags = sha === undefined ? undefined : flagsOf();
  const fullShaKey = sha && commitFlags && (await commitKey(sha, commitFlags, reading));

  const earlyKey = fullShaKey ?? pinned;
  const early = earlyKey ? await cache.get(earlyKey) : undefined;
  if (early) return early;
  const generated = commitFlags ?? flagsOf();

  const client = connect(route.diff);
  // An already-aborted signal never fires "abort": the early lookup outlasted the visit.
  if (signal.aborted) client.close();
  else signal.addEventListener("abort", () => client.close(), { once: true });

  const listed = await client.files();
  if (!listed.ok) return listed;

  const key = fullShaKey ?? (await diffKey(listed.headSha, listed.files, generated, reading));
  // Only a pin naming the head these files were read at may file them.
  // ponytail: the worker keeps a PR's diff by head alone, so a retarget read while it is alive
  // files the old base's diff under the new pin; key the worker's diff by base too if that bites.
  const pinnedHere = pin?.headSha === listed.headSha ? pinned : undefined;
  const cached = await cache.get(key);
  if (cached) {
    void keepUnder(cache, cached, [pinnedHere]);
    return cached;
  }

  const store =
    route.diff.kind === "pr" && files
      ? await storeSlice(files, route.diff, listed.files, reading)
      : UNSTORED;
  const flagged = listed.files.filter(({ path }) => generated.has(path));
  const known = new Map([...store.known, ...flagged.map(({ path }) => [path, GENERATED] as const)]);

  const seen: ReadsSeen = { failed: new Set(), cutShort: new Set(), stale: new Set() };
  const result = await readIntent(
    {
      files: () => client.files(),
      ...watchedReads(client, listed.files, seen),
      ...(headOutline && {
        headOutline: (path: string) => headOutline(route.diff, listed.headSha, path),
      }),
    },
    onProgress,
    known,
  );
  if (!result.ok) return result;

  // One head from another commit shows the client's head isn't the diff's, so no file is trusted.
  if (seen.stale.size > 0) {
    console.warn(
      "gh-prism: read heads at another commit than the diff, so this read caches nothing",
    );
    return result;
  }
  // ponytail: a pinned diff is stored under both keys, doubling its slots and bytes; file the pin
  // as an alias of the diff key if the cache fills.
  if (seen.cutShort.size === 0) void keepUnder(cache, result, [key, pinnedHere]);
  void store.keep(
    result,
    (file) =>
      (file.headBlob !== undefined || changesNoLine(file)) &&
      !generated.has(file.path) &&
      !seen.failed.has(file.path),
  );
  return result;
}

/**
 * A pure rename or a mode-only change: its head holds the base's content, so its diff names no
 * head blob.
 */
const changesNoLine = (file: PrFileDiff): boolean =>
  file.status !== "added" &&
  file.status !== "deleted" &&
  file.headBlob === undefined &&
  file.kind === "text" &&
  file.patch === "";

/**
 * Reads where the changed files land, reporting its progress through `onProgress`. Returns the
 * result itself, not a promise, when it has already landed.
 */
export type PendingIntent = (
  onProgress: (progress: IntentProgress) => void,
) => IntentResult | Promise<IntentResult>;

/**
 * Starts `read` now and lets each view that follows it share that one read: a view joining
 * mid-read starts at the latest progress, and one joining after it lands gets the result itself.
 */
export function shareIntent(read: PendingIntent): PendingIntent {
  let latest: IntentProgress | undefined;
  let result: IntentResult | undefined;
  // ponytail: a dropped view's follower stays until the visit ends, updating detached nodes;
  // unfollow on the view's signal if remounts ever pile up.
  const followers = new Set<(progress: IntentProgress) => void>();

  const landing = Promise.resolve(
    read((progress) => {
      latest = progress;
      for (const follow of followers) follow(progress);
    }),
  ).then((landed) => (result = landed));

  return (onProgress) => {
    if (result) return result;
    if (latest) onProgress(latest);
    followers.add(onProgress);
    return landing;
  };
}
