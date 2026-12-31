// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import type { ChaptersActions, ChaptersState } from "../../../entrypoints/content/guide/chapters";
import { showStack } from "../../../entrypoints/content/guide/stack";
import type { PrCommit } from "../../../utils/github/pr-commits";
import { stubResizeObserver } from "../../fixtures/resize-observer";
import { isHiddenBySheets } from "../../fixtures/sheets";
import { setViewport } from "../../fixtures/viewport";

const shaOf = (number: number) => String(number).padStart(40, "0");
const commits = (count: number): PrCommit[] =>
  Array.from({ length: count }, (_, i) => ({
    sha: shaOf(i + 1),
    title: `feat(lib): step ${i + 1}`,
    bodyHtml: "",
    authoredAt: "",
    authors: [],
    isMerge: false,
  }));

let controller: AbortController;
let actions: Pick<
  { [Name in keyof ChaptersActions]: Mock<ChaptersActions[Name]> },
  "open" | "review"
>;
let nav: HTMLElement;

function show(fields: Partial<ChaptersState> = {}) {
  const stack = showStack(nav, controller.signal, actions);
  const state: ChaptersState = {
    commits: commits(3),
    truncated: false,
    sizes: {},
    reviewed: new Set(),
    open: shaOf(2),
    next: shaOf(3),
    diffs: "shown",
    ...fields,
  };
  stack.draw(state);
  return { stack, state };
}

const section = () => nav.querySelector(".gh-prism-section") ?? expect.fail("no section");
const titles = (within: string) =>
  [...nav.querySelectorAll(`${within} .gh-prism-stack-title`)].map((node) => node.textContent);
const above = () => titles(".gh-prism-stack-above");
const below = () => titles(".gh-prism-stack-below");
const buttonNamed = (name: string) =>
  [...nav.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => (button.getAttribute("aria-label") ?? button.textContent) === name,
  ) ?? expect.fail(`no button named ${name}`);

beforeEach(() => {
  stubResizeObserver();
  controller = new AbortController();
  actions = { open: vi.fn(), review: vi.fn() };
  document.body.innerHTML =
    '<div style="overflow-y: auto"><nav><section class="gh-prism-section"></section></nav></div>';
  nav = document.querySelector("nav") ?? expect.fail("no nav");
});

afterEach(() => {
  controller.abort();
  document.head.replaceChildren();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("stands the commits so far over the open one's files, and the rest under them", () => {
  show();

  expect(above()).toEqual(["Step 1", "Step 2"]);
  expect(below()).toEqual(["Step 3"]);
  const order = [".gh-prism-stack-above", ".gh-prism-section", ".gh-prism-stack-below"].map(
    (selector) => [...nav.children].findIndex((child) => child.matches(selector)),
  );
  expect(order).toEqual([0, 1, 2]);
});

it("tells the sidebar which block leads, and how much of the list's ends it covers", () => {
  setViewport({ width: 1440, height: 900 });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.matches(".gh-prism-stack-above") ? 60 : 90;
  });
  const scroller = nav.parentElement ?? expect.fail("no scroller");
  vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 300, 810));
  show();

  expect(nav.querySelector("[data-gh-prism-lead]")?.className).toContain("gh-prism-stack-above");
  expect(nav.style.getPropertyValue("--gh-prism-list-inset-top")).toBe("60px");
  // 90px of commits to come, and the 10px of the pane past the window's edge.
  expect(nav.style.getPropertyValue("--gh-prism-list-inset-bottom")).toBe("100px");
});

it("marks the open commit, with its size once known", () => {
  show({ sizes: { [shaOf(2)]: { files: 17, added: 1013, removed: 10 } } });

  const current = nav.querySelector('[aria-current="step"]');
  expect(current?.textContent).toContain("Step 2");
  expect(current?.textContent).toContain("17 files");
  expect(current?.textContent).toContain("1013 added, 10 removed");
  expect(nav.querySelectorAll("[aria-current]")).toHaveLength(1);
});

