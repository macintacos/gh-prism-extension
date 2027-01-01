import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  type BrowserContext,
  test as base,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import type { Browser, WxtBrowser } from "wxt/browser";
import { STRUCTURAL_ATTRS } from "../entrypoints/content/diffs/structural-attrs";
import { commitPage } from "../entrypoints/content/files-page";
import { LANGUAGE_ICONS } from "../entrypoints/content/sidebar/language-icons";
import { intentRulesFingerprint } from "../scripts/tasks/intent-rules";
import { installLayoutMenu } from "../tests/fixtures/layout-menu";
import { launchExtension } from "./harness";

const PR_URL = "https://github.com/o/r/pull/1/changes";
const COMMIT_URL = "https://github.com/o/r/commit/dd95cdc0d7a9a6817998ee6663563e888761f329";
const BACKGROUND_ROUTE_LIMIT =
  "Playwright's Firefox can't route an add-on's background fetch, so this test can't route the commit's .diff";
const SCROLL_TIMELINE_LIMIT =
  "Playwright's Firefox 157 predates scroll-driven animations (Firefox 159), so it shows no scroll cue";

const readFixture = (name: string) =>
  readFileSync(join(import.meta.dirname, "../tests/fixtures", name), "utf8");
const PR_BODY = `<!doctype html>${readFixture("files-page.html")}`;
const CLASSIC_URL = "https://github.com/o/r/pull/1/files";
// GitHub names no login for a signed-out viewer.
const CLASSIC_BODY = `<!doctype html><meta name="user-login" content="">${readFixture("classic-files-page.html")}`;
// README.md's tree row in tests/fixtures/files-page.html links to this id.
const README_DIFF = "diff-0a13";

// src/lib.rs's and config/app.toml's diff regions in tests/fixtures/viewed-files-page.html;
// keep in sync with tests/fixtures/files-page.ts, whose ?raw imports e2e can't load.
const VIEWED_LIB_RS = "diff-b1a35a68f14e696205874893c07fd24fdb88882b47c23cc0e0c80a30c7d53759";
const VIEWED_APP_TOML = "diff-c9bd6e09f349b0f93c557afe2376f4a9345a21b5daed12c6af0a714773aba693";
const TREE_OPEN = '<ul role="tree" aria-label="File Tree">';
// Hex, as GitHub's diff anchors are.
const bulkDiff = (n: number) => `diff-b${n.toString(16).padStart(3, "0")}`;
const bulkRow = (n: number) => {
  const name = `file-${String(n).padStart(3, "0")}.rs`;
  return `<li role="treeitem" id="bulk/${name}" aria-level="1" aria-label="${name}" aria-selected="false"><a href="#${bulkDiff(n)}">${name}</a></li>`;
};
// gh-prism's tree flattens its folders into one chain row above the file.
const CHAIN_FILE = "managed/dot_config/opencode/skills/sentry-cli/SKILL.md";
const CHAIN_ROW = `<li role="treeitem" id="${CHAIN_FILE}" aria-level="1" aria-label="SKILL.md" aria-selected="false"><a href="#diff-c4a1">SKILL.md</a></li>`;
// 300 more files under a new top-level bulk/, in a sidebar that scrolls within the 720 px viewport
// as GitHub's pane does. No file is current, so the sidebar starts at its top rather than revealing one.
const LARGE_PR_BODY = PR_BODY.replace(
  "<!doctype html>",
  "<!doctype html><style>#pr-file-tree { height: 600px; overflow-y: auto; }</style>",
)
  .replace(TREE_OPEN, `${TREE_OPEN}${Array.from({ length: 300 }, (_, n) => bulkRow(n)).join("")}`)
  .replace(' aria-current="true"', "");
// A loaded runner can take longer than expect's 5 s default to read a large pull request's diff.
const LARGE_PR_READ_TIMEOUT = 30_000;
// The fixture's last Implementation file in native order.
const LAST_IMPLEMENTATION_FILE = "src/render.rs";
const scrollSidebarToBulkRow = (page: Page, n: number): Promise<void> =>
  page.evaluate((n) => {
    const sidebar = document.getElementById("pr-file-tree");
    const tree = document.querySelector(
      '.gh-prism-section[data-section="implementation"] .gh-prism-tree',
    );
    if (!sidebar || !tree) throw new Error("no sidebar or Implementation tree");
    const treeTop =
      tree.getBoundingClientRect().top - sidebar.getBoundingClientRect().top + sidebar.scrollTop;
    // A bulk file's row follows bulk/, 28 px a row; 100 px of it shows below the top.
    sidebar.scrollTop = treeTop + (n + 1) * 28 - 100;
  }, n);
// The fixture's row is GitHub's layout container; the side switch's container query needs ≥ 1012 px (default viewport: 1280).
const COMMIT_BODY = `<!doctype html>${readFixture("commit-page.html")}`;

const test = base.extend<{ onboarded: boolean; context: BrowserContext }>({
  onboarded: [true, { option: true }],
  context: async ({ browserName, onboarded }, use) => {
    const { context, profile } = await launchExtension(browserName);
    // In Chromium, also answers the service worker's fetches, so intent settles offline. Each
    // serve() registers later and wins.
    await context.route("https://github.com/**", (route) => route.fulfill({ status: 404 }));
    if (onboarded) await passOnboarding(context, browserName);

    await use(context);

    await context.close();
    await rm(profile, { recursive: true, force: true });
  },
});

const serve = (context: BrowserContext, url: string, body: string) =>
  context.route(url, (route) => route.fulfill({ contentType: "text/html", body }));

/**
 * Stores the sidebar as revealed, leaving the profile as a tenured user's. Chromium seeds it
 * through the service worker; Playwright's Firefox exposes none, so it reveals on a throwaway page.
 */
async function passOnboarding(context: BrowserContext, browserName: string) {
  if (browserName === "firefox") return revealOnPage(context);

  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  // e2e's tsconfig has no extension globals; the worker has `chrome`.
  await worker.evaluate(() =>
    (globalThis as unknown as { chrome: WxtBrowser }).chrome.storage.sync.set({ onboarded: true }),
  );
}

// ponytail: one throwaway page per Firefox test; seed storage directly if Playwright's Firefox ever reaches the add-on's background.
async function revealOnPage(context: BrowserContext) {
  await serve(context, PR_URL, PR_BODY);
  const page = await context.newPage();
  await page.goto(PR_URL);
  await page.getByRole("button", { name: "Start reviewing" }).click();

  // A reload proves the reveal is stored, not only lifted in this tab.
  await expect(async () => {
    await page.reload();
    await expect(page.locator(".gh-prism-sections")).toBeVisible();
    await expect(page.locator(".gh-prism-onboarding")).toHaveCount(0);
  }).toPass();

  await page.close();
  await context.unroute(PR_URL);
}

/** Records, every frame `.gh-prism-sections` exists, whether it carries the onboarding cover. */
const recordCoverEachFrame = (page: Page) =>
  page.addInitScript(() => {
    const covered: boolean[] = [];
    Object.assign(window, { covered });
    const sample = () => {
      requestAnimationFrame(sample);
      const sections = document.querySelector(".gh-prism-sections");
      if (sections) covered.push(sections.hasAttribute("data-gh-prism-onboarding"));
    };
    requestAnimationFrame(sample);
  });

const coverByFrame = async (page: Page) => {
  await expect(page.locator(".gh-prism-section").first()).toBeVisible();
  return page.evaluate(() => (window as unknown as { covered: boolean[] }).covered);
};

const sectionFilter = (page: Page) =>
  page
    .locator(".gh-prism-section")
    .first()
    .evaluate((el) => getComputedStyle(el).filter);

const sectionInert = (page: Page) =>
  page
    .locator(".gh-prism-section")
    .first()
    .evaluate((el) => !!el.closest("[inert]"));

/** Sets the Viewed toggle in diff region `anchor` to `viewed`, as GitHub's click leaves its attributes. */
const setViewed = (page: Page, anchor: string, viewed: boolean) =>
  page.evaluate(
    ({ anchor, viewed }) => {
      const toggle = document.querySelector(
        `#${anchor} button[aria-pressed][aria-label$="Viewed"]`,
      );
      if (!toggle) throw new Error(`no toggle in #${anchor}`);
      toggle.setAttribute("aria-pressed", String(viewed));
      toggle.setAttribute("aria-label", viewed ? "Viewed" : "Not Viewed");
    },
    { anchor, viewed },
  );

const VIEWED_URL = "https://github.com/macintacos/gh-prism-sandbox/pull/3/changes";
const VIEWED_BODY = `<!doctype html>${readFixture("viewed-files-page.html")}`;
// GitHub's "N / M viewed" counter, which tells the extension the page offers Viewed.
const LARGE_VIEWED_BODY = LARGE_PR_BODY.replace(
  "<!doctype html>",
  '<!doctype html><div class="file-controls__x"><span class="ProgressContainer__x">0 / 309 viewed</span></div>',
);

/**
 * Stands in for GitHub's Viewed toggles: a click flips the toggle in a microtask, before the
 * click's dispatch ends, as GitHub's does, then saves through `POST <pull>/file_review`,
 * flipping back on a failed save when `revert`.
 */
const copyGitHubToggles = (page: Page, { revert }: { revert: boolean }) =>
  page.evaluate((revert) => {
    const flip = (toggle: Element) => {
      const viewed = toggle.getAttribute("aria-pressed") !== "true";
      toggle.setAttribute("aria-pressed", String(viewed));
      toggle.setAttribute("aria-label", viewed ? "Viewed" : "Not Viewed");
    };
    for (const toggle of document.querySelectorAll(
      '[class*="diff-file-header__"] button[aria-pressed][aria-label$="Viewed"]',
    ))
      toggle.addEventListener("click", () =>
        queueMicrotask(async () => {
          flip(toggle);
          const response = await fetch(
            `${location.pathname.replace(/\/changes$/, "")}/file_review`,
            { method: "POST" },
          );
          if (!response.ok && revert) flip(toggle);
        }),
      );
  }, revert);

/** Answers every `file_review` save with `status`; registered after the catch-all 404, so it wins. */
const routeFileReview = async (context: BrowserContext, status: number) => {
  const saves = { count: 0 };
  await context.route("**/file_review", (route) => {
    saves.count++;
    return route.fulfill({ status, contentType: "application/json", body: "{}" });
  });
  return saves;
};

const viewedBox = (page: Page, name: string) =>
  page.getByRole("checkbox", { name: `Viewed: ${name}` });

test("the classic Files changed page explains in a dialog why gh-prism is off, until it's closed", async ({
  context,
  page,
}) => {
  await serve(context, CLASSIC_URL, CLASSIC_BODY);
  const dialog = page.getByRole("dialog", { name: /gh-prism/ });
  const opener = page.getByRole("button", { name: /why is gh-prism off/i });

  await page.goto(CLASSIC_URL);
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((el) => el.matches(":modal"))).toBe(true);
  await expect(dialog.getByRole("link", { name: "Sign in" })).toBeVisible();

  // The backdrop's corner, outside the centered dialog.
  await page.mouse.click(4, 4);
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  await page.reload();
  // The button and the dialog come in together, so the dialog has had its chance to open.
  await expect(opener).toBeVisible();
  await expect(dialog).toBeHidden();

  await opener.click();
  await expect(dialog).toBeVisible();
});

test("a pull request mounts its sections in path-only mode", async ({ context, page }) => {
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);
  const nav = page.getByRole("navigation", { name: "Changed files by section" });
  for (const name of [
    "Implementation",
    "Tests",
    "Docs & Comments",
    "Config",
    "Generated / lockfiles",
  ]) {
    await expect(nav.getByRole("heading", { name })).toBeVisible();
  }
  await expect(page.locator(".gh-prism-notice")).toHaveText(/^Grouped by path\./);
  // The e2e build carries no release notes.
  await expect(page.locator(".gh-prism-whats-new")).toHaveCount(0);
});

test("creates no structural engine context while Structural is off", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(
    browserName === "firefox",
    "Playwright's Firefox exposes neither the background nor an add-on's workers, so this test can't list its contexts",
  );
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);
  const nav = page.getByRole("navigation", { name: "Changed files by section" });
  await expect(nav.getByRole("heading", { name: "Implementation" })).toBeVisible();

  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const contexts = await worker.evaluate(() =>
    (globalThis as unknown as { chrome: WxtBrowser }).chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
    }),
  );

  expect(contexts).toEqual([]);
});

test("paints no structural highlight while Structural is off", async ({ context, page }) => {
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);
  const nav = page.getByRole("navigation", { name: "Changed files by section" });
  await expect(nav.getByRole("heading", { name: "Implementation" })).toBeVisible();

  expect(await structuralPaint(page)).toEqual({ highlights: [], marked: 0, notices: 0, sheets: 0 });
});

test("a commit mounts its sections in path-only mode", async ({ context, page }) => {
  await serve(context, COMMIT_URL, COMMIT_BODY);
  await page.goto(COMMIT_URL);
  const nav = page.getByRole("navigation", { name: "Changed files by section" });
  for (const name of ["Implementation", "Tests"]) {
    await expect(nav.getByRole("heading", { name })).toBeVisible();
  }
  await expect(page.locator(".gh-prism-notice")).toHaveText(/^Grouped by path\./);
  await expect(page.locator("[data-item-checkbox]")).toHaveCount(0);
});

test("a commit's diff list skips a comment thread beside it", async ({ context, page }) => {
  await serve(context, COMMIT_URL, COMMIT_BODY);
  await page.goto(COMMIT_URL);

  // happy-dom over-matches a multi-step :has(), so only a real browser proves this.
  const regionsPerList = await page.evaluate((diffList) => {
    document
      .getElementById("comments")
      ?.insertAdjacentHTML("beforeend", "<div><p>A comment</p></div>");
    return [...document.querySelectorAll(diffList)].map(
      (list) => list.querySelectorAll('[role="region"]').length,
    );
  }, commitPage.diffList);

  expect(regionsPerList).toEqual([2]);
});

const commitBodyWith = (card: string) => `<!doctype html>${card}${readFixture("commit-page.html")}`;
// GitHub's flex row, with the tree at a fixed width, for a test that reads where the diffs sit.
const withLayoutRow = (body: string) =>
  body.replace(
    "<!doctype html>",
    '<!doctype html><style>[class*="PageLayout-PageLayoutContent"] { display: flex; align-items: flex-start; } #diff_file_tree { width: 300px; flex: none; }</style>',
  );
const MESSAGE_BOX = '[class*="commitMessageContainer__"]';

test("a commit's message renders as Markdown in GitHub's box's place, after the sidebar", async ({
  context,
  page,
}) => {
  const card = readFixture("commit-message-lists.html");
  await serve(context, COMMIT_URL, commitBodyWith(card));
  // Too narrow for the column, so the rendering takes GitHub's box's place.
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { seen: string[] }).seen = seen;
    new MutationObserver(() => {
      for (const selector of [".gh-prism-section", ".gh-prism-commit-message-body > h1"]) {
        if (!seen.includes(selector) && document.querySelector(selector)) seen.push(selector);
      }
    }).observe(document, { childList: true, subtree: true });
  });

  await page.goto(COMMIT_URL);

  const bullets = card.match(/(^|>)- /gm)?.length;
  await expect(page.locator(".gh-prism-commit-message ul > li")).toHaveCount(bullets ?? -1);
  const box = await page.evaluate((selector) => {
    const el = document.querySelector(selector);
    return {
      display: el && getComputedStyle(el).display,
      afterMessage: el?.previousElementSibling?.matches(".gh-prism-commit-message"),
    };
  }, MESSAGE_BOX);
  expect(box).toEqual({ display: "none", afterMessage: true });
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([
    ".gh-prism-section",
    ".gh-prism-commit-message-body > h1",
  ]);
});

test("a commit's message holds its column from its first frame, through GitHub's re-render, with nothing moving as it lands", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName === "firefox", BACKGROUND_ROUTE_LIMIT);
  // Only the message could move the diffs.
  await serve(
    context,
    COMMIT_URL,
    withLayoutRow(commitBodyWith(readFixture("commit-message-lists.html"))),
  );
  // Keeps intent pending, so the message waits out the second its loading state lasts.
  await context.route(`${COMMIT_URL}.diff`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 900));
    await route.fulfill({ status: 404 });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  // Records, every frame from the column's first, what a reader sees of GitHub's box, the diffs,
  // and the skeleton. A routed fixture parses before the content script has read its stored
  // preferences, so GitHub's box paints before the visit starts, as a streamed page's doesn't.
  await page.addInitScript((boxSelector) => {
    const frames: { boxShown: boolean; diffsAt: string; skeleton?: number }[] = [];
    const skeletons = new WeakSet<Element>();
    const seen = { frames, skeletons: 0 };
    Object.assign(window, { seen });
    const sample = () => {
      requestAnimationFrame(sample);
      const diffs = document.getElementById("diff-content-parent")?.getBoundingClientRect();
      const skeleton = document.querySelector(".gh-prism-commit-skeleton");
      if (!diffs || (!frames.length && !document.querySelector(".gh-prism-commit-column"))) return;
      if (skeleton && !skeletons.has(skeleton)) {
        skeletons.add(skeleton);
        seen.skeletons++;
      }
      const messageBox = document.querySelector(boxSelector);
      frames.push({
        boxShown: !!messageBox && getComputedStyle(messageBox).display !== "none",
        diffsAt: `${Math.round(diffs.left + scrollX)},${Math.round(diffs.top + scrollY)}`,
        skeleton: skeleton ? Number(getComputedStyle(skeleton).opacity) : undefined,
      });
    };
    requestAnimationFrame(sample);
  }, MESSAGE_BOX);

  await page.goto(COMMIT_URL);
  await expect(page.locator(".gh-prism-commit-column .gh-prism-commit-skeleton")).toBeVisible();
  await page.waitForTimeout(400);
  // GitHub's hydration swaps the tree's list, which shows the visit's page again.
  await page.evaluate(() => {
    const list = document.querySelector('#diff_file_tree ul[role="tree"]');
    list?.replaceWith(list.cloneNode(true));
  });
  await expect(
    page.locator(".gh-prism-commit-column .gh-prism-commit-message-body > h1"),
  ).toBeVisible();

  const { frames, skeletons } = await page.evaluate(
    () =>
      (
        window as unknown as {
          seen: {
            frames: { boxShown: boolean; diffsAt: string; skeleton?: number }[];
            skeletons: number;
          };
        }
      ).seen,
  );
  expect(skeletons).toBe(2);
  expect(frames.some((frame) => frame.boxShown)).toBe(false);
  expect(new Set(frames.map((frame) => frame.diffsAt)).size).toBe(1);
  const shownFrom = frames.findIndex((frame) => frame.skeleton === 1);
  expect(shownFrom).toBeGreaterThan(-1);
  expect(
    frames.slice(shownFrom).every((frame) => frame.skeleton === undefined || frame.skeleton === 1),
  ).toBe(true);
});

test("a commit column's mark starts the controls row, above the message", async ({
  context,
  page,
}) => {
  await serve(context, COMMIT_URL, commitBodyWith(readFixture("commit-message-lists.html")));
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto(COMMIT_URL);
  const scroller = page.locator(".gh-prism-commit-column > .gh-prism-commit-message");
  await expect(scroller.locator(".gh-prism-commit-message-body > h1")).toBeVisible();
  const mark = scroller.locator(".gh-prism-mark");
  await expect(mark).toBeVisible();

  const layout = await scroller.evaluate((el) => {
    const box = (selector: string) => el.querySelector(selector)?.getBoundingClientRect();
    const markBox = box(".gh-prism-mark");
    const switchBox = box(".gh-prism-commit-view-switch");
    const bodyBox = box(".gh-prism-commit-message-body > :first-child");
    const tip = getComputedStyle(el.querySelector(".gh-prism-mark") as Element, "::after");
    if (!markBox || !switchBox || !bodyBox) return undefined;
    return {
      beforeSwitch: markBox.right <= switchBox.left,
      sameRow: markBox.top < switchBox.bottom && switchBox.top < markBox.bottom,
      aboveBody: markBox.bottom <= bodyBox.top,
      tipInside: markBox.top - 4 - Number.parseFloat(tip.height) >= el.getBoundingClientRect().top,
    };
  });
  expect(layout).toEqual({ beforeSwitch: true, sameRow: true, aboveBody: true, tipInside: true });
});

test("a hovered mark pulses through the section hues until the pointer leaves", async ({
  context,
  page,
}) => {
  await serve(context, COMMIT_URL, commitBodyWith(readFixture("commit-message-lists.html")));
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto(COMMIT_URL);
  await expect(
    page.locator(".gh-prism-commit-column .gh-prism-commit-message-body > h1"),
  ).toBeVisible();
  const mark = page.locator(".gh-prism-commit-column .gh-prism-mark");
  await expect(mark).toBeVisible();

  // The fixture lacks GitHub's Primer sheet, which defines the hues.
  await page.addStyleTag({
    content:
      ":root { --fgColor-accent: #0969da; --fgColor-done: #8250df; --fgColor-attention: #9a6700; --fgColor-sponsors: #bf3989; }",
  });
  const pulse = mark.locator(".gh-prism-mark-pulse");
  const copy = pulse.locator("svg");
  const colour = () => copy.evaluate((el) => getComputedStyle(el).color);

  await mark.hover();
  await expect(pulse).toHaveCSS("opacity", "1");
  await expect(copy).toHaveCSS("animation-play-state", "running");
  const first = await colour();
  await expect.poll(colour).not.toBe(first);

  await page.mouse.move(0, 0);
  await expect(pulse).toHaveCSS("opacity", "0");
  await expect(copy).toHaveCSS("animation-play-state", "paused");
});

test("a commit's message moves into a column on a wide window and back above the diffs on a narrow one", async ({
  context,
  page,
}) => {
  await serve(context, COMMIT_URL, commitBodyWith(readFixture("commit-message-lists.html")));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(COMMIT_URL);

  const message = page.locator(".gh-prism-commit-column > .gh-prism-commit-message");
  await expect(message).toBeVisible();
  await expect(page.locator(MESSAGE_BOX)).toBeHidden();
  const column = page.locator(".gh-prism-commit-column");
  await expect(column).toHaveCSS("order", "-1");
  await expect(column).toHaveCSS("position", "sticky");

  await page.setViewportSize({ width: 1200, height: 900 });
  await expect(page.locator(".gh-prism-commit-column, .gh-prism-commit-slot")).toHaveCount(0);
  expect(
    await page.evaluate(
      (selector) =>
        document
          .querySelector(selector)
          ?.previousElementSibling?.matches(".gh-prism-commit-message"),
      MESSAGE_BOX,
    ),
  ).toBe(true);

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(message).toBeVisible();

  await page.locator(".gh-prism-commit-view-switch").click();
  await expect(page.locator(".gh-prism-commit-message-plain")).toBeVisible();
  await expect(page.locator(MESSAGE_BOX)).toBeHidden();
  await page.setViewportSize({ width: 1200, height: 900 });
  await expect(page.locator(MESSAGE_BOX)).toBeVisible();
});

test("a commit's message runs its prose under its controls, in the narrowest column and above the diffs", async ({
  context,
  page,
}) => {
  await serve(
    context,
    COMMIT_URL,
    withLayoutRow(commitBodyWith(readFixture("commit-message-lists.html"))),
  );
  const layout = () =>
    page.evaluate(() => {
      const rect = (selector: string) => {
        const found = document.querySelector(`.gh-prism-commit-message ${selector}`);
        if (!found) throw new Error(`no ${selector}`);
        const { top, right, bottom, left } = found.getBoundingClientRect();
        return { top, right, bottom, left };
      };
      const message = document.querySelector(".gh-prism-commit-message");
      if (!message) throw new Error("no message");
      const { right, left } = message.getBoundingClientRect();
      return {
        message: { right, left },
        viewSwitch: rect(".gh-prism-commit-view-switch"),
        title: rect(".gh-prism-commit-message-body > h1"),
        list: rect(".gh-prism-commit-message-body > ul"),
      };
    });
  // GitHub's 1012px docked layout leaves the column its 256px minimum.
  await page.setViewportSize({ width: 1268, height: 900 });
  await page.goto(COMMIT_URL);
  await expect(page.locator(".gh-prism-commit-column ul")).toBeVisible();

  const column = await layout();

  const mark = await page.locator(".gh-prism-commit-column .gh-prism-mark").boundingBox();
  expect(mark?.x).toBe(column.message.left + 24);
  expect(mark && mark.y + mark.height).toBeGreaterThan(column.viewSwitch.top);
  expect(mark?.y).toBeLessThan(column.viewSwitch.bottom);
  expect(column.viewSwitch.left).toBeGreaterThanOrEqual(column.message.left + 24);
  expect(column.viewSwitch.right).toBe(column.message.right - 24);
  expect(column.title.top).toBeGreaterThanOrEqual(column.viewSwitch.bottom);
  expect(column.list.left).toBe(column.message.left + 24);
  expect(column.list.right).toBe(column.message.right - 24);

  await page.setViewportSize({ width: 1200, height: 900 });
  await expect(page.locator(".gh-prism-commit-column")).toHaveCount(0);

  const above = await layout();

  expect(above.title.top).toBeLessThan(above.viewSwitch.bottom);
  expect(above.list.right).toBe(above.message.right - 12);
});

test("a commit's message switches to GitHub's box from the keyboard, and opens there after a reload with no flash of the rendering", async ({
  context,
  page,
}) => {
  const card = readFixture("commit-message-lists.html");
  await serve(context, COMMIT_URL, commitBodyWith(card));
  // Too narrow for the column, so the plaintext view is GitHub's own box.
  await page.setViewportSize({ width: 1200, height: 900 });
  // Records, every frame, whether the rendering or a hidden box ever painted.
  await page.addInitScript((boxSelector) => {
    const painted = { rendering: false, hiddenBox: false };
    Object.assign(window, { painted });
    const sample = () => {
      const rendering = document.querySelector(".gh-prism-commit-message-body");
      const messageBox = document.querySelector(boxSelector);
      painted.rendering ||= !!rendering && getComputedStyle(rendering).display !== "none";
      painted.hiddenBox ||= !!messageBox && getComputedStyle(messageBox).display === "none";
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }, MESSAGE_BOX);
  const toPlain = page.getByRole("button", { name: "Show plain text" });
  const toRendered = page.getByRole("button", { name: "Show Markdown" });

  await page.goto(COMMIT_URL);
  await toPlain.press("Enter");

  await expect(page.locator(MESSAGE_BOX)).toBeVisible();
  await expect(page.locator(".gh-prism-commit-message-body")).toBeHidden();
  // The view saves asynchronously; reload until a load reads it back.
  await expect(async () => {
    await page.reload();
    await expect(toRendered).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 20_000 });
  expect(await page.evaluate(() => (window as unknown as { painted: unknown }).painted)).toEqual({
    rendering: false,
    hiddenBox: false,
  });

  await toRendered.press("Space");
  await expect(page.locator(MESSAGE_BOX)).toBeHidden();
  await expect(toPlain).toBeFocused();
});

test("a subject-only commit keeps GitHub's box, with no column or switch", async ({
  context,
  page,
}) => {
  await serve(context, COMMIT_URL, commitBodyWith(readFixture("commit-message-subject.html")));
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto(COMMIT_URL);
  await expect(page.locator(".gh-prism-section").first()).toBeVisible();
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestIdleCallback(() => setTimeout(resolve, 0), { timeout: 2000 }),
      ),
  );

  await expect(
    page.locator(".gh-prism-commit-message, .gh-prism-commit-column, .gh-prism-commit-slot"),
  ).toHaveCount(0);
  await expect(page.locator(MESSAGE_BOX)).toBeVisible();
});

test("a conventional commit's title leads with its type's label, in the rendering and in GitHub's box", async ({
  context,
  page,
}) => {
  const subjectOnly = readFixture("commit-message-subject.html").replace(
    "<div>Replace msgpack",
    "<div>fix(encoder): replace msgpack",
  );
  const withBody = "https://github.com/o/r/commit/9f707bc6d2d249be450352203059fb2a22bce9dd";
  await serve(context, COMMIT_URL, commitBodyWith(subjectOnly));
  await serve(context, withBody, commitBodyWith(readFixture("commit-message-lists.html")));

  await page.goto(COMMIT_URL);

  const badged = page.locator(`${MESSAGE_BOX} .gh-prism-commit-title`);
  await expect(badged.locator(".gh-prism-commit-type")).toHaveText("Fix");
  await expect(badged).toHaveText("Fix encoder: replace msgpack with a minimal node ID encoder");
  await expect(page.locator(`${MESSAGE_BOX} > span:first-child > div`)).toBeHidden();

  await page.goto(withBody);

  const title = page.locator(".gh-prism-commit-message-body > h1");
  await expect(title.locator(".gh-prism-commit-type")).toHaveText("Feature");
  await expect(title).toHaveText("Feature order the diffs like the sidebar");
});

