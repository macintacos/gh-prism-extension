// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commitPage, type PageKind, prPage } from "../../../entrypoints/content/files-page";
import { dockSidebar, type SideChoice } from "../../../entrypoints/content/sidebar/side";
import { type PressGuard, pressGuard } from "../../../entrypoints/content/ui/press-guard";
import overlayFixture from "../../fixtures/pr-overlay.html?raw";
import { setViewport } from "../../fixtures/viewport";

// Trimmed from sandbox PR #3's Files changed toolbar.
const TOOLBAR = `
<section class="toolbar__ztHN6">
  <div data-component="Stack">
    <div id="tree-toggle">
      <button class="DiffComparisonViewer-module__MobileTreeToggle__wwbbS"></button>
      <button class="DiffComparisonViewer-module__RegularTreeToggle__fSFG6"></button>
    </div>
    <div id="commits"></div>
  </div>
  <div data-component="Stack"></div>
</section>`;

let controller: AbortController;
let visit: AbortController;
let guard: PressGuard;

const switcher = () => document.querySelector<HTMLButtonElement>(".gh-prism-side-switch");
const treeToggle = () => document.querySelector<HTMLButtonElement>('[class*="RegularTreeToggle"]');
const docked = () => document.documentElement.dataset.ghPrismSide;
const gliding = () => document.documentElement.dataset.ghPrismGlide;

/** Chrome's view transitions, which happy-dom lacks, reduced to running the update at once. */
function stubViewTransitions() {
  const start = vi.fn((update: () => void | Promise<void>) => {
    const finished = Promise.resolve(update()).then(() => undefined);
    return { finished } as ViewTransition;
  });
  Object.assign(document, { startViewTransition: start });
  return start;
}

function dock(side: SideChoice["side"], kind: PageKind = prPage, width = 640) {
  const choice: SideChoice = { side };
  const save = vi.fn();
  const overlayWidth = { width };
  const saveOverlayWidth = vi.fn();
  const page = { kind, sidebar: document.body, tree: document.body, diffs: document.body };
  dockSidebar(page, controller.signal, { choice, save, overlayWidth, saveOverlayWidth, guard });
  return { choice, save, overlayWidth, saveOverlayWidth };
}

beforeEach(() => {
  document.body.innerHTML = TOOLBAR;
  controller = new AbortController();
  visit = new AbortController();
  guard = pressGuard(document, visit.signal);
});

afterEach(() => {
  controller.abort();
  visit.abort();
  Reflect.deleteProperty(document, "startViewTransition");
});

it("docks on the chosen side, with a switch to the other just after GitHub's tree toggle and its keycap", () => {
  dock("right");
  expect(docked()).toBe("right");
  expect(switcher()?.previousElementSibling?.previousElementSibling?.id).toBe("tree-toggle");
  expect(switcher()?.getAttribute("aria-label")).toBe("Move file tree to the left");
});

it("switches sides on click, keeping the tab's choice and saving it", () => {
  const { choice, save } = dock("right");

  switcher()?.click();
  expect(docked()).toBe("left");
  expect(choice.side).toBe("left");
  expect(save).toHaveBeenLastCalledWith("left");
  expect(switcher()?.getAttribute("aria-label")).toBe("Move file tree to the right");

  switcher()?.click();
  expect(docked()).toBe("right");
  expect(save).toHaveBeenLastCalledWith("right");
});

it("switches sides once on a press the page re-mounts the switch under", () => {
  dock("right");
  switcher()?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));

  controller.abort();
  controller = new AbortController();
  const { choice, save } = dock("right");
  switcher()?.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));

  expect(docked()).toBe("left");
  expect(choice.side).toBe("left");
  expect(save).toHaveBeenCalledExactlyOnceWith("left");
});

it("switches at once while another glide runs, leaving that glide its names", () => {
  const start = stubViewTransitions();
  dock("right");
  document.documentElement.dataset.ghPrismGlide = "toggle";

  switcher()?.click();

  expect(docked()).toBe("left");
  expect(start).not.toHaveBeenCalled();
  expect(gliding()).toBe("toggle");
  delete document.documentElement.dataset.ghPrismGlide;
});

it("replaces a switch a restored snapshot carries", () => {
  document.querySelector("#tree-toggle")?.after(
    Object.assign(document.createElement("button"), {
      className: "gh-prism-side-switch",
    }),
  );
  dock("left");
  expect(document.querySelectorAll(".gh-prism-side-switch")).toHaveLength(1);
});

it("hands the layout back to GitHub once the signal aborts", () => {
  dock("right");
  controller.abort();
  expect(docked()).toBeUndefined();
  expect(switcher()).toBeNull();
  expect(document.head.querySelector("style")).toBeNull();
});

