// @vitest-environment happy-dom
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  type MockInstance,
  vi,
} from "vitest";
import { findFilesPage } from "../../../entrypoints/content/files-page";
import {
  type CommitGuide,
  commitGuide,
  type GuideChoice,
  type ShownGuide,
} from "../../../entrypoints/content/guide/guide";
import type { ReviewSources } from "../../../entrypoints/content/guide/review";
import { type FilesRoute, readFilesRoute } from "../../../utils/github/files-route";
import type { PrCommit, PrCommits } from "../../../utils/github/pr-commits";
import type { IntentResult, PendingIntent } from "../../../utils/intent/read";
import { once } from "../../../utils/once";
import { loadCommitFilterFixture, loadFixture } from "../../fixtures/files-page";

const [A, B, C] = ["a", "b", "c"].map((digit) => digit.repeat(40)) as [string, string, string];
const WHOLE = "/o/r/pull/7/changes";
const at = (sha: string) => `${WHOLE}/${sha}`;

const commit = (sha: string): PrCommit => ({
  sha,
  title: `step ${sha[0]}`,
  bodyHtml: "",
  authoredAt: "",
  authors: [],
  isMerge: false,
});

let tab: AbortController;
let choice: GuideChoice;
let saved: boolean[];
let marks: Set<string>;
let commits: PrCommits | undefined;
/** Whether GitHub's router takes link clicks, or its answer still to come. */
let routerIsReady: boolean | Promise<boolean>;
let introSeen: Mock<() => void>;
let guide: CommitGuide;
/** Every link the guide had GitHub's router follow. */
let followed: string[];
/** What the guide read, by the route it was asked for, and until when. */
let readFor: string[];
let readUntil: Map<string, AbortSignal>;
let page = new AbortController();
let visit = new AbortController();

const landed: IntentResult = { ok: false, problem: "failed" };

/** Shows the page at `path` as GitHub would after a navigation, and the guide's part of it. */
function arrive(path: string, { sameDiffs = false } = {}): ShownGuide {
  page.abort();
  visit.abort();
  page = new AbortController();
  visit = new AbortController();
  history.replaceState(null, "", path);
  if (!sameDiffs) (path.startsWith(`${WHOLE}/`) ? loadCommitFilterFixture : loadFixture)();
  const route = readFilesRoute(location.pathname) ?? expect.fail("not a Files changed path");
  return mount(visitTo(route));
}

/** Shows the page at `path` as the browser's Back or Forward brings it. */
function goBack(path: string, options?: { sameDiffs?: boolean }): ShownGuide {
  history.replaceState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  return arrive(path, options);
}

/** Goes to another of the pull request's tabs, as GitHub's router does. */
function goToConversation(): void {
  page.abort();
  visit.abort();
  history.replaceState(null, "", "/o/r/pull/7");
  document.body.replaceChildren();
  document.dispatchEvent(new Event("soft-nav:end"));
}

function read(asked: FilesRoute, until: AbortSignal): PendingIntent {
  const name = asked.diff.kind === "commit" ? asked.diff.headSha : "whole";
  readFor.push(name);
  readUntil.set(name, until);
  return () => landed;
}

function visitTo(route: FilesRoute): ReturnType<CommitGuide["visit"]> {
  const { signal } = visit;
  return guide.visit(
    route,
    signal,
    once(() => read(route, signal)),
  );
}

