/**
 * Docks the Files changed tab's file sidebar on the right or the left, with a switch beside
 * GitHub's file-tree toggle, glides the sidebar when it switches sides, collapses, or expands, and
 * makes the narrow layout's file tree overlay resizable. The stylesheet moves GitHub's own pane and
 * toggle, keyed on attributes on `<html>`. Apart from a separator and a width property added to
 * the narrow layout's overlay, which GitHub mounts afresh on every open, nothing React renders is
 * moved or mutated.
 */

import type { Side } from "@/utils/prefs";
import {
  dragHandleOf,
  type FilesPage,
  findTreeToggle,
  followOverlay,
  overlayDialogOf,
  startPaneOf,
  treeToggleButtonOf,
} from "../files-page";
import { INVISIBLE_ICON_BUTTON } from "../ui/button";
import { type ColumnWidthChoice, columnSeparator } from "../ui/column-width";
import { el, icon } from "../ui/dom";
import { glide, glides } from "../ui/glide";
import { keycap } from "../ui/keycap";
import type { PressGuard } from "../ui/press-guard";
import { toggleKeyOf } from "../ui/toggle-keys";
// ?inline: a plain import would ship in the manifest, styling every github.com page.
import css from "./side.css?inline";

export type { Side };

/** Which side the sidebar docks on. One per tab, so the choice carries to the next page. */
export interface SideChoice {
  side: Side;
}

/**
 * The tab's sidebar choices for `dockSidebar` to apply, the side and the Files overlay's width,
 * and how to persist each.
 */
export interface SideOptions {
  readonly choice: SideChoice;
  /** Remembers a side the switch picked. */
  readonly save: (side: Side) => void;
  /** The overlay's width the reader picked, shared by every page in the tab. */
  readonly overlayWidth: ColumnWidthChoice;
  /** Remembers a width the overlay's separator picked. */
  readonly saveOverlayWidth: (width: number) => void;
  /** The visit's, so a press on the switch outlives the page that started it. */
  readonly guard: PressGuard;
}

/** Octicons 19.15.0 (MIT, GitHub Inc.): arrow-switch. */
const ARROW_SWITCH =
  "M5.22 14.78a.75.75 0 0 0 1.06-1.06L4.56 12h8.69a.75.75 0 0 0 0-1.5H4.56l1.72-1.72a.75.75 0 0 0-1.06-1.06l-3 3a.75.75 0 0 0 0 1.06l3 3Zm5.56-6.5a.75.75 0 1 1-1.06-1.06l1.72-1.72H2.75a.75.75 0 0 1 0-1.5h8.69L9.72 2.28a.75.75 0 0 1 1.06-1.06l3 3a.75.75 0 0 1 0 1.06l-3 3Z";

const LABEL: Record<Side, string> = {
  left: "Move file tree to the right",
  right: "Move file tree to the left",
};

const other = (side: Side): Side => (side === "left" ? "right" : "left");

/**
 * Glides the tree as GitHub's toggle collapses and expands it, rather than letting it jump, until
 * `signal` aborts. The click is held back and replayed inside the transition, so GitHub's handler
 * runs between its before and after snapshots.
 */
function glideTreeToggle(page: FilesPage, toggle: Element, signal: AbortSignal): void {
  const doc = page.sidebar.ownerDocument;
  let replaying = false;

  const replay = async (button: HTMLElement) => {
    replaying = true;
    button.click();
    replaying = false;
    // GitHub's React commits the collapse in a microtask after the click returns.
    await new Promise((resolve) => setTimeout(resolve));
  };

  toggle.addEventListener(
    "click",
    (event) => {
      if (replaying || !glides(doc) || !(event.target instanceof Element)) return;
      const button = treeToggleButtonOf(page, event.target);
      if (!button) return;
      event.stopPropagation();
      glide(doc, "toggle", () => replay(button));
    },
    { capture: true, signal },
  );
}

/**
 * Clicks the shown one of GitHub's tree toggles on `\`, as a reviewer's click would, so the
 * glide and GitHub's handler both run, until `signal` aborts. Names the key on each toggle, an
 * attribute React doesn't own.
 */
function followTreeKey(page: FilesPage, toggle: Element, signal: AbortSignal): void {
  const doc = page.sidebar.ownerDocument;
  const buttons = () => [...toggle.querySelectorAll<HTMLElement>("button")];
  for (const button of buttons()) button.setAttribute("aria-keyshortcuts", "\\");

  doc.addEventListener(
    "keydown",
    (event) => {
      if (toggleKeyOf(event) !== "\\") return;
      // The regular toggle first: the narrow layout hides it and shows its overlay toggle instead.
      const shown = buttons()
        .sort(
          (a, b) =>
            Number(b.matches(page.kind.treeToggleButton)) -
            Number(a.matches(page.kind.treeToggleButton)),
        )
        .find((button) => getComputedStyle(button).display !== "none");
      if (!shown) return;
      event.preventDefault();
      // GitHub then focuses its toggle by script, which inherits this focus's lack of a ring.
      shown.focus({ focusVisible: false });
      shown.click();
    },
    { capture: true, signal },
  );
  signal.addEventListener("abort", () => {
    for (const button of buttons()) button.removeAttribute("aria-keyshortcuts");
  });
}

/** Whether a Primer start pane's divider sits at the pane's left, where only docking right puts it. */
function dividerLeads(handle: Element): boolean {
  const wrapper = startPaneOf(handle);
  if (!wrapper) return false;
  const { left, width } = wrapper.getBoundingClientRect();
  return handle.getBoundingClientRect().left < left + width / 2;
}

