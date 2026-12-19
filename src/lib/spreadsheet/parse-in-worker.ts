/**
 * Parse a file in a Web Worker, falling back to the main thread.
 *
 * A big XLSX takes seconds of CPU to unzip and read; on the main thread that
 * freezes the whole page (no spinner, no cancel). In a worker the UI stays
 * responsive. If workers are unavailable (old browser, blocked by policy, the
 * script failed to load) the same code runs on the main thread, so importing
 * never depends on worker support.
 *
 * A parse *error* (bad file) is a real answer and is returned as is; only a
 * worker that could not run at all triggers the fallback.
 */

import { handleParseRequest, type ParseRequest, type ParseResponse } from "./parse-core";

function runInWorker(request: ParseRequest): Promise<ParseResponse> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("./parse-worker.ts", import.meta.url), {
        type: "module",
      });
    } catch (error) {
      reject(error);
      return;
    }

    const finish = (action: () => void) => {
      worker.terminate();
      action();
    };

    worker.onmessage = (event: MessageEvent<ParseResponse>) =>
      finish(() => resolve(event.data));
    // Script failed to load/run, or a crash such as running out of memory.
    worker.onerror = (event) =>
      finish(() => reject(new Error(event.message || "Worker failed")));
    worker.onmessageerror = () =>
      finish(() => reject(new Error("Worker message could not be read")));

    // Transfer the bytes: no copy of a file that can be tens of MB.
    worker.postMessage(request, [request.buffer]);
  });
}

export async function parseInWorker(request: ParseRequest): Promise<ParseResponse> {
  if (typeof Worker === "undefined") return handleParseRequest(request);

  // The buffer is detached once transferred, so keep a copy only when we may
  // need to retry on the main thread. Copying costs one memcpy, far cheaper
  // than parsing, and keeps the fallback correct.
  const backup = request.buffer.slice(0);
  try {
    return await runInWorker(request);
  } catch {
    return handleParseRequest({ ...request, buffer: backup });
  }
}