function mount(visited: ReturnType<CommitGuide["visit"]>): ShownGuide {
  const found = findFilesPage(document) ?? expect.fail("fixture lacks the Files changed markup");
  const shown = visited?.show(found, page.signal, () => {
    page.abort();
    page = new AbortController();
    mount(visited);
  });
  return shown ?? expect.fail("no guide on this page");
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const button = () =>
  document.querySelector<HTMLButtonElement>(".gh-prism-guide-button") ?? expect.fail("no button");
const openSha = () =>
  document.querySelector<HTMLElement>(".gh-prism-guide-row[data-open]")?.dataset.sha;
const showsDiffs = () =>
  document.querySelector("[data-gh-prism-guide]")?.getAttribute("data-gh-prism-guide");
const reviewedBox = (sha: string) =>
  document.querySelector<HTMLButtonElement>(
    `.gh-prism-guide-row[data-sha="${sha}"] .gh-prism-guide-reviewed`,
  ) ?? expect.fail(`no box for ${sha}`);
const press = (key: string, init: KeyboardEventInit = {}) =>
  document.body.dispatchEvent(
    new KeyboardEvent("keydown", { key, shiftKey: true, bubbles: true, cancelable: true, ...init }),
  );

beforeEach(() => {
  tab = new AbortController();
  choice = { on: true };
  saved = [];
  marks = new Set();
  commits = { commits: [A, B, C].map(commit), truncated: false };
  routerIsReady = true;
  introSeen = vi.fn();
  followed = [];
  readFor = [];
  readUntil = new Map();
  const sources: ReviewSources = {
    commits: async () => commits,
    sizes: async () => undefined,
    marks: {
      read: async () => new Set(marks),
      mark: async (_pr, sha, on) => void (on ? marks.add(sha) : marks.delete(sha)),
    },
  };
  guide = commitGuide(window, {
    choice,
    save: (on) => saved.push(on),
    intro: { choice: { seen: false }, save: introSeen },
    sources,
    read,
    afterLanding: (_intent, task) => task(),
    routerReady: async () => routerIsReady,
    signal: tab.signal,
  });
  document.addEventListener(
    "click",
    (event) => {
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (!link) return;
      event.preventDefault();
      followed.push(new URL(link.href).pathname);
    },
    { signal: tab.signal },
  );
});

afterEach(() => {
  page.abort();
  visit.abort();
  tab.abort();
  document.body.replaceChildren();
  document.head.replaceChildren();
  vi.useRealTimers();
});

describe("while the guide is off", () => {
  beforeEach(() => {
    choice.on = false;
  });

  it("leaves the page as it is, offering its button unpressed", async () => {
    const { intent } = arrive(WHOLE);
    await settle();

    expect(button().getAttribute("aria-pressed")).toBe("false");
    expect(showsDiffs()).toBeUndefined();
    expect(intent(() => {})).toEqual(landed);
    expect(readFor).toEqual(["whole"]);
    expect(followed).toEqual([]);
  });

  it("turns on at a press, remembers it, and goes to the first commit", async () => {
    arrive(WHOLE);

    button().click();
    await settle();

    expect(saved).toEqual([true]);
    expect(button().getAttribute("aria-pressed")).toBe("true");
    expect(followed).toEqual([at(A)]);
  });

  it("turns on in place on a commit's page, reading that commit whole", async () => {
    arrive(at(B));

    button().click();
    await settle();

    expect(openSha()).toBe(B);
    expect(followed).toEqual([]);
  });

  it("leaves GitHub's own moves between commits to GitHub", async () => {
    arrive(WHOLE);
    await settle();
    vi.useFakeTimers();
    const assign = vi.spyOn(location, "assign").mockImplementation(() => {});

    const { leaving } = arrive(at(B), { sameDiffs: true });
    await vi.advanceTimersByTimeAsync(15_000);

    expect(leaving).toBe(false);
    expect(showsDiffs()).toBeUndefined();
    expect(assign).not.toHaveBeenCalled();
    assign.mockRestore();
  });

  it("waits for a commit's diffs when turned on while GitHub is still bringing them", async () => {
    arrive(at(A));
    arrive(at(B), { sameDiffs: true });

    button().click();
    await settle();

    expect(openSha()).toBe(B);
    expect(showsDiffs()).toBe("coming");
  });

  it("adds nothing on a commit's own page, outside a pull request", () => {
    const route = readFilesRoute(`/o/r/commit/${A}`) ?? expect.fail("no route");

    visit = new AbortController();

    expect(visitTo(route)).toBeUndefined();
  });
});

it.each([
  { on: false, path: WHOLE, reads: "whole" },
  { on: false, path: at(B), reads: "whole" },
  { on: true, path: at(B), reads: B },
])("starts reading $path before its page renders (guide on: $on)", ({ on, path, reads }) => {
  choice.on = on;

  visitTo(readFilesRoute(path) ?? expect.fail("no route"));

  expect(readFor).toEqual([reads]);
});

describe("opening a pull request's changes", () => {
  it("goes to the first commit not yet reviewed, reading nothing for the page it leaves", async () => {
    marks.add(A);

    const { intent } = arrive(WHOLE);
    const landing = vi.fn();
    void Promise.resolve(intent(() => {})).then(landing);
    await settle();

    expect(followed).toEqual([at(B)]);
    expect(openSha()).toBe(B);
    expect(showsDiffs()).toBe("coming");
    expect(readFor).toEqual([B]);
    expect(landing).not.toHaveBeenCalled();
  });

  it("stays, with every commit shut, once all are reviewed", async () => {
    for (const sha of [A, B, C]) marks.add(sha);

    const { intent } = arrive(WHOLE);
    await intent(() => {});
    await settle();

    expect(followed).toEqual([]);
    expect(openSha()).toBeUndefined();
    expect(showsDiffs()).toBe("shut");
    expect(readFor).toEqual(["whole"]);
  });

  it.each([`${WHOLE}#diff-abc`, `${WHOLE}?gh-prism-owner=%40octocat`, `${WHOLE}/${A}..${B}`])(
    "leaves a link to part of them alone: %s",
    async (path) => {
      arrive(path);
      await settle();

      expect(button().getAttribute("aria-pressed")).toBe("false");
      expect(followed).toEqual([]);
      expect(showsDiffs()).toBeUndefined();
    },
  );

  it("shows them as usual, and says so, when the commits can't be read", async () => {
    commits = undefined;

    const { intent } = arrive(WHOLE);
    expect(await intent(() => {})).toEqual(landed);
    await settle();

    expect(showsDiffs()).toBeUndefined();
    expect(button().getAttribute("aria-pressed")).toBe("false");
    expect(document.querySelector('p[role="status"]')?.textContent).toContain(
      "Couldn't read this pull request's commits",
    );
    expect(saved).toEqual([]);
  });
});

describe("a commit's page", () => {
  it("opens that commit and reads its own diff, not a filtered pull request's", async () => {
    const { intent } = arrive(at(B.slice(0, 8)));
    await settle();

    expect(openSha()).toBe(B);
    expect(showsDiffs()).toBe("shown");
    expect(await intent(() => {})).toEqual(landed);
    expect(readFor).toEqual([B.slice(0, 8)]);
  });

  it.each([{ on: true }, { on: false }])(
    "shows as usual, and says why, for a commit GitHub doesn't list (guide on: $on)",
    async ({ on }) => {
      choice.on = on;
      arrive(at("d".repeat(40)));
      if (!on) button().click();
      await settle();

      expect(showsDiffs()).toBeUndefined();
      expect(button().getAttribute("aria-pressed")).toBe("false");
      const notice = document.querySelector('p[role="status"]');
      expect(notice?.textContent).toContain("doesn't include this one");
      expect(notice?.querySelector("button")).toBeNull();
    },
  );

  it("goes to another commit's page when its row is opened", async () => {
    arrive(at(A));
    await settle();

    document
      .querySelector<HTMLButtonElement>(
        `.gh-prism-guide-row[data-sha="${C}"] .gh-prism-guide-toggle`,
      )
      ?.click();
    await settle();
    expect(openSha()).toBe(C);
    expect(showsDiffs()).toBe("coming");
    expect(followed).toEqual([at(C)]);

    arrive(at(C));
    await settle();
    expect(openSha()).toBe(C);
    expect(showsDiffs()).toBe("shown");
  });

  it("holds the placeholders while the URL has moved on but the old diffs still show", async () => {
    arrive(at(A));
    await settle();
    press("J");
    await settle();

    const { intent } = arrive(at(B), { sameDiffs: true });
    const landing = vi.fn();
    void Promise.resolve(intent(() => {})).then(landing);
    await settle();

    expect(showsDiffs()).toBe("coming");
    expect(landing).not.toHaveBeenCalled();
  });

  it("keeps focus on the open commit when GitHub takes it to its own title", async () => {
    arrive(at(A));
    await settle();
    press("J");
    arrive(at(B));
    await settle();
    const heading = () => document.querySelector(".gh-prism-guide-row[data-open] h2");
    expect(document.activeElement).toBe(heading());
    const title = document.createElement("button");
    document.body.append(title);

    title.focus();
    expect(document.activeElement).toBe(heading());

    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    title.focus();
    expect(document.activeElement).toBe(title);
  });

  it("keeps the placeholders up over the swap of the diffs, but holds them back on a load", async () => {
    const heldBack = () => !document.documentElement.hasAttribute("data-gh-prism-guide-arrived");
    arrive(at(A));
    await settle();
    expect(heldBack()).toBe(true);

    press("J");
    arrive(at(B), { sameDiffs: true });
    expect(heldBack()).toBe(false);
    arrive(at(B));
    expect(heldBack()).toBe(false);

    page.abort();
    expect(heldBack()).toBe(true);
  });

  it("leaves focus where it was when the reader came straight to it", async () => {
    arrive(at(A));
    await settle();

    expect(document.activeElement).toBe(document.body);
  });

  it("shuts and opens again without leaving its page", async () => {
    arrive(at(A));
    await settle();
    const toggle = document.querySelector<HTMLButtonElement>(
      `.gh-prism-guide-row[data-sha="${A}"] .gh-prism-guide-toggle`,
    );

    toggle?.click();
    expect(showsDiffs()).toBe("shut");
    toggle?.click();
    await settle();

    expect(showsDiffs()).toBe("shown");
    expect(followed).toEqual([]);
  });

  it("opens the commit GitHub's own keys go to", async () => {
    arrive(at(A));
    await settle();

    arrive(at(C));
    await settle();

    expect(openSha()).toBe(C);
    expect(showsDiffs()).toBe("shown");
  });

  it("waits for the diffs of a commit GitHub's own keys go to, whose URL changes first", async () => {
    arrive(at(A));
    await settle();

    const { leaving } = arrive(at(C), { sameDiffs: true });
    await settle();
    expect(leaving).toBe(true);
    expect(openSha()).toBe(C);
    expect(showsDiffs()).toBe("coming");
    expect(followed).toEqual([]);

    expect(arrive(at(C)).leaving).toBe(false);
    await settle();
    expect(showsDiffs()).toBe("shown");
  });

  it("lists the commits shut after Back to every change, rather than going forward again", async () => {
    arrive(WHOLE);
    await settle();
    arrive(at(A));
    await settle();
    followed = [];

    const { intent } = goBack(WHOLE);
    await settle();

    expect(followed).toEqual([]);
    expect(showsDiffs()).toBe("shut");
    expect(await intent(() => {})).toEqual(landed);

    arrive(WHOLE);
    await settle();
    expect(followed).toEqual([at(A)]);
  });

  it.each([
    { top: 2000, scrolls: true },
    { top: 200, scrolls: false },
  ])("brings a commit opened $top px down into view: $scrolls", async ({ top, scrolls }) => {
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, top, 100, 0),
    );

    arrive(at(C));
    await settle();

    expect(scrollBy.mock.calls.length > 0).toBe(scrolls);
    expect(document.activeElement).toBe(document.body);
    vi.restoreAllMocks();
  });

  it("loads the page outright, clicking no link, when GitHub's router isn't ready", async () => {
    routerIsReady = false;
    arrive(at(A));
    await settle();
    const assign = vi.spyOn(location, "assign").mockImplementation(() => {});

    press("J");
    await settle();

    expect(assign).toHaveBeenCalledExactlyOnceWith(new URL(at(B), location.href).href);
    expect(followed).toEqual([]);
    assign.mockRestore();
  });

  it("loads the page outright when GitHub's router never brings it", async () => {
    arrive(at(A));
    await settle();
    vi.useFakeTimers();
    const assign = vi.spyOn(location, "assign").mockImplementation(() => {});

    press("J");
    await vi.advanceTimersByTimeAsync(15_000);

    expect(assign).toHaveBeenCalledWith(new URL(at(B), location.href).href);
    assign.mockRestore();
  });
});

