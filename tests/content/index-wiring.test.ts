// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import type { ContentScriptContext } from "wxt/utils/content-script-context";
import { storage } from "wxt/utils/storage";
import contentScript from "../../entrypoints/content";
import { showCommitMessage } from "../../entrypoints/content/commit/message-view";
import { showStepLinks } from "../../entrypoints/content/commit/step-links";
import {
  type ConversationChoice,
  type ConversationPanel,
  conversationPanel,
} from "../../entrypoints/content/conversation/panel";
import { showReviewerFiles } from "../../entrypoints/content/conversation/reviewer-files";
import {
  findFilesCommentAuthors,
  findFilesPage,
  findFilesToolbar,
  findLayoutGear,
} from "../../entrypoints/content/files-page";
import { followSettings, mountWhileOn } from "../../entrypoints/content/live-settings";
import { showOwnerSection } from "../../entrypoints/content/sidebar/owner-section";
import { dockSidebar, type Side } from "../../entrypoints/content/sidebar/side";
import { showHeaderTab, showVisit } from "../../entrypoints/content/visit/land";
import {
  readCodeOwners,
  readOwnership,
  readReviewersWithTeams,
} from "../../utils/github/code-owners";
import { readFilesRoute } from "../../utils/github/files-route";
import { readNextCommit } from "../../utils/github/next-commit";
import { connectPrData, type PrDataClient } from "../../utils/github/pr-port";
import type { PrRef } from "../../utils/github/pr-ref";
import { type LandedIntent, storedFileIntents, storedIntents } from "../../utils/intent/cache";
import { intentFor } from "../../utils/intent/read";
import {
  type CommitMessageView,
  commitGuideIntroSeen,
  type DiffstatView,
  onboarded,
  whatsNewSeen,
} from "../../utils/prefs";
import { defineSwitch, SETTINGS } from "../../utils/settings";
import commitToolbar from "../fixtures/commit-page-toolbar.html?raw";
import { routedFetch } from "../fixtures/fetch";
import {
  byId,
  loadClassicCommentsFixture,
  loadClassicFixture,
  loadCommentsFixture,
  loadCommitFilterFixture,
  loadCommitFixture,
  loadFixture,
  loadHeaderFixture,
  loadViewedFixture,
  mountEveryDiff,
  VIEWED_APP_TOML,
} from "../fixtures/files-page";
import prRename from "../fixtures/files-page-diff-rename.html?raw";
import prSplit from "../fixtures/files-page-diff-split.html?raw";
import prToolbar from "../fixtures/files-page-toolbar.html?raw";
import { landedWith } from "../fixtures/intent";
import { installLayoutMenu } from "../fixtures/layout-menu";
import commitLayoutMenu from "../fixtures/layout-menu-commit.html?raw";
import prLayoutMenu from "../fixtures/layout-menu-pr.html?raw";
import { stubResizeObserver } from "../fixtures/resize-observer";
import { setViewport } from "../fixtures/viewport";
import { sheetsStyling } from "../fixtures/visit";

// happy-dom has no Popover API.
HTMLElement.prototype.showPopover = () => {};
HTMLElement.prototype.hidePopover = () => {};

// Only leaves are faked: intentFor needs a port fakeBrowser lacks; the views' DOM has own tests.
vi.mock(import("../../utils/intent/read"), async (importOriginal) => ({
  ...(await importOriginal()),
  intentFor: vi.fn(() => new Promise<never>(() => {})),
}));
vi.mock(import("../../utils/github/code-owners"), async (importOriginal) => {
  const original = await importOriginal();
  const readCodeOwners = vi.fn<typeof original.readCodeOwners>(() => new Promise<never>(() => {}));
  const readReviewersWithTeams = vi.fn<typeof original.readReviewersWithTeams>(
    () => new Promise<never>(() => {}),
  );
  return {
    ...original,
    readCodeOwners,
    readReviewersWithTeams,
    readOwnership: vi.fn(() => new Promise<never>(() => {})),
    // Reads through the mocks above, which a module's own calls would bypass.
    readPendingOwnership: (diff, reads) => {
      const codeOwners = readCodeOwners(diff, reads.fetchFn, reads.signal);
      return {
        codeOwners,
        prReviewers: readReviewersWithTeams(diff, codeOwners, reads),
        until: reads.signal,
      };
    },
  };
});
vi.mock(import("../../entrypoints/content/conversation/reviewer-files"), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, showReviewerFiles: vi.fn(actual.showReviewerFiles) };
});
vi.mock(import("../../entrypoints/content/visit/land"), async (importOriginal) => ({
  ...(await importOriginal()),
  showVisit: vi.fn((_page, _signal, { intent }) => {
    void intent(() => {});
    return { startStructural: () => {}, showSidebar: () => {}, showOwners: () => {} };
  }),
  showHeaderTab: vi.fn((_page, _signal, { intent }) => void intent(() => {})),
}));
vi.mock(import("../../entrypoints/content/commit/message-view"), async (importOriginal) => ({
  ...(await importOriginal()),
  showCommitMessage: vi.fn(),
}));
vi.mock(import("../../utils/github/next-commit"), async (importOriginal) => ({
  ...(await importOriginal()),
  readNextCommit: vi.fn(() => new Promise<never>(() => {})),
}));
vi.mock(import("../../entrypoints/content/commit/step-links"), async (importOriginal) => ({
  ...(await importOriginal()),
  showStepLinks: vi.fn(),
}));
vi.mock(import("../../entrypoints/content/sidebar/owner-section"), async (importOriginal) => ({
  ...(await importOriginal()),
  showOwnerSection: vi.fn(),
}));
vi.mock(import("../../entrypoints/content/sidebar/side"), async (importOriginal) => ({
  ...(await importOriginal()),
  dockSidebar: vi.fn(),
}));

vi.mock(import("../../entrypoints/content/live-settings"), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, followSettings: vi.fn(actual.followSettings) };
});

vi.mock(import("../../entrypoints/content/conversation/panel"), async (importOriginal) => ({
  ...(await importOriginal()),
  conversationPanel: vi.fn(),
}));
vi.mock(import("../../utils/github/pr-port"), async (importOriginal) => ({
  ...(await importOriginal()),
  connectPrData: vi.fn(),
}));

/** A port client whose reads never settle. */
const fakeClient = (): PrDataClient => ({
  files: () => new Promise(() => {}),
  fileContent: () => new Promise(() => {}),
  filePrefix: () => new Promise(() => {}),
  structural: () => new Promise(() => {}),
  commitSizes: () => new Promise(() => {}),
  close: vi.fn(),
});

const PR = "/o/r/pull/1/changes";
let controller: AbortController;
const run = () => {
  const { signal } = controller;
  const onInvalidated = (cb: () => void) => signal.addEventListener("abort", cb);
  return contentScript.main({ signal, onInvalidated } as ContentScriptContext);
};
const docked = () => vi.mocked(dockSidebar).mock.calls.map(([, , options]) => options);
// At call time: a saved view read after the first page mounts would fix up the shared choice.
const recordFirstCommitView = () => {
  const views: CommitMessageView[] = [];
  vi.mocked(showCommitMessage).mockImplementationOnce((_page, _signal, { choice }) => {
    views.push(choice.view);
  });
  return views;
};
// Runs the MutationObserver's pending microtask, and no timer.
const afterMutations = () => vi.advanceTimersByTimeAsync(0);
const FILES_PAGES = [
  { page: "a pull request", path: PR, load: loadFixture },
  { page: "a commit", path: "/o/r/commit/dd95cdc", load: loadCommitFixture },
] as const;
async function useRealShowVisit(): Promise<void> {
  const actual = await vi.importActual<typeof import("../../entrypoints/content/visit/land")>(
    "../../entrypoints/content/visit/land",
  );
  vi.mocked(showVisit).mockImplementation(actual.showVisit);
}

beforeEach(async () => {
  fakeBrowser.reset();
  await fakeBrowser.storage.sync.set({ onboarded: true });
  vi.resetAllMocks();
  // main reads the version on every run; fakeBrowser leaves runtime.getManifest unmocked.
  vi.spyOn(fakeBrowser.runtime, "getManifest").mockReturnValue({
    manifest_version: 3,
    name: "gh-prism",
    version: "0.0.0",
  });
  vi.useFakeTimers();
  history.replaceState(null, "", PR);
  loadFixture();
  controller = new AbortController();
});

