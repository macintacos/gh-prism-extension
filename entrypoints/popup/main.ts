// A plain import: this page is the popup's own, so its sheet styles no GitHub page.
import "./popup.css";
import { SETTINGS } from "../../utils/settings";
import { mountSettingsView } from "./settings-view";

void mountSettingsView(document.body, SETTINGS);
