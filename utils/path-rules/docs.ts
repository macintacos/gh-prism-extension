import { glob } from "./glob";

/** Upstream's doc file names, plus `LICENSE*`. */
export const DOC_FILES = glob("{*.md,*.mdx,*.rst,README*,CHANGELOG*,LICENSE*}");
/** Directories whose `.txt` files are Docs; other files under one keep their own rule. */
export const DOC_DIRS: ReadonlySet<string> = new Set(["doc", "docs"]);
/** Man page directories, not in upstream: every file under one is Docs. */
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