afterEach(() => {
  controller.abort();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("content script", () => {
  it.each<{ saved?: unknown; opens: Side }>([
    { saved: "left", opens: "left" },
    { saved: "up", opens: "right" },
    { opens: "right" },
  ])(
    "opens the sidebar on the $opens from the first page (saved: $saved)",
    async ({ saved, opens }) => {
      // Raw key on purpose, so the test outlives a move to typed storage items.
      if (saved !== undefined) await fakeBrowser.storage.sync.set({ sidebarSide: saved });

      const sides: Side[] = [];
      // At call time: a saved side read after the first page docks would fix up the shared choice.
      vi.mocked(dockSidebar).mockImplementationOnce((_page, _signal, { choice }) => {
        sides.push(choice.side);
      });

      await run();

      expect(sides).toEqual([opens]);
    },
  );

  it("opens on the right, the breakout, and the rendered message and mounts when reading saved choices fails", async () => {
    const failure = new Error("context invalidated");
    vi.spyOn(fakeBrowser.storage.sync, "get").mockRejectedValue(failure);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const sides: Side[] = [];
    vi.mocked(dockSidebar).mockImplementationOnce((_page, _signal, { choice }) => {
      sides.push(choice.side);
    });
    const views = recordFirstCommitView();

    await run();

    expect(sides).toEqual(["right"]);
    expect(views).toEqual(["rendered"]);
    expect(showVisit).toHaveBeenCalledOnce();
    expect(vi.mocked(showVisit).mock.calls[0]?.[2].diffstat.choice.view).toBe("breakout");
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), failure);
  });

  it.each<{ saved?: unknown; width: number }>([
    { saved: 500, width: 500 },
    { saved: "wide", width: 640 },
    { width: 640 },
  ])(
    "sizes the file tree overlay at $width from the first page (saved: $saved)",
    async ({ saved, width }) => {
      if (saved !== undefined) await fakeBrowser.storage.local.set({ filesOverlayWidth: saved });
      const widths: number[] = [];
      vi.mocked(dockSidebar).mockImplementationOnce((_page, _signal, { overlayWidth }) => {
        widths.push(overlayWidth.width);
      });

      await run();

      expect(widths).toEqual([width]);
    },
  );

  it("saves the file tree overlay width the user picks", async () => {
    await run();

    docked()[0]?.saveOverlayWidth(700);

    await vi.waitFor(async () =>
      expect(await fakeBrowser.storage.local.get("filesOverlayWidth")).toEqual({
        filesOverlayWidth: 700,
      }),
    );
  });

  it("saves the side the user picks", async () => {
    await run();
    docked()[0]?.save("left");
    await vi.waitFor(async () =>
      expect(await fakeBrowser.storage.sync.get("sidebarSide")).toEqual({ sidebarSide: "left" }),
    );
  });

  it("logs a failed save instead of throwing it", async () => {
    const failure = new Error("quota");
    vi.spyOn(fakeBrowser.storage.sync, "set").mockRejectedValue(failure);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    await run();
    docked()[0]?.save("left");

    await vi.waitFor(() => expect(consoleError).toHaveBeenCalledWith(expect.any(String), failure));
  });

  it.each<{ saved?: unknown; opens: DiffstatView }>([
    { saved: "total", opens: "total" },
    { saved: "sideways", opens: "breakout" },
    { opens: "breakout" },
  ])(
    "opens the header counter on the $opens from the first page (saved: $saved)",
    async ({ saved, opens }) => {
      // Raw key on purpose, so the test outlives a move to typed storage items.
      if (saved !== undefined) await fakeBrowser.storage.sync.set({ diffstatView: saved });
      const views: DiffstatView[] = [];
      vi.mocked(showVisit).mockImplementationOnce((_page, _signal, { diffstat }) => {
        views.push(diffstat.choice.view);
        return { startStructural: () => {}, showSidebar: () => {}, showOwners: () => {} };
      });

      await run();

      expect(views).toEqual([opens]);
    },
  );

  it.each<{ saved?: unknown; opens: CommitMessageView }>([
    { saved: "plaintext", opens: "plaintext" },
    { saved: "raw", opens: "rendered" },
    { opens: "rendered" },
  ])("opens a commit's message on the $opens view (saved: $saved)", async ({ saved, opens }) => {
    // Raw key on purpose, so the test outlives a move to typed storage items.
    if (saved !== undefined) await fakeBrowser.storage.sync.set({ commitMessageView: saved });
    history.replaceState(null, "", "/o/r/commit/dd95cdc");
    loadCommitFixture();
    const views = recordFirstCommitView();

    await run();

    expect(views).toEqual([opens]);
  });

  it.each<{ saved?: unknown; hidden: boolean }>([
    { saved: true, hidden: true },
    { saved: "yes", hidden: false },
    { hidden: false },
  ])("opens a commit's message hidden: $hidden (saved: $saved)", async ({ saved, hidden }) => {
    // Raw key on purpose, so the test outlives a move to typed storage items.
    if (saved !== undefined) await fakeBrowser.storage.sync.set({ commitMessageHidden: saved });
    history.replaceState(null, "", "/o/r/commit/dd95cdc");
    loadCommitFixture();

    await run();

    expect(vi.mocked(showCommitMessage).mock.calls[0]?.[2].visit.hidden).toBe(hidden);
  });

  it.each<{ pinned?: unknown; left?: unknown; viewport: number; open: boolean }>([
    { pinned: true, left: true, viewport: 1400, open: true },
    { pinned: true, left: false, viewport: 1400, open: false },
    { pinned: true, viewport: 1400, open: false },
    { pinned: true, left: true, viewport: 1024, open: false },
    { pinned: "yes", left: true, viewport: 1400, open: false },
    { left: true, viewport: 1400, open: false },
  ])(
    "on a full load, opens the Conversation panel only when left open and pinned and the window fits it (pinned: $pinned, open: $left, $viewport px)",
    async ({ pinned, left, viewport, open }) => {
      // Raw keys on purpose, so the test outlives a move to typed storage items.
      if (pinned !== undefined) await fakeBrowser.storage.sync.set({ conversationPinned: pinned });
      if (left !== undefined) await fakeBrowser.storage.sync.set({ conversationOpen: left });
      await fakeBrowser.storage.local.set({ conversationWidth: 520 });
      setViewport({ width: viewport, height: 768 });
      onTestFinished(() => setViewport({ width: 1024, height: 768 }));
      const choices: ConversationChoice[] = [];
      vi.mocked(conversationPanel).mockImplementationOnce((_doc, { choice }) => {
        choices.push({ ...choice });
        return undefined as unknown as ConversationPanel;
      });

      await run();

      expect(choices).toEqual([{ open, pinned: pinned === true, width: 520 }]);
    },
  );

  it("saves the Conversation panel's pin and width", async () => {
    await run();
    const [[, options] = []] = vi.mocked(conversationPanel).mock.calls;
    options?.savePinned(true);
    options?.saveWidth(600);

    await vi.waitFor(async () => {
      expect(await fakeBrowser.storage.sync.get("conversationPinned")).toEqual({
        conversationPinned: true,
      });
      expect(await fakeBrowser.storage.local.get("conversationWidth")).toEqual({
        conversationWidth: 600,
      });
    });
  });

  it("carries a commit's message view to the next commit in the tab", async () => {
    history.replaceState(null, "", "/o/r/commit/dd95cdc");
    loadCommitFixture();
    await run();

    history.pushState(null, "", "/o/r/commit/4f0a580");
    loadCommitFixture("mention");
    document.dispatchEvent(new Event("soft-nav:end"));
    await afterMutations();

    const calls = vi.mocked(showCommitMessage).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1]?.[2].choice).toBe(calls[0]?.[2].choice);
  });

  it("saves the commit message view the user picks", async () => {
    history.replaceState(null, "", "/o/r/commit/dd95cdc");
    loadCommitFixture();

    await run();
    vi.mocked(showCommitMessage).mock.calls[0]?.[2].save("plaintext");

    await vi.waitFor(async () =>
      expect(await fakeBrowser.storage.sync.get("commitMessageView")).toEqual({
        commitMessageView: "plaintext",
      }),
    );
  });

  it("logs a failed commit message view save instead of throwing it", async () => {
    const failure = new Error("quota");
    vi.spyOn(fakeBrowser.storage.sync, "set").mockRejectedValue(failure);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    history.replaceState(null, "", "/o/r/commit/dd95cdc");
    loadCommitFixture();

    await run();
    vi.mocked(showCommitMessage).mock.calls[0]?.[2].save("plaintext");

    await vi.waitFor(() => expect(consoleError).toHaveBeenCalledWith(expect.any(String), failure));
  });

  it("opens a commit, after a reload, on the view a pull request switched to", async () => {
    await run();
    vi.mocked(showVisit).mock.calls[0]?.[2].diffstat.save("total");
    await vi.waitFor(async () =>
      expect(await fakeBrowser.storage.sync.get("diffstatView")).toEqual({ diffstatView: "total" }),
    );

    controller.abort();
    controller = new AbortController();
    history.replaceState(null, "", "/o/r/commit/dd95cdc");
    loadCommitFixture();
    await run();

    expect(showVisit).toHaveBeenCalledTimes(2);
    expect(vi.mocked(showVisit).mock.calls.at(-1)?.[2].diffstat.choice.view).toBe("total");
  });

  describe("Structural mode", () => {
    const structuralOf = (call: number) => vi.mocked(showVisit).mock.calls.at(call)?.[2].structural;
    const rerender = async () => {
      const sidebar = byId("pr-file-tree");
      sidebar.replaceWith(sidebar.cloneNode(true));
      await afterMutations();
    };

    beforeEach(() => {
      vi.mocked(connectPrData).mockImplementation(fakeClient);
    });

    it.each<{ saved?: unknown; on: boolean }>([
      { on: false },
      { saved: false, on: false },
      { saved: "true", on: false },
      { saved: 1, on: false },
      { saved: true, on: true },
    ])("shows Structural mode: $on (saved: $saved)", async ({ saved, on }) => {
      // Raw key on purpose, so the test outlives a move to typed storage items.
      if (saved !== undefined) await fakeBrowser.storage.sync.set({ structuralMode: saved });

      await run();

      expect(structuralOf(0) !== undefined).toBe(on);
      expect(connectPrData).not.toHaveBeenCalled();
    });

    it("opens off when reading the saved choice fails", async () => {
      await fakeBrowser.storage.sync.set({ structuralMode: true });
      vi.spyOn(fakeBrowser.storage.sync, "get").mockRejectedValue(new Error("invalidated"));
      vi.spyOn(console, "error").mockImplementation(() => {});

      await run();

      expect(structuralOf(0)).toBeUndefined();
    });

    it("asks a visit's own port for on-screen files, closed on the next visit", async () => {
      await fakeBrowser.storage.sync.set({ structuralMode: true });
      await run();
      const first = structuralOf(0);

      first?.files.request(["a.ts"]);
      const firstAsked = vi.mocked(connectPrData).mock.calls.slice();
      history.pushState(null, "", "/o/r/pull/2/changes");
      document.dispatchEvent(new Event("soft-nav:end"));
      await afterMutations();
      const next = structuralOf(-1);
      next?.files.request(["a.ts"]);

      expect(firstAsked).toEqual([[{ ...readFilesRoute(PR)?.diff, isPublic: false }]]);
      const client = vi.mocked(connectPrData).mock.results[0]?.value as PrDataClient;
      expect(client.close).toHaveBeenCalledOnce();
      expect(next?.files).not.toBe(first?.files);
      expect(connectPrData).toHaveBeenCalledTimes(2);
    });

    it("turns off and saves off once Unified is seen", async () => {
      await fakeBrowser.storage.sync.set({ structuralMode: true });
      await run();
      const mode = structuralOf(0);

      mode?.unifiedSeen();
      await rerender();

      expect(mode?.until.aborted).toBe(true);
      expect(structuralOf(-1)).toBeUndefined();
      await vi.waitFor(async () =>
        expect(await fakeBrowser.storage.sync.get("structuralMode")).toEqual({
          structuralMode: false,
        }),
      );
    });

    it("gives a commit-filtered pull request page no Structural mode", async () => {
      await fakeBrowser.storage.sync.set({ structuralMode: true });
      history.replaceState(null, "", `${PR}/dd95cdc`);

      await run();

      expect(structuralOf(0)).toBeUndefined();
    });

    describe("diff view control", () => {
      const segment = (name: string) =>
        document.querySelector<HTMLButtonElement>(`.gh-prism-diff-view [data-view="${name}"]`);
      const startStructural = vi.fn();

      /** Gives the loaded page `toolbar`, a table drawn as `table`, and GitHub's menu. */
      function withToolbar(toolbar: string, table: string, tables: typeof prTables) {
        const page = findFilesPage(document);
        const row = page && findFilesToolbar(page);
        if (!page || !row) throw new Error("fixture has no toolbar");
        row.outerHTML = toolbar;
        findLayoutGear(page)?.setAttribute("aria-expanded", "false");
        const region = document.createElement("div");
        region.innerHTML = table;
        page.diffs.append(region);
        installLayoutMenu({ menu: prLayoutMenu, tables, signal: controller.signal });
      }
      const prTables = { unified: prRename, split: prSplit };

      beforeEach(() => {
        vi.mocked(showVisit).mockImplementation((_page, _signal, { intent }) => {
          void intent(() => {});
          return { startStructural, showSidebar: () => {}, showOwners: () => {} };
        });
      });

      it.each([
        { name: "a pull request", url: PR, load: loadFixture, toolbar: prToolbar },
        {
          name: "a commit",
          url: "/o/r/commit/dd95cdc",
          load: loadCommitFixture,
          toolbar: commitToolbar,
        },
      ])("mounts on $name's page with a gear", async ({ url, load, toolbar }) => {
        history.replaceState(null, "", url);
        load();
        withToolbar(toolbar, prSplit, prTables);

        await run();

        expect(document.querySelector(".gh-prism-diff-view")).not.toBeNull();
      });

      it("turns the mode on from Structural, saving it and starting the page's mode", async () => {
        withToolbar(prToolbar, prSplit, prTables);
        await run();

        segment("structural")?.click();
        await vi.advanceTimersByTimeAsync(100);

        expect(startStructural).toHaveBeenCalledWith(
          expect.objectContaining({ until: expect.any(AbortSignal) }),
        );
        await vi.waitFor(async () =>
          expect(await fakeBrowser.storage.sync.get("structuralMode")).toEqual({
            structuralMode: true,
          }),
        );
      });

      it("turns the mode off from Unified, saving it and ending the page's mode", async () => {
        await fakeBrowser.storage.sync.set({ structuralMode: true });
        withToolbar(prToolbar, prSplit, prTables);
        await run();
        const mode = structuralOf(0);

        segment("unified")?.click();
        await vi.advanceTimersByTimeAsync(100);

        expect(mode?.until.aborted).toBe(true);
        await vi.waitFor(async () =>
          expect(await fakeBrowser.storage.sync.get("structuralMode")).toEqual({
            structuralMode: false,
          }),
        );
      });

      it("writes nothing to storage for Unified and Split with the mode off", async () => {
        withToolbar(prToolbar, prSplit, prTables);
        await run();
        const write = vi.spyOn(fakeBrowser.storage.sync, "set");

        segment("unified")?.click();
        await vi.advanceTimersByTimeAsync(100);
        segment("split")?.click();
        await vi.advanceTimersByTimeAsync(100);

        expect(segment("split")?.getAttribute("aria-pressed")).toBe("true");
        expect(write).not.toHaveBeenCalled();
      });

      it("disables Structural on a commit-filtered pull request page", async () => {
        history.replaceState(null, "", `${PR}/dd95cdc`);
        withToolbar(prToolbar, prSplit, prTables);

        await run();

        expect(segment("structural")?.getAttribute("aria-disabled")).toBe("true");
      });

      describe("Structural popup", () => {
        const popup = () => document.querySelector(".gh-prism-structural-popup");

        it("shows on a fresh profile's pull request", async () => {
          withToolbar(prToolbar, prSplit, prTables);

          await run();

          expect(popup()).not.toBeNull();
        });

        it.each([
          {
            name: "once dismissed",
            setUp: () => fakeBrowser.storage.local.set({ structuralIntroDismissed: true }),
          },
          {
            name: "while Structural is the saved choice",
            setUp: () => fakeBrowser.storage.sync.set({ structuralMode: true }),
          },
          {
            name: "when its dismissal won't read",
            setUp: () => {
              vi.spyOn(fakeBrowser.storage.local, "get").mockRejectedValue(
                new Error("invalidated"),
              );
              vi.spyOn(console, "error").mockImplementation(() => {});
            },
          },
          {
            name: "on a commit-filtered pull request page",
            setUp: () => history.replaceState(null, "", `${PR}/dd95cdc`),
          },
        ])("shows nothing $name", async ({ setUp }) => {
          await setUp();
          withToolbar(prToolbar, prSplit, prTables);

          await run();

          expect(document.querySelector(".gh-prism-diff-view")).not.toBeNull();
          expect(popup()).toBeNull();
        });

        it("stores its dismissal on this computer", async () => {
          withToolbar(prToolbar, prSplit, prTables);
          await run();

          popup()?.querySelector<HTMLButtonElement>("button")?.click();

          await vi.waitFor(async () =>
            expect(await fakeBrowser.storage.local.get("structuralIntroDismissed")).toEqual({
              structuralIntroDismissed: true,
            }),
          );
        });
      });
    });

    it("gives no page of an off visit Structural mode", async () => {
      await run();
      await rerender();

      expect(showVisit).toHaveBeenCalledTimes(2);
      expect(structuralOf(-1)).toBeUndefined();
    });
  });

  describe("Commit guide", () => {
    const [FIRST, SECOND] = ["a".repeat(40), "b".repeat(40)] as [string, string];
    const listed = JSON.stringify({
      payload: {
        pullRequestsCommitsRoute: {
          commitGroups: [
            { commits: [FIRST, SECOND].map((oid) => ({ oid, shortMessage: `step ${oid[0]}` })) },
          ],
          truncated: false,
        },
      },
    });
    const button = () => document.querySelector<HTMLButtonElement>(".gh-prism-guide-button");
    const visited = () => vi.mocked(showVisit).mock.lastCall?.[2];
    const openOn = (path: string, load: () => void) => {
      history.replaceState(null, "", path);
      load();
    };

    beforeEach(() => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.stubGlobal(
        "fetch",
        routedFetch({
          "https://github.com/o/r/pull/1/commits": () => Promise.resolve(new Response(listed)),
        }),
      );
    });

    it("is off until asked for, reading no commits", async () => {
      await run();

      expect(button()?.getAttribute("aria-pressed")).toBe("false");
      expect(document.querySelector(".gh-prism-guide-row")).toBeNull();
      expect(vi.mocked(fetch).mock.calls.join()).not.toContain("/commits");
    });

    it.each([true, false])("turns on and off at a press, remembered (left on: %s)", async (on) => {
      if (on) await fakeBrowser.storage.sync.set({ commitGuide: true });
      openOn(`${PR}/${FIRST}`, loadCommitFilterFixture);
      await run();
      expect(button()?.getAttribute("aria-pressed")).toBe(String(on));

      button()?.click();

      await vi.waitFor(async () =>
        expect(await fakeBrowser.storage.sync.get("commitGuide")).toEqual({ commitGuide: !on }),
      );
    });

    it("introduces itself until opened, remembered in the user's other browsers", async () => {
      const intro = () => document.querySelector<HTMLButtonElement>(".gh-prism-guide-about");
      await run();
      expect(intro()?.textContent).toBe("New");

      intro()?.click();

      await vi.waitFor(async () =>
        expect(await fakeBrowser.storage.sync.get("commitGuideIntroSeen")).toEqual({
          commitGuideIntroSeen: true,
        }),
      );
    });

    it.each([
      {
        stored: "opened before",
        arrange: () => fakeBrowser.storage.sync.set({ commitGuideIntroSeen: true }),
      },
      {
        stored: "unreadable",
        arrange: () => {
          vi.spyOn(console, "error").mockImplementation(() => {});
          vi.spyOn(commitGuideIntroSeen, "getValue").mockRejectedValueOnce(new Error("no storage"));
        },
      },
    ])("offers its introduction quietly when that is $stored", async ({ arrange }) => {
      await arrange();

      await run();

      expect(document.querySelector(".gh-prism-guide-about")?.textContent).toBe("");
    });

    it("holds its badge back while a new reader is still meeting the sidebar", async () => {
      await fakeBrowser.storage.sync.remove("onboarded");

      await run();

      expect(document.querySelector(".gh-prism-guide-about")?.textContent).toBe("");
    });

    it("stays off when what was saved won't read as on", async () => {
      await fakeBrowser.storage.sync.set({ commitGuide: "yes" });

      await run();

      expect(button()?.getAttribute("aria-pressed")).toBe("false");
    });

    it("lands a commit's own diff, counted as part of its pull request, without Structural", async () => {
      await fakeBrowser.storage.sync.set({ commitGuide: true, structuralMode: true });
      openOn(`${PR}/${FIRST}`, loadCommitFilterFixture);

      await run();

      expect(vi.mocked(intentFor).mock.calls.map(([route]) => route)).toEqual([
        {
          diff: { kind: "commit", owner: "o", repo: "r", headSha: FIRST },
          commitFiltered: false,
        },
      ]);
      expect(visited()?.diffstat).toMatchObject({ partOf: "o/r#1" });
      expect(visited()?.diffstat.pr).toBeUndefined();
      expect(visited()?.structural).toBeUndefined();
    });

    it("lists the commits in the sidebar", async () => {
      await fakeBrowser.storage.sync.set({ commitGuide: true });
      openOn(`${PR}/${FIRST}`, loadCommitFilterFixture);
      const showSidebar = vi.fn();
      vi.mocked(showVisit).mockReturnValueOnce({
        startStructural: () => {},
        showSidebar,
        showOwners: () => {},
      });
      await run();

      const nav = document.createElement("nav");
      showSidebar.mock.lastCall?.[1].commitsIn(nav, new AbortController().signal);

      await vi.waitFor(() =>
        expect(nav.querySelector('[aria-current="step"]')?.textContent).toBe("Step a"),
      );
    });

    it("keeps the page it leaves out of the Viewed state of the commit it goes to", async () => {
      await fakeBrowser.storage.sync.set({ commitGuide: true });
      openOn(PR, loadViewedFixture);
      await run();
      history.replaceState(null, "", `${PR}/${FIRST}`);
      document.dispatchEvent(new Event("soft-nav:end"));
      await vi.waitFor(() => expect(showVisit).toHaveBeenCalledTimes(2));

      loadCommitFilterFixture();
      await vi.waitFor(() => expect(showVisit).toHaveBeenCalledTimes(3));

      const [, leaving, arrived] = vi
        .mocked(showVisit)
        .mock.calls.map(([, , { viewed }]) => viewed);
      expect(leaving).not.toBe(arrived);
      expect(arrived?.offered).toBe(false);
    });
  });

  it("mounts every page of a visit on one shared diff read", async () => {
    await run();
    const sidebar = byId("pr-file-tree");
    sidebar.replaceWith(sidebar.cloneNode(true));
    await afterMutations();

    expect(intentFor).toHaveBeenCalledOnce();
    expect(intentFor).toHaveBeenCalledWith(
      readFilesRoute(PR),
      expect.any(AbortSignal),
      expect.anything(),
      expect.any(Function),
    );

    const shown = vi.mocked(showVisit).mock.calls;
    expect(shown).toHaveLength(2);
    expect(vi.mocked(dockSidebar).mock.calls.map(([page]) => page.sidebar.ownerDocument)).toEqual([
      document,
      document,
    ]);
    expect(docked()[1]?.choice).toBe(docked()[0]?.choice);
    expect(docked()[0]?.guard).toBeTypeOf("function");
    expect(docked()[1]?.guard).toBe(docked()[0]?.guard);
  });

  it("reads the diff afresh on the next visit", async () => {
    await run();
    history.pushState(null, "", "/o/r/pull/2/changes");
    document.dispatchEvent(new Event("soft-nav:end"));
    await afterMutations();

    expect(intentFor).toHaveBeenCalledTimes(2);
    expect(vi.mocked(intentFor).mock.calls[1]?.[0]).toEqual(readFilesRoute("/o/r/pull/2/changes"));
  });

  it("reads a pull request's code owners once per visit, shared by its pages", async () => {
    await run();
    const sidebar = byId("pr-file-tree");
    sidebar.replaceWith(sidebar.cloneNode(true));
    await afterMutations();

    expect(readCodeOwners).toHaveBeenCalledOnce();
    expect(readCodeOwners).toHaveBeenCalledWith(
      readFilesRoute(PR)?.diff,
      expect.any(Function),
      expect.any(AbortSignal),
    );
    const read = vi.mocked(readCodeOwners).mock.results[0]?.value;
    const [first, second] = vi.mocked(showVisit).mock.calls.map(([, , options]) => options.owners);
    expect(first?.codeOwners).toBe(read);
    expect(second).toBe(first);
  });

  it("shields review comment authors from the visit's own code owners and PR reviewers reads", async () => {
    const codeOwners = new Map();
    const prReviewers: Awaited<ReturnType<typeof readReviewersWithTeams>> = [];
    vi.mocked(readCodeOwners).mockResolvedValue(codeOwners);
    vi.mocked(readReviewersWithTeams).mockResolvedValue(prReviewers);
    loadCommentsFixture();

    await run();
    const sidebar = byId("pr-file-tree");
    sidebar.replaceWith(sidebar.cloneNode(true));
    await afterMutations();

    expect(showReviewerFiles).toHaveBeenCalledOnce();
    const [doc, signal, options] = vi.mocked(showReviewerFiles).mock.calls[0] ?? [];
    expect(doc).toBe(document);
    expect(signal?.aborted).toBe(false);
    expect(options?.findAuthors).toBe(findFilesCommentAuthors);
    expect(options?.filter).toBe(vi.mocked(showVisit).mock.calls[0]?.[2].filter);
    expect(await options?.read()).toEqual({ codeOwners, prReviewers });
    expect(readCodeOwners).toHaveBeenCalledOnce();
    expect(readOwnership).not.toHaveBeenCalled();
  });

  it("gives each page's owner section the visit's code owners and PR reviewers", async () => {
    await run();
    const sidebar = byId("pr-file-tree");
    sidebar.replaceWith(sidebar.cloneNode(true));
    await afterMutations();

    const codeOwners = vi.mocked(readCodeOwners).mock.results[0]?.value;
    expect(readReviewersWithTeams).toHaveBeenCalledExactlyOnceWith(
      readFilesRoute(PR)?.diff,
      codeOwners,
      expect.objectContaining({ fetchFn: expect.any(Function), signal: expect.any(AbortSignal) }),
    );
    const given = vi.mocked(showOwnerSection).mock.calls.map(([, , options]) => options);
    expect(given).toHaveLength(2);
    for (const options of given) {
      expect(options.codeOwners).toBe(codeOwners);
      expect(options.prReviewers).toBe(given[0]?.prReviewers);
    }
  });

  /**
   * Runs the content script with the real code owners and PR reviewers reads, answered by
   * `routes`, and returns the options the first page's visit and owner section got.
   */
  const runWithReads = async (routes: Parameters<typeof routedFetch>[0]) => {
    const actual = await vi.importActual<typeof import("../../utils/github/code-owners")>(
      "../../utils/github/code-owners",
    );
    vi.mocked(readCodeOwners).mockImplementation(actual.readCodeOwners);
    vi.mocked(readReviewersWithTeams).mockImplementation(actual.readReviewersWithTeams);
    vi.stubGlobal("fetch", routedFetch(routes));

    await run();

    const [, , visit] = vi.mocked(showVisit).mock.calls[0] ?? [];
    const [, , section] = vi.mocked(showOwnerSection).mock.calls[0] ?? [];
    return { visit, section };
  };
  const answers = (body: unknown) => () => Promise.resolve(new Response(JSON.stringify(body)));

  it("hands each page the PR reviewers with the owning teams a code owner among them is in", async () => {
    const ownershipByPath = { "src/lib.rs": { owners: ["@o/core"], isOwnedByViewer: false } };
    const pendingReviewRequests = [
      { reviewer: { displayLogin: "grace", reviewerType: "User" }, isCodeOwner: true },
    ];

    const { visit, section } = await runWithReads({
      "https://github.com/o/r/pull/1/page_data/codeowners": answers({ ownershipByPath }),
      "https://github.com/o/r/pull/1/page_data/review_requests": answers({ pendingReviewRequests }),
      "https://github.com/orgs/o/teams/core/members": answers({ total: 1, members: ["grace"] }),
    });

    const withTeams = [{ token: "@grace", teams: ["@o/core"], codeOwner: true }];
    await expect(visit?.owners?.prReviewers).resolves.toEqual(withTeams);
    await expect(section?.prReviewers).resolves.toEqual(withTeams);
  });

  it.each([
    ["fails", () => Promise.resolve(new Response("", { status: 404 }))],
    ["never answers", () => new Promise<Response>(() => {})],
  ])("hands each page the code owners while review_requests %s", async (_, reviewRequests) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const ownershipByPath = { "src/lib.rs": { owners: ["@o/a"], isOwnedByViewer: true } };

    const { visit, section } = await runWithReads({
      "https://github.com/o/r/pull/1/page_data/codeowners": answers({ ownershipByPath }),
      "https://github.com/o/r/pull/1/page_data/review_requests": reviewRequests,
    });

    await expect(visit?.owners?.codeOwners).resolves.toHaveProperty("size", 1);
    await expect(section?.codeOwners).resolves.toHaveProperty("size", 1);
  });

  it("reads code owners and PR reviewers afresh on the next visit", async () => {
    await run();
    history.pushState(null, "", "/o/r/pull/2/changes");
    document.dispatchEvent(new Event("soft-nav:end"));
    await afterMutations();

    const pr2 = readFilesRoute("/o/r/pull/2/changes")?.diff;
    expect(readCodeOwners).toHaveBeenCalledTimes(2);
    expect(vi.mocked(readCodeOwners).mock.calls[1]?.[0]).toEqual(pr2);
    expect(readReviewersWithTeams).toHaveBeenCalledTimes(2);
    expect(vi.mocked(readReviewersWithTeams).mock.calls[1]?.[0]).toEqual(pr2);
  });

  it("narrows each page to the owner its URL names, if any", async () => {
    history.replaceState(null, "", `${PR}?gh-prism-owner=excessive-dev/frontend`);
    await run();
    history.pushState(null, "", "/o/r/pull/2/changes");
    document.dispatchEvent(new Event("soft-nav:end"));
    await afterMutations();
    history.pushState(null, "", "/o/r/pull/3/changes?gh-prism-owner=octocat");
    document.dispatchEvent(new Event("soft-nav:end"));
    await afterMutations();

    expect(vi.mocked(showVisit).mock.calls.map(([, , options]) => options.owner)).toEqual([
      "@excessive-dev/frontend",
      undefined,
      "@octocat",
    ]);
  });

  it("narrows no commit to an owner, whatever its URL names", async () => {
    history.replaceState(null, "", "/o/r/commit/dd95cdc?gh-prism-owner=octocat");
    loadCommitFixture();
    await run();

    expect(showVisit).toHaveBeenCalledOnce();
    expect(vi.mocked(showVisit).mock.calls[0]?.[2].owner).toBeUndefined();
  });

  it("narrows a page whose URL names no owner to no one", async () => {
    await run();

    expect(vi.mocked(showVisit).mock.calls[0]?.[2].owner).toBeUndefined();
  });

  it("seeds Viewed state from embedded data on the first visit only", async () => {
    history.replaceState(null, "", "/macintacos/gh-prism-sandbox/pull/3/changes");
    loadViewedFixture();
    const viewedOf = (call: number) => vi.mocked(showVisit).mock.calls.at(call)?.[2].viewed;

    await run();
    const sidebar = byId("pr-file-tree");
    sidebar.replaceWith(sidebar.cloneNode(true));
    await afterMutations();

    expect(viewedOf(0)?.byAnchor.get(VIEWED_APP_TOML)).toBe(true);
    expect(viewedOf(0)?.offered).toBe(true);
    expect(viewedOf(1)).toBe(viewedOf(0));

    history.pushState(null, "", "/o/r/pull/2/changes");
    document.dispatchEvent(new Event("soft-nav:end"));
    await afterMutations();
    history.pushState(null, "", "/macintacos/gh-prism-sandbox/pull/3/changes");
    document.dispatchEvent(new Event("soft-nav:end"));
    await afterMutations();

    expect(viewedOf(-1)?.byAnchor.size).toBe(0);
    expect(viewedOf(-1)?.offered).toBe(false);
  });

  it("ignores embedded Viewed data once GitHub has navigated", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    history.replaceState(null, "", "/macintacos/gh-prism-sandbox/pull/3/changes");
    loadViewedFixture();
    byId("pr-file-tree").remove();

    await run();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(showVisit).not.toHaveBeenCalled();
    loadViewedFixture();
    document.dispatchEvent(new Event("soft-nav:end"));
    await afterMutations();

    const viewed = vi.mocked(showVisit).mock.calls.at(0)?.[2].viewed;
    expect(viewed?.byAnchor.size).toBe(0);
    expect(viewed?.offered).toBe(false);
  });

  it("reads each visit's pin from the page", async () => {
    const script = document.createElement("script");
    script.dataset.target = "react-app.embeddedData";

    const pin = { baseSha: "b".repeat(40), headSha: "a".repeat(40) };
    script.textContent = JSON.stringify({
      payload: {
        pullRequestsLayoutRoute: {
          pullRequest: { number: 1, headSha: pin.headSha },
          repository: { ownerLogin: "o", name: "r" },
        },
        pullRequestsChangesRoute: { diffContents: [{ oldCommitOid: pin.baseSha }] },
      },
    });
    document.body.append(script);

    await run();

    const pr1 = readFilesRoute(PR)?.diff;
    if (!pr1) throw new Error("the fixture's path is a Files route");
    expect(vi.mocked(intentFor).mock.calls[0]?.[2].pinOf?.(pr1)).toEqual(pin);
  });

  it("keeps intent under the build's rules", async () => {
    const rules = "f".repeat(64);
    const landed: LandedIntent = {
      ok: true,
      placements: new Map(),
      lines: new Map(),
      commentLines: new Map(),
    };
    vi.stubEnv("WXT_INTENT_RULES", rules);
    await storedIntents(storage, 1, rules).set("k", landed);

    await run();

    const cache = vi.mocked(intentFor).mock.calls[0]?.[2].cache;
    expect(await cache?.get("k")).toEqual(landed);
  });

  it("keeps each pull request's per-file intent under the build's rules", async () => {
    const rules = "f".repeat(64);
    const pr: PrRef = { kind: "pr", owner: "o", repo: "r", number: 1 };
    const kept = new Map([["k", { placement: undefined, commentLines: { added: 1, removed: 0 } }]]);
    vi.stubEnv("WXT_INTENT_RULES", rules);
    await storedFileIntents(storage, 1, rules).set(pr, kept);

    await run();

    const files = vi.mocked(intentFor).mock.calls[0]?.[2].files;
    expect(await files?.get(pr)).toEqual(kept);
  });

  it.each([
    { visibility: "public", content: "true", isPublic: true },
    { visibility: "private", content: "false", isPublic: false },
  ])(
    "connects a $visibility repository's reads with whether the page shows it public",
    async ({ content, isPublic }) => {
      const metas = [
        ["public", content],
        ["nwo", "o/r"],
      ].map(([name, value]) =>
        Object.assign(document.createElement("meta"), {
          name: `octolytics-dimension-repository_${name}`,
          content: value,
        }),
      );
      document.head.append(...metas);
      onTestFinished(() => {
        for (const meta of metas) meta.remove();
      });

      await run();

      const pr1 = readFilesRoute(PR)?.diff;
      if (!pr1) throw new Error("the fixture's path is a Files route");
      vi.mocked(intentFor).mock.calls[0]?.[2].connect(pr1);
      expect(connectPrData).toHaveBeenCalledExactlyOnceWith({ ...pr1, isPublic });
    },
  );

  it("warns once when the Files changed tree never shows", async () => {
    document.body.innerHTML = "";
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await run();
    await vi.advanceTimersByTimeAsync(20_000);
    document.dispatchEvent(new Event("soft-nav:end"));
    await vi.advanceTimersByTimeAsync(20_000);

    expect(consoleWarn).toHaveBeenCalledOnce();
  });

  describe("Wrap lines", () => {
    const unwrapped = () => document.documentElement.dataset.ghPrismWrap === "off";

    beforeEach(() => {
      const page = findFilesPage(document);
      const row = page && findFilesToolbar(page);
      if (!row) throw new Error("fixture has no toolbar");
      row.outerHTML = prToolbar;
    });

    afterEach(() => {
      delete document.documentElement.dataset.ghPrismWrap;
    });

    it.each<{ saved?: unknown; off: boolean }>([
      { off: false },
      { saved: true, off: false },
      { saved: "false", off: false },
      { saved: false, off: true },
    ])("unwraps the diffs: $off (saved: $saved)", async ({ saved, off }) => {
      // Raw key on purpose, so the test outlives a move to typed storage items.
      if (saved !== undefined) await fakeBrowser.storage.sync.set({ wrapLines: saved });

      await run();

      expect(unwrapped()).toBe(off);
    });

    it("keeps the diffs wrapped when reading the saved choice fails", async () => {
      await fakeBrowser.storage.sync.set({ wrapLines: false });
      const failure = new Error("invalidated");
      vi.spyOn(fakeBrowser.storage.sync, "get").mockRejectedValue(failure);
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

      await run();

      expect(unwrapped()).toBe(false);
      expect(consoleError).toHaveBeenCalledWith(
        "gh-prism: reading whether diffs wrap long lines failed",
        failure,
      );
    });

    it("logs a failed save instead of throwing it", async () => {
      installLayoutMenu({
        menu: prLayoutMenu,
        tables: { unified: prRename, split: prSplit },
        signal: controller.signal,
      });
      const failure = new Error("quota");
      vi.spyOn(fakeBrowser.storage.sync, "set").mockRejectedValue(failure);
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      await run();

      const page = findFilesPage(document);
      if (page) findLayoutGear(page)?.click();
      await afterMutations();
      document.querySelector<HTMLElement>("#gh-prism-wrap-lines")?.click();

      await vi.waitFor(() =>
        expect(consoleError).toHaveBeenCalledWith(
          "gh-prism: saving whether diffs wrap long lines failed",
          failure,
        ),
      );
    });

    it.each<{ saved?: unknown; checked: string }>([
      { checked: "false" },
      { saved: true, checked: "true" },
    ])(
      "checks Click anywhere on a line to comment: $checked (saved: $saved)",
      async ({ saved, checked }) => {
        installLayoutMenu({
          menu: prLayoutMenu,
          tables: { unified: prRename, split: prSplit },
          signal: controller.signal,
        });
        // Raw key on purpose, so the test outlives a move to typed storage items.
        if (saved !== undefined) await fakeBrowser.storage.sync.set({ clickToComment: saved });
        await run();

        const page = findFilesPage(document);
        if (page) findLayoutGear(page)?.click();
        await afterMutations();

        expect(
          document.querySelector("#gh-prism-click-to-comment")?.getAttribute("aria-checked"),
        ).toBe(checked);
      },
    );

    it.each<{ saved?: unknown; checked: string }>([
      { checked: "false" },
      { saved: false, checked: "false" },
      { saved: true, checked: "true" },
    ])(
      "checks Mark files viewed when collapsed: $checked (saved: $saved)",
      async ({ saved, checked }) => {
        installLayoutMenu({
          menu: prLayoutMenu,
          tables: { unified: prRename, split: prSplit },
          signal: controller.signal,
        });
        // Raw key on purpose, so the test outlives a move to typed storage items.
        if (saved !== undefined)
          await fakeBrowser.storage.sync.set({ markViewedOnCollapse: saved });
        await run();

        const page = findFilesPage(document);
        if (page) findLayoutGear(page)?.click();
        await afterMutations();

        expect(
          document.querySelector("#gh-prism-mark-viewed-on-collapse")?.getAttribute("aria-checked"),
        ).toBe(checked);
      },
    );

    it("offers no Mark files viewed when collapsed on a commit page", async () => {
      history.replaceState(null, "", "/o/r/commit/dd95cdc");
      loadCommitFixture();
      const page = findFilesPage(document);
      const row = page && findFilesToolbar(page);
      if (!page || !row) throw new Error("fixture has no toolbar");
      row.outerHTML = commitToolbar;
      installLayoutMenu({
        menu: commitLayoutMenu,
        tables: { unified: prRename, split: prSplit },
        signal: controller.signal,
      });
      await run();

      const pageAfterRun = findFilesPage(document);
      if (pageAfterRun) findLayoutGear(pageAfterRun)?.click();
      await afterMutations();

      expect(document.querySelector("#gh-prism-click-to-comment")).not.toBeNull();
      expect(document.querySelector("#gh-prism-mark-viewed-on-collapse")).toBeNull();
    });

    it("offers no Mark files viewed when collapsed on a pull request filtered to a commit", async () => {
      history.replaceState(null, "", "/o/r/pull/1/changes/dd95cdc");
      installLayoutMenu({
        menu: prLayoutMenu,
        tables: { unified: prRename, split: prSplit },
        signal: controller.signal,
      });
      await run();

      const page = findFilesPage(document);
      if (page) findLayoutGear(page)?.click();
      await afterMutations();

      expect(document.querySelector("#gh-prism-click-to-comment")).not.toBeNull();
      expect(document.querySelector("#gh-prism-mark-viewed-on-collapse")).toBeNull();
    });

    it("keeps the diffs unwrapped across a soft navigation to another files page", async () => {
      await fakeBrowser.storage.sync.set({ wrapLines: false });
      await run();

      history.pushState(null, "", "/o/r/pull/2/changes");
      document.dispatchEvent(new Event("soft-nav:end"));
      await afterMutations();

      expect(unwrapped()).toBe(true);
    });
  });

  describe("on a pull request's header tab", () => {
    beforeEach(() => {
      history.replaceState(null, "", "/o/r/pull/3");
      loadHeaderFixture();
    });

    it("reads the whole pull request's intent", async () => {
      await run();

      expect(intentFor).toHaveBeenCalledWith(
        { diff: { kind: "pr", owner: "o", repo: "r", number: 3 }, commitFiltered: false },
        expect.any(AbortSignal),
        expect.anything(),
        expect.any(Function),
      );
    });

    it("reads no code owners or PR reviewers", async () => {
      await run();

      expect(readCodeOwners).not.toHaveBeenCalled();
      expect(readOwnership).not.toHaveBeenCalled();
    });

    describe("with a Reviewers list", () => {
      /** Mounts a Reviewers list with one reviewer's row, then GitHub's replacement of it. */
      const showReviewers = async () => {
        for (let mount = 0; mount < 2; mount++) {
          document.getElementById("partial-discussion-sidebar")?.remove();
          document.body.insertAdjacentHTML(
            "beforeend",
            '<div id="partial-discussion-sidebar"><form id="pull-request-reviewers-form-1"><span class="css-truncate"><div><a href="/orgs/o/teams/team"></a></div></span></form></div>',
          );
          await afterMutations();
        }
      };

      it("reads the pull request's code owners and PR reviewers once per visit, as it shows", async () => {
        await run();

        await showReviewers();

        const pr = { kind: "pr", owner: "o", repo: "r", number: 3 };
        expect(readOwnership).toHaveBeenCalledExactlyOnceWith(pr, {
          fetchFn: fetch,
          teamMembers: expect.any(Function),
          signal: expect.any(AbortSignal),
        });
        expect(vi.mocked(readOwnership).mock.calls[0]?.[1].signal.aborted).toBe(false);
      });

      it("reads again on a fresh visit", async () => {
        await run();
        await showReviewers();

        history.pushState(null, "", "/o/r/pull/3/changes");
        loadFixture();
        document.dispatchEvent(new Event("soft-nav:end"));
        await afterMutations();
        history.pushState(null, "", "/o/r/pull/3");
        loadHeaderFixture();
        document.dispatchEvent(new Event("soft-nav:end"));
        await afterMutations();
        vi.mocked(readOwnership).mockClear();
        await showReviewers();

        expect(readOwnership).toHaveBeenCalledOnce();
      });
    });

    it("shares the Files view's diffstat choice", async () => {
      await run();

      history.pushState(null, "", "/o/r/pull/3/changes");
      loadFixture();
      document.dispatchEvent(new Event("soft-nav:end"));
      await afterMutations();

      expect(vi.mocked(showVisit).mock.calls[0]?.[2].diffstat.choice).toBe(
        vi.mocked(showHeaderTab).mock.calls[0]?.[2].diffstat.choice,
      );
    });

    it("names the pull request on both visits' diffstat, and none on a commit filter", async () => {
      await run();

      for (const path of ["/o/r/pull/3/changes", "/o/r/pull/3/changes/dd95cdc"]) {
        history.pushState(null, "", path);
        loadFixture();
        document.dispatchEvent(new Event("soft-nav:end"));
        await afterMutations();
      }

      expect(vi.mocked(showHeaderTab).mock.calls[0]?.[2].diffstat.pr).toBe("o/r#3");
      expect(vi.mocked(showVisit).mock.calls.map(([, , { diffstat }]) => diffstat.pr)).toEqual([
        "o/r#3",
        undefined,
      ]);
    });
  });

  describe("on a classic Files changed page", () => {
    const dialog = () =>
      document.querySelector<HTMLDialogElement>("dialog.gh-prism-classic-notice");
    const opener = () =>
      document.querySelector<HTMLButtonElement>(".gh-prism-classic-notice-button");

    beforeEach(() => {
      history.replaceState(null, "", "/o/r/pull/1/files");
      loadClassicFixture("");
    });

    it("opens the notice", async () => {
      await run();

      expect(dialog()?.open).toBe(true);
    });

    it("shields review comment authors, with no owner filter, reading the pull request's code owners and PR reviewers once per visit once a review comment shows", async () => {
      loadClassicCommentsFixture("");

      await run();
      const toolbar = document.querySelector("#files_bucket .pr-toolbar");
      toolbar?.replaceWith(toolbar.cloneNode(true));
      await afterMutations();

      expect(showReviewerFiles).toHaveBeenCalledOnce();
      const [, , options] = vi.mocked(showReviewerFiles).mock.calls[0] ?? [];
      expect(options?.findAuthors).toBe(findFilesCommentAuthors);
      expect(options?.filter).toBeUndefined();
      await afterMutations();
      expect(readOwnership).toHaveBeenCalledExactlyOnceWith(
        readFilesRoute("/o/r/pull/1/files")?.diff,
        expect.objectContaining({ signal: expect.objectContaining({ aborted: false }) }),
      );
    });

    it("reads no code owners while no review comment shows", async () => {
      await run();
      await afterMutations();

      expect(readOwnership).not.toHaveBeenCalled();
    });

    it("keeps a dismissal for the next page", async () => {
      await run();
      dialog()?.close();
      await vi.waitFor(async () =>
        expect(await fakeBrowser.storage.local.get("classicNoticeDismissed")).toEqual({
          classicNoticeDismissed: true,
        }),
      );
      controller.abort();
      controller = new AbortController();

      await run();

      expect(dialog()?.open).toBe(false);
      expect(opener()).not.toBeNull();
    });

    it("opens the notice when reading the saved dismissal fails", async () => {
      const failure = new Error("context invalidated");
      vi.spyOn(fakeBrowser.storage.local, "get").mockRejectedValue(failure);
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

      await run();

      expect(dialog()?.open).toBe(true);
      expect(consoleError).toHaveBeenCalledWith(expect.any(String), failure);
    });

    it("takes the notice away when GitHub navigates to the Conversation tab", async () => {
      await run();

      // The classic markup stays behind, as when popstate fires before GitHub swaps the page.
      history.pushState(null, "", "/o/r/pull/1");
      window.dispatchEvent(new PopStateEvent("popstate"));
      await afterMutations();

      expect(dialog()).toBeNull();
      expect(opener()).toBeNull();
    });
  });

  describe("with release notes", () => {
    const VERSION = "1.2.3";
    const block = () => document.querySelector(".gh-prism-whats-new");
    const seen = async () => (await fakeBrowser.storage.local.get("whatsNewSeen")).whatsNewSeen;

    beforeEach(async () => {
      vi.stubEnv("WXT_RELEASE_NOTES", "- Faster sections");
      vi.spyOn(fakeBrowser.runtime, "getManifest").mockReturnValue({
        manifest_version: 3,
        name: "gh-prism",
        version: VERSION,
      });
      await useRealShowVisit();
    });

    it.each(FILES_PAGES)(
      "shows the block atop the sidebar on $page and stamps it",
      async ({ path, load }) => {
        history.replaceState(null, "", path);
        load();
        const at = Date.now();

        await run();

        expect(block()).toBeInstanceOf(HTMLElement);
        expect(block()?.parentElement?.firstElementChild).toBe(block());
        expect(block()?.closest(".gh-prism-sections")).not.toBeNull();
        await vi.waitFor(async () =>
          expect(await seen()).toEqual({ shown: { version: VERSION, at } }),
        );
      },
    );

    it("shows nothing once the version is dismissed", async () => {
      await fakeBrowser.storage.local.set({ whatsNewSeen: { dismissed: VERSION } });

      await run();

      expect(block()).toBeNull();
    });

    it("stores a dismissal", async () => {
      await run();

      block()?.querySelector<HTMLButtonElement>('[aria-label="Dismiss what\'s new"]')?.click();

      await vi.waitFor(async () => expect(await seen()).toMatchObject({ dismissed: VERSION }));
    });

    it("drops the block on the next page once another tab dismisses it", async () => {
      await run();
      expect(block()).not.toBeNull();

      await fakeBrowser.storage.local.set({ whatsNewSeen: { dismissed: VERSION } });
      const sidebar = byId("pr-file-tree");
      sidebar.replaceWith(sidebar.cloneNode(true));
      await afterMutations();

      expect(block()).toBeNull();
    });

    it("shows nothing 3 days after it was first shown", async () => {
      vi.setSystemTime(10 * 24 * 60 * 60 * 1000);
      await fakeBrowser.storage.local.set({
        whatsNewSeen: { shown: { version: VERSION, at: Date.now() - 3 * 24 * 60 * 60 * 1000 } },
      });

      await run();

      expect(block()).toBeNull();
    });

    it.each([
      { hidden: "dismissed", saved: () => ({ dismissed: VERSION }) },
      {
        hidden: "expired",
        saved: () => ({ shown: { version: VERSION, at: Date.now() - 3 * 24 * 60 * 60 * 1000 } }),
      },
    ])("leaves other tabs' storage writes unwatched once $hidden", async ({ saved }) => {
      vi.setSystemTime(10 * 24 * 60 * 60 * 1000);
      await fakeBrowser.storage.local.set({ whatsNewSeen: saved() });
      const watch = vi.spyOn(whatsNewSeen, "watch");

      await run();

      expect(watch).not.toHaveBeenCalled();
    });

    it("shows nothing and stores nothing when the build has no notes", async () => {
      vi.stubEnv("WXT_RELEASE_NOTES", undefined);

      await run();
      await afterMutations();

      expect(block()).toBeNull();
      expect(await seen()).toBeUndefined();
    });
  });

  describe("onboarding", () => {
    const cover = () => document.querySelector(".gh-prism-onboarding");
    const lifted = () =>
      document.querySelector(".gh-prism-sections")?.hasAttribute("data-gh-prism-onboarding") ===
      false;
    const reveal = () => cover()?.querySelector<HTMLButtonElement>("button")?.click();

    beforeEach(async () => {
      await fakeBrowser.storage.sync.remove("onboarded");
      await useRealShowVisit();
    });

    it.each(FILES_PAGES)("covers a new user's sections on $page", async ({ path, load }) => {
      history.replaceState(null, "", path);
      load();

      await run();

      expect(cover()?.closest(".gh-prism-sections")).toBeInstanceOf(HTMLElement);
    });

    it.each([
      {
        name: "once revealed",
        setUp: () => fakeBrowser.storage.sync.set({ onboarded: true }),
      },
      {
        name: "when the reveal won't read",
        setUp: () => {
          vi.spyOn(onboarded, "getValue").mockRejectedValue(new Error("invalidated"));
          vi.spyOn(console, "error").mockImplementation(() => {});
        },
      },
    ])("covers nothing $name", async ({ setUp }) => {
      await setUp();

      await run();

      expect(document.querySelector(".gh-prism-sections")).not.toBeNull();
      expect(cover()).toBeNull();
    });

    it("stores the reveal in sync storage and lifts the cover", async () => {
      await run();

      reveal();

      expect(lifted()).toBe(true);
      await vi.waitFor(async () =>
        expect(await fakeBrowser.storage.sync.get("onboarded")).toEqual({ onboarded: true }),
      );
    });

    it("lifts a drawn cover once another tab stores the reveal", async () => {
      await run();
      expect(lifted()).toBe(false);

      await fakeBrowser.storage.sync.set({ onboarded: true });

      await vi.waitFor(() => expect(lifted()).toBe(true));
    });

    it("holds What's New back unstamped while the veil shows, and shows it on the first page after it lifts", async () => {
      vi.stubEnv("WXT_RELEASE_NOTES", "- Faster sections");
      vi.spyOn(fakeBrowser.runtime, "getManifest").mockReturnValue({
        manifest_version: 3,
        name: "gh-prism",
        version: "1.2.3",
      });
      const block = () => document.querySelector(".gh-prism-whats-new");
      const seen = async () => (await fakeBrowser.storage.local.get("whatsNewSeen")).whatsNewSeen;
      await run();
      expect(cover()).not.toBeNull();
      expect(block()).toBeNull();
      expect(await seen()).toBeUndefined();

      reveal();
      const sidebar = byId("pr-file-tree");
      sidebar.replaceWith(sidebar.cloneNode(true));
      await afterMutations();

      expect(block()).not.toBeNull();
      await vi.waitFor(async () => expect(await seen()).toBeDefined());
    });

    it("leaves other tabs' storage writes unwatched once revealed", async () => {
      await fakeBrowser.storage.sync.set({ onboarded: true });
      const watch = vi.spyOn(onboarded, "watch");

      await run();

      expect(watch).not.toHaveBeenCalled();
    });
  });

  it("shows each commit page's message once the intent lands and the browser is idle", async () => {
    const requestIdleCallback = vi.fn();
    vi.stubGlobal("requestIdleCallback", requestIdleCallback);
    let land: (value: never) => void = () => {};
    vi.mocked(intentFor).mockImplementationOnce(
      () => new Promise<never>((resolve) => (land = resolve)),
    );
    history.replaceState(null, "", "/o/r/commit/dd95cdc");
    loadCommitFixture();
    await run();

    const calls = vi.mocked(showCommitMessage).mock.calls;
    expect(calls).toHaveLength(1);
    const [page, signal, options] = calls[0] ?? [];
    expect(page).toBe(vi.mocked(showVisit).mock.calls[0]?.[0]);
    expect(signal).toBe(vi.mocked(showVisit).mock.calls[0]?.[1]);
    const task = () => {};
    options?.afterSections(task);
    await afterMutations();
    expect(requestIdleCallback).not.toHaveBeenCalled();

    land(undefined as never);
    await afterMutations();

    expect(requestIdleCallback).toHaveBeenCalledWith(task, { timeout: 1000 });
  });

  it("reads what follows a commit once per visit, after the intent lands and the browser is idle", async () => {
    vi.stubGlobal("requestIdleCallback", (task: () => void) => task());
    let land: (value: never) => void = () => {};
    vi.mocked(intentFor).mockImplementationOnce(
      () => new Promise<never>((resolve) => (land = resolve)),
    );
    history.replaceState(null, "", "/o/r/commit/dd95cdc");
    loadCommitFixture();
    await run();
    const sidebar = byId("diff_file_tree");
    sidebar.replaceWith(sidebar.cloneNode(true));
    await afterMutations();
    expect(readNextCommit).not.toHaveBeenCalled();

    land(undefined as never);
    await afterMutations();

    expect(readNextCommit).toHaveBeenCalledOnce();
    expect(readNextCommit).toHaveBeenCalledWith(
      readFilesRoute("/o/r/commit/dd95cdc")?.diff,
      expect.any(Function),
      expect.any(AbortSignal),
    );
    const shown = vi.mocked(showStepLinks).mock.calls.map(([, , options]) => options);
    expect(shown).toHaveLength(2);
    expect(shown[1]?.next).toBe(shown[0]?.next);
  });

  it("goes Next from a commit to the child the reader last saw it under, with no read", async () => {
    vi.stubGlobal("requestIdleCallback", (task: () => void) => task());
    const parent = "dd95cdc6a9817998ee6663563e888761f329abcd";
    history.replaceState(null, "", "/o/r/commit/4f0a580");
    loadCommitFixture();
    await run();
    vi.mocked(showStepLinks).mock.calls[0]?.[2].sawParent(parent);

    history.pushState(null, "", `/o/r/commit/${parent}`);
    loadCommitFixture();
    document.dispatchEvent(new Event("soft-nav:end"));
    await afterMutations();
    await vi.advanceTimersByTimeAsync(1000);

    expect(await vi.mocked(showStepLinks).mock.calls[1]?.[2].next).toEqual({
      kind: "commit",
      sha: "4f0a580",
    });
    expect(vi.mocked(readNextCommit).mock.calls.map(([commit]) => commit.headSha)).toEqual([
      "4f0a580",
    ]);
  });

  it("shows a commit page's message after a second when the intent never lands", async () => {
    const requestIdleCallback = vi.fn();
    vi.stubGlobal("requestIdleCallback", requestIdleCallback);
    history.replaceState(null, "", "/o/r/commit/dd95cdc");
    loadCommitFixture();
    await run();

    const task = () => {};
    vi.mocked(showCommitMessage).mock.calls[0]?.[2].afterSections(task);
    await vi.advanceTimersByTimeAsync(999);
    expect(requestIdleCallback).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    expect(requestIdleCallback.mock.calls.filter(([scheduled]) => scheduled === task)).toEqual([
      [task, { timeout: 1000 }],
    ]);
  });

  describe("settings", () => {
    it("follows every setting until the content script ends", async () => {
      await run();

      expect(followSettings).toHaveBeenCalledWith(SETTINGS, controller.signal);
    });

    it("draws no page before the settings read settles", async () => {
      vi.mocked(followSettings).mockReturnValueOnce(new Promise(() => {}));

      void run();
      await afterMutations();

      expect(showVisit).not.toHaveBeenCalled();
      expect(dockSidebar).not.toHaveBeenCalled();
    });

    it("turns a stand-in setting's feature off and on without disturbing the rest of the page", async () => {
      const page = findFilesPage(document);
      const row = page && findFilesToolbar(page);
      if (!page || !row) throw new Error("fixture has no toolbar");
      row.outerHTML = prToolbar;
      installLayoutMenu({
        menu: prLayoutMenu,
        tables: { unified: prRename, split: prSplit },
        signal: controller.signal,
      });
      await useRealShowVisit();
      await run();
      await afterMutations();

      const standIn = defineSwitch({ key: "standIn", default: true, label: "Stand-in" });
      const live = await followSettings([standIn], controller.signal);
      mountWhileOn(live.standIn, controller.signal, (signal) => {
        const node = document.body.appendChild(document.createElement("div"));
        node.id = "stand-in";
        signal.addEventListener("abort", () => node.remove(), { once: true });
      });

      findLayoutGear(page)?.click();
      await afterMutations();
      const item = byId("gh-prism-wrap-lines");
      item.focus();
      expect(document.activeElement).toBe(item);

      document.documentElement.scrollTop = 300;
      expect(document.documentElement.scrollTop).toBe(300);

      const mounted = () => [...document.querySelectorAll("[class*='gh-prism'], [id^='gh-prism']")];
      const before = mounted();
      expect(before.length).toBeGreaterThan(0);
      const expectUndisturbed = () => {
        const after = mounted();
        expect(after).toHaveLength(before.length);
        after.forEach((node, i) => {
          expect(node).toBe(before[i]);
        });
        expect(document.activeElement).toBe(item);
        expect(document.getElementById("gh-prism-wrap-lines")).not.toBeNull();
        expect(document.documentElement.scrollTop).toBe(300);
      };

      await fakeBrowser.storage.sync.set({ standIn: false });
      await vi.waitFor(() => expect(document.getElementById("stand-in")).toBeNull());
      expectUndisturbed();

      await fakeBrowser.storage.sync.set({ standIn: true });
      await vi.waitFor(() => expect(document.querySelectorAll("#stand-in")).toHaveLength(1));
      expectUndisturbed();
    });

    const pressShiftBackslash = () =>
      !document.body.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "|",
          code: "Backslash",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    const conversationButtons = () => document.querySelectorAll(".gh-prism-conversation-button");
    const shownPanel = () => document.getElementById("gh-prism-conversation");

    /** Puts a pull request's toolbar in the fixture and lets the real Conversation panel mount. */
    async function mountConversationButtonFixture() {
      const actual = await vi.importActual<
        typeof import("../../entrypoints/content/conversation/panel")
      >("../../entrypoints/content/conversation/panel");
      vi.mocked(conversationPanel).mockImplementation(actual.conversationPanel);
      vi.stubGlobal("fetch", () => new Promise(() => {}));

      const page = findFilesPage(document);
      const row = page && findFilesToolbar(page);
      if (!row) throw new Error("fixture has no toolbar");
      row.outerHTML = prToolbar;
    }

    describe("Conversation panel", () => {
      const pinnedAttribute = () =>
        document.documentElement.getAttribute("data-gh-prism-conversation");
      const turn = (on: boolean) => fakeBrowser.storage.sync.set({ conversationPanel: on });
      const CONVERSATION_BUTTON = ".gh-prism-conversation-button";
      const OWNERS_BUTTON = ".gh-prism-pr-owners";
      const ownersDialog = () => document.querySelector("dialog.gh-prism-owners-dialog");

      /** Gives the pull request a code owner, so its toolbar shows the code owners button. */
      function stubOwnedFile() {
        vi.mocked(readCodeOwners).mockResolvedValue(
          new Map([["src/app.ts", { owners: [{ token: "@o/web" }], ownedByViewer: false }]]),
        );
        vi.mocked(readReviewersWithTeams).mockResolvedValue([]);
      }

      /** Sends the toolbar button now matching `selector` a mouse pointer event. */
      function pointer(type: "pointerdown" | "pointerup", selector: string) {
        const button = document.querySelector(selector);
        if (!button) throw new Error(`no ${selector}`);
        button.dispatchEvent(new PointerEvent(type, { bubbles: true }));
      }

      /** Swaps GitHub's sidebar for a copy, so the visit mounts its page, and its buttons, anew. */
      async function remountPage() {
        const sidebar = byId("pr-file-tree");
        sidebar.replaceWith(sidebar.cloneNode(true));
        await afterMutations();
      }

      beforeEach(mountConversationButtonFixture);

      it("shows no Conversation button or panel, and binds no Shift+\\, while off", async () => {
        await turn(false);

        await run();
        await afterMutations();

        expect(conversationPanel).not.toHaveBeenCalled();
        expect(conversationButtons()).toHaveLength(0);
        expect(shownPanel()).toBeNull();
        expect(pressShiftBackslash()).toBe(false);
      });

      it("unpins the panel when turned off, and pins it again as left when turned on", async () => {
        await fakeBrowser.storage.sync.set({ conversationPinned: true, conversationOpen: true });
        await fakeBrowser.storage.local.set({ conversationWidth: 520 });
        setViewport({ width: 1400, height: 768 });
        onTestFinished(() => setViewport({ width: 1024, height: 768 }));
        const observers = stubResizeObserver();
        onTestFinished(observers.restore);
        document.body.insertAdjacentHTML(
          "beforeend",
          '<div id="diff-comparison-viewer-container"><div class="prc-PageLayout-SidebarWrapper-kLG4B"></div></div>',
        );
        const html = document.documentElement;

        await run();
        await afterMutations();
        expect(pinnedAttribute()).toBe("pinned");
        expect(html.style.getPropertyValue("--gh-prism-conversation-width")).not.toBe("");
        expect(conversationButtons()).toHaveLength(1);

        await turn(false);
        await vi.waitFor(async () => {
          expect(conversationButtons()).toHaveLength(0);
          expect(shownPanel()).toBeNull();
          expect(pinnedAttribute()).toBeNull();
          expect(html.style.getPropertyValue("--gh-prism-conversation-width")).toBe("");
          expect(
            await fakeBrowser.storage.sync.get(["conversationOpen", "conversationPinned"]),
          ).toEqual({ conversationOpen: true, conversationPinned: true });
        });
        expect(pressShiftBackslash()).toBe(false);
        observers.resizeAll();
        expect(pinnedAttribute()).toBeNull();

        await turn(true);
        await vi.waitFor(() => {
          expect(conversationButtons()).toHaveLength(1);
          expect(conversationButtons()[0]?.getAttribute("aria-expanded")).toBe("true");
          expect(pinnedAttribute()).toBe("pinned");
        });
        (conversationButtons()[0] as HTMLElement).click();
        expect(shownPanel()?.hidden).toBe(true);
      });

      it("opens the panel on a mouse press the page re-mounts the button under", async () => {
        await run();
        await afterMutations();
        pointer("pointerdown", CONVERSATION_BUTTON);

        await remountPage();
        pointer("pointerup", CONVERSATION_BUTTON);

        expect(shownPanel()?.hidden).toBe(false);
      });

      it("opens the code owners dialog on a mouse press the page re-mounts the button under", async () => {
        stubOwnedFile();
        await run();
        await afterMutations();
        pointer("pointerdown", OWNERS_BUTTON);

        await remountPage();
        pointer("pointerup", OWNERS_BUTTON);

        expect(ownersDialog()).not.toBeNull();
      });

      it.each([
        ["Conversation", "code owners", CONVERSATION_BUTTON, OWNERS_BUTTON],
        ["code owners", "Conversation", OWNERS_BUTTON, CONVERSATION_BUTTON],
      ])(
        "opens nothing on a press from the %s button released on a re-mounted %s button",
        async (_from, _to, pressed, released) => {
          stubOwnedFile();
          await run();
          await afterMutations();
          pointer("pointerdown", pressed);

          await remountPage();
          pointer("pointerup", released);

          expect(shownPanel()?.hidden).not.toBe(false);
          expect(ownersDialog()).toBeNull();
        },
      );

      it("closes the panel open over the page when turned off, and reopens it when turned on", async () => {
        await run();
        await afterMutations();

        expect(pressShiftBackslash()).toBe(true);
        expect(shownPanel()?.hidden).toBe(false);
        expect(pinnedAttribute()).not.toBe("pinned");

        await turn(false);
        await vi.waitFor(() => expect(shownPanel()).toBeNull());

        await turn(true);
        await vi.waitFor(() => expect(shownPanel()?.hidden).toBe(false));
        expect(pinnedAttribute()).not.toBe("pinned");
      });

      it("keeps the code owners button in the toolbar row while the panel is off", async () => {
        stubOwnedFile();
        const row = () => {
          const page = findFilesPage(document);
          const toolbar = page && findFilesToolbar(page);
          if (!toolbar) throw new Error("no toolbar");
          return toolbar;
        };

        await run();
        await afterMutations();
        const owners = row().querySelector(":scope > .gh-prism-pr-owners");
        expect(owners).not.toBeNull();
        expect(conversationButtons()[0]?.nextElementSibling).toBe(owners);

        await turn(false);
        await vi.waitFor(() => expect(conversationButtons()).toHaveLength(0));
        expect(owners?.isConnected).toBe(true);
        expect(row().firstElementChild).toBe(owners);

        await turn(true);
        await vi.waitFor(() => expect(conversationButtons()).toHaveLength(1));
        expect(row().firstElementChild).toBe(conversationButtons()[0]);
        expect(conversationButtons()[0]?.nextElementSibling).toBe(owners);
      });
    });

    describe("Keycap hints", () => {
      const keycapsShown = () => document.documentElement.hasAttribute("data-gh-prism-keycaps");

      it("hides keycap hints while off, leaving the Conversation button and its key binding in place", async () => {
        await mountConversationButtonFixture();

        await run();
        await afterMutations();
        expect(keycapsShown()).toBe(true);
        const button = conversationButtons()[0];
        const cap = button?.querySelector(".gh-prism-key");
        if (!button || !cap) throw new Error("no Conversation button with a keycap");
        const markup = button.outerHTML;

        await fakeBrowser.storage.sync.set({ keycapHints: false });
        await vi.waitFor(() => expect(keycapsShown()).toBe(false));
        expect(button.isConnected).toBe(true);
        expect(cap.isConnected).toBe(true);
        expect(button.outerHTML).toBe(markup);
        expect(pressShiftBackslash()).toBe(true);
        expect(shownPanel()?.hidden).toBe(false);

        await fakeBrowser.storage.sync.set({ keycapHints: true });
        await vi.waitFor(() => expect(keycapsShown()).toBe(true));
      });

      it("never sets the attribute on a document loaded with keycap hints off", async () => {
        await fakeBrowser.storage.sync.set({ keycapHints: false });

        await run();
        await afterMutations();

        expect(keycapsShown()).toBe(false);
      });
    });

    describe("file sidebar", () => {
      const sections = () => document.querySelector(".gh-prism-sections");
      const ordered = () =>
        [...document.querySelectorAll<HTMLElement>("*")].filter((node) => node.style.order !== "");
      const pressJ = () => {
        const event = new KeyboardEvent("keydown", { key: "j", bubbles: true, cancelable: true });
        document.body.dispatchEvent(event);
        return event.defaultPrevented;
      };
      const turnFileSidebar = async (fileSidebar: boolean) => {
        await fakeBrowser.storage.sync.set({ fileSidebar });
        await vi.waitFor(() => expect(sections() === null).toBe(!fileSidebar));
      };
      const lastSignal = (fn: typeof showOwnerSection | typeof dockSidebar) =>
        vi.mocked(fn).mock.calls.at(-1)?.[1];
      const SIDEBAR_PAGES = [
        {
          page: "a pull request",
          path: PR,
          load: () => {
            loadFixture();
            mountEveryDiff();
          },
          toolbar: prToolbar,
          menu: prLayoutMenu,
        },
        {
          page: "a commit",
          path: "/o/r/commit/dd95cdc",
          load: loadCommitFixture,
          toolbar: commitToolbar,
          menu: commitLayoutMenu,
        },
      ] as const;
      const open = async ({
        path,
        load,
        toolbar,
        menu,
      }: Omit<(typeof SIDEBAR_PAGES)[number], "path"> & { path: string }) => {
        history.replaceState(null, "", path);
        load();
        const page = findFilesPage(document);
        const row = page && findFilesToolbar(page);
        if (!page || !row) throw new Error("fixture has no toolbar");
        row.outerHTML = toolbar;
        installLayoutMenu({
          menu,
          tables: { unified: prRename, split: prSplit },
          signal: controller.signal,
        });
        await run();
        await vi.advanceTimersByTimeAsync(100);
      };

      beforeEach(async () => {
        vi.mocked(intentFor).mockResolvedValue(landedWith());
        vi.stubGlobal("requestIdleCallback", vi.fn());
        await useRealShowVisit();
      });

      it("holds no page for the owner its URL names while the sidebar is off", async () => {
        await fakeBrowser.storage.sync.set({ fileSidebar: false });

        await open({ ...SIDEBAR_PAGES[0], path: `${PR}?gh-prism-owner=octocat` });

        const [, , options] = vi.mocked(showVisit).mock.calls.at(-1) ?? [];
        expect(options?.owner).toBe("@octocat");
        expect(options?.owners).toBeUndefined();
        expect(location.search).toContain("gh-prism-owner=octocat");
      });

      it.each(SIDEBAR_PAGES)(
        "turns off live on $page, leaving GitHub's order and keys",
        async (files) => {
          await open(files);
          expect(sections()).not.toBeNull();
          expect(ordered()).not.toHaveLength(0);
          const kept = () =>
            [...document.querySelectorAll(".gh-prism-diff-view, [id^='gh-prism-']")].filter(
              (node) => !node.closest(".gh-prism-sections"),
            );
          const before = kept();
          expect(before.length).toBeGreaterThan(0);
          const hash = location.hash;

          await turnFileSidebar(false);

          expect(ordered()).toHaveLength(0);
          expect(document.querySelector(".gh-prism-report")).toBeNull();
          expect(lastSignal(showOwnerSection)?.aborted).toBe(true);
          expect(lastSignal(dockSidebar)?.aborted).toBe(true);
          expect(pressJ()).toBe(false);
          expect(location.hash).toBe(hash);
          const after = kept();
          expect(after).toHaveLength(before.length);
          after.forEach((node, i) => {
            expect(node).toBe(before[i]);
          });
        },
      );

      it.each(SIDEBAR_PAGES)("turns back on live on $page", async (files) => {
        await open(files);
        await turnFileSidebar(false);
        const ownerSectionMounts = vi.mocked(showOwnerSection).mock.calls.length;
        const dockMounts = vi.mocked(dockSidebar).mock.calls.length;

        await turnFileSidebar(true);

        expect(ordered()).not.toHaveLength(0);
        expect(document.querySelector(".gh-prism-report")).not.toBeNull();
        expect(vi.mocked(showOwnerSection).mock.calls.length).toBe(ownerSectionMounts + 1);
        expect(vi.mocked(dockSidebar).mock.calls.length).toBe(dockMounts + 1);
        expect(lastSignal(showOwnerSection)?.aborted).toBe(false);
        expect(lastSignal(dockSidebar)?.aborted).toBe(false);
        expect(pressJ()).toBe(true);
      });

      it("keeps the onboarding and what's new choices across off and on", async () => {
        vi.stubEnv("WXT_RELEASE_NOTES", "- Faster sections");
        vi.spyOn(fakeBrowser.runtime, "getManifest").mockReturnValue({
          manifest_version: 3,
          name: "gh-prism",
          version: "1.2.3",
        });
        const stored = async () => [
          await fakeBrowser.storage.sync.get("onboarded"),
          await fakeBrowser.storage.local.get("whatsNewSeen"),
        ];
        await open(SIDEBAR_PAGES[0]);
        await vi.waitFor(async () =>
          expect((await fakeBrowser.storage.local.get("whatsNewSeen")).whatsNewSeen).toBeDefined(),
        );
        const before = await stored();

        await turnFileSidebar(false);
        await turnFileSidebar(true);

        expect(await stored()).toEqual(before);
        expect(document.querySelector(".gh-prism-sections .gh-prism-onboarding")).toBeNull();
      });

      it("veils the sections again on the way back on until the onboarding is dismissed", async () => {
        await fakeBrowser.storage.sync.remove("onboarded");
        await open(SIDEBAR_PAGES[0]);

        await turnFileSidebar(false);
        await turnFileSidebar(true);

        expect(document.querySelector(".gh-prism-sections .gh-prism-onboarding")).not.toBeNull();
        expect(await fakeBrowser.storage.sync.get("onboarded")).toEqual({});
      });

      it.each(SIDEBAR_PAGES)(
        "opens $page with the sidebar off and shows what's new once it turns on",
        async (files) => {
          vi.stubEnv("WXT_RELEASE_NOTES", "- Faster sections");
          vi.spyOn(fakeBrowser.runtime, "getManifest").mockReturnValue({
            manifest_version: 3,
            name: "gh-prism",
            version: "1.2.3",
          });
          const seen = async () =>
            (await fakeBrowser.storage.local.get("whatsNewSeen")).whatsNewSeen;
          await turnFileSidebar(false);

          await open(files);

          expect(showVisit).toHaveBeenCalled();
          expect(document.querySelector(".gh-prism-diffstat")).not.toBeNull();
          expect(sections()).toBeNull();
          expect(showOwnerSection).not.toHaveBeenCalled();
          expect(dockSidebar).not.toHaveBeenCalled();
          expect(await seen()).toBeUndefined();

          await turnFileSidebar(true);
          expect(document.querySelector(".gh-prism-sections .gh-prism-whats-new")).not.toBeNull();
        },
      );
    });

    describe("Lines changed by section", () => {
      const turn = (on: boolean) => fakeBrowser.storage.sync.set({ diffstat: on });
      const headerStandIn = () =>
        document.querySelector<HTMLElement>(".gh-prism-diffstat:not(.gh-prism-file-diffstat)");
      const fileStandIns = () => [
        ...document.querySelectorAll<HTMLElement>(".gh-prism-file-diffstat"),
      ];
      const expectStandInsIn = (view: string, { fileHeaders }: Page) => {
        expect(headerStandIn()?.dataset.view).toBe(view);
        expect(fileStandIns()).toHaveLength(fileHeaders);
        for (const standIn of fileStandIns()) expect(standIn.dataset.view).toBe(view);
      };
      type Page = typeof COMMIT;
      const COMMIT = {
        page: "a commit",
        path: "/o/r/commit/dd95cdc",
        load: loadCommitFixture,
        fileHeaders: 1,
      };
      // The signed-in Viewed fixture has no header counter, and this one no file header counts.
      const PULL_FILES = {
        page: "a pull request's Files view",
        path: "/o/r/pull/1/changes",
        load: loadFixture,
        fileHeaders: 0,
      };
      const open = async ({ path, load }: Page) => {
        history.replaceState(null, "", path);
        load();
        await run();
        await vi.advanceTimersByTimeAsync(100);
      };

      beforeEach(() => {
        vi.mocked(intentFor).mockResolvedValue(
          landedWith(new Map(), new Map([["bin/caret-launcher", { added: 36, removed: 8 }]])),
        );
        vi.stubGlobal("requestIdleCallback", vi.fn());
      });

      it("hands every visit's diffstat the one setting", async () => {
        await run();
        for (const [path, load] of [
          ["/o/r/pull/3", loadHeaderFixture],
          ["/o/r/commit/dd95cdc", loadCommitFixture],
        ] as const) {
          history.pushState(null, "", path);
          load();
          document.dispatchEvent(new Event("soft-nav:end"));
          await afterMutations();
        }

        const live = await vi.mocked(followSettings).mock.results[0]?.value;
        const settings = [
          ...vi.mocked(showVisit).mock.calls.map(([, , options]) => options.diffstat.setting),
          ...vi.mocked(showHeaderTab).mock.calls.map(([, , options]) => options.diffstat.setting),
        ];
        expect(showHeaderTab).toHaveBeenCalled();
        expect(vi.mocked(showVisit).mock.calls.length).toBeGreaterThan(1);
        for (const setting of settings) expect(setting).toBe(live?.diffstat);
      });

      it.each([COMMIT, PULL_FILES])(
        "gives GitHub's counters back on $page while off, and stands in again once on, in the saved view",
        async (page) => {
          // Raw key on purpose, so the test outlives a move to typed storage items.
          await fakeBrowser.storage.sync.set({ diffstatView: "total" });
          await useRealShowVisit();
          await open(page);
          expectStandInsIn("total", page);

          await turn(false);
          await vi.waitFor(() => expect(document.querySelector(".gh-prism-diffstat")).toBeNull());
          expect(sheetsStyling("gh-prism-diffstat")).toHaveLength(0);
          expect(await fakeBrowser.storage.sync.get("diffstatView")).toEqual({
            diffstatView: "total",
          });

          await turn(true);
          await vi.waitFor(() => expectStandInsIn("total", page));
        },
      );

      it("opens with GitHub's counters when off at load", async () => {
        await turn(false);
        await useRealShowVisit();
        await open(COMMIT);

        expect(showVisit).toHaveBeenCalled();
        expect(document.querySelector(".gh-prism-diffstat")).toBeNull();

        await turn(true);
        await vi.waitFor(() => expectStandInsIn("breakout", COMMIT));
      });
    });

    describe("code owners setting", () => {
      const turn = (on: boolean) => fakeBrowser.storage.sync.set({ codeOwners: on });
      const ownersButton = () => document.querySelector(".gh-prism-pr-owners");
      const lastSignal = (fn: typeof showReviewerFiles | typeof showOwnerSection) =>
        vi.mocked(fn).mock.calls.at(-1)?.[1];
      const ownedFiles = () => {
        vi.mocked(readCodeOwners).mockResolvedValue(
          new Map([
            ["src/lib.rs", { owners: [{ token: "@octocat" }], ownedByViewer: false }],
            ["src/engine.rs", { owners: [{ token: "@hubot" }], ownedByViewer: false }],
          ]),
        );
        vi.mocked(readReviewersWithTeams).mockResolvedValue([]);
      };

      beforeEach(() => {
        const page = findFilesPage(document);
        const row = page && findFilesToolbar(page);
        if (!row) throw new Error("fixture has no toolbar");
        row.outerHTML = prToolbar;
      });

      it("opens a pull request with code owners off showing none of them and reading nothing", async () => {
        await turn(false);
        const fetchFn = routedFetch({});
        vi.stubGlobal("fetch", fetchFn);

        await run();
        await afterMutations();

        expect(readCodeOwners).not.toHaveBeenCalled();
        expect(readReviewersWithTeams).not.toHaveBeenCalled();
        expect(readOwnership).not.toHaveBeenCalled();
        expect(showReviewerFiles).not.toHaveBeenCalled();
        expect(showOwnerSection).not.toHaveBeenCalled();
        expect(ownersButton()).toBeNull();
        expect(vi.mocked(showVisit).mock.calls.at(-1)?.[2].owners).toBeUndefined();
        expect(
          fetchFn.mock.calls
            .map(([url]) => String(url))
            .filter((url) => /page_data\/(codeowners|review_requests)|\/teams\//.test(url)),
        ).toEqual([]);
      });

      it("turns code owners off and back on on a mounted pull request without a reload", async () => {
        ownedFiles();
        await run();
        await vi.waitFor(() => expect(ownersButton()).not.toBeNull());

        await turn(false);
        await vi.waitFor(() => expect(ownersButton()).toBeNull());
        expect(lastSignal(showReviewerFiles)?.aborted).toBe(true);
        expect(lastSignal(showOwnerSection)?.aborted).toBe(true);
        const reviewerMounts = vi.mocked(showReviewerFiles).mock.calls.length;
        const sectionMounts = vi.mocked(showOwnerSection).mock.calls.length;

        await turn(true);
        await vi.waitFor(() => expect(ownersButton()).not.toBeNull());
        expect(vi.mocked(showReviewerFiles).mock.calls.length).toBe(reviewerMounts + 1);
        expect(vi.mocked(showOwnerSection).mock.calls.length).toBe(sectionMounts + 1);
        expect(lastSignal(showReviewerFiles)?.aborted).toBe(false);
        expect(lastSignal(showOwnerSection)?.aborted).toBe(false);
        expect(readCodeOwners).toHaveBeenCalledTimes(2);
      });

      it("stops reading code owners when they're turned off mid-read", async () => {
        await run();
        await afterMutations();
        const signal = vi.mocked(readCodeOwners).mock.calls[0]?.[2];
        expect(signal?.aborted).toBe(false);

        await turn(false);

        await vi.waitFor(() => expect(signal?.aborted).toBe(true));
      });

      it("shows every file on an owner-filtered pull request while code owners are off, and narrows it once they're on", async () => {
        const hiddenDiffs = () => document.querySelectorAll("[data-gh-prism-hidden]");
        ownedFiles();
        vi.mocked(intentFor).mockResolvedValue(landedWith());
        vi.stubGlobal("requestIdleCallback", vi.fn());
        await useRealShowVisit();
        history.replaceState(null, "", `${PR}?gh-prism-owner=octocat`);
        mountEveryDiff();
        await turn(false);

        await run();
        await vi.advanceTimersByTimeAsync(100);
        expect(document.querySelector(".gh-prism-sections")).not.toBeNull();
        expect(hiddenDiffs()).toHaveLength(0);
        expect(location.search).toContain("gh-prism-owner=octocat");

        await turn(true);
        await vi.waitFor(() => expect(hiddenDiffs().length).toBeGreaterThan(0));

        await turn(false);
        await vi.waitFor(() => expect(hiddenDiffs()).toHaveLength(0));
        expect(location.search).toContain("gh-prism-owner=octocat");
      });

      it.each([
        {
          page: "a header tab with a Reviewers list",
          path: "/o/r/pull/3",
          load: loadHeaderFixture,
          show: () => {
            document.getElementById("partial-discussion-sidebar")?.remove();
            document.body.insertAdjacentHTML(
              "beforeend",
              '<div id="partial-discussion-sidebar"><form id="pull-request-reviewers-form-1"><span class="css-truncate"><div><a href="/orgs/o/teams/team"></a></div></span></form></div>',
            );
          },
        },
        {
          page: "the classic page",
          path: "/o/r/pull/1/files",
          load: () => loadClassicCommentsFixture(""),
          show: () => {
            const toolbar = document.querySelector("#files_bucket .pr-toolbar");
            toolbar?.replaceWith(toolbar.cloneNode(true));
          },
        },
      ])(
        "shows no code owner shields on $page while code owners are off, and shows them once on",
        async ({ path, load, show }) => {
          history.replaceState(null, "", path);
          load();
          await turn(false);

          await run();
          show();
          await afterMutations();
          expect(readOwnership).not.toHaveBeenCalled();
          expect(showReviewerFiles).not.toHaveBeenCalled();

          await turn(true);
          await vi.waitFor(() => expect(showReviewerFiles).toHaveBeenCalledOnce());
          show();
          await afterMutations();
          await afterMutations();
          expect(readOwnership).toHaveBeenCalledOnce();
        },
      );
    });
  });
});

