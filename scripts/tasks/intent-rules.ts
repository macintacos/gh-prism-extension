import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** The module whose runtime imports decide where intent places a file. */
const READ = "utils/intent/read.ts";

/** A module's source by its path from the repository root, written with forward slashes. */
export type ReadModule = (path: string) => string;

const fromWorkingTree: ReadModule = (path) => readFileSync(join(ROOT, path), "utf8");

// Every import, re-export, side-effect import, and dynamic import, except `import type` and
// `export type`. An inline `import { type A }` still counts: hashing a module too many is harmless.
const RUNTIME_SPECIFIER =
  /^(?:import|export)\s+(?!type\s)[^;]*?\bfrom\s+"([^"]+)"|^import\s+"([^"]+)"|\bimport\(\s*"([^"]+)"\s*\)/gms;
// A dynamic import of anything but one double-quoted string, which RUNTIME_SPECIFIER can't read.
const UNFOLLOWABLE_IMPORT = /\bimport\((?!\s*"[^"]+"\s*\))/;

const runtimeSpecifiers = (source: string): string[] =>
  [...source.matchAll(RUNTIME_SPECIFIER)].map(
    ([, from, bare, dynamic]) => from ?? bare ?? dynamic ?? "",
  );

/**
 * `entry` and every module it runs, as `read` gives them, sorted, followed through relative
 * imports to `.ts` files. Throws on a package import, whose code changes with its version, which
 * no source hash sees, and on a dynamic import whose module it can't name.
 */
export function runtimeModules(read: ReadModule, entry: string): string[] {
  const seen = new Set<string>();
  const visit = (path: string) => {
    if (seen.has(path)) return;
    seen.add(path);

    const source = read(path);
    if (UNFOLLOWABLE_IMPORT.test(source))
      throw new Error(`${path} imports a module by something other than a double-quoted string`);
    for (const specifier of runtimeSpecifiers(source)) {
      if (!specifier.startsWith(".")) throw new Error(`${path} runs package ${specifier}`);
      visit(posix.join(posix.dirname(path), `${specifier}.ts`));
    }
  };

  visit(entry);
  return [...seen].sort();
}

/**
 * A SHA-256 over the path and source of every module intent's read runs, read from the working
 * tree unless `read` says otherwise: it changes whenever the code that places files does, so a
 * cached placement from other rules never answers.
 */
export function intentRulesFingerprint(read = fromWorkingTree): string {
  const hash = createHash("sha256");
  for (const path of runtimeModules(read, READ)) hash.update(`${path}\0${read(path)}\0`);
  return hash.digest("hex");
}
