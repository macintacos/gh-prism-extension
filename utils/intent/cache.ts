/**
 * Keeps landed intent in extension storage, so a revisit to an unchanged diff skips reading it,
 * and each pull request's per-file results, so a read at its next head reads only what changed.
 */

import type { HeadLineSpan, LineCounts } from "../github/pr-diff";
import { type PrRef, prKeyOf } from "../github/pr-ref";
import { SECTIONS } from "../sections";
import type { FileIntent, FileLines, IntentResult, Placement, SectionShare } from "./read";

/** An `ok` intent result: the kind the cache stores, as `intentFor` caches only those. */
export type LandedIntent = Extract<IntentResult, { ok: true }>;

/** Landed intent by a key naming the diff it was read from. Never rejects: a storage failure is a miss. */
export interface IntentCache {
  get(key: string): Promise<LandedIntent | undefined>;
  set(key: string, intent: LandedIntent): Promise<void>;
}

/** Each pull request's latest per-file results, by file key. Never rejects: a storage failure reads as no files. */
export interface FileIntentStore {
  get(pr: PrRef): Promise<ReadonlyMap<string, FileIntent>>;
  /** Replaces whatever `pr` held. */
  set(pr: PrRef, files: ReadonlyMap<string, FileIntent>): Promise<void>;
}

type LocalKey = `local:${string}`;

/** The slice of WXT's `storage` the cache uses. */
export interface IntentStorage {
  getItem(key: LocalKey): Promise<unknown>;
  setItem(key: LocalKey, value: unknown): Promise<void>;
  removeItems(keys: LocalKey[]): Promise<void>;
}

type StoredShare = Omit<SectionShare, "hunks"> & { readonly hunks: (HeadLineSpan | null)[] };

type StoredPlacement =
  | Exclude<Placement, { kind: "split" }>
  | { readonly kind: "split"; readonly shares: readonly StoredShare[] };

/** JSON has no `undefined` or `Map`, and chrome.storage keeps values as JSON. */
interface StoredIntent {
  readonly placements: readonly (readonly [string, StoredPlacement])[];
  readonly lines: readonly (readonly [string, FileLines])[];
  readonly commentLines: readonly (readonly [string, LineCounts])[];
}

/** One pull request's files: key, placement (`null` keeps the path section), comment lines. */
interface StoredFiles {
  readonly rules: string;
  readonly files: readonly (readonly [string, StoredPlacement | null, LineCounts])[];
}

// The entries' shape is versioned in their keys; a new shape takes a new prefix, and
// forgetRetiredIntents drops the old one.
const INDEX: LocalKey = "local:intent.v2";
const FILES_INDEX: LocalKey = "local:file-intents.v1";
const RETIRED_INDEX: LocalKey = "local:intent.v1";
const entryOf = (index: LocalKey, key: string): LocalKey => `${index}:${key}`;

const toStoredPlacement = (placement: Placement): StoredPlacement =>
  placement.kind === "split"
    ? {
        ...placement,
        shares: placement.shares.map((share) => ({
          ...share,
          hunks: share.hunks.map((span) => span ?? null),
        })),
      }
    : placement;

const fromStoredPlacement = (placement: StoredPlacement): Placement =>
  placement.kind === "split"
    ? {
        ...placement,
        shares: placement.shares.map((share) => ({
          ...share,
          hunks: share.hunks.map((span) => span ?? undefined),
        })),
      }
    : placement;

const toStored = ({ placements, lines, commentLines }: LandedIntent): StoredIntent => ({
  placements: [...placements].map(([path, placement]) => [path, toStoredPlacement(placement)]),
  lines: [...lines],
  commentLines: [...commentLines],
});

