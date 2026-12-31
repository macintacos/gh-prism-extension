/**
 * The one script module that holds selectors into GitHub's Files view markup; the stylesheets list
 * theirs in a `GitHub hooks:` header. It holds a `PageKind` for a pull request's page and a
 * commit's, finds a Files view's page, a pull request's classic page, or its header on its header
 * tabs, finds a commit's message box and the row naming its parent, reads its rows, finds the row a
 * commit's message column joins, finds the toolbar row a pull request's Conversation button or a
 * commit's message toggle starts, follows a pull request's narrow-layout overlay and the file-tree
 * filter menu, finds and follows the rows and code-owner shields of a pull request's Reviewers
 * lists and its comments' authors on Conversation and Files changed, measures and follows GitHub's
 * right-hand panel beside a pull request's Files changed, copies that menu's group, divider, and
 * item for gh-prism's entries, collects a mounted diff's changed cells, reads and follows the diff
 * layout and the layout it shows for certain, and finds the layout gear and its open menu's Layout
 * items, so the selectors stay in this seam; it builds no UI of its own
 * and imports nothing from WXT. The pull request selectors come from EXC-1662's survey.
 */

import { LOGIN } from "@/utils/github/code-owners";

/**
 * Where one kind of page, a pull request's or a commit's, keeps its Files changed markup. Callers
 * ask the page module's helpers rather than branching on a kind: a new kind is a new adapter, not
 * a new branch in each caller.
 */
export interface PageKind {
  /** Selects `FilesPage.sidebar`. */
  readonly sidebar: string;
  /**
   * Selects the narrow layout's overlay copy of `sidebar` while it is open; a kind without one
   * shows its own sidebar there.
   */
  readonly overlay?: string;
  /** Selects `FilesPage.diffs`. */
  readonly diffs: string;
  /** The header's slot for its lines-changed counter, which holds a skeleton while it loads. */
  readonly diffstatSlot: string;
  /**
   * Selects a commit's message box: its first child holds the title, its description span the
   * body.
   */
  readonly commitMessage?: string;
  /** Selects a commit's card row naming its parents and SHA. */
  readonly commitHeader?: string;
  /**
   * Selects the flex row around `sidebar`, holding its pane and the diffs, that a commit's
   * message column joins.
   */
  readonly commitColumnRow?: string;
  /**
   * Selects the toolbar row above the diffs, which a pull request's Conversation button or a
   * commit's message toggle starts.
   */
  readonly toolbar: string;
  /** A toolbar tree-toggle button; its parent wraps the toggle's buttons. */
  readonly treeToggle: string;
  /** The toggle buttons that collapse the tree in place, not the narrow layout's overlay toggle. */
  readonly treeToggleButton: string;
  /** The list in `diffs` that holds each file's entry. */
  readonly diffList: string;
  /** Every child of `diffList`, matched with no `:has()`; it may match more outside the list. */
  readonly diffListChild: string;
  /** Every file's entry in `diffList`. */
  readonly diffEntries: string;
  /**
   * CSS selecting the entry of the file whose anchor is `anchor`; used only for a block list's
   * first file.
   */
  readonly diffEntry: (anchor: string) => string;
  /**
   * How GitHub lays out `diffList`: a flex column, or a block that opens on a toolbar and spaces
   * each entry by its place in GitHub's order.
   */
  readonly listLayout: "flex" | "block";
  /**
   * What follows the files inside the diff list, ahead of which a cover goes: a commit's
   * comments.
   */
  readonly afterDiffs?: string;
  /** The diff for `anchor`, or `null`; it may lie outside `diffs`, which `findDiff` rules out. */
  readonly diffOf: (diffs: Element, anchor: string) => Element | null;
  /** The anchor a diff region names its file by, or `undefined`. */
  readonly anchorOfDiff: (diff: Element) => string | undefined;
  /** How a row's link reveals its diff: a click GitHub scrolls for, or a hash GitHub follows. */
  readonly reveal: "click" | "hash";
  /**
   * A selector list for the diff of the file whose anchor is `anchor`, in `diffs`: its region and
   * a virtualized list's row. Only a pull request's, since a commit's regions have no id.
   */
  readonly hiddenDiffSelectors?: (anchor: string) => string;
  /**
   * The number cell and code cell GitHub draws for each empty side of a split row in GitHub's
   * class markup. Read it through `emptySidesOf`, which shapes the data-cell markup's from the page.
   */
  readonly emptySide: Readonly<Record<DiffSide, EmptySide>>;
}

/** One empty cell GitHub draws: its class and every other attribute beside its role and tab index. */
export interface EmptyCell {
  readonly className: string;
  readonly attributes?: Readonly<Record<string, string>>;
}

/** An empty side's number cell and code cell. */
export type EmptySide = readonly [EmptyCell, EmptyCell];

const PR_EMPTY: EmptyCell = { className: "focusable-grid-cell empty-diff-line left-side" };

const COMMIT_EMPTY: EmptyCell = {
  className: "focusable-grid-cell empty-diff-line left-side",
  attributes: { valign: "top", style: "user-select: none; position: relative;" },
};

// A diff list's entry holds its file's diff; nothing else in the list does.
const HOLDS_DIFF = ':has([role="region"])';

const PR_DIFFS = '[data-testid="diff-content"]';
const PR_DIFF_LIST = '[data-testid="progressive-diffs-list"]';

/** Where a pull request's Files changed tab keeps its markup. */
export const prPage = {
  sidebar: "#pr-file-tree",
  overlay: '[role="dialog"] #pr-file-tree',
  diffs: PR_DIFFS,
  // GitHub's overview moves the counter to the summary row's branch group, which precedes the
  // slot it leaves empty.
  diffstatSlot: '[class*="branchGroup__"], [class*="rightContentWrapper__"]',
  toolbar: 'section[class*="toolbar__"]:has([class*="RegularTreeToggle"])',
  treeToggle: '[class*="RegularTreeToggle"]',
  treeToggleButton: '[class*="RegularTreeToggle"]',
  diffList: PR_DIFF_LIST,
  diffListChild: `${PR_DIFF_LIST} > *`,
  diffEntries: `${PR_DIFF_LIST} > ${HOLDS_DIFF}`,
  diffEntry: (anchor) => `${PR_DIFF_LIST} > :has(#${anchor})`,
  listLayout: "flex",
  diffOf: (diffs, anchor) => diffs.ownerDocument.getElementById(anchor),
  anchorOfDiff: (diff) => diff.id || undefined,
  reveal: "click",
  hiddenDiffSelectors: (anchor) =>
    `${PR_DIFFS} #${anchor}, ${PR_DIFFS} [data-path-digest="${digestOf(anchor)}"]`,
  emptySide: { old: [PR_EMPTY, PR_EMPTY], new: [PR_EMPTY, PR_EMPTY] },
} satisfies PageKind;

// A commit's list while its diffs are in flow; a virtualized commit nests each diff a level deeper.
const COMMIT_DIFF_LIST = '#diff-content-parent > :has(> * > [role="region"])';
// Entries are found from here, not from the list: Chrome restyles every row under a `:has()` left
// of a rule's subject on each change inside it, and hovering a diff line changes it.
const COMMIT_LIST_CHILD = "#diff-content-parent > * > *";

/** Where a single commit's page keeps its changed files' markup. */
export const commitPage = {
  sidebar: "#diff_file_tree",
  diffs: "#diff-content-parent",
  diffstatSlot: '[class*="commitFilesChangedContainer__"]',
  commitMessage: '[class*="commitMessageContainer__"]',
  commitHeader: '[class*="commitBranchContainer__"] > pre',
  commitColumnRow: '[class*="PageLayout-PageLayoutContent"]',
  // A commit's sidebar carries a copy of the toolbar for the narrow layout.
  toolbar: '#diff-content-parent > * > :has([aria-controls="diff_file_tree"])',
  treeToggle: '#diff-content-parent [aria-controls="diff_file_tree"]',
  // `.d-md-none` marks the narrow layout's overlay toggle.
  treeToggleButton: '[aria-controls="diff_file_tree"]:not(.d-md-none)',
  diffList: COMMIT_DIFF_LIST,
  diffListChild: COMMIT_LIST_CHILD,
  diffEntries: `${COMMIT_LIST_CHILD}:has(> [role="region"])`,
  diffEntry: (anchor) => `${COMMIT_LIST_CHILD}:has(> [role="region"]):has(a[href="#${anchor}"])`,
  listLayout: "block",
  afterDiffs: ":scope > #comments",
  // A commit's diff has no id; its header links to the file's anchor instead.
  diffOf: (diffs, anchor) =>
    diffs.querySelector(`[role="region"] a[href="#${anchor}"]`)?.closest('[role="region"]') ?? null,
  anchorOfDiff: (diff) => diff.querySelector('a[href^="#diff-"]')?.getAttribute("href")?.slice(1),
  // A click would also navigate GitHub's router, whose scroll restoration can undo the scroll to
  // the file, since a commit's diffs have no ids.
  reveal: "hash",
  emptySide: {
    // The old side's code cell draws the divider between the sides.
    old: [
      COMMIT_EMPTY,
      { ...COMMIT_EMPTY, className: "focusable-grid-cell empty-diff-line border-right left-side" },
    ],
    // ponytail: no fixture shows a commit's empty new side; assumed the old side's shape without
    // the divider. Recapture one and match it once a commit adds lines GitHub leaves unfaced.
    new: [COMMIT_EMPTY, COMMIT_EMPTY],
  },
} satisfies PageKind;

/** Every page kind, in the order `findFilesPage` tries them. */
export const PAGE_KINDS: readonly PageKind[] = [prPage, commitPage];

/**
 * What follows the files in `kind`'s diff list, such as GitHub's loader for more of them. The
 * `:is()` leads so Chrome walks back over the siblings of the list's children alone, not of every
 * diff row.
 */
