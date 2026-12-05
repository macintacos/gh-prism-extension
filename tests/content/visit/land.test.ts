// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADDED_HIGHLIGHT, REMOVED_HIGHLIGHT } from "../../../entrypoints/content/diffs/structural";
import { STRUCTURAL_ATTRS } from "../../../entrypoints/content/diffs/structural-attrs";
import type { StructuralMode } from "../../../entrypoints/content/diffs/structural-mode";
import { LOADING_CLASS, NOTICE_CLASS } from "../../../entrypoints/content/diffs/structural-notices";
import { visitViewed } from "../../../entrypoints/content/diffs/viewed";
import {
  anchorOf,
  type FilesPage,
  findFilesPage,
  findHeaderPage,
  readChangedFiles,
} from "../../../entrypoints/content/files-page";
import type { DiffstatChoice } from "../../../entrypoints/content/header/diffstat-view";
import {
  type FileSection,
  type LandingView,
  land,
  type PathFilter,
  showHeaderTab,
  showVisit,
} from "../../../entrypoints/content/visit/land";
import {
  codeOwnerOf,
  type PendingOwnership,
  type PrCodeOwners,
  type PrReviewer,
  type TeamMembersOf,
} from "../../../utils/github/code-owners";
import { landingOf, sectionsOf } from "../../../utils/intent/landing";
import {
  type IntentProgress,
  type IntentResult,
  type PendingIntent,
  shareIntent,
} from "../../../utils/intent/read";
import {
  byId,
  closeOverlay,
  diffList,
  foundPage,
  linkTo,
  loadFixture,
  loadHeaderFixture,
  loadViewedFixture,
  mountEveryDiff,
  openOverlay,
  VIEWED_LIB_RS,
} from "../../fixtures/files-page";
import prSplit from "../../fixtures/files-page-diff-split.html?raw";
import { stubHighlights } from "../../fixtures/highlights";
import { landedWith, pendingIntent, whole } from "../../fixtures/intent";
import { rowIn } from "../../fixtures/sections-view";
import {
  addNativeFile,
  afterDebounce,
  alwaysOn,
  filesIn,
  mountsVisit,
  pendingOwnersOf,
  progressBar,
  sectionKeys,
  view,
} from "../../fixtures/visit";

// Wrapped unchanged, so a test can count `land`'s re-lists.
vi.mock(import("../../../entrypoints/content/files-page"), async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, readChangedFiles: vi.fn(original.readChangedFiles) };
});

let controller: AbortController;
let page: FilesPage;
let log: string[];
const received: (readonly FileSection[])[] = [];
const hiddens: ReadonlySet<string>[] = [];

const result: IntentResult = {
  ok: true,
  placements: new Map([["src/lib.rs", { kind: "whole", section: "docs" }]]),
  lines: new Map(),
  commentLines: new Map(),
};

function recording(name: string): LandingView {
  return {
    pending: () => log.push(`${name}.pending`),
    progress: () => log.push(`${name}.progress`),
    landed: () => log.push(`${name}.landed`),
    shownIn: (tree) => log.push(`${name}.shownIn:${tree === page ? "page" : "overlay"}`),
    sections: (sections, hidden) => {
      log.push(`${name}.sections`);
      received.push(sections);
      hiddens.push(hidden);
    },
  };
}

/** A pending intent that reports its first progress as soon as it is read, before any view asks. */
function replayingIntent() {
  const deferred = Promise.withResolvers<IntentResult>();

  let report: (progress: IntentProgress) => void = () => {};
  const intent: PendingIntent = (onProgress) => {
    report = onProgress;
    onProgress({ checked: 0, total: 2 });
    return deferred.promise;
  };

  return { intent, resolve: deferred.resolve, progress: (p: IntentProgress) => report(p) };
}

const mount = (
  intent: PendingIntent,
  { ignore, keep }: { ignore?: Node; keep?: Promise<PathFilter | undefined> } = {},
) =>
  land(page, intent, [recording("a"), recording("b")], {
    signal: controller.signal,
    ignore,
    keep,
  });

const listed = () =>
  received.at(-1)?.flatMap(({ entries }) => entries.map(({ file }) => file.path));

/** Every file the sidebar's sections list. */
const allListed = () => sectionKeys().flatMap((key) => (key ? filesIn(key) : []));

/**
 * A visit waiting on `intent`, narrowed by `owners` to `owner` if given, whose sidebar stays
 * unshown.
 */
