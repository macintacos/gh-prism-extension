/**
 * gh-prism's code owners button in Files changed's toolbar row, beside the Conversation button.
 * Its placing rules live in `ui/pr-owners-toolbar.css`, which `@import`s the button's base look
 * from `ui/pr-owners.css`.
 */

import { ownsAnyFile, type PrCodeOwners, type PrReviewer } from "@/utils/github/code-owners";
import { CONVERSATION_BUTTON } from "../conversation/panel";
import { type FilesPage, findFilesToolbar } from "../files-page";
import type { OwnersDialogContent } from "./owners-dialog";
import { openPrOwners, PR_OWNERS, PR_OWNERS_KIND, prOwnersButton } from "./pr-owners";
// ?inline: a plain import would ship in the manifest, styling every github.com page.
import css from "./pr-owners-toolbar.css?inline";

const TOOLBAR_BUTTON = `${PR_OWNERS}:not([${PR_OWNERS_KIND}])`;

/** What the toolbar's code owners button reads to show and open. */
export interface PrOwnersReads {
  codeOwners: Promise<PrCodeOwners | undefined>;
  prReviewers: Promise<readonly PrReviewer[] | undefined>;
  teamMembers: OwnersDialogContent["teamMembers"];
  teamAvatar: OwnersDialogContent["teamAvatar"];
  teamRoster: OwnersDialogContent["teamRoster"];
  filter?: OwnersDialogContent["filter"];
}

/** Wires `button` to call `open` on a press the page re-mounted it under. */
export type PrOwnersPressGuard = (button: HTMLElement, open: () => void) => void;

/**
 * For the whole of `visit`, a guard that opens a wired button on a press the page re-mounted it
 * under; the press is forgotten once the pointer is released or cancelled anywhere.
 */
export function prOwnersPressGuard(doc: Document, visit: AbortSignal): PrOwnersPressGuard {
  let pressed: HTMLElement | undefined;
  // After the button's own pointerup, which bubbles up to here.
  const forget = () => (pressed = undefined);
  doc.addEventListener("pointerup", forget, { signal: visit });
  doc.addEventListener("pointercancel", forget, { signal: visit });
  return (button, open) => {
    button.addEventListener("pointerdown", () => (pressed = button));
    button.addEventListener("pointerup", () => {
      if (pressed && !pressed.isConnected) open();
    });
  };
}

/**
 * Once `codeOwners` and `prReviewers` settle, puts the code owners button in `page`'s toolbar row,
 * right after the Conversation button or else first, when `codeOwners` names an owner for a
 * changed file, until `signal` aborts. `guard` is the visit's, so a press outlives the page that
 * started it.
 */
export function showPrOwnersButton(
  page: FilesPage,
  signal: AbortSignal,
  {
    codeOwners,
    prReviewers,
    guard,
    ...dialogOptions
  }: PrOwnersReads & { guard: PrOwnersPressGuard },
): void {
  void Promise.all([codeOwners, prReviewers]).then(([owners, reviewers]) => {
    const ownership = { codeOwners: owners, prReviewers: reviewers };
    const toolbar = findFilesToolbar(page);
    if (signal.aborted || !toolbar || !ownsAnyFile(ownership)) return;
    const doc = toolbar.ownerDocument;

    const button = prOwnersButton(doc);
    const open = () =>
      openPrOwners(doc, ownership, {
        ...dialogOptions,
        returnFocus: () => doc.querySelector<HTMLElement>(TOOLBAR_BUTTON)?.focus(),
        signal,
      });
    button.addEventListener("click", open);
    // Hydrating the toolbar on a press can swap the button mid-press, and then no click fires.
    guard(button, open);

    // A DOM clone of the toolbar, such as a restored snapshot, can carry an earlier button.
    for (const stale of doc.querySelectorAll(TOOLBAR_BUTTON)) stale.remove();
    const style = Object.assign(doc.createElement("style"), { textContent: css });
    doc.head.append(style);

    // By class, not position: Refined GitHub inserts its own elements into the row.
    const conversation = toolbar.querySelector(`:scope > ${CONVERSATION_BUTTON}`);
    if (conversation) conversation.after(button);
    else toolbar.prepend(button);
    signal.addEventListener("abort", () => {
      button.remove();
      style.remove();
    });
  });
}
