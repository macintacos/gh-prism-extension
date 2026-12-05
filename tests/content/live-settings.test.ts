import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { followSettings, mountWhileOn } from "../../entrypoints/content/live-settings";
import { defineSwitch } from "../../utils/settings";

const standIn = defineSwitch({ key: "standIn", default: true, label: "Stand-in" });
const other = defineSwitch({ key: "other", default: true, label: "Other" });

type Mount = (signal: AbortSignal) => void;
const mountMock = () => vi.fn<Mount>();

/** The signal `mount`'s `call`th call got. */
const mountSignal = (mount: Mock<Mount>, call: number): AbortSignal => {
  const signal = mount.mock.calls[call]?.[0];
  if (!signal) throw new Error(`mount call ${call} had no signal`);
  return signal;
};

let page: AbortController;

beforeEach(() => {
  fakeBrowser.reset();
  page = new AbortController();
});

afterEach(() => {
  page.abort();
});

const follow = () => followSettings([standIn, other], page.signal);

describe("followSettings", () => {
  it("reads an unset setting as on", async () => {
    const live = await follow();

    expect(live.standIn.on).toBe(true);
    expect(live.standIn.whileOn.aborted).toBe(false);
  });

  it("reads a saved false as off", async () => {
    await fakeBrowser.storage.sync.set({ standIn: false });

    const live = await follow();

    expect(live.standIn.on).toBe(false);
    expect(live.standIn.whileOn.aborted).toBe(true);
  });

  it("reads a stored value of another shape as on and leaves it stored", async () => {
    await fakeBrowser.storage.sync.set({ standIn: "off" });

    const live = await follow();

    expect(live.standIn.on).toBe(true);
    expect(await fakeBrowser.storage.sync.get(null)).toEqual({ standIn: "off" });
  });

  it("follows each change another tab stores", async () => {
    const live = await follow();
    const first = live.standIn.whileOn;

    await fakeBrowser.storage.sync.set({ standIn: false });
    await vi.waitFor(() => expect(live.standIn.on).toBe(false));
    expect(first.aborted).toBe(true);

    await fakeBrowser.storage.sync.set({ standIn: true });
    await vi.waitFor(() => expect(live.standIn.on).toBe(true));
    expect(live.standIn.whileOn).not.toBe(first);
    expect(live.standIn.whileOn.aborted).toBe(false);

    await fakeBrowser.storage.sync.set({ standIn: false });
    await vi.waitFor(() => expect(live.standIn.on).toBe(false));
    await fakeBrowser.storage.sync.set({ standIn: "junk" });
    await vi.waitFor(() => expect(live.standIn.on).toBe(true));
  });

  it("leaves other settings as they were when one changes", async () => {
    const live = await follow();

    await fakeBrowser.storage.sync.set({ standIn: false });
    await vi.waitFor(() => expect(live.standIn.on).toBe(false));

    expect(live.other.on).toBe(true);
    expect(live.other.whileOn.aborted).toBe(false);
  });

  it("stops following once the signal aborts", async () => {
    const live = await follow();

    page.abort();
    await fakeBrowser.storage.sync.set({ standIn: false });

    expect(live.standIn.on).toBe(true);
  });

  it("follows nothing given an aborted signal", async () => {
    page.abort();
    const live = await follow();

    await fakeBrowser.storage.sync.set({ standIn: false });

    expect(live.standIn.on).toBe(true);
  });
});

describe("mountWhileOn", () => {
  const turn = (on: boolean) => fakeBrowser.storage.sync.set({ standIn: on });

  it("mounts at once while on", async () => {
    const live = await follow();
    const mount = mountMock();

    mountWhileOn(live.standIn, page.signal, mount);

    expect(mount).toHaveBeenCalledOnce();
    expect(mountSignal(mount, 0).aborted).toBe(false);
  });

  it("mounts nothing while off, then mounts on turn-on", async () => {
    await fakeBrowser.storage.sync.set({ standIn: false });
    const live = await follow();
    const mount = mountMock();

    mountWhileOn(live.standIn, page.signal, mount);
    expect(mount).not.toHaveBeenCalled();

    await turn(true);
    expect(mount).toHaveBeenCalledOnce();
  });

  it("unmounts on turn-off and mounts afresh on turn-on", async () => {
    const live = await follow();
    const mount = mountMock();
    mountWhileOn(live.standIn, page.signal, mount);
    const first = mountSignal(mount, 0);

    await turn(false);
    expect(first.aborted).toBe(true);

    await turn(true);
    expect(mount).toHaveBeenCalledTimes(2);
    const second = mountSignal(mount, 1);
    expect(second).not.toBe(first);
    expect(second.aborted).toBe(false);
  });

  it("reads the setting as off while a mount unmounts", async () => {
    const live = await follow();
    const seen: boolean[] = [];
    mountWhileOn(live.standIn, page.signal, (signal) =>
      signal.addEventListener("abort", () => seen.push(live.standIn.on)),
    );

    await turn(false);

    expect(seen).toEqual([false]);
  });

  it("mounts again on turn-on after the first mount throws", async () => {
    const live = await follow();
    const mount = mountMock().mockImplementationOnce(() => {
      throw new Error("first mount");
    });

    expect(() => mountWhileOn(live.standIn, page.signal, mount)).toThrow("first mount");
    await turn(false);
    await turn(true);

    expect(mount).toHaveBeenCalledTimes(2);
  });

  it("unmounts with the page and mounts nothing after", async () => {
    const live = await follow();
    const mounts = new AbortController();
    const mount = mountMock();
    mountWhileOn(live.standIn, mounts.signal, mount);

    mounts.abort();
    expect(mountSignal(mount, 0).aborted).toBe(true);

    await turn(false);
    await turn(true);
    expect(mount).toHaveBeenCalledOnce();
  });

  it("mounts nothing given an aborted signal", async () => {
    await fakeBrowser.storage.sync.set({ standIn: false });
    const live = await follow();
    const mount = mountMock();

    mountWhileOn(live.standIn, AbortSignal.abort(), mount);
    await turn(true);

    expect(mount).not.toHaveBeenCalled();
  });

  it("mounts each page's feature until that page's signal aborts", async () => {
    const live = await follow();
    const first = new AbortController();
    const second = new AbortController();
    const mountFirst = mountMock();
    const mountSecond = mountMock();
    mountWhileOn(live.standIn, first.signal, mountFirst);
    mountWhileOn(live.standIn, second.signal, mountSecond);

    await turn(false);
    await turn(true);
    expect(mountFirst).toHaveBeenCalledTimes(2);
    expect(mountSecond).toHaveBeenCalledTimes(2);

    first.abort();
    await turn(false);
    await turn(true);
    expect(mountFirst).toHaveBeenCalledTimes(2);
    expect(mountSecond).toHaveBeenCalledTimes(3);
  });
});
