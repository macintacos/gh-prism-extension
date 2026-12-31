// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, type Mock, onTestFinished, vi } from "vitest";
import { findFilesPage } from "../../../entrypoints/content/files-page";
import {
  type ChaptersActions,
  type ChaptersState,
  showChapters,
} from "../../../entrypoints/content/guide/chapters";
import type { PrCommit } from "../../../utils/github/pr-commits";
import { loadCommitFilterFixture } from "../../fixtures/files-page";
import { isHiddenBySheets } from "../../fixtures/sheets";

const [A, B, C] = ["a", "b", "c"].map((digit) => digit.repeat(40)) as [string, string, string];

const commit = (sha: string, fields: Partial<PrCommit> = {}): PrCommit => ({
  sha,
  title: `feat(lib): step ${sha[0]}`,
  bodyHtml: "",
  authoredAt: "2026-11-14T22:04:17Z",
  authors: [{ name: "octocat", path: "/octocat" }],
  isMerge: false,
  ...fields,
});

let controller: AbortController;
let actions: { [Name in keyof ChaptersActions]: Mock<ChaptersActions[Name]> };

function show(fields: Partial<ChaptersState> = {}) {
  const page = findFilesPage(document);
  if (!page) throw new Error("fixture lacks the Files changed markup");
  const chapters = showChapters(page, controller.signal, {
    pr: { kind: "pr", owner: "o", repo: "r", number: 7 },
    actions,
    now: new Date("2026-12-30T12:00:00Z"),
  });
  const state: ChaptersState = {
    commits: [commit(A), commit(B), commit(C)],
    truncated: false,
    sizes: {},
    reviewed: new Set(),
    open: B,
    next: C,
    diffs: "shown",
    ...fields,
  };
  chapters.draw(state);
  return { chapters, state };
}

const rows = () => [...document.querySelectorAll<HTMLElement>(".gh-prism-guide-row")];
const rowOf = (sha: string) =>
  rows().find((row) => row.dataset.sha === sha) ?? expect.fail(`no row for ${sha}`);
const titleButton = (sha: string) =>
  rowOf(sha).querySelector<HTMLButtonElement>("button[aria-expanded]") ?? expect.fail("no title");
const reviewedButton = (sha: string) =>
  rowOf(sha).querySelector<HTMLButtonElement>("button[aria-pressed]");
const list = () =>
  document.querySelector('[data-testid="progressive-diffs-list"]') ?? expect.fail("no list");
const isBefore = (a: Element, b: Element) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
const buttonNamed = (name: RegExp) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((button) =>
    name.test(button.textContent ?? ""),
  );
/** The key `button` says it takes: to assistive technology, in its tooltip, and on its keycap. */
const keyNamedBy = (button: HTMLElement | null | undefined) => {
  const cap = button?.querySelector(".gh-prism-key");
  return {
    shortcut: button?.getAttribute("aria-keyshortcuts"),
    tip: button?.dataset.tip,
    capped: Boolean(cap && !isHiddenBySheets(cap)),
  };
};

beforeEach(() => {
  loadCommitFilterFixture();
  controller = new AbortController();
  actions = { open: vi.fn(), review: vi.fn(), goOn: vi.fn(), seeAll: vi.fn() };
});

afterEach(() => {
  controller.abort();
  document.head.replaceChildren();
});

