/**
 * Lands intent on each page of a Files view visit, and the diffstat alone on each page of a header
 * tab's visit (`showHeaderTab`). Hands each step (pending, progress, landed, then
 * the sections) to every view in one order, and owns the only observers of the native tree and of
 * the narrow layout's overlay copy, re-listing the sections from whichever is shown after each
 * change to it. It reads intent once per page; the caller shares that read across a visit's pages
 * (`shareIntent`).
 */

import {
  ownerFilter,
  ownershipOf,
  type PrCodeOwners,
  type PrReviewer,
  type TeamAvatarOf,
  type TeamMembersOf,
} from "@/utils/github/code-owners";
import type { TeamRosterOf } from "@/utils/github/team-roster";
import { type LandedSection, landingOf, sectionsOf } from "@/utils/intent/landing";
import type { IntentProgress, IntentResult, PendingIntent } from "@/utils/intent/read";
import { followFileKeys } from "../diffs/file-keys";
import { followOnScreen } from "../diffs/on-screen";
import { showDiffOrder } from "../diffs/order";
import { type StructuralMode, startableStructural } from "../diffs/structural-mode";
import { followViewed, type VisitViewed } from "../diffs/viewed";
import {
  anchorOf,
  type ChangedFile,
  type FilesPage,
  followOverlay,
  type Header,
  headerOf,
  type NativeTree,
  observeTree,
  readChangedFiles,
  reorderable,
} from "../files-page";
import { type DiffstatOptions, showDiffstat } from "../header/diffstat-view";
import { type OnboardingOptions, showOnboarding } from "../sidebar/onboarding";
import { showSections } from "../sidebar/sections-view";
import { type WhatsNew, whatsNewBlock } from "../sidebar/whats-new";
import type { OwnerFilter } from "../ui/owners-dialog";

/**
 * The native tree's files in the sections they land in: what the sidebar lists and the diffs
 * follow.
 */
export type FileSection = LandedSection<ChangedFile>;

/** Whether the changed file at a path stays in the sections. */
export type PathFilter = (path: string) => boolean;

/**
 * What a view draws as a page's intent lands. `land` calls every view's hook for a step before any
 * view's hook for the next. `startableSidebar` and `startableStructural` record these steps and
 * replay them to views mounted late; a new step needs a replay there too.
 */
export interface LandingView {
  /** Intent, or the filter `land` was given, is still pending: draw the pending state. */
  pending?(): void;
  /** How far the read has got: the latest progress right after `pending`, then each new one. */
  progress?(progress: IntentProgress): void;
  /** Intent landed as `result`. */
  landed?(result: IntentResult): void;
  /**
   * The native tree's files in their sections: right after landing, then after each change to the
   * tree. `hidden` holds the diff anchors of every file gh-prism's own filter has left out of the
   * sections on this page, including those whose rows have since left the tree.
   */
  sections?(sections: readonly FileSection[], hidden: ReadonlySet<string>): void;
  /**
   * The native tree the sections now list: the narrow layout's overlay while it is open, else the
   * page's own. Called before the re-list.
   */
  shownIn?(tree: NativeTree): void;
}

/**
 * Lands `intent` on `views`, then re-lists their sections after each change outside `ignore` to the
 * shown native tree, `page`'s or its overlay copy while open, until `signal` aborts. Each switch
 * between the two tells `views` through `shownIn` first. Reads `intent` once. A read that rejects
 * is logged and lands path-only, as `failed`. `keep`, when given, must not reject; it is part of
 * landing: the page stays pending until intent and `keep` have both settled, then lists only the
 * tree's files `keep` keeps; settling `undefined` keeps every file.
 */