describe("on the way to a commit", () => {
  let assign: MockInstance<Location["assign"]>;

  beforeEach(() => {
    assign = vi.spyOn(location, "assign").mockImplementation(() => {});
  });

  afterEach(() => {
    assign.mockRestore();
  });

  it("loads nothing once the reader has gone to another tab", async () => {
    arrive(at(A));
    await settle();
    vi.useFakeTimers();
    press("J");
    await vi.advanceTimersByTimeAsync(100);

    goToConversation();
    await vi.advanceTimersByTimeAsync(15_000);

    expect(assign).not.toHaveBeenCalled();
  });

  it("loads nothing when GitHub's router answers after the reader has gone", async () => {
    let answer = (_: boolean) => {};
    routerIsReady = new Promise((resolve) => {
      answer = resolve;
    });
    arrive(at(A));
    await settle();
    press("J");

    history.replaceState(null, "", "/o/r/pull/7");
    answer(true);
    await settle();

    expect(followed).toEqual([]);
    expect(assign).not.toHaveBeenCalled();
  });

  it("is where the reader last asked to go, once they come back from another tab", async () => {
    arrive(at(A));
    await settle();
    press("J");
    await settle();

    goToConversation();
    arrive(at(A));
    await settle();

    expect(openSha()).toBe(A);
    expect(showsDiffs()).toBe("shown");
    expect(followed).toEqual([at(B)]);
  });

  it("gives way to Back", async () => {
    arrive(WHOLE);
    await settle();
    arrive(at(A));
    await settle();
    press("J");
    await settle();
    followed = [];

    goBack(WHOLE);
    await settle();

    expect(followed).toEqual([]);
    expect(showsDiffs()).toBe("shut");
  });

  it("gives way to the reader's own move to a third commit", async () => {
    arrive(at(A));
    await settle();
    press("J");
    await settle();

    arrive(at(C));
    await settle();

    expect(openSha()).toBe(C);
    expect(showsDiffs()).toBe("shown");
    expect(followed).toEqual([at(B)]);
  });

  it("gives way to the reader's own move back once the URL has moved", async () => {
    arrive(at(A));
    await settle();
    press("J");
    await settle();
    arrive(at(B), { sameDiffs: true });
    await settle();

    arrive(at(A));
    await settle();

    expect(openSha()).toBe(A);
    expect(showsDiffs()).toBe("shown");
    expect(followed).toEqual([at(B)]);
  });

  describe("set out on once the URL has moved, but before the visit there starts", () => {
    beforeEach(async () => {
      arrive(at(A));
      await settle();
      press("J");
      await settle();

      history.replaceState(null, "", at(B));
      press("J");
      await settle();
      arrive(at(B));
      await settle();
    });

    it("goes on through that visit, and lands on the commit", async () => {
      expect(openSha()).toBe(C);
      expect(showsDiffs()).toBe("coming");
      expect(followed).toEqual([at(B), at(C), at(C)]);
      expect(readFor).toEqual([A, B, C, B]);
      expect(readUntil.get(C)?.aborted).toBe(false);

      arrive(at(C));
      await settle();

      expect(readFor).toEqual([A, B, C, B]);
      expect(openSha()).toBe(C);
      expect(showsDiffs()).toBe("shown");
      expect(document.activeElement).toBe(
        document.querySelector(".gh-prism-guide-row[data-open] h2"),
      );
    });

    it("holds the open row in place, and focused, on the page in between", () => {
      expect(showsDiffs()).toBe("coming");
      const heading = document.querySelector(".gh-prism-guide-row[data-open] h2");
      expect(document.activeElement).toBe(heading);
      const title = document.createElement("button");
      document.body.append(title);

      title.focus();
      expect(document.activeElement).toBe(heading);

      const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, 400, 100, 0),
      );
      window.dispatchEvent(new Event("scroll"));
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 400, behavior: "instant" });
      vi.restoreAllMocks();
    });

    it("gives way to the reader's own move back there after it", async () => {
      arrive(at(C), { sameDiffs: true });
      await settle();

      arrive(at(B), { sameDiffs: true });
      await settle();

      expect(openSha()).toBe(B);
      expect(showsDiffs()).toBe("shown");
      expect(followed).toEqual([at(B), at(C), at(C)]);
    });
  });

  it("sets out again, once, when GitHub renders the page it set out from anew", async () => {
    history.replaceState(null, "", at(A));
    const visited = visitTo(readFilesRoute(at(A)) ?? expect.fail("no route"));
    const render = async () => {
      page.abort();
      page = new AbortController();
      loadCommitFilterFixture();
      mount(visited);
      await settle();
    };
    await render();
    press("J");
    await settle();

    await render();
    expect(readFor).toEqual([A, B]);
    expect(readUntil.get(B)?.aborted).toBe(false);
    await render();

    expect(readFor).toEqual([A, B]);
    expect(readUntil.get(B)?.aborted).toBe(true);
    expect(followed).toEqual([at(B), at(B)]);
    expect(openSha()).toBe(A);
    expect(showsDiffs()).toBe("shown");
  });

  it("shows the commit on screen at once when the reader turns back before GitHub has moved", async () => {
    arrive(at(A));
    await settle();
    vi.useFakeTimers();
    press("J");
    await vi.advanceTimersByTimeAsync(100);

    press("K");
    await vi.advanceTimersByTimeAsync(15_000);

    expect(openSha()).toBe(A);
    expect(showsDiffs()).toBe("shown");
    // The second link has GitHub drop its move to the first.
    expect(followed).toEqual([at(B), at(A)]);
    expect(assign).not.toHaveBeenCalled();
  });

  it("follows no link back when GitHub's router never took the way out", async () => {
    let answer = (_: boolean) => {};
    routerIsReady = new Promise((resolve) => {
      answer = resolve;
    });
    arrive(at(A));
    await settle();

    press("J");
    press("K");
    answer(false);
    await settle();

    expect(showsDiffs()).toBe("shown");
    expect(followed).toEqual([]);
    expect(assign).not.toHaveBeenCalled();
  });

  it("takes the same diffs back when the reader turns back after the URL has moved", async () => {
    arrive(at(A));
    await settle();
    press("J");
    await settle();
    arrive(at(B), { sameDiffs: true });
    await settle();

    press("K");
    await settle();
    expect(showsDiffs()).toBe("coming");
    expect(followed).toEqual([at(B), at(A)]);

    arrive(at(A), { sameDiffs: true });
    await settle();
    expect(openSha()).toBe(A);
    expect(showsDiffs()).toBe("shown");
  });

  it("marks nothing for a second Shift+R, nor for a second press of the open row's box", async () => {
    arrive(at(A));
    await settle();

    press("R");
    press("R");
    reviewedBox(B).click();
    await settle();

    expect([...marks]).toEqual([A]);
    expect(openSha()).toBe(B);
  });

  it("still marks a commit that isn't open", async () => {
    arrive(at(A));
    await settle();
    press("J");

    reviewedBox(C).click();
    await settle();

    expect([...marks]).toEqual([C]);
  });

  it("stops when the guide is turned off before GitHub has moved", async () => {
    arrive(WHOLE);
    await settle();
    expect(followed).toEqual([at(A)]);

    button().click();
    await settle();

    expect(showsDiffs()).toBeUndefined();
    expect(followed).toEqual([at(A), WHOLE]);
  });

  it("goes back to every change when the guide is turned off after the URL has moved", async () => {
    arrive(WHOLE);
    await settle();
    arrive(at(A), { sameDiffs: true });
    await settle();

    button().click();
    await settle();
    expect(showsDiffs()).toBe("coming");
    expect(followed).toEqual([at(A), WHOLE]);

    arrive(WHOLE, { sameDiffs: true });
    expect(showsDiffs()).toBeUndefined();
  });

  it("waits for GitHub's own move to every change when the guide is turned off during it", async () => {
    arrive(at(A));
    await settle();
    goBack(WHOLE, { sameDiffs: true });
    await settle();

    button().click();
    await settle();

    expect(showsDiffs()).toBe("coming");
    expect(followed).toEqual([]);
  });

  it("stays on a commit when the guide is turned off and on again before GitHub has moved", async () => {
    arrive(at(B));
    await settle();

    button().click();
    await settle();
    button().click();
    await settle();

    expect(openSha()).toBe(B);
    expect(showsDiffs()).toBe("shown");
    expect(followed).toEqual([WHOLE, at(B)]);
  });
});

