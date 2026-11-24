"use client";

/**
 * Reveal — fades and slides a section into view the first time it enters the
 * viewport. Pure CSS transition driven by a `data-revealed` attribute; the
 * IntersectionObserver only toggles that attribute, so the animation itself
 * stays on the GPU-friendly transform/opacity path and is skipped entirely
 * for prefers-reduced-motion (handled in globals.css).
 */

import * as React from "react";

interface RevealProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Extra delay before the element animates in, in milliseconds. */
  delay?: number;
  as?: "div" | "section";
}

export function Reveal({ children, delay = 0, style, as = "div", ...props }: RevealProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  // The initial state MUST be identical on the server and the client, otherwise
  // React reports a hydration mismatch on `data-revealed`. Any environment
  // check (e.g. IntersectionObserver support) therefore happens in the effect.
  const [revealed, setRevealed] = React.useState(false);

  React.useEffect(() => {
    const node = ref.current;
    if (!node) return;

    // Progressive enhancement: without IntersectionObserver, reveal rather than
    // leaving the content permanently hidden. Deferred so state is not set
    // synchronously inside the effect body.
    if (typeof IntersectionObserver === "undefined") {
      const frame = requestAnimationFrame(() => setRevealed(true));
      return () => cancelAnimationFrame(frame);
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setRevealed(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15, rootMargin: "0px 0px -10% 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const Tag = as;
  return (
    <Tag
      ref={ref}
      data-reveal=""
      data-revealed={revealed}
      style={{ transitionDelay: `${delay}ms`, ...style }}
      {...props}
    >
      {children}
    </Tag>
  );
}
