/**
 * Commit guide's rules, apart from any page: which commit to review next, how far a review has
 * got, and which commits storage remembers as reviewed.
 */

/** What the order of a review needs of a commit. */
export interface GuideCommit {
  readonly sha: string;
  /** A merge has nothing of its own to review. */
  readonly isMerge: boolean;
}

/** Whether `commit` leaves nothing to review: it is in `reviewed`, or a merge. */
export const isSettled = ({ sha, isMerge }: GuideCommit, reviewed: ReadonlySet<string>): boolean =>
  isMerge || reviewed.has(sha);

/**
 * The first of `commits`, oldest first, that is neither in `reviewed` nor a merge, looking after
 * `from` first and then from the oldest, so a commit skipped earlier comes back round; `undefined`
 * when only `from` is left, or none.
 */
export function nextToReview(
  commits: readonly GuideCommit[],
  reviewed: ReadonlySet<string>,
  from?: string,
): string | undefined {
  const start = commits.findIndex(({ sha }) => sha === from) + 1;
  const inTurn = [...commits.slice(start), ...commits.slice(0, start)];
  return inTurn.find((commit) => commit.sha !== from && !isSettled(commit, reviewed))?.sha;
}

/** How many of `commits` there are to review, and how many of those are in `reviewed`. */
export function reviewProgress(
  commits: readonly GuideCommit[],
  reviewed: ReadonlySet<string>,
): { reviewed: number; total: number } {
  const own = commits.filter(({ isMerge }) => !isMerge);
  return { reviewed: own.filter(({ sha }) => reviewed.has(sha)).length, total: own.length };
}

// A plain lowercase word: a name such as `iOS`, `readFile`, or `index.ts` keeps its own case.
const PLAIN_FIRST_WORD = /^[a-z]+(?:['’-][a-z]+)*(?=[\s,:;]|$)/;

/** `title` with its first letter in upper case, when its first word is a plain lowercase one. */
export const capitalized = (title: string): string =>
  title.replace(PLAIN_FIRST_WORD, (word) => word.charAt(0).toUpperCase() + word.slice(1));

/** One pull request's reviewed commits, as storage keeps them. */
export interface ReviewedCommits {
  /** The pull request, as `prKeyOf` writes it. */
  readonly pr: string;
  readonly shas: readonly string[];
}

// Bounds what a reviewer's storage keeps: a pull request this far back is long merged.
const KEPT_PRS = 100;

/** The commits `saved`, a stored value of any shape, holds as reviewed on `pr`. */
export const reviewedIn = (saved: unknown, pr: string): ReadonlySet<string> =>
  new Set(entriesOf(saved).find((entry) => entry.pr === pr)?.shas);

/** `saved` with `shas` as `pr`'s reviewed commits, the pull requests reviewed last first. */
export function keepReviewed(
  saved: unknown,
  pr: string,
  shas: Iterable<string>,
): readonly ReviewedCommits[] {
  const kept = { pr, shas: [...shas] };
  const others = entriesOf(saved).filter((entry) => entry.pr !== pr);
  return [...(kept.shas.length > 0 ? [kept] : []), ...others].slice(0, KEPT_PRS);
}

function entriesOf(saved: unknown): ReviewedCommits[] {
  return Array.isArray(saved) ? saved.filter(isEntry) : [];
}

function isEntry(value: unknown): value is ReviewedCommits {
  if (typeof value !== "object" || value === null) return false;
  const { pr, shas } = value as Record<string, unknown>;
  return (
    typeof pr === "string" && Array.isArray(shas) && shas.every((sha) => typeof sha === "string")
  );
}