export const afterEntries = (kind: PageKind): string =>
  `${kind.diffEntries} ~ :is(${kind.diffListChild}):not(${HOLDS_DIFF})`;

/** A pull request's or commit's Files changed markup, as `findFilesPage` finds it. */
export interface FilesPage {
  /** The adapter whose selectors found this page. */
  readonly kind: PageKind;
  /** The filter box, the native tree, and anything inserted beside it. */
  readonly sidebar: Element;
  /**
   * The native `ul[role=tree]`, captured with the page: an insertion anchor only. Read rows
   * through `readChangedFiles(sidebar)`, which sees the live tree. GitHub replacing it makes a
   * new page: React can re-render the sidebar's contents in place, dropping what sits beside it.
   */
  readonly tree: Element;
  /** Parent of the progressive or virtualized diff list. */
  readonly diffs: Element;
}

/** A native tree and the sidebar holding it: a page's own, or the narrow layout's overlay copy. */
export type NativeTree = Pick<FilesPage, "sidebar" | "tree">;

/** The Files changed markup in `root`, or `undefined` when any part is missing (e.g. classic). */
export function findFilesPage(root: ParentNode): FilesPage | undefined {
  for (const kind of PAGE_KINDS) {
    // The overlay's portal precedes the page, and its copy of the sidebar shares the docked id.
    const sidebar = [...root.querySelectorAll(kind.sidebar)].find(
      (el) => !kind.overlay || !el.matches(kind.overlay),
    );
    const tree = sidebar?.querySelector('ul[role="tree"]');
    const diffs = root.querySelector(kind.diffs);
    if (sidebar && tree && diffs) return { kind, sidebar, tree, diffs };
  }
  return undefined;
}

/** A commit's message box, as `findCommitMessage` finds it. */
export interface CommitMessage {
  /** GitHub's box, which gh-prism hides and whose own nodes it never changes. */
  readonly box: Element;
  /** GitHub's title `div`: the message's first line, as text and GitHub's links. */
  readonly title: Element;
  /** `null` for a message with only a subject line. */
  readonly body: Element | null;
}

/** `page`'s commit message box, or `undefined` on a kind without one or while it's missing. */
export function findCommitMessage(page: FilesPage): CommitMessage | undefined {
  const { commitMessage: selector } = page.kind;
  const box = selector ? page.sidebar.ownerDocument.querySelector(selector) : null;
  const title = box?.querySelector(":scope > span:first-child > div");
  if (!box || !title) return undefined;
  return { box, title, body: box.querySelector(":scope > .extended-commit-description-container") };
}

/**
 * GitHub's box with the message, author, and neighbours of the one commit a pull request's page
 * is narrowed to, a child of `page.diffs`; `undefined` while it's missing, as on any other page.
 */
export const findCommitFilterBox = (page: FilesPage): Element | undefined =>
  [...page.diffs.children].find((child) =>
    child.querySelector(':scope > * > [class*="CommitAttributionContainer__"]'),
  );

/** A commit's card row naming its parents and SHA, as `findCommitHeader` finds it. */
export interface CommitHeader {
  /** GitHub's row, ending in its button copying the SHA. */
  readonly row: Element;
  /** The SHA of the commit's first parent, as its link names it; `undefined` for a root commit. */
  readonly parent: string | undefined;
}

/** `page`'s commit header row, or `undefined` on a kind without one or while it's missing. */
export function findCommitHeader(page: FilesPage): CommitHeader | undefined {
  const { commitHeader: selector } = page.kind;
  const row = selector ? page.sidebar.ownerDocument.querySelector(selector) : null;
  if (!row) return undefined;
  // GitHub binds `p` to the first parent's link, and `o` to a merge's second.
  const href = row.querySelector('a[data-hotkey="p"]')?.getAttribute("href");
  return { row, parent: href?.split("/").at(-1) };
}

/**
 * The row around `page`'s sidebar that a commit's message column joins, or `undefined` on a kind
 * without one or while it's missing.
 */
export function findCommitColumnRow(page: FilesPage): Element | undefined {
  const { commitColumnRow: selector } = page.kind;
  return selector ? (page.sidebar.closest(selector) ?? undefined) : undefined;
}

/** The narrow layout's overlay copy of `page`'s tree while it is open, else `undefined`. */
export function findOverlay(page: FilesPage): NativeTree | undefined {
  if (!page.kind.overlay) return undefined;
  const sidebar = page.sidebar.ownerDocument.querySelector(page.kind.overlay);
  const tree = sidebar?.querySelector('ul[role="tree"]');
  return sidebar && tree ? { sidebar, tree } : undefined;
}

/** The Primer dialog holding `overlay`, the narrow layout's copy of the tree. */
export const overlayDialogOf = (overlay: NativeTree): HTMLElement | null =>
  overlay.sidebar.closest<HTMLElement>('[role="dialog"]');

/**
 * Calls `onOpen` with each overlay copy of `page`'s tree as it mounts (and one already open),
 * with a signal that aborts once it unmounts or is replaced, until `signal` aborts. Undebounced:
 * it reports in the mutation's microtask, so the sections replace GitHub's tree before the
 * overlay first paints.
 */
export function followOverlay(
  page: FilesPage,
  onOpen: (overlay: NativeTree, closed: AbortSignal) => void,
  { signal }: { signal: AbortSignal },
): void {
  if (!page.kind.overlay) return;
  let shown: NativeTree | undefined;
  let closed: AbortController | undefined;
  const reportIfChanged = () => {
    const overlay = findOverlay(page);
    if (overlay?.sidebar === shown?.sidebar && overlay?.tree === shown?.tree) return;
    closed?.abort();
    shown = overlay;
    closed = overlay && new AbortController();
    if (overlay && closed) onOpen(overlay, closed.signal);
  };

  // ponytail: one querySelector per mutation batch on the whole document; observe only the portal
  // root if it shows up in a profile.
  const observer = new MutationObserver(reportIfChanged);
  observer.observe(page.sidebar.ownerDocument.body, { childList: true, subtree: true });
  signal.addEventListener("abort", () => {
    observer.disconnect();
    closed?.abort();
  });
  reportIfChanged();
}

/**
 * GitHub's file-tree filter menu while open: the parts the owner section copies or stands in for.
 */
export interface FilterMenu {
  /** The menu's `ul[role="menu"]`. */
  readonly list: Element;
  /** The menu's first divider. */
  readonly divider: Element;
  /**
   * GitHub's "Only files owned by you" and the group that holds it alone; absent when you own no
   * changed file.
   */
  readonly ownedByYou: { readonly item: HTMLElement; readonly group: Element } | undefined;
  readonly headedGroup: MenuHeadedGroup;
  /** An item, to copy. */
  readonly item: HTMLElement;
}

/** A menu group with a heading, to copy: the group, its heading, and the list its items go in. */
export interface MenuHeadedGroup {
  readonly group: HTMLElement;
  readonly heading: HTMLElement;
  readonly items: HTMLElement;
}

const MENU_GROUP = '[data-component="ActionList.Group"]';
const GROUP_HEADING = '[data-component="GroupHeadingWrap"]';
const GROUP_LIST = 'ul[role="group"]';
const ITEM_LABEL = '[data-component="ActionList.Item.Label"]';
const ITEM_SELECTION = '[data-component="ActionList.Selection"]';
const TRAILING_VISUAL = '[data-component="ActionList.TrailingVisual"]';
const DIVIDER = '[data-component="ActionList.Divider"]';
const FILTER_ROW = "#diff-file-tree-filter";

/**
 * The open filter-options menu in `doc`, or `undefined` when it's closed or its markup is
 * unrecognized.
 */
export function findFilterMenu(doc: Document): FilterMenu | undefined {
  const list = doc.querySelector('#__primerPortalRoot__ ul[role="menu"]');
  const labelledBy = list?.getAttribute("aria-labelledby");
  if (!list || !labelledBy || !doc.getElementById(labelledBy)?.closest(FILTER_ROW))
    return undefined;

  const divider = list.querySelector(DIVIDER);
  const heading = list.querySelector<HTMLElement>(GROUP_HEADING);
  const group = heading?.closest<HTMLElement>(MENU_GROUP);
  const items = group?.querySelector<HTMLElement>(GROUP_LIST);
  const item = list.querySelector<HTMLElement>('[data-component="ActionList.Item"]');
  if (
    !divider ||
    !heading ||
    !group ||
    !items ||
    !item?.querySelector(ITEM_SELECTION) ||
    !item.querySelector(ITEM_LABEL)
  )
    return undefined;

  const ownedItem = list.querySelector<HTMLElement>(
    '[role="menuitemradio"][aria-keyshortcuts="o"]',
  );
  const ownedGroup = ownedItem?.closest(MENU_GROUP);
  if (ownedItem && ownedGroup?.querySelectorAll('[role^="menuitem"]').length !== 1)
    return undefined;
  return {
    list,
    divider,
    ownedByYou: ownedItem && ownedGroup ? { item: ownedItem, group: ownedGroup } : undefined,
    headedGroup: { group, heading, items },
    item,
  };
}

/**
 * Calls `onOpen` with the filter-options menu each time it opens (and one already open), with a
 * signal that aborts once it closes or GitHub adds or replaces its owned-by item, until `signal`
 * aborts. Undebounced, like `followOverlay`, so the owner section is in place before the menu
 * first paints.
 */
export function followFilterMenu(
  doc: Document,
  onOpen: (menu: FilterMenu, closed: AbortSignal) => void,
  { signal }: { signal: AbortSignal },
): void {
  followMenu(doc, findFilterMenu, onOpen, {
    signal,
    same: (a, b) => a?.list === b?.list && a?.ownedByYou?.item === b?.ownedByYou?.item,
  });
}

