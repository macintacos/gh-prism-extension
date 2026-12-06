/**
 * The settings the settings view shows, each an on/off switch in its own sync storage item, so a
 * write never overwrites another. The first, `MASTER_SWITCH`, turns all of gh-prism off from each
 * page's next load. Any other setting can turn a whole feature off, live in every open tab;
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

/**
 * Off, every content script returns before it draws, binds, observes, or listens: gh-prism is off
 * on every GitHub page from its next load.
 */
export const MASTER_SWITCH = defineSwitch({
  key: "enabled",
  default: true,
  label: "gh-prism on GitHub",
  description: "Turn it off to see GitHub's own pages.",
});

/** Every code owner feature; the Conversation panel's frame script follows it on its own. */
export const CODE_OWNERS = defineSwitch({
  key: "codeOwners",
  default: true,
  label: "Code owners",
  description:
    "Shows who owns each changed file beside files, reviewers, and comment authors, and filters files by owner.",
});

/** Every setting, in the order the settings view shows them. */
export const SETTINGS = [
  MASTER_SWITCH,
  defineSwitch({
    key: "conversationPanel",
    default: true,
    // Names both: GitHub serves some viewers a pull request's Conversation tab as Overview.
    label: "Conversation / Overview panel",
    description:
      "Read and reply to a pull request's Conversation beside its diffs, from Files changed's toolbar or Shift+\\.",
  }),
  defineSwitch({
    key: "fileSidebar",
    default: true,
    label: "File sidebar",
    description: "Groups changed files into sections and orders the diffs to match.",
  }),
  defineSwitch({
    key: "diffstat",
    default: true,
    label: "Lines changed by section",
    description: "Splits the lines-changed count in the header and each file header by section.",
  }),
  CODE_OWNERS,
  defineSwitch({
    key: "keycapHints",
    default: true,
    label: "Keycap hints",
    description:
      "Shows a control's key on it, such as Shift+J on Older. Off, every key still works.",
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
