// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paintStructural } from "../../../entrypoints/content/diffs/structural";
import { ADDED_ROW_ATTR, FILLER_ATTR } from "../../../entrypoints/content/diffs/structural-attrs";
import {
  dropUnmounted,
  type PairingSnapshots,
  pairTable,
  restoreTable,
} from "../../../entrypoints/content/diffs/structural-pairing";
import {
  changedCells,
  commitPage,
  fillerCells,
  type findFilesPage,
  lineRowOfAnchor,
} from "../../../entrypoints/content/files-page";
import type { LineAnnotation, StructuralFile } from "../../../utils/structural/changes";
import commitWhitespaceSplit from "../../fixtures/commit-page-diff-whitespace-split.html?raw";
import { anchorOfTable, mountDiffs, sectionsOf, tableAt } from "../../fixtures/diff-tables";
import prUnified from "../../fixtures/files-page-diff-unified.html?raw";
import prUnifiedDataCells from "../../fixtures/files-page-diff-unified-data-cells.html?raw";
import pairingSplit from "../../fixtures/files-page-pairing-split.html?raw";
import pairingSplitDataCells from "../../fixtures/files-page-pairing-split-data-cells.html?raw";
import { stubHighlights } from "../../fixtures/highlights";
import { stubResizeObserver } from "../../fixtures/resize-observer";

// 121 `if "pk" in d:` matches 138 `if "pk" in obj:`; 126 opens `total` as 144 does.
const MATCHES = [
  { old: 121, new: 138, count: 3, shorter: 5 },
  { old: 126, new: 144, count: 4, shorter: 6 },
];

/** The pairing fixture and a Unified table in each of GitHub's two diff-line markups. */
const MARKUPS = [
  { markup: "class", pairing: pairingSplit, unified: prUnified },
  { markup: "data-cell", pairing: pairingSplitDataCells, unified: prUnifiedDataCells },
];

/** A file whose text is `table`'s mounted changed lines, with `matches`. */
const fileWith = (table: HTMLTableElement, matches?: StructuralFile["matches"]): StructuralFile => {
  const text: Record<"old" | "new", Record<number, string>> = { old: {}, new: {} };
  const annotations: Record<"old" | "new", Record<number, LineAnnotation>> = { old: {}, new: {} };
  for (const { side, line, textRoot } of changedCells(table)) {
    text[side][line] = textRoot.textContent ?? "";
    annotations[side][line] = { quiet: true };
  }
  return { annotations, text, ...(matches && { matches }) };
};

/** Each row's old and new line numbers, `-` for a side with none. */
const rowLines = (table: HTMLTableElement) =>
  [...table.querySelectorAll('tr:is(.diff-line-row, [class*="diffLineRow__"])')].map((row) => {
    const [oldNumber, , newNumber] = row.children;
    const number = (cell: Element | undefined) => cell?.getAttribute("data-line-number") ?? "-";
    return `${number(oldNumber)}|${number(newNumber)}`;
  });

const rowsAround = (table: HTMLTableElement, from: string, count: number) => {
  const all = rowLines(table);
  const at = all.findIndex((row) => row.startsWith(`${from}|`));
  return all.slice(at, at + count);
};

const cellOf = (table: HTMLTableElement, suffix: string) => {
  const cell = table.querySelector(`td[data-line-anchor$="${suffix}"]`);
  if (!cell) throw new Error(`no ${suffix}`);
  return cell;
};

