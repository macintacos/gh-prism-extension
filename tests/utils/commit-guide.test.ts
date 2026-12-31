import { describe, expect, it } from "vitest";
import {
  capitalized,
  type GuideCommit,
  isSettled,
  keepReviewed,
  nextToReview,
  reviewedIn,
  reviewProgress,
} from "../../utils/commit-guide";

const commit = (sha: string, isMerge = false): GuideCommit => ({ sha, isMerge });
const commits = [commit("a"), commit("b"), commit("m", true), commit("c")];

describe("nextToReview", () => {
  it("starts at the oldest commit not yet reviewed", () => {
    expect(nextToReview(commits, new Set())).toBe("a");
    expect(nextToReview(commits, new Set(["a"]))).toBe("b");
  });

  it("goes on from a commit, passing over reviewed ones and merges", () => {
    expect(nextToReview(commits, new Set(["a", "b"]), "b")).toBe("c");
  });

  it("wraps round to a commit skipped earlier", () => {
    expect(nextToReview(commits, new Set(["b", "c"]), "c")).toBe("a");
  });

  it("finds none once every commit but the merges is reviewed", () => {
    expect(nextToReview(commits, new Set(["a", "b", "c"]), "c")).toBeUndefined();
  });

  it("never answers the commit it goes on from", () => {
    expect(nextToReview(commits, new Set(["a", "b"]), "c")).toBeUndefined();
  });

  it("starts from the oldest when the commit it goes on from has left the pull request", () => {
    expect(nextToReview(commits, new Set(["a"]), "gone")).toBe("b");
  });
});

describe("isSettled", () => {
  it.each([
    ["a reviewed commit", commit("a"), true],
    ["a merge, which nobody reviews", commit("m", true), true],
    ["a commit yet to review", commit("b"), false],
  ])("answers for %s", (_, asked, settled) => {
    expect(isSettled(asked, new Set(["a"]))).toBe(settled);
  });
});

describe("reviewProgress", () => {
  it("counts the commits there are to review, not merges or commits no longer in the list", () => {
    expect(reviewProgress(commits, new Set(["a", "m", "gone"]))).toEqual({ reviewed: 1, total: 3 });
  });
});

describe("capitalized", () => {
  it.each([
    ["group gh-prism's diff settings", "Group gh-prism's diff settings"],
    ["auto-scroll a drag", "Auto-scroll a drag"],
    ["don't rebase", "Don't rebase"],
    ["Already fine", "Already fine"],
  ])("writes %j as %j", (title, expected) => {
    expect(capitalized(title)).toBe(expected);
  });

  it.each(["iOS build", "index.ts moves", "readFile twice", "`npm` is gone", "v2 of it", "x_y"])(
    "leaves %j, which opens with a name, as written",
    (title) => {
      expect(capitalized(title)).toBe(title);
    },
  );
});

describe("the reviewed commits kept in storage", () => {
  it("answers what was kept for each pull request", () => {
    const kept = keepReviewed(keepReviewed(undefined, "o/r#1", ["a"]), "o/r#2", ["b", "c"]);

    expect(reviewedIn(kept, "o/r#1")).toEqual(new Set(["a"]));
    expect(reviewedIn(kept, "o/r#2")).toEqual(new Set(["b", "c"]));
    expect(reviewedIn(kept, "o/r#3")).toEqual(new Set());
  });

  it("drops a pull request with nothing reviewed", () => {
    expect(keepReviewed(keepReviewed(undefined, "o/r#1", ["a"]), "o/r#1", [])).toEqual([]);
  });

  it("forgets the pull requests reviewed longest ago past its limit", () => {
    let kept = keepReviewed(undefined, "o/r#0", ["a"]);
    for (let number = 1; number <= 100; number++) kept = keepReviewed(kept, `o/r#${number}`, ["a"]);

    expect(kept).toHaveLength(100);
    expect(reviewedIn(kept, "o/r#0")).toEqual(new Set());
    expect(reviewedIn(kept, "o/r#100")).toEqual(new Set(["a"]));
  });

  it.each([null, "x", {}, [null, 3, { pr: "o/r#1" }, { pr: "o/r#1", shas: "a" }]])(
    "reads a stored value of another shape, %j, as nothing reviewed",
    (saved) => {
      expect(reviewedIn(saved, "o/r#1")).toEqual(new Set());
      expect(keepReviewed(saved, "o/r#1", ["a"])).toEqual([{ pr: "o/r#1", shas: ["a"] }]);
    },
  );
});
