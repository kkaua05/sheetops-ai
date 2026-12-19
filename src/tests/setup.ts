/**
 * Vitest global setup.
 *
 * Registers jest-dom matchers for DOM assertions in component tests, and makes
 * sure Web Storage exists.
 */
import "@testing-library/jest-dom/vitest";

/**
 * Node 25+ ships an experimental `localStorage` global that, without
 * `--localstorage-file`, is `undefined` and shadows the one jsdom provides, so
 * `window.localStorage` breaks every storage-related test. When the native
 * storage is unusable, install an in-memory one. It keeps the methods on the
 * prototype, like the real thing, so `vi.spyOn(Storage.prototype, ...)` works.
 */
function ensureWebStorage(): void {
  if (typeof window === "undefined") return;

  let usable = false;
  try {
    usable = typeof window.localStorage?.getItem === "function";
  } catch {
    usable = false;
  }
  if (usable) return;

  class MemoryStorage {
    #items = new Map<string, string>();

    get length(): number {
      return this.#items.size;
    }
    key(index: number): string | null {
      return [...this.#items.keys()][index] ?? null;
    }
    getItem(key: string): string | null {
      return this.#items.get(String(key)) ?? null;
    }
    setItem(key: string, value: string): void {
      this.#items.set(String(key), String(value));
    }
    removeItem(key: string): void {
      this.#items.delete(String(key));
    }
    clear(): void {
      this.#items.clear();
    }
  }

  const define = (name: string, value: unknown) => {
    for (const target of new Set<object>([globalThis, window])) {
      Object.defineProperty(target, name, { value, configurable: true, writable: true });
    }
  };
  define("Storage", MemoryStorage);
  define("localStorage", new MemoryStorage());
  define("sessionStorage", new MemoryStorage());
}

ensureWebStorage();

/** jsdom does not implement scrollIntoView (browsers do); components call it to follow a selection. */
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = function scrollIntoView() {};
}
