// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const page = () =>
  new DOMParser().parseFromString(
    readFileSync(join(import.meta.dirname, "../../entrypoints/popup/index.html"), "utf8"),
    "text/html",
  );

test("the page carries the attributes Primer's theme files select on", () => {
  const doc = page();

  // Primer defines no colour without them.
  expect({ ...doc.documentElement.dataset }).toEqual({
    colorMode: "auto",
    lightTheme: "light",
    darkTheme: "dark",
  });
});

test("the page names its language, so screen readers read it in an English voice", () => {
  expect(page().documentElement.lang).toBe("en");
});

test("the page's module script is left for the bundler, not WXT", () => {
  const doc = page();

  expect(doc.querySelector('script[src="./main.ts"]')?.hasAttribute("wxt-ignore")).toBe(true);
});
