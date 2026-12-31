/**
 * Stands a pull request's commits around the sidebar's files, as a stack the reader works down: the
 * commits so far over the open one's sections, and those to come pinned under them. Long runs
 * fold, so the files keep most of the room.
 */

import type { PrCommit } from "@/utils/github/pr-commits";
import { listSkeleton } from "../sidebar/sections-view";
import { CHECK_ICON, CHEVRON_RIGHT_ICON, el, icon } from "../ui/dom";
import { loadingView } from "../ui/loading-view";
import { type ChaptersActions, type ChaptersState, type RowState, rowStateOf } from "./chapters";
import { codeSpans, descriptionOf, sizeOf } from "./commit-text";
import { reviewBox } from "./review-box";
// ?inline: a plain import would ship in the manifest, styling every github.com page.
import css from "./stack.css?inline";

export interface Stack {
  draw(state: ChaptersState): void;
}

/** A run of commits longer than `most` shows `kept` of them, the ones nearest the open commit. */
const EARLIER = { most: 3, kept: 2 };
const TO_COME = { most: 4, kept: 3 };

type Run = "earlier" | "toCome";

/** Draws the commits in `nav`, the sections view's, from the first `draw` until `signal` aborts. */
export function showStack(
  nav: HTMLElement,
  signal: AbortSignal,
  actions: Pick<ChaptersActions, "open" | "review">,
): Stack {
  const doc = nav.ownerDocument;
  const style = Object.assign(doc.createElement("style"), { textContent: css });
  const above = listOf(doc, "gh-prism-stack-above", "Commits up to the open one");
  const below = listOf(doc, "gh-prism-stack-below", "Commits to come");
  above.setAttribute("data-gh-prism-lead", "");

  const rows = new Map<string, Row>();
  let last: ChaptersState | undefined;
  const unfolded = new Set<Run>();

  /** The rows of the commits from `from` up to `to`, built once each and only when listed. */
  const listed = (state: ChaptersState, from: number, to: number) =>
    state.commits.slice(from, to).map((commit, i) => {
      const row = rows.get(commit.sha) ?? rowOf(doc, commit, from + i + 1, actions);
      rows.set(commit.sha, row);
      row.update(rowStateOf(commit, state));
      return row.root;
    });
  const foldOf = (run: Run, hidden: number, words: string) => {
    if (hidden === 0) return [];
    const toggle = () => toggleRun(run);
    return [foldButton(doc, `${hidden} ${words}`, { unfolded: unfolded.has(run), toggle })];
  };

  const place = (state: ChaptersState) => {
    const total = state.commits.length;
    const at = state.commits.findIndex(({ sha }) => sha === state.open);
    if (at < 0) {
      above.replaceChildren(...listed(state, 0, total));
      below.replaceChildren();
      return;
    }

    const hiddenEarlier = foldedCount(at, EARLIER);
    above.replaceChildren(
      ...foldOf("earlier", hiddenEarlier, "earlier"),
      ...listed(state, unfolded.has("earlier") ? 0 : hiddenEarlier, at + 1),
    );
    const hiddenToCome = foldedCount(total - at - 1, TO_COME);
    below.replaceChildren(
      ...listed(state, at + 1, unfolded.has("toCome") ? total : total - hiddenToCome),
      ...foldOf("toCome", hiddenToCome, "more"),
    );
  };
  const toggleRun = (run: Run) => {
    if (!unfolded.delete(run)) unfolded.add(run);
    if (last) place(last);
    const list = run === "earlier" ? above : below;
    // They unfold away from the open commit, which stays where it is.
    above.scrollTop = above.scrollHeight;
    list.querySelector<HTMLElement>(".gh-prism-stack-fold")?.focus({ preventScroll: true });
  };

  const loading = loadingView(doc, listSkeleton(doc)).root;
  loading.classList.add("gh-prism-stack-loading");
  const pinned = pinToWindow(nav, signal, { above, below });
  signal.addEventListener("abort", () => {
    for (const node of [style, above, below, loading]) node.remove();
    nav.removeAttribute("data-gh-prism-stack");
  });

  const mount = () => {
    doc.head.append(style);
    const whatsNew = nav.querySelector(":scope > .gh-prism-whats-new");
    if (whatsNew) whatsNew.after(above);
    else nav.prepend(above);
    nav.append(below);
  };

  return {
    draw(state) {
      const { commits, open, diffs } = state;
      const relisted = commits !== last?.commits;
      const moved = open !== last?.open;
      const slide = last && moved ? slides([above, below]) : undefined;

      if (relisted) rows.clear();
      for (const commit of commits) rows.get(commit.sha)?.update(rowStateOf(commit, state));
      if (moved) unfolded.clear();
      // Placed only when it changes them, since a row loses focus as it moves.
      if (relisted || moved) place(state);
      last = state;

      if (!above.isConnected) mount();
      nav.setAttribute("data-gh-prism-stack", open ? diffs : "shut");
      if (open && diffs === "coming") above.after(loading);
      else loading.remove();

      pinned.measure();
      slide?.();
    },
  };
}

/** How many of a run of `count` commits fold away. */
const foldedCount = (count: number, { most, kept }: { most: number; kept: number }): number =>
  count > most ? count - kept : 0;

function listOf(doc: Document, name: string, label: string): HTMLElement {
  const list = el(doc, "div", `${name} tw:text-body-small`);
  list.setAttribute("role", "group");
  list.setAttribute("aria-label", label);
  return list;
}

interface Row {
  readonly root: HTMLElement;
  update(state: RowState): void;
}

/**
 * `commit`'s row: its number, which a hover turns into its Reviewed box, and its title, which opens
 * it. The open commit's shows its whole title, over how much it changes.
 */
