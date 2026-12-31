import { describe, expect, it, onTestFinished, vi } from "vitest";
import type { FilesRoute } from "../../../utils/github/files-route";
import type { PrFileDiff } from "../../../utils/github/pr-diff";
import type { DiffPin, DiffRef, PrRef } from "../../../utils/github/pr-ref";
import type {
  PrFileContentResult,
  PrFilesResult,
  PrHeadFileResult,
} from "../../../utils/github/pr-source";
import type { FileIntentStore, IntentCache } from "../../../utils/intent/cache";
import {
  type FileIntent,
  type FileLines,
  HEAD_READS_AT_ONCE,
  type IntentResult,
  type IntentSection,
  type IntentSources,
  intentFor,
  type Placement,
  readIntent,
} from "../../../utils/intent/read";
import { lines } from "../../fixtures/head-scan";

const pr: PrRef = { kind: "pr", owner: "macintacos", repo: "gh-prism-sandbox", number: 1 };
const route: FilesRoute = { diff: pr, commitFiltered: false };

const whole = (section: IntentSection): Placement => ({ kind: "whole", section });

const unreadable: PrFileContentResult = { ok: false, problem: "failed" };

const modified = (path: string, patch: string): PrFileDiff => ({
  kind: "text",
  path,
  status: "modified",
  patch,
});

const parserPatch = lines(
  "@@ -1,2 +1,2 @@",
  "-/// Blank lines are dropped.",
  "+/// Blank and whitespace-only lines are dropped.",
  " pub fn parse(input: &str) -> Vec<String> {",
);

const renderPatch = lines(
  "@@ -2,2 +2,2 @@",
  " pub fn render(items: &[String]) -> String {",
  "-    items.len()",
  "+    items.len() + 1",
);
const renderHead = lines(
  "use std::fmt;",
  "pub fn render(items: &[String]) -> String {",
  "    items.len() + 1",
  "}",
);

// Hunk 1 is docs; hunk 2 opens at line 24, inside the block that line 1 opens, so only the head decides it.
const notesPatch = lines(
  "@@ -1,7 +1,7 @@",
  " /*",
  " Design notes for the fixture engine.",
  " The engine reads text and splits it into lines.",
  "-Each line is trimmed before anything else happens.",
  "+Each line is trimmed of surrounding whitespace first.",
  " Empty lines never reach the limit check.",
  " The limit counts kept lines, not input lines.",
  " Rendering happens after the limit is applied.",
  "@@ -24,7 +24,7 @@ Notes like these are for maintainers.",
  " They change rarely and stay in prose.",
  " Nothing here is real; it stages review scenarios.",
  " Line wrapping in these notes is deliberate.",
  "-Each sentence sits on its own line.",
  "+Every sentence sits on a line of its own.",
  " That keeps diffs of this comment narrow.",
  " End of design notes.",
  " */",
);
const notesHead = lines("/*", "Design notes for the fixture engine.");

// The `mod tests` block spans head lines 5 to 13, with its `#[cfg(test)]` widened in.
const versionHead = lines(
  "pub fn version() -> &'static str {",
  '    "0.1.0"',
  "}",
  "",
  "#[cfg(test)]",
  "mod tests {",
  "    use super::*;",
  "",
  "    #[test]",
  "    fn reports_version() {",
  '        assert_eq!(version(), "0.2.0");',
  "    }",
  "}",
);
const pinnedHead = lines(
  "pub fn version() -> &'static str {",
  '    "0.1.0"',
  "}",
  "",
  "#[cfg(test)]",
  "mod tests {",
  "    use super::*;",
  "",
  "    #[test]",
  "    fn reports_version() {",
  '        let expected = "0.2.0"; /* pinned */',
  "        assert_eq!(version(), expected);",
  "    }",
  "}",
);

const versionTestPatch = lines(
  "@@ -10,3 +10,3 @@",
  "     fn reports_version() {",
  '-        assert_eq!(version(), "0.1.0");',
  '+        assert_eq!(version(), "0.2.0");',
  "     }",
);
// The `*/` makes the hunk ambiguous until the head says whether line 10 starts inside a comment.
const pinnedTestPatch = lines(
  "@@ -10,3 +10,3 @@",
  "     fn reports_version() {",
  '-        let expected = "0.1.0"; /* pinned */',
  '+        let expected = "0.2.0"; /* pinned */',
  "         assert_eq!(version(), expected);",
);
const commentTestPatch = lines(
  "@@ -10,3 +10,3 @@",
  "     fn reports_version() {",
  "-        // checks the pinned value",
  "+        // checks the version",
  "     }",
);

const describePatch = lines(
  "@@ -1,1 +1,2 @@",
  " import { parse } from './parse';",
  "+describe('parses', () => {",
);

// The sandbox's src/render.rs: a code hunk and a doc-comment hunk.
const renderCodeAndDocPatch = lines(
  "@@ -2,7 +2,7 @@ pub fn render(items: &[String]) -> String {",
  " pub fn render(items: &[String]) -> String {",
  "     items",
  "         .iter()",
  '-        .map(|item| format!("- {item}"))',
  '+        .map(|item| format!("* {item}"))',
  "         .collect::<Vec<_>>()",
  '         .join("\\n")',
  " }",
  "@@ -22,7 +22,7 @@ pub fn blank() -> String {",
  "     String::new()",
  " }",
  " ",
  "-/// Renders a count summary.",
  '+/// Renders a count summary such as "3 items".',
  " pub fn summary(count: usize) -> String {",
  '     format!("{count} items")',
  " }",
);
const renderCodeAndDocHead = lines(
  "use std::fmt;",
  "pub fn render(items: &[String]) -> String {",
  "    items",
  "        .iter()",
  '        .map(|item| format!("* {item}"))',
  "        .collect::<Vec<_>>()",
  '        .join("\\n")',
  "}",
  "",
  "pub fn count(items: &[String]) -> usize {",
  "    items.len()",
  "}",
  "",
  "pub fn trim(text: &str) -> &str {",
  "    text.trim()",
  "}",
  "",
  "pub fn one() -> u8 {",
  "    1",
  "}",
  "pub fn blank() -> String {",
  "    String::new()",
  "}",
  "",
  '/// Renders a count summary such as "3 items".',
  "pub fn summary(count: usize) -> String {",
  '    format!("{count} items")',
  "}",
);

const engineDocsAndTestsPatch = lines(
  "@@ -1,2 +1,2 @@",
  "-//! Engine docs.",
  "+//! Engine docs for maintainers.",
  " pub fn run() -> u8 {",
  "@@ -10 +10 @@",
  "-        assert_eq!(run(), 1);",
  "+        assert_eq!(run(), 2);",
);
const engineDocsAndTestsHead = lines(
  "//! Engine docs for maintainers.",
  "pub fn run() -> u8 {",
  "    2",
  "}",
  "",
  "#[cfg(test)]",
  "mod tests {",
  "    #[test]",
  "    fn runs() {",
  "        assert_eq!(run(), 2);",
  "    }",
  "}",
);

const engineDocsCodeAndTestsPatch = lines(
  "@@ -1,2 +1,2 @@",
  "-//! Engine docs.",
  "+//! Engine docs for maintainers.",
  " pub fn run() -> u8 {",
  "@@ -3 +3 @@",
  "-    1",
  "+    2",
  "@@ -10 +10 @@",
  "-        assert_eq!(run(), 1);",
  "+        assert_eq!(run(), 2);",
);

const testsOnlyDocPatch = lines(
  "@@ -3 +3 @@",
  "-    /// Checks the pinned value.",
  "+    /// Checks the version.",
  "@@ -6 +6 @@",
  '-        assert_eq!(version(), "0.1.0");',
  '+        assert_eq!(version(), "0.2.0");',
);
const testsOnlyDocHead = lines(
  "#[cfg(test)]",
  "mod tests {",
  "    /// Checks the version.",
  "    #[test]",
  "    fn reports_version() {",
  '        assert_eq!(version(), "0.2.0");',
  "    }",
  "}",
);

const codeAndTestDocPatch = lines(
  "@@ -2 +2 @@",
  "-    2",
  "+    3",
  "@@ -7 +7 @@",
  "-    /// Checks the pinned value.",
  "+    /// Checks the value.",
);
const codeAndTestDocHead = lines(
  "pub fn run() -> u8 {",
  "    3",
  "}",
  "",
  "#[cfg(test)]",
  "mod tests {",
  "    /// Checks the value.",
  "    #[test]",
  "    fn runs() {",
  "        assert_eq!(run(), 3);",
  "    }",
  "}",
);

// Hunk 1 is a gutter-only block-comment change that needs the head; hunk 2 is a `///` line in `mod tests`.
const allDocsPatch = lines(
  "@@ -2,3 +2,3 @@",
  " * Returns the first line.",
  "-* Trims surrounding whitespace.",
  "+* Trims surrounding whitespace and blank lines.",
  " * Empty input gives an empty string.",
  "@@ -14 +14 @@",
  "-    /// Checks the pinned value.",
  "+    /// Checks the version.",
);
const allDocsHead = lines(
  "/**",
  " * Returns the first line.",
  " * Trims surrounding whitespace and blank lines.",
  " * Empty input gives an empty string.",
  " */",
  "pub fn first(input: &str) -> &str {",
  '    input.lines().next().unwrap_or("")',
  "}",
  "",
  "#[cfg(test)]",
  "mod tests {",
  "    use super::*;",
  "",
  "    /// Checks the version.",
  "    #[test]",
  "    fn reports_first() {",
  '        assert_eq!(first("a"), "a");',
  "    }",
  "}",
);

