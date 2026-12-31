// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { shiftKeyOf, toggleKeyOf } from "../../../entrypoints/content/ui/toggle-keys";

const pressRead = <Key>(
  read: (event: KeyboardEvent) => Key,
  init: KeyboardEventInit,
  target: EventTarget = document.body,
) => {
  const event = new KeyboardEvent("keydown", { bubbles: true, ...init });
  let key: Key | undefined;
  target.addEventListener("keydown", (seen) => (key = read(seen as KeyboardEvent)), { once: true });
  target.dispatchEvent(event);
  return key;
};
const press = (init: KeyboardEventInit, target?: EventTarget) =>
  pressRead(toggleKeyOf, init, target);

describe("shiftKeyOf", () => {
  const pressShift = (init: KeyboardEventInit, target?: EventTarget) =>
    pressRead(shiftKeyOf, { key: "J", shiftKey: true, ...init }, target);

  it("reads the key pressed with Shift", () => {
    expect(pressShift({})).toBe("J");
  });

  it("ignores a capital typed without Shift, as under Caps Lock", () => {
    expect(pressShift({ shiftKey: false })).toBeUndefined();
  });

  it.each(["altKey", "ctrlKey", "metaKey"])("ignores a key with %s held too", (modifier) => {
    expect(pressShift({ [modifier]: true })).toBeUndefined();
  });

  it("ignores a held key's repeats", () => {
    expect(pressShift({ repeat: true })).toBeUndefined();
  });

  it("leaves a key typed into a field to the field", () => {
    const field = document.body.appendChild(document.createElement("textarea"));
    expect(pressShift({}, field)).toBeUndefined();
    field.remove();
  });
});

describe("toggleKeyOf", () => {
  it("reads \\ alone as the tree's key", () => {
    expect(press({ key: "\\" })).toBe("\\");
  });

  it("reads Shift with |, which Shift+\\ types on US and UK layouts, as the Conversation's key", () => {
    expect(press({ key: "|", shiftKey: true })).toBe("Shift+\\");
  });

  it("leaves \\ with Shift held to the layout that types it", () => {
    expect(press({ key: "\\", shiftKey: true })).toBeUndefined();
  });

  it.each(["altKey", "ctrlKey", "metaKey"])("ignores either key with %s held", (modifier) => {
    expect(press({ key: "\\", [modifier]: true })).toBeUndefined();
    expect(press({ key: "|", shiftKey: true, [modifier]: true })).toBeUndefined();
  });

  it("ignores a held key's repeats", () => {
    expect(press({ key: "\\", repeat: true })).toBeUndefined();
    expect(press({ key: "|", shiftKey: true, repeat: true })).toBeUndefined();
  });

  it("leaves a key typed into a field to the field", () => {
    const field = document.body.appendChild(document.createElement("textarea"));
    expect(press({ key: "\\" }, field)).toBeUndefined();
    expect(press({ key: "|", shiftKey: true }, field)).toBeUndefined();
    field.remove();
  });
});