test("a commit's Older and Newer hold their place from its first frame, and step to its parent and back", async ({
  context,
  page,
}) => {
  // commit-message-lists.html's card names this first parent.
  const parentUrl = "https://github.com/o/r/commit/9f707bc6d2d249be450352203059fb2a22bce9dd";
  await serve(context, COMMIT_URL, commitBodyWith(readFixture("commit-message-lists.html")));
  await serve(context, parentUrl, commitBodyWith(readFixture("commit-message-mention.html")));
  // Holds the sections back, so a read of Newer that doesn't wait for them shows.
  await context.route(`${COMMIT_URL}.diff`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 900));
    await route.fulfill({ status: 404 });
  });
  const childOf = new Map([
    [COMMIT_URL.split("/").at(-1), "4f0a5807bf75a60bb17cca7788052d48e99be13f"],
    [parentUrl.split("/").at(-1), COMMIT_URL.split("/").at(-1)],
  ]);
  let release: () => void = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  const searched: { afterMs: number; sectionsFirst: boolean }[] = [];
  let loadedAt = 0;
  await context.route(
    (url) => url.pathname === "/search",
    async (route, request) => {
      const afterMs = Date.now() - loadedAt;
      // Only the first search reads the page: a later one can come as the test ends and closes it.
      const first = searched.length === 0;
      searched.push({
        afterMs,
        sectionsFirst: first && (await page.locator(".gh-prism-section").count()) > 0,
      });
      await released;
      const parent = new URL(request.url()).searchParams.get("q")?.split("parent:")[1];
      const results = [{ sha: childOf.get(parent) }];
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ payload: { blackbirdSearchRoute: { results } } }),
      });
    },
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  // Records, every frame from the links' first, where they sit and where Newer goes.
  await page.addInitScript(() => {
    const frames: { at: string; next: string | null }[] = [];
    Object.assign(window, { stepFrames: frames });
    const sample = () => {
      requestAnimationFrame(sample);
      const steps = document.querySelector(".gh-prism-commit-steps")?.getBoundingClientRect();
      if (!frames.length && !steps) return;
      frames.push({
        at: steps ? `${Math.round(steps.left)},${Math.round(steps.top)},${steps.width}` : "gone",
        next: document.querySelector(".gh-prism-commit-next")?.getAttribute("href") ?? null,
      });
    };
    requestAnimationFrame(sample);
  });
  const previous = page.getByRole("link", { name: /^Older commit/ });
  const next = page.getByRole("link", { name: /^Newer commit/ });

  loadedAt = Date.now();
  await page.goto(COMMIT_URL);
  await expect(page.locator(".gh-prism-section").first()).toBeVisible();
  await expect(next).toHaveAttribute("aria-disabled", "true");
  await expect.poll(() => searched.length).toBe(1);
  release();
  await expect(next).toHaveAttribute(
    "href",
    "/o/r/commit/4f0a5807bf75a60bb17cca7788052d48e99be13f",
  );

  const frames = await page.evaluate(
    () => (window as unknown as { stepFrames: { at: string; next: string | null }[] }).stepFrames,
  );
  // The read waits for the sections, or a second without them, as the message's render does.
  expect(searched).toHaveLength(1);
  expect(searched[0]?.sectionsFirst || (searched[0]?.afterMs ?? 0) >= 1000).toBe(true);
  expect(frames[0]?.next).toBeNull();
  expect(new Set(frames.map((frame) => frame.at)).size).toBe(1);
  // As in Primer's ButtonGroup, one border divides the two.
  const [older, newer] = await Promise.all([previous.boundingBox(), next.boundingBox()]);
  expect(newer?.x).toBeCloseTo((older?.x ?? 0) + (older?.width ?? 0) - 1, 1);

  await previous.click();
  await expect(page).toHaveURL(parentUrl);
  await next.click();
  await expect(page).toHaveURL(COMMIT_URL);
});

test("Shift+J steps a commit to its parent and Shift+K back, while a text field types them", async ({
  context,
  page,
}) => {
  // commit-message-lists.html's card names this first parent.
  const parentUrl = "https://github.com/o/r/commit/9f707bc6d2d249be450352203059fb2a22bce9dd";
  await serve(context, COMMIT_URL, commitBodyWith(readFixture("commit-message-lists.html")));
  await serve(context, parentUrl, commitBodyWith(readFixture("commit-message-mention.html")));
  // A routed page loads in full, so the parent's Newer comes from search, not the tab's memory.
  await context.route(
    (url) => url.pathname === "/search",
    (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          payload: { blackbirdSearchRoute: { results: [{ sha: COMMIT_URL.split("/").at(-1) }] } },
        }),
      }),
  );
  // A routed page has no charset, so the label's ellipsis decodes as Windows-1252.
  const filter = page.getByRole("textbox", { name: /^Filter files/ });
  const previous = page.getByRole("link", { name: /^Older commit/ });
  const next = page.getByRole("link", { name: /^Newer commit/ });

  await page.goto(COMMIT_URL);
  await expect(previous).toHaveAttribute("href", /9f707bc/);
  await filter.press("Shift+J");

  await expect(filter).toHaveValue("J");
  await expect(page).toHaveURL(COMMIT_URL);
  expect(await previous.evaluate((link) => getComputedStyle(link, "::after").content)).toContain(
    "Shift+J",
  );

  await filter.blur();
  await page.keyboard.press("Shift+J");

  await expect(page).toHaveURL(parentUrl);
  await expect(next).toHaveAttribute("href", new URL(COMMIT_URL).pathname);

  await page.keyboard.press("Shift+K");

  await expect(page).toHaveURL(COMMIT_URL);
});

test("a commit's message column resizes from its edge by mouse and keyboard, and keeps its width after a reload", async ({
  context,
  page,
}) => {
  await serve(context, COMMIT_URL, commitBodyWith(readFixture("commit-message-lists.html")));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(COMMIT_URL);
  const column = page.locator(".gh-prism-commit-column");
  const separator = page.getByRole("separator", { name: "Resize commit message" });
  const wash = () => separator.evaluate((el) => Number(getComputedStyle(el, "::before").opacity));
  await expect(column).toHaveCSS("width", "320px");
  const edge = await separator.boundingBox();
  if (!edge) throw new Error("no separator box");
  const x = edge.x + edge.width / 2;
  const y = edge.y + 200;
  // The target reaches outward past the column's edge, and leaves the scroll bar inside it alone.
  const hits = (offset: number) =>
    column.evaluate(
      (aside, [dx, top]) => {
        const point = aside.getBoundingClientRect().right + dx;
        return aside.ownerDocument.elementFromPoint(point, top)?.getAttribute("role") ?? null;
      },
      [offset, y] as const,
    );
  expect(await hits(10)).toBe("separator");
  expect(await hits(-8)).not.toBe("separator");
  await page.mouse.move(x, y);
  await expect(separator).toHaveCSS("cursor", "col-resize");
  await expect.poll(wash).toBe(1);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 4 });
  await expect(column).toHaveCSS("width", "380px");
  await page.mouse.move(x + 400, y, { steps: 4 });
  // 1440px leaves 428px past GitHub's 1012px docked layout.
  await expect(column).toHaveCSS("width", "428px");
  await page.mouse.up();
  await expect(separator).toHaveAttribute("aria-valuenow", "428");

  await separator.focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(column).toHaveCSS("width", "422px");
  await expect(separator).toHaveCSS("outline-style", "solid");

  // The width saves asynchronously; reload until a load reads it back.
  await expect(async () => {
    await page.reload();
    await expect(column).toHaveCSS("width", "422px", { timeout: 5000 });
  }).toPass({ timeout: 20_000 });
});

const messageToggle = (page: Page) => page.getByRole("button", { name: "Commit message" });

test("the toolbar's toggle hides the message on every commit, across commits and reloads, until it shows it again", async ({
  context,
  page,
}) => {
  const other = "https://github.com/o/r/commit/4f0a5807bf75a60bb17cca7788052d48e99be13f";
  await serve(
    context,
    COMMIT_URL,
    withLayoutRow(commitBodyWith(readFixture("commit-message-lists.html"))),
  );
  await serve(
    context,
    other,
    withLayoutRow(commitBodyWith(readFixture("commit-message-mention.html"))),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  const column = page.locator(".gh-prism-commit-column");
  const toggle = messageToggle(page);
  const diffsLeft = () =>
    page.evaluate(
      () => document.getElementById("diff-content-parent")?.getBoundingClientRect().left,
    );
  await page.goto(COMMIT_URL);
  await expect(column).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(
    await toggle.evaluate((button) => button === button.parentElement?.firstElementChild),
  ).toBe(true);
  const besideColumn = await diffsLeft();

  await toggle.click();

  await expect(column).toHaveCount(0);
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(MESSAGE_BOX)).toBeHidden();
  expect(await diffsLeft()).toBeLessThan(besideColumn ?? 0);

  // The pick saves asynchronously; load another commit until a load reads it back.
  await expect(async () => {
    await page.goto(other);
    await expect(toggle).toHaveAttribute("aria-expanded", "false", { timeout: 5000 });
  }).toPass({ timeout: 20_000 });
  await expect(column).toHaveCount(0);
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(MESSAGE_BOX)).toBeHidden();

  await toggle.click();

  await expect(column.locator(".gh-prism-commit-message-body > h1")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
});

test("Shift+\\ hides a commit's message and shows it again, landing on its toggle without a focus ring, while a text field types it", async ({
  context,
  page,
}) => {
  await serve(
    context,
    COMMIT_URL,
    withLayoutRow(commitBodyWith(readFixture("commit-message-lists.html"))),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  const column = page.locator(".gh-prism-commit-column");
  const toggle = messageToggle(page);
  const filter = page.getByRole("textbox", { name: /^Filter files/ });
  await page.goto(COMMIT_URL);
  await expect(column).toBeVisible();
  await expectInside(toggle.locator("kbd"), toggle);
  expect(await toggle.evaluate((button) => getComputedStyle(button, "::after").content)).toContain(
    "Shift+\\",
  );

  await filter.press("Shift+Backslash");
  await expect(filter).toHaveValue("|");
  await expect(column).toBeVisible();

  await page.locator(".gh-prism-commit-view-switch").focus();
  await page.keyboard.press("Shift+Backslash");
  await expect(column).toHaveCount(0);
  await expect(toggle).toBeFocused();
  expect(await toggle.evaluate((button) => button.matches(":focus-visible"))).toBe(false);

  await page.keyboard.press("Shift+Backslash");
  await expect(column.locator(".gh-prism-commit-message-body > h1")).toBeVisible();
  await expect(toggle).toBeFocused();
});

test("a commit's message column slides out with the diffs at its edge in every frame, and leaves at once under reduced motion", async ({
  context,
  page,
}) => {
  await serve(
    context,
    COMMIT_URL,
    withLayoutRow(commitBodyWith(readFixture("commit-message-lists.html"))),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  const column = page.locator(".gh-prism-commit-column");
  // Each frame the column outlives the toggle's click: the diffs' left edge, and the gap between
  // the column's right edge and the pane after it.
  const framesOfHiding = () =>
    page.evaluate(
      () =>
        new Promise<{ left: number; gap: number }[]>((resolve) => {
          const shown = document.querySelector(".gh-prism-commit-column");
          const diffs = document.getElementById("diff-content-parent");
          const frames: { left: number; gap: number }[] = [];
          const sample = () => {
            const next = shown?.nextElementSibling;
            if (!shown?.isConnected || !next || !diffs) return resolve(frames);
            const { left } = diffs.getBoundingClientRect();
            const gap = next.getBoundingClientRect().left - shown.getBoundingClientRect().right;
            frames.push({ left, gap });
            requestAnimationFrame(sample);
          };
          document.querySelector<HTMLElement>(".gh-prism-commit-toggle")?.click();
          sample();
        }),
    );
  await page.goto(COMMIT_URL);
  await expect(column.locator(".gh-prism-commit-message-body > h1")).toBeVisible();

  const frames = await framesOfHiding();

  expect(frames.length).toBeGreaterThan(0);
  expect(frames.map(({ gap }) => toHundredths(gap))).toEqual(frames.map(() => 0));
  const lefts = frames.map(({ left }) => left);
  expect(lefts).toEqual([...lefts].sort((a, b) => b - a));
  await expect(column).toHaveCount(0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await messageToggle(page).click();
  await expect(column).toBeVisible();
  expect(await column.evaluate((shown) => shown.getAnimations().length)).toBe(0);

  expect(await framesOfHiding()).toEqual([]);
});

for (const width of [1280, 1440]) {
  test(`a commit message over the cap keeps GitHub's box at ${width}px`, async ({
    context,
    page,
  }) => {
    const card = `<div><div class="commitMessageContainer__x"><span><div>Long message</div></span><span class="extended-commit-description-container">${"word ".repeat(12_000)}</span></div></div>`;
    await serve(context, COMMIT_URL, commitBodyWith(card));
    await page.setViewportSize({ width, height: 900 });

    await page.goto(COMMIT_URL);
    await expect(page.locator(".gh-prism-section").first()).toBeVisible();
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestIdleCallback(() => setTimeout(resolve, 0), { timeout: 2000 }),
        ),
    );

    await expect(page.locator(".gh-prism-commit-message, .gh-prism-commit-column")).toHaveCount(0);
    await expect(page.locator(MESSAGE_BOX)).toBeVisible();
  });
}

/** Starts a press on a pull request's `control` with `press`, then rebuilds the page under it. */
async function rebuildUnder(control: Locator, press: () => Promise<unknown>): Promise<void> {
  const page = control.page();
  // The sections landing push the toolbar down, out from under the pointer.
  const sectionsLanded = () =>
    expect(page.locator("html")).not.toHaveAttribute("data-gh-prism-diffs", "covered");

  await expect(control).toBeVisible();
  await sectionsLanded();
  const pressed = await control.elementHandle();
  await press();

  // Stands in for the hydration a press brings on: a new tree list mounts the page again.
  await page.evaluate(() => {
    const list = document.querySelector('#pr-file-tree ul[role="tree"]');
    list?.replaceWith(list.cloneNode(true));
  });
  await expect.poll(() => pressed?.evaluate((node) => node.isConnected)).toBe(false);

  await sectionsLanded();
}

/** Presses `control` on a pull request, and releases on the one a rebuilt page puts in its place. */
async function pressAcrossRebuild(control: Locator): Promise<void> {
  const { mouse } = control.page();
  await rebuildUnder(control, async () => {
    await control.hover();
    await mouse.down();
  });

  await control.hover();
  await mouse.up();
}

test("the side switch takes a press GitHub rebuilds the toolbar under", async ({
  context,
  page,
}) => {
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);

  await pressAcrossRebuild(page.getByRole("button", { name: "Move file tree to the left" }));

  await expect(page.locator("html")).toHaveAttribute("data-gh-prism-side", "left");
  await expect(page.getByRole("button", { name: "Move file tree to the right" })).toBeVisible();
});

/**
 * Taps `control` on a pull request, lifting on the one a rebuilt page puts in its place, and
 * waits for the tap's click to reach that one. Chromium only: Firefox has no CDP to hold a touch
 * with.
 */
async function tapAcrossRebuild(control: Locator): Promise<void> {
  const page = control.page();
  const cdp = await page.context().newCDPSession(page);

  let pressedBox: Awaited<ReturnType<Locator["boundingBox"]>> = null;
  await rebuildUnder(control, async () => {
    pressedBox = await control.boundingBox();
    if (!pressedBox) throw new Error("the tapped control has no box");
    // Docking left moves the side switch 17px left, and its left edge stays under the finger.
    const touch = { x: pressedBox.x + 4, y: pressedBox.y + pressedBox.height / 2 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touch] });
  });
  await expect.poll(() => control.boundingBox()).toEqual(pressedBox);

  // The click follows the release, so a state read before it lands proves nothing. It misses the
  // control when the release already acted and opened something over it.
  await control.evaluate((node) =>
    node.addEventListener("click", () => document.documentElement.setAttribute("data-clicked", "")),
  );
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.locator("html")).toHaveAttribute("data-clicked");
}

test("a tap GitHub rebuilds the toolbar under switches sides once", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName === "firefox", "only CDP sends a touch that lifts after the rebuild");
  // Without a glide the side changes at once, and no view transition takes the click.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);

  await tapAcrossRebuild(page.getByRole("button", { name: "Move file tree to the left" }));

  await expect(page.locator("html")).toHaveAttribute("data-gh-prism-side", "left");
});

test("the side switch docks the sidebar on the other side and remembers it", async ({
  context,
  page,
}) => {
  await serve(context, COMMIT_URL, COMMIT_BODY);
  await page.goto(COMMIT_URL);
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-gh-prism-side", "right");
  // The unstyled fixture stacks the sidebar above the switch, so the sections landing move it.
  await expect(html).not.toHaveAttribute("data-gh-prism-diffs", "covered");
  await page.getByRole("button", { name: "Move file tree to the left" }).click();
  await expect(html).toHaveAttribute("data-gh-prism-side", "left");
  // The side saves asynchronously; reload until a load reads it back.
  await expect(async () => {
    await page.reload();
    await expect(html).toHaveAttribute("data-gh-prism-side", "left", { timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: "Move file tree to the right" })).toBeVisible();
});

test("clicking a file scrolls its diff into view", async ({ context, page }) => {
  await serve(
    context,
    PR_URL,
    `${PR_BODY}<div id="${README_DIFF}" style="margin-top: 300vh">README.md</div>`,
  );
  await page.goto(PR_URL);
  const diff = page.locator(`#${README_DIFF}`);
  await expect(diff).not.toBeInViewport();
  await page.locator('[data-item-path="README.md"]').click();
  await expect(diff).toBeInViewport();
});

for (const structural of [false, true]) {
  test(`a line link in the URL lands in view once the diffs show${structural ? " with Structural on" : ""}`, async ({
    context,
    page,
  }) => {
    const line = "diff-90df21c5f2396574b17d2f1696a2e63cee454ee37910c7b254a81d44449cdaa4R31";
    const body = commitBodyWith('<style>td[data-line-anchor$="R30"] { height: 300vh; }</style>');
    if (structural) await serveStructuralCommit(context, page, withCommitToolbar(body));
    else await serve(context, COMMIT_URL, body);

    await page.goto(`${COMMIT_URL}#${line}`);

    if (structural)
      await expect(segment(page, "Structural")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(`[data-line-anchor="${line}"]`)).toBeInViewport();
  });
}

/**
 * Serves the commit page `body` with the Layout menu stand-in, then selects Structural on it.
 * Once the stand-in saves Split, a load draws the table in four columns, as GitHub does.
 */
async function serveStructuralCommit(context: BrowserContext, page: Page, body: string) {
  const { menu, tables } = LAYOUT_PAGES.commit;
  let saved = "unified";
  await context.route(
    (target) => target.pathname === new URL(COMMIT_URL).pathname,
    (route) =>
      route.fulfill({
        contentType: "text/html",
        body:
          saved === "split"
            ? body.replace(/(<table [^>]*>)/, "$1<colgroup><col><col><col><col></colgroup>")
            : body,
      }),
  );
  await context.route("https://github.com/users/diffview", (route) => {
    saved = route.request().postData()?.includes("split") ? "split" : "unified";
    return route.fulfill({ status: 200, body: "" });
  });
  await page.addInitScript(installLayoutMenu, { menu, tables });
  await page.goto(COMMIT_URL);
  await segment(page, "Structural").click();
  await expect(segment(page, "Structural")).toHaveAttribute("aria-pressed", "true");
}

test("a line link stays in view when GitHub renders the page anew after the diffs show", async ({
  context,
  page,
}) => {
  const line = "diff-90df21c5f2396574b17d2f1696a2e63cee454ee37910c7b254a81d44449cdaa4R31";
  await serve(
    context,
    COMMIT_URL,
    commitBodyWith('<style>td[data-line-anchor$="R30"] { height: 300vh; }</style>'),
  );
  await page.goto(`${COMMIT_URL}#${line}`);
  await expect(page.locator(`[data-line-anchor="${line}"]`)).toBeInViewport();

  // As GitHub's client mount does on a full load: fresh markup, then the commit page's scroll to the top.
  await page.evaluate((html) => {
    document.body.replaceChildren(
      ...new DOMParser().parseFromString(html, "text/html").body.childNodes,
    );
    window.scrollTo(0, 0);
  }, readFixture("commit-page.html"));

  await expect(page.locator(`[data-line-anchor="${line}"]`)).toBeInViewport();
});

test("a large pull request renders only the rows near the sidebar's viewport, and the sidebar scrolls as one", async ({
  context,
  page,
}) => {
  await serve(context, PR_URL, LARGE_PR_BODY);
  await page.goto(PR_URL);
  const bulk = page.locator('[data-item-path="bulk/"]');
  await expect(bulk).toBeVisible({ timeout: LARGE_PR_READ_TIMEOUT });
  const trees = await page.evaluate(() =>
    [...document.querySelectorAll(".gh-prism-tree")].map((host) => ({
      rows: host.shadowRoot?.querySelectorAll('[data-type="item"]').length ?? 0,
      overflows: [
        ...(host.shadowRoot?.querySelectorAll("[data-file-tree-virtualized-scroll]") ?? []),
      ].map((scroll) => getComputedStyle(scroll).overflowY),
    })),
  );
  for (const { rows, overflows } of trees) {
    expect(rows).toBeLessThan(100);
    expect(overflows).toEqual(["hidden"]);
  }
  await expect(page.locator('[data-item-path="bulk/file-299.rs"]')).toHaveCount(0);

  const sidebar = page.locator("#pr-file-tree");
  // A hover on a moving row retries with a scroll, which the poll below would credit to the wheel.
  await revealSettled(page);
  await bulk.hover();
  await page.mouse.wheel(0, 600);
  await expect.poll(() => sidebar.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

  const row = page.locator('[data-item-path="bulk/file-150.rs"]');
  // The wheel's scroll can land after the jump and carry the row out of view.
  await expect(async () => {
    await scrollSidebarToBulkRow(page, 150);
    await expect(row).toBeInViewport({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
});

test("the keyboard reaches a tree's off-screen rows", async ({ context, page }) => {
  await serve(context, PR_URL, LARGE_PR_BODY);
  await page.goto(PR_URL);
  const bulk = page.locator('[data-item-path="bulk/"]');
  await bulk.focus();
  await page.keyboard.press("End");
  const last = page.locator(`[data-item-path="${LAST_IMPLEMENTATION_FILE}"]`);
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport();
  await page.keyboard.press("Home");
  await expect(bulk).toBeFocused();
  await expect(bulk).toBeInViewport();
});

for (const [how, focus] of [
  [
    "the keyboard",
    async (page: Page) => {
      await page.locator('[data-item-path="bulk/"]').focus();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
    },
  ],
  ["a click", (page: Page) => page.locator('[data-item-path="bulk/file-005.rs"]').click()],
] as const) {
  test(`the sidebar scrolls away from a row ${how} focused`, async ({ context, page }) => {
    await serve(context, PR_URL, LARGE_PR_BODY);
    await page.goto(PR_URL);
    await expect(page.locator('[data-item-path="bulk/"]')).toBeVisible({
      timeout: LARGE_PR_READ_TIMEOUT,
    });
    await focus(page);
    const sidebar = page.locator("#pr-file-tree");
    await sidebar.hover();
    for (let step = 0; step < 10; step++) await page.mouse.wheel(0, 300);
    await expect.poll(() => sidebar.evaluate((el) => el.scrollTop)).toBeGreaterThan(2000);
  });
}

test("GitHub's current file off screen is selected and scrolled into view", async ({
  context,
  page,
}) => {
  await serve(context, PR_URL, LARGE_PR_BODY);
  await page.goto(PR_URL);
  await expect(page.locator('[data-item-path="bulk/"]')).toBeVisible({
    timeout: LARGE_PR_READ_TIMEOUT,
  });
  await page.evaluate(() => {
    document.getElementById("bulk/file-299.rs")?.setAttribute("aria-current", "true");
  });
  const row = page.locator('[data-item-path="bulk/file-299.rs"]');
  await expect(row).toHaveAttribute("aria-selected", "true");
  await expect(row).toBeInViewport();
});

for (const structural of [false, true]) {
  test(`the sidebar highlights the files whose diffs are on screen${structural ? " with Structural on" : ""}`, async ({
    context,
    page,
  }) => {
    if (structural) {
      const { menu, tables } = LAYOUT_PAGES.pr;
      // Served in Split, so selecting Structural needs no Layout switch: the stand-in's switch
      // rewrites `?diff=` with no router to catch the tree's hash links, and Firefox then
      // sometimes loads the page anew on a row click, dropping the stand-in diffs below.
      await serve(
        context,
        PR_URL,
        withPrToolbar(LARGE_PR_BODY).replace(
          /(<div role="region" id="diff-ff278[^"]*">)/,
          `$1${tables.split}`,
        ),
      );
      await page.addInitScript(installLayoutMenu, { menu, tables });
    } else await serve(context, PR_URL, LARGE_PR_BODY);
    await page.goto(PR_URL);
    await expect(page.locator('[data-item-path="bulk/"]')).toBeVisible({
      timeout: LARGE_PR_READ_TIMEOUT,
    });
    if (structural) {
      await segment(page, "Structural").click();
      await expect(segment(page, "Structural")).toHaveAttribute("aria-pressed", "true");
      expect(await urlLayout(page)).toBeNull();
    }
    // One stand-in diff per bulk row; every seventh is taller than the 720 px viewport.
    await page.evaluate(
      (ids) => {
        const list = document.querySelector('[data-testid="progressive-diffs-list"]');
        if (!list) throw new Error("no diff list");
        for (let n = 0; n < 300; n++)
          list.insertAdjacentHTML(
            "beforeend",
            `<div style="content-visibility: auto; contain-intrinsic-size: auto ${n % 7 ? 230 : 900}px"><div role="region" id="${ids[n]}" data-n="${n}" style="height: ${n % 7 ? 230 : 900}px"></div></div>`,
          );
      },
      Array.from({ length: 300 }, (_, n) => bulkDiff(n)),
    );
    const markedAndInViewPaths = () =>
      page.evaluate(() => {
        const rows = [...document.querySelectorAll(".gh-prism-tree")].flatMap((host) => [
          ...(host.shadowRoot?.querySelectorAll<HTMLElement>('[data-type="item"]') ?? []),
        ]);
        const rendered = new Set(rows.map((row) => row.dataset.itemPath));
        const marked = rows
          .filter(
            (row) =>
              getComputedStyle(
                row.querySelector(
                  `:scope > [data-item-section="spacing"] > [data-ancestor-path="${row.dataset.itemPath?.replace(/[^/]*$/, "")}"]`,
                ) ?? row,
              )
                .getPropertyValue("--gh-prism-lit")
                .trim() === "1",
          )
          .map((row) => row.dataset.itemPath ?? "");
        const inView = [...document.querySelectorAll('[role="region"][data-n]')]
          .filter((region) => {
            const { top, bottom } = region.getBoundingClientRect();
            // Inclusive, as IntersectionObserver counts a region whose edge touches the viewport's.
            return bottom >= 0 && top <= innerHeight;
          })
          .map((region) => `bulk/file-${(region as HTMLElement).dataset.n?.padStart(3, "0")}.rs`)
          // The sidebar renders only the rows near its viewport.
          .filter((path) => rendered.has(path));
        return {
          marked: marked.filter((path) => path.startsWith("bulk/file-")).sort(),
          inView: inView.sort(),
        };
      });
    const expectMarkedInView = () =>
      expect(async () => {
        const { marked, inView } = await markedAndInViewPaths();
        expect(inView.length).toBeGreaterThan(0);
        expect(marked).toEqual(inView);
      }).toPass({ timeout: 10_000 });
    const scrollToDiff = (n: number) =>
      page.evaluate((n) => {
        const region = document.querySelector(`[data-n="${n}"]`);
        if (!region) throw new Error(`no diff ${n}`);
        // 37 px past the region's top keeps every region edge off the viewport's, where the
        // rect check and the observer can round differently.
        window.scrollTo({
          top: region.getBoundingClientRect().top + scrollY + 37,
          behavior: "instant",
        });
      }, n);

    await scrollSidebarToBulkRow(page, 20);
    await scrollToDiff(20);
    await expectMarkedInView();

    // A scroll Playwright makes before clicking moves the tree's own viewport, which
    // SectionTree.sync snaps back between pointerdown and pointerup, so the click lands nowhere.
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await scrollSidebarToBulkRow(page, 250);
    const row250 = page.locator('[data-item-path="bulk/file-250.rs"]');
    await expect(row250).toBeInViewport();
    // Playwright retries, with a scroll, a click on a row the sections' landing reveal still moves,
    // or one the tree ignores pointer events on just after a scroll.
    await page
      .locator(".gh-prism-section")
      .evaluateAll((sections) =>
        Promise.all(sections.flatMap((section) => section.getAnimations().map((a) => a.finished))),
      );
    await expect
      .poll(() => row250.evaluate((el) => getComputedStyle(el).pointerEvents))
      .not.toBe("none");
    await row250.click();
    await expect
      .poll(() => markedAndInViewPaths().then(({ inView }) => inView))
      .toContain("bulk/file-250.rs");
    await expectMarkedInView();

    await scrollToDiff(100);
    await expect(page.locator('[data-item-path="bulk/file-100.rs"]')).toHaveCount(0);
    await scrollSidebarToBulkRow(page, 100);
    const piece = page.locator(
      '[data-item-path="bulk/file-100.rs"] > [data-item-section="spacing"] > [data-ancestor-path="bulk/"]',
    );
    await expect
      .poll(() =>
        piece.evaluate((el) => getComputedStyle(el).getPropertyValue("--gh-prism-lit").trim()),
      )
      .toBe("1");
    const fade = () => piece.evaluate((el) => getComputedStyle(el, "::before").transitionDuration);
    expect(await fade()).not.toBe("0s");
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await fade()).toBe("0s");

    const resting = page.locator(
      '[data-item-path="bulk/file-101.rs"] > [data-item-section="spacing"] > [data-ancestor-path="bulk/"]',
    );
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect
      .poll(() =>
        resting.evaluate((el) => getComputedStyle(el).getPropertyValue("--gh-prism-lit").trim()),
      )
      .toBe("");
    expect(await resting.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    // No routed file gets a port read, so Structural paints none of them.
    expect(
      await page.evaluate(() =>
        ["gh-prism-added", "gh-prism-removed"].map((name) => CSS.highlights.get(name)?.size ?? 0),
      ),
    ).toEqual([0, 0]);
  });
}

test("the sidebar dims viewed files and follows GitHub's Viewed toggle", async ({
  context,
  page,
}) => {
  const url = "https://github.com/macintacos/gh-prism-sandbox/pull/3/changes";
  await serve(context, url, `<!doctype html>${readFixture("viewed-files-page.html")}`);
  await page.goto(url);
  await expect(page.locator('[data-item-path="src/lib.rs"]')).toBeVisible();
  const viewedOf = (path: string) =>
    page
      .locator(`[data-item-path="${path}"]`)
      .first()
      .evaluate((row) => {
        const content = row.querySelector('[data-item-section="content"]');
        if (!content) throw new Error(`no content section in ${path}'s row`);
        const spacing = row.querySelector('[data-item-section="spacing"]');
        return {
          flag: getComputedStyle(row).getPropertyValue("--gh-prism-viewed").trim(),
          dimmed: Number(getComputedStyle(content).opacity) < 1,
          spacingOpacity: spacing && getComputedStyle(spacing).opacity,
        };
      });

  await expect
    .poll(() => viewedOf("config/app.toml"))
    .toEqual({ flag: "1", dimmed: true, spacingOpacity: "1" });
  expect(await viewedOf("src/lib.rs")).toMatchObject({ flag: "", dimmed: false });

  await page.evaluate(() => {
    for (const host of document.querySelectorAll<HTMLElement>(".gh-prism-tree"))
      host.dataset.e2eMark = "";
  });
  await setViewed(page, VIEWED_LIB_RS, true);
  await expect.poll(() => viewedOf("src/lib.rs")).toMatchObject({ flag: "1", dimmed: true });
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".gh-prism-tree")].every(
        (host) => host.dataset.e2eMark === "",
      ),
    ),
  ).toBe(true);

  await setViewed(page, VIEWED_LIB_RS, false);
  await expect.poll(() => viewedOf("src/lib.rs")).toMatchObject({ flag: "", dimmed: false });
});

test("a file header's bar tints on hover and forwards a blank-area click to its chevron", async ({
  context,
  page,
}) => {
  const url = "https://github.com/macintacos/gh-prism-sandbox/pull/3/changes";
  await serve(context, url, VIEWED_BODY);
  await page.goto(url);
  await expect(page.locator('[data-item-path="src/lib.rs"]')).toBeVisible();
  // The fixture lacks GitHub's Primer sheet, which defines the tint.
  await page.addStyleTag({ content: ":root { --bgColor-neutral-muted: #818b981f; }" });
  const bar = page.locator(`#${VIEWED_LIB_RS} [class*="diff-file-header__"]`);
  const barStyle = () =>
    bar.evaluate((el) => {
      const { backgroundImage, cursor } = getComputedStyle(el);
      return { backgroundImage, cursor };
    });
  // The counts row holds no control, so it is the bar's blank area.
  const blank = bar.locator(":scope > div");
  await bar
    .locator("button")
    .first()
    .evaluate((chevron) => {
      chevron.addEventListener("click", () => {
        chevron.dataset.e2eClicks = String(Number(chevron.dataset.e2eClicks ?? 0) + 1);
      });
    });

  await blank.hover();
  await expect
    .poll(barStyle)
    .toEqual({ backgroundImage: expect.not.stringMatching(/^none$/), cursor: "pointer" });

  await bar.locator("button[aria-pressed]").hover();
  await expect.poll(async () => (await barStyle()).backgroundImage).toBe("none");

  await blank.click();
  await expect.poll(() => bar.locator("button").first().getAttribute("data-e2e-clicks")).toBe("1");
});

test("section headers count viewed files once any file is Viewed", async ({ context, page }) => {
  const url = "https://github.com/macintacos/gh-prism-sandbox/pull/3/changes";
  await serve(context, url, `<!doctype html>${readFixture("viewed-files-page.html")}`);
  await page.goto(url);
  const counters = () =>
    page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll<HTMLElement>(".gh-prism-section")].map((section) => {
          const counter = section.querySelector(".gh-prism-counter");
          return [
            section.dataset.section,
            (counter?.querySelector('[aria-hidden="true"]') ?? counter)?.textContent,
          ];
        }),
      ),
    );

  await expect.poll(counters).toEqual({ implementation: "0/1", config: "1/1", generated: "0/1" });
  await expect(
    page.locator('.gh-prism-section[data-section="config"] h3 button'),
  ).toHaveAccessibleName(/1 of 1 viewed/);

  await setViewed(page, VIEWED_LIB_RS, true);
  await expect.poll(counters).toEqual({ implementation: "1/1", config: "1/1", generated: "0/1" });

  await setViewed(page, VIEWED_LIB_RS, false);
  await setViewed(page, VIEWED_APP_TOML, false);
  await expect.poll(counters).toEqual({ implementation: "1", config: "1", generated: "1" });
  await expect(page.locator(".gh-prism-counter .sr-only")).toHaveCount(0);
});

