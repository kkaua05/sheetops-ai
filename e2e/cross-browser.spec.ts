import { test, expect, type Page } from "@playwright/test";

/**
 * Smoke test that runs in every browser project (Chromium, Firefox, WebKit and
 * a phone-sized Chromium): the real flow a visitor follows, plus the two things
 * that only show up outside desktop Chromium: console errors (Firefox logs a
 * CSP violation that Chromium swallows) and a page that scrolls sideways.
 */

const sidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("landing and workspace: flow works, no console errors, no sideways scroll", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: false, reason: "not_configured" } }));

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await sidewaysScroll(page), "landing scrolls sideways").toBeLessThanOrEqual(0);

  await page.goto("/workspace?exemplo=1");
  await expect(page.getByRole("heading", { name: "exemplo-clientes.csv" })).toBeVisible();
  // Let late layout (tooltips, the table) settle before measuring.
  await page.waitForTimeout(500);
  expect(await sidewaysScroll(page), "workspace scrolls sideways").toBeLessThanOrEqual(0);

  // The module menu is a sidebar on wide screens and a strip of tabs on phones:
  // click whichever of the two is on screen.
  await page.locator("button:visible", { hasText: "Limpeza com IA" }).first().click();
  await page.getByLabel("Instrução para o assistente local").fill("Remova espaços extras e padronize os telefones e as datas");
  await page.getByRole("button", { name: "Gerar plano" }).click();
  await expect(page.getByText(/Assistente local: \d+ operações/)).toBeVisible();
  expect(await sidewaysScroll(page), "plan view scrolls sideways").toBeLessThanOrEqual(0);

  await page.getByRole("button", { name: /Aplicar operações/ }).click();
  await expect(page.getByText("Operações aplicadas")).toBeVisible();

  await page.locator("button:visible", { hasText: "Visão geral" }).first().click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar CSV" }).click();
  expect((await download).suggestedFilename()).toBe("exemplo-clientes-limpo.csv");

  expect(errors).toEqual([]);
});
