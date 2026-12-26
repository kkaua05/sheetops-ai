/**
 * Public identity of the site: what search engines and link previews show.
 * Server-side only (read at build/render time), so `SITE_URL` is NOT a
 * NEXT_PUBLIC_ variable.
 */

export const SITE_NAME = "SheetOps AI";

export const SITE_TITLE = "SheetOps AI — Automação inteligente para planilhas";

export const SITE_DESCRIPTION =
  "Limpe, valide, consolide, compare e reconcilie arquivos XLSX e CSV com processamento local e automação segura por IA.";

const FALLBACK_SITE_URL = "http://localhost:3000";

/**
 * Canonical origin of the deployment (e.g. https://sheetops.example.com), used
 * for absolute links in the sitemap, robots.txt and social previews. Falls back
 * to localhost, which is only right for development.
 */
export function getSiteUrl(raw: string | undefined = process.env.SITE_URL): URL {
  const value = raw?.trim();
  if (!value) return new URL(FALLBACK_SITE_URL);
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return new URL(FALLBACK_SITE_URL);
    // Only the origin matters: a path or query in the setting must not leak into links.
    return new URL(url.origin);
  } catch {
    return new URL(FALLBACK_SITE_URL);
  }
}
