// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pressGuard } from "../../../entrypoints/content/ui/press-guard";

describe("pressGuard", () => {
  const UNIFIED = Symbol("unified");
  const SPLIT = Symbol("split");
  let visit: AbortController;
  const down = (node: Element, button = 0) =>
    node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button }));
  const up = (node: Element, button = 0) =>
    node.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button }));
  const button = () => document.body.appendChild(document.createElement("button"));

  beforeEach(() => {
    visit = new AbortController();
  });

  afterEach(() => {
    visit.abort();
    document.body.replaceChildren();
  });

  it("runs the press on the control re-mounted under it", () => {
    const guard = pressGuard(document, visit.signal);
    const onPress = vi.fn();
    const first = button();
    guard(first, UNIFIED, onPress);

    down(first);
    first.remove();
    const second = button();
    guard(second, UNIFIED, onPress);
    up(second);

    expect(onPress).toHaveBeenCalledOnce();
  });

  it("leaves a press alone that ends on the button it started on", () => {
    const guard = pressGuard(document, visit.signal);
    const onPress = vi.fn();
    const only = button();
    guard(only, UNIFIED, onPress);

    down(only);
    up(only);

    expect(onPress).not.toHaveBeenCalled();
  });

  it("ignores a re-mounted control of another key", () => {
    const guard = pressGuard(document, visit.signal);
    const onPress = vi.fn();
    const first = button();
    guard(first, UNIFIED, vi.fn());

    down(first);
    first.remove();
    const second = button();
    guard(second, SPLIT, onPress);
    up(second);

    expect(onPress).not.toHaveBeenCalled();
  });

  it.each([
    ["middle", 1],
    ["right", 2],
  ])("ignores a %s-button press, which fires no click", (_name, pointerButton) => {
    const guard = pressGuard(document, visit.signal);
    const onPress = vi.fn();
    const first = button();
    guard(first, UNIFIED, onPress);

    down(first, pointerButton);
    first.remove();
    const second = button();
    guard(second, UNIFIED, onPress);
    up(second, pointerButton);

    expect(onPress).not.toHaveBeenCalled();
  });

  it("leaves a touch to the click it fires on the re-mounted control", () => {
    const guard = pressGuard(document, visit.signal);
    const onPress = vi.fn();
    const touch = { bubbles: true, pointerType: "touch" };
    const first = button();
    guard(first, UNIFIED, onPress);

    first.dispatchEvent(new PointerEvent("pointerdown", touch));
    first.remove();
    const second = button();
    guard(second, UNIFIED, onPress);
    second.dispatchEvent(new PointerEvent("pointerup", touch));

    expect(onPress).not.toHaveBeenCalled();
  });

  it.each([
    ["right press", { button: 2 }, (control: Element) => control],
    ["touch", { pointerType: "touch" }, (control: Element) => control],
    ["press elsewhere on the page", {}, () => document.body],
  ])(
    "forgets a press whose release never reached the page at the next %s",
    (_name, nextPress, pressTarget) => {
      const guard = pressGuard(document, visit.signal);
      const onPress = vi.fn();
      const first = button();
      guard(first, UNIFIED, onPress);

      down(first);
      first.remove();
      const second = button();
      guard(second, UNIFIED, onPress);
      pressTarget(second).dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, ...nextPress }),
      );
      second.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, ...nextPress }));

      expect(onPress).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["released", "pointerup"],
    ["cancelled", "pointercancel"],
  ])("forgets a press %s anywhere else", (_name, type) => {
    const guard = pressGuard(document, visit.signal);
    const onPress = vi.fn();
    const first = button();
    guard(first, UNIFIED, onPress);

    down(first);
    document.body.dispatchEvent(new PointerEvent(type, { bubbles: true }));
    first.remove();
    const second = button();
    guard(second, UNIFIED, onPress);
    up(second);

    expect(onPress).not.toHaveBeenCalled();
  });
});