const fromStored = ({ placements, lines, commentLines }: StoredIntent): LandedIntent => ({
  ok: true,
  placements: new Map(
    placements.map(([path, placement]) => [path, fromStoredPlacement(placement)]),
  ),
  lines: new Map(lines),
  commentLines: new Map(commentLines),
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isEntry = (value: unknown): value is [string, unknown] =>
  Array.isArray(value) && value.length === 2 && typeof value[0] === "string";

const isSection = (value: unknown) => SECTIONS.some((key) => key === value);

const isCounts = (value: unknown) =>
  isObject(value) && typeof value.added === "number" && typeof value.removed === "number";

const isSpan = (value: unknown) =>
  value === null ||
  (isObject(value) && typeof value.first === "number" && typeof value.last === "number");

const isShare = (value: unknown) =>
  isObject(value) &&
  isSection(value.section) &&
  Array.isArray(value.hunks) &&
  value.hunks.every(isSpan) &&
  isCounts(value.lines);

const isPlacement = (value: unknown) =>
  isObject(value) &&
  (value.kind === "whole"
    ? isSection(value.section)
    : value.kind === "split" && Array.isArray(value.shares) && value.shares.every(isShare));

const isStored = (value: unknown): value is StoredIntent =>
  isObject(value) &&
  Array.isArray(value.placements) &&
  value.placements.every((entry) => isEntry(entry) && isPlacement(entry[1])) &&
  Array.isArray(value.lines) &&
  value.lines.every((entry) => isEntry(entry) && (entry[1] === "binary" || isCounts(entry[1]))) &&
  Array.isArray(value.commentLines) &&
  value.commentLines.every((entry) => isEntry(entry) && isCounts(entry[1]));

const isStoredFile = (value: unknown) =>
  Array.isArray(value) &&
  value.length === 3 &&
  typeof value[0] === "string" &&
  (value[1] === null || isPlacement(value[1])) &&
  isCounts(value[2]);

const isStoredFiles = (value: unknown): value is StoredFiles =>
  isObject(value) &&
  typeof value.rules === "string" &&
  Array.isArray(value.files) &&
  value.files.every(isStoredFile);

const isKeys = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((key) => typeof key === "string");

/**
 * Entries in `storage` under `index`'s prefix, of which `index` lists the `limit` most recently
 * set; setting one removes those past the limit. When storage refuses an entry, as a full
 * `storage.local` does, setting it removes the older half of the others and tries once more.
 * Rejects when storage does.
 */
function recentEntries(storage: IntentStorage, index: LocalKey, limit: number) {
  const entryKey = (key: string) => entryOf(index, key);

  /** Sets `key`'s entry, making room among `others` if it must; resolves to the others kept. */
  async function write(key: string, value: unknown, others: string[]): Promise<string[]> {
    try {
      await storage.setItem(entryKey(key), value);
      return others;
    } catch {
      const newer = others.slice(0, Math.floor(others.length / 2));
      await storage.removeItems(others.slice(newer.length).map(entryKey));
      await storage.setItem(index, newer);
      await storage.setItem(entryKey(key), value);
      return newer;
    }
  }

  return {
    get: (key: string) => storage.getItem(entryKey(key)),
    async set(key: string, value: unknown) {
      const listed = await storage.getItem(index);
      // ponytail: two tabs storing at once can each drop the other's key, orphaning an entry that
      // neither the limit nor making room evicts, so its bytes stay in a full storage.local; store
      // the index per entry if orphans pile up.
      const others = isKeys(listed) ? listed.filter((other) => other !== key) : [];

      const kept = [key, ...(await write(key, value, others))];
      await storage.setItem(index, kept.slice(0, limit));
      await storage.removeItems(kept.slice(limit).map(entryKey));
    },
  };
}

/**
 * An {@link IntentCache} in `storage` that keeps the `limit` most recently stored results. It
 * answers only what it stored under `rules`, the fingerprint of the code that placed them, so a
 * build that places files differently misses every result an older build stored.
 */
export function storedIntents(storage: IntentStorage, limit: number, rules: string): IntentCache {
  const entries = recentEntries(storage, INDEX, limit);
  const scoped = (key: string) => `${rules}:${key}`;

  return {
    async get(key) {
      try {
        const stored = await entries.get(scoped(key));
        return isStored(stored) ? fromStored(stored) : undefined;
      } catch (error) {
        console.error("gh-prism: reading cached sections failed", error);
        return undefined;
      }
    },
    async set(key, intent) {
      try {
        await entries.set(scoped(key), toStored(intent));
      } catch (error) {
        console.error("gh-prism: caching sections failed", error);
      }
    },
  };
}

/**
 * A {@link FileIntentStore} in `storage` that keeps the files of the `limit` most recently stored
 * pull requests, one entry each under its lowercased `owner/repo#number`. Like
 * {@link storedIntents}, it answers only what it stored under `rules`.
 */
export function storedFileIntents(
  storage: IntentStorage,
  limit: number,
  rules: string,
): FileIntentStore {
  const entries = recentEntries(storage, FILES_INDEX, limit);

  return {
    async get(pr) {
      try {
        const stored = await entries.get(prKeyOf(pr));
        if (!isStoredFiles(stored) || stored.rules !== rules) return new Map();
        return new Map(
          stored.files.map(([key, placement, commentLines]) => [
            key,
            { placement: placement ? fromStoredPlacement(placement) : undefined, commentLines },
          ]),
        );
      } catch (error) {
        console.error("gh-prism: reading cached file sections failed", error);
        return new Map();
      }
    },
    async set(pr, files) {
      const stored: StoredFiles = {
        rules,
        files: [...files].map(([key, { placement, commentLines }]) => [
          key,
          placement ? toStoredPlacement(placement) : null,
          commentLines,
        ]),
      };
      try {
        await entries.set(prKeyOf(pr), stored);
      } catch (error) {
        console.error("gh-prism: caching file sections failed", error);
      }
    },
  };
}

/**
 * Drops the retired `intent.v1` entries, which no build reads. Never rejects: a storage failure is
 * logged.
 */
export async function forgetRetiredIntents(storage: IntentStorage): Promise<void> {
  try {
    const retired = await storage.getItem(RETIRED_INDEX);
    await storage.removeItems([
      RETIRED_INDEX,
      ...(isKeys(retired) ? retired.map((key) => entryOf(RETIRED_INDEX, key)) : []),
    ]);
  } catch (error) {
    console.error("gh-prism: clearing retired cached sections failed", error);
  }
}
