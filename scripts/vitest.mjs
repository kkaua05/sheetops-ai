#!/usr/bin/env node
/**
 * Starts Vitest from a working directory whose drive letter is upper case.
 *
 * On Windows some shells (Git Bash, cmd opened by VS Code...) hand programs a
 * path such as `c:\Users\...`. Vite always spells the same path `C:\Users\...`,
 * so with Vitest 4 the runner and the test files end up loading `vitest` from
 * two "different" files and every test dies with "Vitest failed to find the
 * current suite". Normalizing the directory before Vitest starts avoids it, and
 * unlike a config option it also covers the worker processes.
 *
 * Usage (same arguments as the `vitest` command): `node scripts/vitest.mjs run src/lib/x.test.ts`
 */

import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** `c:\x` -> `C:\x`; any other path is returned unchanged. */
export function normalizeDriveLetter(directory) {
  return directory.replace(/^[a-z](?=:[\\/])/, (letter) => letter.toUpperCase());
}

const here = path.dirname(fileURLToPath(import.meta.url));
const root = normalizeDriveLetter(path.resolve(here, ".."));
const vitest = path.join(root, "node_modules", "vitest", "vitest.mjs");

// `import.meta.url` may be the entry point or a test importing the helper above.
const isEntry = process.argv[1] && normalizeDriveLetter(path.resolve(process.argv[1])) === normalizeDriveLetter(fileURLToPath(import.meta.url));
if (isEntry) {
  const child = spawn(process.execPath, [vitest, ...process.argv.slice(2)], { cwd: root, stdio: "inherit" });
  child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
  child.on("error", (error) => {
    console.error(`Could not start Vitest: ${error.message}`);
    process.exit(1);
  });
}