describe.each(MARKUPS)("pairTable ($markup markup)", ({ pairing }) => {
  let snapshots: PairingSnapshots;

  beforeEach(() => {
    snapshots = new Map();
  });

  it("lines a new line up opposite its matching old line, leaving the other old line opposite empty space", () => {
    const table = tableAt(mountDiffs(pairing));

    pairTable(table, fileWith(table, MATCHES), snapshots);

    expect(rowsAround(table, "119", 4)).toEqual(["119|137", "120|-", "121|138", "122|139"]);
  });

  it("re-pairs a table with a changed cell outside its file's hunks", () => {
    const table = tableAt(mountDiffs(pairing));
    const file = fileWith(table, MATCHES);
    const { 120: _, ...oldAnnotations } = file.annotations.old;
    const outside = {
      ...file,
      annotations: { ...file.annotations, old: oldAnnotations },
      text: { ...file.text, old: { ...file.text.old, 120: "something else" } },
    };

    pairTable(table, outside, snapshots);

    expect(rowsAround(table, "119", 4)).toEqual(["119|137", "120|-", "121|138", "122|139"]);
  });

  it("adds a row where a block needs more rows than GitHub drew", () => {
    const table = tableAt(mountDiffs(pairing));

    pairTable(table, fileWith(table, MATCHES), snapshots);

    expect(rowsAround(table, "125", 5)).toEqual([
      "125|142",
      "-|143",
      "126|144",
      "127|-",
      "128|145",
    ]);
    expect(table.querySelectorAll(`tr[${ADDED_ROW_ATTR}]`)).toHaveLength(1);
  });

  it("keeps each side's line numbers in file order", () => {
    const table = tableAt(mountDiffs(pairing));
    pairTable(table, fileWith(table, MATCHES), snapshots);

    const numbers = (side: string) =>
      [...table.querySelectorAll(`td.new-diff-line-number[data-diff-side="${side}"]`)].map((cell) =>
        Number(cell.getAttribute("data-line-number")),
      );
    expect(numbers("left")).toEqual(numbers("left").toSorted((a, b) => a - b));
    expect(numbers("right")).toEqual(numbers("right").toSorted((a, b) => a - b));
  });

  it("gives created empty space no line number, anchor, or control", () => {
    const table = tableAt(mountDiffs(pairing));
    pairTable(table, fileWith(table, MATCHES), snapshots);

    const fillers = [...table.querySelectorAll(`[${FILLER_ATTR}]`)];
    expect(fillers.length).toBeGreaterThan(0);
    for (const filler of fillers) {
      expect(filler.matches('td:is(.empty-diff-line, [data-diff-cell="empty"])')).toBe(true);
      expect(filler.hasAttribute("data-line-number")).toBe(false);
      expect(filler.hasAttribute("data-line-anchor")).toBe(false);
      expect(filler.querySelector("button")).toBeNull();
    }
  });

  it("builds empty space and added rows in its table's own markup", () => {
    const table = tableAt(mountDiffs(pairing));
    const githubRow = table.querySelector(
      'tr:is(.diff-line-row, [class*="diffLineRow__"])',
    )?.className;
    const dataCells = table.querySelector("td[data-diff-cell]") !== null;
    pairTable(table, fileWith(table, MATCHES), snapshots);

    for (const filler of table.querySelectorAll<HTMLTableCellElement>(`[${FILLER_ATTR}]`)) {
      const side = filler.cellIndex < 2 ? "left" : "right";
      if (dataCells) {
        expect(filler.getAttribute("data-diff-cell")).toBe("empty");
        expect(filler.getAttribute("data-diff-side")).toBe(side);
        expect(filler.classList.contains("empty-diff-line")).toBe(false);
      } else {
        expect(filler.classList.contains("empty-diff-line")).toBe(true);
      }
    }
    for (const row of table.querySelectorAll(`tr[${ADDED_ROW_ATTR}]`))
      expect(row.className).toBe(githubRow);
  });

  it("keeps a line cell found by its anchor and as a changed cell inside an added row", () => {
    const diffs = mountDiffs(pairing);
    const table = tableAt(diffs);
    pairTable(table, fileWith(table, MATCHES), snapshots);
    const page = { diffs } as unknown as NonNullable<ReturnType<typeof findFilesPage>>;
    const added = table.querySelector(`tr[${ADDED_ROW_ATTR}]`);

    expect(
      lineRowOfAnchor(page, cellOf(table, "L127").getAttribute("data-line-anchor") ?? ""),
    ).toBe(added);
    expect(changedCells(table).find((cell) => cell.side === "old" && cell.line === 127)?.row).toBe(
      added,
    );
  });

  it("moves a review thread with its line", () => {
    const table = tableAt(mountDiffs(pairing));
    const thread = document.createElement("div");
    cellOf(table, "R138").append(thread);

    pairTable(table, fileWith(table, MATCHES), snapshots);

    expect(thread.closest("tr")).toBe(cellOf(table, "L121").closest("tr"));
  });

  it("changes nothing when run again on the same file", () => {
    const table = tableAt(mountDiffs(pairing));
    const file = fileWith(table, MATCHES);
    pairTable(table, file, snapshots);
    const once = table.outerHTML;

    expect(pairTable(table, file, snapshots)).toBe(false);
    expect(table.outerHTML).toBe(once);
  });

  it("re-pairs a table that replaced its rows from scratch, and the old snapshot drops once unmounted", () => {
    const diffs = mountDiffs(pairing);
    const file = fileWith(tableAt(diffs), MATCHES);
    pairTable(tableAt(diffs), file, snapshots);
    const region = tableAt(diffs).parentElement as HTMLElement;
    region.innerHTML = pairing;
    const fresh = tableAt(diffs);

    expect(pairTable(fresh, file, snapshots)).toBe(true);
    expect(rowsAround(fresh, "125", 5)).toEqual([
      "125|142",
      "-|143",
      "126|144",
      "127|-",
      "128|145",
    ]);
    dropUnmounted(snapshots);
    expect([...snapshots.keys()]).toEqual([fresh]);
  });

  it("leaves a file with no matches as GitHub drew it", () => {
    const table = tableAt(mountDiffs(pairing));
    const before = table.outerHTML;

    expect(pairTable(table, fileWith(table), snapshots)).toBe(false);
    expect(table.outerHTML).toBe(before);
  });

  it("leaves a table whose changed text differs from its file as GitHub drew it, and settles", () => {
    const table = tableAt(mountDiffs(pairing));
    const before = table.outerHTML;
    const matching = fileWith(table, MATCHES);
    const file = {
      ...matching,
      text: { ...matching.text, new: { ...matching.text.new, 138: "something else" } },
    };

    expect(pairTable(table, file, snapshots)).toBe(false);
    expect(table.outerHTML).toBe(before);
    expect(pairTable(table, file, snapshots)).toBe(false);
  });

  it("puts GitHub's rows back when the same table's file changes to one with nothing to pair", () => {
    const table = tableAt(mountDiffs(pairing));
    const before = table.outerHTML;
    pairTable(table, fileWith(table, MATCHES), snapshots);

    expect(pairTable(table, fileWith(table), snapshots)).toBe(true);
    expect(table.outerHTML).toBe(before);
  });

  it("re-pairs a table that kept its element but replaced its rows", () => {
    const diffs = mountDiffs(pairing);
    const table = tableAt(diffs);
    const file = fileWith(table, MATCHES);
    pairTable(table, file, snapshots);
    const github = tableAt(mountDiffs(pairing));
    document.body.replaceChildren(diffs);

    table.replaceChildren(...github.children);

    expect(pairTable(table, file, snapshots)).toBe(true);
    expect(rowsAround(table, "119", 4)).toEqual(["119|137", "120|-", "121|138", "122|139"]);
    expect(table.querySelectorAll(`tr[${ADDED_ROW_ATTR}]`)).toHaveLength(1);
  });

  it("leaves a block whose row lacks a side's cells as GitHub drew it", () => {
    const table = tableAt(mountDiffs(pairing));
    const file = fileWith(table, MATCHES);
    cellOf(table, "R144").previousElementSibling?.remove();

    expect(() => pairTable(table, file, snapshots)).not.toThrow();
    expect(table.querySelectorAll(`tr[${ADDED_ROW_ATTR}]`)).toHaveLength(0);
    expect(rowsAround(table, "120", 2)).toEqual(["120|-", "121|138"]);
  });

  it("leaves a row whose cells stay put untouched", () => {
    const table = tableAt(mountDiffs(pairing));
    // Context row 122|139 turned into a changed one, extending the block 120-121|138 to three rows.
    const row = cellOf(table, "R139").closest("tr");
    const [, oldCode, , newCode] = row?.children ?? [];
    const anchor = newCode?.getAttribute("data-line-anchor") ?? "";
    oldCode?.setAttribute("data-line-anchor", anchor.replace(/R139$/, "L122"));
    oldCode?.querySelector("code")?.classList.add("deletion");
    newCode?.querySelector("code")?.classList.add("addition");
    const file = fileWith(table, [
      { old: 121, new: 138, count: 3, shorter: 5 },
      { old: 122, new: 139, count: 3, shorter: 5 },
    ]);
    const watcher = new MutationObserver(() => {});
    if (row) watcher.observe(row, { childList: true });

    pairTable(table, file, snapshots);

    expect(rowsAround(table, "120", 3)).toEqual(["120|-", "121|138", "122|139"]);
    expect(watcher.takeRecords()).toEqual([]);
  });
});

