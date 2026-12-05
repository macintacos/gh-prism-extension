import { at, type DiffRef } from "./pr-ref";

/** A code owner: its CODEOWNERS token as written, and the GitHub page it names, if any. */
export interface CodeOwner {
  token: string;
  /** A `@user`'s profile or an `@org/team`'s team page; absent for any other token. */
  url?: string;
}

/** One changed file's code owners, in CODEOWNERS order, and whether you own it. */
export interface FileOwners {
  owners: readonly CodeOwner[];
  /** True when you own the file yourself or through a team. */
  ownedByViewer: boolean;
}

/**
 * A pull request's code owners by changed path. Empty in a repository without CODEOWNERS; a path
 * missing from it has no owners.
 */
export type PrCodeOwners = ReadonlyMap<string, FileOwners>;

/** A user's or organization's login, an Enterprise Managed User's `_` included. */
export const LOGIN = /^[A-Za-z0-9_-]{1,39}$/;
const TEAM_SLUG = /^[A-Za-z0-9_-]+$/;

/** `token`, linked when it is a `@user` or `@org/team` with only the characters GitHub allows. */
export function codeOwnerOf(token: string): CodeOwner {
  const [login, team, ...rest] = token.startsWith("@") ? token.slice(1).split("/") : [];
  if (login === undefined || !LOGIN.test(login) || rest.length > 0) return { token };
  if (team === undefined) return { token, url: `https://github.com/${login}` };
  return TEAM_SLUG.test(team)
    ? { token, url: `https://github.com/orgs/${login}/teams/${team}` }
    : { token };
}

/** A PR reviewer, and the teams GitHub tells the viewer they review for. */
export interface PrReviewer {
  /** `@user` or `@org/team`. */
  readonly token: string;
  /**
   * The `@org/team` tokens of the teams one of their reviews was on behalf of, or their pending
   * request was assigned from, which GitHub names only to a viewer who can see it, and the
   * owning teams whose members list them (`withMemberTeams`).
   */
  readonly teams: readonly string[];
  /** Whether GitHub marks their pending request as a code owner's, even without naming a team. */
  readonly codeOwner: boolean;
}

/** Whether `token` names `owner`: the same user or the same team, ignoring case. */
export function isOwner(token: string, owner: CodeOwner): boolean {
  return token.toLowerCase() === owner.token.toLowerCase();
}

/** The PR reviewer in `reviewers` whose token is `token`, ignoring case. */
export const reviewerOf = (
  reviewers: readonly PrReviewer[],
  token: string,
): PrReviewer | undefined => reviewers.find((reviewer) => isOwner(token, reviewer));

/**
 * Whether `reviewer` reviews as `owner` or for it: `owner` itself, or a reviewer one of whose
 * `teams` it is, ignoring case.
 */
export const reviewsFor = ({ token, teams }: PrReviewer, owner: CodeOwner): boolean =>
  isOwner(token, owner) || teams.some((team) => isOwner(team, owner));

/** The PR reviewers in `reviewers` who review as `owner` or for it, as `reviewsFor` decides. */
export const reviewingFor = (reviewers: readonly PrReviewer[], owner: CodeOwner): PrReviewer[] =>
  reviewers.filter((reviewer) => reviewsFor(reviewer, owner));

/**
 * A filter keeping the changed files one of whose code owners in `codeOwners` is `token`, or a
 * team the PR reviewer `token` reviews for in `reviewers`, ignoring case; a path with no owners,
 * or missing from `codeOwners`, is dropped.
 */
export function ownerFilter(
  codeOwners: PrCodeOwners,
  token: string,
  reviewers: readonly PrReviewer[],
): (path: string) => boolean {
  const tokens = [token, ...(reviewerOf(reviewers, token)?.teams ?? [])];
  return (path) =>
    codeOwners.get(path)?.owners.some((owner) => tokens.some((t) => isOwner(t, owner))) ?? false;
}

/**
 * The tokens of the PR reviewers in `reviewers` who own at least one changed file in
 * `codeOwners`, directly or through a team they review for, in reviewer order, leaving out
 * `viewer`'s own `@login`, since GitHub's "Only files owned by you" stands for the viewer; a team
 * the viewer belongs to stays, since its files differ from the viewer's.
 */
