import { afterEach, beforeEach, vi } from "vitest";
import { hashLanding } from "../../entrypoints/content/diffs/reveal";
import type { StructuralMode } from "../../entrypoints/content/diffs/structural-mode";
import { visitViewed } from "../../entrypoints/content/diffs/viewed";
import { findFilesPage } from "../../entrypoints/content/files-page";
import type { DiffstatOptions } from "../../entrypoints/content/header/diffstat-view";
import type { LiveSetting } from "../../entrypoints/content/live-settings";
import { type SidebarOptions, showVisit } from "../../entrypoints/content/visit/land";
import type { PendingOwnership, PrCodeOwners, PrReviewer } from "../../utils/github/code-owners";
import type { IntentResult, PendingIntent } from "../../utils/intent/read";
import { byId, loadFixture } from "./files-page";
import { landedWith } from "./intent";

type VisitOptions = Parameters<typeof showVisit>[2];

/** A setting that is on and never turns off. */
export const alwaysOn: LiveSetting = {
  on: true,
  whileOn: new AbortController().signal,
  onTurnOn: () => {},
};

/** The sections view, or `null` while none is mounted. */
export const view = () => document.querySelector<HTMLElement>(".gh-prism-sections");
/** The sections view's progress bar, or `null` once intent has landed. */
export const progressBar = () => view()?.querySelector<HTMLElement>('[role="progressbar"]') ?? null;

/** The keys of the sections the sidebar lists, in its order. */
export const sectionKeys = () =>
  [...document.querySelectorAll<HTMLElement>(".gh-prism-section")].map(
    (section) => section.dataset.section,
  );

/** The tree host in `section`'s sidebar section; throws when there is none. */
export function treeHost(section: string): HTMLElement {
  const host = document.querySelector<HTMLElement>(
    `.gh-prism-section[data-section="${section}"] .gh-prism-tree`,
  );
  if (!host) throw new Error(`no tree in ${section}`);
  return host;
}

/** The rendered rows, directories and files, of `section`'s tree. */
export const rowsIn = (section: string) => [
  ...(treeHost(section).shadowRoot?.querySelectorAll<HTMLElement>('[data-type="item"]') ?? []),
];

/** The paths of the file rows `section`'s tree renders, in order. */
export const filesIn = (section: string) =>
  rowsIn(section)
    .filter((row) => row.dataset.itemType === "file")
    .map((row) => row.dataset.itemPath);

/** Adds a native row for `path` after `after`'s row, as GitHub does when a file joins the PR. */
export function addNativeFile(path: string, after: string): void {
  const native = byId(after).cloneNode(true);
  if (!(native instanceof HTMLElement)) throw new Error("clone is not an element");
  native.id = path;
  byId(after).after(native);
}

/**
 * Advances fake timers past the observers' 50 ms debounce. The async advance runs the
 * MutationObserver's pending microtask first.
 */
export const afterDebounce = () => vi.advanceTimersByTimeAsync(100);

/** Code owners and PR reviewers read as given, until `until` aborts. */
export const pendingOwnersOf = (
  codeOwners: Promise<PrCodeOwners | undefined>,
  prReviewers: Promise<readonly PrReviewer[] | undefined> = Promise.resolve(undefined),
  until: AbortSignal = new AbortController().signal,
): PendingOwnership => ({ codeOwners, prReviewers, until });

/** Mounts a landed visit on the loaded fixture before each test, and aborts it after. */
export function mountsVisit() {
  let controller = new AbortController();
  let visit = new AbortController();
  let render = () => {};
  let startStructural: (mode: StructuralMode) => void = () => {};

  /**
   * Replaces the mounted visit with one that waits on `intent`, in a tab whose header counter
   * holds `diffstat`'s choice and saves through it, showing `owners` and narrowed by them to
   * `owner` if given, reading teams' members through `teamMembers`, offering `filter`'s actions in
   * its dialogs.
   */
  const remountWith = (
    intent: PendingIntent = () => landedWith(),
    diffstat: DiffstatOptions = {
      choice: { view: "breakout" },
      save: () => {},
      setting: alwaysOn,
    },
    {
      owner,
      owners,
      teamMembers = async () => undefined,
      filter,
      structural,
      onboarding,
    }: Pick<VisitOptions, "owner" | "owners" | "filter" | "structural"> &
      Pick<SidebarOptions, "onboarding"> &
      Partial<Pick<VisitOptions, "teamMembers">> = {},
  ): ((mode: StructuralMode) => void) => {
    controller.abort();
    visit.abort();
    visit = new AbortController();
    const viewed = visitViewed(undefined);
    const landHash = hashLanding(document, visit.signal);
    render = () => {
      controller = new AbortController();
      const page = findFilesPage(document);
      if (!page) throw new Error("fixture lacks the Files changed markup");
      const visited = showVisit(page, controller.signal, {
        intent,
        diffstat,
        viewed,
        owner,
        owners,
        teamMembers,
        teamAvatar: async () => undefined,
        teamRoster: async () => undefined,
        filter,
        structural,
        landHash,
      });
      startStructural = visited.startStructural;
      visited.showSidebar(controller.signal, { onboarding });
      if (owners) visited.showOwners(controller.signal, owners);
    };
    render();
    return (mode) => startStructural(mode);
  };

  /**
   * Ends the mounted page and mounts the next on the same visit, as the watcher does when GitHub
   * replaces the markup; swap the markup first when the test needs it.
   */
  const rerender = () => {
    controller.abort();
    render();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    loadFixture();
    remountWith();
  });

  const abort = () => {
    controller.abort();
    visit.abort();
  };

  afterEach(() => {
    abort();
    // Preact schedules its after-paint flush only onto an empty queue, so one flush the clock
    // drops leaves every later tree queued, and alive, for the rest of the file.
    vi.runAllTimers();
    vi.useRealTimers();
  });

  return {
    remountWith,
    /** Mounts the visit on an intent that settles as `result`, and lets it render. */
    landed: async (result: IntentResult): Promise<void> => {
      remountWith(() => Promise.resolve(result));
      await afterDebounce();
    },
    rerender,
    abort,
  };
}

/** The stylesheets in the document whose rules select `className`. */
export const sheetsStyling = (className: string) =>
  [...document.querySelectorAll("style")].filter((style) =>
    style.textContent?.includes(`.${className}`),
  );