describe("the files of a commit the reader goes to", () => {
  beforeEach(async () => {
    arrive(at(A));
    await settle();
    press("J");
  });

  it("are read from the moment they set out, once, until they leave its page", async () => {
    expect(readFor).toEqual([A, B]);
    await settle();

    const { intent } = arrive(at(B));
    await settle();

    expect(await intent(() => {})).toEqual(landed);
    expect(readFor).toEqual([A, B]);
    expect(readUntil.get(B)?.aborted).toBe(false);

    arrive(at(C));
    expect(readUntil.get(B)?.aborted).toBe(true);
  });

  it("are read once when the reader goes on and comes back while its page waits for them", async () => {
    await settle();
    arrive(at(B), { sameDiffs: true });
    await settle();

    press("J");
    press("K");
    await settle();

    expect(readFor).toEqual([A, B, C]);
    expect(readUntil.get(B)?.aborted).toBe(false);
  });

  it.each([
    ["turns back", () => press("K")],
    ["goes on to another", () => press("J")],
    ["opens another with GitHub's own controls", () => arrive(at(C))],
    ["leaves for another tab", goToConversation],
  ])("are read no further once the reader %s", async (_, leave) => {
    await settle();

    leave();

    expect(readUntil.get(B)?.aborted).toBe(true);
  });
});

