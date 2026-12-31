// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { goesOn } from "../../../entrypoints/content/guide/trip";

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
