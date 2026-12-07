import { describe, expect, it, vi } from "vitest";
import type { PrRef } from "../../../utils/github/pr-ref";
import {
  forgetRetiredIntents,
  type IntentStorage,
  storedFileIntents,
  storedIntents,
} from "../../../utils/intent/cache";
import type { FileIntent, FileLines, IntentResult } from "../../../utils/intent/read";

/** Storage that, like chrome.storage, keeps a JSON copy of each value. */
function jsonStorage(): IntentStorage & { values: Map<string, string> } {
  const values = new Map<string, string>();

  return {
    values,
    getItem: async (key) => {
      const value = values.get(key);
      return value === undefined ? null : JSON.parse(value);
    },
    setItem: async (key, value) => {
      values.set(key, JSON.stringify(value));
    },
    removeItems: async (keys) => {
      for (const key of keys) values.delete(key);
    },
  };
}

/** Makes `storage` refuse, as a full one does, the next `times` writes of `key`'s entry. */
function refuseEntry(storage: IntentStorage, key: string, times: number) {
  const setItem = storage.setItem;
  let left = times;
  storage.setItem = (item, value) =>
    item.endsWith(`:${key}`) && left-- > 0
      ? Promise.reject(new Error("QUOTA_BYTES quota exceeded"))
      : setItem(item, value);
}

const RULES = "a".repeat(64);

const landed: Extract<IntentResult, { ok: true }> = {
  ok: true,
  placements: new Map([
    ["README.md", { kind: "whole", section: "docs" }],
    ["src/client/sdk.gen.ts", { kind: "whole", section: "generated" }],
    [
      "src/render.rs",
      {
        kind: "split",
        shares: [
          {
            section: "implementation",
            hunks: [{ first: 4, last: 9 }],
            lines: { added: 3, removed: 1 },
          },
          { section: "docs", hunks: [undefined], lines: { added: 0, removed: 2 } },
        ],
      },
    ],
  ]),
  lines: new Map<string, FileLines>([
    ["README.md", { added: 1, removed: 1 }],
    ["src/render.rs", { added: 3, removed: 3 }],
    ["logo.png", "binary"],
  ]),
  commentLines: new Map([["src/render.rs", { added: 1, removed: 0 }]]),
};