it("leaves GitHub's layout alone when its tree toggle is missing", () => {
  document.body.innerHTML = "";
  dock("right");
  expect(docked()).toBeUndefined();
  expect(document.head.querySelector("style")).toBeNull();
});

it("lets GitHub's tree toggle through as is without view transitions", () => {
  dock("right");
  const github = vi.fn();
  treeToggle()?.addEventListener("click", github);
  treeToggle()?.click();
  expect(github).toHaveBeenCalledOnce();
});

it("replays a tree toggle click inside a glide, so GitHub collapses the tree mid-transition", async () => {
  const start = stubViewTransitions();
  dock("right");
  const glideAtClick: (string | undefined)[] = [];
  treeToggle()?.addEventListener("click", () => glideAtClick.push(gliding()));

  treeToggle()?.click();
  expect(glideAtClick).toEqual(["toggle"]);

  await start.mock.results[0]?.value.finished;
  expect(gliding()).toBeUndefined();
});

// Trimmed from a commit page's diff toolbar; the first toggle is the narrow layout's.
const COMMIT_TOOLBAR = `
<div id="diff-content-parent">
  <div class="position-sticky">
    <div id="commit-tree-toggle">
      <button aria-controls="diff_file_tree" class="d-md-none"></button>
      <button aria-controls="diff_file_tree" class="d-none d-md-flex"></button>
    </div>
    <div class="width-full"></div>
  </div>
</div>`;

it("docks a commit page's sidebar, with the switch just after its tree toggle", () => {
  document.body.innerHTML = COMMIT_TOOLBAR;
  dock("right", commitPage);
  expect(docked()).toBe("right");
  expect(switcher()?.previousElementSibling?.previousElementSibling?.id).toBe("commit-tree-toggle");
});

// Trimmed from a commit page: the tree is Primer's start pane, sized by its divider's handle.
const PANE = `
<div class="prc-PageLayout-PaneWrapper-pHPop" data-position="start">
  <div class="prc-PageLayout-Pane-AyzHK"><div id="diff_file_tree"></div></div>
  <div data-component="PageLayout.VerticalDivider" data-position="start">
    <div data-component="PageLayout.DragHandle" role="slider"></div>
  </div>
</div>`;

/** Drags the pane's handle 30px right, returning the pointer x Primer reads on the move. */
function dragHandle(handleLeft: number) {
  document.body.innerHTML = COMMIT_TOOLBAR + PANE;
  dock("right", commitPage);

  const wrapper = document.querySelector<HTMLElement>('[class*="PageLayout-PaneWrapper"]');
  const handle = document.querySelector<HTMLElement>('[data-component="PageLayout.DragHandle"]');
  if (!wrapper || !handle) throw new Error("no pane");
  vi.spyOn(wrapper, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 300, 600));
  vi.spyOn(handle, "getBoundingClientRect").mockReturnValue(new DOMRect(handleLeft, 0, 4, 600));

  const primer: number[] = [];
  document.body.addEventListener("pointermove", (event) => primer.push(event.clientX));

  const pointer = { bubbles: true, cancelable: true, buttons: 1 };
  handle.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, clientX: 100 }));
  handle.dispatchEvent(new PointerEvent("pointermove", { ...pointer, clientX: 130 }));

  return primer;
}

it("mirrors a drag on the divider at the tree's left, so the tree narrows as it's dragged right", () => {
  expect(dragHandle(0)).toEqual([70]);
});

it("passes a drag through where the divider stays at the tree's right", () => {
  expect(dragHandle(296)).toEqual([130]);
});

it("replays a commit page's tree toggle click inside a glide, but not its narrow toggle's", async () => {
  document.body.innerHTML = COMMIT_TOOLBAR;
  const start = stubViewTransitions();
  dock("right", commitPage);
  const [narrow, regular] = document.querySelectorAll("button[aria-controls]");

  regular?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  narrow?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

  expect(start).toHaveBeenCalledOnce();
  await start.mock.results[0]?.value.finished;
});

const treeKeycap = () => document.querySelector<HTMLElement>(".gh-prism-tree-key");
const pressKey = (init: KeyboardEventInit, target: EventTarget = document.body) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));

it("shows \\ as a keycap beside GitHub's tree toggle, hidden from assistive technology", () => {
  dock("left");
  expect(treeKeycap()?.previousElementSibling?.id).toBe("tree-toggle");
  expect(treeKeycap()?.textContent).toBe("\\");
  expect(treeKeycap()?.getAttribute("aria-hidden")).toBe("true");
});

