import { DEFAULT_SMALL_BUTTON } from "./button";
import { el, icon } from "./dom";
import { keycap } from "./keycap";

/**
 * A toolbar button that Shift+\ presses: Primer's small default Button holding the icon `path`
 * draws, then the key's keycap, with `className` among its classes and `label` as its name.
 * Each sheet that styles one `@source`s this module, `button.ts`, and `keycap.ts`, and imports
 * `keycap.css` and `tooltip.css`.
 */
export function shiftBackslashButton(
  doc: Document,
  { className, label, path }: { className: string; label: string; path: string },
): HTMLButtonElement {
  const button = el(
    doc,
    "button",
    `gh-prism-name-tipped ${DEFAULT_SMALL_BUTTON} tw:shrink-0 tw:gap-1 tw:px-2 tw:rounded-medium tw:[font-family:var(--fontStack-sansSerif)]`,
    icon(doc, path, { class: "tw:text-fg-muted" }),
    keycap(doc, "\\", { shift: true }),
  );

  button.classList.add(className);
  button.type = "button";
  button.setAttribute("aria-label", label);
  button.setAttribute("aria-keyshortcuts", "Shift+\\");
  return button;
}