describe("fillerCells", () => {
  it("shapes a commit page's empty old side like GitHub's, divider included, with no grid id", () => {
    const github = [
      ...tableAt(mountDiffs(commitWhitespaceSplit)).querySelectorAll("td.empty-diff-line"),
    ];

    const filler = fillerCells(document, commitPage.emptySide.old, FILLER_ATTR);

    expect(filler.map((cell) => cell.className)).toEqual(github.map((cell) => cell.className));
    for (const [i, cell] of filler.entries()) {
      expect(cell.getAttribute("style")).toBe(github[i]?.getAttribute("style"));
      expect(cell.getAttribute("valign")).toBe("top");
      expect(cell.hasAttribute("data-grid-cell-id")).toBe(false);
      expect(cell.hasAttribute(FILLER_ATTR)).toBe(true);
    }
  });
});

describe.each(MARKUPS)("restoreTable ($markup markup)", ({ pairing }) => {
  it("restores GitHub's markup exactly, with a thread added while re-paired", () => {
    const expected = tableAt(mountDiffs(pairing));
    cellOf(expected, "R138").append(Object.assign(document.createElement("div"), { id: "t" }));
    const want = expected.outerHTML;
    const table = tableAt(mountDiffs(pairing));
    const snapshots: PairingSnapshots = new Map();
    pairTable(table, fileWith(table, MATCHES), snapshots);
    cellOf(table, "R138").append(Object.assign(document.createElement("div"), { id: "t" }));

    restoreTable(table, snapshots);

    expect(table.outerHTML).toBe(want);
    expect(snapshots.size).toBe(0);
  });
});

