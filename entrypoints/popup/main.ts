// A plain import: this page is the popup's own, so its sheet styles no GitHub page.
import "./popup.css";
import { browser } from "wxt/browser";
import { MASTER_SWITCH, SETTINGS } from "../../utils/settings";
import { mountSettingsView } from "./settings-view";

void mountSettingsView(document.body, {
  settings: SETTINGS,
  master: MASTER_SWITCH,
  tabs: browser.tabs,
});
