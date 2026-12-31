/**
 * Follows the reader through a pull request's commits on one page: opens, shuts, and marks them,
 * by click or by key, and keeps the open one's row where the reader left it while GitHub swaps the
 * diffs in.
 */

import { isSettled } from "@/utils/commit-guide";
import { type PrRef, shaNames } from "@/utils/github/pr-ref";
import { untilUserActs } from "../diffs/reveal";
import type { FilesPage } from "../files-page";
import { shiftKeyOf } from "../ui/toggle-keys";
import { type Chapters, type ChaptersActions, showChapters } from "./chapters";
import type { CommitReview } from "./review";
import { type Stack, showStack } from "./stack";
import type { GuideFailure, GuideToolbar } from "./toolbar";
import type { Trip, Trips } from "./trip";

export interface TourOptions {
  /** The commit whose diffs the page shows, by a full or abbreviated SHA; none on every change's. */
  readonly commit: string | undefined;
  readonly pr: PrRef;
  readonly travel: Trips;
  readonly review: CommitReview;
  readonly toolbar: GuideToolbar;
  /** The trip that ended on this page. */
  readonly arrived: Trip | undefined;
  /** Whether to list every change's commits shut, rather than go to the first to review. */
  readonly startsShut: boolean;
  /** Goes to the commit `sha`, unless the page shows it already; `lands` as a trip's does. */
  readonly go: (sha: string, lands: boolean) => void;
  readonly seeAll: () => void;
  /** Leaves the page as GitHub's, for the reason given. */
  readonly giveUp: (why: GuideFailure) => void;
}

export interface Tour {
  /** Lists the commits in `nav`, a sidebar's sections, until `until` aborts. */
  commitsIn(nav: HTMLElement, until: AbortSignal): void;
}

/** Shows the commits on `page` until `signal` aborts, going to the first to review from every change's. */
export function showTour(
  win: Window,
  page: FilesPage,
  signal: AbortSignal,
  { commit, pr, travel, review, toolbar, arrived, startsShut, go, seeAll, giveUp }: TourOptions,
): Tour {
  const open = (sha: string, lands: boolean) => {
    // Before the rows are drawn, which show placeholders while a trip is under way.
    go(sha, lands);
    review.setOpen(sha);
    if (!lands) return;
    landOpenRow(win, chapters);
    chapters.focusOpen();
  };
  const shut = () => {
    const row = chapters.openRow();
    const top = row?.getBoundingClientRect().top ?? 0;
    review.setOpen(undefined);
    // The row stays under the pointer while the diffs below it go.
    if (row) win.scrollBy({ top: row.getBoundingClientRect().top - top, behavior: "instant" });
  };
  const goOnFrom = (sha: string) => {
    const next = review.next(sha);
    if (next) open(next, true);
    else shut();
  };

  const actions: ChaptersActions = {
    open: (sha) => (sha ? open(sha, true) : shut()),
    review(sha, reviewed) {
      const isOpen = sha === review.open;
      if (isOpen && travel.current) return;
      review.mark(sha, reviewed);
      if (reviewed && isOpen) goOnFrom(sha);
    },
    goOn() {
      const sha = review.open;
      // On the way to a commit, the reader hasn't seen its diffs yet.
      if (!sha || travel.current) return;
      const commit = review.find(sha);
      if (commit && !isSettled(commit, review.reviewed)) review.mark(sha, true);
      goOnFrom(sha);
    },
    seeAll,
  };
  const chapters = showChapters(page, signal, { pr, actions, now: new Date() });
  const stacks = new Set<Stack>();
  const draw = () => {
    const { commits, truncated, sizes, reviewed, open } = review;
    if (!commits) return;
    toolbar.update({ on: true, progress: review.progress() });
    const diffs = travel.current || !shaNames(commit, open) ? "coming" : "shown";
    const next = review.next(open);
    for (const list of [chapters, ...stacks])
      list.draw({ commits, truncated, sizes, reviewed, open, next, diffs });
  };

  review.follow(draw, signal);
  draw();
  const trip = arrived ?? travel.current;
  if (trip) keepPlaceholders(win.document.documentElement, signal);
  if (trip?.lands) holdOpenRow(win, chapters, signal);
  followKeys(win.document, signal, {
    goOn: actions.goOn,
    step(by) {
      const sha = stepped(review, by);
      if (sha) open(sha, true);
    },
  });

  void review.read(commit).then((known) => {
    if (signal.aborted || travel.current) return;
    if (!known) return giveUp("unread");
    if (commit && !review.find(commit)) return giveUp("unlisted");

    const first = commit || review.open || startsShut ? undefined : review.next();
    if (first) review.setOpen(first);
    // The reader has only just come to the page, so it moves only when the commit is out of sight.
    const lands = !arrived && chapters.openTop() > win.innerHeight / 2;
    if (first) open(first, lands);
    else if (lands) landOpenRow(win, chapters);
  });

  return {
    commitsIn(nav, until) {
      const stack = showStack(nav, until, actions);
      stacks.add(stack);
      until.addEventListener("abort", () => stacks.delete(stack));
      draw();
    },
  };
}

/** The commit `by` rows from the open one, or the next to review when none is open. */
function stepped({ commits = [], open, next }: CommitReview, by: 1 | -1): string | undefined {
  if (!open) return by === 1 ? (next() ?? commits[0]?.sha) : undefined;
  return commits[commits.findIndex(({ sha }) => sha === open) + by]?.sha;
}

/** Shift+R goes on, marking the open commit; Shift+J and Shift+K open the next and previous. */
function followKeys(
  doc: Document,
  signal: AbortSignal,
  { goOn, step }: { goOn: () => void; step: (by: 1 | -1) => void },
): void {
  const keyActions: ReadonlyMap<string, () => void> = new Map([
    ["R", goOn],
    ["J", () => step(1)],
    ["K", () => step(-1)],
  ]);
  doc.addEventListener(
    "keydown",
    (event) => {
      const keyAction = keyActions.get(shiftKeyOf(event) ?? "");
      if (!keyAction) return;
      // A dialog covers the commits.
      if (event.target instanceof Element && event.target.closest("dialog")) return;
      event.preventDefault();
      event.stopPropagation();
      keyAction();
    },
    { capture: true, signal },
  );
}

/** Has the page's placeholders follow the last page's at once, rather than fade in anew. */
function keepPlaceholders(root: HTMLElement, signal: AbortSignal): void {
  root.setAttribute("data-gh-prism-guide-arrived", "");
  signal.addEventListener("abort", () => root.removeAttribute("data-gh-prism-guide-arrived"));
}

/** Scrolls the open commit's row up, or down, to where it sticks under GitHub's toolbar. */
function landOpenRow(win: Window, chapters: Chapters): void {
  const row = chapters.openRow();
  if (!row) return;
  const by = chapters.openTop() - (Number.parseFloat(win.getComputedStyle(row).top) || 0);
  if (Math.abs(by) >= 1) win.scrollBy({ top: by, behavior: "instant" });
}

// GitHub scrolls to the top, and focuses its title, soon after it swaps a page's diffs in.
const HOLD_MS = 1500;

/** Holds the open commit's row where it sticks, and focused, against GitHub until the user acts. */
function holdOpenRow(win: Window, chapters: Chapters, signal: AbortSignal): void {
  const held = untilUserActs(win, HOLD_MS, signal);
  const land = () => landOpenRow(win, chapters);
  win.addEventListener("scroll", land, { passive: true, signal: held });
  win.document.addEventListener("focusin", chapters.focusOpen, { signal: held });
  land();
  chapters.focusOpen();
}
