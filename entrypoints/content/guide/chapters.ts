/**
 * Lays a pull request's commits out as collapsible rows around GitHub's own diffs: the commits
 * before the open one, the open one's header and message, GitHub's diff list, which shows that
 * commit alone, then the rest. GitHub's nodes are never moved or changed, so its diffs, comments,
 * and review keep working; its box repeating the commit's message is hidden, and so are its diffs
 * while they aren't the open commit's.
 */

import { isSettled, reviewProgress } from "@/utils/commit-guide";
import type { CommitSize, CommitSizes } from "@/utils/github/commit-sizes";
import type { CommitAuthor, PrCommit } from "@/utils/github/pr-commits";
import type { PrRef } from "@/utils/github/pr-ref";
import { renderCommitMessage } from "../commit/message";
import { parseConventionalTitle, titleBadge } from "../commit/title-badge";
import { type FilesPage, findCommitFilterBox, findFilesToolbar } from "../files-page";
import { diffLoadingView } from "../ui/diff-loading";
import { CHECK_ICON, el, icon } from "../ui/dom";
import { keycap } from "../ui/keycap";
// ?inline: a plain import would ship in the manifest, styling every github.com page.
import css from "./chapters.css?inline";
import { codeSpans, descriptionOf, sizeOf } from "./commit-text";
import { reviewBox } from "./review-box";

/** What the reader can do to a commit's row, and at the end of its diffs. */
export interface ChaptersActions {
  /** Opens the commit `sha` names, or shuts the open one for `undefined`. */
  open(sha: string | undefined): void;
  review(sha: string, reviewed: boolean): void;
  /** Marks the open commit reviewed, if it isn't, and opens the next one. */
  goOn(): void;
  /** Leaves the guide for the pull request's changes all together. */
  seeAll(): void;
}

export interface ChaptersState {
  /** Oldest first. */
  readonly commits: readonly PrCommit[];
  readonly truncated: boolean;
  readonly sizes: CommitSizes;
  readonly reviewed: ReadonlySet<string>;
  /** The open commit's full SHA. */
  readonly open: string | undefined;
  /** The commit to review after the open one. */
  readonly next: string | undefined;
  /** Whether the page's diffs are the open commit's, or GitHub has yet to bring them. */
  readonly diffs: "shown" | "coming";
}

export interface Chapters {
  draw(state: ChaptersState): void;
  /** The open commit's row, which sticks under GitHub's toolbar. */
  openRow(): HTMLElement | undefined;
  /** Moves focus to the open commit's title, unless its row already holds it. */
  focusOpen(): void;
  /** Where the open commit's row starts when nothing holds it stuck, in the viewport's pixels. */
  openTop(): number;
}

/** Octicons 19.15.0 (MIT, GitHub Inc.): chevron-down. */
const CHEVRON =
  "M12.78 5.22a.749.749 0 0 1 0 1.06l-4.25 4.25a.749.749 0 0 1-1.06 0L3.22 6.28a.749.749 0 1 1 1.06-1.06L8 8.939l3.72-3.719a.749.749 0 0 1 1.06 0Z";

const BUTTON =
  "tw:inline-flex tw:shrink-0 tw:items-center tw:gap-1.5 tw:h-[var(--control-small-size,28px)] tw:px-2.5 tw:[border:var(--borderWidth-thin,1px)_solid_var(--button-default-borderColor-rest)] tw:rounded-medium tw:bg-[var(--button-default-bgColor-rest)] tw:[box-shadow:var(--button-default-shadow-resting)] tw:text-[color:var(--button-default-fgColor-rest)] tw:text-body-small tw:font-medium tw:whitespace-nowrap tw:cursor-pointer tw:hover:bg-[var(--button-default-bgColor-hover)] tw:active:bg-[var(--button-default-bgColor-active)] tw:focus-visible:outline-2 tw:focus-visible:outline-focus-outline tw:focus-visible:-outline-offset-2";

/**
 * Draws the commits on `page` until `signal` aborts. Placeholders alone stand in for its diffs
 * until the first `draw`.
 */
