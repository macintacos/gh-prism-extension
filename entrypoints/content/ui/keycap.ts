import { el } from "./dom";

/** A touch screen has no keyboard to press a key on. */
const TOUCH_SCREEN = "(hover: none) and (pointer: coarse)";

/**
 * Sets `data-gh-prism-keycaps` on `win`'s `<html>` until `signal` aborts, except while the screen
 * is a touch screen. `side.css` gives the tree toggle its keycap's room only with it.
 */
export function showKeycaps(win: Window, signal: AbortSignal): void {
  const root = win.document.documentElement;
  const touchScreen = win.matchMedia(TOUCH_SCREEN);
  const sync = () => root.toggleAttribute("data-gh-prism-keycaps", !touchScreen.matches);

  sync();
  touchScreen.addEventListener("change", sync, { signal });
  signal.addEventListener("abort", () => root.removeAttribute("data-gh-prism-keycaps"), {
    once: true,
  });
}

/**
 * A keycap reading `key`, after a ⇧ when `shift`, hidden from assistive technology, which hears
 * the control's `aria-keyshortcuts` instead. `keycap.css`, which the control's sheet imports,
 * shows it only in the light DOM of a document `showKeycaps` has flagged: it keys on `<html>`,
 * which a shadow root's sheet can't see.
 */
export function keycap(doc: Document, key: string, { shift }: { shift: boolean }): HTMLElement {
  // GitHub's monospace stack draws ⇧ at half the letter's height; its sans stack, at full height.
  const prefix = shift ? [el(doc, "span", "tw:[font-family:var(--fontStack-sansSerif)]", "⇧")] : [];
  // GitHub's own kbd rule, which Markdown's <kbd> takes too, draws the keycap.
  const cap = el(doc, "kbd", "gh-prism-key tw:text-inherit", ...prefix, key);
  cap.setAttribute("aria-hidden", "true");
  return cap;
}