export function land(
  page: FilesPage,
  intent: PendingIntent,
  views: readonly LandingView[],
  {
    signal,
    ignore,
    keep,
  }: {
    signal: AbortSignal;
    ignore?: Pick<Node, "contains">;
    keep?: Promise<PathFilter | undefined>;
  },
): void {
  let result: IntentResult | undefined;
  let filter: PathFilter | undefined;
  // A filter never changes once settled, so a file it drops stays dropped after its row is gone.
  const hidden = new Set<string>();
  let shown: NativeTree = page;
  const relist = () => {
    if (!result) return;
    const kept = partition(readChangedFiles(shown.sidebar), filter, hidden);
    const sections = sectionsOf(landingOf(result), kept);
    for (const view of views) view.sections?.(sections, hidden);
  };
  const settle = (landed: IntentResult, settled?: PathFilter) => {
    result = landed;
    filter = settled;
    for (const view of views) view.landed?.(landed);
    relist();
  };

  let earlyProgress: IntentProgress | undefined;
  let pending = false;
  const read = intent((progress) => {
    if (!pending) earlyProgress = progress;
    else for (const view of views) view.progress?.(progress);
  });

  if (read instanceof Promise || keep) {
    pending = true;
    for (const view of views) view.pending?.();
    if (earlyProgress) for (const view of views) view.progress?.(earlyProgress);
    void Promise.all([orFailed(Promise.resolve(read)), keep]).then(([landed, settled]) => {
      if (!signal.aborted) settle(landed, settled);
    });
  } else {
    settle(read);
  }

  observeTree(page.sidebar, relist, { signal, ignore });

  const showIn = (tree: NativeTree) => {
    shown = tree;
    for (const view of views) view.shownIn?.(tree);
    relist();
  };
  followOverlay(
    page,
    (overlay, closed) => {
      showIn(overlay);
      observeTree(overlay.sidebar, relist, { signal: closed, ignore });
      closed.addEventListener("abort", () => {
        // Teardown aborts closed too.
        if (!signal.aborted) showIn(page);
      });
    },
    { signal },
  );
}

/**
 * The `files` that `filter` keeps (all of them when it is `undefined`); adds the diff anchors of
 * the rest to `hidden`.
 */
function partition(
  files: readonly ChangedFile[],
  filter: PathFilter | undefined,
  hidden: Set<string>,
): ChangedFile[] {
  const kept: ChangedFile[] = [];
  for (const file of files) {
    if (!filter || filter(file.path)) kept.push(file);
    else {
      const anchor = anchorOf(file.link);
      if (anchor !== undefined) hidden.add(anchor);
    }
  }
  return kept;
}

/**
 * Mounts the diffstat on one page of a header tab's visit, standing in for `header`'s
 * lines-changed counter as `diffstat` says until `signal` aborts: while intent is pending, as
 * `showDiffstat` does then, and once it lands; a page dropped before then shows nothing more.
 */
export function showHeaderTab(
  header: Header,
  signal: AbortSignal,
  { intent, diffstat }: { intent: PendingIntent; diffstat: DiffstatOptions },
): void {
  const view = showDiffstat(header, { ...diffstat, signal });
  const read = intent(() => {});
  if (read instanceof Promise) view.pending();
  void orFailed(Promise.resolve(read)).then((landed) => {
    // An aborted signal never fires `abort` again, so the counter would never come down.
    if (!signal.aborted) view.landed(landed);
  });
}

/** `read`'s result, or a path-only `failed` one, logged, when it rejects. */
const orFailed = (read: Promise<IntentResult>): Promise<IntentResult> =>
  read.catch((error: unknown): IntentResult => {
    console.error("gh-prism: reading intent failed", error);
    return { ok: false, problem: "failed" };
  });

/** What a sidebar mounts with beyond its visit's readers. */
export interface SidebarOptions {
  /** Opens the sidebar with this release's block. */
  readonly whatsNew?: WhatsNew;
  /** Covers the sidebar's sections and holds the j/k keys until it lifts. */
  readonly onboarding?: OnboardingOptions;
}

/** A page's sidebar group that mounts nothing until shown; see `showVisit`'s `showSidebar`. */
type StartableSidebar = LandingView & {
  onScreen(paths: ReadonlySet<string>): void;
  viewed(paths: ReadonlySet<string>): void;
  /**
   * Whether `node` sits in the latest nav the sidebar mounted; `land` ignores the sidebar's own
   * changes.
   */
  contains(node: Node): boolean;
  /**
   * Mounts the group until `until` or the page's signal aborts, replaying the landing so far.
   * Ignored while a shown group is still live.
   */
  show(until: AbortSignal, options?: SidebarOptions): void;
};

/**
 * The sidebar group of one page, recording each landing step and forwarding it to the group shown
 * now, if any. A group torn down while intent is pending over a reorderable diff list lands the
 * hash, since no reveal will.
 */
