import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { type BrowserContext, test as base, expect, type Page } from "@playwright/test";
import type { WxtBrowser } from "wxt/browser";
import { launchExtension } from "./harness";

const test = base.extend<{ context: BrowserContext }>({
  context: async ({ browserName }, use) => {
    const { context, profile } = await launchExtension(browserName);

    await use(context);

    await context.close();
    await rm(profile, { recursive: true, force: true });
  },
});

const PAGE_BACKGROUND = { light: "rgb(255, 255, 255)", dark: "rgb(13, 17, 23)" } as const;
const POPUP_ORIGIN_LIMIT =
  "the popup's moz-extension:// origin is a per-profile UUID, and Playwright's Firefox has no service worker to read it from";
const PR_URL = "https://github.com/o/r/pull/1/changes";
const PR_BODY = `<!doctype html>${readFileSync(join(import.meta.dirname, "../tests/fixtures/files-page.html"), "utf8")}`;

/** The settings view's URL, read from the extension's service worker. */
async function popupUrlOf(context: BrowserContext): Promise<string> {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  expect(
    await worker.evaluate(
      () => (globalThis as unknown as { chrome: WxtBrowser }).chrome.runtime.getManifest().action,
    ),
  ).toEqual({ default_popup: "popup.html" });
  return `chrome-extension://${new URL(worker.url()).host}/popup.html`;
}

test("the settings view follows the browser's light and dark preference", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName === "firefox", POPUP_ORIGIN_LIMIT);
  const popupUrl = await popupUrlOf(context);

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(popupUrl);

    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Added by gh-prism" })).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
      PAGE_BACKGROUND[colorScheme],
    );
  }
});

/** Chrome and Firefox cap a popup at 800×600 px and scroll what's taller. */
const POPUP_MAX_HEIGHT = 600;

test("the settings view keeps its header and footer in view while the switches scroll", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName === "firefox", POPUP_ORIGIN_LIMIT);
  await page.setViewportSize({ width: 400, height: POPUP_MAX_HEIGHT });
  await page.goto(await popupUrlOf(context));
  const bottomOf = (box: { y: number; height: number }): number =>
    Math.round((box.y + box.height) * 100) / 100;
  // Read before the scroll: an unpinned footer sits below the fold here, but at the bottom edge
  // once scrolled to the end.
  const footer = await page.locator("footer").boundingBox();
  expect(footer).not.toBeNull();
  expect(footer && bottomOf(footer)).toBe(POPUP_MAX_HEIGHT);

  const master = page.getByRole("switch", { name: "gh-prism on GitHub" });
  await expect(master).toHaveAttribute("aria-checked", "true");
  const headerOnTop = await master.evaluate((toggle) => {
    const header = document.querySelector("header") as HTMLElement;
    window.scrollTo(
      0,
      toggle.getBoundingClientRect().top + window.scrollY - header.offsetHeight / 2,
    );
    const knobBox = (
      toggle.querySelector(".gh-prism-switch-knob") as HTMLElement
    ).getBoundingClientRect();
    const hit = document.elementFromPoint(
      knobBox.x + knobBox.width / 2,
      knobBox.y + knobBox.height / 2,
    );
    return hit !== null && header.contains(hit);
  });
  expect(headerOnTop).toBe(true);

  await page.mouse.wheel(0, POPUP_MAX_HEIGHT);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

  expect((await page.locator("header").boundingBox())?.y).toBe(0);
  const scrolledFooter = await page.locator("footer").boundingBox();
  expect(scrolledFooter && bottomOf(scrolledFooter)).toBe(POPUP_MAX_HEIGHT);
});

test("the file sidebar switch hides and shows gh-prism's sidebar on an open Files view", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName === "firefox", POPUP_ORIGIN_LIMIT);
  await context.route("https://github.com/**", (route) => route.fulfill({ status: 404 }));
  await context.route(PR_URL, (route) =>
    route.fulfill({ contentType: "text/html", body: PR_BODY }),
  );
  const sections = page.locator(".gh-prism-sections");
  const tree = page.locator('ul[role="tree"]');
  await page.goto(PR_URL);
  await expect(sections).toBeVisible();
  await expect(tree).toBeHidden();

  const popup = await context.newPage();
  await popup.goto(await popupUrlOf(context));
  const toggle = popup.getByRole("switch", { name: "File sidebar" });
  await toggle.click();

  await expect(toggle).not.toBeChecked();
  await expect(sections).toHaveCount(0);
  await expect(tree).toBeVisible();

  await toggle.click();

  await expect(toggle).toBeChecked();
  await expect(sections).toBeVisible();
  await expect(tree).toBeHidden();
});

