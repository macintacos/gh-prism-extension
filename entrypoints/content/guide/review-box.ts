import { CHECK_ICON, el, icon } from "../ui/dom";

/** The box in a commit's Reviewed button, ticked while the button is pressed. */
export const reviewBox = (doc: Document): HTMLElement =>
  el(
    doc,
    "span",
    "gh-prism-guide-box tw:inline-grid tw:shrink-0 tw:place-content-center tw:size-3.5 tw:rounded-[3px]",
    icon(doc, CHECK_ICON, { width: "12", height: "12" }),
  );
