import { glob } from "./glob";

export const DOC_FILES = glob("{*.md,*.mdx,*.rst,README*,CHANGELOG*,LICENSE*}");
export const DOC_DIRS: ReadonlySet<string> = new Set(["doc", "docs"]);
export const MAN_DIRS: ReadonlySet<string> = new Set([
  "man1",
  "man2",
  "man3",
  "man4",
  "man5",
  "man6",
  "man7",
  "man8",
  "man9",
]);