/**
 * Calls `onOpen` with the diff settings menu each time it opens (and one already open), with a
 * signal that aborts once it closes, until `signal` aborts. Undebounced, so the item is in place
 * before the menu first paints.
 */
export function followLayoutMenu(
  doc: Document,
  onOpen: (menu: LayoutMenu, closed: AbortSignal) => void,
  { signal }: { signal: AbortSignal },
): void {
  followMenu(doc, findLayoutMenu, onOpen, { signal, same: (a, b) => a?.list === b?.list });
}

/** Calls `onOpen` each time `find` answers a menu that isn't the `same` as the last one shown. */
function followMenu<Menu>(
  doc: Document,
  find: (doc: Document) => Menu | undefined,
  onOpen: (menu: Menu, closed: AbortSignal) => void,
  {
    signal,
    same,
  }: { signal: AbortSignal; same: (a: Menu | undefined, b: Menu | undefined) => boolean },
): void {
  let shown: Menu | undefined;
  let closed: AbortController | undefined;
  const reportIfChanged = () => {
    const menu = find(doc);
    if (same(menu, shown)) return;
    closed?.abort();
    shown = menu;
    closed = menu && new AbortController();
    if (menu && closed) onOpen(menu, closed.signal);
  };

  // ponytail: one querySelector per mutation batch on the whole document; observe only the portal
  // root if it shows up in a profile.
  const observer = new MutationObserver(reportIfChanged);
  observer.observe(doc.body, { childList: true, subtree: true });
  signal.addEventListener("abort", () => {
    observer.disconnect();
    closed?.abort();
  });
  reportIfChanged();
}

// GitHub's right-hand panel: Merge status, and the Alerts, Comments, Copilot, Manage batch, and
// Overview panels its header's dropdown switches to. Mounted at 0px wide while closed.
const RIGHT_PANEL = '#diff-comparison-viewer-container [class*="PageLayout-SidebarWrapper"]';

/** How wide GitHub's right-hand panel is beside Files changed: 0 while it's closed. */
export const rightPanelWidth = (doc: Document): number =>
  doc.querySelector(RIGHT_PANEL)?.getBoundingClientRect().width ?? 0;

/**
 * Calls `onResize` as GitHub's right-hand panel opens, closes, or is resized, until `signal`
 * aborts. GitHub toggles it with `history.replaceState`, which fires no event.
 */
export function followRightPanel(
  doc: Document,
  onResize: () => void,
  { signal }: { signal: AbortSignal },
): void {
  const panel = doc.querySelector(RIGHT_PANEL);
  if (!panel) return;
  const observer = new ResizeObserver(() => onResize());
  observer.observe(panel);
  signal.addEventListener("abort", () => observer.disconnect());
}

// cloneNode returns the node's own type, which the DOM typings can't express.
const cloneOf = <T extends Element>(el: T, deep: boolean): T => el.cloneNode(deep) as T;

/**
 * An empty copy of `menu`'s headed group, headed `heading`: the group, the list its items go in,
 * and the span holding the heading's text.
 */
export function copyMenuGroup(
  menu: { readonly headedGroup: MenuHeadedGroup },
  heading: string,
): { group: HTMLElement; list: HTMLElement; heading: Element } {
  const group = shownCopyOf(menu.headedGroup.group, false);
  const headingCopy = shownCopyOf(menu.headedGroup.heading, true);
  const span = headingCopy.querySelector("span") ?? headingCopy;
  span.removeAttribute("id");
  span.textContent = heading;

  const list = shownCopyOf(menu.headedGroup.items, false);
  list.setAttribute("aria-label", heading);
  group.append(headingCopy, list);
  return { group, list, heading: span };
}

/** A copy of `menu`'s first divider. */
export const copyMenuDivider = (menu: { readonly divider: Element }): Element =>
  shownCopyOf(menu.divider, true);

/** A copy of `el` with no `hidden`, which the diff view control sets on the Layout group it hides. */
function shownCopyOf<T extends Element>(el: T, deep: boolean): T {
  const copy = cloneOf(el, deep);
  for (const part of [copy, ...copy.querySelectorAll("[hidden]")]) part.removeAttribute("hidden");
  return copy;
}

/**
 * A copy of `template` with its checkmark kept, and no id, labelling, tab stop, label text,
 * trailing visual, checked state, or key: the item, and the label to fill.
 */
export function copyMenuItem(template: HTMLElement): {
  item: HTMLElement;
  label: HTMLElement;
} {
  const item = cloneOf(template, true);
  // Load-bearing beyond key clashes: a copy that kept GitHub's "o" would pass for its owned-by
  // item, so findFilterMenu would stop recognizing the open menu and the section would tear
  // itself down and re-add in a loop.
  for (const attr of ["id", "aria-labelledby", "aria-keyshortcuts", "aria-checked", "tabindex"])
    item.removeAttribute(attr);
  for (const trailing of item.querySelectorAll(TRAILING_VISUAL)) trailing.remove();
  const label = item.querySelector<HTMLElement>(ITEM_LABEL);
  if (!label) throw new Error("menu item lost its label");
  label.replaceChildren();
  return { item, label };
}

/** What a menu entry shows and does. */
export interface MenuEntryParts {
  readonly id: string;
  readonly text: string;
  readonly role: "menuitemradio" | "menuitemcheckbox";
  readonly checked: boolean;
  readonly pick: () => void;
  /**
   * A muted second line under the label, which also describes the item. Only `diffs/prism-menu.css`
   * styles it, so it renders as a second line only inside gh-prism's diff settings group.
   */
  readonly subtitle?: string;
}

/**
 * A copy of `template` labelled `text` that runs `pick` on click, Enter, or Space, then closes the
 * menu with the Escape Primer listens for.
 */
export function menuEntry(
  template: HTMLElement,
  { id, text, role, checked, pick, subtitle }: MenuEntryParts,
): HTMLElement {
  const { item, label } = copyMenuItem(template);
  item.id = id;
  item.setAttribute("role", role);
  item.setAttribute("tabindex", "-1");
  item.setAttribute("aria-labelledby", `${id}--label`);
  item.setAttribute("aria-checked", String(checked));
  label.id = `${id}--label`;
  label.textContent = text;

  if (subtitle !== undefined) {
    const doc = item.ownerDocument;
    const stack = doc.createElement("span");
    stack.setAttribute("data-gh-prism-label-stack", "");
    const description = Object.assign(doc.createElement("span"), {
      id: `${id}--description`,
      textContent: subtitle,
    });
    description.setAttribute("data-gh-prism-subtitle", "");
    label.replaceWith(stack);
    stack.append(label, description);
    item.setAttribute("aria-describedby", description.id);
  }

  const pickAndClose = () => {
    pick();
    item.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  };
  item.addEventListener("click", pickAndClose);
  item.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    pickAndClose();
  });
  return item;
}

/**
 * A pull request's classic Files changed page, where gh-prism adds only its notice and comment
 * shields.
 */
export interface ClassicPage {
  /** GitHub's toolbar above the diffs. */
  readonly toolbar: Element;
  /** The toolbar's trailing group, which holds the review controls when signed in. */
  readonly reviewTools: Element;
}

/** The classic Files changed markup in `root`, or `undefined` when any part is missing. */
export function findClassicPage(root: ParentNode): ClassicPage | undefined {
  const toolbar = root.querySelector("#files_bucket .pr-toolbar");
  const reviewTools = toolbar?.querySelector(".pr-review-tools");
  return toolbar && reviewTools ? { toolbar, reviewTools } : undefined;
}

/** GitHub's ActivityHeader, which the overview and the new Files changed draw each comment with. */
const ACTIVITY_HEADER = {
  kind: "overview",
  // Its test ids outlive the CSS-module hashes.
  author: '[data-testid="comment-header"] a[data-testid="avatar-link"]',
  name: 'a[data-testid="avatar-link"]',
} as const satisfies CommentHeaders;

/** A classic inline comment's author link, on Conversation and on classic Files changed alike. */
const REVIEW_COMMENT_AUTHOR = ".review-comment h3 strong > a.author";

/** Where each Files changed page keeps its review comments' author links. */
const FILES_COMMENT_HEADERS: readonly CommentHeaders[] = [
  {
    kind: "classic",
    // The PR header's author sits outside `#files`.
    author: `#files .js-inline-comments-container ${REVIEW_COMMENT_AUTHOR}`,
    name: "strong",
  },
  {
    ...ACTIVITY_HEADER,
    // Only a diff's review comments count, the same guard as the classic page's `#files`.
    author: `[data-testid="review-thread"] ${ACTIVITY_HEADER.author}`,
  },
];

/**
 * Every review comment author on `doc`'s Files changed page, new or classic, one per comment,
 * leaving out apps and bots. Call it only on a Files changed page; Conversation's are
 * `findCommentAuthors`'s.
 */
export const findFilesCommentAuthors = (doc: Document): CommentAuthor[] =>
  authorsOf(doc, FILES_COMMENT_HEADERS);

/** Whether GitHub served `doc` to a signed-in viewer: it names the viewer's login. */
export const isSignedIn = (doc: Document): boolean => viewerLogin(doc) !== undefined;

/** The signed-in viewer's login, or `undefined` when signed out. */
export const viewerLogin = (doc: Document): string | undefined =>
  doc.head.querySelector('meta[name="user-login"]')?.getAttribute("content") || undefined;

/**
 * Which page layout a Reviewers row, Reviewers heading, or comment header is in: GitHub's
 * classic, server-rendered page, or its React one: the PR overview or the new Files changed. A
 * heading's code owners button carries it as `data-gh-prism-list`.
 */
export type ReviewerListKind = "classic" | "overview";