describe("storedIntents", () => {
  it("misses a stored entry without comment lines", async () => {
    const storage = jsonStorage();
    const cache = storedIntents(storage, 10, RULES);
    await cache.set("a", landed);
    for (const [key, value] of storage.values)
      storage.values.set(key, value.replace('"commentLines"', '"other"'));

    expect(await cache.get("a")).toBeUndefined();
  });

  it("gives back a stored result, with its maps and hunks that have no head lines", async () => {
    const cache = storedIntents(jsonStorage(), 10, RULES);
    await cache.set("a", landed);
    expect(await cache.get("a")).toEqual(landed);
  });

  it("misses a result stored under other rules", async () => {
    const storage = jsonStorage();
    await storedIntents(storage, 10, RULES).set("a", landed);

    expect(await storedIntents(storage, 10, "b".repeat(64)).get("a")).toBeUndefined();
    expect(await storedIntents(storage, 10, RULES).get("a")).toEqual(landed);
  });

  it("misses a key it hasn't stored", async () => {
    const cache = storedIntents(jsonStorage(), 10, RULES);
    await cache.set("a", landed);
    expect(await cache.get("b")).toBeUndefined();
  });

  it("keeps only the most recently stored results, up to its limit", async () => {
    const cache = storedIntents(jsonStorage(), 2, RULES);
    for (const key of ["a", "b", "c", "b"]) await cache.set(key, landed);

    const kept = [];
    for (const key of ["a", "b", "c"]) if (await cache.get(key)) kept.push(key);
    expect(kept).toEqual(["b", "c"]);
  });

  it("drops the oldest half of its results to make room when storage refuses one", async () => {
    const storage = jsonStorage();
    const cache = storedIntents(storage, 10, RULES);
    for (const key of ["a", "b", "c", "d"]) await cache.set(key, landed);
    vi.spyOn(storage, "setItem").mockRejectedValueOnce(new Error("QUOTA_BYTES quota exceeded"));

    await cache.set("e", landed);

    const kept = [];
    for (const key of ["a", "b", "c", "d", "e"]) if (await cache.get(key)) kept.push(key);
    expect(kept).toEqual(["c", "d", "e"]);
    expect(storage.values.size).toBe(4);
  });

  it("keeps dropping its oldest results past the limit after making room", async () => {
    const storage = jsonStorage();
    const cache = storedIntents(storage, 4, RULES);
    for (const key of ["a", "b", "c", "d"]) await cache.set(key, landed);
    vi.spyOn(storage, "setItem").mockRejectedValueOnce(new Error("QUOTA_BYTES quota exceeded"));
    await cache.set("e", landed);

    for (const key of ["f", "g"]) await cache.set(key, landed);

    const kept = [];
    for (const key of ["c", "d", "e", "f", "g"]) if (await cache.get(key)) kept.push(key);
    expect(kept).toEqual(["d", "e", "f", "g"]);
    expect(storage.values.size).toBe(5);
  });

  it("halves its results again when storage refuses one even after it made room", async () => {
    const storage = jsonStorage();
    const cache = storedIntents(storage, 10, RULES);
    for (const key of ["a", "b", "c", "d"]) await cache.set(key, landed);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    refuseEntry(storage, "e", 2);
    await cache.set("e", landed);
    error.mockRestore();
    refuseEntry(storage, "f", 1);

    await cache.set("f", landed);

    const kept = [];
    for (const key of ["a", "b", "c", "d", "e", "f"]) if (await cache.get(key)) kept.push(key);
    expect(kept).toEqual(["d", "f"]);
    expect(storage.values.size).toBe(3);
  });

  it("misses a stored entry whose placements it can't read", async () => {
    const storage = jsonStorage();
    const cache = storedIntents(storage, 10, RULES);
    await cache.set("a", landed);
    for (const [key, value] of storage.values)
      storage.values.set(key, value.replace('"whole"', '"sideways"'));

    expect(await cache.get("a")).toBeUndefined();
  });

  it("misses, and logs, when storage fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const cache = storedIntents(
      { ...jsonStorage(), getItem: () => Promise.reject(new Error("quota")) },
      10,
      RULES,
    );

    expect(await cache.get("a")).toBeUndefined();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe("storedFileIntents", () => {
  const files = new Map<string, FileIntent>([
    [
      "k1",
      { placement: { kind: "whole", section: "tests" }, commentLines: { added: 0, removed: 0 } },
    ],
    ["k2", { placement: undefined, commentLines: { added: 2, removed: 1 } }],
    [
      "k3",
      { placement: landed.placements.get("src/render.rs"), commentLines: { added: 1, removed: 0 } },
    ],
  ]);
  const prNumbered = (number: number): PrRef => ({ kind: "pr", owner: "o", repo: "r", number });
  const pr = prNumbered(1);

  it("gives back a pull request's stored files, with those that keep their path section and hunks that have no head lines", async () => {
    const store = storedFileIntents(jsonStorage(), 10, RULES);

    await store.set(pr, files);

    expect(await store.get(pr)).toEqual(files);
  });

  it("finds a pull request's files whatever case its owner and repo are named in", async () => {
    const store = storedFileIntents(jsonStorage(), 10, RULES);

    await store.set({ ...pr, owner: "O", repo: "R" }, files);

    expect(await store.get(pr)).toEqual(files);
  });

  it("holds only the files a pull request stored last", async () => {
    const store = storedFileIntents(jsonStorage(), 10, RULES);
    const latest = new Map([
      ["k4", { placement: undefined, commentLines: { added: 0, removed: 0 } }],
    ]);

    await store.set(pr, files);
    await store.set(pr, latest);

    expect(await store.get(pr)).toEqual(latest);
  });

  it("misses files stored under other rules", async () => {
    const storage = jsonStorage();
    await storedFileIntents(storage, 10, RULES).set(pr, files);

    expect(await storedFileIntents(storage, 10, "b".repeat(64)).get(pr)).toEqual(new Map());
  });

  it("keeps the files of only the most recently stored pull requests, up to its limit", async () => {
    const storage = jsonStorage();
    const store = storedFileIntents(storage, 2, RULES);
    for (const number of [1, 2, 3, 2]) await store.set(prNumbered(number), files);

    const kept = [];
    for (const number of [1, 2, 3])
      if ((await store.get(prNumbered(number))).size > 0) kept.push(number);
    expect(kept).toEqual([2, 3]);
    expect(storage.values.size).toBe(3);
  });

  it("misses files whose placements it can't read", async () => {
    const storage = jsonStorage();
    const store = storedFileIntents(storage, 10, RULES);
    await store.set(pr, files);
    for (const [key, value] of storage.values)
      storage.values.set(key, value.replace('"whole"', '"sideways"'));

    expect(await store.get(pr)).toEqual(new Map());
  });

  it("misses, and logs, when storage fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const store = storedFileIntents(
      { ...jsonStorage(), getItem: () => Promise.reject(new Error("quota")) },
      10,
      RULES,
    );

    expect(await store.get(pr)).toEqual(new Map());
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe("forgetRetiredIntents", () => {
  it("drops the retired intent.v1 entries, keeping what storedIntents kept", async () => {
    const storage = jsonStorage();
    const cache = storedIntents(storage, 10, RULES);
    await cache.set("a", landed);
    await storage.setItem("local:intent.v1", ["k"]);
    await storage.setItem("local:intent.v1:k", {});

    await forgetRetiredIntents(storage);

    expect(await cache.get("a")).toEqual(landed);
    expect([...storage.values.keys()].filter((key) => key.startsWith("local:intent.v1"))).toEqual(
      [],
    );
  });
});