test("every file row has a Viewed checkbox showing its file's state", async ({ context, page }) => {
  await serve(context, VIEWED_URL, VIEWED_BODY);
  await page.goto(VIEWED_URL);

  await expect(viewedBox(page, "app.toml")).toBeChecked();
  await expect(viewedBox(page, "app.toml")).toHaveAttribute("title", /^Mark as not viewed /);
  await expect(viewedBox(page, "lib.rs")).not.toBeChecked();
  await expect(viewedBox(page, "lib.rs")).toHaveAttribute("title", /^Mark as viewed /);
  await expect(page.locator("[data-item-checkbox]")).toHaveCount(3);
});

/** Opens the Viewed fixture, whose toggles save through `POST <pull>/file_review`, and its saves. */
const openViewed = async (context: BrowserContext, page: Page) => {
  const saves = await routeFileReview(context, 200);
  await serve(context, VIEWED_URL, VIEWED_BODY);
  await page.goto(VIEWED_URL);
  await expect(viewedBox(page, "lib.rs")).toBeVisible();
  await copyGitHubToggles(page, { revert: true });
  return saves;
};

/** Waits out the sections' reveal, which moves every row. */
const revealSettled = (page: Page) =>
  page.locator(".gh-prism-sections").evaluate(async (view) => {
    // The mark's paused pulse loops forever, so only finite animations can settle.
    const finite = view
      .getAnimations({ subtree: true })
      .filter(({ effect }) => effect?.getComputedTiming().iterations !== Infinity);
    await Promise.all(finite.map(({ finished }) => finished));
  });

test("ticking a row's box saves its file's Viewed state once", async ({ context, page }) => {
  const saves = await openViewed(context, page);

  await viewedBox(page, "lib.rs").click();
  await expect(viewedBox(page, "lib.rs")).toBeChecked();
  await expect(page.locator(`#${VIEWED_LIB_RS} button[aria-label$="Viewed"]`)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(() => saves.count).toBe(1);

  await viewedBox(page, "app.toml").dblclick();
  await expect(viewedBox(page, "app.toml")).not.toBeChecked();
  await expect(viewedBox(page, "app.toml")).not.toHaveAttribute("aria-busy", "true");
  await expect.poll(() => saves.count).toBe(2);
  await page.waitForTimeout(500);
  expect(saves.count).toBe(2);
});

test("ticking GitHub's current file's box saves its Viewed state", async ({ context, page }) => {
  const saves = await openViewed(context, page);
  // Playwright retries a click whose target is moving.
  await revealSettled(page);
  // The fixture runs no GitHub script, so a row click alone never makes its file current.
  await page.evaluate(() =>
    document.getElementById("src/lib.rs")?.setAttribute("aria-current", "true"),
  );
  await expect(page.locator('[data-item-path="src/lib.rs"]')).toHaveAttribute(
    "aria-selected",
    "true",
  );

  await viewedBox(page, "lib.rs").click({ timeout: 5_000 });

  await expect(viewedBox(page, "lib.rs")).toBeChecked();
  await expect(page.locator(`#${VIEWED_LIB_RS} button[aria-label$="Viewed"]`)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(() => saves.count).toBe(1);
});

test("Alt-clicking a file's row marks it Viewed and back, and does nothing else", async ({
  context,
  page,
}) => {
  const saves = await openViewed(context, page);
  // Playwright retries a click whose target is moving.
  await revealSettled(page);
  const row = page.locator('[data-item-path="src/lib.rs"]');
  const toggle = page.locator(`#${VIEWED_LIB_RS} button[aria-label$="Viewed"]`);
  const downloads: string[] = [];
  page.on("download", (download) => downloads.push(download.url()));
  // The tree re-asserts its selection in the same task, so only the attributes' old values show
  // a selection that came and went.
  const record = await row.evaluateHandle((el) => {
    const seen = { selected: false, clicks: [] as MouseEvent[] };
    const isLib = (node: EventTarget) =>
      node instanceof Element && node.getAttribute("data-item-path") === "src/lib.rs";
    const selected = (node: Element) =>
      node.getAttribute("aria-selected") === "true" || node.hasAttribute("data-item-selected");
    new MutationObserver((records) => {
      for (const { type, target, oldValue, addedNodes } of records) {
        if (type === "attributes" && isLib(target))
          seen.selected ||= oldValue === "true" || selected(target as Element);
        for (const node of addedNodes) if (isLib(node)) seen.selected ||= selected(node as Element);
      }
    }).observe(el.getRootNode(), {
      subtree: true,
      childList: true,
      attributeFilter: ["aria-selected", "data-item-selected"],
      attributeOldValue: true,
    });
    window.addEventListener(
      "click",
      (event) => {
        if (event.composedPath().some(isLib)) seen.clicks.push(event);
      },
      { capture: true },
    );
    return seen;
  });

  await row.click({ modifiers: ["Alt"] });
  await expect(viewedBox(page, "lib.rs")).toBeChecked();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");

  await row.click({ modifiers: ["Alt"] });
  await expect(viewedBox(page, "lib.rs")).not.toBeChecked();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");

  expect(saves.count).toBe(2);
  expect(await page.evaluate(() => location.hash)).toBe("");
  expect(
    await record.evaluate(({ selected, clicks }) => ({
      selected,
      cancelled: clicks.map((click) => click.defaultPrevented),
    })),
  ).toEqual({ selected: false, cancelled: [true, true] });
  expect(await row.evaluate((el) => (el.getRootNode() as ShadowRoot).activeElement)).toBeNull();
  expect(downloads).toEqual([]);
});

test("a box follows the header when GitHub keeps a rejected save's state", async ({
  context,
  page,
}) => {
  await routeFileReview(context, 500);
  await serve(context, VIEWED_URL, VIEWED_BODY);
  await page.goto(VIEWED_URL);
  await expect(viewedBox(page, "lib.rs")).toBeVisible();
  await copyGitHubToggles(page, { revert: false });

  await viewedBox(page, "lib.rs").click();

  await expect(page.locator(`#${VIEWED_LIB_RS} button[aria-label$="Viewed"]`)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(viewedBox(page, "lib.rs")).toBeChecked();
  await expect(viewedBox(page, "lib.rs")).not.toHaveAttribute("aria-busy", "true");
});

test("the keyboard reaches and ticks a row's Viewed box", async ({ context, page }) => {
  await openViewed(context, page);
  const row = page.locator('[data-item-path="src/lib.rs"]');

  await row.focus();
  await page.keyboard.press("Tab");
  await expect(viewedBox(page, "lib.rs")).toBeFocused();

  await page.keyboard.press("Space");
  await expect(viewedBox(page, "lib.rs")).toBeChecked();

  await page.keyboard.press("Shift+Tab");
  await expect(row).toBeFocused();
});

test("every rendered file row of a large pull request keeps its Viewed box", async ({
  context,
  page,
}) => {
  await serve(context, PR_URL, LARGE_VIEWED_BODY);
  await page.goto(PR_URL);
  await expect(page.locator('[data-item-checkbox="bulk/file-000.rs"]')).toBeVisible({
    timeout: LARGE_PR_READ_TIMEOUT,
  });
  const rendered = () =>
    page.evaluate(() => {
      const shadows = [...document.querySelectorAll(".gh-prism-tree")].map(
        (host) => host.shadowRoot,
      );
      const count = (selector: string) =>
        shadows.reduce((sum, shadow) => sum + (shadow?.querySelectorAll(selector).length ?? 0), 0);
      return {
        rows: count('[data-type="item"][data-item-type="file"]'),
        boxes: count("[data-item-checkbox]"),
      };
    });

  for (const n of [0, 150, 280]) {
    await scrollSidebarToBulkRow(page, n);
    await expect(
      page.locator(`[data-item-checkbox="bulk/file-${String(n).padStart(3, "0")}.rs"]`),
    ).toBeAttached();
    const { rows, boxes } = await rendered();
    expect(rows).toBeGreaterThan(0);
    expect(boxes).toBe(rows);
  }
});

test("ticking a box doesn't scroll the sidebar", async ({ context, page }) => {
  await serve(context, PR_URL, LARGE_VIEWED_BODY);
  await page.goto(PR_URL);
  await expect(page.locator('[data-item-checkbox="bulk/file-000.rs"]')).toBeVisible({
    timeout: LARGE_PR_READ_TIMEOUT,
  });
  // Playwright scrolls a box it finds moving into view itself.
  await revealSettled(page);
  // The tree's focused row stays its top one, which the reader never focused.
  await scrollSidebarToBulkRow(page, 150);
  const box = page.locator('[data-item-checkbox="bulk/file-150.rs"]');
  await expect(box).toBeInViewport();
  // A click the scrolling tree ignores is retried, with a scroll.
  await expect
    .poll(() => box.evaluate((el) => getComputedStyle(el).pointerEvents))
    .not.toBe("none");
  const sidebar = page.locator("#pr-file-tree");
  const before = await sidebar.evaluate((el) => el.scrollTop);

  await box.click();
  await expect(box).toHaveAttribute("aria-busy", "true");
  await expect(box).not.toHaveAttribute("aria-busy", "true", { timeout: 7000 });

  expect(await sidebar.evaluate((el) => el.scrollTop)).toBe(before);
  await expect(box).not.toBeChecked();
});

test("a focused Viewed box keeps focus while the tree re-renders", async ({ context, page }) => {
  await serve(context, PR_URL, LARGE_VIEWED_BODY);
  await page.goto(PR_URL);
  await expect(page.locator('[data-item-checkbox="bulk/file-000.rs"]')).toBeVisible({
    timeout: LARGE_PR_READ_TIMEOUT,
  });
  await scrollSidebarToBulkRow(page, 150);
  const sidebar = page.locator("#pr-file-tree");
  const box = page.locator('[data-item-checkbox="bulk/file-151.rs"]');
  await page.locator('[data-item-path="bulk/file-151.rs"]').focus();
  await page.keyboard.press("Tab");
  await expect(box).toBeFocused();

  await sidebar.evaluate((el) => {
    el.scrollTop += 20;
  });
  await page.evaluate(() =>
    document.getElementById("bulk/file-160.rs")?.setAttribute("aria-current", "true"),
  );
  await page.waitForTimeout(500);
  await expect(box).toBeFocused();

  await page.locator('[data-item-path="bulk/file-150.rs"]').click();
  await page.locator("body").focus();
  await page.locator('[data-item-checkbox="bulk/file-153.rs"]').click();
  await page.waitForTimeout(500);
  const before = await sidebar.evaluate((el) => el.scrollTop);
  await sidebar.evaluate((el) => {
    el.scrollTop += 150;
  });
  await page.waitForTimeout(500);

  await expect(page.locator('[data-item-checkbox="bulk/file-153.rs"]')).toBeFocused();
  expect(await sidebar.evaluate((el) => el.scrollTop)).toBe(before + 150);
});

test("each file's icon takes its type's color in the page's color scheme", async ({
  context,
  page,
}) => {
  // A type with no palette color: its icon stays the row's color, whatever the file's status.
  const fontRowMarkup =
    '<li role="treeitem" id="x.woff2" aria-level="1" aria-label="x.woff2" aria-selected="false"><div class="PRIVATE_TreeView-item-visual"><svg class="octicon octicon-file-added"></svg></div><a href="#diff-f047">x.woff2</a></li>';
  await serve(context, PR_URL, PR_BODY.replace(TREE_OPEN, `${TREE_OPEN}${fontRowMarkup}`));
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(PR_URL);
  await expect(page.locator('[data-item-path="Cargo.toml"]')).toBeVisible();
  // GitHub's light theme on a dark OS.
  await page.evaluate(() => {
    document.documentElement.style.colorScheme = "light";
  });

  const iconColors = () =>
    page.evaluate(() => {
      const colorOf = (path: string) => {
        const icon = [...document.querySelectorAll(".gh-prism-tree")]
          .map((host) =>
            host.shadowRoot?.querySelector(
              `[data-item-path="${path}"] [data-item-section="icon"] svg`,
            ),
          )
          .find((found) => found);
        return icon ? getComputedStyle(icon).color : null;
      };
      const fontRow = [...document.querySelectorAll(".gh-prism-tree")]
        .map((host) => host.shadowRoot?.querySelector('[data-item-path="x.woff2"]'))
        .find((found) => found);
      const colorInFontRow = (selector: string) => {
        const found = fontRow?.querySelector(selector);
        return found ? getComputedStyle(found).color : null;
      };
      // Not src/lib.rs: the fixture selects it, and a selected row's icon color differs regardless.
      return {
        font: colorInFontRow('[data-item-section="icon"] svg'),
        fontSpan: colorInFontRow('[data-item-section="icon"]'),
        rust: colorOf("src/helpers.rs"),
        manifest: colorOf("Cargo.toml"),
        markdown: colorOf("README.md"),
      };
    });
  const onDarkOs = await iconColors();
  await page.emulateMedia({ colorScheme: "light" });
  const onLightOs = await iconColors();

  expect(onDarkOs.rust).not.toBe(onDarkOs.markdown);
  expect(onDarkOs.manifest).toBe(onDarkOs.rust);
  expect(onDarkOs).toEqual(onLightOs);
  expect(onDarkOs.font).not.toBeNull();
  expect(onDarkOs.font).toBe(onDarkOs.fontSpan);
});

test("every tree icon draws a symbol from the tree's sprites", async ({ context, page }) => {
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);
  await expect(page.locator('[data-item-path="Cargo.toml"]')).toBeVisible();

  const hrefs = await page.evaluate(() =>
    [...document.querySelectorAll(".gh-prism-tree")].flatMap((host) => {
      const root = host.shadowRoot;
      return [...(root?.querySelectorAll('[data-item-section="icon"] use') ?? [])].map((use) => {
        const href = use.getAttribute("href") ?? "";
        const symbol = root?.getElementById(href.slice(1));
        return symbol instanceof SVGSymbolElement ? href : `unresolved ${href}`;
      });
    }),
  );

  expect(hrefs).toContain("#gh-prism-folder");
  expect(hrefs.some((href) => href.startsWith("#file-tree-builtin-"))).toBe(true);
  expect(hrefs.filter((href) => href.startsWith("unresolved"))).toEqual([]);
});

test("the tree's guide style text follows the focused row's folder", async ({ context, page }) => {
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);
  const row = page.locator('[data-item-path="src/lib.rs"]');
  await expect(row).toBeVisible();
  const tree = page.locator(".gh-prism-tree", { has: row });
  // gh-prism's sheet shows every guide at rest, so read the library's style text;
  // Playwright's toHaveText reads a <style> as empty.
  const guideStyle = () =>
    tree.evaluate(
      (host) => host.shadowRoot?.querySelector("style[data-file-tree-guide-style]")?.textContent,
    );

  await row.focus();
  await expect
    .poll(guideStyle)
    .toBe('[data-item-section="spacing-item"][data-ancestor-path="src/"] { opacity: 1; }');

  await tree.locator('[data-item-path="src/"]').focus();
  await expect.poll(guideStyle).toBe("");
});

test("each of gh-prism's own file glyphs takes a color of its own", async ({ context, page }) => {
  const extensions = Object.keys(LANGUAGE_ICONS);
  const rows = extensions
    .map(
      (ext) =>
        `<li role="treeitem" id="x.${ext}" aria-level="1" aria-label="x.${ext}" aria-selected="false"><div class="PRIVATE_TreeView-item-visual"><svg class="octicon octicon-file-added"></svg></div><a href="#diff-${ext}">x.${ext}</a></li>`,
    )
    .join("");
  await serve(context, PR_URL, PR_BODY.replace(TREE_OPEN, `${TREE_OPEN}${rows}`));
  await page.goto(PR_URL);
  await expect(page.locator(`[data-item-path="x.${extensions.at(-1)}"]`)).toBeVisible();

  const icons = await page.evaluate(
    (paths) =>
      paths.map((path) => {
        const icon = [...document.querySelectorAll(".gh-prism-tree")]
          .map((host) =>
            host.shadowRoot?.querySelector(`[data-item-path="${path}"] [data-item-section="icon"]`),
          )
          .find((found) => found);
        const svg = icon?.querySelector("svg");
        return {
          href: svg?.querySelector("use")?.getAttribute("href"),
          color: svg ? getComputedStyle(svg).color : null,
          spanColor: icon ? getComputedStyle(icon).color : null,
        };
      }),
    extensions.map((ext) => `x.${ext}`),
  );

  for (const [i, glyph] of Object.values(LANGUAGE_ICONS).entries()) {
    expect(icons[i]?.href, extensions[i]).toBe(`#${glyph}`);
    expect(icons[i]?.color, extensions[i]).not.toBe(icons[i]?.spanColor);
  }
});

/**
 * How the first row listing `path` lays out: the decoration parts it shows whole and those it
 * shows only partly, each in visual order, whether its name runs into them or ends in the tree's ellipsis, and whether
 * its status letter stays in the tree; `null` until the row has all of those.
 */
const rowLayout = (page: Page, path: string) =>
  page.evaluate((path) => {
    const host = [...document.querySelectorAll(".gh-prism-tree")].find((tree) =>
      tree.shadowRoot?.querySelector(`[data-item-path="${path}"]`),
    );
    const row = host?.shadowRoot?.querySelector(`[data-item-path="${path}"]`);
    const lane = row?.querySelector('[data-item-section="decoration"]');
    const content = row?.querySelector('[data-item-section="content"]');
    const status = row?.querySelector('[data-item-section="git"]');
    if (!host || !lane || !content || !status) return null;
    const within = (inner: Element, outer: Element) => {
      const a = inner.getBoundingClientRect();
      const b = outer.getBoundingClientRect();
      return (
        a.left >= b.left - 0.5 &&
        a.right <= b.right + 0.5 &&
        a.top >= b.top - 0.5 &&
        a.bottom <= b.bottom + 0.5
      );
    };
    const apart = (one: Element, other: Element) => {
      const a = one.getBoundingClientRect();
      const b = other.getBoundingClientRect();
      return (
        a.right <= b.left + 0.5 ||
        a.left >= b.right - 0.5 ||
        a.bottom <= b.top + 0.5 ||
        a.top >= b.bottom - 0.5
      );
    };
    const parts = [...lane.querySelectorAll("span > span")].sort(
      (a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left,
    );
    return {
      shown: parts.filter((part) => within(part, lane)).map((part) => part.textContent),
      cut: parts
        .filter((part) => !within(part, lane) && !apart(part, lane))
        .map((part) => part.textContent),
      overlapped: content.getBoundingClientRect().right > lane.getBoundingClientRect().left + 0.5,
      ellipsis: [...content.querySelectorAll("[data-truncate-marker]")].some(
        (marker) => getComputedStyle(marker).opacity === "1",
      ),
      statusInTree: within(status, host),
    };
  }, path);

test("a row too narrow for its name truncates the name, never its decoration", async ({
  context,
  page,
}) => {
  const name = "a_module_name_far_too_long_for_the_sidebar_to_show_whole.rs";
  const rowMarkup = `<li role="treeitem" id="${name}" aria-level="1" aria-label="${name} has 12 comments" aria-selected="false"><div class="PRIVATE_TreeView-item-visual"><svg class="octicon octicon-file-diff"></svg></div><a href="#diff-a11c">${name}</a><div class="PRIVATE_TreeView-item-visual"><div><svg class="octicon octicon-comment"></svg><div>12</div></div></div></li>`;
  await serve(
    context,
    PR_URL,
    PR_BODY.replace(
      "<!doctype html>",
      "<!doctype html><style>#pr-file-tree { width: 280px; }</style>",
    ).replace(TREE_OPEN, `${TREE_OPEN}${rowMarkup}`),
  );
  await page.goto(PR_URL);
  await expect(page.locator(`[data-item-path="${name}"]`)).toBeVisible();

  await expect
    .poll(() => rowLayout(page, name))
    .toEqual({
      shown: ["12"],
      cut: [],
      overlapped: false,
      ellipsis: true,
      statusInTree: true,
    });
});

/**
 * The chain row above CHAIN_FILE: the units it shows, in order, as folder names and `…`, and
 * which of those are cut; `null` until it renders.
 */
const chainLayout = (page: Page) =>
  page.evaluate(() => {
    const row = [...document.querySelectorAll(".gh-prism-tree")]
      .flatMap((tree) => [...(tree.shadowRoot?.querySelectorAll('[data-type="item"]') ?? [])])
      .find((item) => item.querySelector('[data-item-flattened-subitem$="sentry-cli/"]'));
    const units = [...(row?.querySelectorAll("[data-item-flattened-subitems] > *") ?? [])].filter(
      (unit) => getComputedStyle(unit).visibility === "visible",
    );
    if (!units.length) return null;
    const nameOf = (unit: Element) =>
      unit.getAttribute("data-item-flattened-subitem")?.split("/").at(-2) ?? "…";
    const isCut = (unit: Element) =>
      unit.scrollWidth > unit.clientWidth ||
      [...unit.querySelectorAll("[data-truncate-marker]")].some(
        (marker) => getComputedStyle(marker).opacity === "1",
      );
    return { shown: units.map(nameOf), cut: units.filter(isCut).map(nameOf) };
  });

const setTreeWidth = (page: Page, width: number) =>
  page.evaluate((width) => {
    const tree = document.getElementById("pr-file-tree");
    if (!tree) throw new Error("no #pr-file-tree");
    tree.style.width = `${width}px`;
  }, width);

const servesChain = async (context: BrowserContext, page: Page) => {
  await serve(context, PR_URL, PR_BODY.replace(TREE_OPEN, `${TREE_OPEN}${CHAIN_ROW}`));
  await page.goto(PR_URL);
};

const expectCollapsedChain = async (page: Page) => {
  await setTreeWidth(page, 280);

  await expect
    .poll(async () => {
      const layout = await chainLayout(page);
      return {
        first: layout?.shown[0],
        last: layout?.shown.at(-1),
        ellipses: layout?.shown.filter((name) => name === "…").length,
        cut: layout?.cut,
      };
    })
    .toEqual({ first: "managed", last: "sentry-cli", ellipses: 1, cut: [] });
};

test("a folder chain too long for its row keeps its first and deepest folders around one …", async ({
  context,
  page,
}) => {
  await servesChain(context, page);

  await expectCollapsedChain(page);
});

test("a folder chain refits as the sidebar is resized", async ({ context, page }) => {
  await servesChain(context, page);
  await expectCollapsedChain(page);
  const collapsed = await chainLayout(page);

  await setTreeWidth(page, 900);
  await expect
    .poll(() => chainLayout(page))
    .toEqual({
      shown: ["managed", "dot_config", "opencode", "skills", "sentry-cli"],
      cut: [],
    });

  await setTreeWidth(page, 280);
  await expect.poll(() => chainLayout(page)).toEqual(collapsed);
});

test("a folder chain at 200% zoom keeps the same rules", async ({ context, page }) => {
  await page.addInitScript(() => {
    document.documentElement.style.zoom = "2";
  });
  await servesChain(context, page);

  await expectCollapsedChain(page);
});

test("a folder chain with room for only its deepest folder shows … and that folder", async ({
  context,
  page,
}) => {
  await servesChain(context, page);
  await setTreeWidth(page, 190);

  await expect.poll(() => chainLayout(page)).toEqual({ shown: ["…", "sentry-cli"], cut: [] });
});

test("a deepest folder too long for its row truncates in the middle", async ({ context, page }) => {
  await servesChain(context, page);
  await setTreeWidth(page, 140);

  await expect
    .poll(() => chainLayout(page))
    .toEqual({ shown: ["…", "sentry-cli"], cut: ["sentry-cli"] });
});

test("a folder chain settles at every sidebar width", async ({ context, page }) => {
  const chains = [
    "alpha/bravo-charlie/delta/echo_foxtrot/golf-hotel-india",
    "pkg/a/b/zzz-component",
  ];
  const rows = chains.map(
    (chain, i) =>
      `<li role="treeitem" id="${chain}/F${i}.md" aria-level="1" aria-label="F${i}.md" aria-selected="false"><a href="#diff-c4b${i}">F${i}.md</a></li>`,
  );
  await serve(
    context,
    PR_URL,
    PR_BODY.replace(TREE_OPEN, `${TREE_OPEN}${CHAIN_ROW}${rows.join("")}`),
  );
  await page.goto(PR_URL);
  await expect.poll(() => chainLayout(page)).not.toBeNull();

  const unsettled = await page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const layout = () =>
      [...document.querySelectorAll(".gh-prism-tree")]
        .flatMap((tree) => [
          ...(tree.shadowRoot?.querySelectorAll("[data-item-flattened-subitems] > *") ?? []),
        ])
        .map((unit) => getComputedStyle(unit).visibility)
        .join();
    const tree = document.getElementById("pr-file-tree");
    if (!tree) throw new Error("no #pr-file-tree");
    const unsettledWidths = [];
    for (let width = 220; width <= 370; width++) {
      tree.style.width = `${width}px`;
      await frame();
      await frame();
      const before = layout();
      await frame();
      if (layout() !== before) unsettledWidths.push(width);
    }
    return unsettledWidths;
  });

  expect(unsettled).toEqual([]);
});

const CHAIN_PATH = "managed/dot_config/opencode/skills/sentry-cli/";
const CHAIN_FULL_NAME = "managed/dot_config/opencode/skills/sentry-cli";
const CHAIN_ACCESSIBLE_NAME = "managed / dot_config / opencode / skills / sentry-cli";

/**
 * Samples every frame, in the page and the trees' shadow roots, for each shown full-name copy:
 * the distinct transforms its text took, and any copy shown on a row neither hovered nor
 * focus-visible, or reading another row's name. Also notes each frame a hovered or focused
 * row's name dims: its at-rest text hidden while its copy isn't yet fully shown.
 */