/** Where one Reviewers list keeps its rows, GitHub's code-owner shield in a row, and its heading. */
interface ReviewerList {
  readonly kind: ReviewerListKind;
  readonly row: string;
  /** The row's column of status icons, where GitHub puts its shield; the row itself if absent. */
  readonly icons?: string;
  readonly shield: string;
  /** The list's "Reviewers" heading, which gh-prism's button sits before, never inside. */
  readonly heading: string;
}

// The classic shield's id prefixes; keep in sync with reviewer-files.css's tool-tip hook.
const SHIELD_ID_PREFIXES = ["codeowner-", "assigned-codeowner-"] as const;
const SHIELD_LABEL = " is a code owner";

const REVIEWER_LISTS: readonly ReviewerList[] = [
  {
    kind: "classic",
    row: '#partial-discussion-sidebar form[id^="pull-request-reviewers-form-"] .css-truncate > div',
    shield: `button:is(${SHIELD_ID_PREFIXES.map((prefix) => `[id^="${prefix}"]`).join(",")})`,
    heading:
      '#partial-discussion-sidebar form[id^="pull-request-reviewers-form-"] > :is(details:has(> summary.discussion-sidebar-heading), h3.discussion-sidebar-heading)',
  },
  {
    kind: "overview",
    row: '[class*="reviewerList__"] [class*="reviewerRow__"]',
    icons: '[class*="indicators__"]',
    // Keep in sync with reviewer-files.css's tooltip hook.
    shield: "button:has(> svg.octicon-shield)",
    heading:
      'section[data-overview-sidebar-item][aria-label="Reviewers"] > h4[class*="disclosureHeading__"]',
  },
];

/** One Reviewers list's heading. */
export interface ReviewersHeading {
  readonly kind: ReviewerListKind;
  readonly heading: Element;
}

/** Every Reviewers list's heading in `doc`. */
export function findReviewersHeadings(doc: Document): ReviewersHeading[] {
  return REVIEWER_LISTS.flatMap(({ kind, heading }) =>
    [...doc.querySelectorAll(heading)].map((found) => ({ kind, heading: found })),
  );
}

/** One reviewer's row in a pull request's Reviewers list. */
export interface ReviewerRow {
  readonly kind: ReviewerListKind;
  /** The reviewer's `@user` or `@org/team` token. */
  readonly token: string;
  /** GitHub's code-owner shield beside the reviewer, if it draws one. */
  readonly shield: HTMLElement | null;
  /** Where GitHub puts its status icons and shield. */
  readonly icons: Element;
}

/** Every reviewer's row in `doc`'s Reviewers lists, leaving out rows that name no user or team. */
export function findReviewerRows(doc: Document): ReviewerRow[] {
  return REVIEWER_LISTS.flatMap(({ kind, row: rowSelector, icons, shield }) =>
    [...doc.querySelectorAll(rowSelector)].flatMap((row) => {
      const githubShield = row.querySelector<HTMLElement>(shield);
      const token = githubShield ? shieldOwner(githubShield) : linkedToken(row);
      const iconColumn = icons ? row.querySelector(icons) : row;
      return token && iconColumn ? [{ kind, token, shield: githubShield, icons: iconColumn }] : [];
    }),
  );
}

/** The `@user` or `@org/team` the first link in `row` goes to, or `undefined`. */
const linkedToken = (row: Element): string | undefined =>
  tokenOfHref(row.querySelector("a[href]")?.getAttribute("href") ?? "");

/** The `@user` or `@org/team` a profile or team link goes to, or `undefined` for any other link. */
function tokenOfHref(href: string): string | undefined {
  const { pathname } = new URL(href, "https://github.com");
  const user = pathname.slice(1);
  if (LOGIN.test(user)) return `@${user}`;
  const [, org, team] = /^\/orgs\/([^/]+)\/teams\/([^/]+)$/.exec(pathname) ?? [];
  return org && team ? `@${org}/${team}` : undefined;
}

/** A comment author's name in a Conversation or Files changed comment's header. */
export interface CommentAuthor {
  readonly kind: ReviewerListKind;
  /** The author's `@login`. */
  readonly token: string;
  /** The element gh-prism's shield follows: the author's name. */
  readonly name: Element;
}

/** Where one page layout keeps its comment authors' links. */
interface CommentHeaders {
  readonly kind: ReviewerListKind;
  /** Each comment's author link, one per comment. */
  readonly author: string;
  /**
   * What the shield follows: the link's closest match, which may be the link itself. The classic
   * follows the `<strong>` so the button stays out of GitHub's bold author wrapper.
   */
  readonly name: string;
}

const COMMENT_HEADERS: readonly CommentHeaders[] = [
  {
    kind: "classic",
    author: [
      ".js-discussion .timeline-comment-header h3 strong > a.author",
      `.js-discussion ${REVIEW_COMMENT_AUTHOR}`,
      // A review with no comment box: its own "commented" line only, never its threads' headers.
      '.js-discussion [id^="pullrequestreview-"]:not(:has(.timeline-comment-header)) .TimelineItem-body > div > strong > a.author',
    ].join(", "),
    name: "strong",
  },
  ACTIVITY_HEADER,
];

/**
 * Every comment author in `doc`'s Conversation timeline, one per comment, leaving out apps and bots.
 * Call it only on a Conversation page: the overview's headers have no timeline scope, unlike the
 * classic's `.js-discussion`.
 */
export function findCommentAuthors(doc: Document): CommentAuthor[] {
  return authorsOf(doc, COMMENT_HEADERS);
}

function authorsOf(doc: Document, headers: readonly CommentHeaders[]): CommentAuthor[] {
  return headers.flatMap(({ kind, author, name: nameSelector }) =>
    [...doc.querySelectorAll(author)].flatMap((link) => {
      const token = tokenOfHref(link.getAttribute("href") ?? "");
      const name = link.closest(nameSelector);
      return token && name ? [{ kind, token, name }] : [];
    }),
  );
}

/**
 * Where gh-prism may draw a code-owner shield on a pull request page, and the Reviewers headings
 * its code owners button goes beside.
 */
export interface OwnerSpots {
  readonly rows: ReviewerRow[];
  readonly authors: CommentAuthor[];
  readonly headings: ReviewersHeading[];
}

/** `doc`'s owner spots as they stand now, with the comment authors `findAuthors` finds. */
export const findOwnerSpots = (
  doc: Document,
  findAuthors: (doc: Document) => CommentAuthor[],
): OwnerSpots => ({
  rows: findReviewerRows(doc),
  authors: findAuthors(doc),
  headings: findReviewersHeadings(doc),
});

/**
 * Calls `onChange` with `doc`'s reviewer rows, the comment authors `findAuthors` finds, and its
 * Reviewers headings now and after each change to `doc`'s body, until `signal` aborts. GitHub
 * replaces the classic sidebar and timeline on soft navigation and on review updates, React
 * re-renders the overview, and Files changed mounts and unmounts review threads with their diffs,
 * so a caller re-checks every spot each time.
 */
export function followOwnerSpots(
  doc: Document,
  onChange: (spots: OwnerSpots) => void,
  { findAuthors, signal }: { findAuthors: (doc: Document) => CommentAuthor[]; signal: AbortSignal },
): void {
  // ponytail: each mutation batch queries the whole document for the reviewer rows, the comment
  // authors, and the Reviewers heading selectors with their :has(), Files changed's busier page
  // included; observe only the Reviewers lists, timeline, and diffs if it shows up in a profile.
  const report = () => onChange(findOwnerSpots(doc, findAuthors));
  const observer = new MutationObserver(report);
  observer.observe(doc.body, { childList: true, subtree: true });
  signal.addEventListener("abort", () => observer.disconnect());
  report();
}

/** GitHub's code-owner shield `target` sits in, beside a PR reviewer in a Reviewers list, or `null`. */
export const reviewerShieldOf = (target: Element): HTMLElement | null =>
  target.closest<HTMLElement>(
    REVIEWER_LISTS.map(({ row, shield }) => `${row} ${shield}`).join(","),
  );

/** The code owner token (`@login`, `@org/team`) that GitHub's `shield` marks. */
export function shieldOwner(shield: Element): string {
  const prefix = SHIELD_ID_PREFIXES.find((candidate) => shield.id.startsWith(candidate));
  if (prefix) return `@${shield.id.slice(prefix.length)}`;
  // The overview's shield is named by its tooltip.
  const label = shield.ownerDocument.getElementById(shield.getAttribute("aria-labelledby") ?? "");
  return `@${label?.textContent?.slice(0, -SHIELD_LABEL.length) ?? ""}`;
}

/** Whether `doc` shows `repo` as public; false when private, internal, or unconfirmed. */
export function isPublicRepo(doc: Document, repo: { owner: string; repo: string }): boolean {
  const meta = (name: string) =>
    doc.head
      .querySelector(`meta[name="octolytics-dimension-repository_${name}"]`)
      ?.getAttribute("content");
  return (
    meta("public") === "true" &&
    meta("nwo")?.toLowerCase() === `${repo.owner}/${repo.repo}`.toLowerCase()
  );
}

// Both of GitHub's virtualized lists index each row they place.
const VIRTUALIZED = '[data-index] [role="region"]';

/**
 * Whether GitHub lays `page`'s diffs out in a way their order can follow; false while
 * virtualized.
 */
export const reorderable = (page: FilesPage): boolean =>
  page.diffs.querySelector(VIRTUALIZED) === null;

/** Adds `node` to the end of `page`'s diff list, ahead of anything that follows the files. */
export function appendToDiffs(page: FilesPage, node: Element): void {
  const afterFiles = page.kind.afterDiffs && page.diffs.querySelector(page.kind.afterDiffs);
  if (afterFiles) afterFiles.before(node);
  else page.diffs.append(node);
}

const ROUTER_WAIT_MS = 5000;

/**
 * Whether GitHub's client router takes link clicks, waiting up to five seconds for it to. A tab
 * opened in the background can take longer. Until it does, a click can reload the page, or go
 * nowhere.
 */
