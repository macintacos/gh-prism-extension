import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { savedMarks } from "../../../entrypoints/content/guide/marks";

const A = "a".repeat(40);
const B = "b".repeat(40);

beforeEach(() => fakeBrowser.reset());

describe("savedMarks", () => {
  it("keeps each pull request's reviewed commits apart, for the next page load", async () => {
    await savedMarks().mark("o/r#1", A, true);
    await savedMarks().mark("o/r#2", B, true);

    expect([...(await savedMarks().read("o/r#1"))]).toEqual([A]);
    expect([...(await savedMarks().read("o/r#2"))]).toEqual([B]);
  });

  it("keeps marks made at once, and takes one back", async () => {
    const marks = savedMarks();

    await Promise.all([
      marks.mark("o/r#1", A, true),
      marks.mark("o/r#1", B, true),
      marks.mark("o/r#1", A, false),
    ]);

    expect([...(await marks.read("o/r#1"))]).toEqual([B]);
  });

  it("keeps a mark another tab saved since", async () => {
    const [here, there] = [savedMarks(), savedMarks()];
    await here.mark("o/r#1", A, true);

    await there.mark("o/r#1", B, true);

    expect([...(await here.read("o/r#1"))].sort()).toEqual([A, B]);
  });

  it("reads as none reviewed, and says so, when storage fails", async () => {
    const warn = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new Error("context invalidated");
    vi.spyOn(fakeBrowser.storage.local, "get").mockRejectedValue(failure);

    expect([...(await savedMarks().read("o/r#1"))]).toEqual([]);
    await savedMarks().mark("o/r#1", A, true);

    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^gh-prism: /), failure);
    vi.restoreAllMocks();
  });
});
