// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import type { ContentScriptContext } from "wxt/utils/content-script-context";
import {
  dressConversationFrame,
  showFrameReviewerFiles,
} from "../entrypoints/content/conversation/frame";
import conversationFrameScript from "../entrypoints/conversation-frame.content";

vi.mock(import("../entrypoints/content/conversation/frame"), () => ({
  dressConversationFrame: vi.fn(),
  showFrameReviewerFiles: vi.fn(),
}));

const ctx = { signal: new AbortController().signal } as ContentScriptContext;

beforeEach(() => {
  fakeBrowser.reset();
  vi.clearAllMocks();
});

describe("conversation frame script", () => {
  it("does nothing while gh-prism is turned off", async () => {
    await fakeBrowser.storage.sync.set({ enabled: false });

    await conversationFrameScript.main(ctx);

    expect(dressConversationFrame).not.toHaveBeenCalled();
    expect(showFrameReviewerFiles).not.toHaveBeenCalled();
  });

  it("dresses the frame and lists reviewer files while gh-prism is on", async () => {
    await conversationFrameScript.main(ctx);

    expect(dressConversationFrame).toHaveBeenCalledWith(window);
    expect(showFrameReviewerFiles).toHaveBeenCalledWith(
      window,
      fetch,
      expect.objectContaining({ on: true }),
      ctx.signal,
    );
  });

  it("hands the frame the code owners setting as it follows it", async () => {
    await fakeBrowser.storage.sync.set({ codeOwners: false });

    await conversationFrameScript.main(ctx);

    const [, , codeOwners] = vi.mocked(showFrameReviewerFiles).mock.calls[0] ?? [];
    expect(codeOwners?.on).toBe(false);
  });
});