export function routerReady(doc: Document): Promise<boolean> {
  const app = doc.querySelector("react-app");
  if (!app) return Promise.resolve(true);
  const ready = () => app.classList.contains("loaded");
  if (ready()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const settle = () => {
      observer.disconnect();
      clearTimeout(timer);
      resolve(ready());
    };
    const observer = new MutationObserver(() => ready() && settle());
    observer.observe(app, { attributeFilter: ["class"] });
    const timer = setTimeout(settle, ROUTER_WAIT_MS);
  });
}

/** Where a page's diffstat sits: its document and the selector for the header's counter slot. */
export interface Header {
  readonly doc: Document;
  /** Selects the header's slot for its lines-changed counter. */
  readonly diffstatSlot: string;
}

/** `page`'s header, for the diffstat to stand in on. */
export const headerOf = (page: FilesPage): Header => ({
  doc: page.sidebar.ownerDocument,
  diffstatSlot: page.kind.diffstatSlot,
});

/** A pull request's header on one of its header tabs. */
export interface HeaderPage extends Header {
  /** The header's slot for its counter; GitHub replacing it makes a new page. */
  readonly slot: Element;
}

/** The pull request header in `doc`, or `undefined` while its counter's slot is missing. */
export function findHeaderPage(doc: Document): HeaderPage | undefined {
  const slot = doc.querySelector(prPage.diffstatSlot);
  return slot ? { doc, diffstatSlot: prPage.diffstatSlot, slot } : undefined;
}

const findDiffstatSlot = ({ doc, diffstatSlot }: Header): Element | null =>
  doc.querySelector(diffstatSlot);

// The overview's branch group also holds the branch names in a `.d-flex`.
const DIFFSTAT = ':scope > [class*="diffStat__"], :scope > .d-flex:not([class*="branches__"])';

/** The lines-changed counter in the header, or `undefined` while it's missing. */
export function findDiffstat(header: Header): Element | undefined {
  return findDiffstatSlot(header)?.querySelector(DIFFSTAT) ?? undefined;
}

/**
 * Calls `onChange` when the counter's slot gains or loses a child, as when GitHub's counter
 * replaces its skeleton, until `signal` aborts.
 */
export function observeDiffstat(
  header: Header,
  onChange: () => void,
  { signal }: { signal: AbortSignal },
): void {
  const slot = findDiffstatSlot(header);
  if (!slot) return;
  const observer = new MutationObserver(onChange);
  observer.observe(slot, { childList: true });
  signal.addEventListener("abort", () => observer.disconnect());
}

/**
 * The toolbar's file-tree toggle: the wrapper around the buttons that collapse and expand the
 * tree, or `undefined` when it's missing.
 */
export function findTreeToggle(page: FilesPage): Element | undefined {
  return page.sidebar.ownerDocument.querySelector(page.kind.treeToggle)?.parentElement ?? undefined;
}

/** The toolbar row above `page`'s diffs, or `undefined` while it's missing. */
export function findFilesToolbar(page: FilesPage): Element | undefined {
  return page.sidebar.ownerDocument.querySelector(page.kind.toolbar) ?? undefined;
}

/** The toolbar's gear, which opens GitHub's diff settings menu (its Layout choice among them). */
export function findLayoutGear(page: FilesPage): HTMLButtonElement | undefined {
  // A commit's sidebar holds a hidden copy of the gear; the toolbar row scopes it out.
  return (
    findFilesToolbar(page)?.querySelector<HTMLButtonElement>("button:has(.octicon-gear)") ??
    undefined
  );
}

/** GitHub's open diff settings menu: its list, its two Layout items, and the parts to copy. */
export interface LayoutMenu {
  /** The menu's `ul[role="menu"]`. */
  readonly list: Element;
  readonly unified: HTMLElement;
  readonly split: HTMLElement;
  /** The headed Layout group; absent when GitHub drops its heading. */
  readonly headedGroup: MenuHeadedGroup | undefined;
  /** The menu's first divider; absent when it has none. */
  readonly divider: Element | undefined;
}

/** The open diff settings menu in `doc`, or `undefined` while it's closed or lacks either Layout item. */
export function findLayoutMenu(doc: Document): LayoutMenu | undefined {
  // No other GitHub menu holds both items, so the menu needs no tie back to the gear.
  for (const list of doc.querySelectorAll('#__primerPortalRoot__ ul[role="menu"]')) {
    const unified = menuItemLabelled(list, "menuitemradio", "Unified");
    const split = menuItemLabelled(list, "menuitemradio", "Split");
    if (unified && split)
      return {
        list,
        unified,
        split,
        headedGroup: layoutHeadedGroup(unified),
        divider: list.querySelector(DIVIDER) ?? undefined,
      };
  }
  return undefined;
}

/** The headed group holding `unified`, or `undefined` when it lacks its heading or list. */
function layoutHeadedGroup(unified: HTMLElement): MenuHeadedGroup | undefined {
  const group = unified.closest<HTMLElement>(MENU_GROUP);
  const heading = group?.querySelector<HTMLElement>(GROUP_HEADING);
  const items = group?.querySelector<HTMLElement>(GROUP_LIST);
  return group && heading && items ? { group, heading, items } : undefined;
}

/** `menu`'s "Compact line height" item, or `undefined` when it has none. */
export function findCompactLineHeight(menu: LayoutMenu): HTMLElement | undefined {
  return menuItemLabelled(menu.list, "menuitemcheckbox", "Compact line height");
}

/** The item of `role` in `list` labelled `text`. */
const menuItemLabelled = (list: Element, role: string, text: string) =>
  [...list.querySelectorAll<HTMLElement>(`[role="${role}"]`)].find(
    (item) => item.querySelector(ITEM_LABEL)?.textContent?.trim() === text,
  );

/** What an open diff settings menu draws only to offer its Layout choice. */
export interface LayoutGroup {
  /**
   * The group, the divider after it, and its two items. The items are listed themselves because
   * Primer's arrow keys skip an item only once it carries `hidden` or `disabled` itself.
   */
  readonly parts: readonly Element[];
  /** The menu's first item outside the group. */
  readonly firstOther: HTMLElement;
}

const ACTION_GROUP = '[data-component="ActionList.Group"]';
const ACTION_DIVIDER = '[data-component="ActionList.Divider"]';

/**
 * `menu`'s Layout group, or `undefined` unless it is the menu's first group, holds Unified and
 * Split alone, and is followed by a divider and at least one other item.
 */
export function findLayoutGroup(menu: LayoutMenu): LayoutGroup | undefined {
  const group = menu.unified.closest(ACTION_GROUP);
  if (!group || group !== menu.list.firstElementChild || !group.contains(menu.split))
    return undefined;

  const items = [...menu.list.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
  const firstOther = items.find((item) => !group.contains(item));
  const divider = group.nextElementSibling;
  if (!firstOther || !divider?.matches(ACTION_DIVIDER)) return undefined;
  if (items.filter((item) => group.contains(item)).length !== 2) return undefined;

  return { parts: [group, divider, menu.unified, menu.split], firstOther };
}

/** What GitHub calls a pull request's own page: its overview, or the classic Conversation tab. */
export type PrPageName = "Overview" | "Conversation";

// The pull request header's tab row: GitHub labels its first tab, the link to the pull request
// itself, "Overview" for a viewer it serves the overview, and "Conversation" for everyone else.
const OVERVIEW_TAB = 'nav[aria-label="Pull request"] [data-content="Overview"]';

/** The name `doc`'s pull request header gives the pull request's own page. */
export const prPageName = (doc: Document): PrPageName =>
  doc.querySelector(OVERVIEW_TAB) ? "Overview" : "Conversation";

/**
 * The filter row's child holding GitHub's filter-options button, or `undefined` when it's missing.
 */
export const findFilterOptions = (page: FilesPage): Element | undefined =>
  page.sidebar
    .querySelector(`${FILTER_ROW} button[aria-haspopup="true"]`)
    ?.closest(`${FILTER_ROW} > *`) ?? undefined;

/** The tree-toggle button `target` sits in, when it collapses the tree in place. */
export const treeToggleButtonOf = (page: FilesPage, target: Element): HTMLElement | null =>
  target.closest<HTMLElement>(page.kind.treeToggleButton);

/** The Primer pane divider `target` sits in, or `null`. */
export const dragHandleOf = (target: Element): Element | null =>
  target.closest('[data-component="PageLayout.DragHandle"]');

/** The Primer start pane wrapper `handle` sits in, or `null`. */
export const startPaneOf = (handle: Element): Element | null =>
  handle.closest('[class*="PageLayout-PaneWrapper"][data-position="start"]');

/**
 * A file row in the native tree. Its nodes are GitHub's live, React-owned elements: clone
 * them, never move or mutate them.
 */
export interface ChangedFile {
  /** The full repository path. */
  readonly path: string;
  /** The native row's link; `revealDiff` scrolls to the file's diff through it. */
  readonly link: HTMLAnchorElement;
  /** The row is `aria-current`: its diff is the one in view. */
  readonly active: boolean;
  /**
   * What the change did to the file, as the row's first octicon shows it; `undefined` for an
   * octicon it doesn't map.
   */
  readonly status: FileStatus | undefined;
  /** The comment icon and count, when the file has comments. */
  readonly comments: Element | null;
}

/**
 * What a change did to a file: a subset of @pierre/trees' GitStatus, which the sections tree takes
 * as is.
 */
export type FileStatus = "added" | "deleted" | "renamed" | "modified";

const STATUS_BY_OCTICON: ReadonlyMap<string, FileStatus> = new Map([
  ["octicon-file-added", "added"],
  ["octicon-file-removed", "deleted"],
  ["octicon-file-moved", "renamed"],
  ["octicon-file-diff", "modified"],
]);

const statusOf = (icon: Element | null): FileStatus | undefined =>
  [...STATUS_BY_OCTICON].find(([octicon]) => icon?.classList.contains(octicon))?.[1];

/**
 * The files the native tree under `sidebar` currently shows, in its order. Filtering and
 * collapsed directories remove rows from the DOM, so hidden files are absent.
 */
export function readChangedFiles(sidebar: ParentNode): ChangedFile[] {
  // Scoped to the tree: the filter-options button also carries aria-expanded.
  const rows = sidebar.querySelectorAll('ul[role="tree"] [role="treeitem"]:not([aria-expanded])');
  return [...rows].flatMap((row) => {
    const link = row.querySelector('a[href^="#diff-"]');
    if (!(link instanceof HTMLAnchorElement)) return [];
    return [
      {
        path: row.id,
        link,
        active: row.getAttribute("aria-current") === "true",
        status: statusOf(row.querySelector("svg.octicon")),
        comments: row.querySelector(".octicon-comment")?.parentElement ?? null,
      },
    ];
  });
}

const DEBOUNCE_MS = 50;

interface ObserveOptions {
  readonly signal: AbortSignal;
  /** Mutations inside `ignore`, or that only add or remove nodes inside it, do not count. */
  readonly ignore?: Pick<Node, "contains">;
}

/** Calls `onChange` 50 ms after the last mutation `init` observes under `target`. */
function observeDebounced(
  target: Node,
  init: MutationObserverInit,
  onChange: () => void,
  { signal, ignore }: ObserveOptions,
): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ignored = (r: MutationRecord) =>
    ignore !== undefined &&
    (ignore.contains(r.target) ||
      (r.type === "childList" &&
        [...r.addedNodes, ...r.removedNodes].every((node) => ignore.contains(node))));
  const observer = new MutationObserver((records) => {
    if (records.every(ignored)) return;
    clearTimeout(timer);
    timer = setTimeout(onChange, DEBOUNCE_MS);
  });

  if (signal.aborted) return;
  observer.observe(target, init);
  signal.addEventListener("abort", () => {
    observer.disconnect();
    clearTimeout(timer);
  });
}

