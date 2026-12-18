import { CONFIG_DIRS, CONFIG_FILES, RESOURCE_DIRS, SCRIPT_FILES } from "./path-rules/config";
import { DOC_DIRS, DOC_FILES, DOC_TREE_DIRS } from "./path-rules/docs";
import { GENERATED_DIRS, GENERATED_FILES } from "./path-rules/generated";
import { TEST_DIRS, TEST_FILES } from "./path-rules/tests";

/**
 * Path rules ported from changeset.nvim's `lua/changeset/sections.lua` at
 * macintacos/changeset.nvim@2b6115db3a5394a207836afdeaa8237225b8de93. The globs and directory
 * names live in `utils/path-rules/`, each noting what it adds to upstream; here, `*.pkl` files
 * go to Config ahead of Tests and Docs, and resource bundles' files (asset catalogs and Core
 * Data models) skip Config, which upstream doesn't do. Diff upstream against both when syncing.
 * Upstream's labels and icons are not ported; this sidebar's own live in
 * `entrypoints/content/ui/section-catalog.ts`. Upstream's `test_rule` is ported in
 * `utils/hunk-rules/inline-tests.ts`.
 */

/** The sidebar's sections, in display order. */
export const SECTIONS = ["implementation", "tests", "docs", "config", "generated"] as const;

/** Names one of the sidebar's sections, in the order {@link SECTIONS} lists them. */
export type SectionKey = (typeof SECTIONS)[number];

/**
 * The section a changed file belongs in, from its repo-relative `/`-separated path.
 * Generated wins, then any Pkl file is Config, then Tests, Docs & Comments and Config in that
 * order, though a resource bundle's files (asset catalogs and Core Data models) skip Config;
 * anything unmatched is Implementation.
 *
 * @param generated - Whether the file is known to be generated, e.g. from a
 *   `linguist-generated` attribute or a Go `// Code generated … DO NOT EDIT.` header;
 *   `classify` reads only the path.
 */
export function classify(path: string, generated = false): SectionKey {
  const dirs = path.split("/").slice(0, -1);
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (generated || GENERATED_FILES.test(name) || hasDir(dirs, GENERATED_DIRS)) return "generated";
  if (name.endsWith(".pkl")) return "config";
  if (hasDir(dirs, TEST_DIRS) || TEST_FILES.test(name)) return "tests";
  if (
    DOC_FILES.test(name) ||
    hasDir(dirs, DOC_TREE_DIRS) ||
    (name.endsWith(".txt") && hasDir(dirs, DOC_DIRS))
  ) {
    return "docs";
  }
  if (hasDir(dirs, RESOURCE_DIRS)) return "implementation";
  if (CONFIG_FILES.test(name) || (hasDir(dirs, CONFIG_DIRS) && !SCRIPT_FILES.test(name))) {
    return "config";
  }
  return "implementation";
}

function hasDir(dirs: readonly string[], pattern: RegExp): boolean {
  return dirs.some((dir) => pattern.test(dir));
}