const visitWith = (
  intent: PendingIntent,
  {
    owner,
    owners,
    landHash = () => {},
  }: { owner?: string; owners?: PendingOwnership; landHash?: () => void } = {},
) =>
  showVisit(page, controller.signal, {
    intent,
    diffstat: { choice: { view: "breakout" }, save: () => {}, setting: alwaysOn },
    viewed: visitViewed(undefined),
    teamMembers: async () => undefined,
    teamAvatar: async () => undefined,
    teamRoster: async () => undefined,
    owner,
    owners,
    landHash,
  });

/** Mounts every diff before each test, and aborts the visit and `sidebar()`'s signal after. */
function mountsDiffsUntil(sidebar: () => AbortController | undefined) {
  beforeEach(mountEveryDiff);

  afterEach(() => {
    sidebar()?.abort();
    controller.abort();
    vi.runAllTimers();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  loadFixture();
  controller = new AbortController();

  const found = findFilesPage(document);
  if (!found) throw new Error("fixture lacks the Files changed markup");
  page = found;

  log = [];
  received.length = 0;
  hiddens.length = 0;
});

afterEach(() => {
  controller.abort();
  vi.useRealTimers();
});

describe("land", () => {
  it("shows every view pending, then the replayed progress, then each new progress", () => {
    const { intent, progress } = replayingIntent();
    mount(intent);
    expect(log).toEqual(["a.pending", "b.pending", "a.progress", "b.progress"]);

    progress({ checked: 1, total: 2 });
    expect(log.slice(4)).toEqual(["a.progress", "b.progress"]);
  });

  it("lands every view before any view gets the one shared section model", async () => {
    const { intent, resolve } = replayingIntent();
    mount(intent);
    log.length = 0;

    resolve(result);
    await vi.runAllTimersAsync();

    expect(log).toEqual(["a.landed", "b.landed", "a.sections", "b.sections"]);
    expect(received[1]).toBe(received[0]);
    expect(received[0]?.map(({ key }) => key)).toEqual(
      sectionsOf(landingOf(result), readChangedFiles(page.sidebar)).map(({ key }) => key),
    );
  });

  it("lands an intent that has already landed without showing it pending", () => {
    mount(() => result);
    expect(log).toEqual(["a.landed", "b.landed", "a.sections", "b.sections"]);
    expect(hiddens[0]?.size).toBe(0);
  });

  it("re-lists every view on a change to the native tree, but not on one inside `ignore`", async () => {
    const ignored = page.sidebar.appendChild(document.createElement("div"));
    mount(() => result, { ignore: ignored });
    log.length = 0;

    ignored.append(document.createElement("span"));
    await vi.advanceTimersByTimeAsync(100);
    expect(log).toEqual([]);

    byId("src/lib.rs").removeAttribute("aria-current");
    await vi.advanceTimersByTimeAsync(100);
    expect(log).toEqual(["a.sections", "b.sections"]);
  });

  it("does not re-list a change to the native tree before landing", async () => {
    mount(replayingIntent().intent);
    log.length = 0;

    byId("src/lib.rs").removeAttribute("aria-current");
    await vi.advanceTimersByTimeAsync(100);

    expect(log).toEqual([]);
  });

  describe("with a filter to keep", () => {
    const anchorsBut = (path: string) =>
      new Set(
        readChangedFiles(page.sidebar)
          .filter((file) => file.path !== path)
          .map((file) => anchorOf(file.link)),
      );

    it("keeps an intent that has already landed pending until the filter settles", () => {
      mount(() => result, { keep: new Promise(() => {}) });
      expect(log).toEqual(["a.pending", "b.pending"]);
    });

    it("lands, then lists only the kept files, with the others' anchors hidden", async () => {
      const keep = Promise.withResolvers<PathFilter>();
      mount(() => result, { keep: keep.promise });
      log.length = 0;

      keep.resolve((path) => path === "src/lib.rs");
      await vi.runAllTimersAsync();

      expect(log).toEqual(["a.landed", "b.landed", "a.sections", "b.sections"]);
      expect(listed()).toEqual(["src/lib.rs"]);
      expect(hiddens[0]).toEqual(anchorsBut("src/lib.rs"));
      expect(hiddens[0]?.size).toBeGreaterThan(0);
    });

    it("lands a pending intent only once both it and the filter have settled", async () => {
      const { intent, resolve } = replayingIntent();
      mount(intent, { keep: Promise.resolve(() => true) });
      await vi.runAllTimersAsync();
      expect(log).not.toContain("a.landed");

      resolve(result);
      await vi.runAllTimersAsync();
      expect(log.slice(-4)).toEqual(["a.landed", "b.landed", "a.sections", "b.sections"]);
    });

    it("lists every file when the filter settles undefined", async () => {
      mount(() => result, { keep: Promise.resolve(undefined) });
      await vi.runAllTimersAsync();

      expect(listed()?.toSorted()).toEqual(
        readChangedFiles(page.sidebar)
          .map(({ path }) => path)
          .toSorted(),
      );
      expect(hiddens[0]?.size).toBe(0);
    });

    it("re-lists a change to the tree through the same filter", async () => {
      mount(() => result, { keep: Promise.resolve((path: string) => path === "src/lib.rs") });
      await vi.runAllTimersAsync();

      addNativeFile("src/added.rs", "src/lib.rs");
      await afterDebounce();

      expect(listed()).toEqual(["src/lib.rs"]);
      expect(hiddens.at(-1)).toEqual(anchorsBut("src/lib.rs"));
    });

    it("keeps hiding a dropped file's diff once its row leaves the tree", async () => {
      mount(() => result, { keep: Promise.resolve((path: string) => path === "src/lib.rs") });
      await vi.runAllTimersAsync();
      const engine = readChangedFiles(page.sidebar).find(({ path }) => path === "src/engine.rs");
      if (!engine) throw new Error("fixture lacks src/engine.rs");

      byId("src/engine.rs").remove();
      await afterDebounce();

      expect(hiddens.at(-1)).toContain(anchorOf(engine.link));
    });

    it("lands nothing once aborted before the filter settles", async () => {
      const keep = Promise.withResolvers<undefined>();
      mount(() => result, { keep: keep.promise });
      log.length = 0;

      controller.abort();
      keep.resolve(undefined);
      await vi.runAllTimersAsync();

      expect(log).toEqual([]);
    });
  });

  describe("with the narrow layout's overlay open", () => {
    const dockedRow = (path: string) => page.tree.querySelector(`[id="${CSS.escape(path)}"]`);

    it("lists the overlay's rows, then the docked rows once it closes", async () => {
      mount(() => result);
      const overlay = openOverlay();
      await vi.advanceTimersByTimeAsync(100);

      overlay.querySelector('[id="src/engine.rs"]')?.remove();
      await vi.advanceTimersByTimeAsync(100);
      expect(listed()).not.toContain("src/engine.rs");
      expect(dockedRow("src/engine.rs")).not.toBeNull();

      closeOverlay();
      await vi.advanceTimersByTimeAsync(100);
      expect(listed()).toContain("src/engine.rs");
    });

    it("tells every view where the sections are shown before re-listing them there", async () => {
      mount(() => result);
      log.length = 0;
      openOverlay();
      await vi.advanceTimersByTimeAsync(100);
      closeOverlay();
      await vi.advanceTimersByTimeAsync(100);

      expect(log).toEqual([
        "a.shownIn:overlay",
        "b.shownIn:overlay",
        "a.sections",
        "b.sections",
        "a.shownIn:page",
        "b.shownIn:page",
        "a.sections",
        "b.sections",
      ]);
    });
  });
});

describe("intent shared by each view of one visit", () => {
  const { remountWith } = mountsVisit();

  it("is read once, however many views follow it", () => {
    const read = vi.fn(pendingIntent().intent);
    const shared = shareIntent(read);

    remountWith(shared);
    remountWith(shared);

    expect(read).toHaveBeenCalledOnce();
  });

  it("resumes a view mounted mid-read at the latest progress", () => {
    const pending = pendingIntent();
    const shared = shareIntent(pending.intent);

    remountWith(shared);
    pending.progress({ checked: 2, total: 3 });
    remountWith(shared);
    expect(progressBar()?.getAttribute("aria-valuenow")).toBe("2");

    pending.progress({ checked: 3, total: 3 });
    expect(progressBar()?.getAttribute("aria-valuenow")).toBe("3");
  });

  it("shows a view mounted once it has settled at once, with no progress bar or reveal", async () => {
    const shared = shareIntent(() =>
      Promise.resolve(landedWith(new Map([["src/parser.rs", whole("docs")]]))),
    );

    remountWith(shared);
    await afterDebounce();
    remountWith(shared);

    expect(progressBar()).toBeNull();
    expect(view()?.hasAttribute("aria-busy")).toBe(false);
    expect(view()?.hasAttribute("data-reveal")).toBe(false);
    expect(filesIn("docs")).toContain("src/parser.rs");
  });
});

describe("structural mode on a visit", () => {
  const { remountWith, abort } = mountsVisit();
  let stub: ReturnType<typeof stubHighlights>;
  const structuralMode = (): StructuralMode => ({
    files: {
      request: () => {},
      answerOf: () => undefined,
      pending: () => false,
      onAnswer: () => {},
      report: () => {},
      outcomeOf: () => undefined,
    },
    until: new AbortController().signal,
    commit: false,
    search: () => "",
    unifiedSeen: () => {},
  });
  const structuralMarks = () =>
    document.querySelectorAll(STRUCTURAL_ATTRS.map((name) => `[${name}]`).join(", "));

  beforeEach(() => {
    stub = stubHighlights();
  });

  afterEach(() => {
    abort();
    stub.restore();
    vi.unstubAllGlobals();
  });

  it("paints nothing when the visit is not given structural mode", async () => {
    remountWith(() => Promise.resolve(result));
    await afterDebounce();

    expect(stub.highlights.size).toBe(0);
    expect(structuralMarks()).toHaveLength(0);
    expect(document.querySelector(`.${NOTICE_CLASS}, .${LOADING_CLASS}`)).toBeNull();
  });

  it("registers both highlights once Structural mode starts on a visit not given it", async () => {
    const startStructural = remountWith(() => Promise.resolve(result));
    await afterDebounce();

    startStructural(structuralMode());
    await afterDebounce();

    expect([...stub.highlights.keys()]).toEqual([ADDED_HIGHLIGHT, REMOVED_HIGHLIGHT]);
  });

  it("registers both highlights when the visit is given structural mode", async () => {
    remountWith(() => Promise.resolve(result), undefined, { structural: structuralMode() });
    await afterDebounce();

    expect([...stub.highlights.keys()]).toEqual([ADDED_HIGHLIGHT, REMOVED_HIGHLIGHT]);
  });

  it("marks the on-screen files in the sidebar and asks Structural mode for them", async () => {
    let fire: IntersectionObserverCallback = () => {};
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: IntersectionObserverCallback) {
          fire = callback;
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const region = Object.assign(document.createElement("div"), {
      id: anchorOf(linkTo("src/lib.rs")),
    });
    region.setAttribute("role", "region");
    region.innerHTML = prSplit;
    const entry = document.createElement("div");
    entry.append(region);
    diffList().append(entry);
    const request = vi.fn<(paths: Iterable<string>) => void>();
    const structural = structuralMode();

    remountWith(() => Promise.resolve(result), undefined, {
      structural: { ...structural, files: { ...structural.files, request } },
    });
    await afterDebounce();
    fire(
      [{ target: region, isIntersecting: true } as unknown as IntersectionObserverEntry],
      {} as IntersectionObserver,
    );

    const docs = document.querySelector('.gh-prism-section[data-section="docs"]');
    expect(docs?.hasAttribute("data-on-screen")).toBe(true);
    expect(request).toHaveBeenLastCalledWith(new Set(["src/lib.rs"]));
  });
});

describe("a visit narrowed to an owner", () => {
  const { remountWith } = mountsVisit();
  const ownedBy = (paths: Record<string, string>): PrCodeOwners =>
    new Map(
      Object.entries(paths).map(([path, token]) => [
        path,
        { owners: [codeOwnerOf(token)], ownedByViewer: false },
      ]),
    );
  const narrowed = async (
    codeOwners?: Promise<PrCodeOwners | undefined>,
    prReviewers?: Promise<readonly PrReviewer[] | undefined>,
    owner = "@octocat",
    teamMembers?: TeamMembersOf,
  ) => {
    const owners = codeOwners && pendingOwnersOf(codeOwners, prReviewers);
    remountWith(() => result, undefined, { owner, owners, teamMembers });
    await afterDebounce();
    return allListed();
  };
  const reviewingForCore: PrReviewer = { token: "@octocat", teams: ["@o/core"], codeOwner: false };
  // Stands in for review_requests, or a team's members, never answering.
  const neverRead = new Promise<never>(() => {});

  it("lists only the owner's files once the code owners land", async () => {
    const listed = await narrowed(
      Promise.resolve(ownedBy({ "src/lib.rs": "@OctoCat", "src/engine.rs": "@hubot" })),
    );
    expect(listed).toEqual(["src/lib.rs"]);
  });

  it("lists the files of a team the owner reviews for too", async () => {
    const listed = await narrowed(
      Promise.resolve(ownedBy({ "src/lib.rs": "@o/core", "src/engine.rs": "@hubot" })),
      Promise.resolve([reviewingForCore]),
    );
    expect(listed).toEqual(["src/lib.rs"]);
  });

  describe("for a user who isn't a PR reviewer", () => {
    const frontendLists =
      (...members: string[]): TeamMembersOf =>
      async (team) =>
        team === "@o/frontend" ? { total: members.length, members } : undefined;

    it("lists the files of a team whose members list them", async () => {
      const listed = await narrowed(
        Promise.resolve(ownedBy({ "src/lib.rs": "@o/frontend", "src/engine.rs": "@hubot" })),
        Promise.resolve([]),
        "@other-user",
        frontendLists("sandbox-user", "Other-User"),
      );
      expect(listed).toEqual(["src/lib.rs"]);
    });

    it("lists their own files with their member teams'", async () => {
      const listed = await narrowed(
        Promise.resolve(
          ownedBy({ "src/lib.rs": "@o/frontend", "src/engine.rs": "@octocat", "src/x.rs": "@x" }),
        ),
        Promise.resolve([]),
        "@octocat",
        frontendLists("octocat"),
      );
      expect(listed.toSorted()).toEqual(["src/engine.rs", "src/lib.rs"]);
    });

    it("asks each owning team's members once", async () => {
      const teamMembers = vi.fn(frontendLists("octocat"));
      await narrowed(
        Promise.resolve(ownedBy({ "src/lib.rs": "@o/frontend", "src/engine.rs": "@o/frontend" })),
        Promise.resolve([]),
        "@octocat",
        teamMembers,
      );
      expect(teamMembers.mock.calls).toEqual([["@o/frontend"]]);
    });

    it("lists only their own files once the members have kept it waiting 10 s", async () => {
      await narrowed(
        Promise.resolve(ownedBy({ "src/lib.rs": "@o/frontend", "src/engine.rs": "@octocat" })),
        Promise.resolve([]),
        "@octocat",
        () => neverRead,
      );
      await vi.advanceTimersByTimeAsync(10_000);

      expect(allListed()).toEqual(["src/engine.rs"]);
    });
  });

  it("lists the owner's own files, with no member teams, when the PR reviewers can't be read", async () => {
    const listed = await narrowed(
      Promise.resolve(ownedBy({ "src/lib.rs": "@o/core", "src/engine.rs": "@octocat" })),
      Promise.resolve(undefined),
    );
    expect(listed).toEqual(["src/engine.rs"]);
  });

  it("lists a team's files without waiting on the PR reviewers", async () => {
    const listed = await narrowed(
      Promise.resolve(ownedBy({ "src/lib.rs": "@o/core", "src/engine.rs": "@octocat" })),
      neverRead,
      "@o/core",
    );
    expect(listed).toEqual(["src/lib.rs"]);
  });

  it("lists a user's own files, with no member teams, once the PR reviewers have kept it waiting 10 s", async () => {
    const before = await narrowed(
      Promise.resolve(ownedBy({ "src/lib.rs": "@o/core", "src/engine.rs": "@octocat" })),
      neverRead,
    );
    await vi.advanceTimersByTimeAsync(10_000);

    expect(before).toEqual([]);
    expect(allListed()).toEqual(["src/engine.rs"]);
  });

  it("lists every file once the code owners have kept it waiting 10 s", async () => {
    await narrowed(neverRead, Promise.resolve([]));
    await vi.advanceTimersByTimeAsync(10_000);

    expect(allListed()).toHaveLength(readChangedFiles(document.body).length);
  });

  it("lists every file when the code owners can't be read", async () => {
    const listed = await narrowed(Promise.resolve(undefined));
    expect(listed.toSorted()).toEqual(
      readChangedFiles(document.body)
        .map(({ path }) => path)
        .toSorted(),
    );
  });

  it("lists every file, asking no team's members, once the reads have stopped", async () => {
    const teamMembers = vi.fn<TeamMembersOf>(async () => undefined);
    const stopped = new AbortController();
    stopped.abort();
    remountWith(() => result, undefined, {
      owner: "@octocat",
      owners: pendingOwnersOf(
        Promise.resolve(ownedBy({ "src/lib.rs": "@o/frontend" })),
        Promise.resolve([]),
        stopped.signal,
      ),
      teamMembers,
    });
    await afterDebounce();

    expect(teamMembers).not.toHaveBeenCalled();
    expect(allListed()).toHaveLength(readChangedFiles(document.body).length);
  });

  it("lists every file when no code owners are read", async () => {
    expect(await narrowed()).toHaveLength(readChangedFiles(document.body).length);
  });
});

describe("an owner filter that stops and starts showing", () => {
  const every = () =>
    readChangedFiles(document.body)
      .map(({ path }) => path)
      .toSorted();
  const libOwned = (): PendingOwnership =>
    pendingOwnersOf(
      Promise.resolve(
        new Map([
          ["src/lib.rs", { owners: [codeOwnerOf("@octocat")], ownedByViewer: false }],
          ["src/engine.rs", { owners: [codeOwnerOf("@hubot")], ownedByViewer: false }],
        ]),
      ),
      Promise.resolve([]),
    );
  const hiddenEntries = () => document.querySelectorAll("[data-gh-prism-hidden]");
  const hideRules = () =>
    [...document.querySelectorAll("style")].filter((style) =>
      style.textContent?.includes("[data-path-digest="),
    );
  const shieldRules = () =>
    [...document.querySelectorAll<HTMLElement>(".gh-prism-tree")].flatMap((host) =>
      [...(host.shadowRoot?.querySelectorAll("style") ?? [])].filter((style) =>
        style.textContent?.includes("[data-item-shield="),
      ),
    );
  let sidebar: AbortController;

  const visit = (intent: PendingIntent, owners?: PendingOwnership) => {
    const mounted = visitWith(intent, { owner: "@octocat", owners });
    sidebar = new AbortController();
    mounted.showSidebar(sidebar.signal);
    return mounted;
  };
  /** A landed page showing `src/lib.rs`'s owner's filter until `shown` aborts. */
  const showingLibOwned = async () => {
    const owners = libOwned();
    const { showOwners } = visit(() => result, owners);
    const shown = new AbortController();
    showOwners(shown.signal, owners);
    await afterDebounce();
    return { owners, showOwners, shown };
  };

  mountsDiffsUntil(() => sidebar);

  it("lists every file at once, with no hold, when the page isn't narrowed with its owner's reads", async () => {
    visit(() => result);
    await Promise.resolve();

    expect(allListed().toSorted()).toEqual(every());
  });

  it("lists every file again at once once the filter stops showing, unhiding the diffs it hid", async () => {
    const { shown } = await showingLibOwned();
    expect(allListed()).toEqual(["src/lib.rs"]);
    expect(hiddenEntries().length).toBeGreaterThan(0);
    expect(hideRules()).not.toEqual([]);

    shown.abort();

    expect(allListed().toSorted()).toEqual(every());
    expect(hiddenEntries()).toHaveLength(0);
    expect(hideRules()).toEqual([]);
  });

  it("narrows a landed page to its owner once the filter shows again, without going pending", async () => {
    const { owners, showOwners, shown } = await showingLibOwned();
    shown.abort();

    showOwners(new AbortController().signal, owners);
    expect(progressBar()).toBeNull();
    await vi.advanceTimersByTimeAsync(0);

    expect(allListed()).toEqual(["src/lib.rs"]);
    expect(progressBar()).toBeNull();
  });

  it("drops the sidebar's code owner shields when they stop showing", async () => {
    const { shown } = await showingLibOwned();
    expect(shieldRules()).not.toEqual([]);

    shown.abort();
    await afterDebounce();

    expect(shieldRules()).toEqual([]);
  });

  it("lists every file, with no 10 s wait, when the filter stops showing while intent is pending", async () => {
    const pending = pendingIntent();
    const neverRead = new Promise<never>(() => {});
    const owners = pendingOwnersOf(neverRead, neverRead);
    const { showOwners } = visit(pending.intent, owners);
    const shown = new AbortController();
    showOwners(shown.signal, owners);

    shown.abort();
    pending.resolve(result);
    await afterDebounce();

    expect(allListed().toSorted()).toEqual(every());
  });

  it("keeps the filter a later showing set when the first landing settles", async () => {
    const pending = pendingIntent();
    const first = pendingOwnersOf(new Promise<never>(() => {}));
    const { showOwners } = visit(pending.intent, first);

    const later = libOwned();
    showOwners(new AbortController().signal, later);
    await afterDebounce();
    pending.resolve(result);
    await afterDebounce();

    expect(allListed()).toEqual(["src/lib.rs"]);
  });

  it("keeps its owner's filter when it stops and starts showing again before intent lands", async () => {
    const pending = pendingIntent();
    const owners = libOwned();
    const { showOwners } = visit(pending.intent, owners);
    const first = new AbortController();
    showOwners(first.signal, owners);

    first.abort();
    showOwners(new AbortController().signal, owners);
    await afterDebounce();
    pending.resolve(result);
    await afterDebounce();

    expect(allListed()).toEqual(["src/lib.rs"]);
  });
});

describe("a visit's sidebar shown on its own signal", () => {
  const landing = landedWith(new Map([["src/lib.rs", whole("docs")]]));
  const covered = () => document.documentElement.dataset.ghPrismDiffs === "covered";
  const ordered = () =>
    [...(diffList().firstElementChild?.children ?? [])].filter(
      (entry) => entry instanceof HTMLElement && entry.style.order !== "",
    );
  let sidebar: AbortController;
  let landHash: ReturnType<typeof vi.fn<() => void>>;

  const visit = (intent: PendingIntent) => {
    landHash = vi.fn<() => void>();
    return visitWith(intent, { landHash });
  };
  const show = ({ showSidebar }: ReturnType<typeof visit>) => {
    sidebar = new AbortController();
    showSidebar(sidebar.signal);
  };

  mountsDiffsUntil(() => sidebar);

  it("lists the sections and orders the diffs at once when shown after intent lands", async () => {
    const mounted = visit(() => landing);
    await afterDebounce();
    expect(view()).toBeNull();

    show(mounted);

    expect(covered()).toBe(false);
    expect(filesIn("docs")).toContain("src/lib.rs");
    expect(ordered()).not.toHaveLength(0);
    await afterDebounce();
    expect(covered()).toBe(false);
  });

  it("shows the progress bar when shown while intent is pending, then lands", async () => {
    const pending = pendingIntent();
    const mounted = visit(pending.intent);
    pending.progress({ checked: 1, total: 3 });

    show(mounted);
    expect(progressBar()?.getAttribute("aria-valuenow")).toBe("1");

    pending.resolve(landing);
    await afterDebounce();
    expect(progressBar()).toBeNull();
    expect(filesIn("docs")).toContain("src/lib.rs");
  });

  it("leaves GitHub's tree, diff order, and the diffstat once its signal aborts", async () => {
    const mounted = visit(() => landing);
    show(mounted);
    await afterDebounce();
    const diffstat = document.querySelector(".gh-prism-diffstat");
    expect(diffstat).toBeInstanceOf(HTMLElement);

    sidebar.abort();

    expect(view()).toBeNull();
    expect(ordered()).toHaveLength(0);
    expect(document.querySelector(".gh-prism-diffstat")).toBe(diffstat);
  });

  it("brings the sections and the order back when shown again", async () => {
    const mounted = visit(() => landing);
    show(mounted);
    await afterDebounce();
    sidebar.abort();

    show(mounted);

    expect(filesIn("docs")).toContain("src/lib.rs");
    expect(ordered()).not.toHaveLength(0);
  });

  it("re-lists a native tree change after a re-show, but not a change inside the sidebar", async () => {
    const mounted = visit(() => landing);
    show(mounted);
    await afterDebounce();
    sidebar.abort();
    show(mounted);
    await afterDebounce();
    const reads = vi.mocked(readChangedFiles).mock.calls.length;

    view()?.append(document.createElement("span"));
    await afterDebounce();
    expect(vi.mocked(readChangedFiles).mock.calls.length).toBe(reads);

    addNativeFile("src/new.rs", "src/lib.rs");
    await afterDebounce();
    expect(vi.mocked(readChangedFiles).mock.calls.length).toBeGreaterThan(reads);
  });

  it("draws its sections in the narrow layout's overlay when shown while it is open", async () => {
    const mounted = visit(() => landing);
    const overlay = openOverlay();
    await afterDebounce();

    show(mounted);

    expect(view()?.nextElementSibling).toBe(overlay.querySelector('ul[role="tree"]'));
  });

  it("uncovers the diffs and lands the hash once when its signal aborts mid-read", async () => {
    const pending = pendingIntent();
    const mounted = visit(pending.intent);
    show(mounted);
    expect(covered()).toBe(true);

    sidebar.abort();
    expect(covered()).toBe(false);
    expect(landHash).toHaveBeenCalledOnce();

    pending.resolve(landing);
    await afterDebounce();
    show(mounted);
    await afterDebounce();
    sidebar.abort();
    controller.abort();
    expect(landHash).toHaveBeenCalledOnce();
  });

  it("shows a file viewed while it was off, once shown again", async () => {
    loadViewedFixture();
    page = foundPage();
    const mounted = visit(() => landing);
    show(mounted);
    await afterDebounce();
    sidebar.abort();

    const toggle = byId(VIEWED_LIB_RS).querySelector('button[aria-label$="Viewed"]');
    toggle?.setAttribute("aria-pressed", "true");
    toggle?.setAttribute("aria-label", "Viewed");
    await vi.advanceTimersByTimeAsync(0);
    byId(VIEWED_LIB_RS).parentElement?.remove();
    await afterDebounce();
    show(mounted);

    const row = rowIn("docs", "src/lib.rs");
    expect(getComputedStyle(row).getPropertyValue("--gh-prism-viewed").trim()).toBe("1");
  });

  it("re-lists nothing when shown and hidden after landing", async () => {
    const mounted = visit(() => landing);
    await afterDebounce();
    const reads = vi.mocked(readChangedFiles).mock.calls.length;

    show(mounted);
    await afterDebounce();
    sidebar.abort();
    await afterDebounce();

    expect(vi.mocked(readChangedFiles).mock.calls.length).toBe(reads);
  });

  it("leaves the hash to GitHub when its signal aborts mid-read over a virtualized list", () => {
    diffList().insertAdjacentHTML(
      "beforeend",
      '<div data-index="0"><div role="region"></div></div>',
    );
    const mounted = visit(pendingIntent().intent);
    show(mounted);

    sidebar.abort();

    expect(landHash).not.toHaveBeenCalled();
  });

  it("leaves the hash to the next page when the page goes mid-read", () => {
    const mounted = visit(pendingIntent().intent);
    show(mounted);

    controller.abort();

    expect(landHash).not.toHaveBeenCalled();
  });
});

describe("showHeaderTab", () => {
  const landed = landedWith(
    new Map([["src/lib.rs", whole("docs")]]),
    new Map([["src/lib.rs", { added: 3, removed: 1 }]]),
  );
  const diffstat = { choice: { view: "breakout" as const }, save: () => {}, setting: alwaysOn };
  const counter = () => document.querySelector(".gh-prism-diffstat");
  const headerPage = () => {
    const found = findHeaderPage(document);
    if (!found) throw new Error("fixture lacks the header's counter slot");
    return found;
  };

  beforeEach(() => loadHeaderFixture());

  it("mounts the counter once intent lands, and at once on a page that replaces it after", async () => {
    const pending = pendingIntent();
    const intent = shareIntent(pending.intent);
    showHeaderTab(headerPage(), controller.signal, { intent, diffstat });

    pending.resolve(landed);
    await vi.runAllTimersAsync();
    expect(counter()).not.toBeNull();

    controller.abort();
    loadHeaderFixture();
    const replaced = new AbortController();
    showHeaderTab(headerPage(), replaced.signal, { intent, diffstat });
    await vi.runAllTimersAsync();

    expect(counter()?.isConnected).toBe(true);
    replaced.abort();
  });

  it("holds up the pull request's last breakout while intent is pending", () => {
    const choice: DiffstatChoice = {
      view: "breakout",
      held: { pr: "o/r#1", landing: landingOf(landed) },
    };

    showHeaderTab(headerPage(), controller.signal, {
      intent: pendingIntent().intent,
      diffstat: { choice, save: () => {}, setting: alwaysOn, pr: "o/r#1" },
    });

    expect(counter()).not.toBeNull();
  });

  it("mounts nothing on a page dropped before intent lands", async () => {
    const pending = pendingIntent();
    showHeaderTab(headerPage(), controller.signal, { intent: pending.intent, diffstat });

    controller.abort();
    pending.resolve(landed);
    await vi.runAllTimersAsync();

    expect(counter()).toBeNull();
  });

  it("logs a read that rejects and mounts nothing", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    showHeaderTab(headerPage(), controller.signal, {
      intent: () => Promise.reject(new Error("offline")),
      diffstat,
    });

    await vi.runAllTimersAsync();

    expect(consoleError).toHaveBeenCalledOnce();
    expect(counter()).toBeNull();
    consoleError.mockRestore();
  });
});