function startableSidebar(
  page: FilesPage,
  signal: AbortSignal,
  {
    codeOwners,
    teamMembers,
    teamAvatar,
    teamRoster,
    filter,
    landHash,
  }: {
    codeOwners?: Promise<PrCodeOwners | undefined>;
    teamMembers: TeamMembersOf;
    teamAvatar: TeamAvatarOf;
    teamRoster: TeamRosterOf;
    filter?: OwnerFilter;
    landHash: () => void;
  },
): StartableSidebar {
  let shown: { list: ReturnType<typeof showSections>; views: readonly LandingView[] } | undefined;
  // The latest nav mounted, kept after teardown so its removal is still the sidebar's own change.
  let latestNav: Node | undefined;
  let wasPending = false;
  let lastProgress: IntentProgress | undefined;
  let lastResult: IntentResult | undefined;
  let lastTree: NativeTree | undefined;
  let lastSections: [readonly FileSection[], ReadonlySet<string>] | undefined;
  let lastOnScreen: ReadonlySet<string> | undefined;
  let lastViewed: ReadonlySet<string> | undefined;

  const views = () => shown?.views ?? [];

  return {
    pending() {
      wasPending = true;
      for (const view of views()) view.pending?.();
    },
    progress(latest) {
      lastProgress = latest;
      for (const view of views()) view.progress?.(latest);
    },
    landed(result) {
      lastResult = result;
      for (const view of views()) view.landed?.(result);
    },
    sections(...args) {
      lastSections = args;
      for (const view of views()) view.sections?.(...args);
    },
    shownIn(latest) {
      lastTree = latest;
      for (const view of views()) view.shownIn?.(latest);
    },
    onScreen(paths) {
      lastOnScreen = paths;
      shown?.list.onScreen(paths);
    },
    viewed(paths) {
      lastViewed = paths;
      shown?.list.viewed(paths);
    },
    contains: (node) => latestNav?.contains(node) ?? false,
    show(until, { whatsNew, onboarding } = {}) {
      if (shown) return;

      const live = AbortSignal.any([signal, until]);
      const list = showSections(page, live, { teamMembers, teamAvatar, teamRoster, filter });
      latestNav = list.root;
      if (onboarding) showOnboarding(list.root, live, onboarding);
      void codeOwners?.then((read) => {
        if (read && !live.aborted) list.owners(read);
      });
      if (whatsNew) list.root.prepend(whatsNewBlock(page.sidebar.ownerDocument, whatsNew));

      const group: LandingView[] = [
        list,
        showDiffOrder(page, live, { landHash }),
        followFileKeys(page, live, () => onboarding?.choice.whileVeiled.aborted === false),
      ];
      shown = { list, views: group };

      // Replayed in `land`'s own step order.
      if (lastTree) for (const view of group) view.shownIn?.(lastTree);
      if (lastResult) for (const view of group) view.landed?.(lastResult);
      else if (wasPending) {
        for (const view of group) view.pending?.();
        if (lastProgress) for (const view of group) view.progress?.(lastProgress);
      }
      if (lastSections) for (const view of group) view.sections?.(...lastSections);
      if (lastOnScreen) list.onScreen(lastOnScreen);
      if (lastViewed) list.viewed(lastViewed);

      // Registered after the group's own, so it runs once the cover is gone.
      live.addEventListener("abort", () => {
        shown = undefined;
        if (!signal.aborted && !lastResult && reorderable(page)) landHash();
      });
    },
  };
}

/**
 * Mounts the diffstat, the on-screen tracker, and the Viewed tracker on one page of a visit, holds
 * its sidebar group's place, and lands `intent` on them until `signal` aborts; the returned
 * `showSidebar` mounts the group. `viewed` is the visit's Viewed state, shared by its pages.
 * `codeOwners` and `prReviewers` are the visit's code owners and PR reviewers, read apart; each can
 * land after the sidebar draws or not at all, and never rejects. The sidebar shows the code owners
 * once they land, reading a team's members through `teamMembers`, its avatar through `teamAvatar`,
 * and its whole roster through `teamRoster`, the visit's readers. `owner`, the code owner the
 * page's URL names, if any, holds the page pending until the reads its filter needs land, the code
 * owners for a team and the PR reviewers too for a user, then the members of the owning teams for a
 * user, each for 10 s at most, then narrows the sidebar and the diffs to that owner's files,
 * counting the teams GitHub names a user as reviewing for and the owning teams whose members list
 * them, PR reviewer or not. A read still out by then counts as failed: every file shows when the
 * code owners can't be read, and when the PR reviewers can't, a user keeps the files CODEOWNERS
 * names them for and those of the owning teams whose members list them. `filter`, when given, makes
 * each code owner's name in the sidebar's popovers and dialogs filter by that owner. `landHash`,
 * the visit's, lands the URL's hash once the diffs are revealed, or once a sidebar torn down
 * mid-read leaves a reorderable diff list uncovered.
 * `structural`, when given, shows Structural mode on the diffs, requesting the files on screen;
 * the returned `startStructural` shows a mode later, ignored while a started mode is still live.
 *
 * `showSidebar` mounts the sidebar's sections, the diff order, and the j/k file keys until its
 * signal or `signal` aborts, replaying the page's landing so far and the latest Viewed files, which
 * the Viewed tracker keeps recording on `signal` while no sidebar is shown; it is ignored while a
 * shown group is still live. A group shown after landing orders the diffs at once, with no cover.
 * `whatsNew`, when given, opens the sidebar with its block. `onboarding`, when given, covers the
 * sidebar's sections and holds the j/k keys until it lifts.
 */