describe("the commits", () => {
  it("each take a row, oldest first, around GitHub's own diffs", () => {
    show();

    expect(rows().map((row) => row.dataset.sha)).toEqual([A, B, C]);
    expect(isBefore(rowOf(A), rowOf(B))).toBe(true);
    expect(isBefore(rowOf(B), list())).toBe(true);
    expect(isBefore(list(), rowOf(C))).toBe(true);
  });

  it("open one at a time, which alone shows its message", () => {
    show({
      commits: [commit(A, { bodyHtml: "Not this one." }), commit(B, { bodyHtml: "Why **B**." })],
    });

    expect(titleButton(A).getAttribute("aria-expanded")).toBe("false");
    expect(titleButton(B).getAttribute("aria-expanded")).toBe("true");
    const message = document.querySelector(".gh-prism-guide-message");
    expect(message?.textContent).toBe("Why B.");
    expect(message?.querySelector("strong")?.textContent).toBe("B");
    expect(message && isBefore(message, list())).toBe(true);
  });

  it("carry GitHub's links into the message and leave its other markup as text", () => {
    const bodyHtml =
      'Closes <a href="https://github.com/o/r/issues/1">#1</a> &lt;b&gt;now&lt;/b&gt;';
    show({ commits: [commit(B, { bodyHtml })] });

    const message = document.querySelector(".gh-prism-guide-message");
    expect(message?.querySelector("a")?.getAttribute("href")).toBe(
      "https://github.com/o/r/issues/1",
    );
    expect(message?.textContent).toBe("Closes #1 <b>now</b>");
    expect(message?.querySelector("b")).toBeNull();
  });

  it.each([
    ["feat(lib): add the helpers", "Feature lib: Add the helpers"],
    ["tidy up", "Tidy up"],
    ["fix: `npm` is gone", "Fix npm is gone"],
  ])("title %j as %j", (title, expected) => {
    show({ commits: [commit(B, { title })] });

    expect(titleButton(B).querySelector(".gh-prism-guide-title")?.textContent).toBe(expected);
  });

  it("say how much each changes once that is known", () => {
    const { chapters, state } = show();
    expect(rowOf(A).textContent).not.toContain("file");

    chapters.draw({ ...state, sizes: { [A]: { files: 1, added: 1200, removed: 0 } } });

    expect(rowOf(A).textContent).toContain("1 file");
    expect(rowOf(A).textContent).toContain("+1,200");
    expect(rowOf(B).textContent).not.toContain("file");
  });

  it("ask to open, and the open one to shut", () => {
    show();

    titleButton(C).click();
    titleButton(B).click();

    expect(actions.open.mock.calls).toEqual([[C], [undefined]]);
  });

  it("ask to be marked reviewed, and unmarked", () => {
    show({ reviewed: new Set([A]) });
    expect(reviewedButton(A)?.getAttribute("aria-pressed")).toBe("true");

    reviewedButton(A)?.click();
    reviewedButton(C)?.click();

    expect(actions.review.mock.calls).toEqual([
      [A, false],
      [C, true],
    ]);
  });

  it("name Shift+R on the open one's Reviewed alone, until it is reviewed", () => {
    const { chapters, state } = show();
    const unnamed = { shortcut: null, tip: undefined, capped: false };
    document.documentElement.setAttribute("data-gh-prism-keycaps", "");
    onTestFinished(() => document.documentElement.removeAttribute("data-gh-prism-keycaps"));

    expect(keyNamedBy(reviewedButton(B))).toEqual({
      shortcut: "Shift+R",
      tip: "Mark as reviewed and go on (Shift+R)",
      capped: true,
    });
    expect(reviewedButton(B)?.getAttribute("aria-description")).toBe("Mark as reviewed and go on");
    expect(keyNamedBy(reviewedButton(C))).toEqual(unnamed);

    chapters.draw({ ...state, reviewed: new Set([B]) });

    // Shift+R goes on from it, while a press takes the mark back.
    expect(keyNamedBy(reviewedButton(B))).toEqual(unnamed);
    expect(reviewedButton(B)?.hasAttribute("aria-description")).toBe(false);
  });

  it("hold off the open one's Reviewed until its diffs show", () => {
    const { chapters, state } = show({ diffs: "coming" });
    expect(reviewedButton(B)?.getAttribute("aria-disabled")).toBe("true");
    expect(reviewedButton(C)?.hasAttribute("aria-disabled")).toBe(false);

    chapters.draw({ ...state, diffs: "shown" });

    expect(reviewedButton(B)?.hasAttribute("aria-disabled")).toBe(false);
  });

  it("offer no review of a merge", () => {
    show({ commits: [commit(A, { isMerge: true }), commit(B)] });

    expect(reviewedButton(A)).toBeNull();
    expect(reviewedButton(B)).not.toBeNull();
  });

  it("say so when GitHub lists only the first of them", () => {
    show({ truncated: true });

    expect(document.body.textContent).toContain("GitHub lists only the first 3 commits");
  });
});

