// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { columnSeparator } from "../../../entrypoints/content/ui/column-width";
import { setViewport } from "../../fixtures/viewport";

describe("columnSeparator", () => {
  beforeEach(() => setViewport({ width: 1400, height: 768 }));
  afterEach(() => setViewport({ width: 1024, height: 768 }));

  const separatorFor = ({
    onSize = vi.fn(),
    edge,
    widest,
  }: {
    onSize?: (width: number) => void;
    edge?: "start" | "end";
    widest?: (viewport: number) => number;
  } = {}) =>
    columnSeparator(document, {
      choice: { width: 300 },
      saveWidth: () => {},
      label: "Resize panel",
      onSize,
      edge,
      widest,
    });

  const press = (separator: HTMLElement, key: string) =>
    separator.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));

  const pointer = (separator: HTMLElement, type: string, clientX: number) =>
    separator.dispatchEvent(
      new PointerEvent(type, { pointerId: 1, button: 0, bubbles: true, clientX }),
    );

  it("names the separator by its label", () => {
    expect(separatorFor().separator.getAttribute("aria-label")).toBe("Resize panel");
  });

  it("tells onSize each width it sizes the column to", () => {
    const onSize = vi.fn();
    const { separator, size } = separatorFor({ onSize });

    size();
    press(separator, "ArrowRight");

    expect(onSize.mock.calls).toEqual([[300], [303]]);
  });

  it("marks which edge of the column it sits on, the end by default", () => {
    expect(separatorFor({ edge: "start" }).separator.dataset.edge).toBe("start");
    expect(separatorFor().separator.dataset.edge).toBe("end");
  });

  it("widens a start-edge column on ArrowLeft and narrows it on ArrowRight", () => {
    const left = vi.fn();
    const widening = separatorFor({ onSize: left, edge: "start" });
    widening.size();
    press(widening.separator, "ArrowLeft");

    const right = vi.fn();
    const narrowing = separatorFor({ onSize: right, edge: "start" });
    narrowing.size();
    press(narrowing.separator, "ArrowRight");

    expect(left.mock.calls).toEqual([[300], [303]]);
    expect(right.mock.calls).toEqual([[300], [297]]);
  });

  it("widens a start-edge column on a drag toward its start", () => {
    const onSize = vi.fn();
    const { separator } = separatorFor({ onSize, edge: "start" });

    pointer(separator, "pointerdown", 500);
    pointer(separator, "pointermove", 460);

    expect(onSize).toHaveBeenLastCalledWith(340);
  });

  it("holds a start-edge drag to the widest bound", () => {
    const onSize = vi.fn();
    const { separator } = separatorFor({ onSize, edge: "start", widest: () => 320 });

    pointer(separator, "pointerdown", 500);
    pointer(separator, "pointermove", 460);

    expect(onSize).toHaveBeenLastCalledWith(320);
  });
});
