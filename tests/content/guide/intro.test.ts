// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type GuideIntroChoice, guideIntro } from "../../../entrypoints/content/guide/intro";

let controller: AbortController;
let choice: GuideIntroChoice;
const save = vi.fn();
const start = vi.fn();

function mount(guiding = false): HTMLButtonElement {
  const button = guideIntro(document, controller.signal, { choice, save, start, guiding });
  document.body.append(button);
  return button;
}

/** Sets the media feature happy-dom reports for `prefers-reduced-motion`. */
function preferReducedMotion(preference: "reduce" | "no-preference"): void {
  const { happyDOM } = window as unknown as {
    happyDOM: { settings: { device: { prefersReducedMotion: string } } };
  };
  happyDOM.settings.device.prefersReducedMotion = preference;
}

const dialog = () => document.querySelector("dialog");
const nameOf = (button: HTMLButtonElement) => button.getAttribute("aria-label");
const buttonNamed = (name: string) =>
  [...(dialog()?.querySelectorAll("button") ?? [])].find(
    (button) => (button.getAttribute("aria-label") ?? button.textContent) === name,
  );
const boxes = () => [...(dialog()?.querySelectorAll<HTMLElement>("[aria-pressed]") ?? [])];
const reviewed = () => boxes().map((box) => box.getAttribute("aria-pressed") === "true");
const openStep = () => dialog()?.querySelector("[data-open]")?.textContent;

beforeEach(() => {
  vi.useFakeTimers();
  controller = new AbortController();
  choice = { seen: false };
});

afterEach(() => {
  controller.abort();
  document.body.replaceChildren();
  preferReducedMotion("no-preference");
  vi.clearAllMocks();
  vi.useRealTimers();
});

it("announces the guide until it is first opened, then stays as a quiet way back", () => {
  const button = mount();
  expect(button.textContent).toBe("New");
  expect(nameOf(button)).toBe("New: about Commit guide");

  button.click();

  expect(dialog()?.open).toBe(true);
  expect(choice.seen).toBe(true);
  expect(button.textContent).toBe("");
  expect(nameOf(button)).toBe("About Commit guide");

  buttonNamed("Not now")?.click();
  expect(dialog()?.open).toBe(false);
  button.click();
  expect(dialog()?.open).toBe(true);
  expect(save).toHaveBeenCalledOnce();
});

it("has a tooltip as a question mark only, since the badge draws its face where the tooltip goes", () => {
  const button = mount();
  expect(button.dataset.tip).toBeUndefined();

  button.click();

  expect(button.dataset.tip).toBe("About Commit guide");
});

it("makes way for another introduction, and is no longer news once opened all the same", () => {
  choice = { seen: false, waits: true };
  const button = mount();
  expect(nameOf(button)).toBe("About Commit guide");
  expect(button.textContent).toBe("");

  button.click();

  expect(save).toHaveBeenCalledOnce();
});

it("breathes on the first page of a tab only", () => {
  expect(mount().hasAttribute("data-steady")).toBe(false);

  expect(mount().hasAttribute("data-steady")).toBe(true);
});

it("says whose it is, that it is a beta, and which keys it takes", () => {
  mount().click();

  expect(dialog()?.querySelectorAll('[role="img"][aria-label="Added by gh-prism"]')).toHaveLength(
    1,
  );
  expect(dialog()?.textContent).toMatch(/\bbeta\b/);
  for (const key of ["Shift+R", "Shift+J", "Shift+K"]) expect(dialog()?.textContent).toContain(key);
});

describe("its example", () => {
  it("reviews two commits by itself, once", () => {
    mount().click();
    expect(reviewed()).toEqual([false, false, false]);
    const first = openStep();

    vi.advanceTimersByTime(60_000);

    expect(reviewed()).toEqual([true, true, false]);
    expect(openStep()).not.toBe(first);
  });

  it("starts over each time the dialog opens", () => {
    const button = mount();
    button.click();
    vi.advanceTimersByTime(60_000);
    buttonNamed("Close")?.click();

    button.click();

    expect(reviewed()).toEqual([false, false, false]);
  });

  it("is the reader's from their first press", () => {
    mount().click();

    boxes()[2]?.click();
    vi.advanceTimersByTime(60_000);

    expect(reviewed()).toEqual([false, false, true]);
  });

  it("holds still for a reader who asks for less motion", () => {
    preferReducedMotion("reduce");
    mount().click();

    vi.advanceTimersByTime(60_000);

    expect(reviewed()).toEqual([false, false, false]);
  });
});

it("starts the guide from its dialog", () => {
  mount().click();

  buttonNamed("Start the guide")?.click();

  expect(dialog()?.open).toBe(false);
  expect(start).toHaveBeenCalledOnce();
});

it("ends with its actions, the main one first, then the mark", () => {
  mount().click();

  const footer = dialog()?.querySelector(".gh-prism-guide-intro-footer");
  const names = [...(footer?.children ?? [])].map(
    (child) => child.getAttribute("aria-label") ?? child.textContent,
  );
  expect(names).toEqual(["Start the guide", "Not now", "Added by gh-prism"]);
});

it("offers no start while the guide is on", () => {
  mount(true).click();
  expect(buttonNamed("Start the guide")).toBeUndefined();

  buttonNamed("Got it")?.click();

  expect(dialog()?.open).toBe(false);
});

it("goes with its page", () => {
  mount().click();

  controller.abort();

  expect(dialog()).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});
