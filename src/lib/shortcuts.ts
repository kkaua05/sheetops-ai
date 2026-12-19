/**
 * Keyboard shortcuts, as a pure mapping from a key event to an action.
 *
 * Kept free of React and the DOM so the rules (especially "never steal
 * Ctrl+Z from a text field") can be unit-tested.
 */

export type ShortcutAction =
  | { type: "palette" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "import" }
  | { type: "module"; index: number };

export interface KeyInput {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * @param editable focus is in an input, textarea, select or contenteditable.
 *   There Ctrl+Z/Y belong to the browser's own text undo, so they are left alone.
 */
export function resolveShortcut(event: KeyInput, editable: boolean): ShortcutAction | null {
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();

  if (mod && !event.altKey && key === "k") return { type: "palette" };
  if (mod && !event.altKey && !event.shiftKey && key === "o") return { type: "import" };

  if (mod && !event.altKey && !editable) {
    if (key === "z") return event.shiftKey ? { type: "redo" } : { type: "undo" };
    if (key === "y" && !event.shiftKey) return { type: "redo" };
  }

  // Alt+1…9 jumps between modules. `code` (not `key`): on macOS Alt+1 types "¡".
  if (event.altKey && !mod && !event.shiftKey) {
    const match = /^Digit([1-9])$/.exec(event.code);
    if (match) return { type: "module", index: Number(match[1]) - 1 };
  }
  return null;
}

/** Whether keyboard focus is somewhere the user types text. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export const SHORTCUT_LABELS = {
  palette: "Ctrl K",
  undo: "Ctrl Z",
  redo: "Ctrl Shift Z",
  import: "Ctrl O",
} as const;