export function owningReviewers(
  reviewers: readonly PrReviewer[],
  codeOwners: PrCodeOwners,
  viewer: string | undefined,
): string[] {
  const paths = [...codeOwners.keys()];
  return reviewers
    .map(({ token }) => token)
    .filter(
      (token) =>
        !(viewer !== undefined && isOwner(token, { token: `@${viewer}` })) &&
        paths.some(ownerFilter(codeOwners, token, reviewers)),
    );
}

/** What a user or team owns among a pull request's changed files; no `paths` when they own none. */
export interface OwnedFiles {
  /** The changed files they own. */
  readonly paths: readonly string[];
  /** The teams that make them an owner of one of `paths`. */
  readonly teams: readonly string[];
  /** Whether CODEOWNERS names them for one of `paths` themselves. */
  readonly direct: boolean;
}

/**
 * The changed files in `codeOwners` that `token` owns, itself or through one of `teams`, which it
 * takes as teams `token` belongs to, ignoring case, with those of `teams` that own one.
 */
export function filesOwnedBy(
  codeOwners: PrCodeOwners,
  token: string,
  teams: readonly string[],
): OwnedFiles {
  const changed = [...codeOwners.keys()];
  const owns = (owner: string) => ownerFilter(codeOwners, owner, []);
  const ownsAny = [token, ...teams].map(owns);
  return {
    paths: changed.filter((path) => ownsAny.some((ownsPath) => ownsPath(path))),
    teams: teams.filter((team) => changed.some(owns(team))),
    direct: changed.some(owns(token)),
  };
}

/** The owning teams in `codeOwners` whose members `teamMembers` lists `token` among, ignoring case. */
async function memberTeams(
  codeOwners: PrCodeOwners,
  token: string,
  teamMembers: TeamMembersOf,
): Promise<string[]> {
  const teams = owningTeams([...codeOwners.values()].flatMap(({ owners }) => owners));
  const membersOf = await Promise.all(
    teams.map(async (team) => ({ team, members: (await teamMembers(team))?.members ?? [] })),
  );

  return membersOf
    .filter(({ members }) => members.some((login) => isOwner(token, { token: `@${login}` })))
    .map(({ team }) => team);
}

/** `named`, then each of `found` that `named` doesn't already name, ignoring case. */
function joinTeams(named: readonly string[], found: readonly string[]): string[] {
  return [
    ...named,
    ...found.filter((team) => !named.some((name) => isOwner(name, { token: team }))),
  ];
}

/**
 * What `token` owns among the changed files in `codeOwners`: the files CODEOWNERS names it for,
 * and those of each owning team GitHub names for it as one of `prReviewers`, or whose members
 * `teamMembers` lists it among, ignoring case. A team whose members can't be read, or that lists
 * `token` past its first members, counts only when GitHub names it for a reviewer. Reads only
 * through `teamMembers`, so the visit's `teamMembersReader` asks each team once however many
 * tokens are checked.
 */
export async function ownershipOf(
  {
    codeOwners,
    prReviewers,
  }: {
    readonly codeOwners: PrCodeOwners;
    readonly prReviewers?: readonly PrReviewer[] | undefined;
  },
  token: string,
  teamMembers: TeamMembersOf,
): Promise<OwnedFiles> {
  const named = reviewerOf(prReviewers ?? [], token)?.teams ?? [];
  const found = await memberTeams(codeOwners, token, teamMembers);

  return filesOwnedBy(codeOwners, token, joinTeams(named, found));
}

/**
 * `reviewers`, giving each the owning teams in `codeOwners` whose members `teamMembers` lists them
 * among and that they don't already name, ignoring case. Asks `teamMembers` for every owning team
 * for each reviewer, so pass the visit's `teamMembersReader`, which asks each team once.
 */
export async function withMemberTeams(
  reviewers: readonly PrReviewer[],
  codeOwners: PrCodeOwners,
  teamMembers: TeamMembersOf,
): Promise<readonly PrReviewer[]> {
  return Promise.all(
    reviewers.map(async (reviewer) => ({
      ...reviewer,
      teams: joinTeams(reviewer.teams, await memberTeams(codeOwners, reviewer.token, teamMembers)),
    })),
  );
}

