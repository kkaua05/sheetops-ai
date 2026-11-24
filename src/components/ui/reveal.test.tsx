import * as React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { act, render, screen, waitFor } from "@testing-library/react";
import { Reveal } from "./reveal";

afterEach(() => vi.unstubAllGlobals());

describe("Reveal", () => {
  it("renders identical hydration-sensitive attributes on server and client", () => {
    // Regression: the initial state used to depend on `typeof IntersectionObserver`,
    // which is undefined on the server (revealed) but defined in browsers
    // (hidden), producing a hydration mismatch on `data-revealed`.
    const server = renderToString(<Reveal>conteúdo</Reveal>);
    expect(server).toContain('data-revealed="false"');

    vi.stubGlobal("IntersectionObserver", class {
      observe() {}
      disconnect() {}
    });
    const { container } = render(<Reveal>conteúdo</Reveal>);
    expect(container.firstElementChild?.getAttribute("data-revealed")).toBe("false");
  });

  it("reveals when the element enters the viewport", () => {
    let trigger: (entries: Array<{ isIntersecting: boolean }>) => void = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: typeof trigger) {
        trigger = callback;
      }
      observe() {}
      disconnect = disconnect;
    });

    render(<Reveal data-testid="r">conteúdo</Reveal>);
    expect(screen.getByTestId("r").getAttribute("data-revealed")).toBe("false");

    act(() => trigger([{ isIntersecting: true }]));
    expect(screen.getByTestId("r").getAttribute("data-revealed")).toBe("true");
    expect(disconnect).toHaveBeenCalled();
  });

  it("reveals anyway when IntersectionObserver is unavailable", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    render(<Reveal data-testid="r">conteúdo</Reveal>);
    await waitFor(() => expect(screen.getByTestId("r").getAttribute("data-revealed")).toBe("true"));
  });
});
