/**
 * Reads a pull request's commits from the JSON its Commits tab reads with the viewer's session:
 * one request, whatever the number of commits.
 */

import { at, isPrHeadSha, type PrRef } from "./pr-ref";

/** Someone a commit names as an author. */
export interface CommitAuthor {
  /** Their login, or the name the commit gives when GitHub knows no account for it. */
  readonly name: string;
  readonly avatarUrl?: string;
  /** Their profile's path on github.com. */
  readonly path?: string;
}

/** One commit of a pull request. */
export interface PrCommit {
  /** The full 40-hex SHA. */
  readonly sha: string;
  /** The message's first line, as plain text. */
  readonly title: string;
  /** The rest of the message as GitHub's HTML: escaped text with its newlines, and GitHub's links. */
  readonly bodyHtml: string;
  /** An ISO 8601 date with the author's own offset. */
  readonly authoredAt: string;
  readonly authors: readonly CommitAuthor[];
  /** Whether it only merges another branch in, as its title says. */
  readonly isMerge: boolean;
}

/** A pull request's commits, oldest first. */
export interface PrCommits {
  readonly commits: readonly PrCommit[];
  /** Whether GitHub left commits out: it lists the first 250. */
  readonly truncated: boolean;
}

/** How long the read may take, since a page waiting on it hides its diffs. */
const READ_TIMEOUT_MS = 10_000;

/**
 * `pr`'s commits, or `undefined` once the read fails, stalls, finds none, or answers an unexpected
 * shape. Never rejects; logs one warning on a failed read unless `signal` aborted.
 */
export async function readPrCommits(
  { owner, repo, number }: PrRef,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<PrCommits | undefined> {
  const url = `https://github.com/${owner}/${repo}/pull/${number}/commits`;
  try {
    // Without this header it answers with the tab's HTML.
    const response = await fetchFn(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)]),
    });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return commitsOf(await response.json());
  } catch (error) {
    if (!signal.aborted) console.warn("gh-prism: couldn't read the pull request's commits", error);
    return undefined;
  }
}

/** The commits the tab's JSON lists; throws on anything but a list of at least one. */
function commitsOf(json: unknown): PrCommits {
  const route = at(json, "payload", "pullRequestsCommitsRoute");
  const groups = at(route, "commitGroups");
  if (!Array.isArray(groups)) throw new Error("expected a list of commit groups");

  const commits = groups.flatMap((group) => {
    const listed = at(group, "commits");
    if (!Array.isArray(listed)) throw new Error("expected a list of commits");
    return listed.map(commitOf);
  });
  if (commits.length === 0) throw new Error("expected at least one commit");
  return { commits, truncated: at(route, "truncated") === true };
}

// Git's own titles for a merge, and GitHub's. The JSON names no parents to tell one by.
const MERGE = /^Merge (?:(?:(?:remote-tracking )?branch(?:es)?|tags?|commits?) '|pull request #\d)/;

function commitOf(value: unknown): PrCommit {
  const sha = at(value, "oid");
  const title = at(value, "shortMessage");
  if (!isPrHeadSha(sha) || typeof title !== "string") throw new Error("expected a commit");

  const authors = at(value, "authors");
  return {
    sha,
    title,
    bodyHtml: textOf(at(value, "bodyMessageHtml")) ?? "",
    authoredAt: textOf(at(value, "authoredDate")) ?? "",
    authors: Array.isArray(authors) ? authors.flatMap(authorOf) : [],
    isMerge: MERGE.test(title),
  };
}

/** `value` as an author, or none without a name. */
function authorOf(value: unknown): CommitAuthor[] {
  const name = textOf(at(value, "login")) ?? textOf(at(value, "displayName"));
  if (name === undefined) return [];

  const avatarUrl = textOf(at(value, "avatarUrl"));
  const path = textOf(at(value, "path"));
  return [
    {
      name,
      ...(avatarUrl?.startsWith("https://") && { avatarUrl }),
      ...(path && /^\/[^/]/.test(path) && { path }),
    },
  ];
}

const textOf = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;
