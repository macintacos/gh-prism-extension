import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import * as prefs from "../../utils/prefs";
import {
  CODE_OWNERS,
  defineSwitch,
  MASTER_SWITCH,
  readSetting,
  SETTINGS,
  type SwitchSetting,
  settingValueOf,
} from "../../utils/settings";

const standIn = defineSwitch({ key: "standIn", default: true, label: "Stand-in" });

beforeEach(() => {
  fakeBrowser.reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("defineSwitch", () => {
  it("keeps its item at sync:<key>", async () => {
    await standIn.item.setValue(false);

    expect(await fakeBrowser.storage.sync.get("standIn")).toEqual({ standIn: false });
  });
});

describe("settingValueOf", () => {
  it.each([true, false])("passes %s through", (saved) => {
    expect(settingValueOf({ default: true }, saved)).toBe(saved);
  });

  it.each([["on"], ["false"], [1], [0], [null], [undefined], [{}]])(
    "reads %j as the default",
    (saved) => {
      expect(settingValueOf({ default: true }, saved)).toBe(true);
    },
  );
});

describe("readSetting", () => {
  it("reads an unset setting as its default", async () => {
    expect(await readSetting(standIn)).toBe(true);
  });

  it("reads a stored false as false", async () => {
    await fakeBrowser.storage.sync.set({ standIn: false });

    expect(await readSetting(standIn)).toBe(false);
  });

  it.each([["off"], [0], [{ on: false }]])(
    "reads %j as the default and leaves it stored",
    async (saved) => {
      await fakeBrowser.storage.sync.set({ standIn: saved });

      expect(await readSetting(standIn)).toBe(true);
      expect(await fakeBrowser.storage.sync.get(null)).toEqual({ standIn: saved });
    },
  );

  it("reads the default and logs when storage won't read", async () => {
    const failure = new Error("storage down");
    vi.spyOn(fakeBrowser.storage.sync, "get").mockRejectedValue(failure);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await readSetting(standIn)).toBe(true);
    expect(consoleError).toHaveBeenCalledWith(
      "gh-prism: reading the standIn setting failed",
      failure,
    );
  });
});

describe("SETTINGS", () => {
  const settings: readonly SwitchSetting[] = SETTINGS;
  const prefKeys: string[] = Object.values(prefs).flatMap((value) =>
    typeof value === "object" && value !== null && "key" in value ? [value.key] : [],
  );

  it("lists the master switch first, on by default", async () => {
    expect(settings[0]).toBe(MASTER_SWITCH);
    expect(MASTER_SWITCH.key).toBe("enabled");
    expect(MASTER_SWITCH.default).toBe(true);
    expect(await readSetting(MASTER_SWITCH)).toBe(true);
  });

  it("lists the code owners switch last, on by default", async () => {
    expect(settings.at(-1)).toBe(CODE_OWNERS);
    expect(CODE_OWNERS.key).toBe("codeOwners");
    expect(await readSetting(CODE_OWNERS)).toBe(true);
  });

  it("gives every setting its own key", () => {
    const keys = settings.map((setting) => `sync:${setting.key}`);

    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.filter((key) => prefKeys.includes(key))).toEqual([]);
  });
});
