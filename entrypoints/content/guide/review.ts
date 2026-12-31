/**
 * One pull request's review, commit by commit: its commits, how much each changes, which are
 * reviewed, and which one the reader has open. A tab keeps one per pull request, shared by every
 * page GitHub renders for it, so the review carries across the pages it moves through.
 */

import { nextToReview, reviewProgress } from "@/utils/commit-guide";
import type { CommitSizes } from "@/utils/github/commit-sizes";
import type { PrCommit, PrCommits } from "@/utils/github/pr-commits";
import { type PrRef, prKeyOf, shaNames } from "@/utils/github/pr-ref";

/** Where the reviewed commits are kept, each pull request named as `prKeyOf` does. */
export interface ReviewMarks {
  read(pr: string): Promise<ReadonlySet<string>>;
  mark(pr: string, sha: string, reviewed: boolean): Promise<void>;
}

/** What a review reads and saves. None rejects; `undefined` is a read that failed. */
export interface ReviewSources {
  commits(pr: PrRef): Promise<PrCommits | undefined>;
  sizes(pr: PrRef): Promise<CommitSizes | undefined>;
  readonly marks: ReviewMarks;
}

export interface CommitReview {
  readonly pr: PrRef;
  /** The commits, oldest first; `undefined` until read, and the same array until they change. */
  readonly commits: readonly PrCommit[] | undefined;
  /** Whether GitHub listed only the first of the commits. */
  readonly truncated: boolean;
  /** Each commit's size; empty until read, and without a commit GitHub's patch leaves out. */
  readonly sizes: CommitSizes;
  readonly reviewed: ReadonlySet<string>;
  /**
   * The commit the reader has open, by its full SHA once the commits are known, or `undefined` with
   * every commit shut.
   */
  readonly open: string | undefined;
  /** Opens the commit `sha`, full or abbreviated, names, or shuts the open one for `undefined`. */
  setOpen(sha: string | undefined): void;
  /** Whether the reader asked, in this tab, to see this pull request's changes all together. */
  readonly paused: boolean;
  pause(): void;
  resume(): void;
  /**
   * Whether the commits are known, reading them and the reviewed ones when they aren't. Once they
   * are, answers at once and reads again behind it, to pick up a push or another tab's review; but
   * waits for that read when the known ones leave out `needed`, a commit's SHA.
   */
  read(needed?: string): Promise<boolean>;
  /** Reads the commits' sizes, unless a read for the same commits is under way or has succeeded. */
  readSizes(): void;
  /** Marks a commit reviewed or not, and saves it. */
  mark(sha: string, reviewed: boolean): void;
  /** The listed commit a full or abbreviated SHA names. */
  find(sha: string): PrCommit | undefined;
  /** The commit to review next after `from`, or the first one; see `nextToReview`. */
  next(from?: string): string | undefined;
  progress(): { reviewed: number; total: number };
  /** Calls `onChange` after each change to what is read, marked, or open, until `signal` aborts. */
  follow(onChange: () => void, signal: AbortSignal): void;
}

/** A commit this tab marked reviewed, or not, and whether that has been saved. */
interface MadeMark {
  readonly on: boolean;
  saved: boolean;
}

export function commitReview(pr: PrRef, sources: ReviewSources): CommitReview {
  const key = prKeyOf(pr);
  const followers = new Set<() => void>();
  let list: PrCommits | undefined;
  let reviewed: ReadonlySet<string> = new Set();
  let sizes: CommitSizes = {};
  let reading: Promise<boolean> | undefined;
  let sizesAsked = false;
  let open: string | undefined;
  let paused = false;
  // This tab's own marks, each until a read that began after its save has come back: an earlier one
  // may not have seen it.
  const marksMade = new Map<string, MadeMark>();

  const find = (sha: string) => list?.commits.find((commit) => shaNames(sha, commit.sha));
  const inFull = (sha: string | undefined) => sha && (find(sha)?.sha ?? sha);
  const tellFollowers = () => {
    for (const follower of [...followers]) follower();
  };
  const readNow = async () => {
    const alreadySaved = [...marksMade].filter(([, mark]) => mark.saved);
    const [found, marked] = await Promise.all([sources.commits(pr), sources.marks.read(key)]);
    reading = undefined;
    if (!found) return list !== undefined;

    // The rows are drawn anew for another list, which would drop the reader's focus.
    if (!list || !sameCommits(list, found)) {
      if (list) sizesAsked = false;
      list = found;
    }
    open = inFull(open);

    for (const [sha, mark] of alreadySaved) if (marksMade.get(sha) === mark) marksMade.delete(sha);
    reviewed = withMarks(marked, marksMade);
    tellFollowers();
    return true;
  };

  return {
    pr,
    get open() {
      return open;
    },
    setOpen(sha) {
      open = inFull(sha);
      tellFollowers();
    },
    get paused() {
      return paused;
    },
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
    },
    get commits() {
      return list?.commits;
    },
    get truncated() {
      return list?.truncated ?? false;
    },
    get sizes() {
      return sizes;
    },
    get reviewed() {
      return reviewed;
    },
    read(needed) {
      reading ??= readNow();
      return list && (!needed || find(needed)) ? Promise.resolve(true) : reading;
    },
    readSizes() {
      if (sizesAsked) return;
      sizesAsked = true;
      void sources.sizes(pr).then((read) => {
        if (!read) {
          sizesAsked = false;
          return;
        }
        // A read from before a push can land after the one that followed it.
        sizes = { ...sizes, ...read };
        tellFollowers();
      });
    },
    mark(sha, on) {
      const made: MadeMark = { on, saved: false };
      marksMade.set(sha, made);
      reviewed = withMarks(reviewed, marksMade);
      void sources.marks.mark(key, sha, on).then(() => {
        made.saved = true;
      });
      tellFollowers();
    },
    find,
    next: (from) => nextToReview(list?.commits ?? [], reviewed, from),
    progress: () => reviewProgress(list?.commits ?? [], reviewed),
    follow(onChange, signal) {
      followers.add(onChange);
      signal.addEventListener("abort", () => followers.delete(onChange), { once: true });
    },
  };
}

/** Whether both list the same commits. SHAs settle it: any change to a commit changes its SHA. */
const sameCommits = (a: PrCommits, b: PrCommits): boolean =>
  a.truncated === b.truncated &&
  a.commits.length === b.commits.length &&
  a.commits.every(({ sha }, i) => sha === b.commits[i]?.sha);

/** `reviewed` with each commit in `marks` added or taken away. */
function withMarks(
  reviewed: ReadonlySet<string>,
  marks: ReadonlyMap<string, MadeMark>,
): ReadonlySet<string> {
  const marked = new Set(reviewed);
  for (const [sha, { on }] of marks) {
    if (on) marked.add(sha);
    else marked.delete(sha);
  }
  return marked;
}
