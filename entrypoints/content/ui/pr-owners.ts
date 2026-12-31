/**
 * gh-prism's code owners button, which opens the code owner details dialog for the whole pull
 * request. Its base look lives in `ui/pr-owners.css`, which imports its tooltip, and which each
 * host's sheet `@import`s and places with its own rule; on Files changed that is
 * `ui/pr-owners-toolbar.css`.
 */

import type { OwnedPullRequest } from "@/utils/github/code-owners";
import { describePullRequest } from "../sidebar/owners-popover";
import { el, icon, SHIELD_LOCK } from "./dom";
import { type OwnersDialogContent, openOwnersDialog } from "./owners-dialog";

const CLASS = "gh-prism-pr-owners";
/** Every code owners button, the toolbar's and the Reviewers headings'. */
export const PR_OWNERS = `.${CLASS}`;
/** Names the Reviewers list a heading's button sits in; the toolbar's has none. */
export const PR_OWNERS_KIND = "data-gh-prism-list";

/** The dialog's options a whole pull request's code owners dialog takes from its opener. */
export type PrOwnersOptions = Omit<OwnersDialogContent, "summary" | "teams">;

/** gh-prism's code owners button, named and tool-tipped by its label. */
export function prOwnersButton(doc: Document): HTMLButtonElement {
  const button = el(doc, "button", `${CLASS} gh-prism-name-tipped`, icon(doc, SHIELD_LOCK, {}));
  button.type = "button";
  button.setAttribute("aria-label", "Code owners");
  button.setAttribute("aria-haspopup", "dialog");
  return button;
}

/** Opens the whole pull request's code owner details dialog over `doc`. */
export const openPrOwners = (
  doc: Document,
  ownership: OwnedPullRequest,
  options: PrOwnersOptions,
) =>
  openOwnersDialog(doc, {
    ...describePullRequest(doc, ownership, {
      teamAvatar: options.teamAvatar,
      filter: options.filter,
    }),
    ...options,
  });
