/**
 * Follows the page from one commit's diffs to another's, through GitHub's own router, which loads
 * them without a reload. GitHub changes the URL and swaps the diffs in at its own pace, sometimes
 * the URL well before the diffs, so a trip counts as made only once the diffs it set out from are
 * gone, or the URL names what they show again. It is over early once the reader goes elsewhere.
 */

import { type FilesRoute, readFilesRoute } from "@/utils/github/files-route";
import { prKeyOf, shaNames } from "@/utils/github/pr-ref";
import { followLink } from "../ui/follow-link";

/** Where a trip goes, and what it leaves. */
export interface TripPlan {
  /** The full SHA of the commit it goes to, or `undefined` for the pull request's every change. */
  readonly to: string | undefined;
  readonly href: string;
  /** The diffs it set out from. */
  readonly from: Element;
  /** Whether arriving brings the open commit's row to the top. */
  readonly lands?: boolean;
  /** Whether the visit to the URL it sets out at has yet to start; no longer once any visit does. */
  awaitsVisit?: boolean;
}

/** A trip under way. */
export interface Trip extends TripPlan {
  /** The pathname it set out at; for one it joined, the one it goes to. */
  readonly at: string;
  /** Whether it set out again after GitHub brought another page. */
  readonly retried?: boolean;
  /** Aborts once it ends, wherever that is. */
  readonly over: AbortSignal;
}

/** Whether `route` is the page of the commit `to`, a full SHA, or of every change without one. */
export const isAt = (route: FilesRoute | undefined, to: string | undefined): boolean =>
  to ? shaNames(route?.commit, to) : route !== undefined && !route.commitFiltered;

/**
 * Whether `trip` goes on once the tab starts a visit to `pathname`. Any page but its own is a move
 * of the reader's, even the one it set out at, unless the trip still awaits that page's visit: one
 * starts only with GitHub's swap of the diffs, which can come well after the URL changes.
 */
export const goesOn = (
  trip: Pick<Trip, "to" | "href" | "at" | "awaitsVisit">,
  { pathname, wentBack }: { pathname: string; wentBack: boolean },
): boolean => {
  if (wentBack || !isInPr(trip, pathname)) return false;
  const isLateVisit = trip.awaitsVisit === true && pathname === trip.at;
  return isLateVisit || isAt(readFilesRoute(pathname), trip.to);
};

/** Whether `pathname` is Files changed of the pull request `trip` stays in. */
function isInPr({ href }: Pick<Trip, "href">, pathname: string): boolean {
  const pr = prOf(pathname);
  return pr !== undefined && pr === prOf(new URL(href).pathname);
}

function prOf(pathname: string): string | undefined {
  const diff = readFilesRoute(pathname)?.diff;
  return diff?.kind === "pr" ? prKeyOf(diff) : undefined;
}

/** The tab's one trip at a time. */
export interface Trips {
  readonly current: Trip | undefined;
  /** Sets out, in place of any trip under way. */
  setOut(plan: TripPlan): Trip;
  /** Sets the trip under way out again, from the diffs `from`, without ending it. */
  retry(from: Element): void;
  /** Waits out a trip GitHub's own controls, or the browser's, have already set out on. */
  join(plan: TripPlan): void;
  /** Ends the trip under way where the URL already is, having GitHub drop its move elsewhere. */
  turnBack(): void;
  end(): void;
}

// Long past GitHub's slowest swap seen, about three seconds.
const ARRIVAL_LIMIT_MS = 12_000;

/**
 * Trips in `win` until `signal` aborts; one GitHub's router can't make loads its page outright. One
 * ends as soon as the tab leaves its pull request's Files changed.
 */
export function trips(
  win: Window,
  {
    routerReady,
    signal,
  }: { routerReady: (doc: Document) => Promise<boolean>; signal: AbortSignal },
): Trips {
  let current: Trip | undefined;
  let ending = new AbortController();
  let linkFollowed = false;
  let timer: number | undefined;

  const end = () => {
    win.clearTimeout(timer);
    current = undefined;
    linkFollowed = false;
    ending.abort();
  };
  const endIfLeft = () => {
    if (current && !isInPr(current, win.location.pathname)) end();
  };
  /** Whether `trip` is still under way, and not since retried, for work that waited. */
  const isUnderWay = (trip: Trip) => {
    endIfLeft();
    return current === trip;
  };
  const waitOut = (trip: Trip) => {
    win.clearTimeout(timer);
    current = trip;
    timer = win.setTimeout(() => {
      if (isUnderWay(trip)) win.location.assign(trip.href);
    }, ARRIVAL_LIMIT_MS);
  };
  const join = (plan: TripPlan): Trip => {
    end();
    ending = new AbortController();
    const trip = { ...plan, at: win.location.pathname, over: ending.signal };
    waitOut(trip);
    return trip;
  };
  const follow = (trip: Trip) => {
    linkFollowed = false;
    void routerReady(win.document).then((ready) => {
      if (!isUnderWay(trip)) return;
      linkFollowed = ready;
      if (ready) followLink(win.document, trip.href);
      else win.location.assign(trip.href);
    });
  };

  win.document.addEventListener("soft-nav:end", endIfLeft, { signal });
  win.addEventListener("popstate", endIfLeft, { signal });
  signal.addEventListener("abort", end, { once: true });

  return {
    get current() {
      return current;
    },
    setOut(plan) {
      const trip = join(plan);
      follow(trip);
      return trip;
    },
    retry(from) {
      if (!current) return;
      const trip = { ...current, from, at: win.location.pathname, retried: true };
      waitOut(trip);
      follow(trip);
    },
    join,
    turnBack() {
      const isPending = linkFollowed;
      end();
      if (isPending) followLink(win.document, win.location.pathname + win.location.search);
    },
    end,
  };
}
