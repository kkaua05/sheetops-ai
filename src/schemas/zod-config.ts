/**
 * Zod's "JIT" mode compiles parsers with `new Function`. To know whether that
 * is allowed it probes `Function("")` the first time a schema is built, and
 * Firefox logs a console ERROR for the probe when the page's CSP (ours: no
 * `unsafe-eval`) blocks it, even though Zod catches the failure.
 *
 * In the browser the probe is pointless (the CSP will always refuse it), so JIT
 * is switched off there. The server keeps the default: Node has no CSP and the
 * compiled parsers are faster. Import this module BEFORE any schema is built.
 */
import { z } from "zod";

if (typeof window !== "undefined") {
  z.config({ jitless: true });
}