describe("reviewing", () => {
  it("marks the open commit, saves it, and opens the next with Shift+R", async () => {
    arrive(at(A));
    await settle();

    press("R");
    await settle();

    expect([...marks]).toEqual([A]);
    expect(openSha()).toBe(B);
    expect(followed).toEqual([at(B)]);
  });

  it("does the same from the open commit's box, and only marks from another's", async () => {
    arrive(at(A));
    await settle();

    reviewedBox(C).click();
    await settle();
    expect([...marks]).toEqual([C]);
    expect(followed).toEqual([]);

    reviewedBox(A).click();
    await settle();
    expect(followed).toEqual([at(B)]);
  });

  it("only unmarks a reviewed open commit", async () => {
    marks.add(A);
    arrive(at(A));
    await settle();

    reviewedBox(A).click();
    await settle();

    expect([...marks]).toEqual([]);
    expect(openSha()).toBe(A);
  });

  it("finishes with every commit shut after the last", async () => {
    marks.add(A).add(B);
    arrive(at(C));
    await settle();

    press("R");
    await settle();

    expect(openSha()).toBeUndefined();
    expect(document.body.textContent).toContain("You've reviewed all 3 commits.");
    expect(followed).toEqual([]);
  });

  it("steps through the commits with Shift+J and Shift+K, stopping at either end", async () => {
    arrive(at(B));
    await settle();

    press("K");
    await settle();
    arrive(at(A));
    await settle();
    press("K");
    await settle();

    expect(followed).toEqual([at(A)]);
  });

  it.each([
    ["in a field", { target: "input" }],
    ["with Alt", { altKey: true }],
  ])(
    "ignores its keys %s",
    async (_, { target, ...init }: { target?: string; altKey?: boolean }) => {
      arrive(at(A));
      await settle();
      const field = document.createElement("input");
      document.body.append(field);

      (target ? field : document.body).dispatchEvent(
        new KeyboardEvent("keydown", { key: "R", shiftKey: true, bubbles: true, ...init }),
      );

      expect(marks.size).toBe(0);
    },
  );

  it("counts what is reviewed in the toolbar", async () => {
    marks.add(A);
    arrive(at(B));
    await settle();

    expect(document.querySelector(".gh-prism-guide-progress")?.textContent).toBe("1 of 3 reviewed");
  });
});