export function showChapters(
  page: FilesPage,
  signal: AbortSignal,
  { pr, actions, now }: { pr: PrRef; actions: ChaptersActions; now: Date },
): Chapters {
  const doc = page.diffs.ownerDocument;
  const frame = frameDiffs(page, signal);
  const { earlier, later } = frame;
  const end = endOf(doc, actions);
  const foot = footOf(doc, actions);

  let rows: ReadonlyMap<string, Row> = new Map();
  let last: ChaptersState | undefined;
  let opened: { readonly sha: string; readonly body: HTMLElement } | undefined;
  const openRow = () => (opened ? rows.get(opened.sha)?.root : undefined);

  return {
    draw(state) {
      const { commits, open } = state;
      const relisted = commits !== last?.commits;
      const moved = relisted || open !== last?.open;
      last = state;

      if (relisted)
        rows = new Map(
          commits.map((commit, i) => [commit.sha, rowOf(doc, commit, i + 1, actions)]),
        );
      for (const commit of commits) rows.get(commit.sha)?.update(rowStateOf(commit, state));

      const at = commits.findIndex(({ sha }) => sha === open);
      const commit = commits[at];
      if (commit?.sha !== opened?.sha)
        opened = commit && { sha: commit.sha, body: bodyOf(doc, pr, commit, now) };
      end.update(commit, state);
      foot.update(state);

      const row = openRow();
      const place = () => {
        frame.show(commit ? state.diffs : "shut", row && opened ? [row, opened.body] : []);
        // Only when it changes them: a pull request can have 250 rows.
        if (!moved) return;
        const nodes = commits.flatMap(({ sha }) => rows.get(sha)?.root ?? []);
        earlier.replaceChildren(...(commit ? nodes.slice(0, at) : nodes));
        later.replaceChildren(end.root, ...(commit ? nodes.slice(at + 1) : []), foot.root);
      };
      keepingFocus(doc, place);
    },
    openRow,
    focusOpen() {
      const row = openRow();
      if (row?.contains(doc.activeElement)) return;
      row?.querySelector("h2")?.focus({ preventScroll: true });
    },
    openTop: () => earlier.getBoundingClientRect().bottom,
  };
}

/** Stands placeholders in for `page`'s diffs until `signal` aborts, while GitHub brings others. */
export const showDiffsComing = (page: FilesPage, signal: AbortSignal): void =>
  void frameDiffs(page, signal);

/** What stands around GitHub's diffs. */
interface DiffFrame {
  /** Before the open commit's parts and the diffs. */
  readonly earlier: HTMLElement;
  /** After the diffs. */
  readonly later: HTMLElement;
  /** Shows the diffs, placeholders for them, or neither, with `opened` right before them. */
  show(diffs: ChaptersState["diffs"] | "shut", opened: readonly Element[]): void;
}

/** Frames `page`'s diffs until `signal` aborts, with placeholders for them until the first `show`. */
function frameDiffs(page: FilesPage, signal: AbortSignal): DiffFrame {
  const doc = page.diffs.ownerDocument;
  const style = Object.assign(doc.createElement("style"), { textContent: css });
  const earlier = el(doc, "div", "gh-prism-guide-rows");
  const later = el(doc, "div", "gh-prism-guide-rows gh-prism-guide-later");
  const loading = diffLoadingView(doc).root;
  loading.classList.add("gh-prism-guide-loading");

  let hiddenBox: Element | undefined;
  // What sits between GitHub's toolbar and its diffs, in order.
  let leading: readonly Element[] = [];

  const place = () => {
    const toolbar = findFilesToolbar(page);
    placeAfter(toolbar?.parentElement === page.diffs ? toolbar : undefined, leading, page.diffs);
    if (page.diffs.lastElementChild !== later) page.diffs.append(later);

    const box = findCommitFilterBox(page);
    if (box === hiddenBox) return;
    hiddenBox?.removeAttribute("data-gh-prism-guide-hidden");
    box?.setAttribute("data-gh-prism-guide-hidden", "");
    hiddenBox = box;
  };
  const show: DiffFrame["show"] = (diffs, opened) => {
    const before = leading;
    leading = [earlier, ...opened, ...(diffs === "coming" ? [loading] : [])];
    for (const node of before) if (!leading.includes(node)) node.remove();
    page.diffs.setAttribute("data-gh-prism-guide", diffs);
    place();
  };

  // A restored copy of the page can carry an earlier guide's rows.
  for (const stale of page.diffs.querySelectorAll(':scope > [class^="gh-prism-guide"]'))
    stale.remove();
  doc.head.append(style);
  show("coming", []);
  // Undebounced, so whatever GitHub adds or replaces beside the rows finds them in place.
  const observer = new MutationObserver(place);
  observer.observe(page.diffs, { childList: true });
  signal.addEventListener("abort", () => {
    observer.disconnect();
    for (const node of [style, ...leading, later]) node.remove();
    hiddenBox?.removeAttribute("data-gh-prism-guide-hidden");
    page.diffs.removeAttribute("data-gh-prism-guide");
  });

  return { earlier, later, show };
}