const sampleReveals = (page: Page) =>
  page.addInitScript(() => {
    const seen: Record<string, string[]> = {};
    const strays: string[] = [];
    const dims: string[] = [];
    Object.assign(window, { revealSeen: seen, revealStrays: strays, revealDims: dims });
    const tick = () => {
      const roots = [
        document,
        ...[...document.querySelectorAll(".gh-prism-tree")].flatMap((tree) =>
          tree.shadowRoot ? [tree.shadowRoot] : [],
        ),
      ];
      for (const copy of roots.flatMap((root) => [...root.querySelectorAll("[data-full-name]")])) {
        const text = copy.textContent ?? "";
        const style = getComputedStyle(copy);
        const held = copy.closest("button")?.matches(":hover, :focus-visible");
        const atRestHidden =
          copy.parentElement && getComputedStyle(copy.parentElement).visibility !== "visible";
        const copyShown = style.visibility === "visible" && style.opacity === "1";
        if (held && atRestHidden && !copyShown) dims.push(text);

        if (style.visibility !== "visible") continue;
        const transform = getComputedStyle(copy.firstElementChild ?? copy).transform;
        seen[text] = [...new Set([...(seen[text] ?? []), transform])];
        const button = copy.closest("button");
        const readsOwnName =
          !button?.matches('[data-type="item"]') ||
          button.getAttribute("aria-label")?.replaceAll(" / ", "/").startsWith(text);
        if (!button?.matches(":hover, :focus-visible") || !readsOwnName) strays.push(text);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

/** The distinct transforms `text`'s revealed copy has taken so far. */
const transformsOf = (page: Page, text: string) =>
  page.evaluate(
    (text) =>
      (window as unknown as { revealSeen: Record<string, string[]> }).revealSeen[text] ?? [],
    text,
  );

/**
 * Inside button `row`: whether its full-name copy shows, what it reads, whether anything of the
 * at-rest text still paints, and how many animations its text runs.
 */
const revealOf = (row: Locator) =>
  row.evaluate((row) => {
    const copy = row.querySelector("[data-full-name]");
    const host = copy?.parentElement;
    if (!copy || !host) return null;
    const style = getComputedStyle(copy);
    const atRest = [host, ...host.querySelectorAll("*")].filter(
      (part) => !copy.contains(part) && getComputedStyle(part).visibility === "visible",
    );
    return {
      shown: style.visibility === "visible" && style.opacity === "1",
      text: copy.textContent,
      atRestShown: atRest.length > 0,
      animations: copy.firstElementChild?.getAnimations().length ?? 0,
    };
  });

const servesNarrowChain = async (context: BrowserContext, page: Page) => {
  await sampleReveals(page);
  await servesChain(context, page);
  await setTreeWidth(page, 280);
  await expect.poll(() => chainLayout(page)).toMatchObject({ cut: [] });
};

const expectScrollingReveal = async (page: Page, row: Locator, text: string) => {
  await expect
    .poll(() => revealOf(row))
    .toEqual({ shown: true, text, atRestShown: false, animations: 1 });
  await expect.poll(async () => (await transformsOf(page, text)).length).toBeGreaterThan(2);
};

test("hovering a truncated row scrolls its full name, and leaving restores it", async ({
  context,
  page,
}) => {
  await servesNarrowChain(context, page);
  const row = page.locator(`[data-item-path="${CHAIN_PATH}"]`);

  const folder = row.locator("[data-item-flattened-subitem]").last();
  await folder.hover();
  // Read before the reveal hides the folder and it stops matching :hover.
  expect(
    await folder.evaluate((el) => el.matches(":hover") && getComputedStyle(el).textDecorationLine),
  ).toBe("none");
  await expectScrollingReveal(page, row, CHAIN_FULL_NAME);

  await page.mouse.move(0, 0);
  await expect(revealOf(row)).resolves.toEqual({
    shown: false,
    text: CHAIN_FULL_NAME,
    atRestShown: true,
    animations: 0,
  });
});

test("a truncated row's name never dims as its full name takes over", async ({ context, page }) => {
  await servesNarrowChain(context, page);
  const row = page.locator(`[data-item-path="${CHAIN_PATH}"]`);

  await row.hover();
  await expectScrollingReveal(page, row, CHAIN_FULL_NAME);

  expect(
    await page.evaluate(() => (window as unknown as { revealDims: string[] }).revealDims),
  ).toEqual([]);
});

test("keyboard focus reveals a truncated row's full name", async ({ context, page }) => {
  await servesNarrowChain(context, page);
  const row = page.locator(`[data-item-path="${CHAIN_PATH}"]`);

  await row.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");

  await expect(row).toBeFocused();
  await expectScrollingReveal(page, row, CHAIN_FULL_NAME);
});

test("a truncated file row reveals its file name, not its path", async ({ context, page }) => {
  const name = "a_module_name_far_too_long_for_the_sidebar_to_show_whole.rs";
  await sampleReveals(page);
  await serve(
    context,
    PR_URL,
    PR_BODY.replace(
      "<!doctype html>",
      "<!doctype html><style>#pr-file-tree { width: 280px; }</style>",
    ).replace(
      TREE_OPEN,
      `${TREE_OPEN}<li role="treeitem" id="src/${name}" aria-level="1" aria-label="${name}" aria-selected="false"><a href="#diff-a11c">${name}</a></li>`,
    ),
  );
  await page.goto(PR_URL);
  const row = page.locator(`[data-item-path="src/${name}"]`);

  await row.hover();

  await expectScrollingReveal(page, row, name);
});

test("a truncated section header reveals its full label", async ({ context, page }) => {
  await sampleReveals(page);
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);
  const toggle = page.locator(
    '.gh-prism-section[data-section="generated"] .gh-prism-section-toggle',
  );
  await expect(toggle).toBeVisible();
  await setTreeWidth(page, 150);

  await toggle.hover();

  await expectScrollingReveal(page, toggle, "Generated / lockfiles");
});

test("a row stays clickable while its name scrolls", async ({ context, page }) => {
  await servesNarrowChain(context, page);
  const row = page.locator(`[data-item-path="${CHAIN_PATH}"]`);
  const expandedBefore = await row.getAttribute("aria-expanded");
  await row.hover();
  await expectScrollingReveal(page, row, CHAIN_FULL_NAME);

  await row.click();

  await expect(row).not.toHaveAttribute("aria-expanded", expandedBefore ?? "");
});

test("scrolling the tree never leaves a revealed name on another file's row", async ({
  context,
  page,
}) => {
  await sampleReveals(page);
  await serve(context, PR_URL, LARGE_PR_BODY.replace(TREE_OPEN, `${TREE_OPEN}${CHAIN_ROW}`));
  await page.goto(PR_URL);
  await setTreeWidth(page, 280);
  const row = page.locator(`[data-item-path="${CHAIN_PATH}"]`);
  await row.hover();
  await expect.poll(() => revealOf(row)).toMatchObject({ shown: true });
  const sidebar = page.locator("#pr-file-tree");
  const scrollTopBefore = await sidebar.evaluate((sidebar) => sidebar.scrollTop);

  for (let step = 0; step < 10; step++) await page.mouse.wheel(0, -300);
  await expect
    .poll(() => sidebar.evaluate((sidebar) => sidebar.scrollTop))
    .toBeLessThan(scrollTopBefore - 2000);

  expect(
    await page.evaluate(() => (window as unknown as { revealStrays: string[] }).revealStrays),
  ).toEqual([]);
});

test("under reduced motion a revealed name scrolls only by hand", async ({ context, page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await servesNarrowChain(context, page);
  const row = page.locator(`[data-item-path="${CHAIN_PATH}"]`);

  await row.hover();
  await expect.poll(() => revealOf(row)).toMatchObject({ shown: true, animations: 0 });

  const scrolled = await row.evaluate((row) => {
    const copy = row.querySelector("[data-full-name]");
    if (!copy) return 0;
    copy.scrollLeft = 30;
    return copy.scrollLeft;
  });
  expect(scrolled).toBe(30);
});

test("a folder chain's accessible name is its full path, once", async ({ context, page }) => {
  await servesNarrowChain(context, page);

  const row = page.getByRole("treeitem", { name: CHAIN_ACCESSIBLE_NAME, exact: true });

  await expect(row).toHaveCount(1);
  await expect(row.locator("[data-full-name]")).toHaveAttribute("aria-hidden", "true");
  await expect(row.locator("[data-item-flattened-ellipsis]")).toHaveAttribute(
    "aria-hidden",
    "true",
  );
});

// paths.ts, an Implementation file of tests/fixtures/commit-page.html, adds a comment line, so
// its row reads Partial +1 −1, after the review-comment count COMMIT_WITH_COMMENTS gives it.
const COMMIT_DIFF = `diff --git a/src/adapters/opencode/paths.ts b/src/adapters/opencode/paths.ts
index 1111111..2222222 100644
--- a/src/adapters/opencode/paths.ts
+++ b/src/adapters/opencode/paths.ts
@@ -1,3 +1,4 @@
 export const a = 1;
+// The launcher's own path.
+export const b = 2;
-export const d = 4;
 export const c = 3;
`;

test("a click on a file header's counts or the page header's switches every counter between breakout and total", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName === "firefox", BACKGROUND_ROUTE_LIMIT);
  await openLauncherCommit(context, page);
  const header = page.locator(".gh-prism-diffstat:not(.gh-prism-file-diffstat)");
  const files = page.locator(".gh-prism-file-diffstat");
  const squares = page.locator('[class*="diff-file-header__"] [data-testid$=" diffstat"]');
  const expectViews = async (view: string) => {
    await expect(header).toHaveAttribute("data-view", view);
    for (const file of await files.all()) await expect(file).toHaveAttribute("data-view", view);
    // The fixture has none of GitHub's CSS, so the empty squares are zero-sized for toBeVisible.
    for (const square of await squares.all())
      expect(await square.evaluate((element) => element.checkVisibility())).toBe(true);
  };

  await expect(files).toHaveCount(2);
  for (const file of await files.all()) await expect(file.locator(".gh-prism-pill")).toHaveCount(1);
  await expectViews("breakout");

  await files.first().click();
  await expectViews("total");

  await header.click();
  await expectViews("breakout");
});

test("the page header's counter shows its tooltips in the top layer, hovered or keyboard-focused", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName === "firefox", BACKGROUND_ROUTE_LIMIT);
  await openLauncherCommit(context, page);
  const header = page.locator(".gh-prism-diffstat:not(.gh-prism-file-diffstat)");
  const shownTip = page.locator(".gh-prism-tip[popover]:popover-open");
  const pill = header.locator(".gh-prism-pill").first();
  const title = await pill.locator(".gh-prism-tip strong").textContent();

  await pill.hover();
  await expect(shownTip).toBeVisible();
  await expect(shownTip.locator("strong")).toHaveText(title ?? "");

  await header.click();
  await page.mouse.move(0, 0);
  await expect(shownTip).toHaveCount(0);

  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(header).toBeFocused();
  await expect(shownTip.locator(".gh-prism-tip-total")).toBeVisible();
});

/** Opens a commit of two one-line changes, a script and its test, so they land in different sections. */
async function openLauncherCommit(context: BrowserContext, page: Page) {
  const diff = ["bin/caret-launcher", "test/core/commands/install/launcher.test.ts"]
    .map(
      (path) => `diff --git a/${path} b/${path}
index 1111111..2222222 100644
--- a/${path}
+++ b/${path}
@@ -1,2 +1,2 @@
 const a = 1;
-const b = 2;
+const b = 3;
`,
    )
    .join("");
  await serve(context, COMMIT_URL, COMMIT_BODY);
  await context.route(`${COMMIT_URL}.diff`, (route) =>
    route.fulfill({ contentType: "text/plain", body: diff }),
  );
  await page.goto(COMMIT_URL);
}

const COMMIT_WITH_COMMENTS = COMMIT_BODY.replace(
  'aria-label="paths.ts"',
  'aria-label="paths.ts has 3 comments"',
).replace(
  'role="presentation" tabindex="-1">paths.ts</a></span>',
  'role="presentation" tabindex="-1">paths.ts</a></span><div class="PRIVATE_TreeView-item-visual"><div><svg class="octicon octicon-comment"></svg><div>3</div></div></div>',
);

test("a row short of room for its decoration drops whole parts from its start, never part of one", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName === "firefox", BACKGROUND_ROUTE_LIMIT);
  const path = "src/adapters/opencode/paths.ts";
  await serve(
    context,
    COMMIT_URL,
    COMMIT_WITH_COMMENTS.replace(
      "<!doctype html>",
      "<!doctype html><style>#diff_file_tree { width: 400px; }</style>",
    ),
  );
  await context.route(`${COMMIT_URL}.diff`, (route) =>
    route.fulfill({ contentType: "text/plain", body: COMMIT_DIFF }),
  );
  await page.goto(COMMIT_URL);
  const setWidth = (width: number) =>
    page.evaluate((width) => {
      const tree = document.getElementById("diff_file_tree");
      if (!tree) throw new Error("no #diff_file_tree");
      tree.style.width = `${width}px`;
    }, width);

  await expect
    .poll(() => rowLayout(page, path))
    .toMatchObject({ shown: ["3", "Partial", "+1", "−1"], cut: [], overlapped: false });

  // Room for the name's few characters, Partial and the counts, short of the comment count.
  await setWidth(250);

  await expect
    .poll(() => rowLayout(page, path))
    .toMatchObject({ shown: ["Partial", "+1", "−1"], cut: [], overlapped: false });

  // Room for the name's few characters and the counts, short of Partial by about its width.
  await setWidth(205);

  await expect
    .poll(() => rowLayout(page, path))
    .toMatchObject({ shown: ["+1", "−1"], cut: [], overlapped: false, statusInTree: true });

  // Narrows the tree until the decoration has half its last part's width.
  await page.evaluate((path) => {
    const row = [...document.querySelectorAll(".gh-prism-tree")]
      .map((tree) => tree.shadowRoot?.querySelector(`[data-item-path="${path}"]`))
      .find((found) => found);
    const lane = row?.querySelector('[data-item-section="decoration"]');
    const last = lane?.querySelector("span > span:last-child");
    const tree = document.getElementById("diff_file_tree");
    if (!lane || !last || !tree) throw new Error(`no decoration for ${path}`);
    const excess = lane.getBoundingClientRect().width - last.getBoundingClientRect().width / 2;
    tree.style.width = `${tree.offsetWidth - excess}px`;
  }, path);

  await expect.poll(() => rowLayout(page, path)).toMatchObject({ shown: [], cut: [] });
});

const OVERLAY_HTML = readFixture("pr-overlay.html");
const NARROW = { width: 900, height: 720 };

/** Mounts the overlay fixture as GitHub does on open: a fresh copy of the docked tree, before the page. */
// Keep in sync with tests/fixtures/files-page.ts, whose ?raw imports e2e can't load.
const openOverlay = (page: Page) =>
  page.evaluate((html) => {
    const template = document.createElement("template");
    template.innerHTML = html;
    const portal = template.content.querySelector("#__primerPortalRoot__");
    const docked = document.querySelector('#pr-file-tree ul[role="tree"]');
    const slot = portal?.querySelector(
      '#pr-file-tree [class*="FileTreeScrollable"] ul[role="tree"]',
    );
    if (!portal || !docked || !slot) throw new Error("fixture has no overlay or tree");
    const tree = docked.cloneNode(true);
    if (!(tree instanceof Element)) throw new Error("docked tree is not an element");
    slot.replaceWith(tree);
    document.body.prepend(portal);
  }, OVERLAY_HTML);

const closeOverlay = (page: Page) =>
  page.evaluate(() => document.getElementById("__primerPortalRoot__")?.remove());

const overlay = (page: Page) => page.locator('[role="dialog"] #pr-file-tree');
const backdropJustify = (page: Page) =>
  page
    .locator('[class*="prc-Dialog-Backdrop"]')
    .evaluate((el) => getComputedStyle(el).justifyContent);

test("the narrow overlay shows the sections in place of GitHub's tree", async ({
  context,
  page,
}) => {
  await page.setViewportSize(NARROW);
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);
  await openOverlay(page);
  await expect(overlay(page).locator(".gh-prism-sections")).toHaveCount(1);
  await expect(overlay(page).locator('ul[role="tree"]')).toBeHidden();
});

test("the narrow overlay resizes from its inner edge by mouse and keyboard, beside the page only", async ({
  context,
  page,
}) => {
  await page.setViewportSize(NARROW);
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);
  // Stands in for Primer's flex backdrop, which the fixture lacks, so the dialog docks right.
  await page.addStyleTag({ content: '[class*="prc-Dialog-Backdrop"] { display: flex; }' });
  await openOverlay(page);
  const dialog = page.locator('[class*="prc-Dialog-Dialog-"]:has(#pr-file-tree)');
  const separator = page.getByRole("separator", { name: "Resize file tree" });
  const box = await dialog.boundingBox();
  if (!box) throw new Error("no dialog box");
  const y = box.y + 200;
  // Docked right, the target reaches outward over the backdrop, and leaves the tree's rows alone.
  const hits = (offset: number) =>
    dialog.evaluate(
      (el, [dx, top]) => {
        const point = el.getBoundingClientRect().left + dx;
        return el.ownerDocument.elementFromPoint(point, top)?.getAttribute("role") ?? null;
      },
      [offset, y] as const,
    );
  expect(await hits(-10)).toBe("separator");
  expect(await hits(8)).not.toBe("separator");

  await page.mouse.move(box.x - 10, y);
  await page.mouse.down();
  await page.mouse.move(box.x - 70, y, { steps: 4 });
  await page.mouse.up();
  await expect(dialog).toHaveCSS("width", "700px");
  await expect(separator).toHaveAttribute("aria-valuenow", "700");

  await separator.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(dialog).toHaveCSS("width", "703px");
  await expect(separator).toHaveAttribute("aria-valuenow", "703");

  await page.setViewportSize({ width: 700, height: 720 });
  await expect(separator).toBeHidden();
});

test("the narrow overlay opens from the chosen side", async ({ context, page }) => {
  await page.setViewportSize(NARROW);
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);
  await openOverlay(page);
  await expect.poll(() => backdropJustify(page)).toBe("flex-end");
  await closeOverlay(page);
  await page.getByRole("button", { name: "Move file tree to the left" }).click();
  await openOverlay(page);
  await expect.poll(() => backdropJustify(page)).not.toBe("flex-end");
});

test("the overlay slides in from the right only beside the page, not as a fullscreen sheet", async ({
  context,
  page,
}) => {
  const dialogAnimation = () =>
    page
      .locator('[class*="prc-Dialog-Dialog-"]:has(#pr-file-tree)')
      .evaluate((el) => getComputedStyle(el).animationName);
  await page.setViewportSize(NARROW);
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);
  await openOverlay(page);
  await expect.poll(dialogAnimation).toBe("gh-prism-overlay-in");
  await page.setViewportSize({ width: 700, height: 720 });
  await expect.poll(dialogAnimation).not.toBe("gh-prism-overlay-in");
});

test("the narrow layout shows the side switch beside its tree toggle and the toggle's keycap", async ({
  context,
  page,
}) => {
  await page.setViewportSize(NARROW);
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);
  const sideSwitch = page.locator(".gh-prism-side-switch");
  await expect(sideSwitch).toBeVisible();
  await expect(page.locator(".gh-prism-tree-key")).toBeVisible();
  expect(
    await sideSwitch.evaluate(
      (el) =>
        el.previousElementSibling?.classList.contains("gh-prism-tree-key") &&
        el.previousElementSibling.previousElementSibling?.querySelector(
          '[class*="MobileTreeToggle"]',
        ) != null,
    ),
  ).toBe(true);
});

test("the narrow side switch opens its tooltip toward the page's middle", async ({
  context,
  page,
}) => {
  await page.setViewportSize(NARROW);
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);
  await expect
    .poll(() =>
      page.locator(".gh-prism-side-switch").evaluate((el) => getComputedStyle(el, "::after").right),
    )
    .toBe("0px");
});

test("clicking a file in the narrow overlay scrolls its diff into view", async ({
  context,
  page,
}) => {
  await page.setViewportSize(NARROW);
  await serve(
    context,
    PR_URL,
    `${PR_BODY}<div id="${README_DIFF}" style="margin-top: 300vh">README.md</div>`,
  );
  await page.goto(PR_URL);
  await openOverlay(page);
  const diff = page.locator(`#${README_DIFF}`);
  await expect(diff).not.toBeInViewport();
  await overlay(page).locator('[data-item-path="README.md"]').click();
  await expect(diff).toBeInViewport();
});

test("closing the narrow overlay returns the sections to the docked tree", async ({
  context,
  page,
}) => {
  await page.setViewportSize(NARROW);
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);
  await openOverlay(page);
  await expect(overlay(page).locator(".gh-prism-sections")).toHaveCount(1);
  await closeOverlay(page);
  await expect(page.locator("#pr-file-tree .gh-prism-sections")).toHaveCount(1);
});

test("an open overlay keeps one sidebar, and its collapsed section, across the narrow breakpoint", async ({
  context,
  page,
}) => {
  await page.setViewportSize(NARROW);
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);
  await openOverlay(page);
  const toggle = overlay(page).locator(
    '.gh-prism-section[data-section="implementation"] .gh-prism-section-toggle',
  );
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.setViewportSize(NARROW);
  await expect(page.locator(".gh-prism-sections")).toHaveCount(1);
  await expect(overlay(page).locator(".gh-prism-sections")).toHaveCount(1);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("without a narrow tree toggle, the side switch stays hidden below 1012px", async ({
  context,
  page,
}) => {
  await page.setViewportSize(NARROW);
  await serve(
    context,
    PR_URL,
    PR_BODY.replace(/<button class="[^"]*MobileTreeToggle[^"]*"><\/button>/, ""),
  );
  await page.goto(PR_URL);
  await expect(page.locator(".gh-prism-sections")).toHaveCount(1);
  await expect(page.locator(".gh-prism-side-switch")).toBeHidden();
});

test("a commit's narrow layout keeps the side switch hidden", async ({ context, page }) => {
  await page.setViewportSize({ width: 700, height: 720 });
  await serve(context, COMMIT_URL, COMMIT_BODY);
  await page.goto(COMMIT_URL);
  await expect(page.locator(".gh-prism-sections")).toHaveCount(1);
  await expect(page.locator(".gh-prism-side-switch")).toBeHidden();
});

// src/engine.rs's diff region in tests/fixtures/files-page.html.
const ENGINE_DIFF = "diff-ff278ec599adfd033d35a083ebe8948db8bf177c9817dee8ddc4f3a9e3f5728e";
const FIXTURE_OWNERS: Record<string, string[]> = {
  "src/lib.rs": ["@o/frontend"],
  "src/helpers.rs": ["@o/frontend"],
  "src/engine.rs": ["@o/platform"],
};

/**
 * Answers the code owners and PR reviewers reads for tests/fixtures/files-page.html; registered
 * after the catch-all 404. `ownership` maps each path to its CODEOWNERS tokens; it defaults to
 * `FIXTURE_OWNERS`. `reviewersStatus` is the status the PR reviewers read answers with.
 */
const routeCodeOwners = async (
  context: BrowserContext,
  ownership = FIXTURE_OWNERS,
  reviewersStatus = 200,
) => {
  const ownershipByPath = Object.fromEntries(
    Object.entries(ownership).map(([path, owners]) => [path, { isOwnedByViewer: false, owners }]),
  );
  await context.route("**/page_data/codeowners", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ isEnabled: true, ownershipByPath }),
    }),
  );
  await context.route("**/page_data/review_requests", (route) =>
    route.fulfill({
      status: reviewersStatus,
      contentType: "application/json",
      body: readFixture("review-requests-sandbox.json"),
    }),
  );
};

/** The file paths the sidebar lists, top to bottom. */
const sidebarFiles = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".gh-prism-tree")]
      .flatMap((host) => [
        ...(host.shadowRoot?.querySelectorAll<HTMLElement>('[data-type="item"]') ?? []),
      ])
      .map((row) => row.dataset.itemPath ?? "")
      .filter((path) => !path.endsWith("/")),
  );

for (const [when, reviewersStatus] of [
  ["", 200],
  [" while review_requests fails", 404],
] as const) {
  test(`an owner filter lists only that owner's files and hides the others' diffs${when}`, async ({
    context,
    page,
  }) => {
    await routeCodeOwners(context, FIXTURE_OWNERS, reviewersStatus);
    const url = `${PR_URL}?gh-prism-owner=o/frontend`;
    await serve(context, url, PR_BODY);
    await page.goto(url);

    await expect.poll(() => sidebarFiles(page)).toEqual(["src/helpers.rs", "src/lib.rs"]);
    await expect(shieldOf(page, "src/lib.rs")).toHaveCount(1);
    // The fixture's regions are empty, so visibility can't tell a hidden entry from a shown one.
    await expect(page.locator(`#${ENGINE_DIFF}`).locator("..")).toHaveCSS("display", "none");
  });
}

test("an owner filter shows the diffs of that owner's files", async ({ context, page }) => {
  await routeCodeOwners(context);
  const url = `${PR_URL}?gh-prism-owner=o/platform`;
  await serve(context, url, PR_BODY);
  await page.goto(url);

  await expect.poll(() => sidebarFiles(page)).toEqual(["src/engine.rs"]);
  await expect(page.locator(`#${ENGINE_DIFF}`).locator("..")).not.toHaveCSS("display", "none");
});

// A sibling at each level keeps the tree from flattening the folders, so the file sits at depth 5.
const DEEP_FILE = "src/generated/x/y/z/deep.rs";
const DEEP_ROWS = ["src/generated/x/x.rs", "src/generated/x/y/y.rs", DEEP_FILE]
  .map((path, n) => {
    const name = path.slice(path.lastIndexOf("/") + 1);
    return `<li role="treeitem" id="${path}" aria-level="1" aria-label="${name}" aria-selected="false"><a href="#diff-dee${n}">${name}</a></li>`;
  })
  .join("");
const OWNED_PATHS = ["README.md", "src/engine.rs", "src/generated/schema.rs", DEEP_FILE];

/** Each of `OWNED_PATHS` owned by `owners`. */
const ownedBy = (owners = ["@o/team", "@octocat"]) =>
  Object.fromEntries(OWNED_PATHS.map((path) => [path, owners]));

const treeRow = (page: Page, path: string) =>
  page.locator(`[data-type="item"][data-item-path="${path}"]`);
const rowIcon = (page: Page, path: string) =>
  treeRow(page, path).locator('[data-item-section="icon"] > svg');
const shieldOf = (page: Page, path: string) => page.locator(`[data-item-shield="${path}"]`);
/** Opens the PR with `OWNED_PATHS` owned by `owners`, once its shields have settled in. */
const openOwned = async (context: BrowserContext, page: Page, owners?: string[]) => {
  await routeCodeOwners(context, ownedBy(owners));
  await serve(context, PR_URL, PR_BODY.replace(TREE_OPEN, `${TREE_OPEN}${DEEP_ROWS}`));
  await page.goto(PR_URL);
  await expect(shieldOf(page, "README.md")).toHaveCount(1);
  await revealSettled(page);
};
const opacityOf = (locator: Locator) =>
  locator.evaluate((element) => getComputedStyle(element).opacity);

test("an owned file's row shows a shield in place of its icon while hovered or focused", async ({
  context,
  page,
}) => {
  await serve(context, COMMIT_URL, COMMIT_BODY);
  await openOwned(context, page);
  const readme = treeRow(page, "README.md");
  const readmeShield = shieldOf(page, "README.md");

  await readme.hover();
  await expect.poll(() => opacityOf(readmeShield)).toBe("1");
  await expect.poll(() => opacityOf(rowIcon(page, "README.md"))).toBe("0");
  await readmeShield.hover();
  await expect.poll(() => opacityOf(readmeShield)).toBe("1");
  await expect.poll(() => opacityOf(rowIcon(page, "README.md"))).toBe("0");
  await page.mouse.move(0, 0);
  await expect.poll(() => opacityOf(readmeShield)).toBe("0");
  await expect.poll(() => opacityOf(rowIcon(page, "README.md"))).toBe("1");

  await treeRow(page, "docs/guide.md").hover();
  await expect(shieldOf(page, "docs/guide.md")).toHaveCount(0);
  await expect.poll(() => opacityOf(rowIcon(page, "docs/guide.md"))).toBe("1");

  for (const path of OWNED_PATHS) {
    const icon = await treeRow(page, path).locator('[data-item-section="icon"]').boundingBox();
    const shield = await shieldOf(page, path).boundingBox();
    if (!icon || !shield) throw new Error(`${path} has no icon or shield box`);
    expect(Math.abs(shield.x + shield.width / 2 - (icon.x + icon.width / 2))).toBeLessThanOrEqual(
      0.5,
    );
    expect(Math.abs(shield.y + shield.height / 2 - (icon.y + icon.height / 2))).toBeLessThanOrEqual(
      1,
    );
  }

  await page.mouse.move(0, 0);
  await readme.focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowDown");
  await expect(readme).toBeFocused();
  await expect.poll(() => opacityOf(readmeShield)).toBe("1");
  await page.keyboard.press("Tab");
  await expect(readmeShield).toBeFocused();

  await page.goto(COMMIT_URL);
  await expect(page.locator(".gh-prism-sections")).toHaveCount(1);
  await expect(page.locator("[data-item-shield]")).toHaveCount(0);
});

test("a shield lists its file's code owners in a popover, and Tab walks its links", async ({
  context,
  page,
}) => {
  await openOwned(context, page, ["@o/team", "@someone", "dev@example.com"]);
  const readme = treeRow(page, "README.md");
  const readmeShield = shieldOf(page, "README.md");
  const popover = page.locator(".gh-prism-owners");
  await readme.hover();
  const before = await page.evaluate(() => ({ scrollY: window.scrollY, hash: location.hash }));
  await readmeShield.hover();

  await expect(page.locator(".gh-prism-owners:popover-open")).toHaveCount(1);
  await popover.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map(({ finished }) => finished));
  });
  const shieldBox = await readmeShield.boundingBox();
  const popoverBox = await popover.boundingBox();
  if (!shieldBox || !popoverBox) throw new Error("no shield or popover box");
  // Below the shield, or above it where the viewport has no room below.
  expect(
    Math.min(
      Math.abs(popoverBox.y - (shieldBox.y + shieldBox.height)),
      Math.abs(popoverBox.y + popoverBox.height - shieldBox.y),
    ),
  ).toBeLessThan(1);
  expect(
    await popover.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.position, style.padding, style.maxHeight !== "none", style.boxSizing];
    }),
  ).toEqual(["fixed", "0px", true, "border-box"]);
  const avatars = popover.locator("a.gh-prism-owner");
  await expect(avatars).toHaveCount(2);
  expect(
    await avatars.evaluateAll((all) =>
      all.map((link) => [link.getAttribute("href"), link.getAttribute("target")]),
    ),
  ).toEqual([
    ["https://github.com/orgs/o/teams/team", "_blank"],
    ["https://github.com/someone", "_blank"],
  ]);
  await expect(popover.locator("li").nth(2)).toHaveText("dev@example.com");
  await expect(popover.locator("li").nth(2).locator("a")).toHaveCount(0);
  await expect(readme).not.toHaveAttribute("aria-selected", "true");
  expect(await page.evaluate(() => ({ scrollY: window.scrollY, hash: location.hash }))).toEqual(
    before,
  );

  await page.mouse.move(0, 0);
  await expect(popover).toHaveCount(0);
  await readme.focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await expect(readmeShield).toBeFocused();
  // Focus opens it, and Tab from the shield walks its links, then goes on past them.
  await expect(page.locator(".gh-prism-owners:popover-open")).toHaveCount(1);
  for (const link of await popover.locator("a").all()) {
    await page.keyboard.press("Tab");
    await expect(link).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(popover).toHaveCount(0);
  expect(await focusedControl(page)).not.toContain("gh-prism-owners");
});

