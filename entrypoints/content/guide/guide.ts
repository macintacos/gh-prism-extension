/**
 * Commit guide: a pull request's Files changed read one commit at a time, oldest first, as the
 * tour its commit messages already write. Each commit's diffs are GitHub's own page for that
 * commit, so its diffs, comments, and review work as they do anywhere, and only one commit's
 * diffs are ever on the page.
 *
 * This module decides whether the guide shows on a visit, and what the page lands while it does.
 * `tour.ts` follows the reader through the commits on a page, `chapters.ts` draws them around the
 * diffs and `stack.ts` around the sidebar's files, `trip.ts` moves between them through GitHub's
 * router, `commit-reader.ts` reads the intent of the one it moves to, and `review.ts` keeps what is
 * reviewed above any one page.
 */

import { type FilesRoute, filtersByOwner, readFilesRoute } from "@/utils/github/files-route";
import { type PrRef, prKeyOf } from "@/utils/github/pr-ref";
import type { PendingIntent } from "@/utils/intent/read";
import { once } from "@/utils/once";
import { untilUserActs } from "../diffs/reveal";
import type { FilesPage } from "../files-page";
import { pressGuard } from "../ui/press-guard";
import { showDiffsComing } from "./chapters";
import { type CommitReader, commitReader, type ReadIntent } from "./commit-reader";
import { type GuideIntroOptions, guideIntro, settleIntro } from "./intro";
import { type CommitReview, commitReview, type ReviewSources } from "./review";
import {
  type GuideFailure,
  type GuideToolbar,
  showGuideFailure,
  showGuideToolbar,
  type ToolbarPart,
} from "./toolbar";
import { showTour, type Tour } from "./tour";
import { goesOn, isAt, type Trip, type Trips, trips } from "./trip";

/** Whether the guide is on. One per tab, so it stays as the reader left it from page to page. */
export interface GuideChoice {
  on: boolean;
}

export interface GuideOptions {
  readonly choice: GuideChoice;
  /** Remembers a press of the guide's button. */
  readonly save: (on: boolean) => void;
  readonly intro: GuideIntroOptions;
  readonly sources: ReviewSources;
  readonly read: ReadIntent;
  /** Runs a task once an intent's sections have drawn and the browser is idle. */
  readonly afterLanding: (intent: PendingIntent, task: () => void) => void;
  /** Whether GitHub's router takes link clicks, once it does or has had its time to. */
  readonly routerReady: (doc: Document) => Promise<boolean>;
  /** The tab's. */
  readonly signal: AbortSignal;
}

/** The tab's guide, with one review per pull request. */
export interface CommitGuide {
  /**
   * The guide on one visit to `route`; `undefined` outside a pull request. `unguided` is the
   * visit's intent without the guide, read at the first call and shared after.
   */
  visit(
    route: FilesRoute,
    visit: AbortSignal,
    unguided: () => PendingIntent,
  ): GuideVisit | undefined;
}

export interface GuideVisit {
  /**
   * Draws the guide on one page of the visit, or its button alone while it doesn't show, until
   * `signal` aborts, and answers what the page is to land. `restart` mounts the page again, once
   * the guide starts or stops showing on it.
   */
  show(page: FilesPage, signal: AbortSignal, restart: () => void): ShownGuide;
}

/** What a page shows of the guide. */
export interface ShownGuide {
  readonly on: boolean;
  /** Whether the page is on its way to another, and shows what its URL may no longer name. */
  readonly leaving: boolean;
  /** What the page lands; pending for as long as it is `leaving`. */
  readonly intent: PendingIntent;
  /** Lists the commits in the page's sidebar, while the guide is `on`. */
  readonly commitsIn?: Tour["commitsIn"];
}

const NEVER: PendingIntent = () => new Promise(() => {});

export function commitGuide(win: Window, options: GuideOptions): CommitGuide {
  const reviews = new Map<string, CommitReview>();
  const travel = trips(win, options);
  const commitReads = commitReader(options.read);
  const shownFor = new WeakMap<Element, FilesRoute>();
  const toolbarFocus: ToolbarFocus = { on: undefined };
  let wentBackTo: string | undefined;
  win.addEventListener("popstate", () => (wentBackTo = win.location.href), {
    signal: options.signal,
  });

  const reviewOf = (pr: PrRef): CommitReview => {
    const key = prKeyOf(pr);
    const review = reviews.get(key) ?? commitReview(pr, options.sources);
    reviews.set(key, review);
    return review;
  };

  return {
    visit(route, visit, unguided) {
      if (route.diff.kind !== "pr") return undefined;
      const pr = route.diff;
      const wentBack = wentBackTo === win.location.href;
      wentBackTo = undefined;
      return visitGuide(win, visit, {
        ...options,
        unguided,
        route,
        pr,
        travel,
        commitReads,
        shownFor,
        toolbarFocus,
        wentBack,
        review: reviewOf(pr),
      });
    },
  };
}

