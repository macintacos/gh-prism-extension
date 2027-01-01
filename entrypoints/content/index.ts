import { browser } from "wxt/browser";
import type { ContentScriptContext } from "wxt/utils/content-script-context";
import { defineContentScript } from "wxt/utils/define-content-script";
import { storage } from "wxt/utils/storage";
import {
  type PendingOwnership,
  readOwnership,
  readPendingOwnership,
  teamAvatarReader,
  teamMembersReader,
} from "@/utils/github/code-owners";
import { allowConversationFrame } from "@/utils/github/conversation-frame";
import { type FilesRoute, ownerFilterLink, ownerOf } from "@/utils/github/files-route";
import { type NextCommit, readNextCommit } from "@/utils/github/next-commit";
import { readPrCommits } from "@/utils/github/pr-commits";
import { connectPrData, type PrDataClient } from "@/utils/github/pr-port";
import {
  type CommitHead,
  prKeyOf,
  readDiffPin,
  readGeneratedPaths,
  readViewedSeed,
} from "@/utils/github/pr-ref";
import { teamRosterReader } from "@/utils/github/team-roster";
import { storedFileIntents, storedIntents } from "@/utils/intent/cache";
import {
  type IntentSources,
  intentFor,
  type PendingIntent,
  shareIntent,
} from "@/utils/intent/read";
import { once } from "@/utils/once";
import {
  type CommitMessageView,
  classicNoticeDismissed,
  clickToComment,
  commitColumnWidth,
  commitGuideIntroSeen,
  commitGuide as commitGuidePref,
  commitMessageHidden,
  commitMessageView,
  conversationOpen,
  conversationPinned,
  conversationWidth,
  type DiffstatView,
  diffstatView,
  filesOverlayWidth,
  markViewedOnCollapse,
  onboarded,
  sidebarSide,
  structuralIntroDismissed,
  structuralMode,
  whatsNewSeen,
  wrapLines,
} from "@/utils/prefs";
import { MASTER_SWITCH, readSetting, SETTINGS } from "@/utils/settings";
import {
  dismissWhatsNew,
  type WhatsNewState,
  whatsNewAt,
  whatsNewStateOf,
} from "@/utils/whats-new";
import { type NoticeChoice, showClassicNotice } from "./classic/notice";
import {
  type CommitMessageChoice,
  type CommitMessageVisit,
  showCommitMessage,
} from "./commit/message-view";
import { type StepLinksOptions, showStepLinks } from "./commit/step-links";
import {
  type ConversationChoice,
  type ConversationPanel,
  conversationPanel,
  fitsPinned,
  showConversationButton,
} from "./conversation/panel";
import { showReviewerFiles } from "./conversation/reviewer-files";
import { type ClickToCommentChoice, clickToCommentItem } from "./diffs/click-to-comment";
import { foldFiles } from "./diffs/file-fold";
import { showClickableHeaders } from "./diffs/file-headers";
import { type MarkOnCollapseChoice, markOnCollapseItem } from "./diffs/mark-on-collapse";
import { showPrismMenu } from "./diffs/prism-menu";
import { hashLanding } from "./diffs/reveal";
import { structuralFiles } from "./diffs/structural-files";
import type { IntroChoice } from "./diffs/structural-intro";
import {
  type StructuralChoice,
  type StructuralMode,
  structuralChoiceOf,
} from "./diffs/structural-mode";
import { showDiffViewControl } from "./diffs/view-control";
import { visitViewed } from "./diffs/viewed";
import { type WrapChoice, wrapLinesItem } from "./diffs/wrap-lines";
import {
  type FilesPage,
  findCommentAuthors,
  findFilesCommentAuthors,
  followRightPanel,
  isPublicRepo,
  routerReady,
} from "./files-page";
import type { ReadIntent } from "./guide/commit-reader";
import { commitGuide } from "./guide/guide";
import { savedMarks } from "./guide/marks";
import type { DiffstatChoice, DiffstatOptions } from "./header/diffstat-view";
import { followSettings, mountWhileOn } from "./live-settings";
import type { OnboardingChoice } from "./sidebar/onboarding";
import { showOwnerSection } from "./sidebar/owner-section";
import { showReportLink } from "./sidebar/report";
import { dockSidebar, type Side, type SideChoice } from "./sidebar/side";
import type { WhatsNew } from "./sidebar/whats-new";
import type { ColumnWidthChoice } from "./ui/column-width";
import { showKeycaps } from "./ui/keycap";
import { prOwnersPressGuard, showPrOwnersButton } from "./ui/pr-owners-toolbar";
import { pressGuard } from "./ui/press-guard";
import { showHeaderTab, showVisit } from "./visit/land";
import { watchClassicPages, watchFilesPages, watchHeaderPages } from "./visit/watch";

const CACHED_DIFFS = 50;
// About as many pull requests as CACHED_DIFFS holds pinned, each under its pin and diff key.
const CACHED_PRS = 25;

