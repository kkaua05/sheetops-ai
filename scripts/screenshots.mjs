/**
 * Regenerates the README screenshots in docs/screenshots from a RUNNING
 * production server (`npm run build && npx next start -p 3100`):
 *
 *   BASE_URL=http://localhost:3100 node scripts/screenshots.mjs
 *
 * It only uses the built-in sample file, so no real data ever ends up in an image.
 */
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const base = process.env.BASE_URL ?? "http://localhost:3100";
const out = "docs/screenshots";
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: "light", locale: "pt-BR" })).newPage();
const closeToasts = async () => {
  for (const button of await page.getByRole("button", { name: "Fechar notificação" }).all()) await button.click();
  await page.waitForTimeout(300);
};
const shot = async (name, options = {}) => {
  await closeToasts();
  await page.screenshot({ path: `${out}/${name}.png`, ...options });
};

await page.goto(base);
await page.waitForTimeout(800);
await shot("landing");

await page.goto(`${base}/workspace`);
await page.getByRole("button", { name: "Usar planilha de exemplo" }).click();
await page.getByRole("heading", { name: "exemplo-clientes.csv" }).waitFor();
await page.waitForTimeout(600);
await shot("workspace-overview");

await page.getByRole("button", { name: "Qualidade" }).click();
await page.waitForTimeout(900);
await shot("quality");

await page.getByRole("button", { name: "Limpeza com IA" }).click();
await page.waitForTimeout(500);
const box = page.getByLabel(/Instrução para/);
await box.fill("Remova espaços extras, coloque os nomes em maiúsculas e padronize os telefones, as datas e os CPFs.");
await page.getByRole("button", { name: "Gerar plano" }).click();
await page.getByText("Plano de operações").waitFor();
await page.waitForTimeout(400);
await shot("local-assistant-plan", { fullPage: true });

await page.getByRole("button", { name: /Aplicar operações/ }).click();
await page.getByRole("button", { name: "Visão geral" }).click();
await page.waitForTimeout(700);
await closeToasts();
// The data table card with the changed cells painted: start at its search box.
await page.getByPlaceholder(/Buscar em todas as colunas/).scrollIntoViewIfNeeded();
await page.evaluate(() => window.scrollBy(0, 160));
await page.waitForTimeout(400);
await shot("before-after");

await browser.close();
