// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import {
  dressConversationFrame,
  showFrameReviewerFiles,
} from "../../../entrypoints/content/conversation/frame";
import {
  CONVERSATION_ESCAPE,
  CONVERSATION_KEY,
  CONVERSATION_LEAVE,
} from "../../../entrypoints/content/conversation/frame-messages";
import { followSettings } from "../../../entrypoints/content/live-settings";
import { CODE_OWNERS } from "../../../utils/settings";
import codeowners from "../../fixtures/codeowners-sandbox.json?raw";
import chrome from "../../fixtures/conversation-chrome.html?raw";
import comments from "../../fixtures/conversation-comments.html?raw";
import overviewChrome from "../../fixtures/conversation-overview-chrome.html?raw";
import conversationPage from "../../fixtures/conversation-page.html?raw";
import { routedFetch } from "../../fixtures/fetch";
import reviewRequests from "../../fixtures/review-requests-sandbox.json?raw";
import sandboxMembers from "../../fixtures/team-members-sandbox.json?raw";

// happy-dom has no Popover API.
HTMLElement.prototype.showPopover = () => {};
HTMLElement.prototype.hidePopover = () => {};

const MARKED = "https://github.com/macintacos/gh-prism-sandbox/pull/1?gh-prism-panel=1";

// happy-dom can't nest a cross-origin frame, so the frame's window is the test's document under a
// stand-in top and parent.
function frameWindow(href = MARKED, top: unknown = {}) {
  const parent = { postMessage: vi.fn() };
  const win = { top, parent, location: new URL(href), document } as unknown as Window;
  return { win, posted: parent.postMessage };
}

const hidden = (selector: string) =>
  getComputedStyle(document.querySelector(selector) as Element).display === "none";

/** Whether neither `selector`'s element nor any ancestor is `display: none`. */
function shown(selector: string): boolean {
  for (let node = document.querySelector(selector); node; node = node.parentElement)
    if (getComputedStyle(node).display === "none") return false;
  return document.querySelector(selector) !== null;
}

// Reports whether the click was prevented, then prevents it so happy-dom doesn't follow the link.
function click(selector: string, init: MouseEventInit = {}): { defaultPrevented: boolean } {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, ...init });
  let defaultPrevented = false;
  document.addEventListener(
    "click",
    (seen) => {
      defaultPrevented = seen.defaultPrevented;
      seen.preventDefault();
    },
    { once: true },
  );
  document.querySelector(selector)?.dispatchEvent(event);
  return { defaultPrevented };
}

beforeEach(() => {
  document.documentElement.removeAttribute("data-gh-prism-panel");
  document.head.replaceChildren();
  document.body.innerHTML = chrome;
});