/** Puts `nodes` in order right after `anchor`, or first in `parent` without one, moving no node already there. */
function placeAfter(anchor: Element | undefined, nodes: readonly Element[], parent: Element): void {
  let last = anchor;
  for (const node of nodes) {
    const next = last ? last.nextElementSibling : parent.firstElementChild;
    if (next !== node) {
      if (last) last.after(node);
      else parent.prepend(node);
    }
    last = node;
  }
}

/** Runs `move`, giving focus back to the control that held it when moving it took it away. */
function keepingFocus(doc: Document, move: () => void): void {
  const held = doc.activeElement;
  move();
  if (held instanceof HTMLElement && held !== doc.activeElement && held.isConnected)
    held.focus({ preventScroll: true });
}

/** What a list of the commits shows of one. */
export interface RowState {
  readonly open: boolean;
  /** Whether it is open and its diffs are on their way. */
  readonly coming: boolean;
  readonly reviewed: boolean;
  readonly size: CommitSize | undefined;
}

export const rowStateOf = (
  { sha }: PrCommit,
  { open, reviewed, sizes, diffs }: ChaptersState,
): RowState => ({
  open: sha === open,
  coming: sha === open && diffs === "coming",
  reviewed: reviewed.has(sha),
  size: sizes[sha],
});

interface Row {
  readonly root: HTMLElement;
  update(state: RowState): void;
}

/** `commit`'s row: a button opening it, how much it changes, and its Reviewed box. */
function rowOf(doc: Document, commit: PrCommit, number: number, actions: ChaptersActions): Row {
  const { sha, isMerge } = commit;
  const toggle = el(
    doc,
    "button",
    "gh-prism-guide-toggle tw:flex tw:items-center tw:gap-2.5 tw:min-w-0 tw:max-w-full tw:ps-0 tw:pe-1.5 tw:[border:0] tw:rounded-medium tw:[background:none] tw:text-start tw:text-fg-default tw:cursor-pointer tw:focus-visible:outline-2 tw:focus-visible:outline-focus-outline",
    icon(doc, CHEVRON, { class: "gh-prism-guide-chevron" }),
    el(
      doc,
      "span",
      "tw:min-w-4.5 tw:text-end tw:font-normal tw:text-fg-muted tw:tabular-nums",
      String(number),
    ),
    titleOf(doc, commit.title),
  );
  toggle.type = "button";
  toggle.title = commit.title;

  const size = el(
    doc,
    "span",
    "gh-prism-guide-size tw:shrink-0 tw:items-center tw:gap-2.5 tw:text-body-small tw:whitespace-nowrap",
  );
  const reviewed = isMerge ? undefined : reviewedButton(doc, number);
  const heading = el(
    doc,
    "h2",
    "gh-prism-guide-heading tw:flex tw:flex-1 tw:min-w-0 tw:m-0",
    toggle,
  );
  // Takes focus from script alone, so a screen reader reads the commit it opened.
  heading.tabIndex = -1;
  const root = el(doc, "div", "gh-prism-guide-row", heading, size, ...(reviewed ? [reviewed] : []));
  root.dataset.sha = sha;
  root.toggleAttribute("data-merge", isMerge);

  let shown: Partial<RowState> = {};
  toggle.addEventListener("click", () => actions.open(shown.open ? undefined : sha));
  reviewed?.addEventListener("click", () => actions.review(sha, !shown.reviewed));

  const update = (state: RowState) => {
    root.toggleAttribute("data-open", state.open);
    root.toggleAttribute("data-reviewed", state.reviewed);
    toggle.setAttribute("aria-expanded", String(state.open));
    if (reviewed) showReviewed(reviewed, state);
    if (state.size !== shown.size)
      size.replaceChildren(...(state.size ? sizeOf(doc, state.size) : []));
    shown = state;
  };
  return { root, update };
}

/** A checkbox-like button reading "Reviewed", as GitHub's Viewed does. */
function reviewedButton(doc: Document, number: number): HTMLButtonElement {
  const button = el(
    doc,
    "button",
    "gh-prism-guide-reviewed gh-prism-tipped tw:inline-flex tw:shrink-0 tw:items-center tw:gap-1.5 tw:h-[var(--control-small-size,28px)] tw:px-2 tw:rounded-medium tw:text-body-small tw:font-medium tw:whitespace-nowrap tw:cursor-pointer tw:focus-visible:outline-2 tw:focus-visible:outline-focus-outline tw:focus-visible:-outline-offset-2",
    reviewBox(doc),
    el(doc, "span", "gh-prism-guide-reviewed-word", "Reviewed"),
    keycap(doc, "R", { shift: true }),
  );
  button.type = "button";
  button.setAttribute("aria-label", `Reviewed, commit ${number}`);
  return button;
}

