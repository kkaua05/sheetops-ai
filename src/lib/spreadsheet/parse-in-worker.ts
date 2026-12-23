/**
 * Parse a file in a Web Worker, falling back to the main thread.
 *
 * A big XLSX takes seconds of CPU to unzip and read; on the main thread that
 * freezes the whole page (no spinner, no cancel). In a worker the UI stays
 * responsive. Three different things can go wrong, and they are NOT the same:
 *
 * - the parser says the file is bad: a real answer, returned as is;
 * - the worker could not run at all (old browser, blocked by policy, script
 *   failed or is too slow to load): nothing was parsed, so the same code runs
 *   on the main thread and importing never depends on worker support;
 * - the worker died WHILE parsing this file (typically out of memory):
 *   retrying on the main thread would repeat the crash and freeze the page, so
 *   the user is told the file is too heavy instead.
 *
 * The worker tells the last two apart by posting `{ started: true }` as soon as
 * it receives the request (see `parse-worker.ts`).
 */

import {
  handleParseRequest,
  isWorkerStarted,
  type ParseRequest,
  type ParseResponse,
  type WorkerMessage,
} from "./parse-core";

/** How long the worker script may take to load and receive the request. */
export const WORKER_START_TIMEOUT_MS = 10_000;

export const WORKER_CRASH_MESSAGE =
  "O navegador interrompeu a leitura deste arquivo, provavelmente por falta de memória. Tente um arquivo menor ou com menos colunas.";

type WorkerOutcome =
  | { kind: "response"; response: ParseResponse }
  /** The worker never began: nothing was parsed, a retry here is safe. */
  | { kind: "not-started" }
  /** The worker began and then died: a retry would likely do the same. */
  | { kind: "crashed" };

function runInWorker(request: ParseRequest, onStarted: () => void): Promise<WorkerOutcome> {
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("./parse-worker.ts", import.meta.url), { type: "module" });
    } catch {
      resolve({ kind: "not-started" });
      return;
    }

    let started = false;
    let settled = false;
    // Gives up on a worker whose script never loads (or never gets the request).
    const startTimer = setTimeout(() => {
      if (!started) settle({ kind: "not-started" });
    }, WORKER_START_TIMEOUT_MS);

    // Whatever happens first wins; later events (a late message from a worker
    // that was already given up on) are ignored.
    function settle(outcome: WorkerOutcome) {
      if (settled) return;
      settled = true;
      clearTimeout(startTimer);
      worker.terminate();
      resolve(outcome);
    }
    // Script failed to load/run, or a crash such as running out of memory.
    const died = () => settle(started ? { kind: "crashed" } : { kind: "not-started" });

    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      if (isWorkerStarted(event.data)) {
        started = true;
        clearTimeout(startTimer);
        onStarted();
        return;
      }
      settle({ kind: "response", response: event.data });
    };
    worker.onerror = died;
    worker.onmessageerror = died;

    try {
      // Transfer the bytes: no copy of a file that can be tens of MB.
      worker.postMessage(request, [request.buffer]);
    } catch {
      settle({ kind: "not-started" });
    }
  });
}

export async function parseInWorker(request: ParseRequest): Promise<ParseResponse> {
  if (typeof Worker === "undefined") return handleParseRequest(request);

  // The buffer is detached once transferred, so keep a copy for the one case
  // where it is needed: the worker never started. Copying costs one memcpy,
  // far cheaper than parsing, and the copy is released as soon as the worker
  // has taken over.
  let backup: ArrayBuffer | null = request.buffer.slice(0);
  const outcome = await runInWorker(request, () => {
    backup = null;
  });

  switch (outcome.kind) {
    case "response":
      return outcome.response;
    case "crashed":
      return { ok: false, error: { code: "FILE_TOO_COMPLEX", message: WORKER_CRASH_MESSAGE } };
    case "not-started":
      return handleParseRequest({ ...request, buffer: backup ?? request.buffer });
  }
}
