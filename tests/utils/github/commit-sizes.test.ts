import { describe, expect, it } from "vitest";
import { commitSizeCounter } from "../../../utils/github/commit-sizes";

const [FIRST, SECOND] = ["a".repeat(40), "b".repeat(40)] as const;

const mail = (sha: string, message: string, ...diffs: string[]) =>
  [
    `From ${sha} Mon Sep 17 00:00:00 2001`,
    "From: Octo Cat <octocat@example.com>",
    "Date: Sat, 14 Nov 2026 21:48:08 -0500",
    `Subject: [PATCH] ${message}`,
    "",
    "---",
    " a.ts | 3 ++-",
    " 1 file changed, 2 insertions(+), 1 deletion(-)",
    "",
    ...diffs,
    "-- ",
    "2.51.0",
    "",
    "",
  ].join("\n");

const file = (path: string, ...hunks: string[]) =>
  [
    `diff --git a/${path} b/${path}`,
    "index 1111111..2222222 100644",
    `--- a/${path}`,
    `+++ b/${path}`,
    ...hunks,
  ].join("\n");

const HUNK = ["@@ -1,3 +1,4 @@", " a", "-b", "+B", "+c", " d"].join("\n");

function sizesOf(patch: string, chunk = patch.length) {
  const counter = commitSizeCounter();
  for (let start = 0; start < patch.length; start += chunk)
    counter.push(patch.slice(start, start + chunk));
  return counter.sizes();
}

describe("commitSizeCounter", () => {
  it("counts each commit's files, and the lines it adds and removes", () => {
    const patch =
      mail(FIRST, "one", file("a.ts", HUNK), file("b.ts", HUNK, HUNK)) +
      mail(SECOND, "two", file("a.ts", HUNK));

    expect(sizesOf(patch)).toEqual({
      [FIRST]: { files: 2, added: 6, removed: 3 },
      [SECOND]: { files: 1, added: 2, removed: 1 },
    });
  });

  it("counts the same however the patch is cut into chunks", () => {
    const patch = mail(FIRST, "one", file("a.ts", HUNK)) + mail(SECOND, "two", file("b.ts", HUNK));

    for (const chunk of [1, 7, 64]) expect(sizesOf(patch, chunk)).toEqual(sizesOf(patch));
  });

  it("reads a line of the file as its content, whatever it looks like", () => {
    const hunk = [
      "@@ -1,3 +1,3 @@",
      ` From ${SECOND} Mon Sep 17 00:00:00 2001`,
      "--- a/old",
      "+++ b/new",
      " diff --git a/x b/x",
    ].join("\n");

    expect(sizesOf(mail(FIRST, "one", file("a.patch", hunk)))).toEqual({
      [FIRST]: { files: 1, added: 1, removed: 1 },
    });
  });

  it("counts a file with no lines: a rename, a mode change, or a binary", () => {
    const binary =
      "diff --git a/x.png b/x.png\nindex 1..2 100644\nBinary files a/x.png and b/x.png differ";
    const rename = "diff --git a/a b/b\nsimilarity index 100%\nrename from a\nrename to b";

    expect(sizesOf(mail(FIRST, "one", binary, rename))).toEqual({
      [FIRST]: { files: 2, added: 0, removed: 0 },
    });
  });

  it("skips the no-newline marker, which is no line of the file", () => {
    const hunk = [
      "@@ -1 +1 @@",
      "-a",
      "\\ No newline at end of file",
      "+b",
      "\\ No newline at end of file",
    ].join("\n");

    expect(sizesOf(mail(FIRST, "one", file("a", hunk), file("b", HUNK)))).toEqual({
      [FIRST]: { files: 2, added: 3, removed: 2 },
    });
  });

  it("finds no commit in anything else", () => {
    expect(sizesOf("<!DOCTYPE html>\n<html></html>\n")).toEqual({});
  });
});
