import { describe, expect, it } from "vitest";
import { resolveShortcut, isEditableTarget, type KeyInput } from "./shortcuts";

const press = (key: string, extra: Partial<KeyInput> = {}): KeyInput => ({
  key,
  code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...extra,
});

describe("resolveShortcut", () => {
  it("opens the palette with Ctrl+K or Cmd+K, even inside a text field", () => {
    expect(resolveShortcut(press("k", { ctrlKey: true }), false)).toEqual({ type: "palette" });
    expect(resolveShortcut(press("k", { metaKey: true }), true)).toEqual({ type: "palette" });
  });

  it("maps undo and redo outside text fields", () => {
    expect(resolveShortcut(press("z", { ctrlKey: true }), false)).toEqual({ type: "undo" });
    expect(resolveShortcut(press("z", { metaKey: true, shiftKey: true }), false)).toEqual({ type: "redo" });
    expect(resolveShortcut(press("y", { ctrlKey: true }), false)).toEqual({ type: "redo" });
  });

  it("leaves Ctrl+Z/Y to the browser inside text fields", () => {
    expect(resolveShortcut(press("z", { ctrlKey: true }), true)).toBeNull();
    expect(resolveShortcut(press("y", { ctrlKey: true }), true)).toBeNull();
  });

  it("opens the file picker with Ctrl+O", () => {
    expect(resolveShortcut(press("o", { ctrlKey: true }), false)).toEqual({ type: "import" });
  });

  it("jumps to a module with Alt+digit, using the physical key", () => {
    expect(resolveShortcut(press("¡", { altKey: true, code: "Digit1" }), false)).toEqual({ type: "module", index: 0 });
    expect(resolveShortcut(press("3", { altKey: true, code: "Digit3" }), true)).toEqual({ type: "module", index: 2 });
  });

  it("ignores plain keys and unrelated combinations", () => {
    expect(resolveShortcut(press("z"), false)).toBeNull();
    expect(resolveShortcut(press("1", { code: "Digit1" }), false)).toBeNull();
    expect(resolveShortcut(press("k", { ctrlKey: true, altKey: true }), false)).toBeNull();
    expect(resolveShortcut(press("o", { ctrlKey: true, shiftKey: true }), false)).toBeNull();
  });
});

describe("isEditableTarget", () => {
  it("recognizes the elements where people type", () => {
    expect(isEditableTarget(document.createElement("input"))).toBe(true);
    expect(isEditableTarget(document.createElement("textarea"))).toBe(true);
    expect(isEditableTarget(document.createElement("select"))).toBe(true);
    expect(isEditableTarget(document.createElement("button"))).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});