/**
 * On every Files view on github.com, stands in for the diffstat unless the Lines changed by section
 * setting is off, on a pull request adds a button opening its Conversation in a panel unless the
 * Conversation panel setting is off, and, while the file sidebar setting is on, shows the sidebar's
 * sections, narrowed on a pull request to the `gh-prism-owner` owner's files when set and the Code
 * owners setting is on, orders the diffs to match, docks the sidebar on the saved side with a
 * switch, adds a link to report a miscategorized file, adds an "Only files owned by…" section to
 * GitHub's filter menu unless the Code owners setting is off, and, after an update, opens the
 * sidebar with that release's notes, and, for a new user, veils the sidebar's sections with an
 * introduction until they dismiss it. On a pull request's Files changed, adds a button that shows
 * its changes one commit at a time, and a code owners button unless the Code owners setting is off.
 * On a pull request's header tabs, stands in for the diffstat unless the Lines changed by section
 * setting is off, and, unless the Code owners setting is off, on Conversation lists a code owner's
 * files from their Reviewers sidebar shield, and on Conversation and Files changed from the shield
 * beside their comments. On a commit's page, shows its message rendered as Markdown, above the
 * diffs or in a column beside them, with a switch to its plain text and a toolbar toggle that hides
 * it. On a pull request's classic Files changed page, explains why gh-prism is off there, and,
 * unless the Code owners setting is off, shields its review comment authors. Everywhere, shows its
 * controls' keycaps unless the Keycap hints setting is off. While gh-prism is turned off in its
 * settings, none of this runs.
 */
