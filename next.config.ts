import type { NextConfig } from "next";
import { API_CSP } from "./src/lib/security/csp";

/**
 * Security headers sent with every response. The page Content-Security-Policy
 * is per request (it carries a nonce), so it is set in `src/proxy.ts`.
 */
const SECURITY_HEADERS = [
  // Never let the browser guess a type (blocks MIME-sniffing attacks).
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Anti-clickjacking, for browsers that predate `frame-ancestors`.
  { key: "X-Frame-Options", value: "DENY" },
  // Do not leak the path/query of this app to other sites.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Spreadsheet tooling needs none of these powerful features.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), browsing-topics=()",
  },
  // Isolate this origin's browsing context and its resources from other sites.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  // HTTPS only, for a year (ignored by browsers on plain HTTP).
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
];

const nextConfig: NextConfig = {
  // Do not advertise the framework.
  poweredByHeader: false,
  // ExcelJS only ever runs in the browser (it is imported dynamically from client
  // handlers). Keeping it out of the server bundle also keeps its Node-only
  // dependencies (unzipper, archiver) out of the code the server compiles.
  serverExternalPackages: ["exceljs"],
  reactStrictMode: true,
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      {
        // JSON endpoints render nothing: forbid everything and never cache.
        source: "/api/:path*",
        headers: [
          { key: "Content-Security-Policy", value: API_CSP },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
    ];
  },
};

export default nextConfig;
