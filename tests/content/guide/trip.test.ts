// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { goesOn, type Trips, trips } from "../../../entrypoints/content/guide/trip";

const [A, B] = ["a", "b"].map((digit) => digit.repeat(40)) as [string, string];
const WHOLE = "/o/r/pull/7/changes";
const ORIGIN = "https://github.com";

const toB = { to: B, href: `${ORIGIN}${WHOLE}/${B}?w=1`, at: `${WHOLE}/${A}` };
const toWhole = { to: undefined, href: `${ORIGIN}${WHOLE}`, at: `${WHOLE}/${A}` };
const earlyToB = { ...toB, awaitsVisit: true };

describe("goesOn", () => {
  it.each([
    ["a page at its commit", toB, `${WHOLE}/${B}`, false, true],
    ["a page at its commit's abbreviation", toB, `${WHOLE}/bbbbbbb`, false, true],
    ["the page it set out at", toB, `${WHOLE}/${A}`, false, false],
    ["the page it set out at, whose visit it awaits", earlyToB, `${WHOLE}/${A}`, false, true],
    ["that page reached by Back or Forward", earlyToB, `${WHOLE}/${A}`, true, false],
    ["another page while it awaits that visit", earlyToB, WHOLE, false, false],
    ["every change's page, on the way to a commit", toB, WHOLE, false, false],
    ["every change's page, on the way there", toWhole, WHOLE, false, true],
    ["a range's page, on the way to every change", toWhole, `${WHOLE}/${A}..${B}`, false, false],
    ["its commit reached by Back or Forward", toB, `${WHOLE}/${B}`, true, false],
    ["another tab", toB, "/o/r/pull/7", false, false],
    ["another pull request's changes", toWhole, "/o/r/pull/8/changes", false, false],
  ])("answers for a visit to %s", (_, trip, pathname, wentBack, on) => {
    expect(goesOn(trip, { pathname, wentBack })).toBe(on);
  });
});

describe("a trip set out again", () => {
  let tab: AbortController;
  let assign: MockInstance<Location["assign"]>;
  let followed: string[];
  let answerRouter: (ready: boolean) => void;
  let travel: Trips;

  beforeEach(() => {
    vi.useFakeTimers();
    tab = new AbortController();
    assign = vi.spyOn(location, "assign").mockImplementation(() => {});
    followed = [];
    history.replaceState(null, "", `${WHOLE}/${A}`);
    document.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        if (event.target instanceof HTMLAnchorElement)
          followed.push(new URL(event.target.href).pathname);
      },
      { signal: tab.signal },
    );
    const router = new Promise<boolean>((resolve) => {
      answerRouter = resolve;
    });
    travel = trips(window, { routerReady: () => router, signal: tab.signal });
  });

  afterEach(() => {
    tab.abort();
    assign.mockRestore();
    vi.useRealTimers();
  });

  const setOutToB = () =>
    travel.setOut({
      to: B,
      href: `${location.origin}${WHOLE}/${B}`,
      from: document.createElement("div"),
    });

  it("goes on as the same trip until it ends", () => {
    const { over } = setOutToB();
    const from = document.createElement("div");

    travel.retry(from);
    expect(travel.current).toMatchObject({ to: B, from, retried: true });
    expect(over.aborted).toBe(false);

    travel.end();
    expect(over.aborted).toBe(true);
  });

  it("follows its link once when the router answers only after that", async () => {
    setOutToB();
    travel.retry(document.createElement("div"));

    answerRouter(true);
    await vi.advanceTimersByTimeAsync(0);

    expect(followed).toEqual([`${WHOLE}/${B}`]);
  });

  it("has the whole time limit again before it loads the page outright", async () => {
    answerRouter(true);
    setOutToB();
    await vi.advanceTimersByTimeAsync(10_000);
    travel.retry(document.createElement("div"));

    await vi.advanceTimersByTimeAsync(11_000);
    expect(assign).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2_000);
    expect(assign).toHaveBeenCalledExactlyOnceWith(`${location.origin}${WHOLE}/${B}`);
  });
});
