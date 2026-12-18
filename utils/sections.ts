import { CONFIG_DIRS, CONFIG_FILES, SCRIPT_FILES } from "./path-rules/config";
import { DOC_DIRS, DOC_FILES, MAN_DIRS } from "./path-rules/docs";
import { GENERATED_FILES } from "./path-rules/generated";
import { TEST_DIRS, TEST_FILES } from "./path-rules/tests";

/**
 * Path rules ported from changeset.nvim's `lua/changeset/sections.lua` at
 * macintacos/changeset.nvim@2b6115db3a5394a207836afdeaa8237225b8de93 — the glob strings are
 * copied verbatim, plus the `e2e`, `unit`, and `jstests` test dirs, `*.e2e.*` and `*Tests.java` test files, `*.config.*` tool configs
 * such as `vite.config.ts`, `*.bazel` build files, `LICENSE*` files, and `man1`–`man9` man page
 * dirs, and `*.pkl` files going to Config ahead of Tests and Docs, so diff that file against this one and `utils/path-rules/` when syncing. Upstream's labels and icons are not ported; this sidebar's
 * own live in `entrypoints/content/ui/section-catalog.ts`.
 * Upstream's `test_rule` is ported in `utils/hunk-rules/inline-tests.ts`.
 */

/** The sidebar's sections, in display order. */
export const SECTIONS = ["implementation", "tests", "docs", "config", "generated"] as const;

/** Names one of the sidebar's sections, in the order {@link SECTIONS} lists them. */
export type SectionKey = (typeof SECTIONS)[number];

/**
 * The section a changed file belongs in, from its repo-relative `/`-separated path.
 * Generated wins, then any Pkl file is Config, then Tests, Docs & Comments and Config in that
 * order; anything unmatched is Implementation.
 *
 * @param generated - Whether the file is known to be generated, e.g. from a
 *   `linguist-generated` attribute or a Go `// Code generated … DO NOT EDIT.` header;
 *   `classify` reads only the path.
 */
export function classify(path: string, generated = false): SectionKey {
  const dirs = path.split("/").slice(0, -1);
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (generated || GENERATED_FILES.test(name)) return "generated";
  if (name.endsWith(".pkl")) return "config";
  if (hasDir(dirs, TEST_DIRS) || TEST_FILES.test(name)) return "tests";
  if (
    DOC_FILES.test(name) ||
    hasDir(dirs, MAN_DIRS) ||
    (name.endsWith(".txt") && hasDir(dirs, DOC_DIRS))
  ) {
    return "docs";
  }
  if (CONFIG_FILES.test(name) || (hasDir(dirs, CONFIG_DIRS) && !SCRIPT_FILES.test(name))) {
    return "config";
  }
  return "implementation";
}

function hasDir(dirs: readonly string[], names: ReadonlySet<string>): boolean {
  return dirs.some((dir) => names.has(dir));
}
