/**
 * Counts what each commit of a pull request changes, from its `.patch`: every commit's
 * `git format-patch` mail in one response. It reads the patch as it arrives and keeps only the
 * counts, so a patch of any size costs no more memory than its longest line.
 */

/** How much one commit changes. */
export interface CommitSize {
  readonly files: number;
  readonly added: number;
  readonly removed: number;
}

/** Each commit's size by its full SHA. A merge has none: a `.patch` leaves merges out. */
export type CommitSizes = Readonly<Record<string, CommitSize>>;

/** Counts a `.patch` handed to it in chunks, cut anywhere. */
export interface CommitSizeCounter {
  push(chunk: string): void;
  sizes(): CommitSizes;
}

// The fixed date is git's own marker for the first line of a format-patch mail.
const COMMIT = /^From ([0-9a-f]{40}) Mon Sep 17 00:00:00 2001$/;
const HUNK = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

export function commitSizeCounter(): CommitSizeCounter {
  const sizes: Record<string, { files: number; added: number; removed: number }> = {};
  let commit: { files: number; added: number; removed: number } | undefined;
  // The lines the open hunk still holds on each side. Only its header says where it ends, since
  // its own lines can look like any other line of the patch.
  let oldLeft = 0;
  let newLeft = 0;
  let partialLine = "";

  const readHunkLine = (line: string) => {
    const mark = line[0];
    if (mark === "\\") return;
    if (mark !== "+") oldLeft -= 1;
    if (mark !== "-") newLeft -= 1;
    if (!commit) return;
    if (mark === "+") commit.added += 1;
    if (mark === "-") commit.removed += 1;
  };

  const readHeaderLine = (line: string) => {
    if (line.startsWith("diff --git ")) {
      if (commit) commit.files += 1;
      return;
    }
    if (line.startsWith("@@ ") && commit?.files) {
      const hunk = HUNK.exec(line);
      oldLeft = hunk ? Number(hunk[1] ?? 1) : 0;
      newLeft = hunk ? Number(hunk[2] ?? 1) : 0;
      return;
    }
    const sha = line.startsWith("From ") ? COMMIT.exec(line)?.[1] : undefined;
    if (sha) {
      commit = { files: 0, added: 0, removed: 0 };
      sizes[sha] = commit;
    }
  };

  return {
    push(chunk) {
      const text = partialLine + chunk;
      let start = 0;
      // `partialLine` holds no newline, and rescanning it for each chunk of a long line is
      // quadratic.
      for (
        let end = text.indexOf("\n", partialLine.length);
        end >= 0;
        end = text.indexOf("\n", start)
      ) {
        const line = text.slice(start, end);
        if (oldLeft > 0 || newLeft > 0) readHunkLine(line);
        else readHeaderLine(line);
        start = end + 1;
      }
      partialLine = text.slice(start);
    },
    sizes: () => sizes,
  };
}
