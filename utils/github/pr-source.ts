import { PREFIX_BYTES } from "../hunk-rules/generated";
import { type CommitSizes, commitSizeCounter } from "./commit-sizes";
import { type PrFileDiff, parsePrDiff } from "./pr-diff";
import {
  type DiffHead,
  type DiffRef,
  type PrRef,
  prEmbeddedDataFromHtml,
  prHeadShaFromEmbeddedData,
} from "./pr-ref";

/**
 * Why a PR read failed.
 * - `no-access`: 401, 403 or 404 — signed out or no access; GitHub hides a private repo as 404.
 *   Prompt the user to sign in to GitHub, never for a token.
 * - `rate-limited`: 429, or 403 with `retry-after` or `x-ratelimit-remaining: 0`.
 * - `too-large`: the result exceeds Chrome's 64 MiB extension-message cap.
 * - `failed`: anything else — another status, a network error, an interstitial page, or the
 *   service worker stopping mid-request. Retrying may succeed.
 */
export type PrDataProblem = "no-access" | "rate-limited" | "too-large" | "failed";
/** A failed read, and which {@link PrDataProblem} the view reports. */
export type PrFailure = { ok: false; problem: PrDataProblem };
/** A PR's current head SHA, or why it couldn't be read. */
export type PrHeadResult = { ok: true; headSha: string } | PrFailure;
/** A diff's files, or why it couldn't be read. */
export type PrFilesResult = { ok: true; files: PrFileDiff[] } | PrFailure;
/** One head file's text, or why it couldn't be read. */
export type PrFileContentResult = { ok: true; text: string } | PrFailure;
/** A head file's text, and the git blob id of its bytes: what `git hash-object` prints for them. */
export interface HeadFile {
  readonly text: string;
  readonly blob: string;
}
/** One whole head file, or why it couldn't be read. */
export type PrHeadFileResult = ({ ok: true } & HeadFile) | PrFailure;
/** A PR's head SHA and the files of its diff at that head, or why either couldn't be read. */
export type PrHeadAndFilesResult = { ok: true; headSha: string; files: PrFileDiff[] } | PrFailure;
/** What each of a PR's commits changes, or why it couldn't be read. */
export type CommitSizesResult = { ok: true; sizes: CommitSizes } | PrFailure;

/**
 * Whether the page shows the repository public. It only picks the route a head read takes, never
 * authorizes one: a wrong `true` costs one read without cookies that answers 404.
 */
export interface PublicHint {
  readonly isPublic?: boolean;
}

/**
 * Reads a PR's data through github.com with the browser's session, and a public repository's head
 * files straight from raw.githubusercontent.com; aborting `signal` rejects with `AbortError`.
 * Callers validate `pr` and `path` first, as {@link servePrDataPort} does: URLs are built from them
 * with per-segment encoding only.
 */
export interface PrDataSource {
  /**
   * `pr`'s head SHA from its page, with the diff cached under that head; a first read fetches both
   * at once.
   */
  headAndFiles(pr: PrRef, signal: AbortSignal): Promise<PrHeadAndFilesResult>;
  files(pr: DiffHead, signal: AbortSignal): Promise<PrFilesResult>;
  /** A head file, decoded as `Response.text()` decodes, with the blob id of the bytes read. */
  content(pr: DiffHead & PublicHint, path: string, signal: AbortSignal): Promise<PrHeadFileResult>;
  /**
   * The start of a head file, at most `PREFIX_BYTES` decoded bytes, cached per path like `content`
   * but apart from it: a prefix never stands in for a whole body.
   */
  prefix(
    pr: DiffHead & PublicHint,
    path: string,
    signal: AbortSignal,
  ): Promise<PrFileContentResult>;
  /** What each of `pr`'s commits changes, counted as its `.patch` arrives; never cached. */
  commitSizes(pr: PrRef, signal: AbortSignal): Promise<CommitSizesResult>;
}

interface PrCacheEntry {
  headSha: string;
  files?: PrFileDiff[];
  contents: Map<string, HeadFile>;
  prefixes: Map<string, string>;
}

/** Where a read goes, whether it sends cookies, and the route a 404 there reads instead. */
interface Route {
  readonly url: string;
  readonly credentials: RequestCredentials;
  readonly onNotFound?: FinalRoute;
}

/** A route with no fallback of its own, so a read retries once at most. */
type FinalRoute = Route & { readonly onNotFound?: never };

const viaGitHub = (url: string): FinalRoute => ({ url, credentials: "include" });

/**
 * `body` decoded until `maxBytes` bytes arrive or it ends, then cancelled; a server that ignores
 * `Range` sends the whole file. A gzip 206 can fail at its cut tail: the text decoded before the
 * failure stands, and a body that fails before any text is `undefined`.
 */