const goNeedsContentPatch = lines(
  "@@ -4,3 +4,3 @@",
  " * Returns the first line.",
  "-* Trims surrounding whitespace.",
  "+* Trims surrounding whitespace and blank lines.",
  " * Empty input gives an empty string.",
  "@@ -9 +9 @@",
  "-\treturn parse(input)",
  "+\treturn parse(input, true)",
);
const goNeedsContentHead = lines(
  "package engine",
  "",
  "/**",
  "* Returns the first line.",
  "* Trims surrounding whitespace and blank lines.",
  "* Empty input gives an empty string.",
  "*/",
  "func First(input string) string {",
  "\treturn parse(input, true)",
  "}",
);

const goCodeAndDocPatch = lines(
  "@@ -2 +2 @@",
  "-\treturn parse(input)",
  "+\treturn parse(input, true)",
  "@@ -10 +10 @@",
  "-// Run keeps the first lines.",
  "+// Run keeps the first non-blank lines.",
);

const mixedGoPatch = lines(
  "@@ -1,2 +1,2 @@",
  "-// Run keeps lines.",
  "-func Run() int { return 1 }",
  "+// Run keeps the first lines.",
  "+func Run() int { return 2 }",
);
const mixedGoHead = lines("// Run keeps the first lines.", "func Run() int { return 2 }");

const mixedAndDocsGoPatch = lines(
  mixedGoPatch,
  "@@ -10 +10 @@",
  "-// Parse keeps the first lines.",
  "+// Parse keeps the first non-blank lines.",
);
const mixedAndDocsGoHead = lines(
  "// Run keeps the first lines.",
  "func Run() int { return 2 }",
  "",
  "func a() {}",
  "",
  "func b() {}",
  "",
  "func c() {}",
  "",
  "// Parse keeps the first non-blank lines.",
  "func Parse() {}",
);

// The hunk opens at line 3, inside the block comment line 1 opens.
const openerAbovePatch = lines(
  "@@ -3,3 +3,3 @@",
  "-Run keeps lines.",
  "+Run keeps the first lines.",
  " */",
  "-func Run() int { return 1 }",
  "+func Run() int { return 2 }",
);
const openerAboveHead = lines(
  "/*",
  "Design notes.",
  "Run keeps the first lines.",
  "*/",
  "func Run() int { return 2 }",
);

// The first hunk is prose with no delimiter in view, which the patch alone reads as code.
const proseAndOpenerAbovePatch = lines(
  "@@ -2 +2 @@",
  "-Design notes.",
  "+Design notes kept.",
  "@@ -6,3 +6,3 @@",
  "-Run keeps lines.",
  "+Run keeps the first lines.",
  " */",
  "-func Run() int { return 1 }",
  "+func Run() int { return 2 }",
);
const proseAndOpenerAboveHead = lines(
  "/*",
  "Design notes kept.",
  "*/",
  "func a() {}",
  "/*",
  "Run keeps the first lines.",
  "*/",
  "func Run() int { return 2 }",
);

const mixedTestBlockPatch = lines(
  "@@ -7,2 +7,2 @@",
  "-    // checks the pinned value",
  '-    fn reports_version() { assert_eq!(version(), "0.1.0"); }',
  "+    // checks the version",
  '+    fn reports_version() { assert_eq!(version(), "0.2.0"); }',
);
const mixedTestBlockHead = lines(
  "pub fn version() -> &'static str {",
  '    "0.2.0"',
  "}",
  "",
  "#[cfg(test)]",
  "mod tests {",
  "    // checks the version",
  '    fn reports_version() { assert_eq!(version(), "0.2.0"); }',
  "}",
);

const mixedAndTestsPatch = lines(
  "@@ -1,3 +1,3 @@",
  "-/// Runs.",
  "+/// Runs it.",
  " pub fn run() -> u8 {",
  "-    1",
  "+    2",
  "@@ -8,3 +8,3 @@",
  "-    // checks run",
  "+    // checks that it runs",
  "     #[test]",
  "-    fn runs() { assert_eq!(run(), 1); }",
  "+    fn runs() { assert_eq!(run(), 2); }",
);
const mixedAndTestsHead = lines(
  "/// Runs it.",
  "pub fn run() -> u8 {",
  "    2",
  "}",
  "",
  "#[cfg(test)]",
  "mod tests {",
  "    // checks that it runs",
  "    #[test]",
  "    fn runs() { assert_eq!(run(), 2); }",
  "}",
);

const headSha = "c".repeat(40);

/** A full blob id that `headBlob`, a diff's abbreviated one, abbreviates. */
const blobOf = (headBlob = "") => headBlob.padEnd(40, "0");

/**
 * A client listing `files` whose head reads answer `content`, with the blob id each file has at
 * the head of `readAt`: by default the diff's own, as a client at the diff's head reads.
 */
function fakeClient(
  files: PrFilesResult,
  content: PrFileContentResult,
  prefix = content,
  readAt = files,
) {
  const blobs = new Map(readAt.ok ? readAt.files.map((file) => [file.path, file.headBlob]) : []);
  return {
    files: vi.fn(async () => (files.ok ? { ...files, headSha } : files)),
    fileContent: vi.fn(
      async (path: string): Promise<PrHeadFileResult> =>
        content.ok ? { ...content, blob: blobOf(blobs.get(path)) } : content,
    ),
    filePrefix: vi.fn(async (_path: string) => prefix),
    structural: vi.fn(async (_path: string) => ({
      ok: false as const,
      problem: "failed" as const,
    })),
    commitSizes: vi.fn(),
    close: vi.fn(),
  };
}