/** A copy of `event`, the pointer reflected about `origin` on the x axis. */
const mirroredMove = (event: PointerEvent, origin: number): PointerEvent =>
  new PointerEvent("pointermove", {
    bubbles: true,
    cancelable: true,
    pointerId: event.pointerId,
    buttons: event.buttons,
    clientX: 2 * origin - event.clientX,
    clientY: event.clientY,
  });

/**
 * Mirrors drags on a pane divider that docking right moved to the pane's left, until `signal`
 * aborts. Primer widens a start pane as the pointer moves right of where the drag began, and
 * GitHub's tree stays a start pane on either side, so each move is replayed reflected about that
 * point.
 */
function mirrorPaneDrag(doc: Document, signal: AbortSignal): void {
  const view = doc.defaultView;
  if (!view) return;
  let origin: number | undefined;
  let replaying = false;

  view.addEventListener(
    "pointerdown",
    (event) => {
      const handle = event.target instanceof Element && dragHandleOf(event.target);
      origin = handle && dividerLeads(handle) ? event.clientX : undefined;
    },
    { capture: true, signal },
  );
  view.addEventListener(
    "pointermove",
    (event) => {
      if (replaying || origin === undefined || !event.buttons || !event.target) return;
      event.stopImmediatePropagation();
      replaying = true;
      if (!event.target.dispatchEvent(mirroredMove(event, origin))) event.preventDefault();
      replaying = false;
    },
    { capture: true, signal },
  );
}

// Read by side.css, which sizes the overlay from it.
const OVERLAY_WIDTH = "--gh-prism-files-overlay-width";
// Primer caps a Dialog at the window less 64px.
const DIALOG_GUTTER = 64;

/**
 * Puts a separator on the inner edge of each narrow-layout overlay of `page`'s tree as it opens,
 * until `signal` aborts. It sizes the overlay through `OVERLAY_WIDTH` set inline on the dialog,
 * on open and again whenever the window resizes while the overlay is open.
 */
function resizeOverlay(
  page: FilesPage,
  {
    choice,
    overlayWidth,
    saveOverlayWidth,
  }: Pick<SideOptions, "choice" | "overlayWidth" | "saveOverlayWidth">,
  signal: AbortSignal,
): void {
  const doc = page.sidebar.ownerDocument;

  followOverlay(
    page,
    (overlay, closed) => {
      const dialog = overlayDialogOf(overlay);
      if (!dialog) return;

      const { separator, size } = columnSeparator(doc, {
        choice: overlayWidth,
        saveWidth: saveOverlayWidth,
        label: "Resize file tree",
        edge: choice.side === "right" ? "start" : "end",
        onSize: (width) => dialog.style.setProperty(OVERLAY_WIDTH, `${width}px`),
        widest: (viewport) => viewport - DIALOG_GUTTER,
      });

      size();
      dialog.append(separator);
      doc.defaultView?.addEventListener("resize", size, { signal: closed });
      closed.addEventListener("abort", () => separator.remove());
    },
    { signal },
  );
}

const PRESS_KEY = Symbol("side");

/**
 * Docks the sidebar on `choice.side` and adds the switch just after GitHub's tree toggle, until
 * `signal` aborts. A click docks it on the other side, records that in `choice`, and `save`s it.
 * Without the toggle, GitHub's layout is left alone, since there's nowhere to switch it back. On a
 * pull request it also puts a separator in each narrow-layout Files overlay, sized from
 * `overlayWidth` and saved through `saveOverlayWidth`.
 */
export function dockSidebar(
  page: FilesPage,
  signal: AbortSignal,
  { choice, save, overlayWidth, saveOverlayWidth, guard }: SideOptions,
): void {
  const toggle = findTreeToggle(page);
  if (!toggle) return;
  const doc = page.sidebar.ownerDocument;
  const root = doc.documentElement;
  const style = Object.assign(doc.createElement("style"), { textContent: css });

  // Primer's small invisible IconButton, like GitHub's tree toggle beside it.
  const button = el(
    doc,
    "button",
    `gh-prism-side-switch gh-prism-name-tipped ${INVISIBLE_ICON_BUTTON} tw:size-[var(--control-small-size,28px)] tw:[font:inherit]`,
    icon(doc, ARROW_SWITCH, {}),
  );
  button.type = "button";
  const dock = (side: Side) => {
    root.dataset.ghPrismSide = side;
    button.setAttribute("aria-label", LABEL[side]);
  };

  const switchSides = () => {
    choice.side = other(choice.side);
    glide(doc, "switch", () => dock(choice.side));
    save(choice.side);
  };

  button.addEventListener("click", switchSides);
  // An early press makes GitHub hydrate the toolbar and swap the button mid-press, and then a
  // mouse press fires no click.
  guard(button, PRESS_KEY, switchSides);

  const cap = keycap(doc, "\\", { shift: false });
  cap.classList.add("gh-prism-tree-key");

  // A DOM clone of the toolbar, such as a restored snapshot, can carry an earlier switch.
  for (const stale of doc.querySelectorAll(".gh-prism-side-switch, .gh-prism-tree-key"))
    stale.remove();
  dock(choice.side);
  toggle.after(cap, button);
  glideTreeToggle(page, toggle, signal);
  followTreeKey(page, toggle, signal);
  mirrorPaneDrag(doc, signal);
  resizeOverlay(page, { choice, overlayWidth, saveOverlayWidth }, signal);
  doc.head.append(style);
  signal.addEventListener("abort", () => {
    button.remove();
    cap.remove();
    style.remove();
    delete root.dataset.ghPrismSide;
  });
}
