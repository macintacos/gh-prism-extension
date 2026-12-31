/** How the guide words a commit wherever it shows one: its title, and how much it changes. */

import { capitalized } from "@/utils/commit-guide";
import type { CommitSize } from "@/utils/github/commit-sizes";
import { parseConventionalTitle } from "../commit/title-badge";
import { el } from "../ui/dom";
import { counts } from "../ui/line-counts";

/** A title as the guide says it: after its conventional prefix, starting with a capital. */
export const descriptionOf = (title: string): string =>
  capitalized(parseConventionalTitle(title)?.rest ?? title);

/** `text` with each part between backticks as code. */
export const codeSpans = (doc: Document, text: string): (Node | string)[] =>
  text
    .split(/`([^`]+)`/)
    .map((part, i) => (i % 2 === 1 ? el(doc, "code", "gh-prism-guide-code", part) : part))
    .filter((part) => part !== "");

/** "3 files", then the lines added and removed, said in words to screen readers. */
export function sizeOf(doc: Document, { files, added, removed }: CommitSize): HTMLElement[] {
  return [
    el(
      doc,
      "span",
      "gh-prism-guide-files tw:text-fg-muted",
      `${files} ${files === 1 ? "file" : "files"}`,
    ),
    el(
      doc,
      "span",
      "tw:flex tw:gap-1 tw:font-semibold tw:tabular-nums",
      ...counts(doc, { added, removed }),
      el(doc, "span", "sr-only", `${added} added, ${removed} removed`),
    ),
  ];
}