// GitHub's own directives for the reads and images a popover makes; its img-src lists
// avatars.githubusercontent.com among many hosts.
const AVATAR_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob: avatars.githubusercontent.com";
const PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

test("an owner popover's avatars load under GitHub's content security policy", async ({
  context,
  page,
}) => {
  await context.route("https://avatars.githubusercontent.com/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PIXEL_PNG }),
  );
  await context.route("https://github.com/orgs/o/teams/team/hovercard", (route) =>
    route.fulfill({ contentType: "text/html", body: readFixture("team-hovercard-platform.html") }),
  );
  await routeCodeOwners(context, ownedBy());
  await context.route(PR_URL, (route) =>
    route.fulfill({
      contentType: "text/html",
      headers: { "content-security-policy": AVATAR_CSP },
      body: PR_BODY,
    }),
  );
  await page.goto(PR_URL);
  await expect(shieldOf(page, "README.md")).toHaveCount(1);
  await revealSettled(page);

  await treeRow(page, "README.md").hover();
  await shieldOf(page, "README.md").hover();

  const images = page.locator(".gh-prism-owners:popover-open a.gh-prism-owner img");
  await expect(images).toHaveCount(2);
  await expect
    .poll(() =>
      images.evaluateAll((all) =>
        (all as HTMLImageElement[]).map((image) => [
          image.getAttribute("src"),
          image.complete && image.naturalWidth > 0,
        ]),
      ),
    )
    .toEqual([
      ["https://avatars.githubusercontent.com/t/20376992?s=32&v=4", true],
      ["https://avatars.githubusercontent.com/octocat?s=32", true],
    ]);
});

test("an owned file's shield opens its owners on hover, and closes as the pointer leaves", async ({
  context,
  page,
}) => {
  await openOwned(context, page);
  const readmeShield = shieldOf(page, "README.md");
  const popover = page.locator(".gh-prism-owners:popover-open");
  await treeRow(page, "README.md").hover();

  await readmeShield.hover();

  await expect(popover).toHaveAttribute("aria-label", "Code owners of README.md");
  expect(await popover.evaluate((element) => element.contains(document.activeElement))).toBe(false);
  await popover.hover();
  await expect(popover).toHaveCount(1);
  await page.mouse.move(1, 1);
  await expect(popover).toHaveCount(0);
});

/** Whether `row` is the focused element of its tree's shadow root. */
const rowFocused = (row: Locator) =>
  row.evaluate((element) => (element.getRootNode() as ShadowRoot).activeElement === element);

test("a hover-opened owners popover holding focus hands it to its row as the pointer leaves", async ({
  context,
  page,
}) => {
  await openOwned(context, page);
  const readme = treeRow(page, "README.md");
  const popover = page.locator(".gh-prism-owners:popover-open");
  await readme.hover();
  await shieldOf(page, "README.md").hover();
  await popover.hover();
  await popover.locator("a").first().focus();

  await page.mouse.move(1, 1);

  await expect(popover).toHaveCount(0);
  expect(await rowFocused(readme)).toBe(true);
});

test("Shift+Tab from an owners popover back to its shield keeps the same popover open", async ({
  context,
  page,
}) => {
  await openOwned(context, page);
  const readme = treeRow(page, "README.md");
  const readmeShield = shieldOf(page, "README.md");
  const popover = page.locator(".gh-prism-owners");
  await readme.hover();
  await readme.focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await expect(readmeShield).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(popover.locator("a").first()).toBeFocused();
  await popover.evaluate((element) => element.setAttribute("data-before", ""));

  await page.keyboard.press("Shift+Tab");

  await expect(readmeShield).toBeFocused();
  await expect(popover).toHaveCount(1);
  await expect(page.locator(".gh-prism-owners[data-before]:popover-open")).toHaveCount(1);
});

/** The focused element, through shadow roots, as the start of its markup. */
const focusedControl = (page: Page) =>
  page.evaluate(() => {
    let focused = document.activeElement;
    while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
    return focused?.outerHTML.slice(0, 120);
  });

test("a shield's popover in the overlay closes as the overlay does, leaving its shield usable", async ({
  context,
  page,
}) => {
  await page.setViewportSize(NARROW);
  await openOwned(context, page);
  await openOverlay(page);
  const readmeShield = overlay(page).locator('[data-item-shield="README.md"]');
  await treeRow(page, "README.md").hover();
  await readmeShield.focus();
  await expect(page.locator(".gh-prism-owners:popover-open")).toHaveCount(1);

  await closeOverlay(page);

  await expect(page.locator(".gh-prism-owners")).toHaveCount(0);
  await expect(shieldOf(page, "README.md")).not.toHaveAttribute("aria-expanded");
  await treeRow(page, "README.md").hover();
  await shieldOf(page, "README.md").hover();
  await expect(page.locator(".gh-prism-owners:popover-open")).toHaveCount(1);
});

test("a hovered shield keeps its glyph in forced colours", async ({ context, page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await openOwned(context, page);
  const glyphColor = () =>
    shieldOf(page, "README.md").evaluate(
      (shield) => getComputedStyle(shield, "::before").backgroundColor,
    );
  const atRest = await glyphColor();

  await treeRow(page, "README.md").hover();
  await shieldOf(page, "README.md").hover();

  await expect.poll(glyphColor).toBe(atRest);
});

/**
 * Answers `@org/team`'s members read with `fixture`, counting the JSON requests, and its members
 * pages with every one of the fixture's `total` members, `member-NN` named "Person N", on page 1.
 */
const routeMembers = async (context: BrowserContext, team: string, fixture: string) => {
  const [org, slug] = team.slice(1).split("/");
  const hits = { count: 0 };
  const json = readFixture(fixture);
  await context.route(`https://github.com/orgs/${org}/teams/${slug}/members**`, (route) => {
    if (route.request().headers().accept === "application/json") {
      hits.count++;
      return route.fulfill({ contentType: "application/json", body: json });
    }
    const page = new URL(route.request().url()).searchParams.get("page");
    const { total } = JSON.parse(json) as { total: number };
    const rows = Array.from({ length: page === "1" ? total : 0 }, (_, i) => {
      const login = `member-${String(i + 1).padStart(2, "0")}`;
      const card = `data-hovercard-url="/users/${login}/hovercard"`;
      return `<li class="table-list-item member-list-item"><a ${card}><img alt=""></a><a class="f4" ${card}> Person ${i + 1} </a><span>${login}</span></li>`;
    });
    return route.fulfill({
      contentType: "text/html",
      body: `<ul class="member-listing">${rows.join("")}</ul>`,
    });
  });
  return hits;
};

/** How far the hint's footer sits from `card`'s inner bottom edge, once its list is scrolled midway. */
const hintFooterGapMidway = (card: Locator) =>
  card.evaluate(async (element) => {
    // The card's own animations only: a scroll-driven one inside never finishes.
    await Promise.all(element.getAnimations().map(({ finished }) => finished));
    const list = element.querySelector(".gh-prism-scroll-cue-list");
    if (!list || list.scrollHeight <= list.clientHeight)
      throw new Error("the list doesn't overflow");
    list.scrollTop = (list.scrollHeight - list.clientHeight) / 2;
    const footer = element.querySelector(".gh-prism-owners-hint");
    if (!footer) throw new Error("no hint");
    // Not clientHeight, which rounds to a whole pixel.
    const innerBottom =
      element.getBoundingClientRect().bottom -
      parseFloat(getComputedStyle(element).borderBottomWidth);
    return Math.abs(footer.getBoundingClientRect().bottom - innerBottom);
  });

test("a shield's click swaps its hover popover for the code owner details dialog", async ({
  context,
  page,
}) => {
  await routeMembers(context, "@o/team", "team-members-large.json");
  await openOwned(context, page, ["@o/team", "@octocat"]);
  const readme = treeRow(page, "README.md");
  const dialog = page.getByRole("dialog", { name: "Code owners of README.md" });
  await readme.hover();

  await shieldOf(page, "README.md").click();

  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((element) => element.matches(":modal"))).toBe(true);
  await expect(page.locator(".gh-prism-owners:popover-open")).toHaveCount(0);
  await expect(dialog.getByRole("heading", { name: "o/team", exact: true })).toBeVisible();
  await expect(dialog.getByRole("link", { name: /^member-\d+$/ })).toHaveCount(8);
  await expect(dialog.getByRole("button", { name: "Show all members" })).toBeVisible();
  // Each member's photo fills its avatar's ring, and a member row copies as its login.
  const members = await dialog.locator("li.gh-prism-member").evaluateAll((items) =>
    items.map((item) => {
      const box = (element: Element | null) => {
        const r = element?.getBoundingClientRect();
        return r && [r.left, r.top, r.width, r.height];
      };
      const selection = getSelection();
      selection?.selectAllChildren(item);
      const copied = selection?.toString();
      selection?.removeAllRanges();
      return {
        imgFillsRing:
          JSON.stringify(box(item.querySelector(".gh-prism-avatar img"))) ===
          JSON.stringify(box(item.querySelector(".gh-prism-avatar"))),
        copiesLogin: copied === item.textContent,
      };
    }),
  );
  expect(members).toEqual(members.map(() => ({ imgFillsRing: true, copiesLogin: true })));

  // Off the shield, so hover intent can't reopen its popover.
  await page.mouse.move(1, 1);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await rowFocused(readme)).toBe(true);
  await page.waitForTimeout(500);
  await expect(page.locator(".gh-prism-owners:popover-open")).toHaveCount(0);

  await readme.hover();
  await shieldOf(page, "README.md").click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(dialog).toHaveCount(0);
});

const LONG_TEAM =
  "@o/platform-infrastructure-reliability-and-developer-experience-and-release-engineering";

/** Opens README.md's details dialog, owned by `LONG_TEAM` and its 214 members. */
async function openLongTeamDialog(context: BrowserContext, page: Page) {
  await routeMembers(context, LONG_TEAM, "team-members-large.json");
  await openOwned(context, page, [LONG_TEAM, "@octocat"]);
  await treeRow(page, "README.md").hover();
  await shieldOf(page, "README.md").click();
  const dialog = page.getByRole("dialog", { name: "Code owners of README.md" });
  await expect(dialog.getByRole("button", { name: "Show all members" })).toBeVisible();
  return dialog;
}

test("a long team name holds one line in its box header, whole in its tooltip", async ({
  context,
  page,
}) => {
  const dialog = await openLongTeamDialog(context, page);
  const name = dialog.locator("section .gh-prism-owner-name");

  // offsetHeight, not the box, which the dialog's entrance scales.
  const metrics = await name.evaluate((element: HTMLElement) => ({
    lines: element.offsetHeight / (parseFloat(getComputedStyle(element).fontSize) * 1.5),
    cut: element.scrollWidth > element.clientWidth,
    overflow: getComputedStyle(element).textOverflow,
  }));
  expect(metrics.lines).toBeLessThanOrEqual(1);
  expect(metrics).toMatchObject({ cut: true, overflow: "ellipsis" });

  await name.hover();
  await expect(page.locator(".gh-prism-tooltip:popover-open")).toHaveText(LONG_TEAM.slice(1));
});

test("Show all lists every member of a large team, with their names", async ({ context, page }) => {
  const dialog = await openLongTeamDialog(context, page);

  await dialog.getByRole("button", { name: "Show all members" }).click();

  await expect(dialog.locator("li.gh-prism-member")).toHaveCount(214);
  await expect(dialog.getByRole("link", { name: "member-01 Person 1", exact: true })).toBeVisible();
  await expect(dialog.getByRole("link", { name: /^member-09/ })).toBeFocused();
});

test("the code owner details dialog is 640px wide, its team boxes listing members in three columns", async ({
  context,
  page,
}) => {
  const dialog = await openLongTeamDialog(context, page);

  // offsetWidth, not the box, which the dialog's entrance scales.
  expect(await dialog.evaluate((element: HTMLElement) => element.offsetWidth)).toBe(640);
  const columns = await dialog
    .locator("section ul")
    .evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);
  expect(columns).toBe(3);
});

test("Show all's revealed members settle fully shown", async ({ context, page }) => {
  const dialog = await openLongTeamDialog(context, page);

  const started = dialog.evaluate(
    (element: HTMLElement) =>
      new Promise<string>((resolve) =>
        element.addEventListener("animationstart", ({ animationName, target }) => {
          if (target instanceof Element && target.matches("li.gh-prism-member"))
            resolve(animationName);
        }),
      ),
  );
  await dialog.getByRole("button", { name: "Show all members" }).click();
  expect(await started).not.toBe("");

  // The roster's rows enter as it lands.
  const last = dialog.locator("li.gh-prism-member").last();
  await expect(last).toContainText("Person");
  const opacity = await last.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map(({ finished }) => finished));
    return getComputedStyle(element).opacity;
  });
  expect(opacity).toBe("1");
});

test("a team's member search filters its members by name", async ({ context, page }) => {
  const dialog = await openLongTeamDialog(context, page);

  await dialog.getByRole("button", { name: `Filter members of ${LONG_TEAM.slice(1)}` }).click();
  await dialog.getByRole("textbox", { name: /^Filter members of / }).fill("person 21");

  await expect(dialog.locator("li.gh-prism-member")).toHaveText([
    "member-21 Person 21",
    "member-210 Person 210",
    "member-211 Person 211",
    "member-212 Person 212",
    "member-213 Person 213",
    "member-214 Person 214",
  ]);
});

test("Escape clears a team's member search, then closes the dialog", async ({ context, page }) => {
  const dialog = await openLongTeamDialog(context, page);
  await dialog.getByRole("button", { name: /^Filter members of / }).click();
  const search = dialog.getByRole("textbox", { name: /^Filter members of / });
  await search.fill("person 21");

  await page.keyboard.press("Escape");

  await expect(search).toHaveValue("");
  expect(await dialog.evaluate((element) => element.matches(":modal"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("Enter on a focused shield opens its details, and Escape returns to the row", async ({
  context,
  page,
}) => {
  await openOwned(context, page);
  const readme = treeRow(page, "README.md");
  const dialog = page.getByRole("dialog", { name: "Code owners of README.md" });
  await readme.hover();
  await readme.focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await expect(shieldOf(page, "README.md")).toBeFocused();

  await page.keyboard.press("Enter");

  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((element) => element.matches(":modal"))).toBe(true);
  await page.mouse.move(1, 1);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await rowFocused(readme)).toBe(true);
  await page.waitForTimeout(500);
  await expect(page.locator(".gh-prism-owners:popover-open")).toHaveCount(0);
});

test("a folder shield's click opens the code owner details of its files", async ({
  context,
  page,
}) => {
  await openOwned(context, page, ["@o/team"]);
  await treeRow(page, "src/generated/").hover();

  await shieldOf(page, "src/generated/").click();

  const dialog = page.getByRole("dialog", { name: "Code owners of files in src/generated" });
  await expect(
    dialog
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: "Owned by o/team", exact: true }) }),
  ).toContainText("schema.rs");
});

test("a section header's shield takes its line totals' place in the folder shields' column", async ({
  context,
  page,
}) => {
  await openOwned(context, page, ["@o/team"]);
  const section = page.locator('.gh-prism-section[data-section="implementation"]');
  const toggle = section.locator("h3 button");
  const shield = section.getByRole("button", {
    name: "Code owners of files in Implementation",
  });
  // The fixture's diff never loads, so the header has no totals of its own; this stands in.
  await toggle.evaluate((button) => {
    const stand = button.ownerDocument.createElement("span");
    stand.className = "gh-prism-line-totals tw:ms-auto";
    stand.textContent = "+12 −4";
    button.append(stand);
  });
  const totals = toggle.locator(".gh-prism-line-totals");
  await expect.poll(() => opacityOf(shield)).toBe("0");
  await expect.poll(() => opacityOf(totals)).toBe("1");

  await toggle.hover();
  await expect.poll(() => opacityOf(shield)).toBe("1");
  await expect.poll(() => opacityOf(totals)).toBe("0");

  // A click focuses the toggle without a focus ring, so the header settles once the pointer leaves.
  await toggle.click();
  await toggle.click();
  await page.mouse.move(0, 0);
  await expect.poll(() => opacityOf(totals)).toBe("1");
  await expect.poll(() => opacityOf(shield)).toBe("0");

  await page.keyboard.press("Tab");
  await expect(shield).toBeFocused();
  await expect.poll(() => opacityOf(shield)).toBe("1");
  await page.keyboard.press("Escape");

  await treeRow(page, "src/").hover();
  const header = await shield.boundingBox();
  const folder = await shieldOf(page, "src/").boundingBox();
  if (!header || !folder) throw new Error("no section or folder shield box");
  expect(Math.abs(header.x + header.width / 2 - (folder.x + folder.width / 2))).toBeLessThanOrEqual(
    1,
  );

  await toggle.hover();
  await shield.hover();
  await expect(page.locator(".gh-prism-owners:popover-open")).toHaveAttribute(
    "aria-label",
    "Code owners of files in Implementation",
  );

  await shield.click();
  await expect(
    page.getByRole("dialog", { name: "Code owners of files in Implementation" }),
  ).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
});

test("a shield's hover popover hints that a click opens its details", async ({ context, page }) => {
  await openOwned(context, page);
  const popover = page.locator(".gh-prism-owners:popover-open");
  for (const path of ["README.md", "src/generated/"]) {
    await treeRow(page, path).hover();
    await shieldOf(page, path).hover();
    await expect(popover).toContainText("Click the shield for details");
    await page.mouse.move(1, 1);
    await expect(popover).toHaveCount(0);
  }
});

test("a scrolled owners popover keeps its hint flush with its bottom", async ({
  context,
  page,
}) => {
  await openOwned(context, page);
  await page.addStyleTag({ content: ".gh-prism-owners { max-height: 90px !important; }" });
  await treeRow(page, "src/").hover();
  await shieldOf(page, "src/").hover();
  const popover = page.locator(".gh-prism-owners:popover-open");
  await expect(popover).toHaveCount(1);

  expect(await hintFooterGapMidway(popover)).toBeLessThanOrEqual(0.5);
  await expect(popover.locator(".gh-prism-owners-hint")).toBeVisible();
});

const scrollFade = (list: Locator) =>
  list.evaluate((element) => getComputedStyle(element).getPropertyValue("--gh-prism-scroll-fade"));

test("an overflowing code owners popover fades its list and offers Scroll down until its end", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName === "firefox", SCROLL_TIMELINE_LIMIT);
  await openOwned(context, page);
  await page.addStyleTag({ content: ".gh-prism-owners { max-height: 120px !important; }" });
  await treeRow(page, "src/").hover();
  await shieldOf(page, "src/").hover();
  const popover = page.locator(".gh-prism-owners:popover-open");
  const list = popover.locator(".gh-prism-scroll-cue-list");
  const arrow = popover.getByRole("button", { name: "Scroll down" });

  await expect(arrow).toBeVisible();
  expect(await scrollFade(list)).toBe("32px");
  expect(
    await popover
      .locator(".gh-prism-owners-hint")
      .evaluate((element) => getComputedStyle(element).maskImage),
  ).toBe("none");

  await list.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(arrow).toBeHidden();
  await expect.poll(() => scrollFade(list)).toBe("0px");

  await list.evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect(arrow).toBeVisible();
  await expect.poll(() => scrollFade(list)).toBe("32px");
});

test("Tab through an overflowing code owners popover keeps each focused link clear of its fade", async ({
  context,
  page,
}) => {
  const owners = Array.from({ length: 12 }, (_, i) => `@owner-${i}`);
  await openOwned(context, page, owners);
  await page.addStyleTag({ content: ".gh-prism-owners { max-height: 120px !important; }" });
  await treeRow(page, "README.md").hover();
  await shieldOf(page, "README.md").hover();
  const popover = page.locator(".gh-prism-owners:popover-open");
  const list = popover.locator(".gh-prism-scroll-cue-list");
  await popover.locator("a.gh-prism-owner").first().focus();

  for (const _ of owners.slice(1)) {
    await page.keyboard.press("Tab");
    await scrollSettled(list);
    expect(
      await list.evaluate(
        (element) =>
          element.getBoundingClientRect().bottom -
          (element.ownerDocument.activeElement?.getBoundingClientRect().bottom ?? 0),
      ),
    ).toBeGreaterThanOrEqual(32);
  }
});

test("a code owners popover whose list fits shows no scroll cue", async ({ context, page }) => {
  await openOwned(context, page);
  await treeRow(page, "README.md").hover();
  await shieldOf(page, "README.md").hover();
  const popover = page.locator(".gh-prism-owners:popover-open");
  await expect(popover).toHaveCount(1);

  await expect(popover.getByRole("button", { name: "Scroll down" })).toBeHidden();
  expect(await scrollFade(popover.locator(".gh-prism-scroll-cue-list"))).toBe("0px");
});

test("an owned folder's row shows a shield at its end and keeps its chevron", async ({
  context,
  page,
}) => {
  await openOwned(context, page);
  const folder = treeRow(page, "src/generated/");
  const shield = shieldOf(page, "src/generated/");

  await folder.hover();

  await expect.poll(() => opacityOf(shield)).toBe("1");
  expect(
    await folder
      .locator('[data-item-section="icon"]')
      .evaluate((icon) => getComputedStyle(icon, "::after").opacity),
  ).toBe("1");
  const rowBox = await folder.boundingBox();
  const shieldBox = await shield.boundingBox();
  if (!rowBox || !shieldBox) throw new Error("no folder row or shield box");
  // The file rows' Viewed box column centres 15px from a row's end; this fixture has no boxes, so
  // measure from the row.
  expect(
    Math.abs(shieldBox.x + shieldBox.width / 2 - (rowBox.x + rowBox.width - 15)),
  ).toBeLessThanOrEqual(2);
  expect(
    await folder.evaluate((row) =>
      Math.max(...[...row.children].map((section) => section.getBoundingClientRect().right)),
    ),
  ).toBeLessThanOrEqual(shieldBox.x);
  await expect(shieldOf(page, "src/")).toHaveCount(1);
  await expect(shieldOf(page, "config/")).toHaveCount(0);
  for (const path of ["src/generated/x/", "src/generated/x/y/", "src/generated/x/y/z/"])
    await expect(shieldOf(page, path)).toHaveCount(1);
});

test("a folder shield's popover lists its files until Escape returns to the row", async ({
  context,
  page,
}) => {
  await openOwned(context, page, ["@o/team"]);
  const folder = treeRow(page, "src/generated/");
  const expanded = await folder.getAttribute("aria-expanded");
  const popover = page.locator(".gh-prism-owners:popover-open");
  await folder.hover();

  await shieldOf(page, "src/generated/").focus();

  await expect(popover).toHaveAttribute("aria-label", "Code owners of files in src/generated");
  const heading = page.getByRole("heading", { name: "Owned by o/team", exact: true });
  await expect(popover.getByRole("listitem").filter({ has: heading })).toContainText("schema.rs");
  // What copying the heading gives.
  expect(
    await popover.locator(heading).evaluate((element) => (element as HTMLElement).innerText),
  ).toBe("Owned by o/team");
  await expect(folder).toHaveAttribute("aria-expanded", expanded ?? "");

  await page.keyboard.press("Tab");
  await expect(popover.locator("a").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".gh-prism-owners")).toHaveCount(0);
  expect(
    await folder.evaluate((row) => (row.getRootNode() as ShadowRoot).activeElement === row),
  ).toBe(true);
});

test("a folder shield's two-owner heading copies as one spaced line", async ({ context, page }) => {
  await openOwned(context, page);
  const folder = treeRow(page, "src/generated/");
  await folder.hover();
  await shieldOf(page, "src/generated/").focus();

  const heading = page
    .locator(".gh-prism-owners:popover-open")
    .getByRole("heading", { name: "Owned by o/team, octocat", exact: true });
  expect(
    await heading.evaluate((element) => {
      const selection = getSelection();
      selection?.selectAllChildren(element);
      return selection?.toString();
    }),
  ).toBe("Owned by o/team, octocat");
});

test("a folder shield's popover too tall for either side of it pins without covering it", async ({
  context,
  page,
}) => {
  await openOwned(context, page, ["@o/team"]);
  const shield = shieldOf(page, "src/generated/");
  await treeRow(page, "src/generated/").hover();
  await expect.poll(() => opacityOf(shield)).toBe("1");
  const shieldBox = await shield.boundingBox();
  if (!shieldBox) throw new Error("no folder shield box");
  await page.setViewportSize({
    width: page.viewportSize()?.width ?? 1280,
    height: Math.ceil(shieldBox.y + shieldBox.height + 40),
  });
  await treeRow(page, "src/generated/").hover();
  await page.addStyleTag({ content: ".gh-prism-owners li { min-height: 2000px; }" });

  await shield.focus();

  const popover = page.locator(".gh-prism-owners:popover-open");
  await expect(popover).toHaveCount(1);
  await popover.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );
  const popoverBox = await popover.boundingBox();
  if (!popoverBox) throw new Error("no popover box");
  const shieldAfterResize = await shield.boundingBox();
  if (!shieldAfterResize) throw new Error("no folder shield box");
  expect(
    popoverBox.y + popoverBox.height <= shieldAfterResize.y ||
      popoverBox.y >= shieldAfterResize.y + shieldAfterResize.height,
  ).toBe(true);
});

test("a code owner reviewer's shield opens their files, closing as the pointer leaves or on Escape", async ({
  context,
  page,
}) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await serve(
    context,
    "https://github.com/o/r/pull/1",
    `<!doctype html>${readFixture("conversation-page.html")}`,
  );
  await context.route("https://github.com/o/r/pull/1/page_data/codeowners", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: readFixture("codeowners-sandbox.json"),
    }),
  );
  await page.goto("https://github.com/o/r/pull/1");
  const shield = page.locator('[id="codeowner-excessive-dev/frontend"]');
  const popup = page.locator(".gh-prism-reviewer-files");

  await shield.hover();
  await expect(popup).toContainText("api/generated/client.ts");
  await expect(popup).toContainText("web/app.ts");

  await page.getByRole("link", { name: "frontend", exact: true }).hover();
  await expect(popup).toBeHidden();

  await shield.focus();
  await expect(popup).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
  expect(errors).toEqual([]);
});

test("a code owner reviewer's shield click opens their team's details", async ({
  context,
  page,
}) => {
  const hits = await routeMembers(context, "@excessive-dev/frontend", "team-members-sandbox.json");
  await serveSandboxConversation(context);
  await page.goto("https://github.com/o/r/pull/1");
  const shield = page.locator('[id="codeowner-excessive-dev/frontend"]');
  const card = page.locator(".gh-prism-reviewer-files");
  await shield.hover();
  await expect(card).toContainText("Click the shield for details");

  await shield.click();

  const dialog = page.getByRole("dialog", { name: "excessive-dev/frontend" });
  await expect(dialog).toContainText("api/generated/client.ts");
  await expect(dialog.getByRole("link", { name: "sandbox-user", exact: true })).toBeVisible();
  expect(await dialog.evaluate((element) => element.matches(":modal"))).toBe(true);
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  expect(hits.count).toBe(1);
  await page.mouse.move(1, 1);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(shield).toBeFocused();
});

test("a code-owning comment author's shield lists their files on hover and opens a modal on click", async ({
  context,
  page,
}) => {
  await routeMembers(context, "@excessive-dev/frontend", "team-members-sandbox.json");
  await serve(
    context,
    "https://github.com/o/r/pull/1",
    `<!doctype html>${readFixture("conversation-page.html")}${readFixture("conversation-comments.html")}`,
  );
  await routeSandboxOwnership(context);
  await page.goto("https://github.com/o/r/pull/1");

  await expectCommentShieldOpensFiles(page, { filterActions: 1 });
});

for (const { name, url, body, fixture, threadParent, ready, filterActions } of [
  {
    name: "the new",
    url: PR_URL,
    body: PR_BODY,
    fixture: "files-page-comments.html",
    threadParent: '[data-testid="diff-content"]',
    ready: async (page: Page) => {
      // The sections' load lays the diffs out anew, sliding the shield out from under the pointer.
      await expect(page.locator(".gh-prism-section").first()).toBeVisible();
      await revealSettled(page);
    },
    filterActions: 1,
  },
  {
    name: "the classic",
    url: CLASSIC_URL,
    body: CLASSIC_BODY,
    fixture: "classic-files-page-comments.html",
    threadParent: "#files",
    ready: async (page: Page) => {
      // gh-prism's classic notice opens modal on load; its backdrop's corner closes it.
      await expect(page.locator("dialog:modal")).toHaveCount(1);
      await page.mouse.click(4, 4);
      await expect(page.locator("dialog:modal")).toHaveCount(0);
    },
    filterActions: 0,
  },
] as const) {
  test(`a code-owning review comment author's shield on ${name} Files changed page lists their files on hover and opens a modal on click`, async ({
    context,
    page,
  }) => {
    await routeMembers(context, "@excessive-dev/frontend", "team-members-sandbox.json");
    await serve(context, url, body);
    await routeSandboxOwnership(context);
    await page.goto(url);
    await ready(page);
    // GitHub mounts a review thread after load.
    await page.evaluate(
      ([selector, html]) => document.querySelector(selector)?.insertAdjacentHTML("beforeend", html),
      [threadParent, readFixture(fixture)] as const,
    );

    await expectCommentShieldOpensFiles(page, { filterActions });
  });
}

test("a scrolled code owner reviewer's card keeps its hint flush with its bottom", async ({
  context,
  page,
}) => {
  await serveSandboxConversation(context);
  await page.goto("https://github.com/o/r/pull/1");
  await page.addStyleTag({ content: ".gh-prism-reviewer-files { max-height: 80px !important; }" });
  const card = page.locator(".gh-prism-reviewer-files");
  await page.locator('[id="codeowner-excessive-dev/frontend"]').hover();
  await expect(card).toBeVisible();

  expect(await hintFooterGapMidway(card)).toBeLessThanOrEqual(0.5);
  await expect(card.locator(".gh-prism-owners-hint")).toBeVisible();
});