export function showVisit(
  page: FilesPage,
  signal: AbortSignal,
  {
    intent,
    diffstat,
    viewed,
    codeOwners,
    prReviewers,
    teamMembers,
    teamAvatar,
    teamRoster,
    owner,
    filter,
    landHash,
    structural,
  }: {
    intent: PendingIntent;
    diffstat: DiffstatOptions;
    viewed: VisitViewed;
    codeOwners?: Promise<PrCodeOwners | undefined>;
    prReviewers?: Promise<readonly PrReviewer[] | undefined>;
    teamMembers: TeamMembersOf;
    teamAvatar: TeamAvatarOf;
    teamRoster: TeamRosterOf;
    owner?: string;
    filter?: OwnerFilter;
    landHash: () => void;
    structural?: StructuralMode;
  },
): {
  startStructural: (mode: StructuralMode) => void;
  showSidebar: (until: AbortSignal, options?: SidebarOptions) => void;
} {
  const structuralView = startableStructural(page, signal);
  if (structural) structuralView.start(structural);

  const sidebar = startableSidebar(page, signal, {
    codeOwners,
    teamMembers,
    teamAvatar,
    teamRoster,
    filter,
    landHash,
  });

  const views: LandingView[] = [
    sidebar,
    showDiffstat(headerOf(page), { ...diffstat, files: page, signal }),
    followOnScreen(
      page,
      (paths) => {
        sidebar.onScreen(paths);
        structuralView.onScreen(paths);
      },
      signal,
    ),
    structuralView,
    followViewed(page, viewed, sidebar.viewed, signal),
  ];

  const keep =
    owner === undefined || codeOwners === undefined
      ? undefined
      : filterOf(owner, codeOwners, prReviewers, teamMembers);

  // The sidebar draws inside the tree's container, so its own changes, mounting and unmounting
  // included, must not re-list.
  land(page, intent, views, { signal, ignore: sidebar, keep });
  return { startStructural: structuralView.start, showSidebar: sidebar.show };
}

const READ_TIMEOUT_MS = 10_000;

/** `read`'s value, or `undefined`, as from a failed read, once it has taken `READ_TIMEOUT_MS`. */
const settledWithin = <T>(read: Promise<T | undefined> | undefined): Promise<T | undefined> =>
  Promise.race([read, new Promise<undefined>((resolve) => setTimeout(resolve, READ_TIMEOUT_MS))]);

/**
 * The filter keeping `owner`'s files, once the reads it needs have settled or timed out: a team's
 * files need only `codeOwners`; a user's also count the teams `prReviewers` names for them and the
 * owning teams whose members `teamMembers` lists them among, PR reviewer or not. A user whose
 * teams' members time out keeps the files CODEOWNERS or `prReviewers` give them.
 */
async function filterOf(
  owner: string,
  codeOwners: Promise<PrCodeOwners | undefined>,
  prReviewers: Promise<readonly PrReviewer[] | undefined> | undefined,
  teamMembers: TeamMembersOf,
): Promise<PathFilter | undefined> {
  const isTeam = owner.includes("/");
  const [read, reviewers] = await Promise.all([
    settledWithin(codeOwners),
    isTeam ? undefined : settledWithin(prReviewers),
  ]);
  if (!read) return undefined;
  const owned = isTeam
    ? undefined
    : await settledWithin(
        ownershipOf({ codeOwners: read, prReviewers: reviewers }, owner, teamMembers),
      );
  if (!owned) return ownerFilter(read, owner, reviewers ?? []);
  const paths = new Set(owned.paths);
  return (path) => paths.has(path);
}
