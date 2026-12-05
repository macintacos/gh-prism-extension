import { defineContentScript } from "wxt/utils/define-content-script";
import { CODE_OWNERS, MASTER_SWITCH, readSetting } from "@/utils/settings";
import { dressConversationFrame, showFrameReviewerFiles } from "./content/conversation/frame";
import { followSettings } from "./content/live-settings";

export default defineContentScript({
  matches: ["https://github.com/*/*/pull/*"],
  allFrames: true,
  runAt: "document_start",
  main: async (ctx) => {
    if (!(await readSetting(MASTER_SWITCH))) return;

    dressConversationFrame(window);
    const { codeOwners } = await followSettings([CODE_OWNERS], ctx.signal);
    showFrameReviewerFiles(window, fetch, codeOwners, ctx.signal);
  },
});