const TREE_ATTRIBUTES = ["aria-current", "aria-label"];

/**
 * Calls `onChange` 50 ms after the last child-list change under `target`, or change to
 * `aria-current` or `aria-label` there, until `signal` aborts.
 */
export function observeTree(
  target: Node,
  onChange: () => void,
  { signal, ignore }: ObserveOptions,
): void {
  observeDebounced(
    target,
    { childList: true, subtree: true, attributes: true, attributeFilter: TREE_ATTRIBUTES },
    onChange,
    { signal, ignore },
  );
}

/**
 * Calls `onChange` 50 ms after any child-list change under `diffs` (a diff mounting or unmounting,
 * or rows arriving in one), until `signal` aborts. Attribute changes inside a diff do not count:
 * diff internals churn them constantly.
 */
export function observeDiffs(
  diffs: Node,
  onChange: () => void,
  { signal }: { signal: AbortSignal },
): void {
  observeDebounced(diffs, { childList: true, subtree: true }, onChange, { signal });
}

/** Whether `anchor` takes the form of GitHub's anchor for a file's diff. */
export const isDiffAnchor = (anchor: string): boolean => /^diff-[0-9a-f]+$/.test(anchor);

// The capture is the first line's own anchor.
const LINE_ANCHOR = /^(diff-[0-9a-f]+[LR]\d+)(?:-[LR]\d+)?$/;

/**
 * Whether `anchor` takes the form of GitHub's anchor for a line in a file's diff, `diff-…R12`, or
 * for a range of lines, `diff-…R12-R14`.
 */
export const isLineAnchor = (anchor: string): boolean => LINE_ANCHOR.test(anchor);

/**
 * The row of the mounted line `anchor` names, a range's first, or `null` when none is mounted or
 * `anchor` isn't a line's.
 */
export const lineRowOfAnchor = (page: FilesPage, anchor: string): HTMLTableRowElement | null => {
  const line = LINE_ANCHOR.exec(anchor)?.[1];
  return line
    ? (page.diffs.querySelector(`[data-line-anchor="${line}"]`)?.closest("tr") ?? null)
    : null;
};

/** GitHub's "+" that opens a line's comment box; it mounts only in the hovered code cell. */
const ADD_COMMENT = 'button[aria-label="Add comment"]';

/** A commentable line's code cell, with the row and table it sits in. */
export interface DiffLine {
  readonly cell: HTMLTableCellElement;
  readonly row: HTMLTableRowElement;
  readonly table: HTMLTableElement;
}

/** What a press on a line's own controls lands in, rather than on the line. */
const LINE_CONTROL =
  "a, button, input, textarea, select, summary, label, [role='button'], [contenteditable]";

/**
 * The line whose code cell `target` is, or whose code text holds it; `undefined` inside a thread,
 * an open box, a control, a hunk header, or a cell without an anchor.
 */
export function diffLineAt(target: EventTarget | null): DiffLine | undefined {
  if (!(target instanceof Element) || target.closest(LINE_CONTROL)) return undefined;
  const cell = target.closest<HTMLTableCellElement>(TEXT_CELL);
  if (!cell || (target !== cell && !target.closest(LINE_CODE))) return undefined;
  if (!cell.hasAttribute("data-line-anchor")) return undefined;
  const row = cell.closest("tr");
  const table = row?.closest("table");
  return row && table ? { cell, row, table } : undefined;
}

/** `line`'s mounted "+", or `undefined` while GitHub shows none there. */
export const addCommentButton = (line: DiffLine): HTMLButtonElement | undefined =>
  line.cell.querySelector<HTMLButtonElement>(ADD_COMMENT) ?? undefined;

/**
 * `line`'s number cell: the `td` before its code, past a Unified deletion's empty or blank new-side
 * number.
 * Split, Unified, both page kinds, and Structural's moved pairs all keep the two adjacent.
 */
export function lineNumberCellOf(line: DiffLine): HTMLTableCellElement | undefined {
  let before = line.cell.previousElementSibling;
  if (before?.matches(EMPTY_CELL) || before?.textContent?.trim() === "")
    before = before.previousElementSibling;
  return before instanceof HTMLTableCellElement ? before : undefined;
}

/**
 * `table`'s rows from `from` to `to`, inclusive and in either direction, each read in `column`:
 * its line, `"stop"` for a hunk header, or `"gap"` for any row with no line there.
 */
export function columnSlots(
  table: HTMLTableElement,
  from: HTMLTableRowElement,
  to: HTMLTableRowElement,
  column: number,
): readonly (DiffLine | "gap" | "stop")[] {
  const start = from.rowIndex;
  const end = to.rowIndex;
  const step = end < start ? -1 : 1;
  const slots: (DiffLine | "gap" | "stop")[] = [];
  for (let i = start; i !== end + step; i += step) slots.push(slotOf(table.rows[i], column));
  return slots;
}

function slotOf(row: HTMLTableRowElement | undefined, column: number): DiffLine | "gap" | "stop" {
  if (row?.querySelector(HUNK_CELL)) return "stop";
  return diffLineAt(row?.cells[column] ?? null) ?? "gap";
}

/** Which version of a file a diff cell shows. */
export type DiffSide = "old" | "new";

/** A changed line's code cell in a mounted diff. */
export interface ChangedCell {
  readonly side: DiffSide;
  /** The line's number on `side`. */
  readonly line: number;
  /** Holds the line's code text alone: no `+`/`-` marker and no review thread. */
  readonly textRoot: Element;
  /** The row the cell sits in. */
  readonly row: HTMLTableRowElement;
}

// GitHub draws a diff line in global classes on a commit and in data-diff-* attributes on a pull
// request; each role matches both, since a pull request can still serve the classes.
// structural.css, wrap-lines.css, and click-to-comment.css spell these roles too; change them
// together.
const TEXT_CELL = 'td:is(.diff-text-cell, [data-diff-cell="text"])';
const EMPTY_CELL = 'td:is(.empty-diff-line, [data-diff-cell="empty"])';
const HUNK_CELL = 'td:is(.diff-hunk-cell, [data-diff-cell="hunk"])';

const LINE_ROW = 'tr:is(.diff-line-row, [class*="diffLineRow__"])';
// The child combinator keeps hunk headers and a review thread's own markup out.
const LINE_CODE = `${TEXT_CELL} > code`;
// A context line's code carries neither class nor data-diff-type.
const CHANGED =
  ':is(.addition, .deletion, [data-diff-type="addition"], [data-diff-type="deletion"])';
const TEXT_INNER = ":is(.diff-text-inner, [data-diff-text-inner])";
const CHANGED_CODE = `${LINE_CODE}${CHANGED}`;

/** Whether `table` has mounted lines, hunk headers aside. */
export const holdsLines = (table: HTMLTableElement): boolean =>
  table.querySelector(`td[data-line-anchor]:not(${HUNK_CELL})`) !== null;

// The side letter and line number ending a line anchor.
const ANCHOR_END = /([LR])(\d+)$/;

/**
 * The changed code cells under `root`, in document order. Hold none across an `observeDiffs`
 * report: GitHub replaces a file's table, or the rows inside it, on context expansion, collapse,
 * Load Diff, and a layout switch.
 */
export function changedCells(root: ParentNode): ChangedCell[] {
  return [...root.querySelectorAll(CHANGED_CODE)].flatMap((code) => {
    const cell = code.closest("td");
    const anchor = cell?.dataset.lineAnchor ?? "";
    const [, sideLetter, line] = ANCHOR_END.exec(anchor) ?? [];
    const textRoot = code.querySelector(`:scope > ${TEXT_INNER}`);
    const row = cell?.closest("tr");
    return sideLetter && line && textRoot && row
      ? [{ side: sideLetter === "R" ? "new" : "old", line: Number(line), textRoot, row } as const]
      : [];
  });
}

