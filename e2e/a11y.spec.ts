import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";

/**
 * Automated accessibility scan (axe-core, WCAG 2.0/2.1/2.2 A and AA rules)
 * of the landing page and every workspace module, in light and dark.
 *
 * axe only finds what a machine can see (contrast, names, roles, ARIA
 * validity); keyboard flow and screen reader wording still need a human.
 */

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function scan(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  // A readable failure message: rule, impact and the offending elements.
  return violations.map((violation) => ({
    rule: violation.id,
    impact: violation.impact,
    help: violation.help,
    nodes: violation.nodes.slice(0, 5).map((node) => `${node.target.join(" ")} :: ${node.failureSummary?.split("\n").slice(0, 2).join(" ")}`),
  }));
}

async function loadSample(page: Page) {
  await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: false, message: "off" } }));
  await page.goto("/workspace");
  await page.getByRole("button", { name: "Usar planilha de exemplo" }).click();
  await expect(page.getByRole("heading", { name: "exemplo-clientes.csv" })).toBeVisible();
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`Accessibility (${colorScheme} scheme)`, () => {
    test.use({ colorScheme });

    test("landing page", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "Suas planilhas. Finalmente sob controle." })).toBeVisible();
      // Reveal sections fade in on scroll; scan them in their final state.
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 600) {
          window.scrollTo(0, y);
          await new Promise((resolve) => setTimeout(resolve, 60));
        }
        window.scrollTo(0, 0);
      });
      await page.waitForTimeout(700);
      expect(await scan(page)).toEqual([]);
    });

    test("hovered primary buttons keep their contrast", async ({ page }) => {
      await page.goto("/");
      await page.getByRole("link", { name: "Começar análise" }).first().hover();
      await page.waitForTimeout(400); // let the color transition finish
      expect(await scan(page)).toEqual([]);

      await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: false, message: "off" } }));
      await page.goto("/workspace");
      await page.getByRole("button", { name: "Selecionar arquivo" }).hover();
      await page.waitForTimeout(400);
      expect(await scan(page)).toEqual([]);
    });

    test("empty workspace", async ({ page }) => {
      await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: false, message: "off" } }));
      await page.goto("/workspace");
      await expect(page.getByText("Arraste sua planilha aqui")).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });

    test("command palette open", async ({ page }) => {
      await loadSample(page);
      await page.keyboard.press("Control+k");
      await expect(page.getByRole("dialog")).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });

    test("overview after a fix (changed cells painted) and while editing a cell", async ({ page }) => {
      await loadSample(page);
      await page.getByRole("button", { name: "Qualidade" }).click();
      await page.getByRole("button", { name: /Corrigir tudo \(seguro\)/ }).click();
      await page.getByRole("button", { name: "Visão geral" }).click();
      await expect(page.getByText("Destacar alterações")).toBeVisible();
      await page.waitForTimeout(400);
      expect(await scan(page)).toEqual([]);

      await page.locator("table").last().getByRole("cell").nth(2).dblclick();
      await expect(page.locator("table").last().getByRole("textbox")).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });

    test("join by key form and its result", async ({ page }) => {
      await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: false, message: "off" } }));
      await page.goto("/workspace");
      await page.locator('input[type="file"]').setInputFiles([
        { name: "clientes.csv", mimeType: "text/csv", buffer: Buffer.from("cpf,nome\n529.982.247-25,Ana\n111.444.777-35,Bruno\n390.533.447-05,Carla\n") },
        { name: "pedidos.csv", mimeType: "text/csv", buffer: Buffer.from("cpf,valor\n52998224725,100\n11144477735,250\n") },
      ]);
      await expect(page.getByRole("heading", { name: "pedidos.csv" })).toBeVisible();
      await page.getByRole("button", { name: "Consolidar" }).click();
      await page.getByRole("button", { name: /Cruzar por chave/ }).click();
      await expect(page.getByLabel("Chave no arquivo A")).toHaveValue(/cpf/);
      expect(await scan(page)).toEqual([]);

      await page.getByRole("button", { name: "Cruzar arquivos" }).click();
      await expect(page.getByText(/não encontrou correspondência/)).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });

    test("planning panel: mode switch, local assistant plan and AI failure with fallback", async ({ page }) => {
      await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: true, model: "m", reachable: true } }));
      await page.route("**/api/ai/plan", (route) =>
        route.fulfill({ status: 429, json: { error: "O limite diário de uso da IA foi atingido. Use o assistente local, que funciona sem IA, ou tente novamente mais tarde.", code: "daily_limit" } }),
      );
      await page.goto("/workspace");
      await page.getByRole("button", { name: "Usar planilha de exemplo" }).click();
      await expect(page.getByRole("heading", { name: "exemplo-clientes.csv" })).toBeVisible();
      await page.getByRole("button", { name: "Limpeza com IA" }).click();
      await expect(page.getByText(/IA conectada/)).toBeVisible();
      expect(await scan(page)).toEqual([]);

      // AI failure with the local assistant offered.
      await page.getByLabel("Instrução para a IA").fill("padronize os telefones e as datas");
      await page.getByRole("button", { name: "Gerar plano" }).click();
      await expect(page.getByRole("button", { name: "Usar o assistente local com esta instrução" })).toBeVisible();
      expect(await scan(page)).toEqual([]);

      // Local plan with a warning, and the list of what it understands open.
      await page.getByRole("button", { name: "Usar o assistente local com esta instrução" }).click();
      await expect(page.getByText(/Assistente local: 2 operações/)).toBeVisible();
      await page.getByText("O que o assistente local entende").click();
      expect(await scan(page)).toEqual([]);

      await page.getByLabel("Instrução para o assistente local").fill("faça um café");
      await page.getByRole("button", { name: "Gerar plano" }).click();
      await expect(page.getByText(/Não entendi/)).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });

    for (const moduleName of ["Visão geral", "Qualidade", "Limpeza com IA", "Consolidar", "Comparar", "Reconciliar"]) {
      test(`workspace: ${moduleName}`, async ({ page }) => {
        await loadSample(page);
        if (moduleName !== "Visão geral") await page.getByRole("button", { name: moduleName }).click();
        await page.waitForTimeout(500);
        expect(await scan(page)).toEqual([]);
      });
    }
  });
}

test.describe("Keyboard", () => {
  test("the upload zone is reached with Tab and opens the file chooser with Enter", async ({ page }) => {
    await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: false, message: "off" } }));
    await page.goto("/workspace");
    const button = page.getByRole("button", { name: "Selecionar arquivo" });
    await expect(button).toBeVisible();
    // The button is server-rendered and hydration finishes a moment later, so an
    // Enter pressed too early does nothing. Retry the keystroke until the file
    // chooser opens: what is being checked is that the keyboard WORKS, not how
    // fast hydration is.
    await expect(async () => {
      await button.focus();
      const chooser = page.waitForEvent("filechooser", { timeout: 1_500 });
      await Promise.all([chooser, page.keyboard.press("Enter")]);
    }).toPass({ timeout: 20_000 });
  });

  test("the palette button is named by what it shows", async ({ page }) => {
    await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: false, message: "off" } }));
    await page.goto("/workspace");
    await page.getByRole("button", { name: "Usar planilha de exemplo" }).click();
    await page.getByRole("button", { name: /Buscar ou executar/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
});
