import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { type BrowserContext, test as base, expect } from "@playwright/test";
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
