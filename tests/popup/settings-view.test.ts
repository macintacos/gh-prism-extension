// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { mountSettingsView } from "../../entrypoints/popup/settings-view";
import { defineSwitch } from "../../utils/settings";

const first = defineSwitch({
  key: "first",
  default: true,
  label: "First",
  description: "The first stand-in.",
});
const second = defineSwitch({ key: "second", default: true, label: "Second" });
const third = defineSwitch({
  key: "third",
  default: true,
  label: "Third",
  description: "The third stand-in.",
});
const SETTINGS = [first, second, third];

async function mount(): Promise<HTMLElement> {
  const root = document.createElement("div");
  document.body.append(root);
  await mountSettingsView(root, SETTINGS);
  return root;
}

const switchOf = (root: HTMLElement, label: string): HTMLButtonElement => {
  const found = [...root.querySelectorAll<HTMLButtonElement>('[role="switch"]')].find(
    (node) => nameOf(node) === label,
  );
  if (!found) throw new Error(`no switch named ${label}`);
  return found;
};

const nameOf = (node: Element): string | null | undefined =>
  document.getElementById(node.getAttribute("aria-labelledby") ?? "")?.textContent;

const statusOf = (root: HTMLElement): string | null | undefined =>
  root.querySelector('[role="status"]')?.textContent;

const NOTICE = "Couldn't save that change, so the switch is back as it was.";

beforeEach(() => {
  fakeBrowser.reset();
  document.body.replaceChildren();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("mountSettingsView", () => {
  it("draws one switch button per setting, in list order", async () => {
    const root = await mount();

    const switches = [...root.querySelectorAll('[role="switch"]')];
    expect(switches.map(nameOf)).toEqual(["First", "Second", "Third"]);
    for (const node of switches) {
      expect(node.tagName).toBe("BUTTON");
      expect(node.getAttribute("type")).toBe("button");
    }
  });

  it("describes a switch by its description when it has one", async () => {
    const root = await mount();

    const descriptionId = switchOf(root, "First").getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(descriptionId)?.textContent).toBe("The first stand-in.");
    expect(switchOf(root, "Second").hasAttribute("aria-describedby")).toBe(false);
  });

  it("shows a stored off value as off", async () => {
    await fakeBrowser.storage.sync.set({ first: false });

    const root = await mount();

    expect(switchOf(root, "First").getAttribute("aria-checked")).toBe("false");
  });

  it("shows an unset setting at its default, on", async () => {
    const root = await mount();

    expect(switchOf(root, "First").getAttribute("aria-checked")).toBe("true");
  });

  it("saves a click at once", async () => {
    const root = await mount();

    switchOf(root, "First").click();

    await vi.waitFor(async () => {
      expect(await fakeBrowser.storage.sync.get("first")).toEqual({ first: false });
    });
    document.body.replaceChildren();
    const remounted = await mount();
    expect(switchOf(remounted, "First").getAttribute("aria-checked")).toBe("false");
  });

  it("puts the switch back and says so when the save fails", async () => {
    vi.spyOn(first.item, "setValue").mockRejectedValue(new Error("quota"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const root = await mount();

    switchOf(root, "First").click();

    await vi.waitFor(() => {
      expect(statusOf(root)).toBe(NOTICE);
    });
    expect(switchOf(root, "First").getAttribute("aria-checked")).toBe("true");
    expect(String(consoleError.mock.calls[0]?.[0])).toMatch(/^gh-prism:/);
  });

  it("clears the notice after a later save succeeds", async () => {
    vi.spyOn(first.item, "setValue").mockRejectedValueOnce(new Error("quota"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const root = await mount();
    switchOf(root, "First").click();
    await vi.waitFor(() => {
      expect(statusOf(root)).toBe(NOTICE);
    });

    switchOf(root, "First").click();

    await vi.waitFor(async () => {
      expect(await fakeBrowser.storage.sync.get("first")).toEqual({ first: false });
    });
    expect(statusOf(root)).toBe("");
  });

  it("heads the view with the mark before the Settings heading", async () => {
    const root = await mount();

    const header = root.querySelector("header");
    const mark = header?.querySelector(".gh-prism-mark");
    const heading = header?.querySelector("h1");
    expect(mark?.getAttribute("aria-label")).toBe("Added by gh-prism");
    expect(heading?.textContent).toBe("Settings");
    expect(mark?.compareDocumentPosition(heading as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});