/**
 * The control of the guide's toolbar that had focus when the reader turned the guide on or off,
 * until they move it. One per tab, since that can replace the toolbar more than once.
 */
interface ToolbarFocus {
  on: ToolbarPart | undefined;
}

interface VisitOptions extends GuideOptions {
  readonly unguided: () => PendingIntent;
  readonly route: FilesRoute;
  readonly pr: PrRef;
  readonly travel: Trips;
  readonly commitReads: CommitReader;
  readonly review: CommitReview;
  /** What the URL named when each page's diffs were first shown, by their element. */
  readonly shownFor: WeakMap<Element, FilesRoute>;
  readonly toolbarFocus: ToolbarFocus;
  /** Whether the visit came through the browser's Back or Forward. */
  readonly wentBack: boolean;
}

function visitGuide(win: Window, visit: AbortSignal, options: VisitOptions): GuideVisit {
  const { route, pr, travel, commitReads, review, shownFor, toolbarFocus, wentBack } = options;
  const { choice, save, afterLanding, intro } = options;
  const { commit } = route;
  // A link to a file, a comment, or one owner's files asks for that, not for a tour.
  const opensAll =
    !route.commitFiltered && !win.location.hash && !filtersByOwner(win.location.search);
  let showing = choice.on && !review.paused && (commit !== undefined || opensAll);
  let failure: GuideFailure | undefined;

  const { pathname: visitPathname } = win.location;
  if (travel.current && !goesOn(travel.current, { pathname: visitPathname, wentBack }))
    travel.end();
  if (travel.current) travel.current.awaitsVisit = false;
  if (!travel.current) toolbarFocus.on = undefined;
  // Set once per visit, so a page GitHub re-renders keeps what the reader opened or shut since.
  if (!travel.current) review.setOpen(commit);

  const hrefOf = (sha: string | undefined) =>
    `${win.location.origin}/${pr.owner}/${pr.repo}/pull/${pr.number}/changes` +
    `${sha ? `/${sha}` : ""}${win.location.search}`;
  const guard = pressGuard(win.document, visit);
  const intents = visitIntents(visit, options);
  // Read ahead of the visit's first page, which GitHub can take a while to render, and before
  // `arrive` ends the trip, which stops a read not yet taken over.
  if (!showing) options.unguided();
  else (intents.commit ?? intents.changes)();

  /** Whether `page`'s diffs are those of the commit `to`, or of every change without one. */
  const hasDiffsOf = (page: FilesPage, to: string | undefined) =>
    isAt(shownFor.get(page.diffs), to);
  /**
   * Goes to the commit `to`, or to every change, unless `page` shows it and is at its URL, or a trip
   * there is under way.
   */
  const go = (page: FilesPage, to: string | undefined, lands = false) => {
    if (travel.current && travel.current.to === to) return;
    const isHere = isAt(route, to) && isAt(readFilesRoute(win.location.pathname), to);
    if (isHere && hasDiffsOf(page, to)) return travel.turnBack();

    const awaitsVisit = win.location.pathname !== visitPathname;
    const { over } = travel.setOut({
      to,
      href: hrefOf(to),
      from: page.diffs,
      lands,
      awaitsVisit,
    });
    // The visit already reads its own commit.
    if (to && !isAt(route, to)) commitReads.startAhead(pr, to, over);
  };
  /** While the guide shows, joins a trip under way when `page` still shows another URL's diffs. */
  const joinTrip = (page: FilesPage) => {
    const firstRoute = shownFor.get(page.diffs);
    if (!firstRoute) shownFor.set(page.diffs, route);
    else if (showing && firstRoute.commit !== commit && !travel.current)
      travel.join({ to: commit, href: win.location.href, from: page.diffs, lands: true });
  };
  /**
   * Ends a trip GitHub has brought to this page. Another page's diffs set it out again, once, while
   * the URL is still where it set out.
   */
  const arrive = (page: FilesPage): Trip | undefined => {
    const trip = travel.current;
    if (!trip) return undefined;
    const isDestination = isAt(route, trip.to);
    if (trip.from === page.diffs && !(isDestination && hasDiffsOf(page, trip.to))) return undefined;

    if (!isDestination && !trip.retried && win.location.pathname === trip.at) {
      travel.retry(page.diffs);
      return undefined;
    }
    travel.end();
    if (isDestination) return trip;
    review.setOpen(commit);
    return undefined;
  };

  return {
    show(page, signal, restart) {
      joinTrip(page);
      const arrived = arrive(page);
      const on = showing;

      const turn = (next: boolean) => {
        choice.on = next;
        save(next);
      };
      const enter = (focus = toolbar.focused()) => {
        turn(true);
        settleIntro(intro);
        review.resume();
        showing = true;
        failure = undefined;
        toolbarFocus.on = focus;
        // Turned off a moment ago, the guide may be leaving for every change.
        if (commit && travel.current) go(page, commit);
        review.setOpen(commit);
        restart();
      };
      const leave = () => {
        showing = false;
        toolbarFocus.on = toolbar.focused();
        go(page, undefined);
        restart();
      };
      const turnOff = () => {
        turn(false);
        leave();
      };
      const about = guideIntro(win.document, signal, {
        ...intro,
        guiding: on,
        start: () => enter(),
      });
      const toolbar = showGuideToolbar(page, signal, {
        press: () => (on ? turnOff() : enter()),
        about,
        guard,
      });
      toolbar.update({ on });
      keepToolbarFocus(win, toolbar, signal, { focus: toolbarFocus, arrived });

      if (!on && travel.current) {
        showDiffsComing(page, signal);
        return { on, leaving: true, intent: NEVER };
      }
      if (!on) {
        if (failure) showGuideFailure(page, signal, { failure, retry: () => enter("button") });
        return { on, leaving: false, intent: options.unguided() };
      }

      const { commitsIn } = showTour(win, page, signal, {
        commit,
        pr,
        travel,
        review,
        toolbar,
        arrived,
        startsShut: wentBack,
        go: (sha, lands) => go(page, sha, lands),
        seeAll() {
          review.pause();
          leave();
        },
        giveUp(why) {
          failure = why;
          showing = false;
          restart();
        },
      });
      if (travel.current) return { on, leaving: true, intent: NEVER, commitsIn };
      if (!intents.commit) return { on, leaving: false, intent: intents.changes(), commitsIn };

      const intent = intents.commit();
      afterLanding(intent, () => !visit.aborted && review.readSizes());
      return { on, leaving: false, intent, commitsIn };
    },
  };
}

