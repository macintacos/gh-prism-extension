import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { intentRulesFingerprint, runtimeModules } from "../../../scripts/tasks/intent-rules";
import { lines } from "../../fixtures/head-scan";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "gh-prism-intent-rules-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Writes each of `files`, by root-relative path, under `root`. */
function write(files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

describe("runtimeModules", () => {
  it("follows every import the entry runs, through re-exports, side effects and dynamic imports, but no type-only one", () => {
    write({
      "src/entry.ts": lines(
        'import { a } from "./a";',
        'import { type B, b } from "../lib/b";',
        'import type { T } from "./types";',
        'export type { U } from "./more-types";',
        'export { c } from "./c";',
        'import "./d";',
        'export const e = () => import("./e");',
      ),
      "src/a.ts": lines("import {", "  f,", '} from "./f";'),
      "lib/b.ts": "",
      "src/c.ts": "",
      "src/d.ts": "",
      "src/e.ts": "",
      "src/f.ts": "",
      "src/types.ts": 'import { g } from "./g";',
      "src/more-types.ts": "",
    });

    expect(runtimeModules(root, "src/entry.ts")).toEqual([
      "lib/b.ts",
      "src/a.ts",
      "src/c.ts",
      "src/d.ts",
      "src/e.ts",
      "src/entry.ts",
      "src/f.ts",
    ]);
  });

  it("refuses an entry that runs a package's code, which no source hash covers", () => {
    write({ "src/entry.ts": 'import { a } from "some-package";' });

    expect(() => runtimeModules(root, "src/entry.ts")).toThrow("some-package");
  });
});

describe("intentRulesFingerprint", () => {
  const tree = {
    "utils/intent/read.ts": lines(
      'import { rule } from "../hunk-rules/rule";',
      'import type { T } from "./t";',
    ),
    "utils/hunk-rules/rule.ts": "export const rule = 1;",
    "utils/intent/t.ts": "export type T = 1;",
  };

  it("changes when a module the read runs changes", () => {
    write(tree);
    const before = intentRulesFingerprint(root);

    write({ "utils/hunk-rules/rule.ts": "export const rule = 2;" });

    expect(intentRulesFingerprint(root)).not.toBe(before);
  });

  it("holds when a module the read only takes types from changes", () => {
    write(tree);
    const before = intentRulesFingerprint(root);

    write({ "utils/intent/t.ts": "export type T = 2;" });

    expect(intentRulesFingerprint(root)).toBe(before);
  });
});
