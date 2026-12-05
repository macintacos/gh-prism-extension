/**
 * The settings the settings view shows, each an on/off switch in its own sync storage item, so a
 * write never overwrites another. A setting can turn a whole feature off, live in every open tab;
 * the choices a reviewer makes on the page itself stay preferences, in `prefs.ts`. A key never
 * changes once released.
 */

import { storage, type WxtStorageItem } from "wxt/utils/storage";

/** An on/off setting the settings view shows. */
export interface SwitchSetting<K extends string = string> {
  /** Its storage key, under `sync:`; never a key a preference in `prefs.ts` uses. */
  readonly key: K;
  /** A new setting starts on, so it changes nothing for current users. */
  readonly default: true;
  readonly label: string;
  /** One line the view shows under the label. */
  readonly description?: string;
  /**
   * Write through it; read through `readSetting` or `followSettings`, since a stored value of
   * another shape reads back as is.
   */
  readonly item: WxtStorageItem<boolean, Record<string, unknown>>;
}

/** A switch from its definition, stored at `sync:<key>`. */
export function defineSwitch<const K extends string>(
  setting: Omit<SwitchSetting<K>, "item">,
): SwitchSetting<K> {
  return {
    ...setting,
    item: storage.defineItem<boolean>(`sync:${setting.key}`, { fallback: setting.default }),
  };
}

/** Every setting, in the order the settings view shows them. */
export const SETTINGS = [
  defineSwitch({
    key: "conversationPanel",
    default: true,
    label: "Conversation panel",
    description:
      "Read and reply to a pull request's Conversation beside its diffs, from Files changed's toolbar or Shift+\\.",
  }),
  defineSwitch({
    key: "fileSidebar",
    default: true,
    label: "File sidebar",
    description: "Groups changed files into sections and orders the diffs to match.",
  }),
] as const satisfies readonly SwitchSetting[];

/**
 * `saved` when it is on or off, else `setting`'s default: a value of another shape, such as one
 * another gh-prism version synced, is never trusted.
 */
export const settingValueOf = (setting: Pick<SwitchSetting, "default">, saved: unknown): boolean =>
  typeof saved === "boolean" ? saved : setting.default;

/** `setting`'s stored value; its default when unset, of another shape, or unreadable. */
export async function readSetting(setting: SwitchSetting): Promise<boolean> {
  try {
    return settingValueOf(setting, await setting.item.getValue());
  } catch (error: unknown) {
    console.error(`gh-prism: reading the ${setting.key} setting failed`, error);
    return setting.default;
  }
}