describe("readIntent", () => {
  it("returns a files() failure as is", async () => {
    const client = fakeClient({ ok: false, problem: "rate-limited" }, unreadable);

    expect(await readIntent(client)).toEqual({ ok: false, problem: "rate-limited" });
  });

  it("reports no progress when files() fails", async () => {
    const client = fakeClient({ ok: false, problem: "rate-limited" }, unreadable);
    const onProgress = vi.fn();

    await readIntent(client, onProgress);

    expect(onProgress).not.toHaveBeenCalled();
  });

  it("reports progress from zero once files() succeeds, then once per file", async () => {
    const client = fakeClient(
      {
        ok: true,
        files: [
          modified("src/parser.rs", parserPatch),
          { kind: "binary", path: "web/public/logo.png", status: "added" },
          modified("src/render.rs", renderPatch),
        ],
      },
      { ok: true, text: renderHead },
    );
    const onProgress = vi.fn();

    await readIntent(client, onProgress);

    expect(onProgress.mock.calls).toEqual([
      [{ checked: 0, total: 3 }],
      [{ checked: 1, total: 3 }],
      [{ checked: 2, total: 3 }],
      [{ checked: 3, total: 3 }],
    ]);
  });

  it("counts each file's lines from its patch, and marks a binary file as binary", async () => {
    const client = fakeClient(
      {
        ok: true,
        files: [
          { kind: "binary", path: "web/public/logo.png", status: "added" },
          { kind: "text", path: "b.txt", previousPath: "a.txt", status: "renamed", patch: "" },
          {
            kind: "text",
            path: "src/old.rs",
            status: "deleted",
            patch: lines("@@ -1,3 +0,0 @@", "-a", "-b", "-c"),
          },
        ],
      },
      unreadable,
    );

    const result = await readIntent(client);

    if (!result.ok) throw new Error(result.problem);
    expect(result.lines).toEqual(
      new Map<string, FileLines>([
        ["web/public/logo.png", "binary"],
        ["b.txt", { added: 0, removed: 0 }],
        ["src/old.rs", { added: 0, removed: 3 }],
      ]),
    );
  });

  it.each(["src/parser.rs", "tests/parser.rs"])(
    "lists %s, whose every change is a comment, without reading its content",
    async (path) => {
      const client = fakeClient({ ok: true, files: [modified(path, parserPatch)] }, unreadable);

      expect(await readIntent(client)).toEqual({
        ok: true,
        placements: new Map([[path, whole("docs")]]),
        lines: new Map([[path, { added: 1, removed: 1 }]]),
        commentLines: new Map(),
      });
      expect(client.fileContent).not.toHaveBeenCalled();
    },
  );

  it("leaves out a file with a code change outside the inline-test rule, without reading its content", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/render.go", renderPatch)] },
      unreadable,
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map(),
      lines: new Map([["src/render.go", { added: 1, removed: 1 }]]),
      commentLines: new Map(),
    });
    expect(client.fileContent).not.toHaveBeenCalled();
  });

  it("reads a Rust file's head once, and leaves it out when no hunk is inside a test block", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/render.rs", renderPatch)] },
      { ok: true, text: renderHead },
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map(),
      lines: new Map([["src/render.rs", { added: 1, removed: 1 }]]),
      commentLines: new Map(),
    });
    expect(client.fileContent).toHaveBeenCalledTimes(1);
    expect(client.fileContent).toHaveBeenCalledWith("src/render.rs");
  });

  it("reads a needs-content file's head text once, and lists the file when that text settles it", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/notes.rs", notesPatch)] },
      { ok: true, text: notesHead },
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map([["src/notes.rs", whole("docs")]]),
      lines: new Map([["src/notes.rs", { added: 2, removed: 2 }]]),
      commentLines: new Map(),
    });
    expect(client.fileContent).toHaveBeenCalledTimes(1);
    expect(client.fileContent).toHaveBeenCalledWith("src/notes.rs");
  });

  it.each(["src/notes.rs", "tests/notes.rs"])(
    "keeps needs-content %s in its path section when its content can't be read, counting the comment lines its patch settles",
    async (path) => {
      const client = fakeClient({ ok: true, files: [modified(path, notesPatch)] }, unreadable);

      expect(await readIntent(client)).toEqual({
        ok: true,
        placements: new Map(),
        lines: new Map([[path, { added: 2, removed: 2 }]]),
        commentLines: new Map([[path, { added: 1, removed: 1 }]]),
      });
    },
  );

  it("maps a Rust implementation file whose only hunk is inside `mod tests` to tests", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/lib.rs", versionTestPatch)] },
      { ok: true, text: versionHead },
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map([["src/lib.rs", whole("tests")]]),
      lines: new Map([["src/lib.rs", { added: 1, removed: 1 }]]),
      commentLines: new Map(),
    });
  });

  it("reads a file that needs content for both rules exactly once", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/engine.rs", pinnedTestPatch)] },
      { ok: true, text: pinnedHead },
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map([["src/engine.rs", whole("tests")]]),
      lines: new Map([["src/engine.rs", { added: 1, removed: 1 }]]),
      commentLines: new Map(),
    });
    expect(client.fileContent).toHaveBeenCalledTimes(1);
  });

  it("maps a comment-only change inside a test block to docs without reading its content", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/lib.rs", commentTestPatch)] },
      unreadable,
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map([["src/lib.rs", whole("docs")]]),
      lines: new Map([["src/lib.rs", { added: 1, removed: 1 }]]),
      commentLines: new Map(),
    });
    expect(client.fileContent).not.toHaveBeenCalled();
  });

  it("leaves out a test-block file whose content can't be read, and stays ok", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/lib.rs", versionTestPatch)] },
      unreadable,
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map(),
      lines: new Map([["src/lib.rs", { added: 1, removed: 1 }]]),
      commentLines: new Map(),
    });
  });

  it("reads only a prefix of a renamed file, settles a JavaScript file from its patch, and never reads a test-directory file", async () => {
    const client = fakeClient(
      {
        ok: true,
        files: [
          modified("src/parser.js", describePatch),
          modified("tests/foo.rs", versionTestPatch),
          {
            kind: "text",
            path: "src/lib.rs",
            previousPath: "src/old.rs",
            status: "renamed",
            patch: versionTestPatch,
          },
        ],
      },
      { ok: true, text: versionHead },
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map(),
      lines: new Map([
        ["src/parser.js", { added: 1, removed: 0 }],
        ["tests/foo.rs", { added: 1, removed: 1 }],
        ["src/lib.rs", { added: 1, removed: 1 }],
      ]),
      commentLines: new Map(),
    });
    expect(client.fileContent).not.toHaveBeenCalled();
    expect(client.filePrefix.mock.calls).toEqual([["src/lib.rs"]]);
  });

  it("never reads a binary file", async () => {
    const client = fakeClient(
      {
        ok: true,
        files: [{ kind: "binary", path: "web/public/logo.png", status: "added" }],
      },
      unreadable,
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map(),
      lines: new Map([["web/public/logo.png", "binary"]]),
      commentLines: new Map(),
    });
    expect(client.fileContent).not.toHaveBeenCalled();
  });

  /** The patch git writes for `text` as an added file. */
  const addedPatch = (text: string): string => {
    const ended = text.endsWith("\n");
    const added = (ended ? text.slice(0, -1) : text).split("\n").map((line) => `+${line}`);
    return lines(
      `@@ -0,0 +1,${added.length} @@`,
      ...added,
      ...(ended ? [] : ["\\ No newline at end of file"]),
    );
  };

  const addedHeads: readonly [
    path: string,
    head: string,
    Placement | undefined,
    comments?: object,
  ][] = [
    [
      "src/engine.rs",
      lines(
        "/// Adds one.",
        "pub fn add(a: i32) -> i32 {",
        "    a + 1",
        "}",
        "",
        "#[cfg(test)]",
        "mod tests {",
        "    #[test]",
        "    fn adds() {",
        "        assert_eq!(super::add(1), 2);",
        "    }",
        "}",
      ),
      undefined,
      { added: 1, removed: 0 },
    ],
    [
      "src/checks.rs",
      lines(
        "/// Checks the engine.",
        "#[cfg(test)]",
        "mod tests {",
        "    #[test]",
        "    fn runs() {",
        "        assert_eq!(1 + 1, 2);",
        "    }",
        "}",
      ),
      whole("tests"),
    ],
    [
      "src/engine.py",
      lines(
        "def add(a):",
        '    """Adds one."""',
        "    return a + 1",
        "",
        "",
        "def test_add():",
        "    assert add(1) == 2",
      ),
      undefined,
      { added: 1, removed: 0 },
    ],
    [
      "src/checks.py",
      lines(
        "class TestEngine:",
        '    """Checks the engine."""',
        "",
        "    def test_runs(self):",
        "        assert 1 + 1 == 2",
      ),
      whole("tests"),
    ],
    [
      "src/engine.ts",
      lines(
        "/** Adds one. */",
        "export const add = (a: number) => a + 1;",
        "",
        'describe("add", () => {',
        '  it("adds one", () => {',
        "    expect(add(1)).toBe(2);",
        "  });",
        "});",
      ),
      undefined,
      { added: 1, removed: 0 },
    ],
    [
      "src/checks.ts",
      lines(
        'describe("engine", () => {',
        '  it("runs", () => {',
        "    expect(1 + 1).toBe(2);",
        "  });",
        "});",
      ),
      whole("tests"),
    ],
  ];

  it.each(
    addedHeads.flatMap(([path, head, placement, comments]) => [
      [path, "with", `${head}\n`, placement, comments],
      [path, "without", head, placement, comments],
    ]),
  )(
    "places an added %s, %s a final newline, as reading its head would, reading none",
    async (path, _, text, placement, comments) => {
      const added: PrFileDiff = { kind: "text", path, status: "added", patch: addedPatch(text) };
      const client = fakeClient({ ok: true, files: [added] }, unreadable);
      const headRead = fakeClient(
        { ok: true, files: [{ ...added, status: "modified" }] },
        { ok: true, text },
      );

      const result = await readIntent(client);

      expect(client.fileContent).not.toHaveBeenCalled();
      expect(result).toEqual(await readIntent(headRead));
      expect(result.ok && result.placements.get(path)).toEqual(placement);
      expect(result.ok && result.commentLines.get(path)).toEqual(comments);
    },
  );

  it("keeps the sandbox's src/render.rs doc-comment hunk in Implementation with its code hunk, counting its comment lines from the head read once", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/render.rs", renderCodeAndDocPatch)] },
      { ok: true, text: renderCodeAndDocHead },
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map(),
      lines: new Map([["src/render.rs", { added: 2, removed: 2 }]]),
      commentLines: new Map([["src/render.rs", { added: 1, removed: 1 }]]),
    });
    expect(client.fileContent).toHaveBeenCalledTimes(1);
  });

  it("splits a Rust file's inline-test hunk out to Tests and its doc-comment hunk to Docs & Comments when no hunk changes code outside the tests", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/engine.rs", engineDocsAndTestsPatch)] },
      { ok: true, text: engineDocsAndTestsHead },
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map([
        [
          "src/engine.rs",
          {
            kind: "split",
            shares: [
              {
                section: "tests",
                hunks: [{ first: 10, last: 10 }],
                lines: { added: 1, removed: 1 },
              },
              {
                section: "docs",
                hunks: [{ first: 1, last: 2 }],
                lines: { added: 1, removed: 1 },
              },
            ],
          },
        ],
      ]),
      lines: new Map([["src/engine.rs", { added: 2, removed: 2 }]]),
      commentLines: new Map(),
    });
    expect(client.fileContent).toHaveBeenCalledTimes(1);
  });

  it("keeps a Rust file's doc-comment hunk in Implementation beside its code hunk, splitting only its inline-test hunk out to Tests", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/engine.rs", engineDocsCodeAndTestsPatch)] },
      { ok: true, text: engineDocsAndTestsHead },
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map([
        [
          "src/engine.rs",
          {
            kind: "split",
            shares: [
              {
                section: "implementation",
                hunks: [
                  { first: 1, last: 2 },
                  { first: 3, last: 3 },
                ],
                lines: { added: 2, removed: 2 },
              },
              {
                section: "tests",
                hunks: [{ first: 10, last: 10 }],
                lines: { added: 1, removed: 1 },
              },
            ],
          },
        ],
      ]),
      lines: new Map([["src/engine.rs", { added: 3, removed: 3 }]]),
      commentLines: new Map([["src/engine.rs", { added: 1, removed: 1 }]]),
    });
  });

  it("keeps a Rust file whose hunks all sit in `mod tests`, one editing only a /// line, as a whole tests placement", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/lib.rs", testsOnlyDocPatch)] },
      { ok: true, text: testsOnlyDocHead },
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map([["src/lib.rs", whole("tests")]]),
      lines: new Map([["src/lib.rs", { added: 2, removed: 2 }]]),
      commentLines: new Map(),
    });
    expect(client.fileContent).toHaveBeenCalledTimes(1);
  });

  it("splits a Rust file's code hunk outside any test block from its docstring-only hunk inside `mod tests`", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/engine.rs", codeAndTestDocPatch)] },
      { ok: true, text: codeAndTestDocHead },
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map([
        [
          "src/engine.rs",
          {
            kind: "split",
            shares: [
              {
                section: "implementation",
                hunks: [{ first: 2, last: 2 }],
                lines: { added: 1, removed: 1 },
              },
              { section: "tests", hunks: [{ first: 7, last: 7 }], lines: { added: 1, removed: 1 } },
            ],
          },
        ],
      ]),
      lines: new Map([["src/engine.rs", { added: 2, removed: 2 }]]),
      commentLines: new Map(),
    });
  });

  it("keeps a Rust file whose every hunk is docs whole in Docs & Comments, though one sits inside `mod tests`", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/report.rs", allDocsPatch)] },
      { ok: true, text: allDocsHead },
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map([["src/report.rs", whole("docs")]]),
      lines: new Map([["src/report.rs", { added: 2, removed: 2 }]]),
      commentLines: new Map(),
    });
    expect(client.fileContent).toHaveBeenCalledTimes(1);
  });

  it.each(["engine/engine.go", "tests/engine.go"])(
    "keeps %s's patch-settled docs hunk in its path section with its code hunk, counting its comment lines without reading its content",
    async (path) => {
      const client = fakeClient(
        { ok: true, files: [modified(path, goCodeAndDocPatch)] },
        unreadable,
      );

      expect(await readIntent(client)).toEqual({
        ok: true,
        placements: new Map(),
        lines: new Map([[path, { added: 2, removed: 2 }]]),
        commentLines: new Map([[path, { added: 1, removed: 1 }]]),
      });
      expect(client.fileContent).not.toHaveBeenCalled();
    },
  );

  it("splits a Config file's docs hunk out to Docs & Comments, counting each share's lines from only its own hunks", async () => {
    const client = fakeClient(
      {
        ok: true,
        files: [
          modified(
            "tools/engine.config.go",
            lines(
              "@@ -2,3 +2,2 @@",
              "-\treturn parse(input)",
              "-\tlog(input)",
              "+\treturn parse(input, true)",
              " }",
              "@@ -10 +10 @@",
              "-// Run keeps the first lines.",
              "+// Run keeps the first non-blank lines.",
            ),
          ),
        ],
      },
      unreadable,
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map([
        [
          "tools/engine.config.go",
          {
            kind: "split",
            shares: [
              {
                section: "docs",
                hunks: [{ first: 10, last: 10 }],
                lines: { added: 1, removed: 1 },
              },
              {
                section: "config",
                hunks: [{ first: 2, last: 3 }],
                lines: { added: 1, removed: 2 },
              },
            ],
          },
        ],
      ]),
      lines: new Map([["tools/engine.config.go", { added: 2, removed: 3 }]]),
      commentLines: new Map(),
    });
  });

  it.each(["engine/engine.go", "tests/engine.go"])(
    "reads %s's head once to count its needs-content docs hunk, kept in its path section with its code hunk",
    async (path) => {
      const client = fakeClient(
        { ok: true, files: [modified(path, goNeedsContentPatch)] },
        { ok: true, text: goNeedsContentHead },
      );

      expect(await readIntent(client)).toEqual({
        ok: true,
        placements: new Map(),
        lines: new Map([[path, { added: 2, removed: 2 }]]),
        commentLines: new Map([[path, { added: 1, removed: 1 }]]),
      });
      expect(client.fileContent).toHaveBeenCalledWith(path);
      expect(client.fileContent).toHaveBeenCalledTimes(1);
    },
  );

  it("leaves a renamed mixed file out of the placements, without reading it", async () => {
    const client = fakeClient(
      {
        ok: true,
        files: [
          {
            kind: "text",
            path: "src/render.rs",
            previousPath: "src/old_render.rs",
            status: "renamed",
            patch: renderCodeAndDocPatch,
          },
        ],
      },
      { ok: true, text: renderCodeAndDocHead },
    );

    expect(await readIntent(client)).toEqual({
      ok: true,
      placements: new Map(),
      lines: new Map([["src/render.rs", { added: 2, removed: 2 }]]),
      commentLines: new Map(),
    });
    expect(client.fileContent).not.toHaveBeenCalled();
  });

  it.each(["engine/run.go", "tests/run.go"])(
    "counts %s's mixed hunk's comment lines, keeping its whole lines and path section",
    async (path) => {
      const client = fakeClient(
        { ok: true, files: [modified(path, mixedGoPatch)] },
        { ok: true, text: mixedGoHead },
      );

      expect(await readIntent(client)).toEqual({
        ok: true,
        placements: new Map(),
        lines: new Map([[path, { added: 2, removed: 2 }]]),
        commentLines: new Map([[path, { added: 1, removed: 1 }]]),
      });
      expect(client.fileContent).not.toHaveBeenCalled();
    },
  );

  it("keeps a comment-only hunk in Implementation with a mixed hunk, counting the comment lines of both", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("engine/run.go", mixedAndDocsGoPatch)] },
      { ok: true, text: mixedAndDocsGoHead },
    );

    const result = await readIntent(client);

    expect(result.ok && result.placements).toEqual(new Map());
    expect(result.ok && result.commentLines).toEqual(
      new Map([["engine/run.go", { added: 2, removed: 2 }]]),
    );
  });

  it("counts no comment lines in a Config file", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("vite.config.ts", mixedGoPatch)] },
      { ok: true, text: mixedGoHead },
    );

    const result = await readIntent(client);

    expect(result.ok && result.commentLines).toEqual(new Map());
  });

  it("counts no comment lines in a hunk inside an inline test block", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/version.rs", mixedTestBlockPatch)] },
      { ok: true, text: mixedTestBlockHead },
    );

    const result = await readIntent(client);

    expect(result.ok && result.placements.get("src/version.rs")).toEqual(whole("tests"));
    expect(result.ok && result.commentLines).toEqual(new Map());
  });

  it("reads the head to count a mixed hunk that opens inside a block comment", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("engine/run.go", openerAbovePatch)] },
      { ok: true, text: openerAboveHead },
    );

    const result = await readIntent(client);

    expect(result.ok && result.commentLines).toEqual(
      new Map([["engine/run.go", { added: 1, removed: 1 }]]),
    );
    expect(client.fileContent).toHaveBeenCalledTimes(1);
  });

  it("counts every hunk against the head once another hunk needs it read", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("engine/run.go", proseAndOpenerAbovePatch)] },
      { ok: true, text: proseAndOpenerAboveHead },
    );

    const result = await readIntent(client);

    expect(result.ok && result.commentLines).toEqual(
      new Map([["engine/run.go", { added: 2, removed: 2 }]]),
    );
  });

  it("counts no comment lines in a hunk only the head could settle, when the head can't be read", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("engine/run.go", openerAbovePatch)] },
      unreadable,
    );

    const result = await readIntent(client);

    expect(result.ok && result.commentLines).toEqual(new Map());
  });

  it("counts no comment lines in a renamed file", async () => {
    const client = fakeClient(
      {
        ok: true,
        files: [
          {
            kind: "text",
            path: "engine/run.go",
            previousPath: "engine/old_run.go",
            status: "renamed",
            patch: mixedGoPatch,
          },
        ],
      },
      { ok: true, text: mixedGoHead },
    );

    const result = await readIntent(client);

    expect(result.ok && result.commentLines).toEqual(new Map());
  });

  it("counts comment lines only from a split file's implementation share", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/run.rs", mixedAndTestsPatch)] },
      { ok: true, text: mixedAndTestsHead },
    );

    const result = await readIntent(client);

    expect(result.ok && result.placements.get("src/run.rs")).toEqual({
      kind: "split",
      shares: [
        {
          section: "implementation",
          hunks: [{ first: 1, last: 3 }],
          lines: { added: 2, removed: 2 },
        },
        { section: "tests", hunks: [{ first: 8, last: 10 }], lines: { added: 2, removed: 2 } },
      ],
    });
    expect(result.ok && result.commentLines).toEqual(
      new Map([["src/run.rs", { added: 1, removed: 1 }]]),
    );
  });

  it("reads at most HEAD_READS_AT_ONCE heads at once, and reports progress once per file", async () => {
    const fileCount = HEAD_READS_AT_ONCE * 3;
    const files = Array.from({ length: fileCount }, (_, i) =>
      modified(`src/r${i}.rs`, renderPatch),
    );

    let inFlight = 0;
    let peak = 0;

    const client = {
      files: async (): Promise<PrFilesResult> => ({ ok: true, files }),
      fileContent: vi.fn(async (_path: string): Promise<PrFileContentResult> => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 0));
        inFlight -= 1;
        return { ok: true, text: renderHead };
      }),
      filePrefix: async (): Promise<PrFileContentResult> => unreadable,
    };
    const onProgress = vi.fn();

    await readIntent(client, onProgress);

    expect(peak).toBe(HEAD_READS_AT_ONCE);
    expect(client.fileContent).toHaveBeenCalledTimes(fileCount);
    expect(onProgress).toHaveBeenCalledTimes(fileCount + 1);
    expect(onProgress).toHaveBeenLastCalledWith({ checked: fileCount, total: fileCount });
  });

  it("keeps the diff's file order when reads finish out of order", async () => {
    const fileCount = HEAD_READS_AT_ONCE + 2;
    const paths = Array.from({ length: fileCount }, (_, i) => `src/notes${i}.rs`);
    const files = paths.map((path) => modified(path, notesPatch));

    const client = {
      files: async (): Promise<PrFilesResult> => ({ ok: true, files }),
      fileContent: async (path: string): Promise<PrFileContentResult> => {
        await new Promise((resolve) => setTimeout(resolve, fileCount - paths.indexOf(path)));
        return { ok: true, text: notesHead };
      },
      filePrefix: async (): Promise<PrFileContentResult> => unreadable,
    };

    const result = await readIntent(client);

    if (!result.ok) throw new Error(result.problem);
    expect([...result.placements.keys()]).toEqual(paths);
    expect(result).toEqual(
      await readIntent(fakeClient({ ok: true, files }, { ok: true, text: notesHead })),
    );
  });
});