test("a Scroll down click pages a code owner reviewer's card and keeps it open", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName === "firefox", SCROLL_TIMELINE_LIMIT);
  await serveSandboxConversation(context);
  await page.goto("https://github.com/o/r/pull/1");
  await page.addStyleTag({ content: ".gh-prism-reviewer-files { max-height: 160px !important; }" });
  const card = page.locator(".gh-prism-reviewer-files");
  await page.locator('[id="codeowner-excessive-dev/frontend"]').hover();
  await expect(card).toBeVisible();
  const list = card.locator(".gh-prism-scroll-cue-list");
  const lastRowInView = await list.evaluate((element) => {
    const bottom = element.getBoundingClientRect().bottom;
    const rows = [...element.querySelectorAll("li")];
    return rows.findLastIndex((row) => row.getBoundingClientRect().top < bottom);
  });

  await card.getByRole("button", { name: "Scroll down" }).click();
  await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await scrollSettled(list);

  expect(
    await list.evaluate((element, index) => {
      const box = element.getBoundingClientRect();
      const row = element.querySelectorAll("li")[index]?.getBoundingClientRect();
      return !!row && row.bottom > box.top && row.top < box.bottom;
    }, lastRowInView),
  ).toBe(true);
  await expect(card).toBeVisible();
  await expect(page.locator("dialog")).toHaveCount(0);
});

const DEEP_OWNED_PATHS = [
  "server/src/main/java/dev/example/sandbox/owners/lookup/internal/service/svc/OwnerLookupService.java",
  "server/src/test/java/dev/example/sandbox/owners/lookup/internal/service/svc/OwnerLookupServiceTest.java",
  "server/src/unit/java/dev/example/sandbox/owners/lookup/internal/service/svc/OwnerLookupServiceUnitTest.java",
];

/** Serves the sandbox's PR #1 Conversation tab with its frontend team owning `DEEP_OWNED_PATHS`. */
const serveDeepOwnedConversation = async (context: BrowserContext) => {
  await serve(
    context,
    "https://github.com/o/r/pull/1",
    `<!doctype html>${readFixture("conversation-page.html")}`,
  );
  await routeCodeOwners(
    context,
    Object.fromEntries(DEEP_OWNED_PATHS.map((path) => [path, ["@excessive-dev/frontend"]])),
  );
};

test("a code owner's long folder paths break only after a slash, in a wider card", async ({
  context,
  page,
}) => {
  await serveDeepOwnedConversation(context);
  await page.goto("https://github.com/o/r/pull/1");
  const card = page.locator(".gh-prism-reviewer-files");

  await page.locator('[id="codeowner-excessive-dev/frontend"]').hover();
  await expect(card).toBeVisible();
  await card.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );

  const { boxSizing, width } = await card.evaluate((element) => ({
    boxSizing: getComputedStyle(element).boxSizing,
    width: element.getBoundingClientRect().width,
  }));
  expect(boxSizing).toBe("border-box");
  expect(width).toBeGreaterThan(360);
  expect(width).toBeLessThanOrEqual(440);
  await expect(card.locator("ul > li > div").first()).toHaveText("server/src/");
  const linesPerTextNode = await card.locator("li > div:has(+ ul)").evaluateAll((labels) =>
    labels
      .flatMap((label) => [...label.childNodes])
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getClientRects().length;
      }),
  );
  expect(linesPerTextNode.length).toBeGreaterThan(0);
  expect(linesPerTextNode.every((lines) => lines === 1)).toBe(true);
  const labelHeights = await card
    .locator("li > div:has(+ ul)")
    .evaluateAll((labels) => labels.map((label) => label.getBoundingClientRect().height));
  expect(Math.max(...labelHeights)).toBeGreaterThan(Math.min(...labelHeights) * 1.5);
});

test("a code owner's files sit indented below their folder after another sheet mounts", async ({
  context,
  page,
}) => {
  await serveSandboxConversation(context);
  await page.goto("https://github.com/o/r/pull/1");
  const card = page.locator(".gh-prism-reviewer-files");

  await page.locator('[id="codeowner-excessive-dev/frontend"]').hover();
  await expect(card).toBeVisible();
  // Stands in for a later-mounted gh-prism sheet's copy of the shorthand resets, which beats an
  // earlier sheet's longhands.
  await page.addStyleTag({ content: ".tw\\:p-0 { padding: 0; } .tw\\:m-0 { margin: 0; }" });
  await card.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );

  const folder = await card.getByText("api/generated/", { exact: true }).boundingBox();
  const file = await card.getByText("client.ts", { exact: true }).boundingBox();
  expect((file?.x ?? 0) - (folder?.x ?? 0)).toBeGreaterThan(15);
  expect(
    toHundredths((file?.y ?? 0) - ((folder?.y ?? 0) + (folder?.height ?? 0))),
  ).toBeGreaterThanOrEqual(4);
});

test("a code owner's files card stays inside a narrow viewport", async ({ context, page }) => {
  await serveDeepOwnedConversation(context);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("https://github.com/o/r/pull/1");
  const card = page.locator(".gh-prism-reviewer-files");

  await page.locator('[id="codeowner-excessive-dev/frontend"]').hover();
  await expect(card).toBeVisible();
  await card.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );

  const { left, right, innerWidth } = await card.evaluate((element) => ({
    ...element.getBoundingClientRect().toJSON(),
    innerWidth: window.innerWidth,
  }));
  expect(left).toBeGreaterThanOrEqual(8);
  expect(right).toBeLessThanOrEqual(innerWidth - 8);
});

/** Serves the code-owners sandbox's PR #1 Conversation tab at `o/r#1`, with its code owners. */
const serveSandboxConversation = async (context: BrowserContext) => {
  await serve(
    context,
    "https://github.com/o/r/pull/1",
    `<!doctype html>${readFixture("conversation-page.html")}`,
  );
  await context.route("https://github.com/o/r/pull/1/page_data/codeowners", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: readFixture("codeowners-sandbox.json"),
    }),
  );
};
const routeSandboxOwnership = async (context: BrowserContext) => {
  for (const [path, fixture] of [
    ["codeowners", "codeowners-sandbox.json"],
    ["review_requests", "review-requests-sandbox.json"],
  ] as const)
    await context.route(`https://github.com/o/r/pull/1/page_data/${path}`, (route) =>
      route.fulfill({ contentType: "application/json", body: readFixture(fixture) }),
    );
};
/** Hovers the first comment shield, checks its popup, then clicks it open as a modal. */
const expectCommentShieldOpensFiles = async (
  page: Page,
  { filterActions }: { filterActions: 0 | 1 },
) => {
  const shield = page.locator(".gh-prism-comment-shield").first();
  const popup = page.locator(".gh-prism-reviewer-files");

  await shield.hover();
  await expect(popup).toContainText("web/app.ts");
  await expect(popup.getByText("Show only their files")).toHaveCount(filterActions);

  await shield.click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("web/app.ts");
  expect(await dialog.evaluate((element) => element.matches(":modal"))).toBe(true);
};
/** Replaces the classic Reviewers list with a copy, as GitHub's `reviewers_updated` does. */
const replaceReviewers = (page: Page) =>
  page
    .locator('form[id^="pull-request-reviewers-form-"]')
    .evaluate((form) => form.replaceWith(form.cloneNode(true)));

for (const { how, open, leave } of [
  {
    how: "hovered card closes once the pointer moves on",
    open: (shield: Locator) => shield.hover(),
    leave: (page: Page) => page.mouse.move(1, 1),
  },
  {
    how: "focused card closes",
    open: (shield: Locator) => shield.focus(),
    leave: async () => {},
  },
]) {
  test(`a code owner reviewer's ${how} after GitHub replaces the Reviewers list`, async ({
    context,
    page,
  }) => {
    await serveSandboxConversation(context);
    await page.goto("https://github.com/o/r/pull/1");
    const shield = page.locator('[id="codeowner-excessive-dev/frontend"]');
    const popup = page.locator(".gh-prism-reviewer-files");
    await expect(async () => {
      await shield.blur();
      await open(shield);
      await expect(popup).toBeVisible({ timeout: 1000 });
    }).toPass();

    await replaceReviewers(page);
    await leave(page);

    await expect(popup).toHaveCount(0);
  });
}

const NODE_PR = "https://github.com/nodejs/node/pull/67056";
const NODE_CRYPTO_FILES = [
  "crypto_context.cc",
  "crypto_context.h",
  "crypto_hash.cc",
  "crypto_rsa.cc",
  "crypto_tls.cc",
  "crypto_util.cc",
];

/**
 * Serves nodejs/node#67056's Conversation tab with `edit` applied to its markup, and its code
 * owners and review_requests, the latter with `editRequests` applied.
 */
const serveNodeConversation = async (
  context: BrowserContext,
  editRequests: (body: {
    pendingReviewRequests: Record<string, unknown>[];
    completedReviews: Record<string, unknown>[];
  }) => void,
  edit: (html: string) => string = (html) => html,
) => {
  await serve(context, NODE_PR, `<!doctype html>${edit(readFixture("conversation-node.html"))}`);
  await context.route(`${NODE_PR}/page_data/codeowners`, (route) =>
    route.fulfill({ contentType: "application/json", body: readFixture("codeowners-node.json") }),
  );
  const requests = JSON.parse(readFixture("review-requests-node.json"));
  editRequests(requests);
  await context.route(`${NODE_PR}/page_data/review_requests`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(requests) }),
  );
};
const cryptoTeam = { displayLogin: "nodejs/crypto", name: "crypto", reviewerType: "Team" };

test("a code owner who reviewed for a team keeps a shield that opens their team's files", async ({
  context,
  page,
}) => {
  await serveNodeConversation(context, ({ completedReviews: [pimterry] }) => {
    Object.assign(pimterry ?? {}, { onBehalfOfTeams: [cryptoTeam] });
  });
  await page.goto(NODE_PR);
  const shield = page.locator('button[data-gh-prism-owner="@pimterry"]');
  const popup = page.locator(".gh-prism-reviewer-files");

  await expect(shield).toHaveAccessibleName("pimterry is a code owner through nodejs/crypto");
  await shield.hover();

  const through = popup.locator("p", { hasText: "Through" });
  // What copying the line gives.
  await expect
    .poll(() => through.evaluate((element) => (element as HTMLElement).innerText))
    .toBe("Through nodejs/crypto");
  await expect(popup.locator("ul > li > div").first()).toHaveText("src/crypto/");
  expect((await popup.locator("li li").allTextContents()).sort()).toEqual(NODE_CRYPTO_FILES);
  await expect(popup.getByRole("link", { name: "nodejs/crypto", exact: true })).toHaveAttribute(
    "href",
    "https://github.com/orgs/nodejs/teams/crypto",
  );
});

test("gh-prism's shield for a code owner who reviewed for a team opens their details", async ({
  context,
  page,
}) => {
  await serveNodeConversation(context, ({ completedReviews: [pimterry] }) => {
    Object.assign(pimterry ?? {}, { onBehalfOfTeams: [cryptoTeam] });
  });
  await page.goto(NODE_PR);
  const shield = page.locator('button[data-gh-prism-owner="@pimterry"]');
  await shield.hover();
  await expect(page.locator(".gh-prism-reviewer-files")).toContainText(
    "Click the shield for details",
  );

  await shield.click();

  const dialog = page.getByRole("dialog", { name: "pimterry" });
  await expect(dialog).toContainText("Through nodejs/crypto");
  await expect(dialog).toContainText("GitHub doesn't show you this team's members.");
});

test("Tab from a code owner reviewer's shield reaches their card's team link, and Escape returns to the shield", async ({
  context,
  page,
}) => {
  await serveNodeConversation(context, ({ completedReviews: [pimterry] }) => {
    Object.assign(pimterry ?? {}, { onBehalfOfTeams: [cryptoTeam] });
  });
  await page.goto(NODE_PR);
  const shield = page.locator('button[data-gh-prism-owner="@pimterry"]');
  const popup = page.locator(".gh-prism-reviewer-files");
  await expect(async () => {
    await shield.blur();
    await shield.focus();
    await expect(popup).toBeVisible({ timeout: 1000 });
  }).toPass();

  await page.keyboard.press("Tab");

  await expect(popup.getByRole("link", { name: "nodejs/crypto", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(popup).toHaveCount(0);
  await expect(shield).toBeFocused();
});

const securityTeam = {
  displayLogin: "nodejs/security-wg",
  name: "security-wg",
  reviewerType: "Team",
};

/** Serves nodejs/node#67056 with pimterry reviewing for nodejs/crypto and nodejs/security-wg. */
const serveTwoTeamReviewer = (context: BrowserContext) =>
  serveNodeConversation(context, ({ completedReviews: [pimterry] }) => {
    Object.assign(pimterry ?? {}, { onBehalfOfTeams: [cryptoTeam, securityTeam] });
  });

test("a code owner through two teams counts them, listing them above their card while the pointer moves in", async ({
  context,
  page,
}) => {
  await serveTwoTeamReviewer(context);
  await page.goto(NODE_PR);
  const popup = page.locator(".gh-prism-reviewer-files");
  await page.locator('button[data-gh-prism-owner="@pimterry"]').hover();

  await expect(popup.locator("p", { hasText: "Through" })).toHaveText("Through 2 teams");
  const teams = popup.getByRole("button", { name: "2 teams" });
  await teams.hover();
  const list = page.locator(".gh-prism-owner-teams-list:popover-open");
  await expect(list).toBeVisible();
  await expect(teams).toHaveAttribute("aria-expanded", "true");
  const link = list.getByRole("link", { name: "nodejs/security-wg", exact: true });
  // Drawn above the card: the list's own link is what the pointer finds at its centre.
  expect(
    await link.evaluate((element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    }),
  ).toBe(true);

  await link.hover();
  await page.waitForTimeout(400);

  await expect(popup).toBeVisible();
  await expect(list).toBeVisible();
});

test("a code owner details dialog's teams list closes on Escape, leaving the dialog open", async ({
  context,
  page,
}) => {
  await serveTwoTeamReviewer(context);
  await page.goto(NODE_PR);
  const shield = page.locator('button[data-gh-prism-owner="@pimterry"]');
  await shield.hover();
  await shield.click();
  const dialog = page.getByRole("dialog", { name: "pimterry" });
  const teams = dialog.getByRole("button", { name: "2 teams" });

  await teams.click();
  const list = page.locator(".gh-prism-owner-teams-list:popover-open");
  await expect(list.getByRole("link", { name: "nodejs/crypto", exact: true })).toBeVisible();
  await list.getByRole("link", { name: "nodejs/crypto", exact: true }).focus();
  await page.keyboard.press("Escape");

  await expect(list).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(teams).toBeFocused();
});

test("a user's code-owner shield lists their team's files when assigned on its behalf", async ({
  context,
  page,
}) => {
  await serveNodeConversation(
    context,
    ({ pendingReviewRequests: [jasnell] }) => {
      Object.assign(jasnell ?? {}, {
        delegatedFromTeam: cryptoTeam,
        isCodeOwner: true,
        isCodeOwnerFromDelegation: true,
      });
    },
    // GitHub's shield for a member nodejs/crypto's review assignment picked, as the code-owners
    // sandbox drew it, which a viewer outside nodejs never gets.
    (html) =>
      html.replace(
        "Awaiting requested review from jasnell</tool-tip>",
        'Awaiting requested review from jasnell</tool-tip><button name="button" type="button" id="assigned-codeowner-jasnell" class="mr-2 btn-link muted-icon" aria-labelledby="tooltip-assigned-codeowner-jasnell"><span class="reviewers-status-icon">⛨</span></button><tool-tip id="tooltip-assigned-codeowner-jasnell" for="assigned-codeowner-jasnell" popover="manual" data-direction="nw" data-type="label" class="sr-only position-absolute" aria-hidden="true" role="tooltip">jasnell is a code owner automatically assigned from nodejs/crypto</tool-tip>',
      ),
  );
  await page.goto(NODE_PR);
  const popup = page.locator(".gh-prism-reviewer-files");
  const tip = page.locator('tool-tip[for="assigned-codeowner-jasnell"]');
  // A closed popover is display: none anyway; open it as Primer's hover script, which the
  // fixture doesn't run, would.
  await tip.evaluate((el) => (el as HTMLElement).showPopover());
  await expect(tip).toHaveCSS("display", "none");

  await page.locator('[id="assigned-codeowner-jasnell"]').hover();

  await expect(popup).toContainText("Through nodejs/crypto");
  await expect(popup.locator("ul > li > div").first()).toHaveText("src/crypto/");
  expect((await popup.locator("li li").allTextContents()).sort()).toEqual(NODE_CRYPTO_FILES);
  await expect(page.locator("button[data-gh-prism-owner]")).toHaveCount(0);
});

/** Serves a Conversation whose frontend team owns `files` files, and focuses its shield. */
async function focusOwnerShield(context: BrowserContext, page: Page, files: number) {
  await serve(
    context,
    "https://github.com/o/r/pull/1",
    `<!doctype html>${readFixture("conversation-page.html")}`,
  );
  const ownershipByPath = Object.fromEntries(
    Array.from({ length: files }, (_, i) => [
      `web/components/file-${i}.ts`,
      { isOwnedByViewer: false, owners: ["@excessive-dev/frontend"] },
    ]),
  );
  await context.route("https://github.com/o/r/pull/1/page_data/codeowners", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ isEnabled: true, ownershipByPath }),
    }),
  );
  await page.goto("https://github.com/o/r/pull/1");
  const shield = page.locator('[id="codeowner-excessive-dev/frontend"]');

  // Refocus until the content script, which may attach after load, sees the focus.
  await expect(async () => {
    await shield.blur();
    await shield.focus();
    await expect(page.locator(".gh-prism-reviewer-files")).toBeVisible({ timeout: 1000 });
  }).toPass();
}

/** Serves a Conversation whose frontend team owns 24 files, and focuses into its card's list. */
async function tabIntoLongOwnerList(context: BrowserContext, page: Page): Promise<Locator> {
  await focusOwnerShield(context, page, 24);
  await page.keyboard.press("Tab");
  const list = page.locator(".gh-prism-reviewer-files .gh-prism-scroll-cue-list");
  await expect(list).toBeFocused();
  return list;
}

const scrolledToEnd = (list: Locator) =>
  list.evaluate((el) => el.scrollTop >= el.scrollHeight - el.clientHeight - 1);

/** Waits until `list`'s scroll holds still for 100 ms. */
const scrollSettled = (list: Locator) =>
  list.evaluate(async (element) => {
    let previousScrollTop = -1;
    while (element.scrollTop !== previousScrollTop) {
      previousScrollTop = element.scrollTop;
      await new Promise((settle) => setTimeout(settle, 100));
    }
  });

test("Tab from a code owner's shield skips their short list for its filter action", async ({
  context,
  page,
}) => {
  await focusOwnerShield(context, page, 2);

  await page.keyboard.press("Tab");

  await expect(page.locator(".gh-prism-reviewer-files a.gh-prism-owner-filter")).toBeFocused();
});

test("Tab from a code owner's shield enters their long list, which scrolls by key to its end, then its filter action, then moves on through the sidebar", async ({
  context,
  page,
}) => {
  const list = await tabIntoLongOwnerList(context, page);

  await page.keyboard.press("ArrowDown");
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  // A key pressed mid-scroll can be lost, and Tab before the last frame lands on the Scroll down
  // arrow, which then hides and drops focus.
  await scrollSettled(list);
  await page.keyboard.press("End");
  await expect.poll(() => scrolledToEnd(list)).toBe(true);
  await scrollSettled(list);
  await page.keyboard.press("Tab");
  await expect(page.locator(".gh-prism-reviewer-files a.gh-prism-owner-filter")).toBeFocused();
  await page.keyboard.press("Tab");

  await expect(page.locator(".gh-prism-reviewer-files")).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        document.activeElement !== document.body &&
        !!document.activeElement?.closest("#partial-discussion-sidebar"),
    ),
  ).toBe(true);
});

test("Enter on a code owner card's Scroll down pages its list to the end, then hands focus to the list", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName === "firefox", SCROLL_TIMELINE_LIMIT);
  const list = await tabIntoLongOwnerList(context, page);
  const card = page.locator(".gh-prism-reviewer-files");
  const arrow = card.getByRole("button", { name: "Scroll down" });

  // Hidden until the card's first frame, the arrow is no Tab stop yet.
  await expect(arrow).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(arrow).toBeFocused();

  for (let presses = 0; presses < 20 && !(await scrolledToEnd(list)); presses++) {
    await page.keyboard.press("Enter");
    await scrollSettled(list);
  }

  expect(await scrolledToEnd(list)).toBe(true);
  await expect(card).toBeVisible();
  await expect(list).toBeFocused();
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(arrow).toBeHidden();
});

const CONVERSATION_FRAME_URL = "https://github.com/o/r/pull/1?gh-prism-panel=1";
// GitHub's policy, cut to what a routed page needs: connect-src for a content script's fetch,
// which Firefox holds to the page's policy, and no frame-ancestors to refuse the frame.
const CONVERSATION_CSP = "default-src 'none'; style-src 'unsafe-inline'; connect-src 'self'";

/** Serves the Files changed fixture and the panel's marked Conversation, framable. */
async function serveConversation(
  context: BrowserContext,
  conversation = `<main id="conversation">A pull request's Conversation <a href="${CLASSIC_URL}">Files</a></main>`,
): Promise<void> {
  await serve(context, PR_URL, PR_BODY);
  await context.route(
    (url) => url.href === CONVERSATION_FRAME_URL,
    (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: { "content-security-policy": CONVERSATION_CSP },
        body: `<!doctype html>${conversation}`,
      }),
  );
}

const conversationButton = (page: Page) =>
  page.getByRole("button", { name: "Conversation", exact: true });

/** The extension's session rules, read from its service worker. */
async function sessionRules(
  context: BrowserContext,
): Promise<Browser.declarativeNetRequest.Rule[]> {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  // e2e's tsconfig has no extension globals; the worker has `chrome`.
  return worker.evaluate(() =>
    (
      globalThis as unknown as {
        chrome: WxtBrowser;
      }
    ).chrome.declarativeNetRequest.getSessionRules(),
  );
}

// GitHub's toolbar row, which spaces its two groups apart, inside the diffComparisonViewer
// container whose content box swaps the regular tree toggle for the narrow layout's at 1012px.
const PR_TOOLBAR_BODY = PR_BODY.replace(
  '<section class="toolbar__ztHN6">',
  '<style>body { margin: 0; } .viewer-x { container: diffComparisonViewer / inline-size; padding-inline: 32px; } section[class*="toolbar__"], section [data-component="Stack"] { display: flex; align-items: center; gap: 8px; } section[class*="toolbar__"] { justify-content: space-between; } [class*="TreeToggle"] { height: 28px; } [class*="RegularTreeToggle"] { display: none; } @container diffComparisonViewer (width >= 1012px) { [class*="MobileTreeToggle"] { display: none; } [class*="RegularTreeToggle"] { display: flex; } }</style><div class="viewer-x"><section class="toolbar__ztHN6">',
).replace("</section>", "</section></div>");

const boxRight = (box: { x: number; width: number } | null) => (box ? box.x + box.width : NaN);
const boxBottom = (box: { y: number; height: number } | null) => (box ? box.y + box.height : NaN);

/**
 * Firefox reports box coordinates as float32, so a whole-pixel distance can come back a few
 * millionths of a pixel off, either side of zero; `+ 0` turns the `-0` that rounds to into `0`.
 */
const toHundredths = (px: number) => Math.round(px * 100) / 100 + 0;

for (const [width, layout] of [
  [1280, "regular"],
  [1000, "narrow"],
] as const) {
  test(`the tree toggle ends the toolbar docked right and follows the Conversation button docked left, in GitHub's ${layout} layout`, async ({
    context,
    page,
  }) => {
    await serve(context, PR_URL, PR_TOOLBAR_BODY);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(PR_URL);
    const toggle = page.locator(
      layout === "regular" ? '[class*="RegularTreeToggle"]' : '[class*="MobileTreeToggle"]',
    );
    const toolbar = page.locator('section[class*="toolbar__"]');
    const sideSwitch = page.getByRole("button", { name: "Move file tree to the left" });
    await expect(sideSwitch).toBeVisible();
    const toggleBox = await toggle.boundingBox();
    expect(boxRight(toggleBox)).toBeCloseTo(boxRight(await toolbar.boundingBox()), 0);
    expect(boxRight(await sideSwitch.boundingBox())).toBeLessThan(toggleBox?.x ?? NaN);

    await sideSwitch.click();
    await expect(page.locator("html")).toHaveAttribute("data-gh-prism-side", "left");
    await expect
      .poll(async () =>
        toHundredths(
          ((await toggle.boundingBox())?.x ?? NaN) -
            boxRight(await conversationButton(page).boundingBox()),
        ),
      )
      .toBe(8);
  });
}

test("the Conversation button opens an overlay framing the pull request's Conversation", async ({
  context,
  page,
}) => {
  await serveConversation(context);
  await page.goto(PR_URL);
  await expect(page.locator("html")).toHaveAttribute("data-gh-prism-side", "right");
  // Docked right, side.css reorders the toolbar's items; the button still leads the row.
  const leads = await conversationButton(page).evaluate((button) => {
    const toolbar = button.closest('section[class*="toolbar__"]');
    const lefts = [...(toolbar?.querySelectorAll("button") ?? [])]
      .filter((other) => other.getClientRects().length)
      .map((other) => other.getBoundingClientRect().left);
    return button.getBoundingClientRect().left === Math.min(...lefts);
  });
  expect(leads).toBe(true);

  await conversationButton(page).click();

  const panel = page.getByRole("complementary", { name: "Conversation" });
  await expect(panel).toBeVisible();
  await expect(conversationButton(page)).toHaveAttribute("aria-expanded", "true");
  const frame = page.frameLocator("#gh-prism-conversation iframe");
  await expect(frame.locator("#conversation")).toBeVisible();
  await expect(frame.locator(".gh-prism-conversation-button")).toHaveCount(0);
});

test("a tap GitHub rebuilds the toolbar under opens the Conversation panel and leaves it open", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName === "firefox", "only CDP sends a touch that lifts after the rebuild");
  await serveConversation(context);
  await page.goto(PR_URL);

  await tapAcrossRebuild(conversationButton(page));

  await expect(conversationButton(page)).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("complementary", { name: "Conversation" })).toBeVisible();
});

// GitHub's collapsed sticky header: a --base-size-48 row over a thin divider, with GitHub's
// universal border-box and the Primer tokens a routed page lacks.
const PR_STICKY_HEADER_BODY = PR_BODY.replace(
  '<section class="toolbar__ztHN6">',
  '<style>*, ::before, ::after { box-sizing: border-box; } :root { --base-size-48: 3rem; --borderWidth-thin: 0.0625rem; --borderColor-default: #d1d9e0; } .StickyHeaderSlotBar__x { position: fixed; inset: 0 0 auto; border-bottom: var(--borderWidth-thin) solid var(--borderColor-default); } .miniHeaderInner__x { height: var(--base-size-48); }</style><div class="StickyHeaderSlotBar__x"><div class="miniHeaderInner__x"></div></div><section class="toolbar__ztHN6">',
);

test("the Conversation panel's header divider continues GitHub's collapsed sticky header's", async ({
  context,
  page,
}) => {
  await serveConversation(context);
  await serve(context, PR_URL, PR_STICKY_HEADER_BODY);
  await page.goto(PR_URL);
  await expect(conversationButton(page)).toBeVisible();

  await page.keyboard.press("Shift+Backslash");

  const header = page.locator(".gh-prism-conversation-header");
  await expect(header).toBeVisible();
  expect(boxBottom(await header.boundingBox())).toBeCloseTo(
    boxBottom(await page.locator(".StickyHeaderSlotBar__x").boundingBox()),
    2,
  );
});

test("Escape inside the Conversation frame closes the overlay, handing focus back to its button", async ({
  context,
  page,
}) => {
  await serveConversation(context);
  await page.goto(PR_URL);

  await conversationButton(page).click();
  // The centre can land on the fixture's leaving "Files" link.
  await page
    .frameLocator("#gh-prism-conversation iframe")
    .locator("#conversation")
    .click({ position: { x: 4, y: 4 } });
  await page.keyboard.press("Escape");

  await expect(page.locator("#gh-prism-conversation")).toBeHidden();
  await expect(conversationButton(page)).toBeFocused();
});

test("Shift+\\ opens the Conversation panel and closes it, from the page and from inside its frame, while a text field types it", async ({
  context,
  page,
}) => {
  await serveConversation(context);
  await page.goto(PR_URL);
  const panel = page.locator("#gh-prism-conversation");
  const filter = page.getByRole("textbox", { name: /^Filter files/ });
  await expect(conversationButton(page).locator("kbd")).toBeVisible();
  await expectInside(conversationButton(page).locator("kbd"), conversationButton(page));
  expect(
    await conversationButton(page).evaluate(
      (button) => getComputedStyle(button, "::after").content,
    ),
  ).toContain("Shift+\\");

  await filter.press("Shift+Backslash");
  await expect(filter).toHaveValue("|");
  await expect(panel).toBeHidden();

  await filter.blur();
  await page.keyboard.press("Shift+Backslash");
  await expect(panel).toBeVisible();
  await expect(panel).toBeFocused();

  await page.keyboard.press("Shift+Backslash");
  await expect(panel).toBeHidden();
  await expect(conversationButton(page)).toBeFocused();

  await page.keyboard.press("Shift+Backslash");
  // The centre can land on the fixture's leaving "Files" link.
  await page
    .frameLocator("#gh-prism-conversation iframe")
    .locator("#conversation")
    .click({ position: { x: 4, y: 4 } });
  await page.keyboard.press("Shift+Backslash");
  await expect(panel).toBeHidden();
  await expect(conversationButton(page)).toBeFocused();
});

test("Shift+\\ moves focus into the Conversation panel and back to its button without a focus ring", async ({
  context,
  page,
}) => {
  await serveConversation(context);
  await page.goto(PR_URL);
  const panel = page.locator("#gh-prism-conversation");
  await expect(conversationButton(page)).toBeVisible();

  await page.keyboard.press("Shift+Backslash");
  await expect(panel).toBeFocused();
  expect(await panel.evaluate((aside) => getComputedStyle(aside).outlineStyle)).toBe("none");

  await page.keyboard.press("Shift+Backslash");
  await expect(conversationButton(page)).toBeFocused();
  expect(await conversationButton(page).evaluate((b) => b.matches(":focus-visible"))).toBe(false);
});