/** What the guide's pages of one visit can land, each read at the first call and shared after. */
interface VisitIntents {
  /** Every change's, read only once the page is sure to stay on them, with no commit to go to. */
  readonly changes: () => PendingIntent;
  /** The URL's one commit's own, when it names one: a pull request narrowed to it reads none. */
  readonly commit: (() => PendingIntent) | undefined;
}

function visitIntents(
  visit: AbortSignal,
  { route, pr, review, wentBack, commitReads, unguided }: VisitOptions,
): VisitIntents {
  const { commit } = route;
  return {
    changes: once(() => {
      if (wentBack) return unguided();
      const leaves = review.read().then((known) => known && review.next() !== undefined);
      return async (onProgress) => ((await leaves) ? NEVER : unguided())(onProgress);
    }),
    commit: commit === undefined ? undefined : once(() => commitReads.read(pr, commit, visit)),
  };
}

// GitHub focuses its title soon after it swaps a page's diffs in.
const FOCUS_HOLD_MS = 1500;

/**
 * Gives a page's new toolbar the focus the last one held, unless `arrived` takes it to the open
 * commit's row, and forgets it once the reader focuses anything else, until `signal` aborts.
 */
function keepToolbarFocus(
  win: Window,
  toolbar: GuideToolbar,
  signal: AbortSignal,
  { focus, arrived }: { focus: ToolbarFocus; arrived: Trip | undefined },
): void {
  const doc = win.document;
  const part = focus.on;
  if (arrived) focus.on = undefined;
  if (part && !arrived?.lands) {
    toolbar.focus(part);
    if (arrived)
      doc.addEventListener("focusin", () => toolbar.focus(part), {
        signal: untilUserActs(win, FOCUS_HOLD_MS, signal),
      });
  }

  doc.addEventListener(
    "focusin",
    () => {
      if (!toolbar.focused()) focus.on = undefined;
    },
    { signal },
  );
}