export default defineContentScript({
  // Every GitHub page: soft navigation reaches a pull request without re-injecting the script.
  matches: ["https://github.com/*"],
  runAt: "document_start",
  async main(ctx) {
    if (!(await readSetting(MASTER_SWITCH))) return;

    const version = browser.runtime.getManifest().version;
    const rules = import.meta.env.WXT_INTENT_RULES;
    const sources = {
      connect: (diff) => connectPrData({ ...diff, isPublic: isPublicRepo(document, diff) }),
      cache: storedIntents(storage, CACHED_DIFFS, rules),
      files: storedFileIntents(storage, CACHED_PRS, rules),
      pinOf: (diff) => readDiffPin(document, diff),
      generatedOf: (diff) => readGeneratedPaths(document, diff),
    } satisfies IntentSources;
    const release = releaseOf(import.meta.env.WXT_RELEASE_NOTES, version);
    // Read before watching, so a saved side, view, dismissal, or setting never shows its
    // default first.
    const [
      savedSide,
      savedDiffstat,
      savedCommitMessage,
      savedColumnWidth,
      savedHidden,
      savedPinned,
      savedOpen,
      savedConversationWidth,
      savedFilesOverlayWidth,
      dismissed,
      savedStructural,
      savedWrap,
      savedClickComment,
      savedMarkOnCollapse,
      savedCommitGuide,
      guideIntroSeen,
      whatsNewForPage,
      introChoice,
      onboarding,
      settings,
    ] = await Promise.all([
      readSavedSide(),
      readSavedDiffstat(),
      readSavedCommitMessage(),
      readSavedColumnWidth(),
      readSavedHidden(),
      readSavedPinned(),
      readSavedOpen(),
      readSavedConversationWidth(),
      readSavedFilesOverlayWidth(),
      readNoticeDismissed(),
      readSavedStructural(),
      readSavedWrap(),
      readSavedClickToComment(),
      readSavedMarkViewedOnCollapse(),
      readSavedCommitGuide(),
      readGuideIntroSeen(),
      release && followWhatsNew(release, ctx),
      followIntro(ctx),
      followOnboarding(ctx),
      followSettings(SETTINGS, ctx.signal),
    ]);

    mountWhileOn(settings.keycapHints, ctx.signal, (whileOn) => showKeycaps(window, whileOn));

    const side = sideChoiceOf(savedSide);
    // Shared by every visit, so a width set on one page carries to the next in the tab.
    const overlayWidth: ColumnWidthChoice = {
      width: knownWidth(savedFilesOverlayWidth, filesOverlayWidth.fallback),
    };
    const commitMessage = commitMessageChoiceOf(savedCommitMessage, savedColumnWidth);
    // Shared by every visit, so a soft navigation to another commit opens as the reader last left it.
    const messageHidden = { hidden: savedHidden === true };
    const seenChildren: SeenChildren = new Map();
    // Shared by every visit, so a switch on one tab or page carries to the next.
    const diffstat = {
      choice: diffstatChoiceOf(savedDiffstat),
      save: saveDiffstat,
      setting: settings.diffstat,
    } satisfies DiffstatOptions;
    // Shared by every visit, so Unified seen on one keeps the next one off.
    const structural = structuralChoiceOf(savedStructural === true, saveStructural);
    // Shared by every visit, so a soft navigation keeps the diff settings as the reader left them.
    const wrap: WrapChoice = { on: savedWrap !== false };
    const clickComment: ClickToCommentChoice = { on: savedClickComment === true };
    const markOnCollapse: MarkOnCollapseChoice = { on: savedMarkOnCollapse === true };
    const notice: NoticeChoice = { dismissed };
    const conversation = conversationChoiceOf(
      { pinned: savedPinned, open: savedOpen, width: savedConversationWidth },
      fitsPinned(window),
    );
    const readIntentOf: ReadIntent = (route, until) =>
      shareIntent((onProgress) => intentFor(route, until, sources, onProgress));
    // One for the tab: GitHub loads each commit's diffs as a page of its own, and the review
    // carries across them.
    const guide = commitGuide(window, {
      choice: { on: savedCommitGuide === true },
      save: saveCommitGuide,
      intro: {
        choice: { seen: guideIntroSeen, waits: !onboarding.whileVeiled.aborted },
        save: saveGuideIntroSeen,
      },
      sources: {
        commits: (pr) => readPrCommits(pr, fetch, ctx.signal),
        async sizes(pr) {
          const client = sources.connect(pr);
          const read = await client.commitSizes();
          client.close();
          return read.ok ? read.sizes : undefined;
        },
        marks: savedMarks(),
      },
      read: readIntentOf,
      afterLanding: (intent, task) => afterLanding(intent)(task),
      routerReady,
      signal: ctx.signal,
    });
    const navigate = (href: string) => location.assign(href);
    let fullLoad = true;
    // Registered before watchFilesPages, so the flag clears before a navigation's visit runs.
    const navigated = () => (fullLoad = false);
    document.addEventListener("soft-nav:end", navigated, { once: true, signal: ctx.signal });
    window.addEventListener("popstate", navigated, { once: true, signal: ctx.signal });

    watchFilesPages(
      window,
      {
        onVisit: (route, visit) => {
          const unguided = once(() => readIntentOf(route, visit));
          const guided = guide.visit(route, visit, unguided);
          const teamMembers = teamMembersReader(fetch, visit);
          const teamAvatar = teamAvatarReader(fetch, visit);
          const teamRoster = teamRosterReader(fetch, visit);
          // Call only while code owners are on. Reads on the visit's first use, and again after
          // each turn-on.
          let ownership: PendingOwnership | undefined;
          const ownershipFor = () => {
            if (!ownership || ownership.until.aborted) {
              ownership = readPendingOwnership(route.diff, {
                fetchFn: fetch,
                teamMembers,
                signal: AbortSignal.any([visit, settings.codeOwners.whileOn]),
              });
            }
            return ownership;
          };
          const filter =
            route.diff.kind === "pr"
              ? {
                  linkOf: (token: string) =>
                    ownerFilterLink(location.href, ownerOf(location.search), token),
                  navigate,
                }
              : undefined;
          // Reads the visit's own promises and shares its cached team readers, so badging sends
          // no request per comment.
          if (route.diff.kind === "pr")
            mountWhileOn(settings.codeOwners, visit, (whileOn) =>
              showReviewerFiles(document, whileOn, {
                findAuthors: findFilesCommentAuthors,
                read: async () => {
                  const { codeOwners, prReviewers } = ownershipFor();
                  return { codeOwners: await codeOwners, prReviewers: await prReviewers };
                },
                teamMembers,
                teamAvatar,
                teamRoster,
                filter,
              }),
            );
          // Route data is fresh only until GitHub's first navigation.
          const viewed = visitViewed(fullLoad ? readViewedSeed(document, route.diff) : undefined);
          const collapseMarked = new Set<string>();
          fullLoad = false;
          const reportOptions = {
            repo: route.diff,
            diffUrl: location.origin + location.pathname,
            version,
          };
          const messageVisit: CommitMessageVisit = {
            since: performance.now(),
            hidden: messageHidden.hidden,
          };
          const saveHidden = (hidden: boolean) => {
            messageHidden.hidden = hidden;
            saveMessageHidden(hidden);
          };
          const steps =
            route.diff.kind === "commit"
              ? stepLinksFor(route.diff, seenChildren, { after: afterLanding(unguided()), visit })
              : undefined;
          // ponytail: the panel lives per visit, so a same-PR route change that starts a new
          // visit (e.g. into one commit's diff) reloads the frame; key the panel by PR if that
          // bites.
          let panel: ConversationPanel | undefined;
          if (route.diff.kind === "pr") {
            const pr = route.diff;
            mountWhileOn(settings.conversationPanel, visit, (whileOn) => {
              panel = conversationPanel(document, {
                pr,
                choice: conversation,
                fetch,
                allowFraming: allowConversationFrame,
                savePinned,
                saveOpen,
                saveWidth: saveConversationWidth,
                visit: whileOn,
              });
              whileOn.addEventListener("abort", () => (panel = undefined), { once: true });
            });
          }
          const prOwnersGuard =
            route.diff.kind === "pr" ? prOwnersPressGuard(document, visit) : undefined;
          const toolbarGuard = pressGuard(document, visit);
          const landHash = hashLanding(document, visit);
          // Built on a page's first use while on, and again if the mode is turned back on in this
          // visit; never while off.
          let mode: StructuralMode | undefined;
          const structuralFor = () => {
            if (!structural.on || route.commitFiltered) return undefined;
            if (!mode || mode.until.aborted) {
              mode = structuralModeOf(structural, {
                connect: () => sources.connect(route.diff),
                commit: route.diff.kind === "commit",
                visit,
              });
            }
            return mode;
          };
          return remountable((page, signal, remount) => {
            // Before anything else in the toolbar, whose controls each take its start.
            const {
              on: guiding,
              leaving,
              intent,
              commitsIn,
            } = guided?.show(page, signal, remount) ?? {
              on: false,
              leaving: false,
              intent: unguided(),
              commitsIn: undefined,
            };
            const pageStructuralFor = () => (guiding ? undefined : structuralFor());
            const owner = route.diff.kind === "pr" ? ownerOf(location.search) : undefined;
            const { startStructural, showSidebar, showOwners } = showVisit(page, signal, {
              intent,
              diffstat: { ...diffstat, ...diffstatPrOf(route, guiding) },
              // The visit's belongs to the page its URL names, not to the one still showing.
              viewed: leaving ? visitViewed(undefined) : viewed,
              // Only while the sidebar and code owners both show does the first landing wait for
              // the owner filter. The same object reaches `showOwners`, so that call keeps the
              // hold.
              owners:
                settings.fileSidebar.on && settings.codeOwners.on ? ownershipFor() : undefined,
              teamMembers,
              teamAvatar,
              teamRoster,
              owner,
              filter,
              landHash,
              structural: pageStructuralFor(),
            });
            mountWhileOn(settings.fileSidebar, signal, (sidebarSignal) => {
              showReportLink(page, sidebarSignal, reportOptions);
              showSidebar(sidebarSignal, {
                commitsIn,
                // Not calling whatsNewForPage leaves its first showing for a later mount: after
                // the lift, or once the sidebar is on.
                ...(onboarding.whileVeiled.aborted
                  ? { whatsNew: whatsNewForPage?.() }
                  : { onboarding: { choice: onboarding, save: saveOnboarded } }),
              });
              mountWhileOn(settings.codeOwners, sidebarSignal, (ownersSignal) => {
                const ownership = ownershipFor();
                const { codeOwners, prReviewers } = ownership;
                showOwnerSection(page, ownersSignal, { codeOwners, prReviewers, navigate });
                // After `showSidebar`: ignored before a sidebar group shows.
                showOwners(ownersSignal, ownership);
              });
            });
            showDiffViewControl(page, signal, {
              choice: pageStructural(structural, () => {
                const mode = pageStructuralFor();
                if (mode) startStructural(mode);
              }),
              commit: route.diff.kind === "commit",
              offersStructural: !route.commitFiltered && !guiding,
              search: () => location.search,
              guard: toolbarGuard,
              intro: { choice: introChoice, save: saveIntroDismissed },
            });
            showPrismMenu(page, signal, [
              wrapLinesItem(page, signal, { choice: wrap, save: saveWrap }),
              clickToCommentItem(page, signal, {
                choice: clickComment,
                save: saveClickToComment,
              }),
              ...(route.diff.kind === "pr" && !route.commitFiltered
                ? [
                    markOnCollapseItem(page, signal, {
                      choice: markOnCollapse,
                      save: saveMarkViewedOnCollapse,
                      marked: collapseMarked,
                    }),
                  ]
                : []),
            ]);
            showClickableHeaders(page, signal);
            foldFiles(page, signal);
            showCommitMessage(page, signal, {
              afterSections: afterLanding(intent),
              choice: commitMessage,
              save: saveCommitMessage,
              saveWidth: saveColumnWidth,
              saveHidden,
              visit: messageVisit,
            });
            if (steps) showStepLinks(page, signal, steps);
            mountWhileOn(settings.fileSidebar, signal, (sidebarSignal) =>
              dockSidebar(page, sidebarSignal, {
                choice: side,
                save: saveSide,
                overlayWidth,
                saveOverlayWidth: saveFilesOverlayWidth,
                guard: toolbarGuard,
              }),
            );
            if (route.diff.kind === "pr")
              mountWhileOn(settings.conversationPanel, signal, (whileOn) => {
                // The visit's mount, registered first, built this turn-on's panel; none if that
                // order breaks.
                if (!panel) return;
                showConversationButton(page, whileOn, { panel, guard: toolbarGuard });
                followRightPanel(document, panel.refit, { signal: whileOn });
              });
            if (prOwnersGuard)
              mountWhileOn(settings.codeOwners, signal, (ownersSignal) => {
                const { codeOwners, prReviewers } = ownershipFor();
                showPrOwnersButton(page, ownersSignal, {
                  codeOwners,
                  prReviewers,
                  guard: prOwnersGuard,
                  teamMembers,
                  teamAvatar,
                  teamRoster,
                  filter,
                });
              });
          });
        },
        onMissing: () =>
          console.warn("gh-prism: Files changed tree not found; leaving GitHub's tree as is"),
      },
      ctx.signal,
    );
    watchHeaderPages(
      window,
      (pr, visit) => {
        const intent = shareIntent((onProgress) =>
          intentFor({ diff: pr, commitFiltered: false }, visit, sources, onProgress),
        );
        // Shields Reviewers rows and Conversation comment authors, and adds a code owners button
        // beside each Reviewers heading. Rides the header visit, so it runs only where
        // findHeaderPage finds the counter's slot.
        mountWhileOn(settings.codeOwners, visit, (whileOn) => {
          const teamMembers = teamMembersReader(fetch, whileOn);
          showReviewerFiles(document, whileOn, {
            read: () => readOwnership(pr, { fetchFn: fetch, teamMembers, signal: whileOn }),
            teamMembers,
            teamAvatar: teamAvatarReader(fetch, whileOn),
            teamRoster: teamRosterReader(fetch, whileOn),
            findAuthors: findCommentAuthors,
            filter: {
              linkOf: (token) =>
                ownerFilterLink(
                  `${location.origin}/${pr.owner}/${pr.repo}/pull/${pr.number}/files`,
                  undefined,
                  token,
                ),
              navigate,
            },
          });
        });
        const visitDiffstat = { ...diffstat, pr: prKeyOf(pr) };
        return (page, signal) => showHeaderTab(page, signal, { intent, diffstat: visitDiffstat });
      },
      ctx.signal,
    );
    watchClassicPages(
      window,
      (route, visit) => {
        // No filter: the classic page ignores gh-prism-owner, so the action would reload it
        // unfiltered.
        mountWhileOn(settings.codeOwners, visit, (whileOn) => {
          const teamMembers = teamMembersReader(fetch, whileOn);
          showReviewerFiles(document, whileOn, {
            findAuthors: findFilesCommentAuthors,
            read: () => readOwnership(route.diff, { fetchFn: fetch, teamMembers, signal: whileOn }),
            teamMembers,
            teamAvatar: teamAvatarReader(fetch, whileOn),
            teamRoster: teamRosterReader(fetch, whileOn),
          });
        });
        return (page, signal) =>
          showClassicNotice(page, signal, { choice: notice, save: saveDismissed });
      },
      ctx.signal,
    );
  },
});