describe("readIntent on generated files", () => {
  const ok = (text: string): PrFileContentResult => ({ ok: true, text });
  const goTail = lines("@@ -40,3 +40,3 @@", " func a() {", "-\treturn 1", "+\treturn 2");
  const docOnly = lines("@@ -3 +3 @@", "-/// Old.", "+/// New.");
  const plainPrefix = ok(lines("use std::fmt;", "pub fn a() {}", ""));
  const markedPrefix = ok(lines("// @generated", "", "pub fn a() {}", ""));

  const placementsOf = async (client: ReturnType<typeof fakeClient>) => {
    const result = await readIntent(client);
    if (!result.ok) throw new Error(result.problem);
    return result;
  };

  it("lands an added hey-api file whole in Generated from its patch alone", async () => {
    const client = fakeClient(
      {
        ok: true,
        files: [
          {
            kind: "text",
            path: "src/client/sdk.gen.ts",
            status: "added",
            patch: lines(
              "@@ -0,0 +1,3 @@",
              "+// This file is auto-generated by @hey-api/openapi-ts",
              "+",
              "+export const a = 1;",
            ),
          },
        ],
      },
      unreadable,
    );

    expect((await placementsOf(client)).placements).toEqual(
      new Map([["src/client/sdk.gen.ts", whole("generated")]]),
    );
    expect(client.fileContent).not.toHaveBeenCalled();
    expect(client.filePrefix).not.toHaveBeenCalled();
  });

  it("finds the marker in a head the inline-test rule already read, reading no prefix", async () => {
    const client = fakeClient(
      {
        ok: true,
        files: [
          modified(
            "src/client/sdk.gen.ts",
            lines("@@ -40,3 +40,3 @@", " export const a = {", "-  b: 1,", "+  b: 2,"),
          ),
        ],
      },
      ok(
        lines("// This file is auto-generated by @hey-api/openapi-ts", "", "export const a = {};"),
      ),
    );

    expect((await placementsOf(client)).placements).toEqual(
      new Map([["src/client/sdk.gen.ts", whole("generated")]]),
    );
    expect(client.fileContent).toHaveBeenCalledTimes(1);
    expect(client.filePrefix).not.toHaveBeenCalled();
  });

  it("reads one prefix of a Go file whose patch doesn't show its header", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("api/api.pb.go", goTail)] },
      unreadable,
      ok(
        lines(
          "//go:build linux",
          "",
          "// Code generated by protoc-gen-go. DO NOT EDIT.",
          "",
          "package api",
          "",
        ),
      ),
    );

    expect((await placementsOf(client)).placements).toEqual(
      new Map([["api/api.pb.go", whole("generated")]]),
    );
    expect(client.filePrefix).toHaveBeenCalledTimes(1);
    expect(client.fileContent).not.toHaveBeenCalled();
  });

  it("lands a renamed file whose prefix is marked whole in Generated", async () => {
    const client = fakeClient(
      {
        ok: true,
        files: [
          {
            kind: "text",
            path: "src/client/index.js",
            previousPath: "src/client/old.js",
            status: "renamed",
            patch: "",
          },
        ],
      },
      unreadable,
      ok(lines("// @generated", "export const a = 1;", "")),
    );

    expect((await placementsOf(client)).placements).toEqual(
      new Map([["src/client/index.js", whole("generated")]]),
    );
  });

  it("keeps an unmarked all-docs file whole in Docs & Comments after one prefix read", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/lib.rs", docOnly)] },
      unreadable,
      plainPrefix,
    );

    expect((await placementsOf(client)).placements).toEqual(
      new Map([["src/lib.rs", whole("docs")]]),
    );
    expect(client.filePrefix).toHaveBeenCalledTimes(1);
  });

  it("ignores a marker below the first line of code", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("api/api.go", goTail)] },
      unreadable,
      ok(lines("package api", "", "// Code generated by protoc-gen-go. DO NOT EDIT.", "")),
    );

    expect((await placementsOf(client)).placements).toEqual(new Map());
  });

  it("keeps a file in a generated/ folder in its path section without a marker or flag", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/generated/plain.rs", renderPatch)] },
      unreadable,
      plainPrefix,
    );

    expect((await placementsOf(client)).placements).toEqual(new Map());
  });

  it("lands a generated file whose hunks are docstrings whole in Generated, counting no comment lines", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/lib.rs", docOnly)] },
      unreadable,
      markedPrefix,
    );

    const result = await placementsOf(client);

    expect(result.placements).toEqual(new Map([["src/lib.rs", whole("generated")]]));
    expect(result.commentLines).toEqual(new Map());
  });

  it("reads nothing of a lockfile, config file, docs file, binary file or deleted file", async () => {
    const client = fakeClient(
      {
        ok: true,
        files: [
          modified("package-lock.json", lines("@@ -40 +40 @@", '-  "a": 1', '+  "a": 2')),
          modified("vite.config.ts", lines("@@ -40 +40 @@", "-  a: 1,", "+  a: 2,")),
          modified("docs/guide.md", lines("@@ -40 +40 @@", "-Old.", "+New.")),
          { kind: "binary", path: "logo.png", status: "modified" },
          {
            kind: "text",
            path: "api/api.go",
            status: "deleted",
            patch: lines("@@ -1,2 +0,0 @@", "-package api", "-func a() {}"),
          },
        ],
      },
      markedPrefix,
    );

    expect((await placementsOf(client)).placements.has("api/api.go")).toBe(false);
    expect(client.fileContent).not.toHaveBeenCalled();
    expect(client.filePrefix).not.toHaveBeenCalled();
  });

  it("keeps a file whose prefix can't be read in its path section, reading it once", async () => {
    const client = fakeClient({ ok: true, files: [modified("api/api.go", goTail)] }, unreadable);

    expect((await placementsOf(client)).placements).toEqual(new Map());
    expect(client.filePrefix).toHaveBeenCalledTimes(1);
    expect(client.fileContent).not.toHaveBeenCalled();
  });

  it("reads no prefix after a failed read of a head the file needs", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/lib.rs", versionTestPatch)] },
      unreadable,
    );

    await readIntent(client);

    expect(client.fileContent).toHaveBeenCalledTimes(1);
    expect(client.filePrefix).not.toHaveBeenCalled();
  });

  it("places each file it already knows from what it knows, unread, counting it at once", async () => {
    const client = fakeClient(
      {
        ok: true,
        files: [modified("src/known.rs", renderPatch), modified("src/render.rs", renderPatch)],
      },
      { ok: true, text: renderHead },
    );
    const known = new Map([
      ["src/known.rs", { placement: whole("tests"), commentLines: { added: 3, removed: 0 } }],
    ]);
    const onProgress = vi.fn();

    const result = await readIntent(client, onProgress, known);

    expect(client.fileContent.mock.calls).toEqual([["src/render.rs"]]);
    expect(result.ok && result.placements.get("src/known.rs")).toEqual(whole("tests"));
    expect(result.ok && result.commentLines.get("src/known.rs")).toEqual({ added: 3, removed: 0 });
    expect(onProgress.mock.calls).toEqual([[{ checked: 1, total: 2 }], [{ checked: 2, total: 2 }]]);
  });
});

