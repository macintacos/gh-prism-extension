import { glob } from "./glob";

/** Upstream's doc file names, plus `LICENSE*`. */
export const DOC_FILES = glob("{*.md,*.mdx,*.rst,README*,CHANGELOG*,LICENSE*}");
/** Directories whose `.txt` files are Docs; other files under one keep their own rule. */
export const DOC_DIRS = glob("{doc,docs}");
/**
 * Directories not in upstream that put every file under them in Docs: man page sections and DocC
 * catalogs.
 */
export const DOC_TREE_DIRS = glob("{man1,man2,man3,man4,man5,man6,man7,man8,man9,*.docc}");