// Keeps a slow intent read from holding GitHub's message box up.
const INTENT_WAIT_MS = 1000;
// Bounds how long GitHub's box shows on a busy page.
const IDLE_TIMEOUT_MS = 1000;

/**
 * Runs a task once `intent` settles, or `INTENT_WAIT_MS` passes, then once the browser is idle.
 * The sidebar's sections draw only once the intent lands.
 */
const afterLanding =
  (intent: PendingIntent) =>
  (task: () => void): void => {
    const schedule = () => requestIdleCallback(task, { timeout: IDLE_TIMEOUT_MS });
    const bound = new Promise((resolve) => setTimeout(resolve, INTENT_WAIT_MS));
    void Promise.race([Promise.resolve(intent(() => {})), bound]).then(schedule, schedule);
  };

type MountPage = (page: FilesPage, signal: AbortSignal) => void;

/** `mount`, handed a `remount` that takes down what it mounted on a page and mounts it there again. */
const remountable =
  (mount: (page: FilesPage, signal: AbortSignal, remount: () => void) => void): MountPage =>
  (page, signal) => {
    let mounted = new AbortController();
    const remount = () => {
      mounted.abort();
      mounted = new AbortController();
      if (!signal.aborted) mount(page, AbortSignal.any([signal, mounted.signal]), remount);
    };
    remount();
  };

