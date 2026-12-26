import { ImageResponse } from "next/og";
import { BEFORE_AFTER_EXAMPLES } from "@/lib/marketing/before-after";
import { SITE_NAME } from "@/config/site";

// The preview shown when the link is shared (chat apps, social networks).
export const alt = "SheetOps AI: suas planilhas, finalmente sob controle";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const GREEN = "#15803d";

export default function Image() {
  const rows = BEFORE_AFTER_EXAMPLES.slice(0, 4);
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 64,
          background: "#f8f8f6",
          color: "#111827",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: 16,
              background: GREEN,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#fff",
              fontSize: 36,
              fontWeight: 700,
            }}
          >
            S
          </div>
          <div style={{ fontSize: 34, fontWeight: 700 }}>{SITE_NAME}</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
          <div style={{ display: "flex", flexDirection: "column", fontSize: 76, fontWeight: 700, lineHeight: 1.05 }}>
            <span>Suas planilhas.</span>
            <span style={{ color: GREEN }}>Finalmente sob controle.</span>
          </div>
          <div style={{ fontSize: 30, color: "#4b5563" }}>
            Limpe, valide, compare e reconcilie XLSX e CSV, direto no navegador.
          </div>
        </div>

        <div style={{ display: "flex", gap: 16 }}>
          {rows.map((row) => (
            <div
              key={row.column}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                padding: "14px 20px",
                borderRadius: 14,
                background: "#ffffff",
                border: "2px solid #e5e7eb",
                fontSize: 22,
              }}
            >
              <span style={{ color: "#6b7280", textDecoration: "line-through" }}>{row.before.trim()}</span>
              <span style={{ color: GREEN, fontWeight: 700 }}>{row.after}</span>
            </div>
          ))}
        </div>
      </div>
    ),
    { ...size },
  );
}