test("Shift+Tab rings the Conversation button", async ({ context, page }) => {
  await serveConversation(context);
  await page.goto(PR_URL);
  await expect(conversationButton(page)).toBeVisible();
  // From the control after it: Firefox keeps focus on the page's first control on Shift+Tab.
  await page.locator('[class*="MobileTreeToggle"]').focus();
  await page.keyboard.press("Shift+Tab");

  await expect(conversationButton(page)).toBeFocused();
  expect(await conversationButton(page).evaluate((b) => getComputedStyle(b).outlineStyle)).toBe(
    "solid",
  );
});

test("\\ leaves no focus ring on the tree toggle GitHub focuses", async ({ context, page }) => {
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);
  const button = page.locator('[class*="RegularTreeToggle"]');
  await expect(page.locator(".gh-prism-tree-key")).toBeVisible();
  // A routed page runs none of GitHub's scripts; GitHub focuses the toggle after its click.
  await button.evaluate((b) => b.addEventListener("click", () => setTimeout(() => b.focus())));

  await page.keyboard.press("Backslash");

  await expect(button).toBeFocused();
  expect(await button.evaluate((b) => b.matches(":focus-visible"))).toBe(false);
});

test("\\ presses GitHub's tree toggle, which shows it as a keycap, while a text field types it", async ({
  context,
  page,
}) => {
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);
  const toggle = page.locator('[class*="RegularTreeToggle"]');
  const filter = page.getByRole("textbox", { name: /^Filter files/ });
  const key = page.locator(".gh-prism-tree-key");
  await expect(key).toBeVisible();
  await expectInside(key, toggle);
  await expect(toggle).toHaveAttribute("aria-keyshortcuts", "\\");
  // A routed page runs none of GitHub's scripts, so the toggle's clicks are counted instead.
  await toggle.evaluate((button) => {
    button.addEventListener("click", () => {
      button.dataset.clicks = String(Number(button.dataset.clicks ?? 0) + 1);
    });
  });

  await filter.press("Backslash");
  await expect(filter).toHaveValue("\\");

  await filter.blur();
  await page.keyboard.press("Backslash");
  await expect(toggle).toHaveAttribute("data-clicks", "1");
  await expect(page.locator("html")).not.toHaveAttribute("data-gh-prism-glide");
  await page.keyboard.press("Backslash");
  await expect(toggle).toHaveAttribute("data-clicks", "2");

  const box = await key.boundingBox();
  if (!box) throw new Error("the tree key has no box");
  // A glide's view transition takes every pointer event until it ends.
  await expect(page.locator("html")).not.toHaveAttribute("data-gh-prism-glide");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(toggle).toHaveAttribute("data-clicks", "3");
});

test("a commit's tree toggle insets its icon from its start as far as the key from its end", async ({
  context,
  page,
}) => {
  // A commit's toggle is Primer's medium IconButton, which Primer leaves unpadded; only the small
  // one a pull request uses gets padding.
  await serve(
    context,
    COMMIT_URL,
    commitBodyWith(
      '<style>[aria-controls="diff_file_tree"] { padding: unset; } [aria-controls="diff_file_tree"] svg { width: 16px; height: 16px; }</style>',
    ),
  );
  await page.goto(COMMIT_URL);
  const toggle = page.locator('#diff-content-parent [data-testid="collapse-file-tree-button"]');
  const key = page.locator(".gh-prism-tree-key");
  await expect(key).toBeVisible();
  await expectInside(key, toggle);

  const [toggleBox, iconBox, keyBox] = await Promise.all([
    toggle.boundingBox(),
    toggle.locator("svg").boundingBox(),
    key.boundingBox(),
  ]);
  if (!toggleBox || !iconBox) throw new Error("the toggle or its icon has no box");
  expect(iconBox.x - toggleBox.x).toBeGreaterThanOrEqual(boxRight(toggleBox) - boxRight(keyBox));
});

async function expectInside(inner: Locator, outer: Locator): Promise<void> {
  const [a, b] = await Promise.all([inner.boundingBox(), outer.boundingBox()]);
  if (!a || !b) throw new Error("a box is missing");
  expect(a.x).toBeGreaterThanOrEqual(b.x);
  expect(a.y).toBeGreaterThanOrEqual(b.y);
  expect(a.x + a.width).toBeLessThanOrEqual(b.x + b.width);
  expect(a.y + a.height).toBeLessThanOrEqual(b.y + b.height);
}

test("a link in the Conversation frame that leaves the Conversation loads in the page", async ({
  context,
  page,
}) => {
  await serveConversation(context);
  await serve(context, CLASSIC_URL, CLASSIC_BODY);
  await page.goto(PR_URL);

  const frameUrls: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame !== page.mainFrame() && frame.url() !== "about:blank") frameUrls.push(frame.url());
  });

  await conversationButton(page).click();
  await page
    .frameLocator("#gh-prism-conversation iframe")
    .getByRole("link", { name: "Files" })
    .click();

  await expect(page).toHaveURL(CLASSIC_URL);
  expect(frameUrls).toEqual([CONVERSATION_FRAME_URL]);
});

test("a commit's page has no Conversation button", async ({ context, page }) => {
  await serve(context, COMMIT_URL, COMMIT_BODY);
  await page.goto(COMMIT_URL);

  await expect(page.locator(".gh-prism-side-switch")).toBeAttached();
  await expect(page.locator(".gh-prism-conversation-button")).toHaveCount(0);
  await expect(page.locator(".gh-prism-pr-owners")).toHaveCount(0);
});

const prOwnersButton = (page: Page) => page.locator(".gh-prism-pr-owners");
const prOwnersDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Code owners of this pull request" });

test("the code owners button follows the Conversation button and opens the whole PR's owners, handing focus back on Escape", async ({
  context,
  page,
}) => {
  await serveConversation(context);
  await routeCodeOwners(context);
  await page.goto(PR_URL);
  const button = prOwnersButton(page);
  await expect(button).toBeVisible();
  expect(
    await conversationButton(page).evaluate((b) =>
      b.nextElementSibling?.classList.contains("gh-prism-pr-owners"),
    ),
  ).toBe(true);
  const box = await button.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(24);
  expect(box?.height).toBeGreaterThanOrEqual(24);
  expect(
    Math.abs((box?.x ?? NaN) - boxRight(await conversationButton(page).boundingBox())),
  ).toBeLessThanOrEqual(12);

  await button.click();
  const dialog = prOwnersDialog(page);
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((d) => d.matches(":modal"))).toBe(true);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();
});

test("Shift+Tab rings the code owners button", async ({ context, page }) => {
  await serveConversation(context);
  await routeCodeOwners(context);
  await page.goto(PR_URL);
  await expect(prOwnersButton(page)).toBeVisible();
  await page.locator('[class*="MobileTreeToggle"]').focus();
  await page.keyboard.press("Shift+Tab");

  await expect(prOwnersButton(page)).toBeFocused();
  expect(await prOwnersButton(page).evaluate((b) => getComputedStyle(b).outlineStyle)).toBe(
    "solid",
  );
});

test("a failed code owners read shows no code owners button", async ({ context, page }) => {
  await serveConversation(context);
  await routeCodeOwners(context);
  await context.route("**/page_data/codeowners", (route) => route.fulfill({ status: 500 }));
  const handled = page.waitForEvent("console", (message) =>
    message.text().startsWith("gh-prism: couldn't read code owners"),
  );
  const reviewers = page.waitForResponse("**/page_data/review_requests");
  await page.goto(PR_URL);
  await Promise.all([handled, reviewers]);

  await expect(page.locator(".gh-prism-side-switch")).toBeAttached();
  await expect(conversationButton(page)).toBeVisible();
  await expect(prOwnersButton(page)).toHaveCount(0);
});

test("the Conversation tab's code owners button shares the Reviewers heading's row and opens the dialog, not GitHub's menu", async ({
  context,
  page,
}) => {
  await serve(
    context,
    "https://github.com/o/r/pull/1",
    `<!doctype html>${readFixture("conversation-page.html")}`,
  );
  await routeCodeOwners(context);
  await page.goto("https://github.com/o/r/pull/1");
  const button = prOwnersButton(page);
  await expect(button).toBeVisible();
  const heading = page.locator("#reviewers-select-menu summary.discussion-sidebar-heading");
  const [a, b] = await Promise.all([button.boundingBox(), heading.boundingBox()]);
  if (!a || !b) throw new Error("a box is missing");
  expect(a.y < b.y + b.height && b.y < a.y + a.height).toBe(true);

  await button.click();

  await expect(prOwnersDialog(page)).toBeVisible();
  await expect(page.locator("details#reviewers-select-menu")).not.toHaveAttribute("open");
});

// The PR overview's layout as measured on GitHub on 2026-11-08, since a routed fixture loads no
// GitHub sheet: a full-width 24px heading button, and rows ending in 16px icons 8px apart.
const OVERVIEW_BODY = `<!doctype html><style>
  section[data-overview-sidebar-item] { inline-size: 320px; padding-block-start: 12px; }
  h4[class*="disclosureHeading__"] { margin: 0; }
  [class*="disclosureHeader__"] { display: flex; justify-content: space-between; align-items: center; box-sizing: border-box; inline-size: calc(100% + 16px); block-size: 24px; margin: 0 -8px; padding: 0 8px; border: 0; }
  [class*="reviewerRow__"] { display: flex; align-items: center; padding-block: 4px; }
  [class*="indicators__"] { display: flex; align-items: center; gap: 8px; margin-inline-start: auto; }
  [class*="statusIcon__"] { box-sizing: border-box; inline-size: 16px; block-size: 16px; padding: 0; border: 0; }
</style>${readFixture("conversation-overview.html")}`;

test("the PR overview's code owners button sits on the Reviewers heading's row, centred on it and over the rows' shields, and takes the click", async ({
  context,
  page,
}) => {
  await serve(context, "https://github.com/o/r/pull/1", OVERVIEW_BODY);
  await routeCodeOwners(context);
  await page.goto("https://github.com/o/r/pull/1");
  const button = prOwnersButton(page);
  await expect(button).toBeVisible();

  const [own, heading, shield] = await Promise.all([
    button.boundingBox(),
    page.getByRole("button", { name: "Manage reviewers" }).boundingBox(),
    page.locator('[class*="indicators__"] > button').first().boundingBox(),
  ]);
  if (!own || !heading || !shield) throw new Error("a box is missing");
  expect(toHundredths(own.y + own.height / 2)).toBe(toHundredths(heading.y + heading.height / 2));
  expect(toHundredths(own.x + own.width / 2)).toBe(toHundredths(shield.x + shield.width / 2));

  await button.click();

  await expect(prOwnersDialog(page)).toBeVisible();
});

test("Escape and a click outside close the Conversation overlay, handing focus back to its button", async ({
  context,
  page,
}) => {
  await serveConversation(context);
  await page.goto(PR_URL);
  const panel = page.locator("#gh-prism-conversation");

  await conversationButton(page).click();
  await expect(panel).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(conversationButton(page)).toBeFocused();

  await conversationButton(page).click();
  await expect(panel).toBeVisible();
  await page.mouse.click(1200, 400);
  await expect(panel).toBeHidden();
  await expect(conversationButton(page)).toHaveAttribute("aria-expanded", "false");
});

test("the Conversation frame's rule is scoped to its tab and URL, and leaves with the page", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(
    browserName === "firefox",
    "Playwright's Firefox has no context.serviceWorkers(), so this test can't read gh-prism's session rules",
  );
  await serveConversation(context);
  await serve(context, COMMIT_URL, COMMIT_BODY);
  await page.goto(PR_URL);

  await conversationButton(page).click();
  // The frame loads only once its rule is in.
  await expect(
    page.frameLocator("#gh-prism-conversation iframe").locator("#conversation"),
  ).toBeVisible();

  const rules = await sessionRules(context);
  expect(rules).toHaveLength(1);
  const [rule] = rules;
  expect(rule?.condition.tabIds).toHaveLength(1);
  expect(rule?.condition.resourceTypes).toEqual(["sub_frame"]);
  expect(rule?.condition.urlFilter).toBe(`|${CONVERSATION_FRAME_URL}|`);
  const policy = rule?.action.responseHeaders?.find(
    (header) => header.header === "content-security-policy",
  )?.value;
  expect(policy).toBe(CONVERSATION_CSP);

  await page.goto(COMMIT_URL);

  await expect.poll(async () => (await sessionRules(context)).length).toBe(0);
});

test("a Conversation that won't load says so and links to its tab", async ({ context, page }) => {
  // Only Files changed is served, so the catch-all answers the Conversation's HEAD with a 404.
  await serve(context, PR_URL, PR_BODY);
  await page.goto(PR_URL);

  await conversationButton(page).click();

  await expect(
    page.locator("#gh-prism-conversation").getByRole("link", { name: "Open the Conversation tab" }),
  ).toHaveAttribute("href", "https://github.com/o/r/pull/1");
  await expect(page.locator("#gh-prism-conversation iframe")).toHaveCount(0);
});

test("under reduced motion the Conversation overlay opens without moving", async ({
  context,
  page,
}) => {
  await serveConversation(context);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(PR_URL);

  await conversationButton(page).click();

  const panel = page.locator("#gh-prism-conversation");
  await expect(panel).toBeVisible();
  expect(await panel.evaluate((el) => el.getAnimations().length)).toBe(0);
});

// The Files changed fixture inside GitHub's flex row and diffComparisonViewer container, with the
// tree at a fixed width, for a test that reads where the panel, tree, and diffs sit.
const PR_LAYOUT_BODY = `${PR_BODY.replace(
  '<div id="pr-file-tree">',
  '<style>.prc-PageLayout-PageLayoutContent-x { display: flex; align-items: flex-start; container: diffComparisonViewer / inline-size; } .prc-PageLayout-PaneWrapper-x { flex: none; width: 300px; } .prc-PageLayout-ContentWrapper-x { flex: 1; min-width: 0; }</style><div class="prc-PageLayout-PageLayoutContent-x"><div class="prc-PageLayout-PaneWrapper-x"><div id="pr-file-tree">',
).replace(
  '<div data-testid="diff-content">',
  '</div><div class="prc-PageLayout-ContentWrapper-x"><div data-testid="diff-content">',
)}</div></div>`;

/** Serves the laid-out Files changed fixture and the panel's marked Conversation, framable. */
async function serveLaidOutConversation(context: BrowserContext): Promise<void> {
  await serveConversation(context);
  // Routed after serveConversation's copy, so this one answers.
  await serve(context, PR_URL, PR_LAYOUT_BODY);
}

const pinControl = (page: Page) =>
  page.locator("#gh-prism-conversation").getByRole("button", { name: "Pin Conversation" });

/** The panel's, tree's, and diffs' left and right edges. */
const columns = (page: Page) =>
  page.evaluate(() => {
    const edges = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element?.getClientRects().length) return null;
      const { left, right } = element.getBoundingClientRect();
      return { left: Math.round(left), right: Math.round(right) };
    };
    return {
      panel: edges("#gh-prism-conversation"),
      pane: edges('[class*="PageLayout-PaneWrapper"]'),
      diffs: edges('[data-testid="diff-content"]'),
    };
  });

/** Opens the panel and pins it, once the frame has loaded. */
async function openPinned(page: Page): Promise<void> {
  await conversationButton(page).click();
  await expect(
    page.frameLocator("#gh-prism-conversation iframe").locator("#conversation"),
  ).toBeVisible();
  await pinControl(page).click();
  await expect(page.locator("html")).toHaveAttribute("data-gh-prism-conversation", "pinned");
  // The page slides beside the panel; measure it where it settles.
  await page
    .locator("html")
    .evaluate((html) => Promise.allSettled(html.getAnimations().map((slide) => slide.finished)));
}

test("the widest pinned Conversation panel leaves GitHub its docked layout", async ({
  context,
  page,
}) => {
  await serveConversation(context);
  // Routed after serveConversation's copy, so this one answers.
  await serve(context, PR_URL, PR_TOOLBAR_BODY);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(PR_URL);
  await openPinned(page);

  const edge = await page.getByRole("separator", { name: "Resize Conversation" }).boundingBox();
  if (!edge) throw new Error("no separator box");
  await page.mouse.move(edge.x + edge.width / 2, edge.y + 200);
  await page.mouse.down();
  await page.mouse.move(1500, edge.y + 200, { steps: 4 });
  await page.mouse.up();

  await expect(page.locator("#gh-prism-conversation")).toHaveCSS("width", "524px");
  await expect(page.locator('[class*="RegularTreeToggle"]')).toBeVisible();
});

// GitHub's right-hand panel, mounted 0px wide while closed, as Merge status's wrapper is.
const PR_RIGHT_PANEL_BODY = `${PR_TOOLBAR_BODY}<div id="diff-comparison-viewer-container"><div class="prc-PageLayout-SidebarWrapper-e2e" style="width: 0"></div></div>`;

test("a pinned Conversation panel gives way to GitHub's right-hand panel, and pins again once it closes", async ({
  context,
  page,
}) => {
  await serveConversation(context);
  // Routed after serveConversation's copy, so this one answers.
  await serve(context, PR_URL, PR_RIGHT_PANEL_BODY);
  await page.setViewportSize({ width: 1880, height: 900 });
  await page.goto(PR_URL);
  await openPinned(page);
  const html = page.locator("html");
  const pinnedWidth = () =>
    html.evaluate((root) => root.style.getPropertyValue("--gh-prism-conversation-width"));
  const width = await pinnedWidth();
  const rightPanel = page.locator('[class*="PageLayout-SidebarWrapper"]');

  await rightPanel.evaluate((panel) => ((panel as HTMLElement).style.width = "583px"));

  await expect(html).not.toHaveAttribute("data-gh-prism-conversation", "pinned");
  await expect(page.getByRole("complementary", { name: "Conversation" })).toBeVisible();
  await expect(pinControl(page)).toBeHidden();

  await rightPanel.evaluate((panel) => ((panel as HTMLElement).style.width = "0px"));

  await expect(html).toHaveAttribute("data-gh-prism-conversation", "pinned");
  expect(await pinnedWidth()).toBe(width);
});

test("a pinned Conversation panel pushes the tree and diffs over, whichever side the tree docks on", async ({
  context,
  page,
}) => {
  await serveLaidOutConversation(context);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(PR_URL);

  await openPinned(page);
  await expect(pinControl(page)).toHaveAttribute("aria-pressed", "true");

  const right = await columns(page);
  expect(right.panel?.left).toBe(0);
  expect(right.diffs?.left).toBeGreaterThanOrEqual(right.panel?.right ?? Infinity);
  expect(right.pane?.left).toBeGreaterThanOrEqual(right.diffs?.right ?? Infinity);

  await page.getByRole("button", { name: "Move file tree to the left" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-gh-prism-side", "left");
  await expect
    .poll(async () => (await columns(page)).pane?.left)
    .toBeLessThan(right.diffs?.right ?? 0);
  const left = await columns(page);
  expect(left.panel?.left).toBe(0);
  expect(left.pane?.left).toBeGreaterThanOrEqual(left.panel?.right ?? Infinity);
  expect(left.diffs?.left).toBeGreaterThanOrEqual(left.pane?.right ?? Infinity);

  // A routed fixture runs no GitHub script, so the tree collapses as GitHub's toggle leaves it.
  await page
    .locator('[class*="PageLayout-PaneWrapper"]')
    .evaluate((pane) => pane.setAttribute("hidden", ""));
  const collapsed = await columns(page);
  expect(collapsed.pane).toBeNull();
  expect(collapsed.panel?.left).toBe(0);
  expect(collapsed.diffs?.left).toBeGreaterThanOrEqual(collapsed.panel?.right ?? Infinity);
});

test("a pinned Conversation panel resizes from its edge by mouse and keyboard, and keeps its width and pin after a reload", async ({
  context,
  page,
}) => {
  await serveLaidOutConversation(context);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(PR_URL);
  const panel = page.locator("#gh-prism-conversation");
  const separator = page.getByRole("separator", { name: "Resize Conversation" });

  await openPinned(page);
  await expect(panel).toHaveCSS("width", "524px");
  const edge = await separator.boundingBox();
  if (!edge) throw new Error("no separator box");
  const x = edge.x + edge.width / 2;
  const y = edge.y + 200;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 40, y, { steps: 4 });
  await page.mouse.up();
  await expect(panel).toHaveCSS("width", "484px");
  expect((await columns(page)).pane?.left).toBeGreaterThanOrEqual(484);

  await separator.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(panel).toHaveCSS("width", "481px");

  // The pin and width save asynchronously; reload until a load reads them back.
  await expect(async () => {
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-gh-prism-conversation", "pinned", {
      timeout: 5000,
    });
    await expect(panel).toHaveCSS("width", "481px", { timeout: 5000 });
  }).toPass({ timeout: 20_000 });
  await expect(panel).not.toBeFocused();
});

test("an unpinned Conversation panel resizes from its edge by mouse and keyboard, staying open, and keeps its width after a reload", async ({
  context,
  page,
}) => {
  await serveLaidOutConversation(context);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(PR_URL);
  const panel = page.locator("#gh-prism-conversation");
  const separator = page.getByRole("separator", { name: "Resize Conversation" });

  await conversationButton(page).click();
  await expect(panel).toHaveCSS("width", "560px");
  // The overlay slides in; measure its edge where it settles.
  await panel.evaluate((aside) =>
    Promise.allSettled(aside.getAnimations().map((slide) => slide.finished)),
  );
  const edge = await separator.boundingBox();
  if (!edge) throw new Error("no separator box");
  const x = edge.x + edge.width / 2;
  const y = edge.y + 200;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 240, y, { steps: 4 });
  await page.mouse.up();
  await expect(panel).toHaveCSS("width", "800px");
  await expect(panel).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("data-gh-prism-conversation");

  await separator.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(panel).toHaveCSS("width", "797px");
  await expect(panel).toBeVisible();

  // The width saves asynchronously; reload until a load reads it back.
  await expect(async () => {
    await page.reload();
    await conversationButton(page).click();
    await expect(panel).toHaveCSS("width", "797px", { timeout: 5000 });
  }).toPass({ timeout: 20_000 });
});

test("a GitHub dialog opened beside a pinned Conversation panel keeps the page's width", async ({
  context,
  page,
}) => {
  await serveLaidOutConversation(context);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(PR_URL);
  await openPinned(page);
  const before = await columns(page);

  // What Primer's Dialog does on open: it reads the page's padding as a scrollbar to replace.
  await page.evaluate(() => {
    const gutter = window.innerWidth - document.body.clientWidth;
    document.body.style.setProperty("--prc-dialog-scrollgutter", `${gutter}px`);
    document.body.style.paddingRight = "var(--prc-dialog-scrollgutter)";
  });

  expect(await columns(page)).toEqual(before);
});

// GitHub's toolbar row with the tree and right-hand panel closed: GitHub's rule widens it to the
// window, out past its parent's padding to both edges.
const PR_WINDOW_WIDE_TOOLBAR_BODY = PR_TOOLBAR_BODY.replace(
  '<section class="toolbar__ztHN6">',
  '<style>.updatedHeaderToolbar__x { box-sizing: border-box; --container-padding: 32px; } .updatedHeaderToolbar__x[data-file-tree-expanded="false"][data-side-panel-open="false"] { width: 100vw; margin-inline: calc(var(--container-padding) * -1); padding-inline: var(--container-padding); }</style><section class="toolbar__ztHN6 updatedHeaderToolbar__x" data-file-tree-expanded="false" data-side-panel-open="false">',
);

test("a pinned Conversation panel keeps GitHub's window-wide toolbar on the page while the tree is closed", async ({
  context,
  page,
}) => {
  await serveConversation(context);
  // Routed after serveConversation's copy, so this one answers.
  await serve(context, PR_URL, PR_WINDOW_WIDE_TOOLBAR_BODY);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(PR_URL);

  await openPinned(page);

  const panel = await page.locator("#gh-prism-conversation").boundingBox();
  const toolbar = await page.locator('section[class*="toolbar__"]').boundingBox();
  const pageWidth = await page.evaluate(() => document.documentElement.clientWidth);
  expect(toHundredths(toolbar?.x ?? NaN)).toBe(toHundredths(boxRight(panel)));
  expect(toHundredths(boxRight(toolbar))).toBe(pageWidth);
});

test("the header counter's hidden tooltips never widen the page, closed or pinned", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(
    browserName === "firefox",
    "Playwright's Firefox has no context.serviceWorkers(), so this test can't seed the intent cache",
  );
  await serveLaidOutConversation(context);
  // A landed intent mounts the counter; the page's pin finds it in the cache, with no fetch.
  const [base, head] = ["a".repeat(40), "b".repeat(40)];
  const embedded = {
    payload: {
      pullRequestsLayoutRoute: {
        pullRequest: { number: 1, headSha: head },
        repository: { ownerLogin: "o", name: "r" },
      },
      pullRequestsChangesRoute: { diffContents: [{ oldCommitOid: base }] },
    },
  };
  await serve(
    context,
    PR_URL,
    PR_LAYOUT_BODY.replace(
      "<!doctype html>",
      `<!doctype html><script type="application/json" data-target="react-app.embeddedData">${JSON.stringify(embedded)}</script>`,
    ),
  );
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  // Under the build's rules fingerprint, as the content script reads it; an entry needs no index.
  await worker.evaluate(
    (key) =>
      (globalThis as unknown as { chrome: WxtBrowser }).chrome.storage.local.set({
        [`intent.v2:${key}`]: {
          placements: [
            ["README.md", { kind: "whole", section: "docs" }],
            ["src/lib.rs", { kind: "whole", section: "implementation" }],
          ],
          lines: [
            ["README.md", { added: 3, removed: 1 }],
            ["src/lib.rs", { added: 12, removed: 4 }],
          ],
          commentLines: [],
        },
      }),
    `${intentRulesFingerprint()}:${base}...${head}`,
  );
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(PR_URL);
  const counter = page.locator(".gh-prism-diffstat");
  await expect(counter).toBeVisible();
  // Puts the counter at the window's right edge, where GitHub's header leaves it.
  await counter.evaluate((element) => {
    Object.assign((element as HTMLElement).style, {
      position: "absolute",
      right: "40px",
      top: "0",
    });
  });
  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );

  expect(await overflow()).toBeLessThanOrEqual(0);
  await openPinned(page);
  expect(await overflow()).toBeLessThanOrEqual(0);
});

/**
 * Wraps the page as GitHub does, in an isolated `[data-turbo-body]` with Primer's `--zIndex-sticky`
 * and `--zIndex-dropdown` on `:root`. The drawer, a fixed `role="dialog"`, stands in for anything
 * GitHub opens in its z-index 1000 portal root; the row stands in for Files changed's sticky header
 * slot at `--zIndex-sticky + 2`. The row is fixed across the whole window top, so unlike GitHub's
 * sticky rows it also crosses a pinned column: deliberately stricter than GitHub. Returns whether
 * `elementFromPoint` hits the drawer at its point, and the panel at the row's.
 */
const openGitHubDrawer = (page: Page) =>
  page.evaluate(() => {
    const wrapper = document.createElement("div");
    wrapper.dataset.turboBody = "";
    wrapper.innerHTML = `<style>
        :root { --zIndex-sticky: 100; --zIndex-dropdown: 200; }
        [data-turbo-body] { isolation: isolate; }
      </style>
      <div id="sticky" style="position: fixed; inset: 0 0 auto; z-index: calc(var(--zIndex-sticky) + 2); height: 60px; background: gray"></div>
      <div id="__primerPortalRoot__" style="z-index: 1000; position: absolute; width: 100%">
        <div style="position: relative; z-index: 1">
          <div role="dialog" style="position: fixed; inset-block: 0; left: 0; width: 320px; background: white"></div>
        </div>
      </div>`;
    wrapper.append(
      ...[...document.body.children].filter((child) => child.id !== "gh-prism-conversation"),
    );
    document.body.prepend(wrapper);
    const drawer = document.querySelector('[role="dialog"]');
    const panel = document.getElementById("gh-prism-conversation");
    const { right } = panel?.getBoundingClientRect() ?? { right: NaN };
    return {
      drawerOnTop: drawer?.contains(document.elementFromPoint(160, 500)),
      panelOverSticky: panel?.contains(document.elementFromPoint(right - 20, 30)),
    };
  });

test("GitHub's drawer draws above a pinned Conversation panel, which draws above the page's sticky header", async ({
  context,
  page,
}) => {
  await serveLaidOutConversation(context);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(PR_URL);
  await openPinned(page);

  expect(await openGitHubDrawer(page)).toEqual({ drawerOnTop: true, panelOverSticky: true });
});

test("GitHub's drawer draws above the Conversation overlay, which draws above the page's sticky header", async ({
  context,
  page,
}) => {
  await serveLaidOutConversation(context);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(PR_URL);
  await conversationButton(page).click();
  await expect(
    page.frameLocator("#gh-prism-conversation iframe").locator("#conversation"),
  ).toBeVisible();
  await page
    .locator("#gh-prism-conversation")
    .evaluate((panel) => Promise.allSettled(panel.getAnimations().map((slide) => slide.finished)));

  expect(await openGitHubDrawer(page)).toEqual({ drawerOnTop: true, panelOverSticky: true });
});

test("an unpinned Conversation panel starts closed after a reload", async ({ context, page }) => {
  await serveLaidOutConversation(context);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(PR_URL);

  await openPinned(page);
  await pinControl(page).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-gh-prism-conversation");

  // The unpin saves asynchronously; reload until a load starts closed.
  await expect(async () => {
    await page.reload();
    await expect(conversationButton(page)).toHaveAttribute("aria-expanded", "false", {
      timeout: 5000,
    });
    await expect(page.locator("#gh-prism-conversation")).toHaveCount(0);
  }).toPass({ timeout: 20_000 });
});

