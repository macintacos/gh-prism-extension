// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { showKeycaps } from "../../../entrypoints/content/ui/keycap";

/** A media query list whose `matches` the test flips, announcing each flip with `change`. */
function stubMatchMedia(matches: boolean) {
  const query = Object.assign(new EventTarget(), { matches });
  const matchMedia = vi.spyOn(window, "matchMedia").mockReturnValue(query as MediaQueryList);
  const flip = (next: boolean) => {
    query.matches = next;
    query.dispatchEvent(new Event("change"));
  };
  return { matchMedia, flip };
}

const keycapsShown = () => document.documentElement.hasAttribute("data-gh-prism-keycaps");

describe("showKeycaps", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.removeAttribute("data-gh-prism-keycaps");
  });

  it("sets the attribute until its signal aborts", () => {
    const { matchMedia } = stubMatchMedia(false);
    const controller = new AbortController();

    showKeycaps(window, controller.signal);

    expect(matchMedia).toHaveBeenCalledWith("(hover: none) and (pointer: coarse)");
    expect(keycapsShown()).toBe(true);

    controller.abort();

    expect(keycapsShown()).toBe(false);
  });

  it("removes the attribute while on a touch screen, and stops following it once its signal aborts", () => {
    const { flip } = stubMatchMedia(false);
    const controller = new AbortController();
    showKeycaps(window, controller.signal);

    flip(true);
    expect(keycapsShown()).toBe(false);
    flip(false);
    expect(keycapsShown()).toBe(true);

    controller.abort();
    flip(false);
    expect(keycapsShown()).toBe(false);
  });
});