const MARK_AND_GO_ON = "Mark as reviewed and go on";

/** Shows on `button` whether its commit is reviewed, and names Shift+R while a press does the same. */
function showReviewed(button: HTMLButtonElement, { open, coming, reviewed }: RowState): void {
  button.setAttribute("aria-pressed", String(reviewed));
  // A second click would land on the next commit, whose row takes this one's place.
  if (coming) button.setAttribute("aria-disabled", "true");
  else button.removeAttribute("aria-disabled");

  if (open && !reviewed) {
    button.setAttribute("aria-keyshortcuts", "Shift+R");
    button.setAttribute("aria-description", MARK_AND_GO_ON);
    button.dataset.tip = `${MARK_AND_GO_ON} (Shift+R)`;
  } else {
    for (const name of ["aria-keyshortcuts", "aria-description", "data-tip"])
      button.removeAttribute(name);
  }
}

/** A commit's title, led by its badge when it is a conventional commit's. */
function titleOf(doc: Document, title: string): HTMLElement {
  const conventional = parseConventionalTitle(title);
  const badge = conventional
    ? titleBadge(doc, conventional, conventional.scope ? [conventional.scope] : [])
    : [];
  return el(
    doc,
    "span",
    "gh-prism-guide-title tw:min-w-0 tw:overflow-hidden tw:text-ellipsis",
    ...badge,
    ...codeSpans(doc, descriptionOf(title)),
  );
}

/** The open commit's message, then who wrote it, when, and its SHA. */
function bodyOf(doc: Document, pr: PrRef, commit: PrCommit, now: Date): HTMLElement {
  const message = messageOf(doc, commit);
  return el(
    doc,
    "div",
    "gh-prism-guide-body",
    ...(message ? [message] : []),
    bylineOf(doc, pr, commit, now),
  );
}

/** `commit`'s message under its title, as Markdown, or as written past the renderer's caps. */
function messageOf(doc: Document, { bodyHtml }: PrCommit): HTMLElement | undefined {
  if (!bodyHtml.trim()) return undefined;
  // Parsed apart from the page, which runs nothing in it; only its text and links are copied out.
  const { body } = new DOMParser().parseFromString(`<body>${bodyHtml}`, "text/html");
  const rendered = renderCommitMessage(doc, { title: doc.createElement("div"), body });
  // The renderer leads with the title, which the row above already shows.
  return rendered
    ? el(doc, "div", "gh-prism-guide-message markdown-body", ...rendered.slice(1))
    : el(doc, "div", "gh-prism-guide-message tw:whitespace-pre-wrap", body.textContent ?? "");
}

function bylineOf(
  doc: Document,
  pr: PrRef,
  { authors, authoredAt, sha }: PrCommit,
  now: Date,
): HTMLElement {
  const link = el(doc, "a", "tw:font-mono tw:text-fg-muted", sha.slice(0, 7));
  link.href = `/${pr.owner}/${pr.repo}/commit/${sha}`;
  link.setAttribute("aria-label", `Commit ${sha.slice(0, 7)} on its own page`);
  return el(
    doc,
    "p",
    "gh-prism-guide-byline tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:m-0 tw:text-body-small tw:text-fg-muted",
    ...authors.map((author) => authorOf(doc, author)),
    ...dateOf(doc, authoredAt, now),
    link,
  );
}

function authorOf(doc: Document, { name, avatarUrl, path }: CommitAuthor): HTMLElement {
  const avatar = avatarUrl
    ? [
        Object.assign(el(doc, "img", "avatar avatar-user"), {
          src: avatarUrl,
          alt: "",
          width: 16,
          height: 16,
        }),
      ]
    : [];
  const className = "tw:inline-flex tw:items-center tw:gap-1.5 tw:font-semibold tw:text-fg-default";
  if (!path) return el(doc, "span", className, ...avatar, name);
  const link = el(doc, "a", className, ...avatar, name);
  link.href = path;
  return link;
}

/** When the commit was written, with the year only when it isn't `now`'s; nothing without a date. */
function dateOf(doc: Document, iso: string, now: Date): (Node | string)[] {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return [];
  const year = date.getFullYear() === now.getFullYear() ? {} : ({ year: "numeric" } as const);
  const time = el(
    doc,
    "time",
    "",
    date.toLocaleDateString("en-US", { month: "short", day: "numeric", ...year }),
  );
  time.dateTime = iso;
  time.title = date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  return [el(doc, "span", "", "authored ", time)];
}