/** Which pull request the diffstat on a page of `route` counts, whole or, in the guide, in part. */
function diffstatPrOf(
  { diff, commitFiltered }: FilesRoute,
  guiding: boolean,
): Pick<DiffstatOptions, "pr" | "partOf"> {
  if (diff.kind !== "pr") return {};
  // A commit filter's breakout isn't the one the pull request's header tabs show.
  if (!commitFiltered) return { pr: prKeyOf(diff) };
  return guiding ? { partOf: prKeyOf(diff) } : {};
}

/**
 * The child of each commit, by `owner/repo@sha` in lowercase, under which this tab last showed it
 * as the parent, so Next undoes Previous even where a commit has several children.
 */
type SeenChildren = Map<string, string>;

/**
 * `commit`'s step links: Next goes to the child `seenChildren` last saw it under, else to what a
 * read started `after` the sections land finds, until `visit` aborts. The parent the page names
 * records `commit` as its child.
 */
function stepLinksFor(
  commit: CommitHead,
  seenChildren: SeenChildren,
  { after, visit }: { after: (task: () => void) => void; visit: AbortSignal },
): StepLinksOptions {
  const keyOf = (sha: string) => `${commit.owner}/${commit.repo}@${sha}`.toLowerCase();
  const child = seenChildren.get(keyOf(commit.headSha));
  const next: Promise<NextCommit | undefined> = child
    ? Promise.resolve({ kind: "commit", sha: child })
    : new Promise((resolve) => after(() => resolve(readNextCommit(commit, fetch, visit))));
  const sawParent = (parent: string) => seenChildren.set(keyOf(parent), commit.headSha);
  return { commit, next, sawParent };
}

/** The stored sidebar side, unchecked, or the default when storage won't read. */
const readSavedSide = (): Promise<unknown> =>
  sidebarSide.getValue().catch((error: unknown) => {
    console.error("gh-prism: reading the sidebar side failed", error);
    return sidebarSide.fallback;
  });