/** An in-memory cache. */
function memoryCache(): IntentCache {
  const stored = new Map<string, Extract<IntentResult, { ok: true }>>();

  return {
    get: async (key) => stored.get(key),
    set: async (key, intent) => {
      stored.set(key, intent);
    },
  };
}

const noAccess: PrFileContentResult = { ok: false, problem: "no-access" };

/** Opens the route twice with `cache`, first through `first` and then through `second`. */
async function visitTwice(
  cache: IntentCache,
  first: ReturnType<typeof fakeClient>,
  second: ReturnType<typeof fakeClient>,
) {
  await intentFor(route, new AbortController().signal, { connect: () => first, cache });
  return intentFor(route, new AbortController().signal, { connect: () => second, cache });
}

describe("intentFor", () => {
  it("resolves a commit-filtered route without connecting", async () => {
    const connect = vi.fn((_diff: DiffRef) => fakeClient({ ok: true, files: [] }, unreadable));

    const result = await intentFor(
      { diff: pr, commitFiltered: true },
      new AbortController().signal,
      { connect, cache: memoryCache() },
    );

    expect(result).toEqual({ ok: false, problem: "commit-filtered" });
    expect(connect).not.toHaveBeenCalled();
  });

  it("reports no progress for a commit-filtered route", async () => {
    const onProgress = vi.fn();

    await intentFor(
      { diff: pr, commitFiltered: true },
      new AbortController().signal,
      { connect: () => fakeClient({ ok: true, files: [] }, unreadable), cache: memoryCache() },
      onProgress,
    );

    expect(onProgress).not.toHaveBeenCalled();
  });

  it("passes progress through to readIntent", async () => {
    const client = fakeClient(
      { ok: true, files: [modified("src/parser.rs", parserPatch)] },
      unreadable,
    );
    const onProgress = vi.fn();

    await intentFor(
      route,
      new AbortController().signal,
      { connect: () => client, cache: memoryCache() },
      onProgress,
    );

    expect(onProgress.mock.calls).toEqual([[{ checked: 0, total: 1 }], [{ checked: 1, total: 1 }]]);
  });

  it("connects to the route's PR, and closes the client when the signal aborts", async () => {
    const client = fakeClient({ ok: true, files: [] }, unreadable);
    const connect = vi.fn((_diff: DiffRef) => client);
    const controller = new AbortController();

    await intentFor(route, controller.signal, { connect, cache: memoryCache() });

    expect(connect).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledWith(pr);
    expect(client.close).not.toHaveBeenCalled();

    controller.abort();

    expect(client.close).toHaveBeenCalledTimes(1);
  });

  it("answers a revisit to the same diff from the cache, reading no file's content", async () => {
    const files: PrFilesResult = { ok: true, files: [modified("src/render.rs", renderPatch)] };
    const first = fakeClient(files, noAccess);
    const second = fakeClient(files, noAccess);

    const revisited = await visitTwice(memoryCache(), first, second);

    expect(revisited).toEqual(await readIntent(fakeClient(files, noAccess)));
    expect(first.fileContent).toHaveBeenCalled();
    expect(second.fileContent).not.toHaveBeenCalled();
  });

  it("reads again when the same head's diff has changed, as when its base moves", async () => {
    const first = fakeClient(
      { ok: true, files: [modified("src/render.rs", renderPatch)] },
      noAccess,
    );
    const second = fakeClient(
      {
        ok: true,
        files: [modified("src/parser.rs", parserPatch), modified("src/render.rs", renderPatch)],
      },
      noAccess,
    );

    await visitTwice(memoryCache(), first, second);

    expect(second.fileContent).toHaveBeenCalled();
  });

  it("reads again when a file's content failed to load the first time", async () => {
    const files: PrFilesResult = { ok: true, files: [modified("src/render.rs", renderPatch)] };
    const second = fakeClient(files, noAccess);

    await visitTwice(memoryCache(), fakeClient(files, unreadable), second);

    expect(second.fileContent).toHaveBeenCalled();
  });

  const pin: DiffPin = { baseSha: "b".repeat(40), headSha };
  const files: PrFilesResult = { ok: true, files: [modified("src/render.rs", renderPatch)] };
  const spiedConnect = () => vi.fn((_diff: DiffRef) => fakeClient(files, noAccess));
  const visit = (sources: Parameters<typeof intentFor>[2]) =>
    intentFor(route, new AbortController().signal, sources);

  it("lands a pinned revisit from the cache without fetching the diff or any head", async () => {
    const cache = memoryCache();
    const first = await visit({
      connect: () => fakeClient(files, noAccess),
      cache,
      pinOf: () => pin,
    });
    const connect = spiedConnect();

    const second = await visit({ connect, cache, pinOf: () => pin });

    expect(second).toEqual(first);
    expect(connect).not.toHaveBeenCalled();
  });

  it("finds a pinned read again on a visit without a pin", async () => {
    const cache = memoryCache();
    await visit({ connect: () => fakeClient(files, noAccess), cache, pinOf: () => pin });
    const second = fakeClient(files, noAccess);

    await visit({ connect: () => second, cache });

    expect(second.fileContent).not.toHaveBeenCalled();
  });

  it("pins a cached diff on its first pinned visit", async () => {
    const cache = memoryCache();
    await visit({ connect: () => fakeClient(files, noAccess), cache });
    const second = fakeClient(files, noAccess);
    await visit({ connect: () => second, cache, pinOf: () => pin });
    const connect = spiedConnect();

    await visit({ connect, cache, pinOf: () => pin });

    expect(second.files).toHaveBeenCalled();
    expect(second.fileContent).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it("reads the diff when the pin's base differs", async () => {
    const cache = memoryCache();
    await visit({ connect: () => fakeClient(files, noAccess), cache, pinOf: () => pin });
    const connect = spiedConnect();

    await visit({ connect, cache, pinOf: () => ({ ...pin, baseSha: "e".repeat(40) }) });

    expect(connect).toHaveBeenCalled();
  });

  it("keeps a commit-filtered route path-only without looking up its pin", async () => {
    const cache = memoryCache();
    const get = vi.spyOn(cache, "get");
    const pinOf = vi.fn(() => pin);
    const connect = spiedConnect();

    await intentFor({ diff: pr, commitFiltered: true }, new AbortController().signal, {
      connect,
      cache,
      pinOf,
    });

    expect(pinOf).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it("closes the client when the visit aborts during the pinned lookup", async () => {
    const controller = new AbortController();
    const cache: IntentCache = {
      get: async (key) => {
        if (key.includes("...")) controller.abort();
        return undefined;
      },
      set: async () => {},
    };
    const client = fakeClient(files, noAccess);

    void intentFor(route, controller.signal, { connect: () => client, cache, pinOf: () => pin });
    await vi.waitFor(() => expect(client.close).toHaveBeenCalled());

    expect(client.close).toHaveBeenCalledTimes(1);
  });

  it("doesn't pin a read at another head", async () => {
    const cache = memoryCache();
    const pinAtOtherHead: DiffPin = { ...pin, headSha: "d".repeat(40) };
    await visit({ connect: () => fakeClient(files, noAccess), cache, pinOf: () => pinAtOtherHead });
    const connect = spiedConnect();

    await visit({ connect, cache, pinOf: () => pinAtOtherHead });

    expect(connect).toHaveBeenCalled();
  });

  it("files a cached read only under the head it was read at", async () => {
    const cache = memoryCache();
    const pinAtOtherHead: DiffPin = { ...pin, headSha: "d".repeat(40) };
    await visit({ connect: () => fakeClient(files, noAccess), cache });
    await visit({ connect: () => fakeClient(files, noAccess), cache, pinOf: () => pinAtOtherHead });
    const connect = spiedConnect();

    await visit({ connect, cache, pinOf: () => pinAtOtherHead });

    expect(connect).toHaveBeenCalled();
  });

  it("stores a read under its keys one at a time", async () => {
    const stored: string[] = [];
    let release = () => {};

    const cache: IntentCache = {
      get: async () => undefined,
      set: (key) => {
        stored.push(key);
        return new Promise<void>((resolve) => {
          release = resolve;
        });
      },
    };

    await visit({ connect: () => fakeClient(files, noAccess), cache, pinOf: () => pin });
    await vi.waitFor(() => expect(stored).toHaveLength(1));
    await Promise.resolve();
    expect(stored).toHaveLength(1);
    release();

    await vi.waitFor(() => expect(stored).toHaveLength(2));
  });

  it("stores nothing when the diff can't be read", async () => {
    const cache = memoryCache();
    const set = vi.spyOn(cache, "set");

    await intentFor(route, new AbortController().signal, {
      connect: () => fakeClient({ ok: false, problem: "rate-limited" }, unreadable),
      cache,
    });

    expect(set).not.toHaveBeenCalled();
  });

  const schemaFiles: PrFilesResult = {
    ok: true,
    files: [modified("data/schema.json", lines("@@ -40 +40 @@", "-1", "+2"))],
  };
  const flagSchema = () => new Set(["data/schema.json"]);

  it("lands each file the page flags generated whole in Generated, unread", async () => {
    const client = fakeClient(
      {
        ok: true,
        files: [
          modified("data/schema.json", lines("@@ -40 +40 @@", "-1", "+2")),
          modified("src/render.rs", renderPatch),
        ],
      },
      unreadable,
    );

    const result = await intentFor(route, new AbortController().signal, {
      connect: () => client,
      cache: memoryCache(),
      generatedOf: () => new Set(["data/schema.json", "src/render.rs"]),
    });

    expect(result.ok && result.placements).toEqual(
      new Map([
        ["data/schema.json", whole("generated")],
        ["src/render.rs", whole("generated")],
      ]),
    );
    expect(client.fileContent).not.toHaveBeenCalled();
    expect(client.filePrefix).not.toHaveBeenCalled();
  });

  it("reads again when the page's generated flags change", async () => {
    const cache = memoryCache();
    await intentFor(route, new AbortController().signal, {
      connect: () => fakeClient(schemaFiles, unreadable),
      cache,
    });

    const result = await intentFor(route, new AbortController().signal, {
      connect: () => fakeClient(schemaFiles, unreadable),
      cache,
      generatedOf: flagSchema,
    });

    expect(result.ok && result.placements.get("data/schema.json")).toEqual(whole("generated"));
  });

  it("reads again when a file's prefix was rate-limited the first time", async () => {
    const files: PrFilesResult = {
      ok: true,
      files: [modified("api/api.go", lines("@@ -40 +40 @@", "-\treturn 1", "+\treturn 2"))],
    };
    const second = fakeClient(files, noAccess, noAccess);

    await visitTwice(
      memoryCache(),
      fakeClient(files, noAccess, { ok: false, problem: "rate-limited" }),
      second,
    );

    expect(second.filePrefix).toHaveBeenCalled();
  });

  describe("on a commit", () => {
    const commitRoute = (sha: string): FilesRoute => ({
      diff: { kind: "commit", owner: "macintacos", repo: "gh-prism-sandbox", headSha: sha },
      commitFiltered: false,
    });
    const visitCommit = (sources: Parameters<typeof intentFor>[2], sha = headSha) =>
      intentFor(commitRoute(sha), new AbortController().signal, sources);

    it("lands a second visit from the cache without connecting", async () => {
      const cache = memoryCache();
      const first = await visitCommit({ connect: () => fakeClient(files, noAccess), cache });
      const connect = spiedConnect();

      const second = await visitCommit({ connect, cache });

      expect(second).toEqual(first);
      expect(connect).not.toHaveBeenCalled();
    });

    it("reads again under other generated flags", async () => {
      const cache = memoryCache();
      await visitCommit({ connect: () => fakeClient(schemaFiles, unreadable), cache });

      const result = await visitCommit({
        connect: () => fakeClient(schemaFiles, unreadable),
        cache,
        generatedOf: flagSchema,
      });

      expect(result.ok && result.placements.get("data/schema.json")).toEqual(whole("generated"));
    });

    it("reads again for an outline when only a read without one is cached", async () => {
      const cache = memoryCache();
      await visitCommit({ connect: () => fakeClient(files, noAccess), cache });
      const connect = spiedConnect();

      await visitCommit({ connect, cache, headOutline: async () => undefined });

      expect(connect).toHaveBeenCalled();
    });

    it("reads the diff of a commit named by a short SHA, then lands it from the cache", async () => {
      const cache = memoryCache();
      const short = headSha.slice(0, 7);
      await visitCommit({ connect: () => fakeClient(files, noAccess), cache }, short);
      const second = fakeClient(files, noAccess);

      await visitCommit({ connect: () => second, cache }, short);

      expect(second.files).toHaveBeenCalled();
      expect(second.fileContent).not.toHaveBeenCalled();
    });

    it("takes one cache entry", async () => {
      const cache = memoryCache();
      const set = vi.spyOn(cache, "set");

      await visitCommit({ connect: () => fakeClient(files, noAccess), cache });
      await visitCommit({ connect: () => fakeClient(files, noAccess), cache });

      expect(new Set(set.mock.calls.map(([key]) => key)).size).toBe(1);
    });

    it("reads again when a passing problem cut the first read short", async () => {
      const cache = memoryCache();
      await visitCommit({ connect: () => fakeClient(files, unreadable), cache });
      const second = fakeClient(files, noAccess);

      await visitCommit({ connect: () => second, cache });

      expect(second.fileContent).toHaveBeenCalled();
    });
  });
});

describe("intentFor with a head outline", () => {
  const pin: DiffPin = { baseSha: "b".repeat(40), headSha };
  const files: PrFilesResult = { ok: true, files: [modified("src/render.rs", renderPatch)] };
  const renderRead = () => fakeClient(files, { ok: true, text: renderHead });
  const visit = (sources: Parameters<typeof intentFor>[2]) =>
    intentFor(route, new AbortController().signal, sources);
  const noOutline = async () => undefined;

  /** A cache that records every key it is asked to store under. */
  function recordingCache() {
    const cache = memoryCache();
    const stored: string[] = [];
    const set = cache.set;
    cache.set = (key, intent) => {
      stored.push(key);
      return set(key, intent);
    };
    return { cache, stored };
  }

  async function modeOffDiffKey(): Promise<string> {
    const listed = files.ok ? files.files : [];
    const bytes = new TextEncoder().encode(JSON.stringify([headSha, listed, []]));
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  it("stores a read without an outline under the pin and the diff's content hash", async () => {
    const { cache, stored } = recordingCache();

    await visit({ connect: renderRead, cache, pinOf: () => pin });

    await vi.waitFor(() => expect(stored).toHaveLength(2));
    expect(stored).toEqual([await modeOffDiffKey(), `${pin.baseSha}...${pin.headSha}`]);
  });

  it("stores a read with an outline under keys of its own", async () => {
    const { cache, stored } = recordingCache();

    await visit({ connect: renderRead, cache, pinOf: () => pin, headOutline: noOutline });

    await vi.waitFor(() => expect(stored).toHaveLength(2));
    expect(stored).not.toContain(await modeOffDiffKey());
    expect(stored).not.toContain(`${pin.baseSha}...${pin.headSha}`);
  });

  it("reads again for an outline when only a read without one is cached", async () => {
    const cache = memoryCache();
    await visit({ connect: renderRead, cache, pinOf: () => pin });
    const second = renderRead();

    await visit({ connect: () => second, cache, pinOf: () => pin, headOutline: noOutline });

    expect(second.fileContent).toHaveBeenCalled();
  });

  it("reads again without an outline when only a read with one is cached", async () => {
    const cache = memoryCache();
    await visit({ connect: renderRead, cache, pinOf: () => pin, headOutline: noOutline });
    const second = renderRead();

    await visit({ connect: () => second, cache, pinOf: () => pin });

    expect(second.fileContent).toHaveBeenCalled();
  });

  it.each([
    ["resolves no outline", noOutline],
    ["rejects", async () => Promise.reject(new Error("no parser"))],
    [
      "throws",
      () => {
        throw new Error("no parser");
      },
    ],
  ])("line-scans the head when the outline read %s", async (_, headOutline) => {
    const lineScanned = await visit({ connect: renderRead, cache: memoryCache() });

    const result = await visit({ connect: renderRead, cache: memoryCache(), headOutline });

    expect(result).toEqual(lineScanned);
  });

  it("asks for each read head's outline once, with the route's diff, the listed head, and the file's path", async () => {
    const headOutline = vi.fn(async (_diff: DiffRef, _headSha: string, _path: string) => undefined);
    const twoFiles: PrFilesResult = {
      ok: true,
      files: [modified("src/render.rs", renderPatch), modified("src/parser.rs", parserPatch)],
    };

    await visit({
      connect: () => fakeClient(twoFiles, { ok: true, text: renderHead }),
      cache: memoryCache(),
      headOutline,
    });

    expect(headOutline.mock.calls).toEqual([[pr, headSha, "src/render.rs"]]);
  });

  it("asks for no outline on a pinned revisit", async () => {
    const cache = memoryCache();
    await visit({ connect: renderRead, cache, pinOf: () => pin, headOutline: noOutline });
    const headOutline = vi.fn(noOutline);

    await visit({ connect: renderRead, cache, pinOf: () => pin, headOutline });

    expect(headOutline).not.toHaveBeenCalled();
  });

  const helperFiles: PrFilesResult = {
    ok: true,
    files: [modified("src/helper.ts", lines("@@ -2,1 +2,1 @@", "-  return 1;", "+  return 2;"))],
  };
  const helperRead = () =>
    fakeClient(helperFiles, { ok: true, text: lines("check(() => {", "  return 2;", "});") });

  it("lands a hunk in Tests when the outline puts it in a test block the line scan misses", async () => {
    const headOutline = async () => ({ spans: [], testBlocks: [{ start: 1, end: 3 }] });

    const outlined = await visit({ connect: helperRead, cache: memoryCache(), headOutline });
    const lineScanned = await visit({ connect: helperRead, cache: memoryCache() });

    expect(outlined.ok && outlined.placements.get("src/helper.ts")).toEqual(whole("tests"));
    expect(lineScanned.ok && lineScanned.placements.get("src/helper.ts")).toBeUndefined();
  });
});

describe("intentFor with per-file results", () => {
  const renderAt = (path: string, headBlob: string): PrFileDiff => ({
    ...modified(path, renderPatch),
    headBlob,
  });
  const a = renderAt("src/a.rs", "a1");
  const b = renderAt("src/b.rs", "b1");
  const before = [a, b];
  const go = {
    ...modified("api/api.go", lines("@@ -40 +40 @@", "-\treturn 1", "+\treturn 2")),
    headBlob: "c1",
  };
  const moved: PrFileDiff = {
    kind: "text",
    path: "api/handlers.go",
    previousPath: "api/routes.go",
    status: "renamed",
    patch: "",
  };
  const modeOnly: PrFileDiff = {
    kind: "text",
    path: "api/serve.go",
    status: "modified",
    patch: "",
  };
  /** A client listing `files` that reads each head at the head of `readAt`. */
  const renderRead = (files: PrFileDiff[], readAt = files) =>
    fakeClient({ ok: true, files }, { ok: true, text: renderHead }, undefined, {
      ok: true,
      files: readAt,
    });
  const fromScratch = (files: PrFileDiff[]) => readIntent(renderRead(files));

  /** An in-memory per-file store. */
  function memoryFiles(): FileIntentStore {
    const stored = new Map<number, ReadonlyMap<string, FileIntent>>();

    return {
      get: async ({ number }) => stored.get(number) ?? new Map(),
      set: async ({ number }, files) => {
        stored.set(number, files);
      },
    };
  }

  /** Visits the route with `files` and a fresh diff cache, so only the per-file store carries over. */
  const visitWith = (files: FileIntentStore, sources: Omit<IntentSources, "cache" | "files">) =>
    intentFor(route, new AbortController().signal, { ...sources, cache: memoryCache(), files });

  it("reads only the head of a file whose patch changed at a new head", async () => {
    const files = memoryFiles();
    await visitWith(files, { connect: () => renderRead(before) });
    const after = [a, { ...b, patch: renderCodeAndDocPatch, headBlob: "b2" }];
    const client = renderRead(after);

    const result = await visitWith(files, { connect: () => client });

    expect(client.fileContent.mock.calls).toEqual([["src/b.rs"]]);
    expect(result).toEqual(await fromScratch(after));
  });

  it("stores a file whose head has the blob id its diff abbreviates", async () => {
    const files = memoryFiles();
    await visitWith(files, { connect: () => renderRead(before) });
    const client = renderRead(before);

    await visitWith(files, { connect: () => client });

    expect(client.fileContent).not.toHaveBeenCalled();
  });

  it("reads again a head the diff names no blob for", async () => {
    const files = memoryFiles();
    const unnamed = [modified("src/a.rs", renderPatch)];
    await visitWith(files, { connect: () => renderRead(unnamed) });
    const client = renderRead(unnamed);

    await visitWith(files, { connect: () => client });

    expect(client.fileContent).toHaveBeenCalledOnce();
  });

  it("stores a file it read only a prefix of", async () => {
    const files = memoryFiles();
    await visitWith(files, { connect: () => renderRead([go]) });
    const client = renderRead([go]);

    await visitWith(files, { connect: () => client });

    expect(client.filePrefix).not.toHaveBeenCalled();
  });

  it.each([
    ["a pure rename", moved],
    ["a mode-only change", modeOnly],
  ])("stores %s, which reads no prefix at the next head", async (_, unedited) => {
    const files = memoryFiles();
    await visitWith(files, { connect: () => renderRead([unedited, a]) });
    const after = [unedited, { ...a, headBlob: "a2" }];
    const client = renderRead(after);

    const result = await visitWith(files, { connect: () => client });

    expect(client.filePrefix).not.toHaveBeenCalled();
    expect(result).toEqual(await fromScratch(after));
  });

  it("reads again an edited rename's prefix at a head where its blob changed", async () => {
    const files = memoryFiles();
    const edited: PrFileDiff = { ...go, previousPath: "api/routes.go", status: "renamed" };
    await visitWith(files, { connect: () => renderRead([edited]) });
    const client = renderRead([{ ...edited, headBlob: "c2" }]);

    await visitWith(files, { connect: () => client });

    expect(client.filePrefix).toHaveBeenCalledOnce();
  });

  it("places a file afresh at its diff's head after a read at an older head", async () => {
    const files = memoryFiles();
    const version = { ...modified("src/version.rs", versionTestPatch), headBlob: "b2" };
    const listed: PrFilesResult = { ok: true, files: [version] };
    // The changed line sits in a test module at the diff's head, and outside one at the older head.
    const olderHead = lines(
      "pub fn version() -> &'static str {",
      '    "0.1.0"',
      "}",
      "",
      "pub mod checks {",
      "    use super::*;",
      "",
      "    pub fn helper() {}",
      "",
      "    fn reports_version() {",
      '        assert_eq!(version(), "0.2.0");',
      "    }",
      "}",
    );
    const atOlderHead = fakeClient(listed, { ok: true, text: olderHead }, undefined, {
      ok: true,
      files: [{ ...version, headBlob: "b1" }],
    });
    await visitWith(files, { connect: () => atOlderHead });
    const atDiffsHead = fakeClient(listed, { ok: true, text: versionHead });

    const result = await visitWith(files, { connect: () => atDiffsHead });

    expect(atDiffsHead.fileContent).toHaveBeenCalledOnce();
    expect(result).toEqual(await readIntent(fakeClient(listed, { ok: true, text: versionHead })));
  });

  it("stores no file from a read that found a head at another commit than its diff", async () => {
    const files = memoryFiles();
    const listed = [a, b, go, moved];
    const atOtherHead = renderRead(listed, [a, { ...b, headBlob: "b0" }, go, moved]);
    await visitWith(files, { connect: () => atOtherHead });
    const client = renderRead(listed);

    await visitWith(files, { connect: () => client });

    expect(client.fileContent.mock.calls).toEqual([["src/a.rs"], ["src/b.rs"]]);
    expect(client.filePrefix.mock.calls).toEqual([["api/api.go"], ["api/handlers.go"]]);
  });

  it("caches no read that found a head at another commit than its diff", async () => {
    const cache = memoryCache();
    const set = vi.spyOn(cache, "set");

    await intentFor(route, new AbortController().signal, {
      connect: () => renderRead(before, [a, { ...b, headBlob: "b0" }]),
      cache,
      pinOf: () => ({ baseSha: "b".repeat(40), headSha }),
    });

    expect(set).not.toHaveBeenCalled();
  });

  it("warns once, naming no file, when heads were read at another commit than the diff", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const stale = [
      { ...a, headBlob: "a0" },
      { ...b, headBlob: "b0" },
    ];

    await visitWith(memoryFiles(), { connect: () => renderRead(before, stale) });

    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]?.[0])).toMatch(/^gh-prism: /);
    expect(warn.mock.calls[0]?.join(" ")).not.toContain("src/");
  });

  it("keeps a file it reused for the next head, which reads only the file that changed again", async () => {
    const files = memoryFiles();
    await visitWith(files, { connect: () => renderRead(before) });
    await visitWith(files, { connect: () => renderRead([a, { ...b, headBlob: "b2" }]) });
    const client = renderRead([a, { ...b, headBlob: "b3" }]);

    await visitWith(files, { connect: () => client });

    expect(client.fileContent.mock.calls).toEqual([["src/b.rs"]]);
  });

  it("reads every head again on a visit that outlines heads", async () => {
    const files = memoryFiles();
    await visitWith(files, { connect: () => renderRead(before) });
    const client = renderRead(before);

    await visitWith(files, { connect: () => client, headOutline: async () => undefined });

    expect(client.fileContent.mock.calls).toEqual([["src/a.rs"], ["src/b.rs"]]);
  });

  it("reads again a file whose patch stayed while its head moved", async () => {
    const files = memoryFiles();
    await visitWith(files, { connect: () => renderRead(before) });
    const after = [a, { ...b, headBlob: "b2" }];
    const client = renderRead(after);

    await visitWith(files, { connect: () => client });

    expect(client.fileContent.mock.calls).toEqual([["src/b.rs"]]);
  });

  it.each(["rate-limited", "no-access"] as const)(
    "reads only the head whose read answered %s last time",
    async (problem) => {
      const files = memoryFiles();
      const limited = renderRead(before);
      limited.fileContent.mockImplementation(async (path) =>
        path === "src/b.rs"
          ? { ok: false, problem }
          : { ok: true, text: renderHead, blob: blobOf(a.headBlob) },
      );
      await visitWith(files, { connect: () => limited });
      const client = renderRead(before);

      const result = await visitWith(files, { connect: () => client });

      expect(client.fileContent.mock.calls).toEqual([["src/b.rs"]]);
      expect(result).toEqual(await fromScratch(before));
    },
  );

  it("stores a file whose head is too large to send", async () => {
    const files = memoryFiles();
    const oversized = () =>
      fakeClient({ ok: true, files: [b] }, { ok: false, problem: "too-large" });
    await visitWith(files, { connect: oversized });
    const client = oversized();

    const result = await visitWith(files, { connect: () => client });

    expect(client.fileContent).not.toHaveBeenCalled();
    expect(result).toEqual(await readIntent(oversized()));
  });

  it("reads again a prefix whose read was refused last time", async () => {
    const files = memoryFiles();
    const listed: PrFilesResult = {
      ok: true,
      files: [
        {
          ...modified("api/api.go", lines("@@ -40 +40 @@", "-\treturn 1", "+\treturn 2")),
          headBlob: "a1",
        },
      ],
    };
    await visitWith(files, { connect: () => fakeClient(listed, noAccess) });
    const client = fakeClient(listed, noAccess, { ok: true, text: "package api\n" });

    await visitWith(files, { connect: () => client });

    expect(client.filePrefix).toHaveBeenCalledOnce();
  });

  it("reads only the files GitHub flags generated on a visit without the flags", async () => {
    const files = memoryFiles();
    await visitWith(files, {
      connect: () => renderRead(before),
      generatedOf: () => new Set(["src/b.rs"]),
    });
    const client = renderRead(before);

    const result = await visitWith(files, { connect: () => client });

    expect(client.fileContent.mock.calls).toEqual([["src/b.rs"]]);
    expect(result).toEqual(await fromScratch(before));
  });

  it("lands a file in Generated once the page flags it, whatever the store holds for it", async () => {
    const files = memoryFiles();
    await visitWith(files, { connect: () => renderRead(before) });

    const result = await visitWith(files, {
      connect: () => renderRead(before),
      generatedOf: () => new Set(["src/b.rs"]),
    });

    expect(result.ok && result.placements.get("src/b.rs")).toEqual(whole("generated"));
  });

  it("stores only the files the page doesn't flag generated", async () => {
    const files = memoryFiles();
    const set = vi.spyOn(files, "set");

    await visitWith(files, {
      connect: () => renderRead(before),
      generatedOf: () => new Set(["src/b.rs"]),
    });

    expect(set).toHaveBeenCalledOnce();
    expect(set.mock.calls[0]?.[1].size).toBe(1);
  });

  it("counts each file it reuses toward progress at once", async () => {
    const files = memoryFiles();
    await visitWith(files, { connect: () => renderRead(before) });
    const after = [a, { ...b, headBlob: "b2" }];
    const onProgress = vi.fn();

    await intentFor(
      route,
      new AbortController().signal,
      { connect: () => renderRead(after), cache: memoryCache(), files },
      onProgress,
    );

    expect(onProgress.mock.calls).toEqual([[{ checked: 1, total: 2 }], [{ checked: 2, total: 2 }]]);
  });
});
