/**
 * The settings view: gh-prism's mark, then one on/off switch per setting, saved on click; while the
 * master switch is off, the others disabled, and after it flips, an offer to reload GitHub's tabs.
 */

import { readSetting, type SwitchSetting } from "../../utils/settings";
import { el } from "../content/ui/dom";
import { prismMark } from "../content/ui/mark";

/** What the settings view draws, and the tab API it reloads GitHub's tabs through. */
export interface SettingsViewOptions {
  readonly settings: readonly SwitchSetting[];
  /**
   * One of `settings`. While it is off, the others are disabled. Each landed flip offers to reload
   * GitHub's tabs.
   */
  readonly master: SwitchSetting;
  /**
   * The promise forms of `browser.tabs.query` and `.reload`, without their callback overloads, so a
   * test can stub them.
   */
  readonly tabs: {
    query(queryInfo: { url: string }): Promise<readonly { id?: number }[]>;
    reload(tabId: number): Promise<void>;
  };
}

const SENTENCE =
  "tw:m-0 tw:text-body-small tw:leading-body-small tw:text-fg-muted tw:text-pretty tw:not-empty:pt-3";

/** Draws `settings` into `root` at their saved values, read before anything is drawn. */
export async function mountSettingsView(
  root: HTMLElement,
  { settings, master, tabs }: SettingsViewOptions,
): Promise<void> {
  const saved = await Promise.all(settings.map((setting) => readSetting(setting)));
  // Fails open, as readSetting does.
  const savedValue = (setting: SwitchSetting): boolean =>
    saved[settings.indexOf(setting)] ?? setting.default;

  const doc = root.ownerDocument;
  const notice = el(doc, "p", `gh-prism-settings-notice tw:px-1 ${SENTENCE}`);
  notice.setAttribute("role", "status");
  const offSentence = el(doc, "p", `gh-prism-settings-off ${SENTENCE}`);
  const offer = reloadOffer(doc, tabs);

  const features = settings
    .filter((setting) => setting !== master)
    .map((setting) => settingRow(doc, setting, savedValue(setting), { size: "small", notice }));
  const showMaster = (on: boolean): void => {
    offSentence.textContent = on ? "" : OFF;
    for (const { toggle } of features) {
      if (on) toggle.removeAttribute("aria-disabled");
      else toggle.setAttribute("aria-disabled", "true");
    }
  };
  const masterRow = settings.includes(master)
    ? settingRow(doc, master, savedValue(master), {
        size: "medium",
        notice,
        onShow: showMaster,
        onSaved: (toggle) => void offer.show(toggle),
      }).row
    : undefined;
  showMaster(savedValue(master));

  root.append(
    settingsHeader(doc),
    el(
      doc,
      "main",
      "tw:px-3 tw:py-4",
      ...(masterRow ? [masterCard(doc, masterRow, [offSentence, offer.root])] : []),
      el(
        doc,
        "h2",
        "tw:mx-1 tw:mt-5 tw:mb-2 tw:text-body-small tw:leading-body-small tw:font-semibold tw:text-fg-muted",
        "Features",
      ),
      el(
        doc,
        "ul",
        "gh-prism-settings tw:m-0 tw:list-none tw:p-0 tw:rounded-medium tw:border tw:border-border-default",
        ...features.map(({ row }) =>
          el(doc, "li", "tw:px-4 tw:py-3 tw:not-first:border-t tw:border-border-muted", row),
        ),
      ),
      notice,
    ),
  );
}

/** The mark, then gh-prism's name in monospace before "Settings". */
const settingsHeader = (doc: Document): HTMLElement =>
  el(
    doc,
    "header",
    "gh-prism-settings-header tw:flex tw:items-center tw:gap-2 tw:border-b tw:border-border-default tw:bg-bg-muted tw:px-4 tw:py-3",
    prismMark(doc),
    el(
      doc,
      "h1",
      "tw:m-0 tw:text-title-small tw:leading-title-small tw:font-semibold tw:text-balance",
      el(doc, "span", "tw:font-mono", "gh-prism"),
      " Settings",
    ),
  );