it("names \\ on GitHub's tree toggles for assistive technology", () => {
  dock("left");
  for (const toggle of document.querySelectorAll("#tree-toggle button"))
    expect(toggle.getAttribute("aria-keyshortcuts")).toBe("\\");
});

it("clicks GitHub's tree toggle on \\, as a click does", () => {
  dock("left");
  const github = vi.fn();
  treeToggle()?.addEventListener("click", github);
  pressKey({ key: "\\" });
  expect(github).toHaveBeenCalledOnce();
});

it("clicks the narrow layout's overlay toggle on \\ while the regular toggle is hidden", () => {
  dock("left");
  const regular = treeToggle();
  if (regular) regular.style.display = "none";
  const github = vi.fn();
  document.querySelector('[class*="MobileTreeToggle"]')?.addEventListener("click", github);
  pressKey({ key: "\\" });
  expect(github).toHaveBeenCalledOnce();
});

it("leaves \\ alone in a field, with a modifier, on a repeat, or with Shift", () => {
  dock("left");
  const github = vi.fn();
  treeToggle()?.addEventListener("click", github);
  const field = document.body.appendChild(document.createElement("input"));
  pressKey({ key: "\\" }, field);
  pressKey({ key: "\\", ctrlKey: true });
  pressKey({ key: "\\", repeat: true });
  pressKey({ key: "\\", shiftKey: true });
  expect(github).not.toHaveBeenCalled();
});

it("takes the keycap and the key away once the signal aborts", () => {
  dock("left");
  const github = vi.fn();
  treeToggle()?.addEventListener("click", github);
  controller.abort();
  pressKey({ key: "\\" });
  expect(treeKeycap()).toBeNull();
  expect(treeToggle()?.hasAttribute("aria-keyshortcuts")).toBe(false);
  expect(github).not.toHaveBeenCalled();
});

describe("the narrow layout's file tree overlay", () => {
  beforeEach(() => setViewport({ width: 900, height: 900 }));
  afterEach(() => setViewport({ width: 1024, height: 768 }));

  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const separators = () => document.querySelectorAll<HTMLElement>('[role="separator"]');
  const overlayWidth = () => dialog()?.style.getPropertyValue("--gh-prism-files-overlay-width");
  const delivered = () => new Promise((resolve) => setTimeout(resolve));
  const openOverlay = async () => {
    document.body.insertAdjacentHTML("afterbegin", overlayFixture);
    await delivered();
  };

  it("puts a separator on the inner edge of the overlay docked right, at the chosen width", async () => {
    dock("right");

    await openOverlay();

    const separator = separators()[0];
    expect(separator && dialog()?.contains(separator)).toBe(true);
    expect(separator?.getAttribute("aria-label")).toBe("Resize file tree");
    expect(separator?.getAttribute("data-edge")).toBe("start");
    expect(separators()).toHaveLength(1);
    expect(overlayWidth()).toBe("640px");
  });

  it("puts the separator on the overlay's end edge docked left", async () => {
    dock("left");

    await openOverlay();

    expect(separators()[0]?.dataset.edge).toBe("end");
  });

  it("holds the overlay to the window less Primer's 64px gutter", async () => {
    dock("right", prPage, 1000);

    await openOverlay();

    expect(overlayWidth()).toBe("836px");
  });

  it("resizes the open overlay as the window widens", async () => {
    dock("right", prPage, 1000);
    await openOverlay();

    setViewport({ width: 1200, height: 900 });
    window.dispatchEvent(new Event("resize"));

    expect(overlayWidth()).toBe("1000px");
  });

  it("widens the overlay docked right on ArrowLeft, keeping and saving the width", async () => {
    const { overlayWidth: choice, saveOverlayWidth } = dock("right");
    await openOverlay();

    separators()[0]?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }),
    );

    expect(overlayWidth()).toBe("643px");
    expect(choice.width).toBe(643);
    expect(saveOverlayWidth).toHaveBeenCalledWith(643);
  });

  it("keeps one separator in an overlay closed and opened again", async () => {
    dock("right");
    await openOverlay();

    document.getElementById("__primerPortalRoot__")?.remove();
    await delivered();
    await openOverlay();

    const separator = separators()[0];
    expect(separators()).toHaveLength(1);
    expect(separator && dialog()?.contains(separator)).toBe(true);
  });

  it("takes the separator away once the signal aborts", async () => {
    dock("right");
    await openOverlay();

    controller.abort();

    expect(separators()).toHaveLength(0);
  });

  it("leaves a commit page's overlay alone", async () => {
    document.body.innerHTML = COMMIT_TOOLBAR;
    dock("right", commitPage);

    await openOverlay();

    expect(separators()).toHaveLength(0);
  });
});
