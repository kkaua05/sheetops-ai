/**
 * Web Worker entry: parses a spreadsheet off the main thread.
 *
 * Receives a `ParseRequest` (the buffer is transferred, not copied) and posts
 * back a `ParseResponse`. All the logic lives in `parse-core.ts`.
 */

import { handleParseRequest, type ParseRequest } from "./parse-core";

self.onmessage = async (event: MessageEvent<ParseRequest>) => {
  const response = await handleParseRequest(event.data);
  (self as unknown as Worker).postMessage(response);
};
