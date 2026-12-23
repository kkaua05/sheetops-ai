/**
 * Web Worker entry: parses a spreadsheet off the main thread.
 *
 * Receives a `ParseRequest` (the buffer is transferred, not copied) and posts
 * back first `{ started: true }`, then a `ParseResponse`. All the logic lives
 * in `parse-core.ts`.
 */

import {
  handleParseRequest,
  toParseFailure,
  type ParseRequest,
  type ParseResponse,
  type WorkerMessage,
} from "./parse-core";

const post = (message: WorkerMessage): void => (self as unknown as Worker).postMessage(message);

self.onmessage = async (event: MessageEvent<ParseRequest>) => {
  post({ started: true });

  let response: ParseResponse;
  try {
    response = await handleParseRequest(event.data);
  } catch (error) {
    // `handleParseRequest` does not throw; this keeps the main thread from
    // waiting forever if that ever changes.
    response = { ok: false, error: toParseFailure(error) };
  }

  try {
    post(response);
  } catch (error) {
    // The dataset could not be cloned back (e.g. too big): say so instead of
    // staying silent, which would leave the import spinning forever.
    post({ ok: false, error: toParseFailure(error) });
  }
};