describe("a long pull request", () => {
  it("folds all but the last two earlier commits, and the first three to come", () => {
    show({ commits: commits(40), open: shaOf(20) });

    expect(above()).toEqual(["Step 18", "Step 19", "Step 20"]);
    expect(below()).toEqual(["Step 21", "Step 22", "Step 23"]);
  });

  it("unfolds them at a press, and folds them at another or once the reader moves on", () => {
    const { stack, state } = show({ commits: commits(40), open: shaOf(20) });

    buttonNamed("17 earlier").click();
    expect(above()).toHaveLength(20);
    buttonNamed("Show fewer").click();
    expect(above()).toHaveLength(3);

    buttonNamed("17 more").click();
    expect(below()).toHaveLength(20);
    stack.draw({ ...state, open: shaOf(21) });
    expect(below()).toHaveLength(3);
  });

  it("unfolds the earlier commits upwards, from the open one", () => {
    show({ commits: commits(40), open: shaOf(20) });
    const list = nav.querySelector(".gh-prism-stack-above") ?? expect.fail("no list");
    Object.defineProperty(list, "scrollHeight", { value: 600 });

    buttonNamed("17 earlier").click();

    expect(list.scrollTop).toBe(600);
    expect(document.activeElement).toBe(buttonNamed("Show fewer"));
  });

  it("folds nothing for the sake of one row", () => {
    show({ commits: commits(8), open: shaOf(4) });

    expect(above()).toHaveLength(4);
    expect(below()).toHaveLength(4);
  });
});

it("opens a commit by its title, and marks one by its number", () => {
  show({ reviewed: new Set([shaOf(1)]) });

  buttonNamed("Step 3").click();
  expect(actions.open).toHaveBeenCalledWith(shaOf(3));

  const first = buttonNamed("Reviewed, commit 1");
  expect(first.getAttribute("aria-pressed")).toBe("true");
  first.click();
  buttonNamed("Reviewed, commit 3").click();
  expect(actions.review.mock.calls).toEqual([
    [shaOf(1), false],
    [shaOf(3), true],
  ]);
});

it("keeps focus on a commit's number as it is marked", () => {
  const { stack, state } = show();
  const number = buttonNamed("Reviewed, commit 3");
  number.focus();

  stack.draw({ ...state, reviewed: new Set([shaOf(3)]) });

  expect(document.activeElement).toBe(number);
  expect(number.getAttribute("aria-pressed")).toBe("true");
});

it("offers no review of a merge", () => {
  show({ commits: commits(3).map((commit, i) => ({ ...commit, isMerge: i === 0 })) });

  expect(nav.querySelectorAll("[aria-pressed]")).toHaveLength(2);
});

it("swaps the last commit's files for placeholders until the open one's arrive", () => {
  const { stack, state } = show();
  expect(isHiddenBySheets(section())).toBe(false);

  stack.draw({ ...state, open: shaOf(3), diffs: "coming" });
  expect(isHiddenBySheets(section())).toBe(true);
  expect(nav.querySelector(".gh-prism-skeleton")).not.toBeNull();

  stack.draw({ ...state, open: shaOf(3), diffs: "shown" });
  expect(isHiddenBySheets(section())).toBe(false);
  expect(nav.querySelector(".gh-prism-skeleton")).toBeNull();
});

it("lists every commit, and no files, while none is open", () => {
  show({ commits: commits(12), open: undefined });

  expect(above()).toHaveLength(12);
  expect(below()).toEqual([]);
  expect(isHiddenBySheets(section())).toBe(true);
});

it("pins the commits to come to the window's edge, however long the list of files", () => {
  setViewport({ width: 1440, height: 900 });
  const scroller = nav.parentElement ?? expect.fail("no scroller");
  const box = vi.spyOn(scroller, "getBoundingClientRect");
  box.mockReturnValue(new DOMRect(0, 367, 300, 788));
  show();
  expect(nav.style.getPropertyValue("--gh-prism-stack-overhang")).toBe("255px");
  expect(nav.style.getPropertyValue("--gh-prism-stack-room")).toBe("533px");

  box.mockReturnValue(new DOMRect(0, 112, 300, 90));
  document.dispatchEvent(new Event("scroll"));

  expect(nav.style.getPropertyValue("--gh-prism-stack-overhang")).toBe("0px");
  expect(nav.style.getPropertyValue("--gh-prism-stack-room")).toBe("788px");

  // Above the window it still fills one window, or it would grow with every scroll.
  box.mockReturnValue(new DOMRect(0, -400, 300, 1000));
  document.dispatchEvent(new Event("scroll"));
  expect(nav.style.getPropertyValue("--gh-prism-stack-room")).toBe("900px");
});

it("leaves the sidebar as it was once its signal aborts", () => {
  const before = nav.outerHTML;
  show();

  controller.abort();

  expect(nav.outerHTML).toBe(before);
});