/**
 * The master switch's card: its row, then `notes`, the off sentence and the reload offer, under a
 * rule `popup.css` draws only while one of them shows.
 */
const masterCard = (doc: Document, row: HTMLElement, notes: readonly Node[]): HTMLElement =>
  el(
    doc,
    "div",
    "gh-prism-settings-master tw:rounded-medium tw:border tw:border-border-default tw:p-4 tw:shadow-[var(--shadow-resting-small)]",
    row,
    el(doc, "div", "gh-prism-settings-master-notes", ...notes),
  );

const OFF = "gh-prism is off on GitHub until you turn it back on.";
const OFFER = "Open GitHub tabs keep what they show until they reload.";
const RELOAD = "Reload GitHub tabs";
const NOT_NOW = "Not now";

// Primer's medium Button, default and primary, as <button>s; classic/notice.ts's PRIMARY is the <a>
// form.
const BUTTON =
  "tw:inline-flex tw:items-center tw:h-[var(--control-medium-size,32px)] tw:px-3 tw:rounded-medium tw:[border:var(--borderWidth-thin,1px)_solid_var(--button-default-borderColor-rest)] tw:bg-[var(--button-default-bgColor-rest)] tw:text-[color:var(--button-default-fgColor-rest)] tw:text-body-medium tw:font-medium tw:[font-family:inherit] tw:cursor-pointer tw:hover:bg-[var(--button-default-bgColor-hover)] tw:active:bg-[var(--button-default-bgColor-active)] tw:focus-visible:outline-2 tw:focus-visible:outline-focus-outline tw:focus-visible:outline-offset-2";
const PRIMARY =
  "tw:inline-flex tw:items-center tw:h-[var(--control-medium-size,32px)] tw:px-3 tw:rounded-medium tw:[border:var(--borderWidth-thin,1px)_solid_var(--button-primary-borderColor-rest)] tw:bg-[var(--button-primary-bgColor-rest)] tw:text-[color:var(--button-primary-fgColor-rest)] tw:text-body-medium tw:font-medium tw:[font-family:inherit] tw:cursor-pointer tw:hover:bg-[var(--button-primary-bgColor-hover)] tw:active:bg-[var(--button-primary-bgColor-active)] tw:focus-visible:outline-2 tw:focus-visible:outline-focus-outline tw:focus-visible:outline-offset-2";

/**
 * The offer to reload GitHub's open tabs: an announced sentence over two Buttons, empty until `show`.
 */
function reloadOffer(
  doc: Document,
  tabs: SettingsViewOptions["tabs"],
): { root: HTMLElement; show: (masterToggle: HTMLButtonElement) => Promise<void> } {
  const sentence = el(doc, "p", `gh-prism-settings-offer ${SENTENCE}`);
  sentence.setAttribute("role", "status");
  const reload = el(doc, "button", PRIMARY, RELOAD);
  const notNow = el(doc, "button", BUTTON, NOT_NOW);
  reload.type = "button";
  notNow.type = "button";
  // `hidden` goes on a bare wrapper: the inner row's `tw:flex` would override it.
  const buttons = el(doc, "div", "", el(doc, "div", "tw:flex tw:gap-2 tw:pt-2", reload, notNow));
  buttons.hidden = true;

  let ids: number[] = [];
  let masterToggle: HTMLButtonElement | undefined;
  const withdraw = (): void => {
    sentence.textContent = "";
    buttons.hidden = true;
  };
  const close = (): void => {
    withdraw();
    masterToggle?.focus();
  };
  reload.addEventListener("click", () => {
    void reloadTabs(tabs, ids);
    close();
  });
  notNow.addEventListener("click", close);

  return {
    root: el(doc, "div", "", sentence, buttons),
    show: async (toggle) => {
      masterToggle = toggle;
      try {
        // Matches through the github.com host permission alone; gh-prism asks for no `tabs`
        // permission.
        const githubTabs = await tabs.query({ url: "https://github.com/*" });
        ids = githubTabs.flatMap((tab) => (tab.id === undefined ? [] : [tab.id]));
      } catch (error: unknown) {
        console.error("gh-prism: finding open GitHub tabs failed", error);
        ids = [];
      }

      if (ids.length === 0) {
        withdraw();
        return;
      }
      sentence.textContent = OFFER;
      buttons.hidden = false;
    },
  };
}