test("a pinned Conversation panel left closed stays closed after a reload, still pinned", async ({
  context,
  page,
}) => {
  await serveLaidOutConversation(context);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(PR_URL);
  await openPinned(page);
  // The pin and the open save asynchronously; reload until a load reads them back.
  await expect(async () => {
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-gh-prism-conversation", "pinned", {
      timeout: 5000,
    });
  }).toPass({ timeout: 20_000 });

  await page
    .locator("#gh-prism-conversation")
    .getByRole("button", { name: "Close Conversation" })
    .click();

  // The close saves asynchronously; reload until a load starts closed.
  await expect(async () => {
    await page.reload();
    await expect(conversationButton(page)).toHaveAttribute("aria-expanded", "false", {
      timeout: 5000,
    });
    await expect(page.locator("#gh-prism-conversation")).toHaveCount(0);
  }).toPass({ timeout: 20_000 });

  await conversationButton(page).click();
  await expect(page.locator("html")).toHaveAttribute("data-gh-prism-conversation", "pinned");
});

test("on a window too narrow for the column, the Conversation panel offers no pin and opens as the overlay", async ({
  context,
  page,
}) => {
  await serveLaidOutConversation(context);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(PR_URL);
  await openPinned(page);

  await page.setViewportSize({ width: 1200, height: 900 });

  await expect(pinControl(page)).toBeHidden();
  await expect(page.locator("html")).not.toHaveAttribute("data-gh-prism-conversation");
  await expect(page.locator("#gh-prism-conversation")).toBeVisible();
  expect((await columns(page)).diffs?.left).toBeLessThan(100);

  expect(await openGitHubDrawer(page)).toEqual({ drawerOnTop: true, panelOverSticky: true });
});

test("pinning and unpinning keep the Conversation frame's document", async ({ context, page }) => {
  await serveLaidOutConversation(context);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(PR_URL);
  await conversationButton(page).click();
  const frame = page.frameLocator("#gh-prism-conversation iframe");
  await frame.locator("#conversation").evaluate(() => Object.assign(window, { kept: "yes" }));

  await pinControl(page).click();
  await expect(page.locator("html")).toHaveAttribute("data-gh-prism-conversation", "pinned");
  await pinControl(page).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-gh-prism-conversation");

  expect(
    await frame
      .locator("#conversation")
      .evaluate(() => (window as unknown as { kept?: string }).kept),
  ).toBe("yes");
});

// GitHub's Conversation, cut to its page container, a tall timeline holding the merge box's checks,
// and the sidebar, which wraps below the timeline in a narrow frame as GitHub's layout does.
const JUMPING_CONVERSATION = `<style>
  body { margin: 0; }
  .tmp-mt-4 { margin-top: 24px !important; }
  .layout { display: flex; flex-wrap: wrap; gap: 16px; }
  .js-discussion { flex: 1 0 480px; }
</style>
<div id="diff-comparison-viewer-container" class="tmp-mt-4">
  <div class="layout">
    <div class="js-discussion" id="conversation">
      <div style="height: 2000px">The timeline</div>
      <div data-testid="mergebox-partial"><section aria-label="Checks">Checks</section></div>
      <div style="height: 600px"></div>
    </div>
    <div id="partial-discussion-sidebar" style="flex: 0 0 296px; height: 2000px">Reviewers</div>
  </div>
</div>
<footer class="footer" role="contentinfo">Terms Privacy GitHub, Inc.</footer>`;

const frameTop = (page: Page, selector: string) =>
  page
    .frameLocator("#gh-prism-conversation iframe")
    .locator(selector)
    .evaluate((node) => Math.round(node.getBoundingClientRect().top));

test("the Conversation frame's first item sits right under the panel's header, without the page container's top margin", async ({
  context,
  page,
}) => {
  await serveConversation(context, JUMPING_CONVERSATION);
  await page.goto(PR_URL);

  await conversationButton(page).click();

  await expect(page.locator("#gh-prism-conversation")).toHaveAttribute("data-state", "loaded");
  expect(await frameTop(page, "#diff-comparison-viewer-container")).toBe(0);
});

test("the Conversation frame ends with the Conversation, without GitHub's site footer", async ({
  context,
  page,
}) => {
  await serveConversation(context, JUMPING_CONVERSATION);
  await page.goto(PR_URL);

  await conversationButton(page).click();

  const frame = page.frameLocator("#gh-prism-conversation iframe");
  await expect(frame.locator("#conversation")).toBeVisible();
  await expect(frame.getByRole("contentinfo")).toBeHidden();
});

test("a code owner reviewer's shield in the Conversation panel opens their files and details", async ({
  context,
  page,
}) => {
  await serveConversation(context, readFixture("conversation-page.html"));
  await context.route("https://github.com/o/r/pull/1/page_data/codeowners", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: readFixture("codeowners-sandbox.json"),
    }),
  );
  await page.goto(PR_URL);
  await conversationButton(page).click();
  // Playwright's stability check can't see the frame slide in with the panel; a hover
  // mid-slide leaves the shield before its popup opens.
  await page
    .locator("#gh-prism-conversation")
    .evaluate((panel) => Promise.allSettled(panel.getAnimations().map((slide) => slide.finished)));
  const frame = page.frameLocator("#gh-prism-conversation iframe");
  const shield = frame.locator('[id="codeowner-excessive-dev/frontend"]');

  await shield.hover();
  const popup = frame.locator(".gh-prism-reviewer-files");
  await expect(popup).toContainText("api/generated/client.ts");
  await expect(popup).not.toContainText("Show only");

  await shield.click();
  await expect(frame.getByRole("dialog", { name: "excessive-dev/frontend" })).toContainText(
    "web/app.ts",
  );
});

test("the Conversation panel's checks control scrolls its frame to the checks", async ({
  context,
  page,
}) => {
  await serveConversation(context, JUMPING_CONVERSATION);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(PR_URL);
  await conversationButton(page).click();

  const control = page.getByRole("button", { name: "Jump to checks" });

  await control.click();

  await expect.poll(() => frameTop(page, 'section[aria-label="Checks"]')).toBe(0);
  await expect(control).toBeFocused();
});

test("the Conversation panel's sidebar control scrolls to a sidebar below the timeline, and hides once the panel is wide enough to put it beside", async ({
  context,
  page,
}) => {
  await serveConversation(context, JUMPING_CONVERSATION);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(PR_URL);
  await conversationButton(page).click();
  const control = page.getByRole("button", { name: "Jump to reviewers, labels, and projects" });

  await control.click();

  await expect.poll(() => frameTop(page, "#partial-discussion-sidebar")).toBe(0);

  await page.getByRole("separator", { name: "Resize Conversation" }).focus();
  for (let press = 0; press < 100; press++) await page.keyboard.press("ArrowRight");

  await expect(control).toBeHidden();
});

type DiffKind = "pr" | "pr-data-cells" | "commit";
type Layout = "unified" | "split";

const PR_LAYOUT_PAGE = {
  url: PR_URL,
  toolbar: readFixture("files-page-toolbar.html").replace(
    'aria-haspopup="true" aria-expanded="true"',
    'aria-haspopup="true" aria-expanded="false"',
  ),
  menu: readFixture("layout-menu-pr.html"),
  tables: {
    // Changes both sides, so its three columns can only be Unified.
    unified: readFixture("files-page-diff-rename.html"),
    split: readFixture("files-page-diff-split.html"),
  },
};

const LAYOUT_PAGES = {
  pr: PR_LAYOUT_PAGE,
  "pr-data-cells": {
    ...PR_LAYOUT_PAGE,
    tables: {
      unified: readFixture("files-page-diff-rename-data-cells.html"),
      split: readFixture("files-page-diff-split-data-cells.html"),
    },
  },
  commit: {
    url: COMMIT_URL,
    toolbar: readFixture("commit-page-toolbar.html"),
    menu: readFixture("layout-menu-commit.html"),
    tables: {
      unified: readFixture("commit-page-diff-unified.html"),
      split: readFixture("commit-page-diff-split.html"),
    },
  },
} as const;

/** `kind`'s page with its captured toolbar, gear and all, and one diff table in `layout`. */
const layoutBody = (kind: DiffKind, layout: Layout) => {
  const { tables } = LAYOUT_PAGES[kind];
  return kind !== "commit"
    ? withPrToolbar(PR_BODY).replace(
        /(<div role="region" id="diff-ff278[^"]*">)/,
        `$1${tables[layout]}`,
      )
    : withCommitToolbar(COMMIT_BODY).replace(/<table[\s\S]*?<\/table>/, tables[layout]);
};

/** A pull request page `body` with the captured toolbar, gear and all, in place of its own. */
function withPrToolbar(body: string) {
  return body.replace(
    /<section class="toolbar__ztHN6">[\s\S]*?<\/section>/,
    LAYOUT_PAGES.pr.toolbar,
  );
}

/** A commit page `body` with the captured toolbar, gear and all, in place of its own. */
function withCommitToolbar(body: string) {
  return body.replace(
    /(<div id="diff-content-parent" tabindex="-1">\s*<div>\s*)<div class="d-flex[^"]*position-sticky[^"]*">[\s\S]*?<\/div>\s*<\/div>/,
    `$1${LAYOUT_PAGES.commit.toolbar}`,
  );
}

/**
 * Serves `kind`'s page with a gear whose stand-in Layout menu swaps the tables and posts
 * `/users/diffview`; each post is recorded, and later loads serve the layout it saved.
 */
const serveLayoutPage = async (
  context: BrowserContext,
  page: Page,
  kind: DiffKind,
  { omit }: { omit?: Layout } = {},
) => {
  const { url, menu, tables } = LAYOUT_PAGES[kind];
  const posts: string[] = [];
  let saved: Layout = "unified";
  const path = new URL(url).pathname;
  await context.route(
    (target) => target.pathname === path,
    (route) => route.fulfill({ contentType: "text/html", body: layoutBody(kind, saved) }),
  );
  await context.route("https://github.com/users/diffview", (route) => {
    const body = route.request().postData() ?? "";
    posts.push(body);
    saved = body.includes("split") ? "split" : "unified";
    return route.fulfill({ status: 200, body: "" });
  });
  await page.addInitScript(installLayoutMenu, { menu, tables, ...(omit ? { omit } : {}) });
  await page.goto(url);
  return posts;
};

const diffView = (page: Page) => page.getByRole("list", { name: "Diff view" });
const segment = (page: Page, name: "Unified" | "Split" | "Structural") =>
  diffView(page).getByRole("button", { name: name === "Structural" ? /^Structural/ : name });
const layoutGear = (page: Page) => page.locator("button:has(.octicon-gear)");

/** The layout the stand-in's last choice put in the URL, as GitHub's gear does. */
const urlLayout = (page: Page) =>
  page.evaluate(() => new URLSearchParams(location.search).get("diff"));

/** What the page holds of a structural paint: highlights, marked nodes, notices, and sheets. */
const structuralPaint = (page: Page) =>
  page.evaluate(
    (markedSelector) => ({
      highlights: ["gh-prism-added", "gh-prism-removed"].filter((name) => CSS.highlights.has(name)),
      marked: document.querySelectorAll(markedSelector).length,
      notices: document.querySelectorAll(
        ".gh-prism-structural-notice, .gh-prism-structural-loading",
      ).length,
      sheets: [...document.head.querySelectorAll("style")].filter((style) =>
        style.textContent.includes("::highlight(gh-prism-"),
      ).length,
    }),
    STRUCTURAL_ATTRS.map((name) => `[${name}]`).join(", "),
  );

for (const kind of ["pr", "pr-data-cells", "commit"] as const) {
  const where = {
    pr: "a pull request",
    "pr-data-cells": "a pull request (data cells)",
    commit: "a commit",
  }[kind];

  test(`the diff view control switches Split, Structural, and Unified on ${where}, agreeing with the gear`, async ({
    context,
    page,
  }) => {
    const posts = await serveLayoutPage(context, page, kind);
    await expect(segment(page, "Unified")).toHaveAttribute("aria-pressed", "true");

    for (const [name, layout] of [
      ["Split", "split"],
      ["Structural", "split"],
      ["Unified", "unified"],
    ] as const) {
      await segment(page, name).click();

      await expect(segment(page, name)).toHaveAttribute("aria-pressed", "true");
      await expect(diffView(page).locator('[aria-pressed="true"]')).toHaveCount(1);
      expect(await urlLayout(page)).toBe(layout);
    }
    expect(posts).toEqual(["diff=split", "diff=unified"]);
    await expect(segment(page, "Structural")).toHaveAccessibleName("Structural Beta");
    await expect(segment(page, "Structural").getByText("Beta", { exact: true })).toBeVisible();
  });

  test(`the diff view control keeps its choice across a reload on ${where}`, async ({
    context,
    page,
  }) => {
    await serveLayoutPage(context, page, kind);

    for (const name of ["Structural", "Unified"] as const) {
      await segment(page, name).click();
      await expect(segment(page, name)).toHaveAttribute("aria-pressed", "true");
      await page.reload();

      await expect(segment(page, name)).toHaveAttribute("aria-pressed", "true");
    }
  });

  for (const leave of ["Unified", "Split"] as const) {
    test(`the diff view control leaves no structural paint after Structural then ${leave} on ${where}`, async ({
      context,
      page,
    }) => {
      await serveLayoutPage(context, page, kind);
      await segment(page, "Structural").click();
      await expect(segment(page, "Structural")).toHaveAttribute("aria-pressed", "true");
      await expect.poll(async () => (await structuralPaint(page)).highlights).toHaveLength(2);
      const first = await structuralPaint(page);

      await segment(page, leave).click();

      await expect(segment(page, leave)).toHaveAttribute("aria-pressed", "true");
      expect(await structuralPaint(page)).toEqual({
        highlights: [],
        marked: 0,
        notices: 0,
        sheets: 0,
      });

      await segment(page, "Structural").click();

      await expect.poll(() => structuralPaint(page)).toEqual(first);
    });
  }

  test(`the diff view control follows a Layout chosen from the gear on ${where}`, async ({
    context,
    page,
  }) => {
    await serveLayoutPage(context, page, kind);
    await expect(segment(page, "Unified")).toHaveAttribute("aria-pressed", "true");

    await layoutGear(page).evaluate((gear: HTMLElement) => gear.click());
    // Hidden beside the control, so found and clicked as markup, the way the control's press does.
    await page
      .getByRole("menuitemradio", { name: /^Split/, includeHidden: true })
      .evaluate((item: HTMLElement) => item.click());

    await expect(segment(page, "Split")).toHaveAttribute("aria-pressed", "true");
  });

  test(`the diff view control shows its name before its segments, named once for assistive technology, on ${where}`, async ({
    context,
    page,
  }) => {
    await serveLayoutPage(context, page, kind);
    await expect(segment(page, "Unified")).toHaveAttribute("aria-pressed", "true");

    const name = page.locator(".gh-prism-diff-view-name");

    await expect(name).toBeVisible();
    await expect(diffView(page)).toHaveAccessibleName((await name.textContent()) ?? "");
    await expect(page.getByText("Diff view", { exact: true })).toHaveCount(1);
    await expect(name).toHaveAttribute("aria-hidden", "true");
    expect(
      await name.evaluate(
        (node) => node.nextElementSibling === document.querySelector(".gh-prism-diff-view"),
      ),
    ).toBe(true);
  });

  test(`the gear's menu opens without its Layout group beside the diff view control on ${where}`, async ({
    context,
    page,
  }) => {
    await serveLayoutPage(context, page, kind);
    await expect(segment(page, "Unified")).toHaveAttribute("aria-pressed", "true");

    await layoutGear(page).evaluate((gear: HTMLElement) => gear.click());

    const menu = page.getByRole("menu");
    await expect(
      menu.getByRole("menuitemcheckbox", { name: /^Compact line height/ }),
    ).toBeVisible();
    await expect(menu.getByRole("menuitemradio")).toHaveCount(0);
    await expect(menu.getByText("Layout", { exact: true })).toBeHidden();
    await expect(
      menu.locator('[role^="menuitem"]:not([hidden])').first(),
      "focus moves off the hidden Layout item",
    ).toBeFocused();
  });

  test(`the diff view control is absent without the gear on ${where}`, async ({
    context,
    page,
  }) => {
    await serve(context, LAYOUT_PAGES[kind].url, kind === "commit" ? COMMIT_BODY : PR_BODY);
    await page.goto(LAYOUT_PAGES[kind].url);
    const nav = page.getByRole("navigation", { name: "Changed files by section" });
    await expect(nav.getByRole("heading", { name: "Implementation" })).toBeVisible();

    await expect(page.locator(".gh-prism-diff-view")).toHaveCount(0);
  });

  test(`the diff view control removes itself when the gear's menu lacks the Layout item on ${where}`, async ({
    context,
    page,
  }) => {
    await serveLayoutPage(context, page, kind, { omit: "split" });
    await expect(segment(page, "Unified")).toHaveAttribute("aria-pressed", "true");

    await segment(page, "Split").click();

    await expect(diffView(page)).toHaveCount(0);
    await page.reload();
    await expect(segment(page, "Unified")).toHaveAttribute("aria-pressed", "true");
  });

  test(`the diff view control's segments are Tab stops before the gear on ${where}`, async ({
    context,
    page,
  }) => {
    await serveLayoutPage(context, page, kind);
    await expect(segment(page, "Unified")).toHaveAttribute("aria-pressed", "true");
    // A commit's sections land after the control mounts, and the fixture's sidebar sits above the toolbar.
    await expect(
      page.getByRole("navigation", { name: "Changed files by section" }),
    ).not.toHaveAttribute("aria-busy");
    // A fresh install hides the Structural popup, but a page that loads before the install saves
    // that still shows it, and while open it sits between the segment and the gear in Tab order. It
    // mounts with the control but shows only once the segment is on screen.
    await segment(page, "Structural").scrollIntoViewIfNeeded();
    const popup = page.locator(".gh-prism-structural-popup");
    if ((await popup.count()) > 0) await popup.getByRole("button", { name: "Close" }).click();
    // A scroll's `scroll` event waits for the next frame, and the card closes on any scroll it hears.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    const boxes = () =>
      page.evaluate(() =>
        // In the document, since a focus can scroll the window.
        [...document.querySelectorAll(".gh-prism-diff-view, button:has(.octicon-gear)")].map(
          (node) => {
            const { left, top, width, height } = node.getBoundingClientRect();
            return [left + scrollX, top + scrollY, width, height];
          },
        ),
      );
    const before = await boxes();
    await segment(page, "Unified").focus();

    const visited = [];
    for (let press = 0; press < 4; press++) {
      await page.keyboard.press("Tab");
      visited.push(
        await page.evaluate(
          () =>
            (document.activeElement as HTMLElement | null)?.dataset.view ??
            (document.activeElement?.querySelector(".octicon-gear")
              ? "gear"
              : (document.activeElement?.textContent ?? "other")),
        ),
      );
    }

    // Focus opens Structural's card, whose link follows it.
    expect(visited).toEqual(["split", "structural", "What's a structural diff?", "gear"]);
    expect(await boxes()).toEqual(before);
  });
}

test("the Structural segment's prism pulses while the pointer or keyboard focus is anywhere on the segment", async ({
  context,
  page,
}) => {
  await serveLayoutPage(context, page, "pr");
  await expect(segment(page, "Unified")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).not.toHaveAttribute("data-gh-prism-diffs", "covered");
  const structural = segment(page, "Structural");
  const pulse = structural.locator(".gh-prism-mark-pulse");
  const copy = pulse.locator("svg");

  await structural.getByText("Beta", { exact: true }).hover();
  await expect(pulse).toHaveCSS("opacity", "1");
  await expect(copy).toHaveCSS("animation-play-state", "running");

  await page.mouse.move(0, 0);
  await expect(pulse).toHaveCSS("opacity", "0");
  await expect(copy).toHaveCSS("animation-play-state", "paused");

  await segment(page, "Split").focus();
  await page.keyboard.press("Tab");
  await expect(structural).toBeFocused();
  await expect(pulse).toHaveCSS("opacity", "1");
  await expect(copy).toHaveCSS("animation-play-state", "running");
});

test("an unavailable Structural segment's prism stays still under the pointer", async ({
  context,
  page,
}) => {
  const url = `${PR_URL}/dd95cdc0d7a9a6817998ee6663563e888761f329`;
  await serve(context, url, layoutBody("pr", "split"));
  await page.goto(url);
  const structural = segment(page, "Structural");
  await expect(structural).toHaveAttribute("aria-disabled", "true");
  await expect(page.locator("html")).not.toHaveAttribute("data-gh-prism-diffs", "covered");
  const prism = structural.locator(".gh-prism-mark");

  await structural.hover();

  await expect(prism.locator(".gh-prism-mark-pulse")).toHaveCSS("opacity", "0");
  await expect(prism.locator(".gh-prism-mark-pulse svg")).toHaveCSS(
    "animation-play-state",
    "paused",
  );
});

const NO_INTRO_RESET =
  "Playwright's Firefox has no context.serviceWorkers(), so this test can't clear the dismissal a fresh install saves";

/** Clears the Structural popup's dismissal once the install has saved it, as an update leaves it. */
const undismissStructuralIntro = async (context: BrowserContext) => {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const storage = () =>
    worker.evaluate(() =>
      (globalThis as unknown as { chrome: WxtBrowser }).chrome.storage.local
        .get("structuralIntroDismissed")
        .then((items) => items.structuralIntroDismissed),
    );
  await expect.poll(storage).toBe(true);
  await worker.evaluate(() =>
    (globalThis as unknown as { chrome: WxtBrowser }).chrome.storage.local.remove(
      "structuralIntroDismissed",
    ),
  );
};

test("the diff view control's Structural popup shows once, until it's closed", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName === "firefox", NO_INTRO_RESET);
  await undismissStructuralIntro(context);
  await serveLayoutPage(context, page, "pr");
  const popupOf = (on: Page) => on.locator(".gh-prism-structural-popup");
  const popup = popupOf(page);
  await expect(popup).toBeVisible();
  await expect(popup.getByRole("link", { name: "What's a structural diff?" })).toBeVisible();
  expect(await popup.evaluate((el) => el.contains(document.activeElement))).toBe(false);

  await popup.getByRole("button", { name: "Close" }).click();
  await expect(page.locator(".gh-prism-structural-tip")).toHaveCount(0);
  await expect(popup).toBeHidden();

  // The dismissal saves to storage asynchronously, so a reload can beat it and show the popup again.
  await expect(async () => {
    await page.reload();
    await expect(segment(page, "Structural")).toBeVisible({ timeout: 2000 });
    await expect(popup).toHaveCount(0);
  }).toPass();

  const otherTab = await context.newPage();
  const { url, menu, tables } = LAYOUT_PAGES.pr;
  await otherTab.addInitScript(installLayoutMenu, { menu, tables });
  await otherTab.goto(url);
  await expect(segment(otherTab, "Structural")).toBeVisible();
  await expect(popupOf(otherTab)).toHaveCount(0);
});

test("Escape in the diff view control's Structural popup closes it and returns focus to the segment", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName === "firefox", NO_INTRO_RESET);
  await undismissStructuralIntro(context);
  await serveLayoutPage(context, page, "pr");
  const popup = page.locator(".gh-prism-structural-popup");
  await expect(popup).toBeVisible();
  await segment(page, "Structural").focus();
  await page.keyboard.press("Tab");
  expect(await popup.evaluate((el) => el.contains(document.activeElement))).toBe(true);

  await page.keyboard.press("Escape");

  await expect(popup).toBeHidden();
  await expect(segment(page, "Structural")).toBeFocused();
  await expect(page.locator(".gh-prism-structural-tip")).toHaveCount(0);
});

test.describe("onboarding", () => {
  test.use({ onboarded: false });

  test("a new user's first Files changed views cover the sections until the reveal, in every open tab", async ({
    context,
  }) => {
    await serve(context, PR_URL, PR_BODY);
    await serve(context, COMMIT_URL, COMMIT_BODY);
    const pr = await context.newPage();
    await pr.goto(PR_URL);
    const commit = await context.newPage();
    await commit.goto(COMMIT_URL);

    for (const page of [pr, commit]) {
      await expect(page.locator(".gh-prism-onboarding")).toBeVisible();
      await expect.poll(() => sectionFilter(page)).toContain("blur");
      expect(await sectionInert(page)).toBe(true);
    }
    const hash = await pr.evaluate(() => location.hash);
    await pr.keyboard.press("j");
    expect(await pr.evaluate(() => location.hash)).toBe(hash);

    await pr.bringToFront();
    await pr.getByRole("button", { name: "Start reviewing" }).focus();
    await pr.keyboard.press("Enter");

    for (const page of [pr, commit]) {
      await expect(page.locator(".gh-prism-onboarding")).toHaveCount(0);
      await expect.poll(() => sectionFilter(page)).toBe("none");
      expect(await sectionInert(page)).toBe(false);
    }
    await pr.keyboard.press("j");
    await expect.poll(() => pr.evaluate(() => location.hash)).not.toBe(hash);
  });

  test("leaving without the reveal shows the onboarding again", async ({ context, page }) => {
    await serve(context, PR_URL, PR_BODY);
    await page.goto(PR_URL);
    await expect(page.locator(".gh-prism-onboarding")).toBeVisible();

    await page.reload();

    await expect(page.locator(".gh-prism-onboarding")).toBeVisible();
  });

  test("a new user never sees a frame of uncovered sections", async ({ context, page }) => {
    await serve(context, PR_URL, PR_BODY);
    await recordCoverEachFrame(page);

    await page.goto(PR_URL);

    const covered = await coverByFrame(page);
    expect(covered.length).toBeGreaterThan(0);
    expect(covered.every(Boolean)).toBe(true);
  });
});

test("a tenured user never sees a frame of the onboarding", async ({ context, page }) => {
  await serve(context, PR_URL, PR_BODY);
  await recordCoverEachFrame(page);

  await page.goto(PR_URL);

  const covered = await coverByFrame(page);
  expect(covered.length).toBeGreaterThan(0);
  expect(covered.some(Boolean)).toBe(false);
});

test("a code owner's shield the pointer rests on before gh-prism starts opens their files", async ({
  context,
  page,
}) => {
  // gh-prism starts on Conversation once the header's counter slot mounts; mount it after the hover.
  await serve(
    context,
    "https://github.com/o/r/pull/1",
    `<!doctype html>${readFixture("conversation-page.html").replace("rightContentWrapper__", "unmounted__")}`,
  );
  await routeSandboxOwnership(context);
  await page.goto("https://github.com/o/r/pull/1");

  await page.locator('[id="codeowner-excessive-dev/frontend"]').hover();
  await page.locator('[class*="unmounted__"]').evaluate((slot) => {
    const mounted = slot.cloneNode(true) as Element;
    mounted.className = mounted.className.replace("unmounted__", "rightContentWrapper__");
    slot.replaceWith(mounted);
  });

  await expect(page.locator(".gh-prism-reviewer-files")).toContainText("api/generated/client.ts");
});

const guideCommit = (digit: string, shortMessage: string, bodyMessageHtml: string) => ({
  oid: digit.repeat(40),
  shortMessage,
  bodyMessageHtml,
  authoredDate: "2026-11-14T22:04:17Z",
  authors: [{ login: "octocat", path: "/octocat" }],
});
const FIRST_COMMIT = guideCommit("a", "feat(engine): add a reset", "So a run can start over.");
const LAST_COMMIT = guideCommit("b", "cover the reset", "");

/** Serves the pull request, and each of its two commits' own pages, to the guide. */
const serveGuide = async (context: BrowserContext) => {
  const body = withPrToolbar(PR_BODY);
  for (const url of [PR_URL, ...[FIRST_COMMIT, LAST_COMMIT].map(({ oid }) => `${PR_URL}/${oid}`)])
    await serve(context, url, body);
  await context.route("https://github.com/o/r/pull/1/commits", (route) =>
    route.fulfill({
      json: {
        payload: {
          pullRequestsCommitsRoute: { commitGroups: [{ commits: [FIRST_COMMIT, LAST_COMMIT] }] },
        },
      },
    }),
  );
};

test("the commit guide introduces itself once, then takes a reviewer through the commits", async ({
  context,
  page,
}) => {
  await serveGuide(context);
  await page.goto(PR_URL);
  const introduction = page.getByRole("dialog", { name: "The commits already tell the story" });
  const reviewed = (n: number) =>
    page.locator(".gh-prism-guide-row").getByRole("button", { name: `Reviewed, commit ${n}` });

  await page.getByRole("button", { name: "New: about Commit guide" }).click();
  await introduction.getByRole("button", { name: "Start the guide" }).click();

  await expect(introduction).toBeHidden();
  await expect(page).toHaveURL(`${PR_URL}/${FIRST_COMMIT.oid}`);
  await expect(page.getByRole("heading", { name: "Add a reset" })).toBeVisible();
  await expect(page.locator(".gh-prism-guide-body")).toContainText("So a run can start over.");
  await expect(page.getByRole("button", { name: "About Commit guide", exact: true })).toBeVisible();

  await reviewed(1).click();

  await expect(page).toHaveURL(`${PR_URL}/${LAST_COMMIT.oid}`);
  await expect(page.locator(".gh-prism-guide-body")).toHaveCount(1);
  await expect(reviewed(1)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".gh-prism-guide-progress")).toHaveText("1 of 2 reviewed");

  // A new visit opens at the first commit left to review, with the guide still on.
  await page.goto(PR_URL);
  await expect(page).toHaveURL(`${PR_URL}/${LAST_COMMIT.oid}`);
});

test("the commit guide takes a press GitHub rebuilds the toolbar under", async ({
  context,
  page,
}) => {
  await serveGuide(context);
  await page.goto(PR_URL);
  const introduction = page.getByRole("dialog", { name: "The commits already tell the story" });

  await pressAcrossRebuild(page.getByRole("button", { name: "New: about Commit guide" }));
  await introduction.getByRole("button", { name: "Not now" }).click();
  await expect(introduction).toBeHidden();

  await pressAcrossRebuild(page.getByRole("button", { name: /^Commit guide/ }));
  await expect(page).toHaveURL(`${PR_URL}/${FIRST_COMMIT.oid}`);
});

test("a pull request reads as it always has until the commit guide is turned on", async ({
  context,
  page,
}) => {
  await serveGuide(context);

  await page.goto(PR_URL);

  await expect(page.getByRole("button", { name: /^Commit guide/ })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.locator(".gh-prism-section").first()).toBeVisible();
  await expect(page.locator(".gh-prism-guide-row")).toHaveCount(0);
  await expect(page).toHaveURL(PR_URL);
});
