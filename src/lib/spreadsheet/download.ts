/**
 * Trigger a browser download for an object URL and release it afterwards.
 * Client-side only.
 */
export function triggerDownload(url: string, fileName: string): void {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoke the object URL after the download has been initiated.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