/** The side to dock on: `saved`, when it names one, else the default. */
function sideChoiceOf(saved: unknown): SideChoice {
  // `fallback` covers only a missing side; a corrupt one reads back as stored.
  return { side: saved === "left" || saved === "right" ? saved : sidebarSide.fallback };
}

const saveSide = (picked: Side) =>
  sidebarSide
    .setValue(picked)
    .catch((error: unknown) => console.error("gh-prism: saving the sidebar side failed", error));

/** The stored file tree overlay width, unchecked, or the default when storage won't read. */
const readSavedFilesOverlayWidth = (): Promise<unknown> =>
  filesOverlayWidth.getValue().catch((error: unknown) => {
    console.error("gh-prism: reading the file tree overlay's width failed", error);
    return filesOverlayWidth.fallback;
  });

const saveFilesOverlayWidth = (width: number) =>
  filesOverlayWidth
    .setValue(width)
    .catch((error: unknown) =>
      console.error("gh-prism: saving the file tree overlay's width failed", error),
    );

/** The stored diffstat view, unchecked, or the default when storage won't read. */
const readSavedDiffstat = (): Promise<unknown> =>
  diffstatView.getValue().catch((error: unknown) => {
    console.error("gh-prism: reading the diffstat view failed", error);
    return diffstatView.fallback;
  });

/** The view the diffstat opens on: `saved`, when it names one, else the default. */
function diffstatChoiceOf(saved: unknown): DiffstatChoice {
  // `fallback` covers only a missing view; a corrupt one reads back as stored.
  return { view: saved === "breakout" || saved === "total" ? saved : diffstatView.fallback };
}

const saveDiffstat = (view: DiffstatView) =>
  diffstatView
    .setValue(view)
    .catch((error: unknown) => console.error("gh-prism: saving the diffstat view failed", error));

/** The stored commit message view, unchecked, or the default when storage won't read. */
const readSavedCommitMessage = (): Promise<unknown> =>
  commitMessageView.getValue().catch((error: unknown) => {
    console.error("gh-prism: reading the commit message view failed", error);
    return commitMessageView.fallback;
  });

/** The stored commit message column width, unchecked, or the default when storage won't read. */
const readSavedColumnWidth = (): Promise<unknown> =>
  commitColumnWidth.getValue().catch((error: unknown) => {
    console.error("gh-prism: reading the commit message column's width failed", error);
    return commitColumnWidth.fallback;
  });

/**
 * The view a commit's message opens on and its column's width: `savedView` and `savedWidth`, when
 * each is one, else the defaults.
 */
function commitMessageChoiceOf(savedView: unknown, savedWidth: unknown): CommitMessageChoice {
  // `fallback` covers only a missing value; a corrupt one reads back as stored.
  const known = savedView === "rendered" || savedView === "plaintext";
  return {
    view: known ? savedView : commitMessageView.fallback,
    width: knownWidth(savedWidth, commitColumnWidth.fallback),
  };
}

/** `saved` when it is a finite number, else `fallback`. */
const knownWidth = (saved: unknown, fallback: number): number =>
  typeof saved === "number" && Number.isFinite(saved) ? saved : fallback;

const saveCommitMessage = (view: CommitMessageView) =>
  commitMessageView
    .setValue(view)
    .catch((error: unknown) =>
      console.error("gh-prism: saving the commit message view failed", error),
    );

const saveColumnWidth = (width: number) =>
  commitColumnWidth
    .setValue(width)
    .catch((error: unknown) =>
      console.error("gh-prism: saving the commit message column's width failed", error),
    );

/**
 * Whether the Conversation panel was left pinned, unchecked, or the default when storage won't
 * read.
 */
const readSavedPinned = (): Promise<unknown> =>
  conversationPinned.getValue().catch((error: unknown) => {
    console.error("gh-prism: reading the Conversation panel's pin failed", error);
    return conversationPinned.fallback;
  });

/**
 * Whether the Conversation panel was left open, unchecked, or the default when storage won't
 * read.
 */
const readSavedOpen = (): Promise<unknown> =>
  conversationOpen.getValue().catch((error: unknown) => {
    console.error("gh-prism: reading whether the Conversation panel is open failed", error);
    return conversationOpen.fallback;
  });

/** The stored Conversation panel width, unchecked, or the default when storage won't read. */
const readSavedConversationWidth = (): Promise<unknown> =>
  conversationWidth.getValue().catch((error: unknown) => {
    console.error("gh-prism: reading the Conversation panel's width failed", error);
    return conversationWidth.fallback;
  });

/**
 * The Conversation panel's start on a full load: pinned and its width from `saved`, when each
 * is one, else the defaults, and open only when it was left open and pinned and the window
 * `fits` the column.
 */
function conversationChoiceOf(
  saved: { pinned: unknown; open: unknown; width: unknown },
  fits: boolean,
): ConversationChoice {
  const pinned = saved.pinned === true;
  return {
    open: saved.open === true && pinned && fits,
    pinned,
    width: knownWidth(saved.width, conversationWidth.fallback),
  };
}

const saveOpen = (open: boolean) =>
  conversationOpen
    .setValue(open)
    .catch((error: unknown) =>
      console.error("gh-prism: saving whether the Conversation panel is open failed", error),
    );