/** Reloads each tab, warning for any that won't, such as one closed since the offer showed. */
async function reloadTabs(
  tabs: SettingsViewOptions["tabs"],
  ids: readonly number[],
): Promise<void> {
  for (const result of await Promise.allSettled(ids.map((id) => tabs.reload(id)))) {
    if (result.status === "rejected")
      console.warn("gh-prism: reloading a GitHub tab failed", result.reason);
  }
}

interface RowOptions {
  /** Primer's ToggleSwitch size: medium sets the master switch apart from the features. */
  readonly size: "small" | "medium";
  readonly notice: HTMLElement;
  /** Hears every value the switch shows after it is drawn. */
  readonly onShow?: (on: boolean) => void;
  /** Hears each flip whose save landed. */
  readonly onSaved?: (toggle: HTMLButtonElement) => void;
}

/** One setting's row: its label, its description when it has one, and its switch. */
function settingRow(
  doc: Document,
  setting: SwitchSetting,
  saved: boolean,
  options: RowOptions,
): { row: HTMLDivElement; toggle: HTMLButtonElement } {
  const id = `gh-prism-setting-${setting.key}`;
  const label = el(
    doc,
    "span",
    options.size === "medium"
      ? "tw:text-title-small tw:leading-title-small tw:font-semibold"
      : "tw:font-semibold",
    setting.label,
  );
  label.id = `${id}-label`;
  const labelAndDescription = el(doc, "div", "tw:flex tw:flex-col tw:gap-1", label);

  const toggle = el(
    doc,
    "button",
    "gh-prism-switch tw:inline-flex tw:p-0 tw:[border:0] tw:[background:none] tw:cursor-pointer tw:focus-visible:outline-none",
    switchTrack(doc),
  );
  if (options.size === "medium") toggle.classList.add("gh-prism-switch-medium");
  toggle.type = "button";
  toggle.setAttribute("role", "switch");
  toggle.setAttribute("aria-labelledby", label.id);
  const show = (on: boolean): void => {
    toggle.setAttribute("aria-checked", String(on));
    options.onShow?.(on);
  };
  toggle.setAttribute("aria-checked", String(saved));

  if (setting.description !== undefined) {
    const description = el(
      doc,
      "p",
      "tw:m-0 tw:text-body-small tw:leading-body-small tw:text-fg-muted tw:text-pretty",
      setting.description,
    );
    description.id = `${id}-description`;
    toggle.setAttribute("aria-describedby", description.id);
    labelAndDescription.append(description);
  }

  toggle.addEventListener("click", () => {
    if (toggle.getAttribute("aria-disabled") === "true") return;
    void saveFlip(setting, toggle, show, options.notice).then((landed) => {
      if (landed) options.onSaved?.(toggle);
    });
  });
  const row = el(
    doc,
    "div",
    "gh-prism-setting tw:grid tw:grid-cols-[1fr_auto] tw:items-center tw:gap-x-4",
    labelAndDescription,
    toggle,
  );
  return { row, toggle };
}

const switchTrack = (doc: Document): HTMLSpanElement =>
  el(doc, "span", "gh-prism-switch-track", el(doc, "span", "gh-prism-switch-knob"));

const SAVE_FAILED = "Couldn't save that change, so the switch is back as it was.";

/**
 * Flips `toggle` through `show` and saves it; on failure shows the saved value again and says so.
 * Resolves whether the save landed.
 */
async function saveFlip(
  setting: SwitchSetting,
  toggle: HTMLButtonElement,
  show: (on: boolean) => void,
  notice: HTMLElement,
): Promise<boolean> {
  const flipped = toggle.getAttribute("aria-checked") !== "true";
  show(flipped);
  notice.textContent = "";

  try {
    await setting.item.setValue(flipped);
    return true;
  } catch (error: unknown) {
    console.error(`gh-prism: saving the ${setting.key} setting failed`, error);
    show(await readSetting(setting));
    notice.textContent = SAVE_FAILED;
    return false;
  }
}