/** What follows the open commit's diffs: the way on, and what comes next. */
function endOf(
  doc: Document,
  { goOn }: Pick<ChaptersActions, "goOn">,
): { root: HTMLElement; update(open: PrCommit | undefined, state: ChaptersState): void } {
  const root = el(doc, "div", "gh-prism-guide-end");
  let drawn: { readonly label: string | undefined; readonly title: string | undefined } | undefined;

  const update = (open: PrCommit | undefined, state: ChaptersState) => {
    const { commits, reviewed, next, diffs } = state;
    root.hidden = !open || diffs !== "shown";
    if (!open) return;

    const settled = isSettled(open, reviewed);
    const label = settled ? next && "Next commit" : next ? MARK_AND_GO_ON : "Mark as reviewed";
    const title = commits.find(({ sha }) => sha === next)?.title;
    // Kept while it reads the same, since a rebuilt button loses focus.
    if (drawn && label === drawn.label && title === drawn.title) return;
    drawn = { label, title };
    root.replaceChildren(
      ...(label ? [goOnButton(doc, label, { checked: !settled, goOn })] : []),
      ...(title ? [upNextOf(doc, title)] : []),
    );
  };
  return { root, update };
}

function goOnButton(
  doc: Document,
  label: string,
  { checked, goOn }: { checked: boolean; goOn: () => void },
): HTMLButtonElement {
  const button = el(
    doc,
    "button",
    BUTTON,
    ...(checked ? [icon(doc, CHECK_ICON, { class: "tw:text-fg-muted" })] : []),
    label,
    keycap(doc, "R", { shift: true }),
  );
  button.type = "button";
  button.classList.add("gh-prism-tipped");
  button.dataset.tip = `${label} (Shift+R)`;
  button.setAttribute("aria-keyshortcuts", "Shift+R");
  button.addEventListener("click", goOn);
  return button;
}

const upNextOf = (doc: Document, title: string): HTMLElement =>
  el(
    doc,
    "span",
    "tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:text-body-small tw:text-fg-muted",
    "Next: ",
    ...codeSpans(doc, descriptionOf(title)),
  );

/** What follows every commit: that GitHub lists no more, and that the review is finished. */
function footOf(
  doc: Document,
  actions: Pick<ChaptersActions, "seeAll">,
): { root: HTMLElement; update(state: ChaptersState): void } {
  const root = el(doc, "div", "gh-prism-guide-foot");
  let drawn: { commits: ChaptersState["commits"]; truncated: boolean; done: boolean } | undefined;

  const update = ({ commits, truncated, open, next, reviewed }: ChaptersState) => {
    const done = !next && !commits.some(({ sha }) => sha === open);
    // Kept while it reads the same, since a rebuilt button loses focus.
    if (commits === drawn?.commits && truncated === drawn.truncated && done === drawn.done) return;
    drawn = { commits, truncated, done };
    root.replaceChildren(
      ...(truncated ? [cutShort(doc, commits.length)] : []),
      ...(done ? [finished(doc, reviewProgress(commits, reviewed).total, actions)] : []),
    );
  };
  return { root, update };
}

/** The guide's last word, once each of the `total` commits there are to review is. */
function finished(
  doc: Document,
  total: number,
  { seeAll }: Pick<ChaptersActions, "seeAll">,
): HTMLElement {
  const words =
    total === 0
      ? [
          "This pull request only merges other branches, so there is nothing to review commit by commit.",
        ]
      : [
          el(
            doc,
            "strong",
            "tw:font-semibold",
            total === 1
              ? "You've reviewed the only commit."
              : `You've reviewed all ${total} commits.`,
          ),
          el(
            doc,
            "span",
            "tw:text-fg-muted",
            " Submit your review, or look over the whole change once more.",
          ),
        ];
  const seeAllButton = el(doc, "button", BUTTON, "See all changes");
  seeAllButton.type = "button";
  seeAllButton.addEventListener("click", () => seeAll());
  return el(
    doc,
    "div",
    "gh-prism-guide-finished",
    icon(doc, CHECK_ICON, { class: "tw:shrink-0 tw:text-[color:var(--fgColor-accent)]" }),
    el(doc, "p", "tw:flex-1 tw:min-w-0 tw:m-0 tw:text-body-medium", ...words),
    seeAllButton,
  );
}

const cutShort = (doc: Document, listed: number): HTMLElement =>
  el(
    doc,
    "p",
    "gh-prism-guide-cut-short tw:m-0 tw:py-3 tw:text-body-small tw:text-fg-muted",
    `GitHub lists only the first ${listed} commits. The rest are in the pull request's changes all together.`,
  );
