/**
 * Make a string safe to use as a download file name.
 *
 * The name derives from the imported file's name, which a third party
 * controls. Path separators, control characters and characters Windows forbids
 * are removed, so a crafted name cannot suggest a path or an odd extension.
 */
export function safeFileName(name: string, fallback = "arquivo"): string {
  const cleaned = name
    .replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, "_")
    .replace(/\s+/g, " ")
    .replace(/^[.\s_]+|[.\s]+$/g, "")
    .slice(0, 150);
  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * Trigger a browser download for an object URL and release it afterwards.
 * Client-side only.
 */
export function triggerDownload(url: string, fileName: string): void {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = safeFileName(fileName);
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoke the object URL after the download has been initiated.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