/** One row of a changed block, with the changed line it holds on each side. */
export interface BlockRow {
  readonly row: HTMLTableRowElement;
  readonly old?: number;
  readonly new?: number;
}

/** A maximal run of rows that each hold a changed cell, in document order. */
export type ChangedBlock = readonly BlockRow[];

/**
 * The changed blocks of `table`, in document order. Only a split table's rows hold four cells;
 * the caller checks the layout.
 */
export function changedBlocks(table: ParentNode): ChangedBlock[] {
  const cellsByRow = Map.groupBy(changedCells(table), (cell) => cell.row);

  const blocks: BlockRow[][] = [];
  let openBlock: BlockRow[] | undefined;
  for (const row of table.querySelectorAll<HTMLTableRowElement>(LINE_ROW)) {
    const cells = cellsByRow.get(row);
    if (!cells) {
      openBlock = undefined;
      continue;
    }
    if (!openBlock) {
      openBlock = [];
      blocks.push(openBlock);
    }
    openBlock.push({ row, ...Object.fromEntries(cells.map(({ side, line }) => [side, line])) });
  }
  return blocks;
}

/** One side of a split row: its number cell and its code cell. */
export type SideCells = readonly [Element, Element];

/** A split row's old-side and new-side cells, by position, or `undefined` for a row without four. */
export function sideCellsOf(
  row: HTMLTableRowElement,
): { old: SideCells; new: SideCells } | undefined {
  const [oldNumber, oldCode, newNumber, newCode] = row.children;
  if (!oldNumber || !oldCode || !newNumber || !newCode) return undefined;
  return { old: [oldNumber, oldCode], new: [newNumber, newCode] };
}

/** The page kind whose diffs hold `node`, or a pull request's when none does. */
const pageKindOf = (node: Element): PageKind =>
  PAGE_KINDS.find((kind) => node.closest(kind.diffs)) ?? prPage;

// GitHub's own data-cell empty cell, by its CSS module's local name, which an unclassed filler
// lacks.
const GITHUB_EMPTY_CELL = 'td[data-diff-cell="empty"][class*="emptyDiffLine__"]';

/**
 * The empty sides `row`'s table draws: its page kind's in GitHub's class markup, and in the
 * data-cell markup, cells with the class of a split table's own empty cells, its table's first.
 */
export function emptySidesOf(row: HTMLTableRowElement): Readonly<Record<DiffSide, EmptySide>> {
  if (!row.querySelector("td[data-diff-cell]")) return pageKindOf(row).emptySide;

  // A Unified empty number cell also carries the number cell's class, so only split tables serve.
  // ponytail: with no split table's empty cell on the page, fillers get no GitHub class and
  // GitHub's sheet leaves them unstyled. Read the class from GitHub's CSS module if that shows.
  const classOf = (table: Element | null) => table?.querySelector(GITHUB_EMPTY_CELL)?.className;
  const className =
    classOf(row.closest("table")) ??
    diffTables(row.ownerDocument)
      .filter(({ layout }) => layout === "split")
      .map(({ table }) => classOf(table))
      .find(Boolean) ??
    "";
  const side = (diffSide: "left" | "right"): EmptySide => {
    const cell = {
      className,
      attributes: { "data-diff-cell": "empty", "data-diff-side": diffSide },
    };
    return [cell, cell];
  };
  return { old: side("left"), new: side("right") };
}

/**
 * An empty side's pair shaped as `shape`, marked with `marker`, and with no grid id, line number,
 * or anchor.
 */
export function fillerCells(doc: Document, shape: EmptySide, marker: string): SideCells {
  const cell = ({ className, attributes }: EmptyCell) => {
    const td = doc.createElement("td");
    td.className = className;
    td.setAttribute("role", "gridcell");
    td.tabIndex = -1;
    for (const [name, value] of Object.entries(attributes ?? {})) td.setAttribute(name, value);
    td.setAttribute(marker, "");
    return td;
  };
  return [cell(shape[0]), cell(shape[1])];
}

/** An empty diff row with `like`'s class, marked with `marker`. */
export function addedRow(like: HTMLTableRowElement, marker: string): HTMLTableRowElement {
  const row = like.ownerDocument.createElement("tr");
  row.className = like.className;
  row.setAttribute(marker, "");
  return row;
}

/** GitHub's two ways of drawing a diff. */
export type DiffLayout = "unified" | "split";

/**
 * The layout the mounted diffs under `diffs` are drawn in, never read from `?diff=`. It is
 * `undefined` while no diff table is mounted. `diffs` must be an ancestor of the tables: a region
 * works, a table does not. A pull request draws a file that is all additions or all deletions
 * unified even in Split, so it reads `"unified"` under Split while every mounted table is such a
 * file.
 */
export function currentLayout(diffs: ParentNode): DiffLayout | undefined {
  const tables = diffTables(diffs);
  // ponytail: column count can't see Split while every mounted table is a pull request's
  // one-sided file; the open menu's aria-checked can.
  if (tables.some(({ layout }) => layout === "split")) return "split";
  return tables.length ? "unified" : undefined;
}

/**
 * Whether the diffs under `diffs` are drawn in GitHub's Unified layout for certain. `false` covers
 * Split and every case the tables cannot settle. `search` is the page's `location.search`;
 * `commit` says the page is a commit's.
 */
export function showsUnified(
  diffs: ParentNode,
  { commit, search }: { commit: boolean; search: string },
): boolean {
  const tables = diffTables(diffs);
  if (tables.length === 0 || tables.some(({ layout }) => layout === "split")) return false;
  return tablesShowUnified(tables, commit) || new URLSearchParams(search).get("diff") === "unified";
}

// A changed cell's code on one side; a line anchor's side letter is its only L or R, the digest
// being lowercase hex.
const changedOn = (letter: "L" | "R") =>
  `${TEXT_CELL}[data-line-anchor*="${letter}"] > code${CHANGED} > ${TEXT_INNER}`;
const CHANGED_OLD = changedOn("L");
const CHANGED_NEW = changedOn("R");

/**
 * Whether `tables`, none of them split, alone prove Unified: on a commit's page, or when a table
 * changes both sides. A pull request draws a one-sided file with three columns in Split too.
 */
function tablesShowUnified(tables: readonly DiffTable[], commit: boolean): boolean {
  return (
    commit ||
    tables.some(
      ({ table }) =>
        table.querySelector(CHANGED_OLD) !== null && table.querySelector(CHANGED_NEW) !== null,
    )
  );
}

/**
 * The layout the mounted diffs show for certain, never read from the URL: Split when any table has
 * four columns, Unified on a commit's page or when a pull request's three-column table changes
 * both sides, else `undefined`.
 */
export function certainLayout(
  diffs: ParentNode,
  { commit }: { commit: boolean },
): DiffLayout | undefined {
  const tables = diffTables(diffs);
  if (tables.some(({ layout }) => layout === "split")) return "split";
  return tables.length && tablesShowUnified(tables, commit) ? "unified" : undefined;
}

/** A mounted diff table: its file's anchor and the layout it is drawn in. */
export interface DiffTable {
  readonly table: HTMLTableElement;
  readonly anchor: string;
  readonly layout: DiffLayout;
}

/** The diff tables mounted under `diffs`, in document order. */
export function diffTables(diffs: ParentNode): DiffTable[] {
  const SPLIT_COLUMNS = 4; // Unified draws 3.
  return [...diffs.querySelectorAll<HTMLTableElement>("table[data-diff-anchor]")].map((table) => ({
    table,
    anchor: table.dataset.diffAnchor ?? "",
    layout:
      table.querySelector(":scope > colgroup")?.childElementCount === SPLIT_COLUMNS
        ? "split"
        : "unified",
  }));
}

/** The box that holds a file's `table` alone, or `null` once the table has left it. */
export const fileBox = (table: HTMLTableElement): HTMLElement | null => table.parentElement;

/** Whether `el` is a file's box, the direct parent of its diff table. */
export const isFileBox = (el: Element): boolean =>
  el.querySelector(":scope > table[data-diff-anchor]") !== null;

/** One line of a diff's code: its text, the line's `code`, and its side. */
export interface CodeLine {
  readonly inner: HTMLElement;
  readonly code: HTMLElement;
  readonly side: "old" | "new";
}

/**
 * Each code line of `table`, hunk headers aside. Only a split row's old code cell, its 2nd, is
 * `old`: a commit marks Unified deletions `left-side-diff-cell` too.
 */
export function* codeLines({ table, layout }: DiffTable): Generator<CodeLine> {
  for (const cell of table.querySelectorAll<HTMLTableCellElement>(TEXT_CELL)) {
    const code = cell.querySelector<HTMLElement>(":scope > code");
    const inner = code?.querySelector<HTMLElement>(TEXT_INNER);
    if (!code || !inner) continue;
    yield { inner, code, side: layout === "split" && cell.cellIndex === 1 ? "old" : "new" };
  }
}

/**
 * Calls `onChange` with the layout of the diffs under `diffs` at the start, when one is mounted,
 * then 50 ms after each change to a different layout, until `signal` aborts. Never reports
 * `undefined`: diffs unmounting keep the last layout. A report can follow files mounting or
 * unmounting, not only a Layout choice.
 */
export function followLayout(
  diffs: Element,
  onChange: (layout: DiffLayout) => void,
  { signal }: { signal: AbortSignal },
): void {
  let lastReported: DiffLayout | undefined;
  const reportIfChanged = () => {
    const layout = currentLayout(diffs);
    if (!layout || layout === lastReported) return;
    lastReported = layout;
    onChange(layout);
  };

  observeDiffs(diffs, reportIfChanged, { signal });
  reportIfChanged();
}