const savePinned = (pinned: boolean) =>
  conversationPinned
    .setValue(pinned)
    .catch((error: unknown) =>
      console.error("gh-prism: saving the Conversation panel's pin failed", error),
    );

const saveConversationWidth = (width: number) =>
  conversationWidth
    .setValue(width)
    .catch((error: unknown) =>
      console.error("gh-prism: saving the Conversation panel's width failed", error),
    );

/** Whether a commit's message was left hidden, unchecked, or shown when storage won't read. */
const readSavedHidden = (): Promise<unknown> =>
  commitMessageHidden.getValue().catch((error: unknown) => {
    console.error("gh-prism: reading whether the commit message is hidden failed", error);
    return commitMessageHidden.fallback;
  });

const saveMessageHidden = (hidden: boolean) =>
  commitMessageHidden
    .setValue(hidden)
    .catch((error: unknown) =>
      console.error("gh-prism: saving whether the commit message is hidden failed", error),
    );

/** Whether Structural mode was left on, unchecked, or off when storage won't read. */
const readSavedStructural = (): Promise<unknown> =>
  structuralMode.getValue().catch((error: unknown) => {
    console.error("gh-prism: reading whether Structural mode is on failed", error);
    return structuralMode.fallback;
  });

const saveStructural = (on: boolean) =>
  structuralMode
    .setValue(on)
    .catch((error: unknown) =>
      console.error("gh-prism: saving whether Structural mode is on failed", error),
    );

/** Whether Commit guide was left on, unchecked, or off when storage won't read. */
const readSavedCommitGuide = (): Promise<unknown> =>
  commitGuidePref.getValue().catch((error: unknown) => {
    console.error("gh-prism: reading whether Commit guide is on failed", error);
    return commitGuidePref.fallback;
  });

const saveCommitGuide = (on: boolean) =>
  commitGuidePref
    .setValue(on)
    .catch((error: unknown) =>
      console.error("gh-prism: saving whether Commit guide is on failed", error),
    );

/**
 * Whether Commit guide is no longer news to the user; seen, when storage won't read: better to miss
 * the badge than to show it again to someone who opened it.
 */
const readGuideIntroSeen = (): Promise<boolean> =>
  commitGuideIntroSeen
    .getValue()
    .then((saved: unknown) => saved === true)
    .catch((error: unknown) => {
      console.error("gh-prism: reading whether Commit guide was introduced failed", error);
      return true;
    });

const saveGuideIntroSeen = () =>
  commitGuideIntroSeen
    .setValue(true)
    .catch((error: unknown) =>
      console.error("gh-prism: saving whether Commit guide was introduced failed", error),
    );

/** Whether diffs were left wrapping long lines, unchecked, or wrapping when storage won't read. */
const readSavedWrap = (): Promise<unknown> =>
  wrapLines.getValue().catch((error: unknown) => {
    console.error("gh-prism: reading whether diffs wrap long lines failed", error);
    return wrapLines.fallback;
  });

const saveWrap = (on: boolean) =>
  wrapLines
    .setValue(on)
    .catch((error: unknown) =>
      console.error("gh-prism: saving whether diffs wrap long lines failed", error),
    );

/** Whether click to comment was left on; off when unset or when storage won't read. */
const readSavedClickToComment = (): Promise<unknown> =>
  clickToComment.getValue().catch((error: unknown) => {
    console.error("gh-prism: reading whether click to comment is on failed", error);
    return clickToComment.fallback;
  });

const saveClickToComment = (on: boolean) =>
  clickToComment
    .setValue(on)
    .catch((error: unknown) =>
      console.error("gh-prism: saving whether click to comment is on failed", error),
    );

/** Whether marking files viewed on collapse was left on; off when unset or when storage won't read. */
const readSavedMarkViewedOnCollapse = (): Promise<unknown> =>
  markViewedOnCollapse.getValue().catch((error: unknown) => {
    console.error("gh-prism: reading whether marking files viewed on collapse is on failed", error);
    return markViewedOnCollapse.fallback;
  });

const saveMarkViewedOnCollapse = (on: boolean) =>
  markViewedOnCollapse
    .setValue(on)
    .catch((error: unknown) =>
      console.error(
        "gh-prism: saving whether marking files viewed on collapse is on failed",
        error,
      ),
    );

/**
 * A visit's Structural mode, asking `connect`'s port for its files, until `visit` ends or GitHub's
 * Unified layout turns `structural` off.
 */
function structuralModeOf(
  structural: StructuralChoice,
  { connect, commit, visit }: { connect: () => PrDataClient; commit: boolean; visit: AbortSignal },
): StructuralMode {
  const until = AbortSignal.any([visit, structural.whileOn]);
  return {
    files: structuralFiles(connect, until),
    until,
    commit,
    search: () => location.search,
    unifiedSeen: () => structural.set(false),
  };
}

/** `structural` for one page, whose `set(true)` also calls `start`, which shows the mode on this page. */
function pageStructural(structural: StructuralChoice, start: () => void): StructuralChoice {
  return {
    get on() {
      return structural.on;
    },
    get whileOn() {
      return structural.whileOn;
    },
    set(on) {
      structural.set(on);
      if (on) start();
    },
  };
}

