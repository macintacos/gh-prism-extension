// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { mountSettingsView, type SettingsViewOptions } from "../../entrypoints/popup/settings-view";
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
const master = defineSwitch({ key: "master", default: true, label: "Master" });
const SETTINGS = [master, first, second, third];

type Tabs = SettingsViewOptions["tabs"];
const stubTabs = (found: { id: number }[] = []) => ({
  query: vi.fn<Tabs["query"]>(async () => found),
  reload: vi.fn<Tabs["reload"]>(async () => {}),
});

async function mount(
  tabs = stubTabs(),
  settings: SettingsViewOptions["settings"] = SETTINGS,
): Promise<{ root: HTMLElement; tabs: ReturnType<typeof stubTabs> }> {
  const root = document.createElement("div");
  document.body.append(root);
  await mountSettingsView(root, { settings, master, tabs });
  return { root, tabs };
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

/** Everything the view's live regions hold, in order. */
const statusOf = (root: HTMLElement): string =>
  [...root.querySelectorAll('[role="status"]')].map((node) => node.textContent).join("");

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
    const { root } = await mount();

    const switches = [...root.querySelectorAll('[role="switch"]')];
    expect(switches.map(nameOf)).toEqual(["Master", "First", "Second", "Third"]);
    for (const node of switches) {
      expect(node.tagName).toBe("BUTTON");
      expect(node.getAttribute("type")).toBe("button");
    }
  });

  it("lists every switch but the master switch under a heading of its own", async () => {
    const { root } = await mount();

    const list = root.querySelector("ul");
    expect(list?.previousElementSibling?.tagName).toBe("H2");
    expect([...(list?.querySelectorAll('[role="switch"]') ?? [])].map(nameOf)).toEqual([
      "First",
      "Second",
      "Third",
    ]);
  });

  it("describes a switch by its description when it has one", async () => {
    const { root } = await mount();

    const descriptionId = switchOf(root, "First").getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(descriptionId)?.textContent).toBe("The first stand-in.");
    expect(switchOf(root, "Second").hasAttribute("aria-describedby")).toBe(false);
  });

  it("shows a stored off value as off", async () => {
    await fakeBrowser.storage.sync.set({ first: false });

    const { root } = await mount();

    expect(switchOf(root, "First").getAttribute("aria-checked")).toBe("false");
  });

  it("shows an unset setting at its default, on", async () => {
    const { root } = await mount();

    expect(switchOf(root, "First").getAttribute("aria-checked")).toBe("true");
  });

  it("saves a click at once", async () => {
    const { root } = await mount();

    switchOf(root, "First").click();

    await vi.waitFor(async () => {
      expect(await fakeBrowser.storage.sync.get("first")).toEqual({ first: false });
    });
    document.body.replaceChildren();
    const { root: remounted } = await mount();
    expect(switchOf(remounted, "First").getAttribute("aria-checked")).toBe("false");
  });

  it("puts the switch back and says so when the save fails", async () => {
    vi.spyOn(first.item, "setValue").mockRejectedValue(new Error("quota"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const { root } = await mount();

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
    const { root } = await mount();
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

  it("ends with a link to gh-prism's new-issue chooser, opening in a new tab", async () => {
    const { root } = await mount();

    const footer = root.lastElementChild;
    const link = footer?.querySelector("a");
    expect(footer?.tagName).toBe("FOOTER");
    expect(link?.href).toBe("https://github.com/macintacos/gh-prism-extension/issues/new/choose");
    expect(link?.target).toBe("_blank");
    expect(link?.rel).toBe("noreferrer");
  });

  it("heads the view with the mark before the gh-prism Settings heading", async () => {
    const { root } = await mount();

    const header = root.querySelector("header");
    const mark = header?.querySelector(".gh-prism-mark");
    const heading = header?.querySelector("h1");
    expect(mark?.getAttribute("aria-label")).toBe("Added by gh-prism");
    expect(heading?.textContent).toBe("gh-prism Settings");
    expect(mark?.compareDocumentPosition(heading as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

describe("the master switch", () => {
  const OFF = "gh-prism is off on GitHub until you turn it back on.";
  const OFFER = "Open GitHub tabs keep what they show until they reload.";

  const buttonNamed = (root: HTMLElement, name: string): HTMLButtonElement | undefined =>
    [...root.querySelectorAll<HTMLButtonElement>("button:not([role])")].find(
      (node) => node.textContent === name && !node.hidden && !node.closest("[hidden]"),
    );

  const others = (root: HTMLElement): HTMLButtonElement[] =>
    ["First", "Second", "Third"].map((label) => switchOf(root, label));

  const flipMaster = async (root: HTMLElement): Promise<void> => {
    const before = await fakeBrowser.storage.sync.get("master");
    switchOf(root, "Master").click();
    await vi.waitFor(async () => {
      expect(await fakeBrowser.storage.sync.get("master")).not.toEqual(before);
    });
  };

  it("disables the other switches at their saved values while it is off", async () => {
    await fakeBrowser.storage.sync.set({ master: false, second: false });
    const { root } = await mount();

    expect(root.textContent).toContain(OFF);
    for (const node of others(root)) expect(node.getAttribute("aria-disabled")).toBe("true");
    expect(switchOf(root, "First").getAttribute("aria-checked")).toBe("true");
    expect(switchOf(root, "Second").getAttribute("aria-checked")).toBe("false");

    switchOf(root, "Second").click();
    await Promise.resolve();

    expect(switchOf(root, "Second").getAttribute("aria-checked")).toBe("false");
    expect(await fakeBrowser.storage.sync.get("second")).toEqual({ second: false });
  });

  it("makes the others usable again at their saved values when turned back on", async () => {
    await fakeBrowser.storage.sync.set({ master: false, second: false });
    const { root } = await mount();

    await flipMaster(root);

    expect(root.textContent).not.toContain(OFF);
    for (const node of others(root)) expect(node.hasAttribute("aria-disabled")).toBe(false);
    expect(switchOf(root, "Second").getAttribute("aria-checked")).toBe("false");
    switchOf(root, "Second").click();
    await vi.waitFor(async () => {
      expect(await fakeBrowser.storage.sync.get("second")).toEqual({ second: true });
    });
  });

  it("says gh-prism is off and disables the others when turned off", async () => {
    await fakeBrowser.storage.sync.set({ second: false });
    const { root } = await mount();

    await flipMaster(root);

    expect(root.textContent).toContain(OFF);
    for (const node of others(root)) expect(node.getAttribute("aria-disabled")).toBe("true");
    expect(switchOf(root, "Second").getAttribute("aria-checked")).toBe("false");
  });

  it("enables the others again when its save fails and it shows on again", async () => {
    vi.spyOn(master.item, "setValue").mockRejectedValue(new Error("quota"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { root, tabs } = await mount(stubTabs([{ id: 1 }]));

    switchOf(root, "Master").click();

    await vi.waitFor(() => {
      expect(root.textContent).toContain(NOTICE);
    });
    expect(switchOf(root, "Master").getAttribute("aria-checked")).toBe("true");
    expect(root.textContent).not.toContain(OFF);
    for (const node of others(root)) expect(node.hasAttribute("aria-disabled")).toBe(false);
    expect(tabs.query).not.toHaveBeenCalled();
    expect(buttonNamed(root, "Reload GitHub tabs")).toBeUndefined();
  });

  it("offers to reload open GitHub tabs after a flip lands", async () => {
    const { root, tabs } = await mount(stubTabs([{ id: 1 }, { id: 2 }]));

    await flipMaster(root);

    await vi.waitFor(() => {
      expect(root.textContent).toContain(OFFER);
    });
    expect(tabs.query).toHaveBeenCalledWith({ url: "https://github.com/*" });
    expect(buttonNamed(root, "Reload GitHub tabs")).toBeDefined();
    expect(buttonNamed(root, "Not now")).toBeDefined();
  });

  it("reads the off sentence and the offer right after the master switch, before the others", async () => {
    const { root } = await mount(stubTabs([{ id: 1 }]));
    await flipMaster(root);
    await vi.waitFor(() => {
      expect(root.textContent).toContain(OFFER);
    });

    const sentences = [OFF, OFFER].map((text) =>
      [...root.querySelectorAll("p")].find((node) => node.textContent === text),
    );

    for (const sentence of sentences) {
      expect(switchOf(root, "Master").compareDocumentPosition(sentence as Node)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      expect(sentence?.compareDocumentPosition(switchOf(root, "First"))).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }
  });

  it("reloads every GitHub tab on accepting, even when one reload fails", async () => {
    const tabs = stubTabs([{ id: 1 }, { id: 2 }]);
    tabs.reload.mockRejectedValueOnce(new Error("closed"));
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { root } = await mount(tabs);
    await flipMaster(root);
    await vi.waitFor(() => {
      expect(buttonNamed(root, "Reload GitHub tabs")).toBeDefined();
    });

    buttonNamed(root, "Reload GitHub tabs")?.click();

    expect(tabs.reload).toHaveBeenCalledWith(1);
    expect(tabs.reload).toHaveBeenCalledWith(2);
    expect(root.textContent).not.toContain(OFFER);
    expect(buttonNamed(root, "Reload GitHub tabs")).toBeUndefined();
    expect(document.activeElement).toBe(switchOf(root, "Master"));
    await vi.waitFor(() => {
      expect(String(consoleWarn.mock.calls[0]?.[0])).toMatch(/^gh-prism:/);
    });
  });

  it("offers nothing and says why in the console when finding GitHub tabs fails", async () => {
    const tabs = stubTabs();
    tabs.query.mockRejectedValueOnce(new Error("no"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const { root } = await mount(tabs);

    await flipMaster(root);

    await vi.waitFor(() => {
      expect(String(consoleError.mock.calls[0]?.[0])).toMatch(/^gh-prism:/);
    });
    expect(buttonNamed(root, "Reload GitHub tabs")).toBeUndefined();
  });

  it("withdraws an earlier offer when a later flip finds no GitHub tab", async () => {
    const tabs = stubTabs([{ id: 1 }]);
    const { root } = await mount(tabs);
    await flipMaster(root);
    await vi.waitFor(() => {
      expect(buttonNamed(root, "Reload GitHub tabs")).toBeDefined();
    });
    tabs.query.mockResolvedValue([]);

    await flipMaster(root);

    await vi.waitFor(() => {
      expect(buttonNamed(root, "Reload GitHub tabs")).toBeUndefined();
    });
    expect(root.textContent).not.toContain(OFFER);
  });

  it("leaves the others usable when the master switch is not among the settings", async () => {
    const { root } = await mount(stubTabs(), [first, second, third]);

    expect(root.textContent).not.toContain(OFF);
    for (const node of others(root)) expect(node.hasAttribute("aria-disabled")).toBe(false);
  });

  it("reloads nothing on declining", async () => {
    const { root, tabs } = await mount(stubTabs([{ id: 1 }]));
    await flipMaster(root);
    await vi.waitFor(() => {
      expect(buttonNamed(root, "Not now")).toBeDefined();
    });

    buttonNamed(root, "Not now")?.click();

    expect(tabs.reload).not.toHaveBeenCalled();
    expect(root.textContent).not.toContain(OFFER);
    expect(buttonNamed(root, "Not now")).toBeUndefined();
    expect(document.activeElement).toBe(switchOf(root, "Master"));
  });

  it("offers nothing when no GitHub tab is open", async () => {
    const { root, tabs } = await mount();

    await flipMaster(root);

    await vi.waitFor(() => {
      expect(tabs.query).toHaveBeenCalled();
    });
    await Promise.resolve();
    expect(root.textContent).not.toContain(OFFER);
    expect(buttonNamed(root, "Reload GitHub tabs")).toBeUndefined();
  });

  it("asks for no tabs when another switch flips", async () => {
    const { root, tabs } = await mount(stubTabs([{ id: 1 }]));

    switchOf(root, "Second").click();

    await vi.waitFor(async () => {
      expect(await fakeBrowser.storage.sync.get("second")).toEqual({ second: false });
    });
    expect(tabs.query).not.toHaveBeenCalled();
  });
});
