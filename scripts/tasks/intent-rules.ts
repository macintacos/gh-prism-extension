import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** The module whose runtime imports decide where intent places a file. */
const READ = "utils/intent/read.ts";

// Every import, re-export, side-effect import, and dynamic import, except `import type` and
// `export type`. An inline `import { type A }` still counts: hashing a module too many is harmless.
const RUNTIME_SPECIFIER =
  /^(?:import|export)\s+(?!type\s)[^;]*?\bfrom\s+"([^"]+)"|^import\s+"([^"]+)"|\bimport\(\s*"([^"]+)"\s*\)/gms;

const runtimeSpecifiers = (source: string): string[] =>
  [...source.matchAll(RUNTIME_SPECIFIER)].map(
    ([, from, bare, dynamic]) => from ?? bare ?? dynamic ?? "",
  );

/**
 * `entry` and every module it runs, root-relative and sorted, followed through relative imports
 * to `.ts` files. Throws on a package import: its code changes with its version, which no source
 * hash sees.
 */
export function runtimeModules(root: string, entry: string): string[] {
  const seen = new Set<string>();
  const visit = (path: string) => {
    if (seen.has(path)) return;
    seen.add(path);

    for (const specifier of runtimeSpecifiers(readFileSync(join(root, path), "utf8"))) {
      if (!specifier.startsWith(".")) throw new Error(`${path} runs package ${specifier}`);
      // Forward slashes, so the hash is the same whichever system builds.
      visit(relative(root, resolve(root, dirname(path), `${specifier}.ts`)).replaceAll("\\", "/"));
    }
  };

  visit(entry);
  return [...seen].sort();
}

/**
 * A SHA-256 over the path and source of every module intent's read runs: it changes whenever the
 * code that places files does, so a cached placement from other rules never answers.
 */
export function intentRulesFingerprint(root = ROOT): string {
  const hash = createHash("sha256");
  for (const path of runtimeModules(root, READ)) {
    hash
      .update(`${path}\0`)
      .update(readFileSync(join(root, path)))
      .update("\0");
  }
  return hash.digest("hex");
}
