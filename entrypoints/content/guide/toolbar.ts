/** The Commit guide's button in GitHub's Files changed toolbar, and how far the review has got. */

import { type FilesPage, findFilesToolbar, findTreeToggle } from "../files-page";
import { el } from "../ui/dom";
import { prismGlyph } from "../ui/mark";
// ?inline: a plain import would ship in the manifest, styling every github.com page.
import css from "./toolbar.css?inline";

export interface GuideToolbar {
  /** Shows the button pressed while the guide shows, and the progress when there is one. */
  update(state: { on: boolean; progress?: { reviewed: number; total: number } }): void;
  /** The control that has focus, if either does. */
  focused(): ToolbarPart | undefined;
  /** Moves focus to `part`, unless it has it. */
  focus(part: ToolbarPart): void;
}

/** The guide's button, or the badge or question mark beside it. */
export type ToolbarPart = "button" | "about";

/** Why the guide can't show: the commits couldn't be read, or don't include the URL's. */
export type GuideFailure = "unread" | "unlisted";

const FAILURES: Readonly<Record<GuideFailure, string>> = {
  unread: "Couldn't read this pull request's commits, so Commit guide can't show them.",
  unlisted:
    "GitHub's list of this pull request's commits doesn't include this one, so Commit guide can't show it.",
};

/** Says on `page` why the guide can't show, offering another read of the commits, until `signal` aborts. */
export function showGuideFailure(
  page: FilesPage,
  signal: AbortSignal,
  { failure, retry }: { failure: GuideFailure; retry: () => void },
): void {
  const doc = page.diffs.ownerDocument;
  const notice = el(
    doc,
    "p",
    "gh-prism-guide-failure tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:mt-0 tw:mb-3 tw:text-body-small tw:text-fg-muted",
    FAILURES[failure],
    ...(failure === "unread" ? [retryButton(doc, retry)] : []),
  );
  notice.setAttribute("role", "status");

  const toolbar = findFilesToolbar(page);
  if (toolbar) toolbar.after(notice);
  else page.diffs.prepend(notice);
  signal.addEventListener("abort", () => notice.remove());
}

function retryButton(doc: Document, retry: () => void): HTMLButtonElement {
  const again = el(
    doc,
    "button",
    "tw:min-h-6 tw:p-0 tw:[border:0] tw:[background:none] tw:text-[color:var(--fgColor-accent)] tw:cursor-pointer tw:hover:underline tw:focus-visible:outline-2 tw:focus-visible:outline-focus-outline",
    "Try again",
  );
  again.type = "button";
  again.addEventListener("click", retry);
  return again;
}

const TIP = "Read this pull request one commit at a time, oldest first";

/**
 * Puts the guide's button, which calls `press`, and `about` beside it in `page`'s toolbar, until
 * `signal` aborts.
 */
export function showGuideToolbar(
  page: FilesPage,
  signal: AbortSignal,
  { press, about }: { press: () => void; about: HTMLElement },
): GuideToolbar {
  const doc = page.diffs.ownerDocument;
  const style = Object.assign(doc.createElement("style"), { textContent: css });
  const button = el(
    doc,
    "button",
    "gh-prism-guide-button gh-prism-tipped tw:inline-flex tw:shrink-0 tw:items-center tw:gap-1.5 tw:h-[var(--control-small-size,28px)] tw:px-2 tw:rounded-medium tw:text-body-small tw:font-medium tw:whitespace-nowrap tw:cursor-pointer tw:focus-visible:outline-2 tw:focus-visible:outline-focus-outline tw:focus-visible:-outline-offset-2",
    prismGlyph(doc, { class: "tw:text-fg-muted" }),
    el(doc, "span", "gh-prism-guide-label", "Commit guide"),
    el(
      doc,
      "span",
      "gh-prism-guide-beta tw:px-1.5 tw:rounded-[2em] tw:text-body-small tw:font-medium tw:leading-body-small tw:text-fg-muted tw:border tw:border-border-default",
      // Leading space: the button's name is built from its text.
      " Beta",
    ),
  );
  button.type = "button";
  button.setAttribute("aria-description", TIP);
  button.dataset.tip = TIP;
  button.addEventListener("click", press);

  const progress = el(
    doc,
    "span",
    "gh-prism-guide-progress tw:shrink-0 tw:text-body-small tw:text-fg-muted tw:tabular-nums tw:whitespace-nowrap",
  );
  progress.setAttribute("role", "status");
  const root = el(doc, "div", "gh-prism-guide-tools", button, about, progress);

  // A DOM clone of the toolbar, such as a restored snapshot, can carry an earlier button.
  for (const stale of doc.querySelectorAll(".gh-prism-guide-tools")) stale.remove();
  const place = () => {
    if (root.isConnected) return;
    // Beside GitHub's commit picker, so the tree toggle and its side switch keep their own place.
    const toggle = findTreeToggle(page);
    const last = toggle?.parentElement?.querySelector(":scope > .gh-prism-side-switch") ?? toggle;
    if (last) last.after(root);
    else findFilesToolbar(page)?.prepend(root);
  };
  doc.head.append(style);
  place();
  // GitHub can replace the toolbar without a new page.
  const observer = new MutationObserver(place);
  observer.observe(page.diffs, { childList: true });
  signal.addEventListener("abort", () => {
    observer.disconnect();
    root.remove();
    style.remove();
  });

  return {
    focused() {
      if (doc.activeElement === button) return "button";
      return doc.activeElement === about ? "about" : undefined;
    },
    focus(part) {
      const control = part === "button" ? button : about;
      if (doc.activeElement !== control) control.focus({ preventScroll: true });
    },
    update({ on, progress: counted }) {
      button.setAttribute("aria-pressed", String(on));
      const text = counted ? `${counted.reviewed} of ${counted.total} reviewed` : "";
      if (progress.textContent !== text) progress.textContent = text;
    },
  };
}