/** The `diff-…` anchor `link` points at: it names the file's diff and prefixes its line anchors. */
export const anchorOf = (link: HTMLAnchorElement): string | undefined =>
  link.getAttribute("href")?.slice(1);

/**
 * The diff anchor of the file whose route-data `pathDigest` is `pathDigest`: its region's id and
 * its tree link's hash.
 */
export const anchorOfDigest = (pathDigest: string): string => `diff-${pathDigest}`;

/** The route-data path digest of the file whose diff anchor is `anchor`. */
export const digestOf = (anchor: string): string => anchor.slice(anchorOfDigest("").length);

/**
 * `page`'s mounted diff regions, keyed by their files' anchors. Regions whose anchor is not a
 * file's diff anchor, such as a line anchor, are left out.
 */
export function mountedDiffs(page: FilesPage): Map<string, Element> {
  const regions = page.diffs.querySelectorAll('[role="region"]');
  return new Map(
    [...regions].flatMap((region) => {
      const anchor = page.kind.anchorOfDiff(region);
      return anchor && isDiffAnchor(anchor) ? [[anchor, region] as const] : [];
    }),
  );
}

// `__` keeps `diffHeaderWrapperWithMiniHeaderAndToolbar__` out.
const STICKY_HEADER = '[role="region"] > [class*="diffHeaderWrapper__"]';

/**
 * The px band GitHub's sticky chrome covers at the top of the viewport: the `top` GitHub sticks
 * each file header at, or 0 with no header mounted.
 */
export function coveredTop(page: FilesPage): number {
  const header = page.diffs.querySelector(STICKY_HEADER);
  if (!header) return 0;
  return Math.max(0, parseFloat(getComputedStyle(header).top) || 0);
}

/** The sticky header of the file whose card holds `node`, or `null` where there is none. */
export const stickyHeaderOf = (node: Element): Element | null =>
  node.closest('[role="region"]')?.querySelector(STICKY_HEADER) ?? null;

/**
 * The px from the viewport's top at which GitHub sticks the file headers under `diffs`, or
 * `undefined` while none of them is sticky. A pull request's header is `position: relative` at
 * `top: 0` until GitHub turns its entry's stickiness on, near the viewport.
 */
export function stuckHeaderTop(diffs: ParentNode): number | undefined {
  for (const header of diffs.querySelectorAll(STICKY_HEADER)) {
    const { position, top } = getComputedStyle(header);
    if (position === "sticky" && top.endsWith("px")) return parseFloat(top);
  }
  return undefined;
}

/**
 * Calls `onChange` on a window resize or a change to `doc.body`'s `style`, where GitHub writes
 * `--base-sticky-header-height`, until `signal` aborts.
 */
export function observeCoveredTop(
  doc: Document,
  onChange: () => void,
  { signal }: { signal: AbortSignal },
): void {
  doc.defaultView?.addEventListener("resize", onChange, { signal });
  const observer = new MutationObserver(onChange);
  observer.observe(doc.body, { attributes: true, attributeFilter: ["style"] });
  signal.addEventListener("abort", () => observer.disconnect());
}

// aria-label reads "Viewed" or "Not Viewed"; other header buttons carry aria-pressed too.
const VIEWED_TOGGLE = '[class*="diff-file-header__"] button[aria-pressed][aria-label$="Viewed"]';
const VIEWED_COUNTER = '[class*="file-controls__"] [class*="ProgressContainer__"]';
// The row is the square's grandparent; happy-dom reads `:has(> div > …)` as a descendant match.
const FILE_DIFFSTAT_SQUARE = '[class*="diff-file-header__"] [data-testid$=" diffstat"]';

/**
 * The flex row holding a file header's `+N -M` and squares, or `null` when GitHub draws no
 * counts.
 */
export const findFileDiffstat = (region: Element): Element | null =>
  region.querySelector(FILE_DIFFSTAT_SQUARE)?.parentElement?.parentElement ?? null;

/**
 * A file header counts row's own count spans (`+N`, `-M`, screen-reader text), without the
 * squares.
 */
export const fileCountsOf = (row: Element): Element[] => [...row.querySelectorAll(":scope > span")];

/**
 * Each mounted diff's Viewed state as its header's toggle shows it, by file anchor; diffs without
 * a toggle are left out.
 */
export function readViewed(page: FilesPage): Map<string, boolean> {
  return new Map(
    [...mountedDiffs(page)].flatMap(([anchor, region]) => {
      const toggle = region.querySelector(VIEWED_TOGGLE);
      return toggle ? [[anchor, showsViewed(toggle)] as const] : [];
    }),
  );
}

/** Whether a Viewed toggle shows its file viewed. */
export const showsViewed = (toggle: Element): boolean =>
  toggle.getAttribute("aria-pressed") === "true";

/**
 * The Viewed toggle in `link`'s file's mounted header, or `null` while the diff is unmounted or
 * the page offers no Viewed. An unloaded diff's header keeps its toggle.
 */
export const viewedToggleOf = (
  page: FilesPage,
  link: HTMLAnchorElement,
): HTMLButtonElement | null =>
  findDiff(page, link)?.querySelector<HTMLButtonElement>(VIEWED_TOGGLE) ?? null;

/**
 * Whether the page offers Viewed: GitHub's "N / M viewed" counter, or any header's toggle, is
 * present.
 */
export const viewedOffered = (page: FilesPage): boolean =>
  page.sidebar.ownerDocument.querySelector(VIEWED_COUNTER) !== null ||
  page.diffs.querySelector(VIEWED_TOGGLE) !== null;

/**
 * Calls `onChange` when a header's Viewed toggle flips under `diffs`, until `signal` aborts; no
 * other attribute change, and no mount, counts.
 */
export function observeViewed(
  diffs: Node,
  onChange: () => void,
  { signal }: { signal: AbortSignal },
): void {
  const observer = new MutationObserver((records) => {
    if (records.some(({ target }) => target instanceof Element && target.matches(VIEWED_TOGGLE)))
      onChange();
  });
  observer.observe(diffs, { subtree: true, attributes: true, attributeFilter: ["aria-pressed"] });
  signal.addEventListener("abort", () => observer.disconnect());
}

/** `page`'s diff list, or `null` while it has none. */
export const findDiffList = (page: FilesPage): Element | null =>
  page.diffs.querySelector(page.kind.diffList);

/**
 * The child of `list` that holds `anchor`'s diff: the diff's parent, when that is one of `list`'s
 * children; `null` otherwise, so markup GitHub has reshaped keeps GitHub's order.
 */
export function diffEntryOf(page: FilesPage, list: Element, anchor: string): HTMLElement | null {
  const entry = page.kind.diffOf(page.diffs, anchor)?.parentElement;
  return entry instanceof HTMLElement && entry.parentElement === list ? entry : null;
}

/**
 * The mounted diff for `link`'s file under the page's diff list, or `null` while virtualization
 * has it unmounted.
 */
export function findDiff(page: FilesPage, link: HTMLAnchorElement): Element | null {
  const id = anchorOf(link);
  if (!id) return null;
  const diff = page.kind.diffOf(page.diffs, id);
  return diff && page.diffs.contains(diff) ? diff : null;
}

/** The hunk header's row when it carries `line`'s anchor, else the line's own row. */
export function lineRowOf(
  diff: Element | null,
  link: HTMLAnchorElement,
  line: number,
): HTMLTableRowElement | null {
  const anchor = anchorOf(link);
  if (!diff || !anchor) return null;
  return diff.querySelector(`[data-line-anchor="${anchor}R${line}"]`)?.closest("tr") ?? null;
}

/** The header's first button when the diff is collapsed to its header alone, else `null`. */
export function expandButtonOf(diff: Element | null): HTMLButtonElement | null {
  if (diff?.children.length !== 1) return null;
  const button = diff.firstElementChild?.querySelector("button");
  // The toggle has no aria-expanded: its chevron-right marks a collapsed diff.
  return button?.querySelector(".octicon-chevron-right") ? button : null;
}

/** `diff` once it shows more than its header, else `null`. */
export function expandedDiff(diff: Element | null): Element | null {
  return diff && diff.children.length > 1 ? diff : null;
}

const FILE_HEADER = '[class*="diff-file-header__"]';
// Keep in sync with file-headers.css's :has() list.
const HEADER_CONTROL = 'a, button, input, label, select, summary, textarea, [role="button"]';

/** A diff's file header: its bar, the chevron that collapses and expands the diff, and its path link. */
export interface FileHeader {
  readonly bar: Element;
  readonly chevron: HTMLButtonElement;
  readonly link: HTMLAnchorElement;
}

/** The file header `target` sits in, or `undefined` outside one or when it lacks its chevron or path link. */
export function fileHeaderAt(target: Element): FileHeader | undefined {
  const bar = target.closest(FILE_HEADER);
  const chevron = bar?.querySelector("button");
  const link = bar?.querySelector<HTMLAnchorElement>('h3 a[href^="#diff-"]');
  if (!bar || !chevron || !link) return undefined;
  if (!chevron.querySelector(".octicon-chevron-down, .octicon-chevron-right")) return undefined;
  return { bar, chevron, link };
}

/** Whether `target` sits in a control inside `header`'s bar rather than on its blank area. */
export function onHeaderControl(header: FileHeader, target: Element): boolean {
  const control = target.closest(HEADER_CONTROL);
  return !!control && header.bar.contains(control);
}

// A pull request's placeholder says "Load Diff"; a commit's says "Load diff".
const LOAD_DIFF_LABEL = "load diff";

/** The Load Diff button of an unloaded diff's placeholder, else `null`. */
export function loadDiffButtonOf(diff: Element | null): HTMLButtonElement | null {
  const buttons = diff?.querySelectorAll("button") ?? [];
  return [...buttons].find((b) => b.textContent?.trim().toLowerCase() === LOAD_DIFF_LABEL) ?? null;
}