describe("keyboard focus", () => {
  it("stays on the guide's button as it is pressed on and off", async () => {
    choice.on = false;
    arrive(at(B));

    button().focus();
    button().click();
    await settle();
    expect(document.activeElement).toBe(button());
    expect(button().getAttribute("aria-pressed")).toBe("true");

    button().click();
    await settle();
    expect(document.activeElement).toBe(button());

    arrive(WHOLE);
    await settle();
    expect(document.activeElement).toBe(button());
  });

  it("comes back to the button from GitHub's title when the first commit arrives", async () => {
    choice.on = false;
    arrive(WHOLE);
    button().focus();
    button().click();
    await settle();

    arrive(at(A));
    const title = document.body.appendChild(document.createElement("button"));
    title.focus();

    expect(document.activeElement).toBe(button());
  });

  it("stays where the reader took it after pressing the button", async () => {
    choice.on = false;
    arrive(WHOLE);
    button().focus();
    button().click();
    await settle();
    document.body.appendChild(document.createElement("button")).focus();

    arrive(at(A));
    await settle();

    expect(document.activeElement).not.toBe(button());
  });

  it("stays on the question mark after the introduction starts the guide", async () => {
    const about = () =>
      document.querySelector<HTMLButtonElement>(".gh-prism-guide-about") ?? expect.fail("no intro");
    choice.on = false;
    arrive(at(B));

    about().focus();
    about().click();
    // As a browser's dialog gives focus back while it closes.
    document.querySelector("dialog")?.addEventListener("close", () => about().focus());
    [...document.querySelectorAll("button")]
      .find(({ textContent }) => textContent === "Start the guide")
      ?.click();
    await settle();

    expect(button().getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(about());
  });
});

describe("its introduction", () => {
  const intro = () =>
    document.querySelector<HTMLButtonElement>(".gh-prism-guide-about") ?? expect.fail("no intro");

  it("sits beside the button, and starts the guide", async () => {
    choice.on = false;
    arrive(at(B));
    expect(button().nextElementSibling).toBe(intro());

    intro().click();
    [...document.querySelectorAll("button")]
      .find(({ textContent }) => textContent === "Start the guide")
      ?.click();
    await settle();

    expect(saved).toEqual([true]);
    expect(openSha()).toBe(B);
  });

  it("is no longer news to a reader who turns the guide on without it", () => {
    choice.on = false;
    arrive(at(B));

    button().click();

    expect(introSeen).toHaveBeenCalledOnce();
    expect(intro().textContent).toBe("");
  });

  it("keeps the guide's keys from the page under its dialog", async () => {
    arrive(at(A));
    await settle();
    intro().click();

    document
      .querySelector("dialog button")
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "R", shiftKey: true, bubbles: true }));

    expect(marks.size).toBe(0);
    expect(openSha()).toBe(A);
  });
});

