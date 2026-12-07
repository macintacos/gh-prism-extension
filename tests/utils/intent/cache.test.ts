import { describe, expect, it, vi } from "vitest";
import {
  forgetRetiredIntents,
  type IntentStorage,
  storedIntents,
} from "../../../utils/intent/cache";
import type { FileLines, IntentResult } from "../../../utils/intent/read";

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
