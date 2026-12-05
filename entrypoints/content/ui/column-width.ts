/**
 * The width of a column at the side of the page, such as a commit's message, the Conversation
 * panel, or the narrow layout's Files overlay: its bounds on a window, and the separator on its
 * inner edge that a reader drags, or steps with the arrow keys, to set it.
 */

import { el } from "./dom";

// The column takes only what a window has past the width at which GitHub docks its file tree
// beside the diffs, so the diffs never get less room than GitHub gives them there. A commit's tree
// docks from a 768px window, so 1012px leaves its diffs room to spare.
const DOCKED_FROM = 1012;
// Primer's pane minimum.
const MIN_WIDTH = 256;
// Primer's pane divider steps 3px a key press.
const STEP = 3;

/**
 * Whether a `viewport`-wide window has room for the column beside GitHub's docked layout, which
 * needs `dockedFrom` px of window.
 */
export const fitsColumn = (viewport: number, dockedFrom = DOCKED_FROM): boolean =>
  viewport - dockedFrom >= MIN_WIDTH;

/** The widest the column can be on a `viewport`-wide window. */
export const widestColumn = (viewport: number, dockedFrom = DOCKED_FROM): number =>
  Math.max(MIN_WIDTH, viewport - dockedFrom);

/** The width a reader picked, shared by every page in the tab. */
export interface ColumnWidthChoice {
  width: number;
}

/**
 * Builds the separator for a column's inner edge: its end by default, or its start, where a drag
 * or arrow key toward the start widens the column. It never sizes the column: `onSize` applies
 * each width it picks, and `size` calls it with `choice.width` held to the window's bounds. The
 * caller appends `separator` inside the column, which must be positioned. Dragging the separator,
 * or its arrow keys, records the width in `choice` and `saveWidth`s it: a drag once on release, a
 * key at each press. `widest` overrides the column's upper bound. The separator's rules are in
 * `column-width.css`, which the column's sheet imports.
 */
export function columnSeparator(
  doc: Document,
  {
    choice,
    saveWidth,
    label,
    onSize,
    widest = widestColumn,
    edge = "end",
  }: {
    choice: ColumnWidthChoice;
    saveWidth: (width: number) => void;
    label: string;
    onSize: (width: number) => void;
    widest?: (viewport: number) => number;
    edge?: "start" | "end";
  },
): { readonly separator: HTMLElement; readonly size: () => void } {
  const separator = el(doc, "div", "gh-prism-column-separator");
  separator.dataset.edge = edge;
  const grows = edge === "end" ? 1 : -1;
  Object.assign(separator, { tabIndex: 0 });
  separator.setAttribute("role", "separator");
  separator.setAttribute("aria-orientation", "vertical");
  separator.setAttribute("aria-label", label);

  const viewport = () => doc.defaultView?.innerWidth ?? 0;
  const heldWidth = (width: number): number =>
    Math.min(Math.max(width, MIN_WIDTH), widest(viewport()));
  const show = (width: number) => {
    onSize(width);
    separator.setAttribute("aria-valuenow", String(width));
    separator.setAttribute("aria-valuemin", String(MIN_WIDTH));
    separator.setAttribute("aria-valuemax", String(widest(viewport())));
  };
  const size = () => show(heldWidth(choice.width));
  const pick = (width: number) => {
    choice.width = heldWidth(width);
    show(choice.width);
  };

  separator.addEventListener("keydown", (event) => {
    const step = KEY_STEPS[event.key];
    if (step === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    pick(heldWidth(choice.width) + grows * step * STEP);
    saveWidth(choice.width);
  });

  let drag: { readonly x: number; readonly width: number } | undefined;
  separator.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    separator.setPointerCapture(event.pointerId);
    drag = { x: event.clientX, width: heldWidth(choice.width) };
    separator.dataset.dragging = "";
  });
  separator.addEventListener("pointermove", (event) => {
    if (drag) pick(drag.width + grows * (event.clientX - drag.x));
  });
  // Fires after pointerup and pointercancel, and when the separator leaves the page mid-drag.
  separator.addEventListener("lostpointercapture", () => {
    if (!drag) return;
    drag = undefined;
    delete separator.dataset.dragging;
    saveWidth(choice.width);
  });

  return { separator, size };
}

const KEY_STEPS: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
};
