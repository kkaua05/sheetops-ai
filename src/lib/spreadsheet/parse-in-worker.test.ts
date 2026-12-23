import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseInWorker, WORKER_CRASH_MESSAGE, WORKER_START_TIMEOUT_MS } from "./parse-in-worker";
import type { ParseRequest, ParseResponse, WorkerMessage } from "./parse-core";

/**
 * A scriptable stand-in for `Worker` (jsdom has none). `postMessage` detaches
 * the transferred buffer exactly like a real transfer, so the main-thread
 * fallback is only correct if it uses the backup copy.
 */
class FakeWorker {
  static current: FakeWorker;
  /** Runs when the request is posted: script what the worker does next. */
  static onRequest: (worker: FakeWorker) => void = () => {};
  static throwOnConstruct = false;
  static throwOnPost = false;

  onmessage: ((event: { data: WorkerMessage }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onmessageerror: ((event: unknown) => void) | null = null;
  terminated = false;
  received: ParseRequest | null = null;

  constructor() {
    if (FakeWorker.throwOnConstruct) throw new Error("worker blocked by policy");
    FakeWorker.current = this;
  }

  postMessage(message: ParseRequest, transfer: ArrayBuffer[]) {
    if (FakeWorker.throwOnPost) throw new DOMException("cannot clone", "DataCloneError");
    this.received = message;
    structuredClone(transfer[0], { transfer }); // detaches the original buffer
    FakeWorker.onRequest(this);
  }

  terminate() {
    this.terminated = true;
  }

  emit(data: WorkerMessage) {
    this.onmessage?.({ data });
  }
}

const bytes = (text: string): ArrayBuffer => {
  const u8 = new TextEncoder().encode(text);
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
};

const csvRequest = (): ParseRequest => ({
  buffer: bytes("nome,idade\nAna,30\n"),
  fileName: "a.csv",
  fileSizeBytes: 18,
  kind: "csv",
});

const okResponse = (): ParseResponse => ({
  ok: true,
  dataset: { id: "ds_w", name: "do-worker.csv", columns: [], rows: [] } as never,
});

beforeEach(() => {
  vi.stubGlobal("Worker", FakeWorker);
  FakeWorker.onRequest = () => {};
  FakeWorker.throwOnConstruct = false;
  FakeWorker.throwOnPost = false;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("parseInWorker", () => {
  it("returns the worker's answer and shuts the worker down", async () => {
    FakeWorker.onRequest = (worker) => {
      worker.emit({ started: true });
      worker.emit(okResponse());
    };
    const response = await parseInWorker(csvRequest());

    expect(response).toEqual(okResponse());
    expect(FakeWorker.current.terminated).toBe(true);
    // The bytes were transferred to the worker, not parsed here.
    expect(FakeWorker.current.received?.fileName).toBe("a.csv");
  });

  it("returns a genuine parse error as is, without retrying on the main thread", async () => {
    const failure: ParseResponse = { ok: false, error: { code: "EMPTY_FILE", message: "vazio" } };
    FakeWorker.onRequest = (worker) => {
      worker.emit({ started: true });
      worker.emit(failure);
    };
    expect(await parseInWorker(csvRequest())).toEqual(failure);
  });

  describe("when the worker never starts", () => {
    it("parses on the main thread, from the backup of the detached buffer", async () => {
      FakeWorker.onRequest = (worker) => worker.onerror?.({ message: "failed to load" });
      const request = csvRequest();

      const response = await parseInWorker(request);

      expect(request.buffer.byteLength).toBe(0); // really detached by the transfer
      expect(response.ok).toBe(true);
      if (response.ok) expect(response.dataset.rows).toHaveLength(1);
      expect(FakeWorker.current.terminated).toBe(true);
    });

    it("falls back when the Worker constructor throws", async () => {
      FakeWorker.throwOnConstruct = true;
      expect((await parseInWorker(csvRequest())).ok).toBe(true);
    });

    it("falls back when the request cannot be posted, with the buffer intact", async () => {
      FakeWorker.throwOnPost = true;
      const response = await parseInWorker(csvRequest());
      expect(response.ok).toBe(true);
      expect(FakeWorker.current.terminated).toBe(true);
    });

    it("falls back when the worker never answers within the start timeout", async () => {
      vi.useFakeTimers();
      const pending = parseInWorker(csvRequest());
      await vi.advanceTimersByTimeAsync(WORKER_START_TIMEOUT_MS);

      const response = await pending;
      expect(response.ok).toBe(true);
      expect(FakeWorker.current.terminated).toBe(true);
      // A late reply from the abandoned worker changes nothing.
      expect(() => FakeWorker.current.emit(okResponse())).not.toThrow();
    });

    it("treats an unreadable message before the start signal as a worker that could not run", async () => {
      FakeWorker.onRequest = (worker) => worker.onmessageerror?.({});
      expect((await parseInWorker(csvRequest())).ok).toBe(true);
    });
  });

  describe("when the worker dies while parsing", () => {
    const expectCrashReport = (response: ParseResponse) => {
      expect(response).toEqual({ ok: false, error: { code: "FILE_TOO_COMPLEX", message: WORKER_CRASH_MESSAGE } });
    };

    it("reports the file as too heavy instead of repeating the crash on the main thread", async () => {
      FakeWorker.onRequest = (worker) => {
        worker.emit({ started: true });
        worker.onerror?.({ message: "out of memory" });
      };
      // A perfectly parseable file: had it been retried here, this would be ok.
      expectCrashReport(await parseInWorker(csvRequest()));
      expect(FakeWorker.current.terminated).toBe(true);
    });

    it("treats an unreadable message after the start signal the same way", async () => {
      FakeWorker.onRequest = (worker) => {
        worker.emit({ started: true });
        worker.onmessageerror?.({});
      };
      expectCrashReport(await parseInWorker(csvRequest()));
    });

    it("does not time out a worker that started: a long parse is legitimate", async () => {
      vi.useFakeTimers();
      let worker!: FakeWorker;
      FakeWorker.onRequest = (w) => {
        worker = w;
        w.emit({ started: true });
      };
      const pending = parseInWorker(csvRequest());
      await vi.advanceTimersByTimeAsync(WORKER_START_TIMEOUT_MS * 5);
      expect(worker.terminated).toBe(false);

      worker.emit(okResponse());
      expect(await pending).toEqual(okResponse());
    });
  });

  it("settles once: an error after the answer is ignored", async () => {
    FakeWorker.onRequest = (worker) => {
      worker.emit({ started: true });
      worker.emit(okResponse());
      worker.onerror?.({ message: "late" });
    };
    expect(await parseInWorker(csvRequest())).toEqual(okResponse());
  });

  it("parses on the main thread when the browser has no Worker at all", async () => {
    vi.stubGlobal("Worker", undefined);
    expect((await parseInWorker(csvRequest())).ok).toBe(true);
  });
});