describe.each(MARKUPS)("paintStructural's re-pairing ($markup markup)", ({ pairing, unified }) => {
  let controller: AbortController;
  let restoreHighlights: () => void;
  let sizes: ReturnType<typeof stubResizeObserver>;

  const paint = async (html: string, matches: StructuralFile["matches"]) => {
    const diffs = mountDiffs(html);
    const anchor = anchorOfTable(tableAt(diffs));
    const file = fileWith(tableAt(diffs), matches);
    const view = paintStructural(diffs, controller.signal, {
      annotationsOf: (path) => (path === anchor ? file : undefined),
      report: () => {},
    });
    view.sections?.(sectionsOf(diffs), new Set());
    await vi.advanceTimersByTimeAsync(100);
    return diffs;
  };

  beforeEach(() => {
    restoreHighlights = stubHighlights().restore;
    sizes = stubResizeObserver();
    vi.useFakeTimers();
    controller = new AbortController();
  });

  afterEach(() => {
    controller.abort();
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    sizes.restore();
    restoreHighlights();
  });

  it("re-pairs a split table and restores GitHub's markup on abort", async () => {
    const github = tableAt(mountDiffs(pairing));
    // Painting rewrites the table's inline style, which reserializes it unchanged.
    github.setAttribute("style", github.style.cssText);
    const want = github.outerHTML;
    const diffs = await paint(pairing, MATCHES);
    const table = tableAt(diffs);
    expect(rowsAround(table, "120", 2)).toEqual(["120|-", "121|138"]);

    controller.abort();

    expect(table.outerHTML).toBe(want);
  });

  it("ends on GitHub's Unified rows, with nothing gh-prism added, when Unified replaces a re-paired table's rows", async () => {
    const github = tableAt(mountDiffs(unified));
    const want = github.innerHTML;
    const diffs = await paint(pairing, MATCHES);
    const table = tableAt(diffs);

    table.replaceChildren(...github.children);
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();

    expect(table.innerHTML).toBe(want);
    expect(diffs.querySelectorAll(`[${ADDED_ROW_ATTR}], [${FILLER_ATTR}]`)).toHaveLength(0);
  });

  it("leaves a unified table as GitHub drew it", async () => {
    const want = tableAt(mountDiffs(unified)).outerHTML;
    const diffs = await paint(unified, [{ old: 1, new: 1, count: 5, shorter: 5 }]);

    expect(tableAt(diffs).outerHTML).toBe(want);
  });
});