describe("dressConversationFrame", () => {
  it("leaves a top-level window undressed", () => {
    const top = frameWindow();
    const win = top.win as unknown as { top: unknown };
    win.top = win;
    dressConversationFrame(top.win);
    expect(document.documentElement.hasAttribute("data-gh-prism-panel")).toBe(false);
    expect(hidden(".js-header-wrapper")).toBe(false);
  });

  it("leaves a frame without the marker undressed", () => {
    const { win, posted } = frameWindow("https://github.com/macintacos/gh-prism-sandbox/pull/1");
    dressConversationFrame(win);
    expect(document.documentElement.hasAttribute("data-gh-prism-panel")).toBe(false);
    expect(click("#files").defaultPrevented).toBe(false);
    expect(posted).not.toHaveBeenCalled();
  });

  it("hides GitHub's site header, PR title bar, sticky title, and tab row in the panel", () => {
    dressConversationFrame(frameWindow().win);
    expect(document.documentElement.hasAttribute("data-gh-prism-panel")).toBe(true);
    expect(hidden(".js-header-wrapper")).toBe(true);
    expect(hidden('header[class*="PageLayout-Header"]')).toBe(true);
    expect(hidden(".timeline")).toBe(false);
  });

  it("hides the Overview's sticky title bar and its header down to the tab row, leaving the merge box first", () => {
    document.body.innerHTML = overviewChrome;

    dressConversationFrame(frameWindow().win);

    expect(hidden('[data-testid="diff-comparison-viewer-sticky-header-slot"]')).toBe(true);
    expect(hidden('header[class*="PageLayout-Header"]')).toBe(true);
    expect(shown('section[aria-label="Recommended action"]')).toBe(true);
    expect(shown('section[aria-label="Merge status"]')).toBe(true);
    expect(shown('section[data-overview-sidebar-item][aria-label="Reviewers"]')).toBe(true);
  });

  it("opens the Overview's content 16px below the panel's header, as the Conversation's", () => {
    document.body.innerHTML = overviewChrome;
    const [outer, inner] = document.querySelectorAll('[class*="PageLayout-PageLayoutContent"]');

    dressConversationFrame(frameWindow().win);

    expect(getComputedStyle(outer as Element).marginTop).not.toBe("16px");
    expect(getComputedStyle(inner as Element).marginTop).toBe("16px");
  });

  it("leaves the Conversation's nested layout at GitHub's own gap", () => {
    dressConversationFrame(frameWindow().win);

    const content = document.querySelector(
      '[class*="wrapper__"] [class*="PageLayout-PageLayoutContent"]',
    ) as Element;
    expect(getComputedStyle(content).marginTop).toBe("");
  });

  it("still dresses a page missing a hook", () => {
    document.querySelector(".js-header-wrapper")?.remove();
    expect(() => dressConversationFrame(frameWindow().win)).not.toThrow();
    expect(hidden('header[class*="PageLayout-Header"]')).toBe(true);
  });

  it("lets a fragment link scroll the Conversation", () => {
    const { win, posted } = frameWindow();
    dressConversationFrame(win);
    expect(click("#jump-comment").defaultPrevented).toBe(false);
    expect(posted).not.toHaveBeenCalled();
  });

  it.each([
    [
      "an absolute permalink",
      "https://github.com/macintacos/gh-prism-sandbox/pull/1#issuecomment-1",
      "#issuecomment-1",
    ],
    [
      "a root-relative permalink",
      "/macintacos/gh-prism-sandbox/pull/1#pullrequestreview-1",
      "#pullrequestreview-1",
    ],
    ["a plain link to the Conversation", "/macintacos/gh-prism-sandbox/pull/1", ""],
  ])("keeps %s in the panel, moving only the hash", (_, href, hash) => {
    document.body.insertAdjacentHTML("beforeend", `<a id="same-pr" href="${href}">x</a>`);
    const { win, posted } = frameWindow();
    dressConversationFrame(win);
    expect(click("#same-pr").defaultPrevented).toBe(true);
    expect(posted).not.toHaveBeenCalled();
    expect(win.location.hash).toBe(hash);
    expect(win.location.search).toBe("?gh-prism-panel=1");
  });

  it.each([
    ["#files", "https://github.com/macintacos/gh-prism-sandbox/pull/1/files"],
    ["#other-repo", "https://github.com/macintacos/other/issues/2"],
    ["#other-site", "https://example.com/docs"],
  ])("hands %s, a link leaving the Conversation, to the parent", (id, href) => {
    const { win, posted } = frameWindow();
    dressConversationFrame(win);
    expect(click(id).defaultPrevented).toBe(true);
    expect(posted).toHaveBeenCalledWith({ type: CONVERSATION_LEAVE, href }, "https://github.com");
  });

  it.each<[string, string, MouseEventInit]>([
    ["a modified click", "#files", { metaKey: true }],
    ["a middle click", "#files", { button: 1 }],
    ["a target=_blank link", "#blank", {}],
  ])("lets %s through", (_, id, init) => {
    const { win, posted } = frameWindow();
    dressConversationFrame(win);
    expect(click(id, init).defaultPrevented).toBe(false);
    expect(posted).not.toHaveBeenCalled();
  });

  it("relays Escape to the parent", () => {
    const { win, posted } = frameWindow();
    dressConversationFrame(win);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(posted).toHaveBeenCalledWith({ type: CONVERSATION_ESCAPE }, "https://github.com");
  });

  it("keeps an Escape GitHub handled or typed in an editable", () => {
    const { win, posted } = frameWindow();
    dressConversationFrame(win);
    document.body.addEventListener("keydown", (event) => event.preventDefault(), { once: true });
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    document
      .querySelector("#reply")
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(posted).not.toHaveBeenCalled();
  });

  it.each([
    ["\\", { key: "\\" }],
    ["Shift+\\", { key: "|", shiftKey: true }],
  ])("relays %s to the parent", (key, init) => {
    const { win, posted } = frameWindow();
    dressConversationFrame(win);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
    expect(posted).toHaveBeenCalledWith({ type: CONVERSATION_KEY, key }, "https://github.com");
  });

  it("leaves \\ and | typed into a comment box, or handled by GitHub, to the page", () => {
    const { win, posted } = frameWindow();
    dressConversationFrame(win);
    const reply = document.querySelector("#reply");
    const typed = new KeyboardEvent("keydown", {
      key: "|",
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    reply?.dispatchEvent(typed);
    reply?.dispatchEvent(new KeyboardEvent("keydown", { key: "\\", bubbles: true }));
    document.body.addEventListener("keydown", (event) => event.preventDefault(), { once: true });
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "\\", bubbles: true, cancelable: true }),
    );
    expect(typed.defaultPrevented).toBe(false);
    expect(posted).not.toHaveBeenCalled();
  });
});