test("the code owners switch takes the code owners button off an open Files view and back", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName === "firefox", POPUP_ORIGIN_LIMIT);
  await context.route("https://github.com/**", (route) => route.fulfill({ status: 404 }));
  await context.route(PR_URL, (route) =>
    route.fulfill({ contentType: "text/html", body: PR_BODY }),
  );
  await context.route("**/page_data/codeowners", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        isEnabled: true,
        ownershipByPath: { "src/lib.rs": { isOwnedByViewer: false, owners: ["@o/frontend"] } },
      }),
    }),
  );
  await context.route("**/page_data/review_requests", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: readFileSync(
        join(import.meta.dirname, "../tests/fixtures/review-requests-sandbox.json"),
        "utf8",
      ),
    }),
  );
  const button = page.locator(".gh-prism-pr-owners");
  await page.goto(PR_URL);
  await expect(button).toBeVisible();

  const popup = await context.newPage();
  await popup.goto(await popupUrlOf(context));
  const toggle = popup.getByRole("switch", { name: "Code owners" });
  await toggle.click();

  await expect(toggle).not.toBeChecked();
  await expect(button).toHaveCount(0);

  await toggle.click();

  await expect(toggle).toBeChecked();
  await expect(button).toBeVisible();
});

/** The file-tree toggle's and the Conversation button's widths, to 0.01 px. */
function controlWidths(page: Page) {
  return page.evaluate(() =>
    ['[class*="RegularTreeToggle"]', ".gh-prism-conversation-button"].map((selector) => {
      const width = document.querySelector(selector)?.getBoundingClientRect().width ?? Number.NaN;
      return Math.round(width * 100) / 100;
    }),
  );
}

test("the keycap hints switch hides every keycap on open and new Files views, leaving each control at its touch-screen width", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(
    browserName === "firefox",
    `${POPUP_ORIGIN_LIMIT}, and touch emulation needs a CDP session, which Firefox lacks`,
  );
  await context.route("https://github.com/**", (route) => route.fulfill({ status: 404 }));
  await context.route(PR_URL, (route) =>
    route.fulfill({ contentType: "text/html", body: PR_BODY }),
  );
  const keys = page.locator(".gh-prism-key");
  const treeKey = page.locator(".gh-prism-tree-key");
  await page.goto(PR_URL);
  await expect(treeKey).toBeVisible();
  const widthsWithKeycaps = await controlWidths(page);

  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  await expect(treeKey).toBeHidden();
  for (const key of await keys.all()) await expect(key).toBeHidden();
  const touchWidths = await controlWidths(page);
  for (const [i, width] of touchWidths.entries())
    expect(width).toBeLessThan(widthsWithKeycaps[i] ?? 0);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await expect(treeKey).toBeVisible();

  const popup = await context.newPage();
  await popup.goto(await popupUrlOf(context));
  const toggle = popup.getByRole("switch", { name: "Keycap hints" });
  await toggle.click();

  await expect(toggle).not.toBeChecked();
  await expect(treeKey).toBeHidden();
  for (const key of await keys.all()) await expect(key).toBeHidden();
  expect(await controlWidths(page)).toEqual(touchWidths);
  await expect(page.locator('[class*="RegularTreeToggle"]')).toHaveAttribute(
    "aria-keyshortcuts",
    "\\",
  );

  const freshPage = await context.newPage();
  await freshPage.goto(PR_URL);
  await expect(freshPage.locator(".gh-prism-tree-key")).toHaveCount(1);
  for (const key of await freshPage.locator(".gh-prism-key").all()) await expect(key).toBeHidden();

  await toggle.click();

  await expect(toggle).toBeChecked();
  await expect(treeKey).toBeVisible();
  expect(await controlWidths(page)).toEqual(widthsWithKeycaps);
});

/**
 * Flips the "gh-prism on GitHub" switch in the settings view and accepts its reload offer,
 * resolving once `pr` reloads.
 */
async function flipAndReload(popup: Page, pr: Page) {
  await popup.getByRole("switch", { name: "gh-prism on GitHub" }).click();
  const reloaded = pr.waitForEvent("load");
  await popup.getByRole("button", { name: "Reload GitHub tabs" }).click();
  await reloaded;
}

test("turning gh-prism off in the settings view leaves a reloaded pull request without gh-prism, and turning it back on brings it back", async ({
  browserName,
  context,
  page: pr,
}) => {
  test.skip(browserName === "firefox", POPUP_ORIGIN_LIMIT);

  await context.route("https://github.com/**", (route) => route.fulfill({ status: 404 }));
  await context.route(PR_URL, (route) =>
    route.fulfill({ contentType: "text/html", body: PR_BODY }),
  );
  const sections = pr.locator(".gh-prism-sections");
  await pr.goto(PR_URL);
  await expect(sections).toBeVisible();
  const popup = await context.newPage();
  await popup.goto(await popupUrlOf(context));

  await flipAndReload(popup, pr);
  // No event marks gh-prism's absence; on a routed page its head sheets mount well within a second.
  await pr.waitForTimeout(1_000);
  await expect(pr.locator("[class*='gh-prism'], [id^='gh-prism']")).toHaveCount(0);
  expect(
    await pr.evaluate(() =>
      [...document.querySelectorAll("style")].some((style) =>
        style.textContent?.includes("gh-prism"),
      ),
    ),
  ).toBe(false);

  await flipAndReload(popup, pr);
  await expect(sections).toBeVisible();
});
