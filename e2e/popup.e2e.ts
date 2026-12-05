import { rm } from "node:fs/promises";
import { type BrowserContext, test as base, expect } from "@playwright/test";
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

test("the settings view follows the browser's light and dark preference", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(
    browserName === "firefox",
    "Playwright's Firefox exposes no add-on id, so this test can't open the popup's page",
  );

  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const popup = `chrome-extension://${new URL(worker.url()).host}/popup.html`;

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(popup);

    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Added by gh-prism" })).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
      PAGE_BACKGROUND[colorScheme],
    );
  }
});
