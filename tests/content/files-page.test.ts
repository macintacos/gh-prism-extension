// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  FilesPage,
  FilterMenu,
  LayoutMenu,
  NativeTree,
} from "../../entrypoints/content/files-page";
import {
  addedRow,
  appendToDiffs,
  changedCells,
  codeLines,
  columnSlots,
  commitPage,
  copyMenuDivider,
  copyMenuGroup,
  copyMenuItem,
  coveredTop,
  diffEntryOf,
  diffLineAt,
  diffTables,
  emptySidesOf,
  fileCountsOf,
  fillerCells,
  findClassicPage,
  findCommentAuthors,
  findCommitColumnRow,
  findCommitHeader,
  findCommitMessage,
  findCompactLineHeight,
  findDiff,
  findDiffList,
  findDiffstat,
  findFileDiffstat,
  findFilesCommentAuthors,
  findFilesPage,
  findFilesToolbar,
  findFilterMenu,
  findFilterOptions,
  findHeaderPage,
  findLayoutGear,
  findLayoutGroup,
  findLayoutMenu,
  findOverlay,
  findReviewersHeadings,
  findTreeToggle,
  followFilterMenu,
  followLayoutMenu,
  followOverlay,
  followOwnerSpots,
  headerOf,
  isLineAnchor,
  isPublicRepo,
  isSignedIn,
  lineNumberCellOf,
  lineRowOfAnchor,
  menuEntry,
  mountedDiffs,
  observeDiffs,
  observeTree,
  observeViewed,
  prPage,
  readChangedFiles,
  readViewed,
  reorderable,
  reviewerShieldOf,
  routerReady,
  shieldOwner,
  showsViewed,
  stickyHeaderOf,
  stuckHeaderTop,
  treeToggleButtonOf,
  viewedOffered,
  viewedToggleOf,
  viewerLogin,
} from "../../entrypoints/content/files-page";
import commitSplit from "../fixtures/commit-page-diff-split.html?raw";
import commitUnified from "../fixtures/commit-page-diff-unified.html?raw";
import commitToolbar from "../fixtures/commit-page-toolbar.html?raw";
import commentsFixture from "../fixtures/conversation-comments.html?raw";
import nodeConversation from "../fixtures/conversation-node.html?raw";
import overviewConversation from "../fixtures/conversation-overview.html?raw";
import overviewChrome from "../fixtures/conversation-overview-chrome.html?raw";
import overviewCommentsFixture from "../fixtures/conversation-overview-comments.html?raw";
import emptyOverviewConversation from "../fixtures/conversation-overview-empty.html?raw";
import conversationFixture from "../fixtures/conversation-page.html?raw";
import {
  addOwnedByGroup,
  byId,
  COMMENT_THREADS,
  COMMIT_MESSAGES,
  closeFilterMenu,
  closeOverlay,
  diffList,
  foundPage,
  LAUNCHER_DIFF,
  linkTo,
  loadClassicCommentsFixture,
  loadClassicFixture,
  loadCommentsFixture,
  loadCommitFixture,
  loadFixture,
  loadHeaderFixture,
  loadViewedCommitFilterFixture,
  loadViewedFixture,
  openFilterMenu,
  openOverlay,
  VIEWED_APP_TOML,
  VIEWED_CARGO_LOCK,
  VIEWED_LIB_RS,
} from "../fixtures/files-page";
import prRename from "../fixtures/files-page-diff-rename.html?raw";
import prRenameDataCells from "../fixtures/files-page-diff-rename-data-cells.html?raw";
import prSplit from "../fixtures/files-page-diff-split.html?raw";
import prSplitDataCells from "../fixtures/files-page-diff-split-data-cells.html?raw";
import prUnified from "../fixtures/files-page-diff-unified.html?raw";
import pairingSplitDataCells from "../fixtures/files-page-pairing-split-data-cells.html?raw";
import prToolbar from "../fixtures/files-page-toolbar.html?raw";
import commitLayoutMenu from "../fixtures/layout-menu-commit.html?raw";
import prLayoutMenu from "../fixtures/layout-menu-pr.html?raw";

const PATHS = [
  "config/app.toml",
  "docs/guide.md",
  "src/generated/schema.rs",
  "src/engine.rs",
  "src/helpers.rs",
  "src/lib.rs",
  "src/notes.rs",
  "src/parser.rs",
  "src/render.rs",
  "tests/integration.rs",
  "Cargo.lock",
  "Cargo.toml",
  "README.md",
];

const ENGINE_DIFF = "diff-ff278ec599adfd033d35a083ebe8948db8bf177c9817dee8ddc4f3a9e3f5728e";

/** GitHub draws a pull request's diff lines in either of two markups; each case runs on both. */
const PR_SPLITS = [
  { markup: "class", html: prSplit },
  { markup: "data-cell", html: prSplitDataCells },
];
const TEXT_CELL = 'td:is(.diff-text-cell, [data-diff-cell="text"])';
const HUNK_CELL = 'td:is(.diff-hunk-cell, [data-diff-cell="hunk"])';
const TEXT_INNER = ":is(.diff-text-inner, [data-diff-text-inner])";

beforeEach(() => {
  loadFixture();
});

describe("findFilesPage", () => {
  it("finds the sidebar, tree, and diff list", () => {
    expect(findFilesPage(document)).toEqual({
      kind: prPage,
      sidebar: byId("pr-file-tree"),
      tree: document.querySelector('ul[role="tree"]'),
      diffs: document.querySelector('[data-testid="diff-content"]'),
    });
  });

  it.each([
    ["the tree", 'ul[role="tree"]'],
    ["the diff list", '[data-testid="diff-content"]'],
  ])("is undefined without %s", (_, selector) => {
    document.querySelector(selector)?.remove();
    expect(findFilesPage(document)).toBeUndefined();
  });

  it("is undefined for classic markup", () => {
    loadClassicFixture("");
    expect(findFilesPage(document)).toBeUndefined();
  });

  it("finds the docked sidebar while the overlay is open", () => {
    const docked = byId("pr-file-tree");
    openOverlay();
    expect(findFilesPage(document)?.sidebar).toBe(docked);
  });
});

describe("findOverlay", () => {
  it("finds the overlay's sidebar and tree while it is open", () => {
    const sidebar = openOverlay();
    expect(findOverlay(foundPage())).toEqual({
      sidebar,
      tree: sidebar.querySelector('ul[role="tree"]'),
    });
  });

  it("is undefined while the overlay is closed", () => {
    expect(findOverlay(foundPage())).toBeUndefined();
  });

  it("is undefined while the overlay's tree has not mounted", () => {
    openOverlay().querySelector('ul[role="tree"]')?.remove();
    expect(findOverlay(foundPage())).toBeUndefined();
  });

  it("is undefined on a commit page", () => {
    loadCommitFixture();
    expect(findOverlay(foundPage())).toBeUndefined();
  });
});