function rowOf(
  doc: Document,
  { sha, title, isMerge }: PrCommit,
  number: number,
  actions: Pick<ChaptersActions, "open" | "review">,
): Row {
  const figure = el(doc, "span", "gh-prism-stack-number tw:tabular-nums", String(number));
  // A merge brings in no work of its own to review.
  const tick = isMerge
    ? el(doc, "span", "gh-prism-stack-tick", figure)
    : el(doc, "button", "gh-prism-stack-tick", figure, reviewBox(doc));
  if (tick instanceof HTMLButtonElement) {
    tick.type = "button";
    tick.setAttribute("aria-label", `Reviewed, commit ${number}`);
    tick.addEventListener("click", () => actions.review(sha, !shown.reviewed));
  }

  const size = el(doc, "span", "gh-prism-stack-size");
  const opener = el(
    doc,
    "button",
    "gh-prism-stack-open",
    el(doc, "span", "gh-prism-stack-title", ...codeSpans(doc, descriptionOf(title))),
  );
  opener.type = "button";
  opener.title = title;
  opener.addEventListener("click", () => actions.open(sha));
  const root = el(doc, "div", "gh-prism-stack-row", tick, opener);

  let shown: Partial<RowState> = {};
  const update = (state: RowState) => {
    if (state.reviewed !== shown.reviewed) {
      if (!isMerge) tick.setAttribute("aria-pressed", String(state.reviewed));
      figure.replaceChildren(state.reviewed ? icon(doc, CHECK_ICON, {}) : String(number));
    }
    if (state.open) opener.setAttribute("aria-current", "step");
    else opener.removeAttribute("aria-current");
    if (state.open !== shown.open || state.size !== shown.size) {
      size.replaceChildren(...(state.size ? sizeOf(doc, state.size) : []));
      if (state.open && state.size) opener.append(size);
      else size.remove();
    }
    root.toggleAttribute("data-open", state.open);
    root.toggleAttribute("data-reviewed", state.reviewed);
    shown = state;
  };
  return { root, update };
}

function foldButton(
  doc: Document,
  words: string,
  { unfolded, toggle }: { unfolded: boolean; toggle: () => void },
): HTMLButtonElement {
  const button = el(
    doc,
    "button",
    "gh-prism-stack-fold",
    icon(doc, CHEVRON_RIGHT_ICON, {}),
    unfolded ? "Show fewer" : words,
  );
  button.type = "button";
  button.setAttribute("aria-expanded", String(unfolded));
  button.addEventListener("click", toggle);
  return button;
}

const SLIDE: KeyframeAnimationOptions = {
  duration: 240,
  easing: "cubic-bezier(0.16, 1, 0.3, 1)",
};

/**
 * Remembers where each row of `lists` is, and returns what slides them from there to where they are
 * then: within its list a row glides, and one that has changed lists, or is new, fades in.
 */
function slides(lists: readonly HTMLElement[]): (() => void) | undefined {
  const win = lists[0]?.ownerDocument.defaultView;
  if (!win || win.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
  const placesOf = () =>
    new Map(
      lists.flatMap((list) =>
        [...list.children].map((row) => [row, { list, top: row.getBoundingClientRect().top }]),
      ),
    );
  const before = placesOf();

  return () => {
    for (const [row, { list, top }] of placesOf()) {
      const was = before.get(row);
      if (was?.list !== list) row.animate({ opacity: [0, 1] }, SLIDE);
      else if (Math.abs(was.top - top) > 1)
        row.animate({ transform: [`translateY(${was.top - top}px)`, "none"] }, SLIDE);
    }
  };
}

/**
 * Keeps `above` and `below` pinned to the ends of what shows of the pane `nav` scrolls in, until
 * `signal` aborts. A long pane is as tall as the window, so until the page has scrolled past the
 * pull request's header it runs past the window's edge; a short one stops wherever `nav` does, so
 * `nav` takes all the room down to that edge. The measures reach the styles, and the trees'
 * scrolling, as custom properties on `nav`.
 */
function pinToWindow(
  nav: HTMLElement,
  signal: AbortSignal,
  { above, below }: { above: HTMLElement; below: HTMLElement },
): { measure(): void } {
  const doc = nav.ownerDocument;
  const win = doc.defaultView;
  const written = new Map<string, string>();
  const write = (name: string, value: number) => {
    const text = `${Math.round(value)}px`;
    if (written.get(name) === text) return;
    written.set(name, text);
    nav.style.setProperty(name, text);
  };

  const measure = () => {
    const pane = nav.parentElement?.getBoundingClientRect();
    if (!pane || !win) return;
    const overhang = Math.max(0, pane.bottom - win.innerHeight);
    // At most a window's: a pane that scrolls with its page would otherwise grow as it goes.
    const room = Math.max(0, win.innerHeight - Math.max(0, pane.top));
    // Read before the first write, which would have each read lay the page out anew. A room that
    // changes a list's height has `resized` measure again.
    const [top, bottom] = [above.offsetHeight, below.offsetHeight];

    write("--gh-prism-stack-overhang", overhang);
    write("--gh-prism-stack-room", room);
    write("--gh-prism-list-inset-top", top);
    write("--gh-prism-list-inset-bottom", bottom + overhang);
  };

  doc.addEventListener("scroll", (event) => event.target === doc && measure(), {
    passive: true,
    signal,
  });
  win?.addEventListener("resize", measure, { signal });
  const resized = new ResizeObserver(measure);
  for (const part of [nav, above, below]) resized.observe(part);
  signal.addEventListener("abort", () => {
    resized.disconnect();
    for (const name of written.keys()) nav.style.removeProperty(name);
    if (!nav.getAttribute("style")) nav.removeAttribute("style");
  });
  return { measure };
}
