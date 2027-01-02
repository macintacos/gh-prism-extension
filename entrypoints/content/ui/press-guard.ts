/**
 * Wires `node` to run `onPress` when a press began on an earlier control of the same `key`: a
 * symbol the control's module creates once, so the re-mounted control has the same one and no
 * other module's control can.
 */
export type PressGuard = (node: HTMLElement, key: symbol, onPress: () => void) => void;

/**
 * For the whole of `visit`, a guard for presses the page re-mounts their control under: GitHub's
 * hydration can replace the control between pointerdown and pointerup, and then a mouse press
 * fires no click. A tap still clicks the re-mounted control, so the guard leaves touch alone.
 * A press is forgotten once the pointer is released, cancelled, or pressed again anywhere.
 */
export function pressGuard(doc: Document, visit: AbortSignal): PressGuard {
  let pressed: { key: symbol; node: HTMLElement } | undefined;
  const forget = () => (pressed = undefined);
  // After the node's own pointerup, which bubbles up to here.
  doc.addEventListener("pointerup", forget, { signal: visit });
  doc.addEventListener("pointercancel", forget, { signal: visit });
  // A frame can take the release. Captured, so it runs before the node's own pointerdown.
  doc.addEventListener("pointerdown", forget, { capture: true, signal: visit });
  return (node, key, onPress) => {
    node.addEventListener("pointerdown", (event) => {
      // Only the primary button's press ends in a click.
      if (event.button === 0 && event.pointerType !== "touch") pressed = { key, node };
    });
    node.addEventListener("pointerup", () => {
      if (pressed?.key === key && !pressed.node.isConnected) onPress();
    });
  };
}
