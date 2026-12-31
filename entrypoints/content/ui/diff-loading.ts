/** What stands where the diffs will be: the loading bar and its count, over placeholder diffs. */

// ?inline: a plain import would ship in the manifest, styling every github.com page.
import css from "./diff-loading.css?inline";
import { el } from "./dom";
import { type LoadingView, loadingView } from "./loading-view";

/** The loading bar over placeholder diffs, carrying its own styles. */
export function diffLoadingView(doc: Document): LoadingView {
  const loading = loadingView(doc, diffSkeleton(doc));
  loading.root.classList.add("gh-prism-diff-loading");
  loading.root.append(Object.assign(doc.createElement("style"), { textContent: css }));
  return loading;
}

/** A placeholder diff: a file header over `lines` lines of code. */
const diffCard = (doc: Document, lines: number) =>
  el(
    doc,
    "div",
    "gh-prism-diff-card tw:flex tw:flex-col tw:gap-2.5 tw:pb-3.5 tw:overflow-hidden tw:border tw:border-border-default tw:rounded-medium",
    el(doc, "span", "gh-prism-diff-card-header"),
    ...Array.from({ length: lines }, () => el(doc, "span", "")),
  );

/** Placeholder diffs: a file header over a few lines of code each. */
const diffSkeleton = (doc: Document) =>
  el(
    doc,
    "div",
    "gh-prism-diff-skeleton tw:flex tw:flex-col tw:gap-4",
    ...[4, 2, 3].map((lines) => diffCard(doc, lines)),
  );