describe("while gh-prism is turned off", () => {
  beforeEach(async () => {
    await fakeBrowser.storage.sync.set({ enabled: false });
  });

  it.each([
    ...FILES_PAGES,
    { page: "a header tab", path: "/o/r/pull/3", load: () => loadHeaderFixture() },
    { page: "the classic page", path: "/o/r/pull/1/files", load: () => loadClassicFixture("") },
  ])("draws, binds, observes, and listens to nothing on $page", async ({ path, load }) => {
    history.replaceState(null, "", path);
    load();
    const styles = document.querySelectorAll("style").length;
    const spies = [
      vi.spyOn(document, "addEventListener"),
      vi.spyOn(window, "addEventListener"),
      vi.spyOn(MutationObserver.prototype, "observe"),
      vi.spyOn(fakeBrowser.storage.sync.onChanged, "addListener"),
      vi.spyOn(fakeBrowser.storage.local.onChanged, "addListener"),
    ];
    const onInvalidated = vi.fn();

    await contentScript.main({
      signal: controller.signal,
      onInvalidated,
    } as unknown as ContentScriptContext);
    await afterMutations();

    for (const feature of [
      followSettings,
      showVisit,
      showHeaderTab,
      dockSidebar,
      showOwnerSection,
      conversationPanel,
      connectPrData,
      ...spies,
      onInvalidated,
    ]) {
      expect(feature).not.toHaveBeenCalled();
    }
    expect(document.querySelector("[class*='gh-prism'], [id^='gh-prism']")).toBeNull();
    expect(document.querySelectorAll("style")).toHaveLength(styles);
  });

  it("runs once it is turned on", async () => {
    await fakeBrowser.storage.sync.set({ enabled: true });

    await run();

    expect(followSettings).toHaveBeenCalled();
  });
});
