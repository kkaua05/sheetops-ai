/**
 * Pre-flight check of an XLSX archive, BEFORE it is handed to the parser.
 *
 * An .xlsx is a ZIP. A hostile file can be a few KB on disk and expand to
 * gigabytes in memory ("zip bomb"), freezing or crashing the visitor's tab, and
 * the 15 MB upload limit does not help because it measures the compressed
 * size. The ZIP central directory declares every entry's uncompressed size, so
 * the total can be checked by reading a few bytes, without inflating anything.
 * (A header that lies about the size makes the decompressor fail its own size
 * check, so the declared numbers are trustworthy enough for this purpose.)
 *
 * Also rejects anything that is not a plain ZIP at all, which gives a clear
 * message for renamed files instead of a parser crash.
 */

import { LIMITS } from "@/config/limits";
import { SpreadsheetError } from "./errors";

const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_ENTRY_SIGNATURE = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
/** The end record is 22 bytes plus a comment of at most 65,535 bytes. */
const MAX_END_SEARCH = 22 + 0xffff;

const invalid = (): SpreadsheetError =>
  new SpreadsheetError("INVALID_XLSX", "O arquivo não é um XLSX válido. Ele pode estar corrompido ou ter sido renomeado.");

export function assertSafeXlsxArchive(buffer: ArrayBuffer | ArrayBufferView): void {
  // Browsers hand over an ArrayBuffer; Node (tests, tooling) hands over a Buffer view.
  const view = ArrayBuffer.isView(buffer)
    ? new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
    : new DataView(buffer);
  const length = view.byteLength;

  if (length < 22 || view.getUint32(0, true) !== LOCAL_HEADER_SIGNATURE) throw invalid();

  // Locate the end-of-central-directory record, scanning back from the end.
  let end = -1;
  for (let offset = length - 22; offset >= Math.max(0, length - MAX_END_SEARCH); offset--) {
    if (view.getUint32(offset, true) === END_OF_CENTRAL_DIRECTORY_SIGNATURE) {
      end = offset;
      break;
    }
  }
  if (end === -1) throw invalid();

  const entryCount = view.getUint16(end + 10, true);
  const directorySize = view.getUint32(end + 12, true);
  const directoryOffset = view.getUint32(end + 16, true);

  // ZIP64 markers: far beyond any spreadsheet this tool accepts.
  if (entryCount === 0xffff || directoryOffset === 0xffffffff || directorySize === 0xffffffff) {
    throw new SpreadsheetError("FILE_TOO_LARGE", "O arquivo XLSX é grande ou complexo demais para ser importado.");
  }
  if (entryCount === 0 || directoryOffset + directorySize > length) throw invalid();
  if (entryCount > LIMITS.MAX_XLSX_ENTRIES) {
    throw new SpreadsheetError("INVALID_XLSX", "O arquivo XLSX tem uma estrutura interna anormal e não pode ser importado.");
  }

  const maxBytes = LIMITS.MAX_XLSX_UNCOMPRESSED_MB * 1024 * 1024;
  let total = 0;
  let cursor = directoryOffset;

  for (let entry = 0; entry < entryCount; entry++) {
    if (cursor + 46 > length || view.getUint32(cursor, true) !== CENTRAL_ENTRY_SIGNATURE) throw invalid();

    total += view.getUint32(cursor + 24, true);
    if (total > maxBytes) {
      throw new SpreadsheetError(
        "FILE_TOO_LARGE",
        `O conteúdo do arquivo XLSX descompactado excede ${LIMITS.MAX_XLSX_UNCOMPRESSED_MB} MB e não pode ser importado.`,
      );
    }

    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    cursor += 46 + nameLength + extraLength + commentLength;
  }
}