describe("followOverlay", () => {
  let controller: AbortController;
  const onOpen = vi.fn<(overlay: NativeTree, closed: AbortSignal) => void>();

  beforeEach(() => {
    controller = new AbortController();
    onOpen.mockReset();
  });

  afterEach(() => controller.abort());

  // MutationObserver callbacks are microtasks.
  const flush = () => Promise.resolve();
  const follow = () => followOverlay(foundPage(), onOpen, { signal: controller.signal });
  const closedOf = (call: number): AbortSignal => {
    const signal = onOpen.mock.calls[call]?.[1];
    if (!signal) throw new Error(`no call ${call}`);
    return signal;
  };

  it("reports an overlay as it opens", async () => {
    follow();
    const sidebar = openOverlay();
    await flush();
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(
      { sidebar, tree: sidebar.querySelector('ul[role="tree"]') },
      expect.any(AbortSignal),
    );
  });

  it("reports an overlay already open", () => {
    const sidebar = openOverlay();
    follow();
    expect(onOpen).toHaveBeenCalledOnce();
    expect(onOpen.mock.calls[0]?.[0].sidebar).toBe(sidebar);
  });

  it("stops reporting once its signal aborts", async () => {
    follow();
    controller.abort();
    openOverlay();
    await flush();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("reports again, closing the last, when the overlay's tree is replaced", async () => {
    const sidebar = openOverlay();
    follow();
    const tree = sidebar.querySelector('ul[role="tree"]');
    const replacement = tree?.cloneNode(true);
    if (!tree || !(replacement instanceof Element)) throw new Error("overlay has no tree");
    tree.replaceWith(replacement);
    await flush();
    expect(closedOf(0).aborted).toBe(true);
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(onOpen.mock.calls[1]?.[0].tree).toBe(replacement);
  });

  it("aborts closed once the overlay closes", async () => {
    openOverlay();
    follow();
    closeOverlay();
    await flush();
    expect(closedOf(0).aborted).toBe(true);
  });

  it("aborts closed once its signal aborts", () => {
    openOverlay();
    follow();
    controller.abort();
    expect(closedOf(0).aborted).toBe(true);
  });

  it.each([
    ["without the tree's sidebar", "#pr-file-tree"],
    ["without its tree", 'ul[role="tree"]'],
  ])("never reports a dialog %s", async (_, missing) => {
    follow();
    openOverlay().closest('[role="dialog"]')?.querySelector(missing)?.remove();
    await flush();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("never reports on a commit page", async () => {
    loadCommitFixture();
    follow();
    document.body.prepend(document.createElement("div"));
    await flush();
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe("findClassicPage", () => {
  it("finds the classic page's toolbar and its review tools", () => {
    loadClassicFixture("");

    expect(findClassicPage(document)).toEqual({
      toolbar: document.querySelector(".pr-toolbar"),
      reviewTools: document.querySelector(".pr-review-tools"),
    });
  });

  it.each([
    ["the new Files changed page", loadFixture],
    ["a commit page", loadCommitFixture],
  ])("is undefined on %s", (_, load) => {
    load();
    expect(findClassicPage(document)).toBeUndefined();
  });
});

describe("isSignedIn", () => {
  it.each([
    { login: "", signedIn: false },
    { login: "octocat", signedIn: true },
  ])("is $signedIn when GitHub names the viewer '$login'", ({ login, signedIn }) => {
    loadClassicFixture(login);
    expect(isSignedIn(document)).toBe(signedIn);
  });
});

describe("viewerLogin", () => {
  it.each([
    { login: "", expected: undefined },
    { login: "octocat", expected: "octocat" },
  ])("is $expected when GitHub names the viewer '$login'", ({ login, expected }) => {
    loadClassicFixture(login);
    expect(viewerLogin(document)).toBe(expected);
  });
});

describe("reviewerShieldOf", () => {
  beforeEach(() => {
    document.body.innerHTML = conversationFixture;
  });

  it("finds each code-owner shield in the Reviewers sidebar, and no other sidebar button", () => {
    const buttons = document.querySelectorAll("#partial-discussion-sidebar button");
    const shields = [...buttons].map(reviewerShieldOf).filter((shield) => shield !== null);
    expect(shields.map(shieldOwner)).toEqual([
      "@excessive-dev/frontend",
      "@excessive-dev/platform",
    ]);
  });

  it("finds the shield GitHub draws for a member a team's review assignment picked, under the member's login", () => {
    document
      .querySelector(
        '#partial-discussion-sidebar form[id^="pull-request-reviewers-form-"] .css-truncate > div',
      )
      ?.insertAdjacentHTML(
        "beforeend",
        '<button name="button" type="button" id="assigned-codeowner-octocat" class="mr-2 btn-link muted-icon" aria-labelledby="tooltip-assigned"><span class="reviewers-status-icon"><svg class="octicon octicon-shield-lock"></svg></span></button><tool-tip id="tooltip-assigned" for="assigned-codeowner-octocat" popover="manual" class="sr-only position-absolute" aria-hidden="true" role="tooltip">octocat is a code owner automatically assigned from excessive-dev/frontend</tool-tip>',
      );

    const shield = reviewerShieldOf(
      document.querySelector("#assigned-codeowner-octocat svg") as Element,
    );

    expect(shield?.id).toBe("assigned-codeowner-octocat");
    expect(shield && shieldOwner(shield)).toBe("@octocat");
  });

  it("finds each code-owner shield in the PR overview's Reviewers list, named by its tooltip, and no other button there", () => {
    document.body.innerHTML = overviewConversation;

    const buttons = document.querySelectorAll('section[aria-label="Reviewers"] button');
    const shields = [...buttons].map(reviewerShieldOf).filter((shield) => shield !== null);

    expect(shields.map(shieldOwner)).toEqual([
      "@excessive-dev/frontend",
      "@excessive-dev/platform",
    ]);
  });
});

describe("findCommentAuthors", () => {
  const authorsOf = () =>
    findCommentAuthors(document).map(({ kind, token, name }) => ({
      kind,
      token,
      name: name.tagName,
      comment: name.closest('[id^="issue-"], [id^="pullrequestreview-"], [id^="discussion_r"]')?.id,
    }));

  describe("on the classic Conversation tab", () => {
    beforeEach(() => {
      document.body.innerHTML = commentsFixture;
    });

    it("finds one author per comment, naming the <strong> around the author link", () => {
      expect(authorsOf()).toEqual([
        { kind: "classic", token: "@sandbox-user", name: "STRONG", comment: "issue-5787665306" },
        {
          kind: "classic",
          token: "@sandbox-user",
          name: "STRONG",
          comment: "pullrequestreview-5477346551",
        },
        {
          kind: "classic",
          token: "@sandbox-user",
          name: "STRONG",
          comment: "discussion_r4236206972",
        },
        {
          kind: "classic",
          token: "@sandbox-user",
          name: "STRONG",
          comment: "pullrequestreview-5477346023",
        },
      ]);
    });

    it("names a deleted user's comment as @ghost", () => {
      const link = document.querySelector<HTMLAnchorElement>("a.author[href='/sandbox-user']");
      link?.setAttribute("href", "/ghost");
      if (link) link.textContent = "ghost";
      expect(findCommentAuthors(document)[0]?.token).toBe("@ghost");
    });

    it("finds an inline thread's author in a resolved, collapsed thread", () => {
      const thread = document.querySelector("review-thread-collapsible");
      thread?.setAttribute("data-resolved", "true");
      thread?.classList.remove("open");
      thread
        ?.querySelector('[data-target="review-thread-collapsible.body"]')
        ?.setAttribute("hidden", "");
      expect(authorsOf().map(({ comment }) => comment)).toContain("discussion_r4236206972");
    });

    it("finds the authors of a timeline item appended later", () => {
      const item = document.querySelector(".js-timeline-item")?.cloneNode(true);
      if (item) document.querySelector(".js-discussion")?.append(item);
      expect(findCommentAuthors(document)).toHaveLength(6);
    });
  });

  it("finds no authors in classic Files changed's review comments", () => {
    loadClassicCommentsFixture("");

    expect(findCommentAuthors(document)).toEqual([]);
  });

  describe("in the PR overview", () => {
    beforeEach(() => {
      document.body.innerHTML = overviewCommentsFixture;
    });

    it("finds one author per comment header, naming the author link, with or without its hovercard", () => {
      const authors = findCommentAuthors(document);
      expect(authors.map(({ name }) => name.closest('[data-testid="comment-header"]')?.id)).toEqual(
        ["issuecomment-1", "pullrequestreview-1", "discussion_r1", "discussion_r2"],
      );
      for (const { kind, token, name } of authors) {
        expect({ kind, token }).toEqual({ kind: "overview", token: "@sandbox-user" });
        expect(name.matches('a[data-testid="avatar-link"]')).toBe(true);
      }
    });
  });
});

describe("followOwnerSpots", () => {
  let controller: AbortController;
  beforeEach(() => {
    controller = new AbortController();
  });
  afterEach(() => controller.abort());
  // MutationObserver callbacks are microtasks.
  const flush = () => Promise.resolve();

  it("reports Reviewers rows, their headings, and comment authors together, now and after each change, until aborted", async () => {
    document.body.innerHTML = conversationFixture + commentsFixture;
    const onChange = vi.fn();
    followOwnerSpots(document, onChange, {
      findAuthors: findCommentAuthors,
      signal: controller.signal,
    });
    expect(onChange).toHaveBeenLastCalledWith({
      rows: expect.arrayContaining([expect.objectContaining({ kind: "classic" })]),
      authors: expect.arrayContaining([expect.objectContaining({ token: "@sandbox-user" })]),
      headings: [expect.objectContaining({ kind: "classic" })],
    });
    const before = onChange.mock.lastCall?.[0].authors.length;

    const item = document.querySelector(".js-discussion .js-timeline-item")?.cloneNode(true);
    if (item) document.querySelector(".js-discussion")?.append(item);
    await flush();
    expect(onChange.mock.lastCall?.[0].authors.length).toBeGreaterThan(before);

    controller.abort();
    const calls = onChange.mock.calls.length;
    document.body.append(document.createElement("div"));
    await flush();
    expect(onChange).toHaveBeenCalledTimes(calls);
  });

  it("reports the authors `findAuthors` finds, now and once a thread mounts", async () => {
    loadClassicFixture("");
    const onChange = vi.fn();
    followOwnerSpots(document, onChange, {
      findAuthors: findFilesCommentAuthors,
      signal: controller.signal,
    });
    expect(onChange.mock.lastCall?.[0].authors).toEqual([]);

    byId("files").insertAdjacentHTML("beforeend", COMMENT_THREADS.classic);
    await flush();

    expect(
      onChange.mock.lastCall?.[0].authors.map(({ token }: { token: string }) => token),
    ).toEqual(["@sandbox-user"]);
  });
});

describe("findFilesCommentAuthors", () => {
  it("finds a review comment's author on Files changed, at the name link", () => {
    loadCommentsFixture();

    expect(findFilesCommentAuthors(document)).toEqual([
      {
        kind: "overview",
        token: "@sandbox-user",
        name: document.querySelector('[data-testid="review-thread"] a[data-testid="avatar-link"]'),
      },
    ]);
  });

  it("finds a review comment's author on classic Files changed, at its bold wrapper", () => {
    loadClassicCommentsFixture("");

    expect(findFilesCommentAuthors(document)).toEqual([
      {
        kind: "classic",
        token: "@sandbox-user",
        name: document.querySelector("#files .review-comment h3 strong"),
      },
    ]);
  });

  it("leaves out the classic pull request header's author", () => {
    loadClassicCommentsFixture("");
    byId("partial-discussion-header").insertAdjacentHTML(
      "beforeend",
      '<a class="author Link--secondary text-bold" href="/other-user">other-user</a>',
    );

    expect(findFilesCommentAuthors(document).map(({ token }) => token)).toEqual(["@sandbox-user"]);
  });

  it.each([
    ["classic", commentsFixture],
    ["overview", overviewCommentsFixture],
  ])("finds none on the Conversation tab's %s comments", (_layout, markup) => {
    document.body.innerHTML = markup;

    expect(findFilesCommentAuthors(document)).toEqual([]);
  });
});

describe("findReviewersHeadings", () => {
  it.each([
    ["the classic sidebar's menu trigger", conversationFixture, "classic", "DETAILS"],
    ["the classic sidebar's plain heading", nodeConversation, "classic", "H3"],
    ["the PR overview's heading", overviewConversation, "overview", "H4"],
    ["the PR overview's heading over no reviewers", emptyOverviewConversation, "overview", "H4"],
  ])("finds %s", (_, page, kind, tag) => {
    document.body.innerHTML = page;

    const headings = findReviewersHeadings(document);

    expect(headings.map(({ kind, heading }) => [kind, heading.tagName])).toEqual([[kind, tag]]);
    expect(headings[0]?.heading.textContent).toContain("Reviewers");
  });

  it("finds nothing on Files changed", () => {
    loadFixture();
    expect(findReviewersHeadings(document)).toEqual([]);
  });
});

describe("findLayoutMenu", () => {
  const openLayoutMenu = (html: string): Element => {
    document.body.innerHTML = `<div id="__primerPortalRoot__">${html}</div>`;
    const list = document.querySelector('ul[role="menu"]');
    if (!list) throw new Error("fixture has no menu");
    return list;
  };
  const itemLabelled = (label: string) =>
    [...document.querySelectorAll('[role="menuitemradio"]')].find(
      (item) => item.textContent?.trim() === label,
    );

  it.each([
    { name: "a pull request's", html: prLayoutMenu },
    { name: "a commit's", html: commitLayoutMenu },
  ])(
    "finds both Layout items, the Layout group's parts, and the divider in $name menu",
    ({ html }) => {
      const list = openLayoutMenu(html);
      const heading = document.querySelector<HTMLElement>('[data-component="GroupHeadingWrap"]');
      const group = heading?.closest('[data-component="ActionList.Group"]');

      expect(findLayoutMenu(document)).toEqual({
        list,
        unified: itemLabelled("Unified"),
        split: itemLabelled("Split"),
        headedGroup: { group, heading, items: group?.querySelector('ul[role="group"]') },
        divider: list.querySelector('[data-component="ActionList.Divider"]'),
      });
      expect(heading?.textContent).toContain("Layout");
    },
  );

  it("copyMenuGroup copies its Layout group as an empty group headed by the given text", () => {
    openLayoutMenu(prLayoutMenu);
    const menu = findLayoutMenu(document);
    const headedGroup = menu?.headedGroup;
    if (!menu || !headedGroup) throw new Error("fixture menu has no headed group");
    const before = menu.list.outerHTML;

    const { group, list, heading } = copyMenuGroup({ headedGroup }, "gh-prism");

    expect(heading.textContent).toBe("gh-prism");
    expect(group.querySelector('[data-component="GroupHeadingWrap"]')?.contains(heading)).toBe(
      true,
    );
    expect(group.querySelector('ul[role="group"][aria-label="gh-prism"]')).toBe(list);
    expect(list.children).toHaveLength(0);
    expect(menu.list.outerHTML).toBe(before);
  });

  it("copies a Layout group and divider that the diff view control hid as shown", () => {
    openLayoutMenu(prLayoutMenu);
    const menu = findLayoutMenu(document);
    const { headedGroup, divider } = menu ?? {};
    if (!headedGroup || !divider) throw new Error("fixture menu lacks its group or divider");
    for (const part of [headedGroup.group, headedGroup.heading, headedGroup.items, divider])
      part.setAttribute("hidden", "");

    const { group } = copyMenuGroup({ headedGroup }, "gh-prism");

    expect(group.querySelectorAll("[hidden]")).toHaveLength(0);
    expect(group.hasAttribute("hidden")).toBe(false);
    expect(copyMenuDivider({ divider }).hasAttribute("hidden")).toBe(false);
  });

  it("finds the Layout menu behind another open menu", () => {
    openLayoutMenu(`<ul role="menu"><li role="menuitem">Other</li></ul>${prLayoutMenu}`);

    expect(findLayoutMenu(document)?.unified).toBe(itemLabelled("Unified"));
  });

  it("is undefined with no menu open", () => {
    expect(findLayoutMenu(document)).toBeUndefined();
  });

  it("is undefined when the menu lacks the Split item", () => {
    openLayoutMenu(prLayoutMenu);
    itemLabelled("Split")?.remove();

    expect(findLayoutMenu(document)).toBeUndefined();
  });
});

describe("findCompactLineHeight", () => {
  const openLayoutMenu = (html: string): LayoutMenu => {
    document.body.innerHTML = `<div id="__primerPortalRoot__">${html}</div>`;
    const menu = findLayoutMenu(document);
    if (!menu) throw new Error("fixture has no layout menu");
    return menu;
  };

  it.each([
    { name: "a pull request's", html: prLayoutMenu },
    { name: "a commit's", html: commitLayoutMenu },
  ])("finds Compact line height in $name menu", ({ html }) => {
    const menu = openLayoutMenu(html);

    expect(findCompactLineHeight(menu)?.textContent?.trim()).toBe("Compact line height");
    expect(findCompactLineHeight(menu)?.getAttribute("role")).toBe("menuitemcheckbox");
  });

  it("is undefined when the menu has no Compact line height", () => {
    const menu = openLayoutMenu(prLayoutMenu);
    for (const label of document.querySelectorAll('[data-component="ActionList.Item.Label"]'))
      if (label.textContent === "Compact line height") label.textContent = "Something else";

    expect(findCompactLineHeight(menu)).toBeUndefined();
  });
});

describe("menuEntry", () => {
  it("shows a subtitle under its label and describes the item by it", () => {
    document.body.innerHTML = `<div id="__primerPortalRoot__">${prLayoutMenu}</div>`;
    const menu = findLayoutMenu(document);
    const template = menu && findCompactLineHeight(menu);
    if (!template) throw new Error("fixture has no Compact line height");

    const item = menuEntry(template, {
      id: "entry",
      text: "Label",
      subtitle: "More words",
      role: "menuitemcheckbox",
      checked: false,
      pick: () => {},
    });

    const subtitle = item.querySelector("#entry--description");
    expect(subtitle?.textContent).toBe("More words");
    expect(item.getAttribute("aria-describedby")).toBe("entry--description");
    expect(item.querySelector("#entry--label")?.textContent).toBe("Label");
  });
});

describe("followLayoutMenu", () => {
  it("reports the menu as it opens and aborts closed once it closes", async () => {
    const controller = new AbortController();
    const onOpen = vi.fn<(menu: LayoutMenu, closed: AbortSignal) => void>();
    followLayoutMenu(document, onOpen, { signal: controller.signal });

    document.body.innerHTML = `<div id="__primerPortalRoot__">${prLayoutMenu}</div>`;
    await Promise.resolve();
    const opened = onOpen.mock.calls[0];
    document.body.innerHTML = "";
    await Promise.resolve();
    controller.abort();

    expect(onOpen).toHaveBeenCalledOnce();
    expect(opened?.[0].list).toBe(onOpen.mock.calls[0]?.[0].list);
    expect(onOpen.mock.calls[0]?.[1].aborted).toBe(true);
  });
});

describe("findLayoutGroup", () => {
  const openLayoutMenu = (html: string) => {
    document.body.innerHTML = `<div id="__primerPortalRoot__">${html}</div>`;
    const menu = findLayoutMenu(document);
    if (!menu) throw new Error("fixture has no Layout menu");
    return menu;
  };
  const groupOf = (item: Element) => item.closest('[data-component="ActionList.Group"]');

  it.each([
    { name: "a pull request's", html: prLayoutMenu, next: "Whitespace changes" },
    { name: "a commit's", html: commitLayoutMenu, next: "Minimize comments" },
  ])("finds the Layout group's parts and the item after them in $name menu", ({ html, next }) => {
    const menu = openLayoutMenu(html);

    const found = findLayoutGroup(menu);

    const group = groupOf(menu.unified);
    expect(found?.parts).toEqual([group, group?.nextElementSibling, menu.unified, menu.split]);
    expect(group?.nextElementSibling?.getAttribute("data-component")).toBe("ActionList.Divider");
    expect(
      found?.firstOther.querySelector("[data-component='ActionList.Item.Label']")?.textContent,
    ).toBe(next);
  });

  it("is undefined when the group holds an item besides Unified and Split", () => {
    const menu = openLayoutMenu(prLayoutMenu);
    menu.split.after(menu.split.cloneNode(true));

    expect(findLayoutGroup(menu)).toBeUndefined();
  });

  it("is undefined when no divider follows the group", () => {
    const menu = openLayoutMenu(prLayoutMenu);
    groupOf(menu.unified)?.nextElementSibling?.remove();

    expect(findLayoutGroup(menu)).toBeUndefined();
  });

  it("is undefined when the group is not the menu's first", () => {
    const menu = openLayoutMenu(prLayoutMenu);
    menu.list.prepend(menu.list.lastElementChild as Element);

    expect(findLayoutGroup(menu)).toBeUndefined();
  });

  it("is undefined when the two items sit in different groups", () => {
    const menu = openLayoutMenu(prLayoutMenu);
    menu.list.lastElementChild?.querySelector("ul")?.append(menu.split);

    expect(findLayoutGroup(menu)).toBeUndefined();
  });

  it("is undefined when the menu holds no item outside the group", () => {
    const menu = openLayoutMenu(prLayoutMenu);
    for (const item of menu.list.querySelectorAll('[role^="menuitem"]'))
      if (item !== menu.unified && item !== menu.split) item.remove();

    expect(findLayoutGroup(menu)).toBeUndefined();
  });
});

describe("findFilterMenu", () => {
  const ownedItem = (list: Element) =>
    list.querySelector('[role="menuitemradio"][aria-keyshortcuts="o"]');

  it("finds the menu with GitHub's owned-by item when you own a file", () => {
    const list = openFilterMenu("owner");
    const item = ownedItem(list);
    const heading = list.querySelector('[data-component="GroupHeadingWrap"]');
    const group = heading?.closest('[data-component="ActionList.Group"]');

    expect(findFilterMenu(document)).toEqual({
      list,
      divider: list.querySelector('[data-component="ActionList.Divider"]'),
      ownedByYou: { item, group: item?.closest('[data-component="ActionList.Group"]') },
      headedGroup: { group, heading, items: group?.querySelector('ul[role="group"]') },
      item: list.querySelector('[data-component="ActionList.Item"]'),
    });
  });

  it("finds the menu without an owned-by item when you own no file", () => {
    const list = openFilterMenu("notOwner");

    const menu = findFilterMenu(document);

    expect(menu?.list).toBe(list);
    expect(menu?.ownedByYou).toBeUndefined();
  });

  it("is undefined with no menu open", () => {
    expect(findFilterMenu(document)).toBeUndefined();
  });

  it("is undefined when the menu belongs to no filter-row button", () => {
    openFilterMenu("owner").setAttribute("aria-labelledby", "elsewhere");

    expect(findFilterMenu(document)).toBeUndefined();
  });

  it("is undefined when the owned-by group holds another item", () => {
    const item = ownedItem(openFilterMenu("owner"));
    item?.after(document.createElement("li"));
    item?.nextElementSibling?.setAttribute("role", "menuitemcheckbox");

    expect(findFilterMenu(document)).toBeUndefined();
  });

  it.each([
    ["divider", '[data-component="ActionList.Divider"]'],
    ["heading", '[data-component="GroupHeadingWrap"]'],
    ["headed group's list", '[data-component="GroupHeadingWrap"] + ul[role="group"]'],
    ["checkmark", '[data-component="ActionList.Selection"]'],
    ["label", '[data-component="ActionList.Item.Label"]'],
  ])("is undefined without a %s", (_, part) => {
    const list = openFilterMenu("owner");
    for (const el of list.querySelectorAll(part)) el.remove();

    expect(findFilterMenu(document)).toBeUndefined();
  });
});

describe("followFilterMenu", () => {
  let controller: AbortController;
  const onOpen = vi.fn<(menu: FilterMenu, closed: AbortSignal) => void>();

  beforeEach(() => {
    controller = new AbortController();
    onOpen.mockReset();
  });

  afterEach(() => controller.abort());

  const flush = () => Promise.resolve();
  const follow = () => followFilterMenu(document, onOpen, { signal: controller.signal });

  it("reports a menu already open", () => {
    const list = openFilterMenu("owner");

    follow();

    expect(onOpen).toHaveBeenCalledOnce();
    expect(onOpen.mock.calls[0]?.[0].list).toBe(list);
  });

  it("reports a menu as it opens", async () => {
    follow();

    const list = openFilterMenu("notOwner");
    await flush();

    expect(onOpen.mock.calls[0]?.[0].list).toBe(list);
  });

  it("aborts closed once the menu closes", async () => {
    follow();
    openFilterMenu("owner");
    await flush();

    closeFilterMenu();
    await flush();

    expect(onOpen.mock.calls[0]?.[1].aborted).toBe(true);
  });

  it("reports the menu again on reopen", async () => {
    follow();
    openFilterMenu("owner");
    await flush();

    closeFilterMenu();
    await flush();
    openFilterMenu("owner");
    await flush();

    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("re-reports an open menu once GitHub's owned-by item appears in it", async () => {
    const list = openFilterMenu("notOwner");
    follow();

    addOwnedByGroup(list);
    await flush();

    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(onOpen.mock.calls[0]?.[1].aborted).toBe(true);
    expect(onOpen.mock.calls[1]?.[0].ownedByYou).toBeDefined();
  });

  it("stops reporting once its signal aborts", async () => {
    follow();

    controller.abort();
    openFilterMenu("owner");
    await flush();

    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe("copyMenuGroup and copyMenuItem", () => {
  const openMenu = (): FilterMenu => {
    openFilterMenu("owner");
    const menu = findFilterMenu(document);
    if (!menu) throw new Error("fixture menu is unrecognized");
    return menu;
  };

  it("copyMenuGroup yields an empty headed group", () => {
    const menu = openMenu();
    const before = menu.list.outerHTML;

    const { group, list } = copyMenuGroup(menu, "Owners");

    expect(group.dataset.component).toBe("ActionList.Group");
    expect(group.querySelector('[data-component="GroupHeadingWrap"]')?.textContent).toBe("Owners");
    expect(group.querySelector('ul[role="group"]')).toBe(list);
    expect(list.getAttribute("aria-label")).toBe("Owners");
    expect(list.children).toHaveLength(0);
    expect(menu.list.outerHTML).toBe(before);
  });

  it("copyMenuItem yields a blank item that keeps GitHub's checkmark", () => {
    const menu = openMenu();
    const before = menu.list.outerHTML;

    const { item, label } = copyMenuItem(menu.item);

    expect(item.tagName).toBe("LI");
    for (const attr of ["id", "aria-keyshortcuts", "aria-checked"]) {
      expect(item.hasAttribute(attr)).toBe(false);
    }
    expect(label.textContent).toBe("");
    expect(item.querySelector('[data-component="ActionList.Selection"] svg')).not.toBeNull();
    expect(item.querySelector('[data-component="ActionList.TrailingVisual"]')).toBeNull();
    expect(menu.list.outerHTML).toBe(before);
  });
});

describe("isPublicRepo", () => {
  const REPO = { owner: "octocat", repo: "hello-world" };
  const meta = (name: string, content: string) =>
    `<meta name="octolytics-dimension-repository_${name}" content="${content}">`;

  it.each([
    {
      case: "public, its own nwo in another case",
      metas: meta("public", "true") + meta("nwo", "Octocat/Hello-World"),
      isPublic: true,
    },
    {
      case: "private",
      metas: meta("public", "false") + meta("nwo", "octocat/hello-world"),
      isPublic: false,
    },
    { case: "the metas are missing", metas: "", isPublic: false },
    {
      case: "public, another repo's nwo",
      metas: meta("public", "true") + meta("nwo", "octocat/other"),
      isPublic: false,
    },
  ])("is $isPublic when $case", ({ metas, isPublic }) => {
    document.head.innerHTML = metas;
    expect(isPublicRepo(document, REPO)).toBe(isPublic);
  });
});

describe("readChangedFiles", () => {
  const file = (path: string) => {
    const found = readChangedFiles(document).find((f) => f.path === path);
    if (!found) throw new Error(`no changed file ${path}`);
    return found;
  };

  it("lists the shown files in tree order", () => {
    expect(readChangedFiles(document).map((f) => f.path)).toEqual(PATHS);
  });

  it("marks only the current file active", () => {
    expect(
      readChangedFiles(document)
        .filter((f) => f.active)
        .map((f) => f.path),
    ).toEqual(["src/lib.rs"]);
  });

  it("exposes the row's status", () => {
    expect(file("src/helpers.rs").status).toBe("renamed");
  });

  it("exposes the comment visual only where there are comments", () => {
    expect(
      readChangedFiles(document)
        .filter((f) => f.comments)
        .map((f) => f.path),
    ).toEqual(["src/engine.rs"]);
    expect(file("src/engine.rs").comments?.textContent).toBe("1");
  });

  it("carries the row's diff link", () => {
    expect(file("src/engine.rs").link.getAttribute("href")).toMatch(/^#diff-/);
  });
});

describe("observeTree", () => {
  let controller: AbortController;
  const onChange = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    controller = new AbortController();
    onChange.mockReset();
  });

  afterEach(() => {
    controller.abort();
    vi.useRealTimers();
  });

  // MutationObserver callbacks are microtasks; flush them before advancing timers.
  const flush = () => vi.advanceTimersByTimeAsync(0);

  it("debounces a burst into one call after the last mutation", async () => {
    const srcRow = byId("src");
    observeTree(byId("pr-file-tree"), onChange, { signal: controller.signal });

    srcRow.append(document.createElement("li"));
    await flush();
    await vi.advanceTimersByTimeAsync(10);

    srcRow.append(document.createElement("li"));
    await flush();
    await vi.advanceTimersByTimeAsync(49);
    expect(onChange).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    expect(onChange).toHaveBeenCalledOnce();
  });

  it("reacts to the active file changing", async () => {
    observeTree(byId("pr-file-tree"), onChange, { signal: controller.signal });
    byId("src/lib.rs").removeAttribute("aria-current");
    await vi.advanceTimersByTimeAsync(100);
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("ignores unwatched attributes", async () => {
    observeTree(byId("pr-file-tree"), onChange, { signal: controller.signal });
    byId("src/lib.rs").setAttribute("tabindex", "-1");
    await vi.advanceTimersByTimeAsync(100);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("ignores mutations inside the ignored node", async () => {
    const ignored = document.createElement("nav");
    byId("pr-file-tree").append(ignored);
    observeTree(byId("pr-file-tree"), onChange, { signal: controller.signal, ignore: ignored });
    ignored.append(document.createElement("a"));
    await vi.advanceTimersByTimeAsync(100);

    expect(onChange).not.toHaveBeenCalled();
  });

  it("stops once aborted", async () => {
    observeTree(byId("pr-file-tree"), onChange, { signal: controller.signal });
    controller.abort();
    byId("src").append(document.createElement("li"));
    await vi.advanceTimersByTimeAsync(100);

    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("observeDiffs", () => {
  let controller: AbortController;
  const onChange = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    controller = new AbortController();
    onChange.mockReset();
  });

  afterEach(() => {
    controller.abort();
    vi.useRealTimers();
  });

  it("calls once after a diff mounts in the list", async () => {
    observeDiffs(diffList(), onChange, { signal: controller.signal });
    diffList().append(document.createElement("div"));
    await vi.advanceTimersByTimeAsync(100);
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("calls once after a diff unmounts from the list", async () => {
    observeDiffs(diffList(), onChange, { signal: controller.signal });
    byId(ENGINE_DIFF).remove();
    await vi.advanceTimersByTimeAsync(100);
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("ignores attribute changes inside a diff", async () => {
    observeDiffs(diffList(), onChange, { signal: controller.signal });
    byId(ENGINE_DIFF).setAttribute("data-collapsed", "true");
    await vi.advanceTimersByTimeAsync(100);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("stops once aborted", async () => {
    observeDiffs(diffList(), onChange, { signal: controller.signal });
    controller.abort();
    diffList().append(document.createElement("div"));
    await vi.advanceTimersByTimeAsync(100);

    expect(onChange).not.toHaveBeenCalled();
  });

  it("never calls when handed an already-aborted signal", async () => {
    controller.abort();
    observeDiffs(diffList(), onChange, { signal: controller.signal });
    diffList().append(document.createElement("div"));
    await vi.advanceTimersByTimeAsync(100);

    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("findDiff", () => {
  it("finds the mounted diff for a file's link", () => {
    expect(findDiff(foundPage(), linkTo("src/engine.rs"))).toBe(byId(ENGINE_DIFF));
  });

  it("is null while a file's diff is unmounted", () => {
    expect(findDiff(foundPage(), linkTo("docs/guide.md"))).toBeNull();
  });

  it("is null for a diff with the same id outside the diff list", () => {
    const stray = document.createElement("div");
    stray.id = "diff-c2a0fff5575ebf83634ea4da334a24d52775bcef6700ed6f9d0bc4e3db79e42a";
    document.body.append(stray);
    expect(findDiff(foundPage(), linkTo("src/helpers.rs"))).toBeNull();
  });
});

describe("findDiffList", () => {
  it("finds the list that holds each file's entry", () => {
    expect(findDiffList(foundPage())).toBe(byId(ENGINE_DIFF).parentElement?.parentElement);
  });
});

describe("diffEntryOf", () => {
  const entryOf = (anchor: string) => {
    const page = foundPage();
    const list = findDiffList(page);
    if (!list) throw new Error("fixture has no diff list");
    return diffEntryOf(page, list, anchor);
  };

  it("finds the list's child that holds a file's diff", () => {
    expect(entryOf(ENGINE_DIFF)).toBe(byId(ENGINE_DIFF).parentElement);
  });

  it("is null when the diff sits deeper than the list's child", () => {
    const diff = byId(ENGINE_DIFF);
    const wrapper = document.createElement("div");
    diff.replaceWith(wrapper);
    wrapper.append(diff);

    expect(entryOf(ENGINE_DIFF)).toBeNull();
  });
});

const filterOptionsButton = (root: ParentNode) => {
  const button = root.querySelector('#diff-file-tree-filter [aria-label="Filter options"]');
  if (!button) throw new Error("fixture has no filter-options button");
  return button;
};

const virtualize = (page: FilesPage) => {
  page.diffs.insertAdjacentHTML("beforeend", '<div data-index="0"><div role="region"></div></div>');
};

describe("the pull request kind", () => {
  const statusOf = (path: string) =>
    readChangedFiles(document).find((f) => f.path === path)?.status;
  const toggleButton = () => {
    const button = document.querySelector('[class*="RegularTreeToggle"]');
    if (!button) throw new Error("fixture has no tree toggle");
    return button;
  };

  it("finds the header's lines-changed counter", () => {
    expect(findDiffstat(headerOf(foundPage()))?.textContent).toContain("+1,604");
  });

  it("finds the filter row's child holding the filter-options button", () => {
    expect(findFilterOptions(foundPage())).toBe(filterOptionsButton(document).parentElement);
  });

  it("finds the docked sidebar's filter options while the overlay is open", () => {
    const dockedFilterOptions = filterOptionsButton(byId("pr-file-tree")).parentElement;
    openOverlay();
    expect(findFilterOptions(foundPage())).toBe(dockedFilterOptions);
  });

  it("finds the toolbar's tree toggle", () => {
    expect(findTreeToggle(foundPage())).toBe(toggleButton().parentElement);
  });

  it("finds the toolbar row holding the tree toggle", () => {
    expect(findFilesToolbar(foundPage())).toBe(toggleButton().closest("section"));
  });

  it("findLayoutGear finds the toolbar's gear", () => {
    const toolbar = findFilesToolbar(foundPage());
    if (!toolbar) throw new Error("fixture has no toolbar");
    toolbar.outerHTML = prToolbar;

    const gear = findLayoutGear(foundPage());

    expect(gear?.tagName).toBe("BUTTON");
    expect(gear?.getAttribute("aria-haspopup")).toBe("true");
    expect(findFilesToolbar(foundPage())?.contains(gear ?? null)).toBe(true);
    expect(document.getElementById(gear?.getAttribute("aria-labelledby") ?? "")?.textContent).toBe(
      "Diff settings",
    );
  });

  it("findLayoutGear reads undefined while the toolbar has no gear", () => {
    expect(findLayoutGear(foundPage())).toBeUndefined();
  });

  it("takes the regular tree toggle as collapsing the tree in place", () => {
    expect(treeToggleButtonOf(foundPage(), toggleButton())).toBe(toggleButton());
  });

  it("does not take the narrow layout's toggle as collapsing the tree", () => {
    const narrow = document.querySelector('[class*="MobileTreeToggle"]');
    if (!narrow) throw new Error("fixture has no narrow tree toggle");
    expect(treeToggleButtonOf(foundPage(), narrow)).toBeNull();
  });

  it("selects the diff list entry holding a file's diff", () => {
    expect(document.querySelector(prPage.diffEntry(ENGINE_DIFF))).toBe(
      byId(ENGINE_DIFF).parentElement,
    );
  });

  it("selects its diff list", () => {
    expect(document.querySelector(prPage.diffList)).toBe(
      byId(ENGINE_DIFF).parentElement?.parentElement,
    );
  });

  it("selects each entry holding a diff", () => {
    expect([...document.querySelectorAll(prPage.diffEntries)]).toEqual([
      byId(ENGINE_DIFF).parentElement,
    ]);
  });

  it("reads a row's status from its octicon", () => {
    expect(statusOf("src/helpers.rs")).toBe("renamed");
    expect(statusOf("src/engine.rs")).toBe("modified");
  });

  it("is reorderable until GitHub virtualizes its diffs", () => {
    const page = foundPage();
    expect(reorderable(page)).toBe(true);
    virtualize(page);
    expect(reorderable(page)).toBe(false);
  });
});

describe("the commit kind", () => {
  const diffs = () => byId("diff-content-parent");

  beforeEach(() => {
    loadCommitFixture();
  });

  it("finds the sidebar, tree, and diff list", () => {
    expect(findFilesPage(document)).toEqual({
      kind: commitPage,
      sidebar: byId("diff_file_tree"),
      tree: document.querySelector('ul[role="tree"]'),
      diffs: diffs(),
    });
  });

  it.each([
    ["lists", "feat: order the diffs like the sidebar"],
    ["sha", 'Revert "Use internal Apple codesign action (#14437)"'],
    ["mention", "Refactor CopilotReplacer logic based on PR feedback"],
    ["links", "chore(deps): Bump the codeql-actions group with 2 updates"],
  ] as const)("finds the %s message's box, title, and body", (card, title) => {
    loadCommitFixture(card);
    const box = document.querySelector('[class*="commitMessageContainer__"]');
    expect(findCommitMessage(foundPage())).toEqual({
      box,
      title: box?.firstElementChild?.firstElementChild,
      body: document.querySelector(".extended-commit-description-container"),
    });
    expect(findCommitMessage(foundPage())?.title.textContent).toBe(title);
    expect(findCommitMessage(foundPage())?.body).not.toBeNull();
  });

  it("finds a subject-only message's title with no body", () => {
    loadCommitFixture("subject");
    const message = findCommitMessage(foundPage());
    expect(message?.title.textContent).toBe("Replace msgpack with a minimal node ID encoder");
    expect(message?.body).toBeNull();
  });

  it("finds no message box while the page has none", () => {
    expect(findCommitMessage(foundPage())).toBeUndefined();
  });

  it("finds a message box only on a commit's page", () => {
    loadFixture();
    expect(findCommitMessage(foundPage())).toBeUndefined();
    document.body.insertAdjacentHTML("afterbegin", COMMIT_MESSAGES.sha);
    expect(findCommitMessage(foundPage())).toBeUndefined();
  });

  it("reads the commit's parent from the card's row naming its parents and SHA", () => {
    loadCommitFixture("sha");

    const header = findCommitHeader(foundPage());

    expect(header?.row).toBe(document.querySelector('[class*="commitBranchContainer__"] > pre'));
    expect(header?.parent).toBe("9eb4db2ba89017ea9dbcaed4f712dc4881f7f37b");
  });

  // Trimmed from github.com/cli/cli/commit/0cf1092 and octocat/Hello-World/commit/553c207.
  it.each([
    [
      "a merge's first parent",
      '2 parents <a data-hotkey="p" href="/cli/cli/commit/9eb4db2ba89017ea9dbcaed4f712dc4881f7f37b">9eb4db2</a> + <a data-hotkey="o" href="/cli/cli/commit/189706bccb1686c68fb73c5bd9013358320a9e71">189706b</a>',
      "9eb4db2ba89017ea9dbcaed4f712dc4881f7f37b",
    ],
    ["no parent for a root commit", "0 parents <!-- -->", undefined],
  ])("reads %s", (_, parents, parent) => {
    loadCommitFixture("sha");
    const row = document.querySelector('[class*="commitBranchContainer__"] > pre');
    if (!row) throw new Error("fixture has no parents row");
    row.innerHTML = `${parents} commit <span class="fgColor-default">0cf1092</span>`;

    expect(findCommitHeader(foundPage())).toEqual({ row, parent });
  });

  it("finds no parents row while the page has none, or on a pull request's page", () => {
    expect(findCommitHeader(foundPage())).toBeUndefined();

    loadFixture();
    document.body.insertAdjacentHTML("afterbegin", COMMIT_MESSAGES.sha);
    expect(findCommitHeader(foundPage())).toBeUndefined();
  });

  it("finds the row its message column joins", () => {
    expect(findCommitColumnRow(foundPage())).toBe(
      document.querySelector('[class*="PageLayout-PageLayoutContent"]'),
    );
  });

  it("finds no row for a message column on a pull request's page", () => {
    loadFixture();
    expect(findCommitColumnRow(foundPage())).toBeUndefined();
  });

  it("finds no row for a message column while the page has none", () => {
    const row = document.querySelector('[class*="PageLayout-PageLayoutContent"]');
    row?.replaceWith(...row.childNodes);
    expect(findCommitColumnRow(foundPage())).toBeUndefined();
  });

  it("finds the header's lines-changed counter", () => {
    expect(findDiffstat(headerOf(foundPage()))?.textContent).toContain("+165");
  });

  it("finds the filter row's child holding the filter-options button", () => {
    expect(findFilterOptions(foundPage())).toBe(filterOptionsButton(document).parentElement);
  });

  it("finds the diffs' toolbar row, not the copy inside the sidebar", () => {
    const toggle = diffs().querySelector('[aria-controls="diff_file_tree"]');

    expect(findFilesToolbar(foundPage())).toBe(toggle?.parentElement?.parentElement);
  });

  it("findLayoutGear finds the diffs' gear, not the copy inside the sidebar", () => {
    const toolbar = findFilesToolbar(foundPage());
    if (!toolbar) throw new Error("fixture has no toolbar");
    toolbar.outerHTML = commitToolbar;
    const gear = findFilesToolbar(foundPage())?.querySelector("button:has(.octicon-gear)");
    if (!gear) throw new Error("capture has no gear");
    byId("diff_file_tree").append(gear.cloneNode(true));

    expect(findLayoutGear(foundPage())).toBe(gear);
    expect(document.getElementById(gear.getAttribute("aria-labelledby") ?? "")?.textContent).toBe(
      "Open diff view settings",
    );
  });

  it("finds the toolbar's tree toggle, not the copy inside the sidebar", () => {
    expect(findTreeToggle(foundPage())).toBe(
      document.querySelector('#diff-content-parent [aria-controls="diff_file_tree"]')
        ?.parentElement,
    );
  });

  it("takes the in-place toggle, not the narrow layout's, as collapsing the tree", () => {
    const [narrow, regular] = diffs().querySelectorAll('[aria-controls="diff_file_tree"]');
    if (!narrow || !regular) throw new Error("fixture has no tree toggles");
    expect(treeToggleButtonOf(foundPage(), regular)).toBe(regular);
    expect(treeToggleButtonOf(foundPage(), narrow)).toBeNull();
  });

  it("selects the diff list entry holding a file's diff", () => {
    expect(document.querySelector(commitPage.diffEntry(LAUNCHER_DIFF))).toBe(
      document.querySelector('[role="region"]')?.parentElement,
    );
  });

  it("selects its diff list", () => {
    expect(document.querySelector(commitPage.diffList)).toBe(
      document.querySelector('[role="region"]')?.parentElement?.parentElement,
    );
  });

  it("selects each entry holding a diff", () => {
    expect([...document.querySelectorAll(commitPage.diffEntries)]).toEqual(
      [...diffs().querySelectorAll('[role="region"]')].map((region) => region.parentElement),
    );
  });

  it("appends to its diff list ahead of the comments", () => {
    const node = document.createElement("div");
    appendToDiffs(foundPage(), node);
    expect(node.nextElementSibling).toBe(byId("comments"));
  });

  it("reads a row's status from its octicon", () => {
    expect(readChangedFiles(document).find((f) => f.path === "bin/caret-launcher")?.status).toBe(
      "modified",
    );
  });

  it("is reorderable until GitHub virtualizes its diffs", () => {
    const page = foundPage();
    expect(reorderable(page)).toBe(true);
    virtualize(page);
    expect(reorderable(page)).toBe(false);
  });

  it("finds a file's diff, which has no id, by its header's link", () => {
    expect(findDiff(foundPage(), linkTo("bin/caret-launcher"))).toBe(
      document.querySelector('[role="region"]'),
    );
  });

  it("finds its diff list", () => {
    expect(findDiffList(foundPage())).toBe(
      document.querySelector('[role="region"]')?.parentElement?.parentElement,
    );
  });

  it("finds the entry that holds a file's diff", () => {
    const region = document.querySelector('[role="region"]');
    const page = foundPage();
    const list = findDiffList(page);
    if (!list) throw new Error("commit fixture lacks its diff list");

    expect(diffEntryOf(page, list, LAUNCHER_DIFF)).toBe(region?.parentElement);
  });

  it("finds no diff for a file whose diff is unmounted", () => {
    expect(findDiff(foundPage(), linkTo("src/adapters/opencode/paths.ts"))).toBeNull();
  });
});

describe("mountedDiffs", () => {
  const agreesWithFindDiff = () => {
    const page = foundPage();
    const mounted = mountedDiffs(page);
    const expected = new Map(
      readChangedFiles(page.sidebar).flatMap((file) => {
        const diff = findDiff(page, file.link);
        return diff ? [[file.link.hash.slice(1), diff] as const] : [];
      }),
    );

    expect(mounted.size).toBeGreaterThan(0);
    expect(mounted).toEqual(expected);
  };

  it("keys each mounted region of a pull request by its file's anchor", () => {
    loadFixture();
    agreesWithFindDiff();
  });

  it("keys each mounted region of a commit by its file's anchor", () => {
    loadCommitFixture();
    agreesWithFindDiff();
  });
});

describe("coveredTop", () => {
  it("is the sticky file header's top", () => {
    loadFixture();
    const region = byId(ENGINE_DIFF);
    const header = document.createElement("div");
    header.className = "diffHeaderWrapper__abc";
    header.style.top = "66px";
    region.prepend(header);

    expect(coveredTop(foundPage())).toBe(66);
  });

  it("is 0 when the file header's top is negative", () => {
    loadFixture();
    const header = document.createElement("div");
    header.className = "diffHeaderWrapper__abc";
    header.style.top = "-597px";
    byId(ENGINE_DIFF).prepend(header);

    expect(coveredTop(foundPage())).toBe(0);
  });

  it("is 0 with no file header mounted", () => {
    loadFixture();
    for (const header of document.querySelectorAll('[class*="diffHeaderWrapper__"]'))
      header.remove();

    expect(coveredTop(foundPage())).toBe(0);
  });
});

/** Two file regions under one diffs container, each a header and a card, as GitHub mounts them. */
function mountHeaders(...headerStyles: string[]): HTMLElement {
  const diffs = document.createElement("div");
  diffs.innerHTML = headerStyles
    .map(
      (style) =>
        `<div role="region"><div class="diffHeaderWrapper__abc" style="${style}"></div><div class="card"><table></table></div></div>`,
    )
    .join("");
  document.body.replaceChildren(diffs);
  return diffs;
}

describe("stuckHeaderTop", () => {
  it("is the top of a header GitHub has made sticky, past one it has not", () => {
    const diffs = mountHeaders("position: relative; top: 0px", "position: sticky; top: 108px");

    expect(stuckHeaderTop(diffs)).toBe(108);
  });

  it("is undefined while no header is sticky", () => {
    const diffs = mountHeaders("position: relative; top: 0px");

    expect(stuckHeaderTop(diffs)).toBeUndefined();
  });
});

describe("stickyHeaderOf", () => {
  it("is the header of the file whose card holds the node", () => {
    const diffs = mountHeaders("", "");
    const [, second] = diffs.querySelectorAll("table");
    if (!second) throw new Error("no second table");

    expect(stickyHeaderOf(second)).toBe(diffs.querySelectorAll(".diffHeaderWrapper__abc")[1]);
  });

  it("is null outside a file", () => {
    mountHeaders("");

    expect(stickyHeaderOf(document.body)).toBeNull();
  });
});

const toggleIn = (anchor: string): Element => {
  const toggle = byId(anchor).querySelector('button[aria-label$="Viewed"]');
  if (!toggle) throw new Error(`no Viewed toggle in #${anchor}`);
  return toggle;
};

describe("the signed-in Viewed fixtures", () => {
  it("are Files pages with diff entries", () => {
    for (const load of [loadViewedFixture, loadViewedCommitFilterFixture]) {
      load();

      expect(findFilesPage(document)?.kind).toBe(prPage);
      expect(document.querySelectorAll(prPage.diffEntries).length).toBeGreaterThan(0);
    }
  });
});

describe("findFileDiffstat", () => {
  const countsByAnchor = () =>
    new Map(
      [...mountedDiffs(foundPage())].map(([anchor, region]) => [
        anchor,
        findFileDiffstat(region)?.querySelector(".sr-only")?.textContent ?? null,
      ]),
    );

  it("finds each counted pull request header's counts row", () => {
    loadViewedFixture();

    expect(countsByAnchor()).toEqual(
      new Map([
        [VIEWED_APP_TOML, null],
        [VIEWED_LIB_RS, "Lines changed: 12 additions & 4 deletions"],
        [VIEWED_CARGO_LOCK, "Lines changed: 0 additions & 5 deletions"],
      ]),
    );
  });

  it("finds each commit header's counts row", () => {
    loadCommitFixture();

    expect([...countsByAnchor().values()]).toEqual([
      "Lines changed: 36 additions & 8 deletions",
      "Lines changed: 39 additions & 0 deletions",
    ]);
  });
});

describe("fileCountsOf", () => {
  it("returns the row's counts and none of its squares", () => {
    loadViewedFixture();
    const row = findFileDiffstat(byId(VIEWED_LIB_RS));
    if (!row) throw new Error("no counts row");

    expect(fileCountsOf(row).map((span) => span.textContent)).toEqual([
      "+12",
      "-4",
      "Lines changed: 12 additions & 4 deletions",
    ]);
  });
});

describe("readViewed", () => {
  it("reads each mounted header's Viewed toggle", () => {
    loadViewedFixture();

    expect(readViewed(foundPage())).toEqual(
      new Map([
        [VIEWED_APP_TOML, true],
        [VIEWED_LIB_RS, false],
        [VIEWED_CARGO_LOCK, false],
      ]),
    );
  });

  it("is empty on pages without Viewed toggles", () => {
    expect(readViewed(foundPage())).toEqual(new Map());

    loadViewedCommitFilterFixture();

    expect(readViewed(foundPage())).toEqual(new Map());
  });

  it("leaves out a region whose header has no toggle", () => {
    loadViewedFixture();
    toggleIn(VIEWED_LIB_RS).remove();

    expect(readViewed(foundPage()).has(VIEWED_LIB_RS)).toBe(false);
  });
});

describe("viewedOffered", () => {
  const counter = () => document.querySelector('[class*="ProgressContainer__"]');

  it("decides Viewed page-wide", () => {
    loadViewedFixture();
    expect(viewedOffered(foundPage())).toBe(true);

    counter()?.remove();
    expect(viewedOffered(foundPage())).toBe(true);

    loadViewedFixture();
    for (const region of diffList().querySelectorAll('[role="region"]')) region.remove();
    expect(viewedOffered(foundPage())).toBe(true);

    loadViewedCommitFilterFixture();
    expect(viewedOffered(foundPage())).toBe(false);

    loadFixture();
    expect(viewedOffered(foundPage())).toBe(false);

    loadCommitFixture();
    expect(viewedOffered(foundPage())).toBe(false);
  });
});

describe("observeViewed", () => {
  let controller: AbortController;
  const onChange = vi.fn();
  const flip = (el: Element) =>
    el.setAttribute("aria-pressed", el.getAttribute("aria-pressed") === "true" ? "false" : "true");

  beforeEach(() => {
    loadViewedFixture();
    controller = new AbortController();
    onChange.mockReset();
    observeViewed(diffList(), onChange, { signal: controller.signal });
  });

  afterEach(() => {
    controller.abort();
  });

  it("reports a Viewed toggle flipping", async () => {
    flip(toggleIn(VIEWED_APP_TOML));
    await Promise.resolve();

    expect(onChange).toHaveBeenCalled();
  });

  it("ignores attribute changes other than a Viewed toggle", async () => {
    const segmented = byId(VIEWED_CARGO_LOCK).querySelector(
      "button[aria-pressed]:not([aria-label])",
    );
    if (!segmented) throw new Error("no segmented-control button");

    flip(segmented);
    byId(VIEWED_LIB_RS).setAttribute("data-collapsed", "true");
    const region = document.createElement("div");
    region.setAttribute("role", "region");
    diffList().append(region);
    await Promise.resolve();

    expect(onChange).not.toHaveBeenCalled();

    controller.abort();
    flip(toggleIn(VIEWED_APP_TOML));
    await Promise.resolve();

    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("viewedToggleOf", () => {
  beforeEach(() => {
    loadViewedFixture();
  });

  it("finds the Viewed toggle in a file's mounted header from its tree link", () => {
    expect(viewedToggleOf(foundPage(), linkTo("src/lib.rs"))).toBe(toggleIn(VIEWED_LIB_RS));
  });

  it("finds an unloaded diff's header toggle, past its other pressable buttons", () => {
    expect(viewedToggleOf(foundPage(), linkTo("Cargo.lock"))).toBe(toggleIn(VIEWED_CARGO_LOCK));
  });

  it("is null once the file's diff unmounts", () => {
    byId(VIEWED_LIB_RS).remove();

    expect(viewedToggleOf(foundPage(), linkTo("src/lib.rs"))).toBeNull();
  });
});

describe("showsViewed", () => {
  it("reads whether a toggle shows its file viewed", () => {
    loadViewedFixture();

    expect(showsViewed(toggleIn(VIEWED_APP_TOML))).toBe(true);
    expect(showsViewed(toggleIn(VIEWED_LIB_RS))).toBe(false);
  });
});

describe("findHeaderPage", () => {
  it("finds a pull request's header and the counter in it", () => {
    loadHeaderFixture();
    const page = findHeaderPage(document);

    expect(page?.slot).toBe(document.querySelector(prPage.diffstatSlot));
    expect(page && findDiffstat(page)?.textContent).toBe("+36 -10");
  });

  it("finds the overview's counter in its summary row, not the slot the overview leaves empty", () => {
    document.body.innerHTML = overviewChrome;
    const page = findHeaderPage(document);

    expect(page && findDiffstat(page)?.textContent).toContain("Lines changed: 6 additions");
  });

  it("never takes the overview's branches for its counter while the counter loads", () => {
    document.body.innerHTML = overviewChrome;
    document
      .querySelector('[class*="diffStat__"]')
      ?.replaceWith(
        Object.assign(document.createElement("div"), { className: "skeleton__c5fLaY" }),
      );
    const page = findHeaderPage(document);

    expect(page && findDiffstat(page)).toBeUndefined();
  });

  it("is undefined without the header's counter slot", () => {
    document.body.innerHTML = "<main></main>";

    expect(findHeaderPage(document)).toBeUndefined();
  });
});

describe("isLineAnchor", () => {
  it.each(["diff-0a08R2", "diff-0a08L12", "diff-0a08R2-R4", "diff-0a08L10-R12"])(
    "accepts the line anchor %s",
    (anchor) => {
      expect(isLineAnchor(anchor)).toBe(true);
    },
  );

  it.each([
    "diff-0a08",
    "diff-0a08R",
    "diff-XYZR2",
    'diff-0a08R2"], *',
    "diff-0a08R2-",
    "diff-0a08R2-R",
    'diff-0a08R2-R4"], *',
  ])("rejects %s", (anchor) => {
    expect(isLineAnchor(anchor)).toBe(false);
  });
});

describe("lineRowOfAnchor", () => {
  beforeEach(() => {
    loadCommitFixture();
  });

  it("finds the row of the line the anchor names", () => {
    const row = lineRowOfAnchor(foundPage(), `${LAUNCHER_DIFF}R31`);
    expect(row?.tagName).toBe("TR");
    expect(row?.textContent).toBe("31");
  });

  it("finds the row of a range's first line", () => {
    const row = lineRowOfAnchor(foundPage(), `${LAUNCHER_DIFF}R31-R33`);
    expect(row?.textContent).toBe("31");
  });

  it("finds nothing for a malformed anchor, without throwing", () => {
    expect(lineRowOfAnchor(foundPage(), `${LAUNCHER_DIFF}R31"], *`)).toBeNull();
  });
});

describe("diffTables", () => {
  const ANCHOR = "diff-ff278ec599adfd033d35a083ebe8948db8bf177c9817dee8ddc4f3a9e3f5728e";

  it("reads each mounted table's anchor and its own layout, in document order", () => {
    document.body.innerHTML = prSplit + prUnified;

    const tables = diffTables(document.body).map(({ table, anchor, layout }) => ({
      isTable: table.tagName === "TABLE",
      anchor,
      layout,
    }));

    expect(tables).toEqual([
      { isTable: true, anchor: ANCHOR, layout: "split" },
      { isTable: true, anchor: ANCHOR, layout: "unified" },
    ]);
  });

  it("finds none while no diff is mounted", () => {
    document.body.innerHTML = "";

    expect(diffTables(document.body)).toEqual([]);
  });
});

describe("codeLines", () => {
  const sidesOf = (html: string) => {
    document.body.innerHTML = html;
    const [table] = diffTables(document.body);
    if (!table) throw new Error("fixture has no table");
    return [...codeLines(table)].map(({ side }) => side);
  };

  it.each(PR_SPLITS)(
    "puts a split row's 2nd cell on the old side and its 4th on the new ($markup markup)",
    ({ html }) => {
      const sides = sidesOf(html);

      expect(sides.filter((side) => side === "old")).toHaveLength(20);
      expect(sides.filter((side) => side === "new")).toHaveLength(24);
    },
  );

  it("puts every line of a commit's Unified diff on the new side", () => {
    expect(sidesOf(commitUnified)).toEqual(["new", "new", "new", "new", "new"]);
  });

  it.each(PR_SPLITS)("skips hunk headers ($markup markup)", ({ html }) => {
    document.body.innerHTML = html;
    const [table] = diffTables(document.body);
    if (!table) throw new Error("fixture has no table");

    expect([...codeLines(table)].every(({ code }) => !code.closest(HUNK_CELL))).toBe(true);
  });

  it.each(PR_SPLITS)(
    "gives each line the code element that holds its text ($markup markup)",
    ({ html }) => {
      document.body.innerHTML = html;
      const [table] = diffTables(document.body);
      if (!table) throw new Error("fixture has no table");

      for (const { inner, code } of codeLines(table)) {
        expect(code.matches(`${TEXT_CELL} > code`)).toBe(true);
        expect(code.contains(inner)).toBe(true);
      }
    },
  );
});

describe("changedCells row", () => {
  it.each(PR_SPLITS)("is the row that holds the cell ($markup markup)", ({ html }) => {
    document.body.innerHTML = html;

    for (const { row, textRoot } of changedCells(document)) {
      expect(row).toBe(textRoot.closest("tr"));
    }
    expect(changedCells(document).length).toBeGreaterThan(0);
  });
});

describe("diff lines", () => {
  const SPLIT = "diff-ff278ec599adfd033d35a083ebe8948db8bf177c9817dee8ddc4f3a9e3f5728e";
  const RENAME = "diff-c2a0fff5575ebf83634ea4da334a24d52775bcef6700ed6f9d0bc4e3db79e42a";
  const COMMIT = "diff-cc3fb1ce8d7fcf13784c71a054155c0fcde23acb2ebee6c808198187e6232c6a";
  /** The `index`th code cell anchored `anchor` (a split row holds two for a context line). */
  const cell = (anchor: string, index = 0) => {
    const found = document.querySelectorAll<HTMLTableCellElement>(
      `${TEXT_CELL}[data-line-anchor="${anchor}"]`,
    )[index];
    if (!found) throw new Error(`no cell ${anchor}`);
    return found;
  };
  const lineOf = (target: Element) => {
    const line = diffLineAt(target);
    if (!line) throw new Error("no line");
    return line;
  };

  describe("diffLineAt", () => {
    it.each([
      { name: "a pull request", html: prSplit, anchor: `${SPLIT}R4` },
      { name: "a data-cell pull request", html: prSplitDataCells, anchor: `${SPLIT}R4` },
      { name: "a commit", html: commitSplit, anchor: `${COMMIT}R135` },
    ])("finds the line of $name's code text and of the cell itself", ({ html, anchor }) => {
      document.body.innerHTML = html;
      const code = cell(anchor);
      const text = code.querySelector(TEXT_INNER);
      if (!text) throw new Error("no code text");

      expect(diffLineAt(text)).toEqual({
        cell: code,
        row: code.closest("tr"),
        table: code.closest("table"),
      });
      expect(diffLineAt(code)?.cell).toBe(code);
    });

    it.each(PR_SPLITS)(
      "rejects a number cell, a press on a hunk row's code, a filler, and a review thread ($markup markup)",
      ({ html }) => {
        document.body.innerHTML = html;
        const code = cell(`${SPLIT}R4`);
        const row = code.closest("tr");
        if (!row) throw new Error("no row");
        const [, filler] = fillerCells(document, emptySidesOf(row).new, "data-x");
        row.append(filler);
        const thread = document.createElement("div");
        thread.innerHTML = '<div data-testid="review-thread"><p>a comment</p></div>';
        code.append(thread);

        expect(diffLineAt(code.previousElementSibling)).toBeUndefined();
        expect(diffLineAt(document.querySelector(`${HUNK_CELL} code`))).toBeUndefined();
        expect(diffLineAt(filler)).toBeUndefined();
        expect(diffLineAt(thread.querySelector("p"))).toBeUndefined();
      },
    );

    it.each(PR_SPLITS)("rejects a link inside the code ($markup markup)", ({ html }) => {
      document.body.innerHTML = html;
      const link = document.createElement("a");
      cell(`${SPLIT}R4`).querySelector(TEXT_INNER)?.append(link);

      expect(diffLineAt(link)).toBeUndefined();
    });
  });

  describe("lineNumberCellOf", () => {
    it.each(PR_SPLITS)(
      "finds each side's number cell in a split row ($markup markup)",
      ({ html }) => {
        document.body.innerHTML = html;
        const row = cell(`${SPLIT}R4`).closest("tr");

        expect(lineNumberCellOf(lineOf(cell(`${SPLIT}R4`, 0)))).toBe(row?.cells[0]);
        expect(lineNumberCellOf(lineOf(cell(`${SPLIT}R4`, 1)))).toBe(row?.cells[2]);
      },
    );

    it.each([
      { markup: "class", html: prRename },
      { markup: "data-cell", html: prRenameDataCells },
    ])("skips a unified deletion's empty new-side number cell ($markup markup)", ({ html }) => {
      document.body.innerHTML = html;
      const deletion = cell(`${RENAME}L14`);

      expect(lineNumberCellOf(lineOf(deletion))).toBe(deletion.closest("tr")?.cells[0]);
    });

    it("skips a commit's unified deletion's blank new-side number cell", () => {
      document.body.innerHTML = commitUnified;
      const deletion = cell(`${COMMIT}L137`);

      expect(lineNumberCellOf(lineOf(deletion))).toBe(deletion.closest("tr")?.cells[0]);
    });

    it("finds a unified context line's new-side number cell", () => {
      document.body.innerHTML = commitUnified;
      const context = cell(`${COMMIT}R134`);

      expect(lineNumberCellOf(lineOf(context))).toBe(context.previousElementSibling);
    });
  });

  describe("columnSlots", () => {
    it.each(PR_SPLITS)(
      "walks to a row in either direction and stops at a hunk header ($markup markup)",
      ({ html }) => {
        document.body.innerHTML = html;
        const start = lineOf(cell(`${SPLIT}R2`, 1));
        const rowOf = (n: number) => cell(`${SPLIT}R${n}`, 1).closest("tr") as HTMLTableRowElement;
        const hunk = document.querySelector(HUNK_CELL)?.closest("tr");
        if (!hunk) throw new Error("no hunk");

        const down = columnSlots(start.table, start.row, rowOf(4), 3);
        const up = columnSlots(start.table, start.row, hunk, 3);

        expect(down.map((slot) => (typeof slot === "string" ? slot : slot.cell))).toEqual([
          start.cell,
          cell(`${SPLIT}R3`, 1),
          cell(`${SPLIT}R4`, 1),
        ]);
        expect(up.map((slot) => (typeof slot === "string" ? slot : slot.cell))).toEqual([
          start.cell,
          cell(`${SPLIT}R1`, 1),
          "stop",
        ]);
      },
    );

    it.each(PR_SPLITS)("reads a filler as a gap ($markup markup)", ({ html }) => {
      document.body.innerHTML = html;
      const start = lineOf(cell(`${SPLIT}R2`, 1));
      const end = cell(`${SPLIT}R3`, 1).closest("tr") as HTMLTableRowElement;
      const [numberCell, filler] = fillerCells(document, emptySidesOf(end).new, "data-x");
      end.cells[2]?.replaceWith(numberCell);
      end.cells[3]?.replaceWith(filler);

      expect(columnSlots(start.table, start.row, end, 3)[1]).toBe("gap");
    });
  });
});

/** The first diff line row in `html`, mounted as the document. */
const firstLineRow = (html: string): HTMLTableRowElement => {
  document.body.innerHTML = html;
  const row = document.querySelector<HTMLTableRowElement>(
    'tr:is(.diff-line-row, [class*="diffLineRow__"])',
  );
  if (!row) throw new Error("no line row");
  return row;
};

describe("addedRow", () => {
  it.each(PR_SPLITS)("shapes a marked row like its table's own ($markup markup)", ({ html }) => {
    const like = firstLineRow(html);

    const row = addedRow(like, "data-x");

    expect(row.ownerDocument).toBe(like.ownerDocument);
    expect(row.className).toBe(like.className);
    expect(row.hasAttribute("data-x")).toBe(true);
  });
});

describe("emptySidesOf", () => {
  it("gives a class-markup pull request row the pull request kind's empty sides", () => {
    expect(emptySidesOf(firstLineRow(prSplit))).toBe(prPage.emptySide);
  });

  it("gives a commit row the commit kind's empty sides", () => {
    const row = firstLineRow(`<div id="diff-content-parent">${commitSplit}</div>`);

    expect(emptySidesOf(row)).toBe(commitPage.emptySide);
  });

  it("shapes a data-cell row's empty sides like the page's own empty cells", () => {
    const row = firstLineRow(prSplitDataCells);
    const github = document.querySelector('td[data-diff-cell="empty"]')?.className;

    const sides = emptySidesOf(row);

    expect(github).toBeTruthy();
    for (const [side, diffSide] of [
      ["old", "left"],
      ["new", "right"],
    ] as const) {
      const cell = {
        className: github,
        attributes: { "data-diff-cell": "empty", "data-diff-side": diffSide },
      };
      expect(sides[side]).toEqual([cell, cell]);
    }
  });

  it("reads the class from the row's own split table before a Unified table above it", () => {
    document.body.innerHTML = prRenameDataCells + pairingSplitDataCells;
    const table = [...document.querySelectorAll("table")].at(-1);
    const row = table?.querySelector<HTMLTableRowElement>('tr[class*="diffLineRow__"]');
    const own = table?.querySelector('td[data-diff-cell="empty"]')?.className;
    if (!row || !own) throw new Error("no pairing row or empty cell");

    const sides = emptySidesOf(row);

    expect([...sides.old, ...sides.new].map((cell) => cell.className)).toEqual([
      own,
      own,
      own,
      own,
    ]);
  });

  it("never copies a classless filler sitting first in the document", () => {
    const row = firstLineRow(prSplitDataCells);
    const github = document.querySelector('td[data-diff-cell="empty"]')?.className;
    const filler = document.createElement("td");
    filler.setAttribute("data-diff-cell", "empty");
    row.prepend(filler);

    expect(emptySidesOf(row).new[0].className).toBe(github);
  });

  it("can give both filler cells one class: GitHub draws every data-cell empty cell alike", () => {
    document.body.innerHTML = prSplitDataCells;
    const classes = new Set(
      [...document.querySelectorAll('td[data-diff-cell="empty"]')].map((cell) => cell.className),
    );

    expect(classes.size).toBe(1);
  });
});

describe("routerReady", () => {
  const app = (className = "") => {
    document.body.innerHTML = `<react-app class="${className}"></react-app>`;
    return document.querySelector("react-app") ?? expect.fail("no app");
  };

  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it("is ready at once on a page whose app has loaded, or that has none", async () => {
    expect(await routerReady(document)).toBe(true);
    app("loaded");
    expect(await routerReady(document)).toBe(true);
  });

  it("waits for the app to load", async () => {
    const loading = app();
    const ready = routerReady(document);

    loading.classList.add("loaded");

    expect(await ready).toBe(true);
  });

  it("gives up on an app that hasn't loaded after five seconds", async () => {
    vi.useFakeTimers();
    app();
    const ready = routerReady(document);

    await vi.advanceTimersByTimeAsync(5000);

    expect(await ready).toBe(false);
  });
});
