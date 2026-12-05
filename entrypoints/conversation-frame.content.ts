import { defineContentScript } from "wxt/utils/define-content-script";
import { MASTER_SWITCH, readSetting } from "@/utils/settings";
import { dressConversationFrame, showFrameReviewerFiles } from "./content/conversation/frame";

export default defineContentScript({
  matches: ["https://github.com/*/*/pull/*"],
  allFrames: true,
  runAt: "document_start",
  main: async (ctx) => {
    if (!(await readSetting(MASTER_SWITCH))) return;

    dressConversationFrame(window);
    showFrameReviewerFiles(window, fetch, ctx.signal);
  },
});