/** A team's members as GitHub lists them: its first logins, and how many it has in all. */
export interface TeamMembers {
  readonly total: number;
  readonly members: readonly string[];
}

/** Reads an `@org/team` token's members; `undefined` when they can't be read. Never rejects. */
export type TeamMembersOf = (team: string) => Promise<TeamMembers | undefined>;

/**
 * The members `team`, an `@org/team` token, lists, and its member count, from the endpoint
 * GitHub's team mentions read, in one request. GitHub lists a large team's first members only;
 * without a count in the answer, `total` is the listed members'. `undefined` for any other token,
 * for a team the viewer can't see, or once the read fails; logs one warning on an unexpected
 * shape unless `signal` aborted.
 */
export async function readTeamMembers(
  team: string,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<TeamMembers | undefined> {
  const page = codeOwnerOf(team).url;
  if (!team.includes("/") || !page) return undefined;
  const url = `${page}/members`;

  try {
    // Without this header it answers with the members page's HTML.
    const response = await fetchFn(url, { headers: { Accept: "application/json" }, signal });
    if (!response.ok) return undefined;
    const body: unknown = await response.json();
    const members = at(body, "members");
    if (!isStrings(members)) throw new Error(`${url} answered an unexpected shape`);
    const total = at(body, "total");
    return { total: typeof total === "number" ? total : members.length, members };
  } catch (error) {
    if (!signal.aborted) console.warn(`gh-prism: couldn't read ${team}'s members`, error);
    return undefined;
  }
}

/**
 * `readTeamMembers` through `fetchFn` until `signal` aborts, asking each team at most once,
 * ignoring case. A read that fails stays failed for the visit.
 */
export function teamMembersReader(fetchFn: typeof fetch, signal: AbortSignal): TeamMembersOf {
  return oncePerTeam((team) => readTeamMembers(team, fetchFn, signal));
}

/** Reads an `@org/team` token's avatar URL; `undefined` when it can't be read. Never rejects. */
export type TeamAvatarOf = (team: string) => Promise<string | undefined>;

/**
 * `team`'s 32px avatar URL, an `@org/team` token's, read from the hovercard GitHub's team mentions
 * open, in one request. `undefined` for any other token, for a team the viewer can't see, or once
 * the read fails; logs one warning when the hovercard holds no team avatar, unless `signal`
 * aborted.
 */
export async function readTeamAvatar(
  team: string,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<string | undefined> {
  const page = codeOwnerOf(team).url;
  if (!team.includes("/") || !page) return undefined;
  const url = `${page}/hovercard`;

  try {
    // Without this header it answers 406.
    const response = await fetchFn(url, {
      headers: { "X-Requested-With": "XMLHttpRequest" },
      signal,
    });
    if (!response.ok) return undefined;
    const id = /https:\/\/avatars\.githubusercontent\.com\/t\/(\d+)/.exec(
      await response.text(),
    )?.[1];
    if (id === undefined) throw new Error(`${url} answered no team avatar`);
    return `https://avatars.githubusercontent.com/t/${id}?s=32&v=4`;
  } catch (error) {
    if (!signal.aborted) console.warn(`gh-prism: couldn't read ${team}'s avatar`, error);
    return undefined;
  }
}

/**
 * `readTeamAvatar` through `fetchFn` until `signal` aborts, asking each team at most once,
 * ignoring case. A read that fails stays failed for the visit.
 */
export function teamAvatarReader(fetchFn: typeof fetch, signal: AbortSignal): TeamAvatarOf {
  return oncePerTeam((team) => readTeamAvatar(team, fetchFn, signal));
}

/** `read`, called at most once per team, ignoring case; later calls share the first's answer. */
export function oncePerTeam<T>(read: (team: string) => Promise<T>): (team: string) => Promise<T> {
  const reads = new Map<string, Promise<T>>();
  return (team) => {
    const key = team.toLowerCase();
    const answer = reads.get(key) ?? read(team);
    reads.set(key, answer);
    return answer;
  };
}

/** The `@org/team` tokens among `owners`, first seen first, each once, ignoring case. */
export function owningTeams(owners: Iterable<CodeOwner>): string[] {
  const teams = new Map<string, string>();
  for (const { token, url } of owners) {
    const key = token.toLowerCase();
    if (token.includes("/") && url && !teams.has(key)) teams.set(key, token);
  }
  return [...teams.values()];
}

/**
 * A pull request's code owners, from the `page_data/codeowners` endpoint its Files changed page
 * reads, in one request; `undefined` for a commit, or once the read fails or answers an unexpected
 * shape. Never rejects; logs one warning on a failed read unless `signal` aborted.
 */
export function readCodeOwners(
  diff: DiffRef,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<PrCodeOwners | undefined> {
  return readPageData(
    diff,
    { endpoint: "codeowners", parse: byPathFrom, what: "code owners" },
    fetchFn,
    signal,
  );
}

/**
 * A pull request's requested reviewers, then those who reviewed it, commenting included, in
 * GitHub's order, each once with every team GitHub names for them, from the
 * `page_data/review_requests` endpoint its Reviewers sidebar reads, in one request. Only `@user`
 * and `@org/team` reviewers count. `undefined` for a commit, or once the read fails or answers an
 * unexpected shape. Never rejects; logs one warning on a failed read unless `signal` aborted.
 */
export function readPrReviewers(
  diff: DiffRef,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<readonly PrReviewer[] | undefined> {
  return readPageData(
    diff,
    { endpoint: "review_requests", parse: reviewersFrom, what: "PR reviewers" },
    fetchFn,
    signal,
  );
}

/** The visit's code owners and PR reviewers, each `undefined` when its read failed. */
export interface Ownership {
  readonly codeOwners: PrCodeOwners | undefined;
  readonly prReviewers: readonly PrReviewer[] | undefined;
}

/**
 * Ownership with a code-owner read, as `ownsAnyFile` narrows it to one that names an owner for a
 * changed file.
 */
export type OwnedPullRequest = Ownership & { readonly codeOwners: PrCodeOwners };

/** Whether `ownership`'s code-owner read names a code owner for at least one changed file. */
export const ownsAnyFile = (ownership: Ownership): ownership is OwnedPullRequest =>
  [...(ownership.codeOwners?.values() ?? [])].some(({ owners }) => owners.length > 0);

/** How the ownership reads reach GitHub, and until when. */
export interface OwnershipReads {
  readonly fetchFn: typeof fetch;
  readonly teamMembers: TeamMembersOf;
  readonly signal: AbortSignal;
}

/**
 * `diff`'s PR reviewers through `fetchFn`, each with the owning teams in `codeOwners` that list
 * them as members, read until `signal` aborts. Never rejects; `undefined` when the reviewers'
 * read failed.
 */
export async function readReviewersWithTeams(
  diff: DiffRef,
  codeOwners: Promise<PrCodeOwners | undefined>,
  { fetchFn, teamMembers, signal }: OwnershipReads,
): Promise<readonly PrReviewer[] | undefined> {
  const [reviewers, owners] = await Promise.all([
    readPrReviewers(diff, fetchFn, signal),
    codeOwners,
  ]);
  if (!reviewers || !owners) return reviewers;
  return withMemberTeams(reviewers, owners, teamMembers);
}

/**
 * A visit's code owners and PR reviewers, read apart; each can land late, as `undefined` when its
 * read fails, and never rejects. `until` is the reads' signal; they stop once it aborts.
 */
export interface PendingOwnership {
  readonly codeOwners: Promise<PrCodeOwners | undefined>;
  readonly prReviewers: Promise<readonly PrReviewer[] | undefined>;
  readonly until: AbortSignal;
}

/**
 * `diff`'s code owners and PR reviewers, read through `reads.fetchFn` until `reads.signal`
 * aborts.
 */
export function readPendingOwnership(diff: DiffRef, reads: OwnershipReads): PendingOwnership {
  const codeOwners = readCodeOwners(diff, reads.fetchFn, reads.signal);
  return {
    codeOwners,
    prReviewers: readReviewersWithTeams(diff, codeOwners, reads),
    until: reads.signal,
  };
}

/**
 * `diff`'s code owners and PR reviewers, read through `fetchFn` until `signal` aborts. Never
 * rejects; each field is `undefined` when its read failed.
 */
export async function readOwnership(diff: DiffRef, reads: OwnershipReads): Promise<Ownership> {
  const { codeOwners, prReviewers } = readPendingOwnership(diff, reads);
  return { codeOwners: await codeOwners, prReviewers: await prReviewers };
}

interface PageDataRead<T> {
  readonly endpoint: string;
  readonly parse: (json: unknown) => T | undefined;
  /** What the warning on a failed read names. */
  readonly what: string;
}

async function readPageData<T>(
  diff: DiffRef,
  { endpoint, parse, what }: PageDataRead<T>,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<T | undefined> {
  if (diff.kind !== "pr") return undefined;
  const url = `https://github.com/${diff.owner}/${diff.repo}/pull/${diff.number}/page_data/${endpoint}`;

  try {
    const read = parse(await pageData(url, fetchFn, signal));
    if (read === undefined) throw new Error(`${url} answered an unexpected shape`);
    return read;
  } catch (error) {
    if (!signal.aborted) console.warn(`gh-prism: couldn't read ${what}; showing none`, error);
    return undefined;
  }
}

async function pageData(url: string, fetchFn: typeof fetch, signal: AbortSignal): Promise<unknown> {
  // Without this header the endpoints answer 406 with HTML.
  const response = await fetchFn(url, {
    headers: { "X-Requested-With": "XMLHttpRequest" },
    signal,
  });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}

function byPathFrom(json: unknown): Map<string, FileOwners> | undefined {
  const ownership = at(json, "ownershipByPath");
  if (typeof ownership !== "object" || ownership === null || Array.isArray(ownership)) {
    return undefined;
  }

  const byPath = new Map<string, FileOwners>();
  for (const [path, entry] of Object.entries(ownership)) {
    const owners = at(entry, "owners");
    const ownedByViewer = at(entry, "isOwnedByViewer");
    if (!isStrings(owners) || typeof ownedByViewer !== "boolean") return undefined;
    byPath.set(path, { owners: owners.map(codeOwnerOf), ownedByViewer });
  }
  return byPath;
}

/** One request or review's reviewer, as review_requests names them. */
interface ReviewerEntry {
  readonly reviewer: unknown;
  readonly teams: readonly unknown[];
  readonly codeOwner: boolean;
}

function reviewersFrom(json: unknown): PrReviewer[] | undefined {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return undefined;
  // Its JSON leaves out an empty list.
  const requests = at(json, "pendingReviewRequests") ?? [];
  const reviews = at(json, "completedReviews") ?? [];
  if (!Array.isArray(requests) || !Array.isArray(reviews)) return undefined;

  const entries: ReviewerEntry[] = requests.map((request) => ({
    reviewer: at(request, "reviewer"),
    teams: [at(request, "delegatedFromTeam")],
    codeOwner: at(request, "isCodeOwner") === true,
  }));
  for (const review of reviews) {
    const teams = at(review, "onBehalfOfTeams") ?? [];
    if (!Array.isArray(teams)) return undefined;
    entries.push({ reviewer: at(review, "reviewer"), teams, codeOwner: false });
  }

  const reviewers = new Map<string, PrReviewer>();
  for (const { reviewer, teams, codeOwner } of entries) {
    if (reviewer == null) continue;
    const token = tokenOf(reviewer);
    if (token === undefined) return undefined;
    if (!codeOwnerOf(token).url) continue;
    const seen = reviewers.get(token.toLowerCase());
    reviewers.set(token.toLowerCase(), {
      token: seen?.token ?? token,
      teams: [...new Set([...(seen?.teams ?? []), ...teams.flatMap(teamTokenOf)])],
      codeOwner: seen?.codeOwner || codeOwner,
    });
  }
  return [...reviewers.values()];
}

/** `account`'s `@displayLogin`, or `undefined` when it has none. */
function tokenOf(account: unknown): string | undefined {
  const login = at(account, "displayLogin");
  return typeof login === "string" ? `@${login}` : undefined;
}

/** `team`'s `@org/slug` token, once; nothing for anything else. */
function teamTokenOf(team: unknown): string[] {
  const token = tokenOf(team);
  return token?.includes("/") && codeOwnerOf(token).url ? [token] : [];
}

function isStrings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}