describe("showFrameReviewerFiles", () => {
  const SANDBOX_PR = "https://github.com/excessive-dev/gh-prism-codeowners-sandbox/pull/1";
  const FRONTEND_MEMBERS = "https://github.com/orgs/excessive-dev/teams/frontend/members";
  const sandboxFetch = () =>
    routedFetch({
      [`${SANDBOX_PR}/page_data/codeowners`]: () => Promise.resolve(new Response(codeowners)),
      [`${SANDBOX_PR}/page_data/review_requests`]: () =>
        Promise.resolve(new Response(reviewRequests)),
    });
  const hoverFrontendShield = async () => {
    await vi.advanceTimersByTimeAsync(0);
    document
      .getElementById("codeowner-excessive-dev/frontend")
      ?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    await vi.advanceTimersByTimeAsync(200);
  };

  const ownShields = () => document.querySelectorAll("button[data-gh-prism-owner]");
  const filesPopup = () => document.querySelector(".gh-prism-reviewer-files");
  const turn = (on: boolean) => fakeBrowser.storage.sync.set({ codeOwners: on });
  /** The code owners setting as this tab follows it, after turning it `on`. */
  const codeOwners = async (on = true) => {
    await turn(on);
    return (await followSettings([CODE_OWNERS], controller.signal)).codeOwners;
  };

  let controller: AbortController;
  beforeEach(() => {
    fakeBrowser.reset();
    vi.useFakeTimers();

    document.body.innerHTML = conversationPage;

    controller = new AbortController();
  });
  afterEach(() => {
    controller.abort();
    vi.useRealTimers();
  });

  it("lists a code owner's files from their shield in the panel's frame", async () => {
    const win = frameWindow(`${SANDBOX_PR}?gh-prism-panel=1`).win;

    showFrameReviewerFiles(win, sandboxFetch(), await codeOwners(), controller.signal);
    await hoverFrontendShield();

    expect(document.querySelector(".gh-prism-reviewer-files")?.textContent).toContain(
      "Code owner of 2 files in this pull request",
    );
  });

  it("leaves a frame without the marker to GitHub's shield", async () => {
    const fetchFn = sandboxFetch();

    showFrameReviewerFiles(
      frameWindow(SANDBOX_PR).win,
      fetchFn,
      await codeOwners(),
      controller.signal,
    );
    await hoverFrontendShield();

    expect(document.querySelector(".gh-prism-reviewer-files")).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("lists a comment author's files from their shield, reading each team's members once", async () => {
    document.body.innerHTML = conversationPage + comments;
    const fetchFn = routedFetch({
      [`${SANDBOX_PR}/page_data/codeowners`]: () => Promise.resolve(new Response(codeowners)),
      [`${SANDBOX_PR}/page_data/review_requests`]: () =>
        Promise.resolve(new Response(reviewRequests)),
      [FRONTEND_MEMBERS]: () => Promise.resolve(new Response(sandboxMembers)),
    });

    showFrameReviewerFiles(
      frameWindow(`${SANDBOX_PR}?gh-prism-panel=1`).win,
      fetchFn,
      await codeOwners(),
      controller.signal,
    );
    await vi.advanceTimersByTimeAsync(0);
    document
      .querySelector(".gh-prism-comment-shield")
      ?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    await vi.advanceTimersByTimeAsync(200);

    const popup = document.querySelector(".gh-prism-reviewer-files");
    expect(popup).not.toBeNull();
    expect(popup?.querySelector("li")).not.toBeNull();
    expect(popup?.querySelector("a.gh-prism-owner-filter")).toBeNull();
    expect(fetchFn.mock.calls.filter(([url]) => String(url) === FRONTEND_MEMBERS)).toHaveLength(1);
  });

  it("shows no shields while code owners are off, and shows them again once on", async () => {
    const fetchFn = sandboxFetch();

    showFrameReviewerFiles(
      frameWindow(`${SANDBOX_PR}?gh-prism-panel=1`).win,
      fetchFn,
      await codeOwners(false),
      controller.signal,
    );
    await hoverFrontendShield();
    expect(filesPopup()).toBeNull();
    expect(ownShields()).toHaveLength(0);
    expect(fetchFn).not.toHaveBeenCalled();

    await turn(true);
    await hoverFrontendShield();
    expect(filesPopup()).not.toBeNull();

    await turn(false);
    await vi.waitFor(() => expect(filesPopup()).toBeNull());
    expect(ownShields()).toHaveLength(0);
  });

  it("mounts nothing when code owners turn off before the frame's page loads", async () => {
    const fetchFn = sandboxFetch();
    const readyState = vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
    showFrameReviewerFiles(
      frameWindow(`${SANDBOX_PR}?gh-prism-panel=1`).win,
      fetchFn,
      await codeOwners(),
      controller.signal,
    );

    await turn(false);
    await vi.advanceTimersByTimeAsync(0);
    readyState.mockRestore();
    document.dispatchEvent(new Event("DOMContentLoaded"));
    await hoverFrontendShield();

    expect(filesPopup()).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
