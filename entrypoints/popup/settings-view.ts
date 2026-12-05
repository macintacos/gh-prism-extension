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
  const values = await Promise.all(settings.map(readSetting));

  const notice = el(doc, "p", "");
  notice.setAttribute("role", "status");

  const rows = settings.map((setting, index) =>
    settingRow(doc, setting, values[index] ?? setting.default, notice),
  );

  root.append(
    el(doc, "header", "", prismMark(doc), el(doc, "h1", "", "Settings")),
    el(doc, "ul", "", ...rows),
    notice,
  );
}

/** One setting's row: its label, its description when it has one, and its switch. */
function settingRow(
  doc: Document,
  setting: SwitchSetting,
  value: boolean,
  notice: HTMLElement,
): HTMLLIElement {
  const id = `gh-prism-setting-${setting.key}`;
  const label = el(doc, "span", "", setting.label);
  label.id = `${id}-label`;
  const row = el(doc, "li", "", label);

  const state = el(doc, "span", "");
  state.setAttribute("aria-hidden", "true");
  const toggle = el(doc, "button", "", state, switchTrack(doc));
  toggle.type = "button";
  toggle.setAttribute("role", "switch");
  toggle.setAttribute("aria-labelledby", label.id);
  showValue(toggle, value);

  if (setting.description !== undefined) {
    const description = el(doc, "p", "", setting.description);
    description.id = `${id}-description`;
    toggle.setAttribute("aria-describedby", description.id);
    row.append(description);
  }

  toggle.addEventListener("click", () => {
    void saveFlip(setting, toggle, notice);
  });
  row.append(toggle);
  return row;
}

const switchTrack = (doc: Document): HTMLSpanElement => el(doc, "span", "", el(doc, "span", ""));

/** Sets `toggle`'s state and the On or Off text before its track. */
function showValue(toggle: HTMLButtonElement, value: boolean): void {
  toggle.setAttribute("aria-checked", String(value));
  const state = toggle.firstElementChild;
  if (state) state.textContent = value ? "On" : "Off";
}

const SAVE_FAILED = "Couldn't save that change, so the switch is back as it was.";

/** Flips `toggle` and saves it; on failure shows the saved value again and says so. */
async function saveFlip(
  setting: SwitchSetting,
  toggle: HTMLButtonElement,
  notice: HTMLElement,
): Promise<void> {
  const value = toggle.getAttribute("aria-checked") !== "true";
  showValue(toggle, value);
  notice.textContent = "";

  try {
    await setting.item.setValue(value);
  } catch (error: unknown) {
    console.error(`gh-prism: saving the ${setting.key} setting failed`, error);
    showValue(toggle, await readSetting(setting));
    notice.textContent = SAVE_FAILED;
  }
}
