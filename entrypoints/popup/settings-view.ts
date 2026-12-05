/** The settings view: gh-prism's mark, then one on/off switch per setting, saved on click. */

import { readSetting, type SwitchSetting } from "../../utils/settings";
import { el } from "../content/ui/dom";
import { prismMark } from "../content/ui/mark";

/** Draws `settings` into `root` at their saved values, read before anything is drawn. */
export async function mountSettingsView(
  root: HTMLElement,
  settings: readonly SwitchSetting[],
): Promise<void> {
  const doc = root.ownerDocument;
  const notice = el(
    doc,
    "p",
    "gh-prism-settings-notice tw:m-0 tw:px-4 tw:text-body-small tw:leading-body-small tw:text-fg-muted tw:text-pretty tw:not-empty:py-3",
  );
  notice.setAttribute("role", "status");

  const rows = await Promise.all(
    settings.map(async (setting) => settingRow(doc, setting, await readSetting(setting), notice)),
  );

  root.append(
    el(
      doc,
      "header",
      "gh-prism-settings-header tw:flex tw:items-center tw:gap-2 tw:border-b tw:border-border-default tw:px-4 tw:py-3",
      prismMark(doc),
      el(doc, "h1", "tw:m-0 tw:text-body-medium tw:font-semibold tw:text-balance", "Settings"),
    ),
    el(doc, "ul", "gh-prism-settings tw:m-0 tw:list-none tw:p-0", ...rows),
    notice,
  );
}

/** One setting's row: its label, its description when it has one, and its switch. */
function settingRow(
  doc: Document,
  setting: SwitchSetting,
  saved: boolean,
  notice: HTMLElement,
): HTMLLIElement {
  const id = `gh-prism-setting-${setting.key}`;
  const label = el(doc, "span", "tw:font-semibold", setting.label);
  label.id = `${id}-label`;
  const labelAndDescription = el(doc, "div", "tw:flex tw:flex-col tw:gap-1", label);

  const state = el(doc, "span", "");
  state.setAttribute("aria-hidden", "true");
  const toggle = el(
    doc,
    "button",
    "gh-prism-switch tw:inline-flex tw:items-center tw:gap-2 tw:p-0 tw:[border:0] tw:[background:none] tw:text-fg-muted tw:[font-family:inherit] tw:text-body-small tw:cursor-pointer tw:focus-visible:outline-none",
    state,
    switchTrack(doc),
  );
  toggle.type = "button";
  toggle.setAttribute("role", "switch");
  toggle.setAttribute("aria-labelledby", label.id);
  const show = (on: boolean): void => {
    toggle.setAttribute("aria-checked", String(on));
    state.textContent = on ? "On" : "Off";
  };
  show(saved);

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
    void saveFlip(setting, toggle, show, notice);
  });
  return el(
    doc,
    "li",
    "gh-prism-setting tw:grid tw:grid-cols-[1fr_auto] tw:items-center tw:gap-x-4 tw:border-b tw:border-border-muted tw:px-4 tw:py-3",
    labelAndDescription,
    toggle,
  );
}

const switchTrack = (doc: Document): HTMLSpanElement =>
  el(doc, "span", "gh-prism-switch-track", el(doc, "span", "gh-prism-switch-knob"));

const SAVE_FAILED = "Couldn't save that change, so the switch is back as it was.";

/** Flips `toggle` through `show` and saves it; on failure shows the saved value again and says so. */
async function saveFlip(
  setting: SwitchSetting,
  toggle: HTMLButtonElement,
  show: (on: boolean) => void,
  notice: HTMLElement,
): Promise<void> {
  const flipped = toggle.getAttribute("aria-checked") !== "true";
  show(flipped);
  notice.textContent = "";

  try {
    await setting.item.setValue(flipped);
  } catch (error: unknown) {
    console.error(`gh-prism: saving the ${setting.key} setting failed`, error);
    show(await readSetting(setting));
    notice.textContent = SAVE_FAILED;
  }
}
