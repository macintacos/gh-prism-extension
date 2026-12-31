import { describe, expect, it, vi } from "vitest";
import { commitReview, type ReviewSources } from "../../../entrypoints/content/guide/review";
import type { PrCommit, PrCommits } from "../../../utils/github/pr-commits";
import type { PrRef } from "../../../utils/github/pr-ref";

const pr: PrRef = { kind: "pr", owner: "o", repo: "r", number: 7 };
const [A, B, C] = ["a", "b", "c"].map((digit) => digit.repeat(40)) as [string, string, string];

const commit = (sha: string): PrCommit => ({
  sha,
  title: `commit ${sha[0]}`,
  bodyHtml: "",
  authoredAt: "2026-11-14T22:04:17Z",
  authors: [],
  isMerge: false,
});
const listOf = (...shas: string[]): PrCommits => ({ commits: shas.map(commit), truncated: false });

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup({
  marked = [] as string[],
  ...sources
}: Partial<ReviewSources> & { marked?: string[] } = {}) {
  const marks = new Set(marked);
  const all = {
    commits: vi.fn(async () => listOf(A, B, C) as PrCommits | undefined),
    sizes: vi.fn(async () => undefined),
    marks: {
      read: vi.fn(async () => new Set(marks)),
      mark: vi.fn(async (_pr: string, sha: string, on: boolean) => {
        if (on) marks.add(sha);
        else marks.delete(sha);
      }),
    },
    ...sources,
  } satisfies ReviewSources;
  return { review: commitReview(pr, all), sources: all, marks };
}

