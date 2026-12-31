import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readPrCommits } from "../../../utils/github/pr-commits";
import type { PrRef } from "../../../utils/github/pr-ref";
import { routedFetch } from "../../fixtures/fetch";

const pr: PrRef = { kind: "pr", owner: "cli", repo: "cli", number: 7 };
const COMMITS = "https://github.com/cli/cli/pull/7/commits";
const [FIRST, SECOND, THIRD] = ["a", "b", "c"].map((digit) => digit.repeat(40)) as [
  string,
  string,
  string,
];

// Each commit keeps only the fields gh-prism reads, from a capture of the endpoint's JSON.
const commit = (oid: string, fields: object = {}) => ({
  oid,
  shortMessage: "feat(menu): group the settings",
  bodyMessageHtml: 'Closes <a href="https://github.com/cli/cli/issues/1">#1</a>',
  authoredDate: "2026-11-14T22:04:17.000-05:00",
  authors: [
    {
      avatarUrl: "https://avatars.githubusercontent.com/u/1?v=4",
      displayName: "Octo Cat",
      login: "octocat",
      path: "/octocat",
    },
  ],
  ...fields,
});
const listed = (groups: object[][], route: object = { truncated: false }) =>
  JSON.stringify({
    payload: {
      pullRequestsCommitsRoute: { commitGroups: groups.map((commits) => ({ commits })), ...route },
    },
  });

const answering = (body: string, status = 200) =>
  routedFetch({ [COMMITS]: () => Promise.resolve(new Response(body, { status })) });

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const read = (fetchFn: typeof fetch, signal = new AbortController().signal) =>
  readPrCommits(pr, fetchFn, signal);

describe("readPrCommits", () => {
  it("lists every day's commits in one run, as GitHub orders them: oldest first", async () => {
    const found = await read(answering(listed([[commit(FIRST), commit(SECOND)], [commit(THIRD)]])));

    expect(found?.commits.map(({ sha }) => sha)).toEqual([FIRST, SECOND, THIRD]);
    expect(found?.truncated).toBe(false);
  });

  it("asks for JSON, which the same URL answers as HTML without the header", async () => {
    const fetchFn = answering(listed([[commit(FIRST)]]));

    await read(fetchFn);

    expect(fetchFn.mock.calls[0]?.[1]).toMatchObject({ headers: { Accept: "application/json" } });
  });

  it("reads a commit's title, body, authors, and date", async () => {
    const found = await read(answering(listed([[commit(FIRST)]])));

    expect(found?.commits[0]).toEqual({
      sha: FIRST,
      title: "feat(menu): group the settings",
      bodyHtml: 'Closes <a href="https://github.com/cli/cli/issues/1">#1</a>',
      authoredAt: "2026-11-14T22:04:17.000-05:00",
      authors: [
        {
          name: "octocat",
          avatarUrl: "https://avatars.githubusercontent.com/u/1?v=4",
          path: "/octocat",
        },
      ],
      isMerge: false,
    });
  });

  it("names an author without an account as the commit does, with no link", async () => {
    const authors = [{ avatarUrl: null, displayName: "Octo Cat", login: null, path: null }];

    const found = await read(answering(listed([[commit(FIRST, { authors })]])));

    expect(found?.commits[0]?.authors).toEqual([{ name: "Octo Cat" }]);
  });

  it("drops an avatar or a profile that leads off GitHub", async () => {
    const authors = [
      { avatarUrl: "javascript:alert(1)", displayName: "x", login: "x", path: "//evil.example" },
    ];

    const found = await read(answering(listed([[commit(FIRST, { authors })]])));

    expect(found?.commits[0]?.authors).toEqual([{ name: "x" }]);
  });

  it.each([
    "Merge branch 'main' into feature",
    "Merge branches 'one' and 'two' into feature",
    "Merge remote-tracking branch 'origin/main'",
    "Merge remote-tracking branches 'origin/one' and 'origin/two'",
    "Merge tag 'v1.2.0'",
    "Merge tags 'v1.2.0' and 'v1.3.0'",
    "Merge commit 'abc1234'",
    "Merge commits 'abc1234' and 'def5678'",
    "Merge pull request #12 from cli/fix",
  ])("reads %j as a merge", async (shortMessage) => {
    const found = await read(answering(listed([[commit(FIRST, { shortMessage })]])));

    expect(found?.commits[0]?.isMerge).toBe(true);
  });

  it.each([
    "Merge the two readers into one",
    "Merge branch lookup into the resolver",
    "Merge commit message helpers",
    "Merge tag parsing into the reader",
    "Merge pull request templates",
  ])("reads %j as ordinary work", async (shortMessage) => {
    const found = await read(answering(listed([[commit(FIRST, { shortMessage })]])));

    expect(found?.commits[0]?.isMerge).toBe(false);
  });

  it("says when GitHub left commits out", async () => {
    const found = await read(answering(listed([[commit(FIRST)]], { truncated: true })));

    expect(found?.truncated).toBe(true);
  });

  it.each([
    ["an error status", answering("", 429)],
    ["another payload", answering(JSON.stringify({ payload: {} }))],
    ["a commit without a full SHA", answering(listed([[commit("abc1234")]]))],
    ["no commit at all", answering(listed([]))],
  ])("answers undefined with one warning on %s", async (_, fetchFn) => {
    expect(await read(fetchFn)).toBeUndefined();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain("gh-prism: ");
  });

  it("gives up with one warning on a connection that never answers", async () => {
    vi.useFakeTimers();
    // Fake timers leave the native timeout on the real clock.
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), ms);
      return controller.signal;
    });
    const settled = vi.fn();
    const stalled: typeof fetch = (_, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });

    void read(stalled).then(settled);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(settled).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("stays quiet once its signal aborts", async () => {
    const controller = new AbortController();
    const reading = read(() => Promise.reject(new Error("aborted")), controller.signal);
    controller.abort();

    expect(await reading).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });
});
