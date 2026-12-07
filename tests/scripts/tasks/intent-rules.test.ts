import { describe, expect, it } from "vitest";
import {
  intentRulesFingerprint,
  type ReadModule,
  runtimeModules,
} from "../../../scripts/tasks/intent-rules";
import { lines } from "../../fixtures/head-scan";

/** A reader over `files`, by root-relative path, that throws on any other path. */
const modules =
  (files: Record<string, string>): ReadModule =>
  (path) => {
    const source = files[path];
    if (source === undefined) throw new Error(`no module ${path}`);
    return source;
  };

describe("runtimeModules", () => {
  it("follows every import the entry runs, through re-exports, side effects and dynamic imports, but no type-only one", () => {
    const read = modules({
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

    expect(runtimeModules(read, "src/entry.ts")).toEqual([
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
    const read = modules({ "src/entry.ts": 'import { a } from "some-package";' });

    expect(() => runtimeModules(read, "src/entry.ts")).toThrow("some-package");
  });

  it.each([
    "export const e = () => import('./e');",
    "export const e = () => import(`./e`);",
    "export const e = (name: string) => import(name);",
  ])("refuses a dynamic import it can't follow: %s", (source) => {
    const read = modules({ "src/entry.ts": source, "src/e.ts": "" });

    expect(() => runtimeModules(read, "src/entry.ts")).toThrow("src/entry.ts");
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
    const before = intentRulesFingerprint(modules(tree));

    const after = intentRulesFingerprint(
      modules({ ...tree, "utils/hunk-rules/rule.ts": "export const rule = 2;" }),
    );

    expect(after).not.toBe(before);
  });

  it("holds when a module the read only takes types from changes", () => {
    const before = intentRulesFingerprint(modules(tree));

    const after = intentRulesFingerprint(
      modules({ ...tree, "utils/intent/t.ts": "export type T = 2;" }),
    );

    expect(after).toBe(before);
  });
});