describe("a press GitHub replaces the toolbar under", () => {
  const about = () =>
    document.querySelector<HTMLButtonElement>(".gh-prism-guide-about") ?? expect.fail("no intro");

  /** Presses `control()`, with the visit's page drawn anew before the pointer is released. */
  function pressAcrossSwap(control: () => HTMLElement): void {
    choice.on = false;
    history.replaceState(null, "", at(B));
    visit = new AbortController();
    const visited = visitTo(readFilesRoute(at(B)) ?? expect.fail("no route"));
    const draw = () => {
      page.abort();
      page = new AbortController();
      loadCommitFilterFixture();
      mount(visited);
    };

    draw();
    control().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    draw();
    control().dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  }

  it("turns the guide on, keeping focus on its button as a click does", async () => {
    pressAcrossSwap(button);
    await settle();

    expect(saved).toEqual([true]);
    expect(openSha()).toBe(B);
    expect(document.activeElement).toBe(button());
  });

  it("opens the introduction", () => {
    pressAcrossSwap(about);

    expect(document.querySelector("dialog")?.open).toBe(true);
  });
});

describe("in the sidebar", () => {
  let nav: HTMLElement;
  const showIn = (shown: ShownGuide) => {
    nav = document.body.appendChild(document.createElement("nav"));
    shown.commitsIn?.(nav, page.signal);
  };
  const sideButton = (name: string) =>
    [...nav.querySelectorAll("button")].find(
      (found) => (found.getAttribute("aria-label") ?? found.textContent) === name,
    ) ?? expect.fail(`no ${name} in the sidebar`);
  const current = () => nav.querySelector('[aria-current="step"]')?.textContent;

  it("follows the open commit, whichever list the reader opens it from", async () => {
    showIn(arrive(at(A)));
    await settle();
    expect(current()).toBe("Step a");

    sideButton("Step b").click();
    await settle();

    expect(openSha()).toBe(B);
    expect(current()).toBe("Step b");
    expect(followed).toEqual([at(B)]);

    press("J");
    expect(current()).toBe("Step c");
  });

  it("goes on when the open commit is reviewed there", async () => {
    showIn(arrive(at(A)));
    await settle();

    sideButton("Reviewed, commit 1").click();
    await settle();

    expect([...marks]).toEqual([A]);
    expect(followed).toEqual([at(B)]);
  });

  it("draws at once in a sidebar turned on after the commits were read", async () => {
    const shown = arrive(at(A));
    await settle();

    showIn(shown);

    expect(current()).toBe("Step a");
  });

  it("offers it nothing while the guide is off", () => {
    choice.on = false;

    expect(arrive(at(A)).commitsIn).toBeUndefined();
  });
});

describe("leaving", () => {
  it("turns off at a press, remembers it, and goes back to every change", async () => {
    arrive(at(B));
    await settle();

    button().click();
    await settle();
    expect(saved).toEqual([false]);
    expect(button().getAttribute("aria-pressed")).toBe("false");
    expect(followed).toEqual([WHOLE]);

    const { intent } = arrive(WHOLE);
    await settle();
    expect(showsDiffs()).toBeUndefined();
    expect(intent(() => {})).toEqual(landed);

    button().click();
    await settle();
    expect(openSha()).toBe(A);
    expect(followed).toEqual([WHOLE, at(A)]);
  });

  it("shows every change from the end, staying on for other pull requests", async () => {
    for (const sha of [A, B, C]) marks.add(sha);
    arrive(WHOLE);
    await settle();

    [...document.querySelectorAll("button")]
      .find((el) => el.textContent === "See all changes")
      ?.click();
    await settle();

    expect(saved).toEqual([]);
    expect(showsDiffs()).toBeUndefined();
    expect(button().getAttribute("aria-pressed")).toBe("false");
  });
});