async function readAtMost(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<string | undefined> {
  if (!body) return "";
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let received = 0;
  let failed = false;

  try {
    while (received < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const take = value.subarray(0, maxBytes - received);
      received += take.byteLength;
      text += decoder.decode(take, { stream: true });
    }
  } catch {
    failed = true;
  } finally {
    reader.cancel().catch(() => {});
  }

  text += decoder.decode();
  return failed && text === "" ? undefined : text;
}

function problemFor(response: Response): PrDataProblem {
  const { status, headers } = response;
  if (status === 429) return "rate-limited";
  if (
    status === 403 &&
    (headers.has("retry-after") || headers.get("x-ratelimit-remaining") === "0")
  )
    return "rate-limited";
  if (status === 401 || status === 403 || status === 404) return "no-access";
  return "failed";
}

/** A `failed` read of `url`, warned with `why`: `failed` alone never says what went wrong. */
function failedRead(url: string, why: unknown): PrFailure {
  console.warn(`gh-prism: couldn't read ${url}:`, why);
  return { ok: false, problem: "failed" };
}

/** The failure a non-OK `response` to `url` reads as. */
function failureFor(url: string, response: Response): PrFailure {
  const problem = problemFor(response);
  return problem === "failed" ? failedRead(url, response.status) : { ok: false, problem };
}

/** Counts `response`'s `.patch` as it arrives; anything else but an empty body is a failure. */
async function readCommitSizes(response: Response): Promise<{ ok: true; sizes: CommitSizes }> {
  const counter = commitSizeCounter();
  const decoder = new TextDecoder();
  const reader = response.body?.getReader();
  let received = 0;

  for (let chunk = await reader?.read(); chunk?.value; chunk = await reader?.read()) {
    received += chunk.value.byteLength;
    counter.push(decoder.decode(chunk.value, { stream: true }));
  }

  const sizes = counter.sizes();
  // A pull request of merges alone has an empty patch; an interstitial page has text but no commit.
  if (received > 0 && Object.keys(sizes).length === 0) throw new Error("not a patch");
  return { ok: true, sizes };
}

const readText = async (response: Response) => ({ ok: true as const, text: await response.text() });

/** The git blob id of `bytes`: what `git hash-object` prints for a file holding them. */
async function blobIdOf(bytes: Uint8Array): Promise<string> {
  const header = new TextEncoder().encode(`blob ${bytes.byteLength}\0`);
  const object = new Uint8Array(header.byteLength + bytes.byteLength);
  object.set(header);
  object.set(bytes, header.byteLength);

  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", object));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** `response`'s body as a head file, its text decoded as `Response.text()` would decode it. */
async function readHeadFile(response: Response): Promise<{ ok: true } & HeadFile> {
  const bytes = new Uint8Array(await response.arrayBuffer());
  // TextDecoder's UTF-8 drops a leading BOM and replaces malformed bytes, as text() does.
  return { ok: true, text: new TextDecoder().decode(bytes), blob: await blobIdOf(bytes) };
}

// Two for each of two tabs: the commit it leaves and the one it goes to.
const COMMITS_KEPT = 4;

/**
 * A {@link PrDataSource} over `fetchFn` that caches successful `files` and `content` results in
 * memory: one head per PR, which a request naming another head replaces, and the last
 * `COMMITS_KEPT` commits asked for in each repository. Problems are never cached. Create one per
 * service worker.
 */
export function createPrDataSource(fetchFn: typeof fetch): PrDataSource {
  // ponytail: unbounded across PRs and repositories, bounded by the worker's idle shutdown — add
  // LRU if memory shows up. Two clients on different heads of one PR evict each other's entry every
  // request.
  /** Each key's entries, the last used first. */
  const cache = new Map<string, readonly PrCacheEntry[]>();

  const repoUrl = (pr: DiffRef) => `https://github.com/${pr.owner}/${pr.repo}`;
  const diffUrl = (pr: DiffRef): string => {
    switch (pr.kind) {
      case "pr":
        return `${repoUrl(pr)}/pull/${pr.number}`;
      case "commit":
        return `${repoUrl(pr)}/commit/${pr.headSha}`;
      default:
        return pr satisfies never;
    }
  };

  const keyOf = (pr: DiffRef) =>
    (pr.kind === "pr" ? diffUrl(pr) : `${repoUrl(pr)}/commit`).toLowerCase();

  function entryFor(pr: DiffHead): PrCacheEntry {
    const key = keyOf(pr);
    const held = cache.get(key) ?? [];
    const entry = held.find(({ headSha }) => headSha === pr.headSha) ?? {
      headSha: pr.headSha,
      contents: new Map(),
      prefixes: new Map(),
    };

    const others = held.filter((other) => other !== entry);
    cache.set(key, [entry, ...others].slice(0, pr.kind === "commit" ? COMMITS_KEPT : 1));
    return entry;
  }

  // The diff and raw endpoints redirect to a `?token=` URL, here and in `fetchPrefix`: never log
  // it or read the response's URL.
  async function fetchRead<R extends { ok: true }>(
    route: Route,
    signal: AbortSignal,
    read: (response: Response) => Promise<R>,
  ): Promise<R | PrFailure> {
    const { url, credentials, onNotFound } = route;
    try {
      const response = await fetchFn(url, { credentials, signal });
      if (response.status === 404 && onNotFound) return fetchRead(onNotFound, signal, read);
      if (!response.ok) return failureFor(url, response);
      return await read(response);
    } catch (error) {
      if (signal.aborted) throw error;
      return failedRead(url, error);
    }
  }

  async function fetchPrefix(route: Route, signal: AbortSignal): Promise<PrFileContentResult> {
    const { url, credentials, onNotFound } = route;
    try {
      const response = await fetchFn(url, {
        credentials,
        signal,
        headers: { Range: `bytes=0-${PREFIX_BYTES - 1}` },
      });
      if (response.status === 404 && onNotFound) return fetchPrefix(onNotFound, signal);
      if (!response.ok) return failureFor(url, response);

      const text = await readAtMost(response.body, PREFIX_BYTES);
      // readAtMost swallows the body's abort.
      if (signal.aborted) throw signal.reason;
      return text === undefined
        ? failedRead(url, "its body failed before any text")
        : { ok: true, text };
    } catch (error) {
      if (signal.aborted) throw error;
      return failedRead(url, error);
    }
  }

  // github.com's raw URL redirects to raw.githubusercontent.com, adding a `?token=` only for a
  // private repo, whose read 404s there without it. A public read skips the redirect. An LFS file
  // differs: github.com redirects it to its object, while the direct URL serves its pointer.
  function headRoute(pr: DiffHead & PublicHint, path: string): Route {
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    const github = viaGitHub(`${repoUrl(pr)}/raw/${pr.headSha}/${encoded}`);
    if (!pr.isPublic) return github;
    return {
      url: `https://raw.githubusercontent.com/${pr.owner}/${pr.repo}/${pr.headSha}/${encoded}`,
      credentials: "omit",
      onNotFound: github,
    };
  }

  async function lookUpHead(pr: PrRef, signal: AbortSignal): Promise<PrHeadResult> {
    const url = `${repoUrl(pr)}/pull/${pr.number}`;
    const page = await fetchRead(viaGitHub(url), signal, readText);
    if (!page.ok) return page;
    const headSha = prHeadShaFromEmbeddedData(prEmbeddedDataFromHtml(page.text), pr);
    return headSha ? { ok: true, headSha } : failedRead(url, "its page data names no head SHA");
  }

  async function readDiff(pr: DiffRef, signal: AbortSignal): Promise<PrFilesResult> {
    const url = `${diffUrl(pr)}.diff`;
    const diff = await fetchRead(viaGitHub(url), signal, readText);
    if (!diff.ok) return diff;
    const files = parsePrDiff(diff.text);
    // A non-empty 200 that parses to no files is an interstitial page, not an empty PR.
    if (files.length === 0 && diff.text.trim() !== "") return failedRead(url, "not a diff");
    return { ok: true, files };
  }

  async function files(pr: DiffHead, signal: AbortSignal): Promise<PrFilesResult> {
    const entry = entryFor(pr);
    const cached = entry.files;
    if (cached) return { ok: true, files: cached };
    const diff = await readDiff(pr, signal);
    if (diff.ok) entry.files = diff.files;
    return diff;
  }

  return {
    async headAndFiles(pr, signal) {
      // A cached diff waits for the head, which says whether it still holds. A PR keeps one entry,
      // its last head's.
      if (cache.get(keyOf(pr))?.[0]?.files) {
        const head = await lookUpHead(pr, signal);
        if (!head.ok) return head;
        const listed = await files({ ...pr, headSha: head.headSha }, signal);
        return listed.ok ? { ...listed, headSha: head.headSha } : listed;
      }

      const [head, diff] = await Promise.all([lookUpHead(pr, signal), readDiff(pr, signal)]);
      if (!head.ok) return head;
      if (!diff.ok) return diff;

      const entry = entryFor({ ...pr, headSha: head.headSha });
      // As a `files` request at this head would answer: an entry filled meanwhile wins.
      entry.files ??= diff.files;
      return { ok: true, headSha: head.headSha, files: entry.files };
    },

    files,

    commitSizes: (pr, signal) =>
      fetchRead(viaGitHub(`${diffUrl(pr)}.patch`), signal, readCommitSizes),

    async content(pr, path, signal) {
      const entry = entryFor(pr);
      const cached = entry.contents.get(path);
      if (cached) return { ok: true, ...cached };

      const result = await fetchRead(headRoute(pr, path), signal, readHeadFile);
      if (result.ok) entry.contents.set(path, { text: result.text, blob: result.blob });
      return result;
    },

    async prefix(pr, path, signal) {
      const entry = entryFor(pr);
      const cached = entry.prefixes.get(path);
      if (cached !== undefined) return { ok: true, text: cached };

      const result = await fetchPrefix(headRoute(pr, path), signal);
      if (result.ok) entry.prefixes.set(path, result.text);
      return result;
    },
  };
}