describe("commitReview", () => {
  it("knows its commits and what was reviewed once read", async () => {
    const { review } = setup({ marked: [A] });
    expect(review.commits).toBeUndefined();

    expect(await review.read()).toBe(true);

    expect(review.commits?.map(({ sha }) => sha)).toEqual([A, B, C]);
    expect(review.reviewed).toEqual(new Set([A]));
    expect(review.next()).toBe(B);
  });

  it("answers a second read from the first, and picks up a push behind it", async () => {
    const commits = vi
      .fn<ReviewSources["commits"]>()
      .mockResolvedValueOnce(listOf(A))
      .mockResolvedValueOnce(listOf(A, B));
    const { review } = setup({ commits });
    await review.read();
    const changed = vi.fn();
    review.follow(changed, new AbortController().signal);

    expect(await review.read()).toBe(true);

    await vi.waitFor(() => expect(review.commits).toHaveLength(2));
    expect(changed).toHaveBeenCalled();
  });

  it("keeps the very list it has when a later read finds the same commits", async () => {
    const { review, sources } = setup();
    await review.read();
    const known = review.commits;
    const changed = vi.fn();
    review.follow(changed, new AbortController().signal);

    await review.read();

    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
    expect(sources.commits).toHaveBeenCalledTimes(2);
    expect(review.commits).toBe(known);
  });

  it("sends one request for reads that overlap", async () => {
    const { review, sources } = setup();

    await Promise.all([review.read(), review.read()]);

    expect(sources.commits).toHaveBeenCalledTimes(1);
  });

  it("answers false when the list can't be read, and tries again when asked", async () => {
    const commits = vi
      .fn<ReviewSources["commits"]>()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(listOf(A));
    const { review } = setup({ commits });

    expect(await review.read()).toBe(false);
    expect(await review.read()).toBe(true);
  });

  it("keeps the list it has when a later read fails", async () => {
    const commits = vi
      .fn<ReviewSources["commits"]>()
      .mockResolvedValueOnce(listOf(A))
      .mockResolvedValue(undefined);
    const { review } = setup({ commits });
    await review.read();

    expect(await review.read()).toBe(true);
    await vi.waitFor(() => expect(commits).toHaveBeenCalledTimes(2));

    expect(review.commits).toHaveLength(1);
  });

  it("marks a commit reviewed at once, saves it, and tells its followers", async () => {
    const { review, marks } = setup();
    await review.read();
    const changed = vi.fn();
    review.follow(changed, new AbortController().signal);

    review.mark(A, true);

    expect(review.reviewed).toEqual(new Set([A]));
    expect(changed).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(marks).toEqual(new Set([A])));

    review.mark(A, false);
    expect(review.reviewed).toEqual(new Set());
    await vi.waitFor(() => expect(marks).toEqual(new Set()));
  });

  it("keeps a mark made while an earlier read is still out", async () => {
    const marks = { read: async () => new Set<string>(), mark: async () => {} };
    const { review } = setup({ marks });
    await review.read();
    const again = vi.fn();
    review.follow(again, new AbortController().signal);

    void review.read();
    review.mark(A, true);
    await vi.waitFor(() => expect(again).toHaveBeenCalledTimes(2));

    expect(review.reviewed).toEqual(new Set([A]));
  });

  it("stops telling a follower once its signal aborts", async () => {
    const { review } = setup();
    await review.read();
    const changed = vi.fn();
    const following = new AbortController();
    review.follow(changed, following.signal);

    following.abort();
    review.mark(A, true);

    expect(changed).not.toHaveBeenCalled();
  });

  it("finds a listed commit by an abbreviated SHA", async () => {
    const { review } = setup();
    await review.read();

    expect(review.find("bbbbbbb")?.sha).toBe(B);
    expect(review.find("ddddddd")).toBeUndefined();
  });

  it("counts the commits' sizes once, however often it is asked", async () => {
    const sizes = vi.fn(async () => ({ [A]: { files: 1, added: 2, removed: 3 } }));
    const { review } = setup({ sizes });
    await review.read();

    review.readSizes();
    review.readSizes();
    await vi.waitFor(() => expect(review.sizes[A]).toEqual({ files: 1, added: 2, removed: 3 }));

    expect(sizes).toHaveBeenCalledTimes(1);
  });

  it("asks for the sizes again after a read of them failed", async () => {
    const sizes = vi
      .fn<ReviewSources["sizes"]>()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ [A]: { files: 1, added: 2, removed: 3 } });
    const { review } = setup({ sizes });
    await review.read();

    review.readSizes();
    await settle();
    review.readSizes();
    await settle();

    expect(review.sizes[A]?.files).toBe(1);
  });

  it("asks for the sizes again once a push has changed the commits", async () => {
    const commits = vi
      .fn<ReviewSources["commits"]>()
      .mockResolvedValueOnce(listOf(A))
      .mockResolvedValue(listOf(A, B));
    const sizes = vi
      .fn<ReviewSources["sizes"]>()
      .mockResolvedValueOnce({ [A]: { files: 1, added: 2, removed: 3 } })
      .mockResolvedValueOnce({ [B]: { files: 4, added: 5, removed: 6 } });
    const { review } = setup({ commits, sizes });
    await review.read();
    review.readSizes();
    await review.read();
    await settle();

    review.readSizes();
    await settle();

    expect(review.sizes[B]?.files).toBe(4);
  });

  it("takes another tab's change to a commit this tab marked, once the mark was saved", async () => {
    const { review, marks } = setup();
    await review.read();
    review.mark(A, true);
    await settle();

    marks.delete(A);
    await review.read();
    await settle();

    expect(review.reviewed).toEqual(new Set());
  });

  it("keeps a mark over a read that began before it was saved", async () => {
    let answer = (_: ReadonlySet<string>) => {};
    const read = vi
      .fn<ReviewSources["marks"]["read"]>()
      .mockResolvedValueOnce(new Set())
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const { review } = setup({ marks: { read, mark: vi.fn(async () => {}) } });
    await review.read();

    void review.read();
    review.mark(A, true);
    await settle();
    answer(new Set());
    await settle();

    expect(review.reviewed).toEqual(new Set([A]));
  });

  it("opens the commit an abbreviated SHA names by its full one, and tells its followers", async () => {
    const { review } = setup();
    await review.read();
    const changed = vi.fn();
    review.follow(changed, new AbortController().signal);

    review.setOpen("bbbbbbb");

    expect(review.open).toBe(B);
    expect(changed).toHaveBeenCalledOnce();
  });

  it("names a commit opened before the list was read in full once it is", async () => {
    const { review } = setup();

    review.setOpen("bbbbbbb");
    await review.read();

    expect(review.open).toBe(B);
  });
});