/** Whether the user dismissed the classic page's notice; not, when storage won't read. */
const readNoticeDismissed = (): Promise<boolean> =>
  classicNoticeDismissed
    .getValue()
    .then((saved: unknown) => saved === true)
    .catch((error: unknown) => {
      console.error("gh-prism: reading the notice's dismissal failed", error);
      return false;
    });

const saveDismissed = () =>
  classicNoticeDismissed
    .setValue(true)
    .catch((error: unknown) =>
      console.error("gh-prism: saving the notice's dismissal failed", error),
    );

/**
 * Whether the user dismissed the Structural popup; dismissed, when storage won't read: better to
 * miss the announcement than to show it again to someone who closed it.
 */
const readIntroDismissed = (): Promise<boolean> =>
  structuralIntroDismissed
    .getValue()
    .then((saved: unknown) => saved === true)
    .catch((error: unknown) => {
      console.error("gh-prism: reading the Structural popup's dismissal failed", error);
      return true;
    });

const saveIntroDismissed = () =>
  structuralIntroDismissed
    .setValue(true)
    .catch((error: unknown) =>
      console.error("gh-prism: saving the Structural popup's dismissal failed", error),
    );

/**
 * The tab's Structural popup choice, kept current across tabs until `ctx` ends. Dismissed at
 * startup, it never shows again, so its tab skips the watch.
 */
async function followIntro(ctx: ContentScriptContext): Promise<IntroChoice> {
  const choice: IntroChoice = { dismissed: await readIntroDismissed() };
  if (!choice.dismissed) {
    ctx.onInvalidated(
      structuralIntroDismissed.watch((saved) => (choice.dismissed = saved === true)),
    );
  }
  return choice;
}

/**
 * Whether the user revealed the sidebar past the onboarding; revealed, when storage won't read:
 * better to skip the introduction than to cover a tenured user's sections.
 */
const readOnboarded = (): Promise<boolean> =>
  onboarded
    .getValue()
    .then((saved: unknown) => saved === true)
    .catch((error: unknown) => {
      console.error("gh-prism: reading the onboarding's reveal failed", error);
      return true;
    });

const saveOnboarded = () =>
  onboarded
    .setValue(true)
    .catch((error: unknown) =>
      console.error("gh-prism: saving the onboarding's reveal failed", error),
    );

/**
 * The tab's onboarding choice, lifting its drawn veils once any tab dismisses one, until `ctx`
 * ends. Dismissed at startup, it never shows again, so its tab skips the watch.
 */
async function followOnboarding(ctx: ContentScriptContext): Promise<OnboardingChoice> {
  const veiled = new AbortController();
  const choice: OnboardingChoice = { whileVeiled: veiled.signal, lift: () => veiled.abort() };
  if (await readOnboarded()) choice.lift();
  else {
    ctx.onInvalidated(
      onboarded.watch((saved) => {
        if (saved === true) choice.lift();
      }),
    );
  }
  return choice;
}

interface Release {
  readonly version: string;
  readonly notes: string;
}

/** The release whose notes this build carries; none for a build without notes. */
function releaseOf(notes: unknown, version: string): Release | undefined {
  return typeof notes === "string" && notes !== "" ? { version, notes } : undefined;
}

/** The tab's latest what's-new state, kept current across tabs. */
interface WhatsNewChoice {
  state: WhatsNewState;
}

/**
 * Each page's block for `release`, from stored state kept current across tabs until `ctx` ends.
 * A version hidden at startup never shows again, so its tab skips the watch.
 */
async function followWhatsNew(release: Release, ctx: ContentScriptContext) {
  const choice: WhatsNewChoice = { state: whatsNewStateOf(await readWhatsNew()) };
  if (whatsNewAt(choice.state, release.version, Date.now()).shows) {
    ctx.onInvalidated(whatsNewSeen.watch((saved) => (choice.state = whatsNewStateOf(saved))));
  }
  return () => whatsNewOn(choice, release);
}

/** The stored what's-new state, unchecked, or the default when storage won't read. */
const readWhatsNew = (): Promise<unknown> =>
  whatsNewSeen.getValue().catch((error: unknown) => {
    console.error("gh-prism: reading the what's-new state failed", error);
    return whatsNewSeen.fallback;
  });

const saveWhatsNew = (state: WhatsNewState) =>
  whatsNewSeen
    .setValue(state)
    .catch((error: unknown) =>
      console.error("gh-prism: saving the what's-new state failed", error),
    );

/** `release`'s block for this page, when it shows; stores the stamp a first showing makes. */
function whatsNewOn(choice: WhatsNewChoice, release: Release): WhatsNew | undefined {
  const { version } = release;
  const { shows, state } = whatsNewAt(choice.state, version, Date.now());
  if (state !== choice.state) {
    choice.state = state;
    void saveWhatsNew(state);
  }
  if (!shows) return undefined;
  const dismiss = () => {
    choice.state = dismissWhatsNew(choice.state, version);
    void saveWhatsNew(choice.state);
  };
  return { ...release, dismiss };
}