describe("the open commit's diffs", () => {
  it("are GitHub's own, with its message box out of the way", () => {
    show();

    const box = document
      .querySelector('[class*="CommitAttributionContainer__"]')
      ?.closest(".border");
    expect(isHiddenBySheets(list())).toBe(false);
    expect(box && isHiddenBySheets(box)).toBe(true);
  });

  it("give way to placeholders until GitHub brings them", () => {
    const { chapters, state } = show({ diffs: "coming" });
    expect(isHiddenBySheets(list())).toBe(true);
    expect(document.querySelector(".gh-prism-diff-loading")).not.toBeNull();

    chapters.draw({ ...state, diffs: "shown" });

    expect(isHiddenBySheets(list())).toBe(false);
    expect(document.querySelector(".gh-prism-diff-loading")).toBeNull();
  });

  it("hide with every commit shut", () => {
    show({ open: undefined });

    expect(isHiddenBySheets(list())).toBe(true);
    expect(rows().every((row) => isBefore(row, list()))).toBe(true);
  });

  it("end with the way on to the next commit", () => {
    show();
    expect(document.body.textContent).toContain("Next: Step c");

    buttonNamed(/^Mark as reviewed and go on/)?.click();

    expect(actions.goOn).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["Mark as reviewed and go on", []],
    ["Next commit", [B]],
  ])("end with a button whose tooltip reads %j and its key", (label, reviewed) => {
    show({ reviewed: new Set(reviewed) });

    const goOnButton = buttonNamed(new RegExp(`^${label}`));
    expect(goOnButton?.dataset.tip).toBe(`${label} (Shift+R)`);
    expect(goOnButton?.getAttribute("aria-keyshortcuts")).toBe("Shift+R");
  });

  it("end with the way on alone once the commit is reviewed", () => {
    show({ reviewed: new Set([B]) });

    expect(buttonNamed(/^Mark as reviewed/)).toBeUndefined();
    expect(buttonNamed(/^Next commit/)).toBeDefined();
  });

  it("end without naming a next commit when this is the last to review", () => {
    show({ next: undefined });

    expect(buttonNamed(/^Mark as reviewed/)?.textContent).not.toContain("go on");
    expect(document.body.textContent).not.toContain("Next:");
  });
});

describe("a finished review", () => {
  it("says so and offers every change together", () => {
    show({ open: undefined, next: undefined, reviewed: new Set([A, B, C]) });
    expect(document.body.textContent).toContain("You've reviewed all 3 commits.");

    buttonNamed(/^See all changes/)?.click();

    expect(actions.seeAll).toHaveBeenCalledTimes(1);
  });

  it("doesn't count merges", () => {
    show({
      commits: [commit(A), commit(B, { isMerge: true })],
      open: undefined,
      next: undefined,
      reviewed: new Set([A]),
    });

    expect(document.body.textContent).toContain("You've reviewed the only commit.");
  });

  it("claims none of a pull request of merges alone, and still offers every change", () => {
    show({ commits: [commit(A, { isMerge: true })], open: undefined, next: undefined });

    expect(document.body.textContent).toContain("only merges other branches");
    expect(document.body.textContent).not.toContain("You've reviewed");
    expect(document.body.textContent).not.toContain("Submit your review");
    expect(buttonNamed(/^See all changes/)).toBeDefined();
  });
});

it("stays in place when GitHub replaces what's around it", async () => {
  show();
  const toolbar =
    document.querySelector('section[class*="toolbar__"]') ?? expect.fail("no toolbar");
  const replacement = toolbar.cloneNode(true) as Element;
  toolbar.replaceWith(replacement);
  const late = document.createElement("div");
  list().parentElement?.append(late);
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(isBefore(replacement, rowOf(A))).toBe(true);
  expect(isBefore(late, rowOf(C))).toBe(true);
});

it("keeps focus on a control it moves", () => {
  const { chapters, state } = show();
  titleButton(C).focus();

  chapters.draw({ ...state, open: C, next: A });

  expect(document.activeElement).toBe(titleButton(C));
});

it("keeps focus on the way on as sizes and marks land", () => {
  const { chapters, state } = show();
  const goOnButton = buttonNamed(/^Mark as reviewed and go on/) ?? expect.fail("no way on");
  goOnButton.focus();

  chapters.draw({
    ...state,
    sizes: { [B]: { files: 1, added: 1, removed: 0 } },
    reviewed: new Set([A]),
  });

  expect(document.activeElement).toBe(goOnButton);
});

it("leaves every row where it is while the commits and the open one stay the same", () => {
  const { chapters, state } = show();
  const observer = new MutationObserver(() => {});
  observer.observe(document.body, { childList: true, subtree: true });

  chapters.draw({ ...state, reviewed: new Set([A]) });

  const moved = observer.takeRecords().flatMap(({ addedNodes }) => [...addedNodes]);
  observer.disconnect();
  expect(moved.filter((node) => rows().some((row) => row === node))).toEqual([]);
});

it("leaves GitHub's page as it was once its signal aborts", () => {
  const before = document.body.innerHTML;
  show();

  controller.abort();

  expect(document.body.innerHTML).toBe(before);
});
