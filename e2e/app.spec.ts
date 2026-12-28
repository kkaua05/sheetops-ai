import { test, expect } from "@playwright/test";

/**
 * SheetOps AI — end-to-end smoke tests.
 *
 * These tests exercise the public surface of the app: the landing page and
 * the workspace shell. They do not depend on a live Groq API key; the AI
 * planning panel is only exercised for its empty/disabled states.
 */

test.describe("Home page", () => {
  test("renders the hero and CTA", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { name: "Suas planilhas. Finalmente sob controle." })).toBeVisible();
    await expect(page.getByRole("link", { name: "Começar análise" }).first()).toBeVisible();
  });

  test("navigates to the workspace", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Começar análise" }).first().click();

    await expect(page).toHaveURL(/\/workspace$/);
    await expect(page.getByText("Arraste sua planilha aqui")).toBeVisible();
  });
});

test.describe("Landing page demo and discoverability", () => {
  test("'Testar com exemplo' opens the workspace with the sample already imported, once", async ({ page }) => {
    await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: false, message: "off" } }));
    await page.goto("/");
    await page.getByRole("link", { name: "Testar com exemplo" }).click();

    await expect(page.getByRole("heading", { name: "exemplo-clientes.csv" })).toBeVisible();
    // The parameter is consumed, so a reload does not import it a second time.
    await expect(page).toHaveURL(/\/workspace$/);
    await page.reload();
    await expect(page.getByText("Arraste sua planilha aqui")).toBeVisible();
    await expect(page.getByRole("heading", { name: "exemplo-clientes.csv" })).toHaveCount(0);
  });

  test("the before/after panel shows the real sample values", async ({ page }) => {
    await page.goto("/");
    const examples = page.getByRole("list", { name: "Exemplos de correções" });
    await expect(examples.getByText("(11) 98765-4321")).toBeVisible();
    await expect(examples.getByText("529.982.247-25")).toBeVisible();
    await expect(page.getByText("5 correções automáticas")).toBeVisible();
  });

  test("publishes the link preview, icons, robots.txt and sitemap", async ({ page, request }) => {
    await page.goto("/");
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", /SheetOps AI/);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /opengraph-image/);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
    await expect(page.locator('link[rel="icon"]').first()).toHaveAttribute("href", /icon/);

    const og = await request.get("/opengraph-image");
    expect(og.status()).toBe(200);
    expect(og.headers()["content-type"]).toContain("image/png");

    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain("Disallow: /api/");
    expect(robots).toMatch(/Sitemap: https?:\/\/.+\/sitemap\.xml/);
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toContain("/workspace");
  });
});

test.describe("Workspace", () => {
  test("shows the module navigation", async ({ page }) => {
    await page.goto("/workspace");

    await expect(page.getByRole("navigation", { name: "Módulos" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Limpeza com IA" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Consolidar" })).toBeVisible();
  });

  test("switches modules via the sidebar", async ({ page }) => {
    await page.goto("/workspace");

    await page.getByRole("button", { name: "Limpeza com IA" }).click();
    await expect(page.getByRole("button", { name: "Limpeza com IA" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await page.getByRole("button", { name: "Consolidar" }).click();
    await expect(page.getByRole("button", { name: "Consolidar" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  test("rejects an unsupported file type", async ({ page }) => {
    await page.goto("/workspace");

    const input = page.locator('input[type="file"]');
    await input.setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("not a spreadsheet"),
    });

    await expect(
      page.getByRole("main").getByText("Formato não suportado. Use .xlsx ou .csv."),
    ).toBeVisible();
  });

  test("imports a CSV file and shows a preview", async ({ page }) => {
    await page.goto("/workspace");

    const csv = "nome,email\nAna,ana@example.com\nBruno,bruno@example.com\n";
    const input = page.locator('input[type="file"]');
    await input.setInputFiles({
      name: "contatos.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });

    // The dataset name should appear once parsing completes.
    await expect(page.getByRole("heading", { name: "contatos.csv" })).toBeVisible();
  });

  test("parses files in a Web Worker, not on the main thread", async ({ page }) => {
    // Spy on Worker so a silent fallback to the main thread cannot hide a
    // broken worker bundle (the app falls back on purpose, which would pass).
    await page.addInitScript(() => {
      const NativeWorker = window.Worker;
      const log: { created: number; replied: number; failed: number } = {
        created: 0,
        replied: 0,
        failed: 0,
      };
      (window as unknown as { __workerLog: typeof log }).__workerLog = log;
      window.Worker = class extends NativeWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          log.created++;
          // The worker first announces `{ started: true }`, then answers: only
          // the answer (it carries `ok`) counts as the reply.
          this.addEventListener("message", (event) => {
            if ("ok" in (event as MessageEvent).data) log.replied++;
          });
          this.addEventListener("error", () => log.failed++);
        }
      };
    });
    await page.goto("/workspace");

    await page.locator('input[type="file"]').setInputFiles({
      name: "no-worker.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("nome,email\nAna,ana@example.com\n"),
    });
    await expect(page.getByRole("heading", { name: "no-worker.csv" })).toBeVisible();

    const log = await page.evaluate(
      () => (window as unknown as { __workerLog: Record<string, number> }).__workerLog,
    );
    expect(log).toEqual({ created: 1, replied: 1, failed: 0 });
  });

  test("falls back to the main thread when the worker cannot start", async ({ page }) => {
    await page.addInitScript(() => {
      // A worker that fails to load: it errors before ever announcing itself.
      window.Worker = class {
        onerror: ((event: unknown) => void) | null = null;
        postMessage() {
          setTimeout(() => this.onerror?.({ message: "failed to load" }), 0);
        }
        terminate() {}
      } as unknown as typeof Worker;
    });
    await page.goto("/workspace");
    await page.locator('input[type="file"]').setInputFiles({
      name: "sem-worker.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("nome,email\nAna,ana@example.com\n"),
    });
    await expect(page.getByRole("heading", { name: "sem-worker.csv" })).toBeVisible();
  });

  test("reports a worker that dies mid-parse instead of repeating the crash on the main thread", async ({ page }) => {
    await page.addInitScript(() => {
      // A worker that starts on the file and then dies (out of memory).
      window.Worker = class {
        onmessage: ((event: { data: unknown }) => void) | null = null;
        onerror: ((event: unknown) => void) | null = null;
        postMessage() {
          setTimeout(() => {
            this.onmessage?.({ data: { started: true } });
            this.onerror?.({ message: "out of memory" });
          }, 0);
        }
        terminate() {}
      } as unknown as typeof Worker;
    });
    await page.goto("/workspace");
    await page.locator('input[type="file"]').setInputFiles({
      name: "pesado.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("nome,email\nAna,ana@example.com\n"),
    });

    await expect(page.getByRole("alert").filter({ hasText: "falta de memória" }).first()).toBeVisible();
    // The (perfectly parseable) file was NOT retried on the main thread.
    await expect(page.getByRole("heading", { name: "pesado.csv" })).toHaveCount(0);
  });

  test("imports an XLSX through the worker, with dates and a typed error", async ({ page }) => {
    await page.addInitScript(() => {
      const NativeWorker = window.Worker;
      const log = { created: 0, replied: 0, failed: 0 };
      (window as unknown as { __workerLog: typeof log }).__workerLog = log;
      window.Worker = class extends NativeWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          log.created++;
          // The worker first announces `{ started: true }`, then answers: only
          // the answer (it carries `ok`) counts as the reply.
          this.addEventListener("message", (event) => {
            if ("ok" in (event as MessageEvent).data) log.replied++;
          });
          this.addEventListener("error", () => log.failed++);
        }
      };
    });
    await page.goto("/workspace");

    const { default: ExcelJS } = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Clientes");
    sheet.addRow(["nome", "cadastro"]);
    sheet.addRow(["Ana", new Date(Date.UTC(2024, 11, 31, 14, 30, 0))]);
    const xlsx = Buffer.from(await workbook.xlsx.writeBuffer());

    const input = page.locator('input[type="file"]');
    await input.setInputFiles({
      name: "clientes.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: xlsx,
    });
    await expect(page.getByRole("heading", { name: "clientes.xlsx" })).toBeVisible();
    await expect(page.getByText("2024-12-31 14:30:00").first()).toBeVisible();

    // A corrupt file must surface the pt-BR message produced inside the worker.
    await input.setInputFiles({
      name: "quebrado.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.from("isto não é um zip"),
    });
    await expect(
      page.getByRole("alert").filter({ hasText: "O arquivo não é um XLSX válido" }),
    ).toBeVisible();

    const log = await page.evaluate(
      () => (window as unknown as { __workerLog: Record<string, number> }).__workerLog,
    );
    expect(log).toEqual({ created: 2, replied: 2, failed: 0 });
  });

  test("enables merge, compare, and reconcile after importing two CSV files", async ({ page }) => {
    await page.goto("/workspace");

    const input = page.locator('input[type="file"]');
    const firstCsv = "cliente,plano,total\nAna,220MB,100,00\n";
    const secondCsv = "cliente,plano,total\nAna,420MB,100,00\n";

    await input.setInputFiles({
      name: "clientes-a.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(firstCsv),
    });
    await expect(page.getByRole("heading", { name: "clientes-a.csv" })).toBeVisible();

    await input.setInputFiles({
      name: "clientes-b.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(secondCsv),
    });
    await expect(page.getByRole("heading", { name: "clientes-b.csv" })).toBeVisible();

    await page.getByRole("button", { name: "Consolidar" }).click();
    await expect(page.locator("h1")).toHaveText("Consolidar arquivos");
    await expect(page.getByRole("button", { name: "Consolidar arquivos" })).toBeEnabled();
    await page.getByRole("button", { name: "Consolidar arquivos" }).click();
    await expect(page.getByRole("main").getByRole("status")).toContainText("criado com");

    await page.getByRole("button", { name: "Comparar" }).click();
    await expect(page.locator("h1")).toHaveText("Comparar datasets");
    await expect(page.getByRole("button", { name: "Executar comparação" })).toBeEnabled();
    await page.getByRole("button", { name: "Executar comparação" }).click();
    await expect(page.getByRole("main").getByRole("status")).toContainText("Idênticos");

    await page.getByRole("button", { name: "Reconciliar" }).click();
    await expect(page.locator("h1")).toHaveText("Reconciliar valores");
    await expect(page.getByRole("button", { name: "Executar reconciliação" })).toBeEnabled();
    await page.getByRole("button", { name: "Executar reconciliação" }).click();
    await expect(page.getByRole("main").getByRole("status")).toContainText("Conciliados");
  });
});

/**
 * Regression coverage for the hydration mismatch reported on the landing page
 * ("data-revealed" differed between server and client) and for console noise
 * in general: a page that logs errors is considered broken.
 */
function collectConsoleProblems(page: import("@playwright/test").Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`Console health (${colorScheme} scheme)`, () => {
    test.use({ colorScheme });

    test("landing page hydrates without errors", async ({ page }) => {
      const problems = collectConsoleProblems(page);
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "Suas planilhas. Finalmente sob controle." })).toBeVisible();

      // Scroll through the page so every <Reveal> section is observed.
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 600) {
          window.scrollTo(0, y);
          await new Promise((resolve) => setTimeout(resolve, 60));
        }
      });
      await page.waitForLoadState("networkidle");

      expect(problems).toEqual([]);
    });

    test("workspace hydrates without errors", async ({ page }) => {
      const problems = collectConsoleProblems(page);
      await page.goto("/workspace");
      await expect(page.getByText("Arraste sua planilha aqui")).toBeVisible();
      await page.waitForLoadState("networkidle");

      expect(problems).toEqual([]);
    });
  });
}

test.describe("Importing files", () => {
  test("imports several files dropped at once", async ({ page }) => {
    await page.goto("/workspace");

    await page.locator('input[type="file"]').setInputFiles([
      { name: "um.csv", mimeType: "text/csv", buffer: Buffer.from("id,nome\n1,Ana\n") },
      { name: "dois.csv", mimeType: "text/csv", buffer: Buffer.from("id,nome\n2,Bia\n") },
    ]);

    await page.getByRole("button", { name: "Consolidar" }).click();
    await expect(page.getByRole("main").getByText("um.csv", { exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByText("dois.csv", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Consolidar arquivos" })).toBeEnabled();
  });

  test("reads Windows-1252 CSVs (Excel default in Brazil) with correct accents", async ({ page }) => {
    await page.goto("/workspace");

    await page.locator('input[type="file"]').setInputFiles({
      name: "latin1.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("nome;cidade\nJoão;São Paulo\n", "latin1"),
    });

    await expect(page.getByRole("heading", { name: "latin1.csv" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "João" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "São Paulo" })).toBeVisible();
  });

  test("lets the user import another file from the merge module", async ({ page }) => {
    await page.goto("/workspace");
    await page.getByRole("button", { name: "Consolidar" }).click();

    await expect(page.getByText("Importe pelo menos dois arquivos")).toBeVisible();
    await page.locator('input[type="file"]').setInputFiles([
      { name: "a.csv", mimeType: "text/csv", buffer: Buffer.from("x\n1\n") },
      { name: "b.csv", mimeType: "text/csv", buffer: Buffer.from("x\n2\n") },
    ]);

    await expect(page.getByRole("button", { name: "Consolidar arquivos" })).toBeEnabled();
  });
});

test.describe("AI planning", () => {
  const csv = ["nome,email", "  Ana  ,ana@example.com", "Bruno,bruno@example.com", ""].join("\n");

  const plan = {
    version: 1,
    summary: "Remove espaços sobrando do nome.",
    operations: [
      {
        type: "TRIM_WHITESPACE",
        columns: [{ columnId: "col_nome_0", columnName: "nome" }],
        description: "Remove espaços do nome.",
      },
    ],
    warnings: [],
  };

  async function openCleanModule(page: import("@playwright/test").Page) {
    await page.goto("/workspace");
    await page.locator('input[type="file"]').setInputFiles({
      name: "clientes.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
    await expect(page.getByRole("heading", { name: "clientes.csv" })).toBeVisible();
    await page.getByRole("button", { name: "Limpeza com IA" }).click();
  }

  test("works without AI when it is not configured, in visitor words", async ({ page }) => {
    await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: false, reason: "not_configured" } }));
    let planCalls = 0;
    await page.route("**/api/ai/plan", (route) => {
      planCalls += 1;
      return route.fulfill({ status: 503, json: { error: "x", code: "unavailable" } });
    });
    await openCleanModule(page);

    await expect(page.getByText(/A IA não está ativada nesta versão/)).toBeVisible();
    await expect(page.getByText(/GROQ_API_KEY|\.env/)).toHaveCount(0);

    await page.getByLabel("Instrução para o assistente local").fill("remova espaços extras");
    await page.getByRole("button", { name: "Gerar plano" }).click();
    await expect(page.getByText("Plano de operações")).toBeVisible();
    await expect(page.getByText(/Assistente local: 1 operação/)).toBeVisible();

    await page.getByRole("button", { name: /Aplicar operações/ }).click();
    await expect(page.getByText("Operações aplicadas")).toBeVisible();
    await page.getByRole("button", { name: "Visão geral" }).click();
    await expect(page.locator("table").last().getByRole("cell", { name: "Ana", exact: true })).toBeVisible();
    expect(planCalls).toBe(0);
  });

  test("lets the visitor choose the local assistant while the AI is available", async ({ page }) => {
    await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: true, model: "m", reachable: true } }));
    let planCalls = 0;
    await page.route("**/api/ai/plan", (route) => {
      planCalls += 1;
      return route.fulfill({ json: { plan } });
    });
    await openCleanModule(page);

    await expect(page.getByText(/IA conectada/)).toBeVisible();
    // The real radio is visually hidden; people click its label.
    await page.locator("label").filter({ hasText: "Assistente local" }).click();
    await expect(page.getByRole("radio", { name: /Assistente local/ })).toBeChecked();
    await page.getByLabel("Instrução para o assistente local").fill("coloque o nome em maiúsculas");
    await page.getByRole("button", { name: "Gerar plano" }).click();

    await expect(page.getByText(/Coloca em MAIÚSCULAS em "nome"/)).toBeVisible();
    expect(planCalls).toBe(0);
  });

  test("offers the local assistant when the AI hits its daily limit", async ({ page }) => {
    await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: true, model: "m", reachable: true } }));
    await page.route("**/api/ai/plan", (route) =>
      route.fulfill({ status: 429, json: { error: "O limite diário de uso da IA foi atingido. Use o assistente local, que funciona sem IA, ou tente novamente mais tarde.", code: "daily_limit" } }),
    );
    await openCleanModule(page);

    await page.getByLabel("Instrução para a IA").fill("remova espaços extras");
    await page.getByRole("button", { name: "Gerar plano" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "limite diário" })).toBeVisible();

    await page.getByRole("button", { name: "Usar o assistente local com esta instrução" }).click();
    await expect(page.getByText(/Assistente local: 1 operação/)).toBeVisible();
    await page.getByRole("button", { name: /Aplicar operações/ }).click();
    await expect(page.getByText("Operações aplicadas")).toBeVisible();
  });

  test("the sample file is cleaned by the local assistant end to end", async ({ page }) => {
    await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: false, reason: "disabled" } }));
    await page.goto("/workspace?exemplo=1");
    await expect(page.getByRole("heading", { name: "exemplo-clientes.csv" })).toBeVisible();
    await page.getByRole("button", { name: "Limpeza com IA" }).click();

    await page.getByLabel("Instrução para o assistente local").fill("Padronize os telefones e as datas e remova espaços extras");
    await page.getByRole("button", { name: "Gerar plano" }).click();
    await expect(page.getByText(/Assistente local: 3 operações/)).toBeVisible();
    await page.getByRole("button", { name: /Aplicar operações/ }).click();
    await expect(page.getByText("Operações aplicadas")).toBeVisible();
    await page.getByRole("button", { name: "Visão geral" }).click();
    await expect(page.locator("table").last().getByRole("cell", { name: "(11) 98765-4321" }).first()).toBeVisible();
  });

  test("generates a plan, lets the user review it, and applies it", async ({ page }) => {
    let planRequest: { prompt: string; datasets: Array<{ columns: Array<{ stats?: { edgeWhitespace: number } }> }> } | null = null;

    await page.route("**/api/ai/status*", (route) =>
      route.fulfill({ json: { configured: true, model: "openai/gpt-oss-120b", reachable: true } }),
    );
    await page.route("**/api/ai/plan", (route) => {
      planRequest = route.request().postDataJSON();
      return route.fulfill({ json: { plan } });
    });
    await openCleanModule(page);

    await expect(page.getByText(/IA conectada/)).toBeVisible();
    await page.getByLabel("Instrução para a IA").fill("remova os espaços do nome");
    await page.getByRole("button", { name: "Gerar plano" }).click();

    await expect(page.getByText("Plano de operações")).toBeVisible();
    await expect(page.getByText("Remove espaços do nome.")).toBeVisible();

    // The request carried aggregate counts only, never cell values.
    expect(planRequest).not.toBeNull();
    const body = JSON.stringify(planRequest);
    expect(body).not.toContain("Bruno");
    expect(body).not.toContain("ana@example.com");
    expect(planRequest!.datasets[0].columns[0].stats?.edgeWhitespace).toBe(1);

    await page.getByRole("button", { name: /Aplicar operações/ }).click();
    await expect(page.getByText("Operações aplicadas")).toBeVisible();

    await page.getByRole("button", { name: "Visão geral" }).click();
    // The data table (last on the page) now holds the trimmed value.
    await expect(page.locator("table").last().getByRole("cell", { name: "Ana", exact: true })).toBeVisible();
  });

  test("shows the server's message when planning fails", async ({ page }) => {
    await page.route("**/api/ai/status*", (route) =>
      route.fulfill({ json: { configured: true, model: "m", reachable: true } }),
    );
    await page.route("**/api/ai/plan", (route) =>
      route.fulfill({ status: 429, json: { error: "O limite de uso da IA foi atingido. Aguarde alguns instantes e tente novamente." } }),
    );
    await openCleanModule(page);

    await page.getByLabel("Instrução para a IA").fill("qualquer coisa");
    await page.getByRole("button", { name: "Gerar plano" }).click();

    await expect(page.getByRole("alert").filter({ hasText: "limite de uso" })).toBeVisible();
  });
});

test.describe("AI API surface", () => {
  test("status endpoint answers without leaking secrets", async ({ request }) => {
    const response = await request.get("/api/ai/status");
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toBe("no-store");

    const body = await response.json();
    expect(typeof body.configured).toBe("boolean");
    expect(JSON.stringify(body)).not.toMatch(/gsk_/);
  });

  test("plan endpoint rejects foreign origins, bad payloads and wrong methods", async ({ request }) => {
    const foreign = await request.post("/api/ai/plan", {
      headers: { origin: "https://evil.example" },
      data: { prompt: "x", datasets: [] },
    });
    expect(foreign.status()).toBe(403);

    const invalid = await request.post("/api/ai/plan", { data: { prompt: "" } });
    expect(invalid.status()).toBe(400);

    const wrongMethod = await request.get("/api/ai/plan");
    expect(wrongMethod.status()).toBe(405);
  });
});

test.describe("Security headers", () => {
  for (const path of ["/", "/workspace"]) {
    test(`${path} ships a strict, per-request CSP and the hardening headers`, async ({ request }) => {
      const response = await request.get(path);
      const headers = response.headers();
      const csp = headers["content-security-policy"] ?? "";

      expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
      expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");
      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect(headers["x-frame-options"]).toBe("DENY");
      expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
      expect(headers["permissions-policy"]).toContain("camera=()");
      expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
      expect(headers["x-powered-by"]).toBeUndefined();
    });
  }

  test("the nonce changes on every request and every inline script carries it", async ({ request }) => {
    const nonceOf = (csp: string) => /'nonce-([^']+)'/.exec(csp)?.[1];
    const first = await request.get("/");
    const second = await request.get("/");
    const nonce = nonceOf(first.headers()["content-security-policy"]);

    expect(nonce).toBeTruthy();
    expect(nonce).not.toBe(nonceOf(second.headers()["content-security-policy"]));

    const html = await first.text();
    const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>/g)].map((match) => match[0]);
    expect(inline.length).toBeGreaterThan(0);
    for (const tag of inline) expect(tag).toContain(`nonce="${nonce}"`);
  });

  test("API responses forbid everything and are never cached", async ({ request }) => {
    const response = await request.get("/api/ai/status");
    const headers = response.headers();
    expect(headers["content-security-policy"]).toContain("default-src 'none'");
    expect(headers["cache-control"]).toBe("no-store");
    expect(headers["x-content-type-options"]).toBe("nosniff");
  });

  test("the plan endpoint refuses non-JSON bodies and cross-site browser requests", async ({ request }) => {
    const form = await request.post("/api/ai/plan", {
      headers: { "content-type": "text/plain" },
      data: '{"prompt":"x"}',
    });
    expect(form.status()).toBe(415);

    const crossSite = await request.post("/api/ai/plan", {
      headers: { "sec-fetch-site": "cross-site" },
      data: { prompt: "x", datasets: [] },
    });
    expect(crossSite.status()).toBe(403);
  });
});

test.describe("Quality, recipes and reports", () => {
  const nl = "\n";
  const messyCsv = [
    "Nome,Email,Telefone",
    "  ANA LIMA ,Ana@Exemplo.com,11988887777",
    "Bia Souza,bia@exemplo.com,(21) 3333-4444",
    "Caio Dias,caio@exemplo.com,11977776666",
    "",
  ].join(nl);

  async function importCsv(page: import("@playwright/test").Page, name: string, content: string) {
    await page.locator('input[type="file"]').setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(content) });
    await expect(page.getByRole("heading", { name })).toBeVisible();
  }

  async function withoutAiNetwork(page: import("@playwright/test").Page) {
    await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: false, message: "IA desligada no teste." } }));
  }

  test("lists what is wrong and fixes every safe problem in one click", async ({ page }) => {
    await page.goto("/workspace");
    await importCsv(page, "clientes.csv", messyCsv);

    await page.getByRole("button", { name: "Qualidade" }).click();
    await expect(page.locator("h1")).toHaveText("Qualidade dos dados");
    await expect(page.getByText("Remover espaços no início e no fim")).toBeVisible();
    await expect(page.getByText("Padronizar telefones como (DD) 99999-9999")).toBeVisible();

    await page.getByRole("button", { name: /Corrigir tudo \(seguro\)/ }).click();
    await expect(page.getByText("Nenhuma correção de formatação pendente.")).toBeVisible();

    await page.getByRole("button", { name: "Visão geral" }).click();
    await expect(page.locator("table").last().getByRole("cell", { name: "Ana Lima", exact: true })).toBeVisible();
    await expect(page.locator("table").last().getByRole("cell", { name: "(11) 98888-7777", exact: true })).toBeVisible();
  });

  test("paints the cells a fix changed and shows what they were before", async ({ page }) => {
    await page.goto("/workspace");
    await importCsv(page, "clientes.csv", messyCsv);
    const table = () => page.locator("table").last();

    // Before any fix nothing is marked.
    await expect(page.getByText("Destacar alterações")).toHaveCount(0);
    await expect(table().locator("td[title^='Antes']")).toHaveCount(0);

    await page.getByRole("button", { name: "Qualidade" }).click();
    await page.getByRole("button", { name: /Corrigir tudo \(seguro\)/ }).click();
    await page.getByRole("button", { name: "Visão geral" }).click();

    await expect(page.getByText(/\d+ células? alteradas? em \d+ linhas?/)).toBeVisible();
    const marked = table().locator("td[title^='Antes']");
    expect(await marked.count()).toBeGreaterThan(0);
    // The cell reads as its new value; the old one is only its description.
    await expect(table().getByRole("cell", { name: "Ana Lima", exact: true })).toHaveAttribute("title", /^Antes: ".*"$/);

    // Only the changed rows, then back to everything.
    const allRows = await table().locator("tbody tr").count();
    await page.getByLabel("Só linhas alteradas").check();
    expect(await table().locator("tbody tr").count()).toBeLessThanOrEqual(allRows);
    await page.getByLabel("Só linhas alteradas").uncheck();
    await expect(table().locator("tbody tr")).toHaveCount(allRows);

    await page.getByLabel("Destacar alterações").uncheck();
    await expect(table().locator("td[title^='Antes']")).toHaveCount(0);
    await page.getByLabel("Destacar alterações").check();

    // Undo restores the table the result no longer describes: no stale marks.
    await page.getByRole("button", { name: "Desfazer última alteração" }).first().click();
    await expect(table().locator("td[title^='Antes']")).toHaveCount(0);
    await expect(page.getByText("Destacar alterações")).toHaveCount(0);
  });

  test("exports an audit report of what a cleaning changed", async ({ page }) => {
    await page.goto("/workspace");
    await importCsv(page, "clientes.csv", messyCsv);
    await page.getByRole("button", { name: "Qualidade" }).click();
    await page.getByRole("button", { name: /Corrigir tudo \(seguro\)/ }).click();
    await page.getByRole("button", { name: "Visão geral" }).click();

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Exportar relatório de alterações" }).click();
    expect((await download).suggestedFilename()).toBe("relatorio-alteracoes-clientes.xlsx");
  });

  test("saves the fixes as a recipe and replays it on a new file", async ({ page }) => {
    await withoutAiNetwork(page);
    await page.goto("/workspace");
    await importCsv(page, "janeiro.csv", messyCsv);

    await page.getByRole("button", { name: "Qualidade" }).click();
    await page.getByRole("button", { name: "Salvar como receita" }).click();
    await page.getByLabel("Nome da receita").fill("Limpeza mensal");
    await page.getByRole("button", { name: "Salvar", exact: true }).click();

    // Next month's export: other columns, same kind of mess.
    await page.getByRole("button", { name: "Visão geral" }).click();
    await importCsv(page, "fevereiro.csv", ["Cidade,Nome", "SP,  carlos  ", ""].join(nl));

    await page.getByRole("button", { name: "Limpeza com IA" }).click();
    await expect(page.getByRole("list", { name: "Receitas salvas" }).getByText("Limpeza mensal")).toBeVisible();
    await page.getByRole("button", { name: "Aplicar receita Limpeza mensal" }).click();

    await page.getByRole("button", { name: "Visão geral" }).click();
    await expect(page.locator("table").last().getByRole("cell", { name: "Carlos", exact: true })).toBeVisible();
  });

  test("exports a recipe as a file and a colleague imports it in another browser profile", async ({ page, browser }) => {
    await withoutAiNetwork(page);
    await page.goto("/workspace");
    await importCsv(page, "janeiro.csv", messyCsv);
    await page.getByRole("button", { name: "Qualidade" }).click();
    await page.getByRole("button", { name: "Salvar como receita" }).click();
    await page.getByLabel("Nome da receita").fill("Limpeza mensal");
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await page.getByRole("button", { name: "Limpeza com IA" }).click();

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Exportar receita Limpeza mensal" }).click();
    const shared = await download;
    expect(shared.suggestedFilename()).toBe("receita-limpeza-mensal.json");
    const sharedPath = await shared.path();

    // A different profile: its own empty storage, so nothing is shared except the file.
    const colleague = await browser.newContext();
    const other = await colleague.newPage();
    await withoutAiNetwork(other);
    await other.goto("/workspace");
    await importCsv(other, "fevereiro.csv", ["Cidade,Nome", "SP,  carlos  ", ""].join(nl));
    await other.getByRole("button", { name: "Limpeza com IA" }).click();
    await expect(other.getByText(/Nenhuma receita ainda/)).toBeVisible();

    await other.getByRole("button", { name: "Importar receitas" }).click();
    const chooser = other.waitForEvent("filechooser");
    await other.getByRole("button", { name: "Escolher arquivo..." }).click();
    await (await chooser).setFiles(sharedPath);

    await expect(other.getByRole("list", { name: "Receitas salvas" }).getByText("Limpeza mensal")).toBeVisible();
    // The page still has exactly one real file input (the import one).
    await expect(other.locator('input[type="file"]')).toHaveCount(1);

    await other.getByRole("button", { name: "Aplicar receita Limpeza mensal" }).click();
    await other.getByRole("button", { name: "Visão geral" }).click();
    await expect(other.locator("table").last().getByRole("cell", { name: "Carlos", exact: true })).toBeVisible();
    await colleague.close();
  });

  test("edits text in bulk: find and replace, remove accents and fill empty cells, with a live count and undo", async ({ page }) => {
    await withoutAiNetwork(page);
    await page.goto("/workspace");
    await importCsv(page, "lojas.csv", ["Loja,UF,Obs", "Ação Center,SP,", "Bela Vista,sp,ok", "Cacau,RJ,"].join(nl));
    await page.getByRole("button", { name: "Qualidade" }).click();

    await expect(page.getByText("Marque ao menos uma coluna.")).toBeVisible();
    await page.getByRole("checkbox", { name: "UF", exact: true }).check();
    await page.getByLabel("Localizar", { exact: true }).fill("sp");
    await page.getByLabel("Substituir por").fill("São Paulo");
    await expect(page.getByText("2 célula(s) serão alteradas.")).toBeVisible();
    await page.getByRole("button", { name: "Aplicar em 2 célula(s)" }).click();
    await expect(page.getByText("Nada a alterar com esses critérios.")).toBeVisible();

    await page.getByRole("button", { name: /Remover acentos/ }).click();
    await page.getByRole("checkbox", { name: "Loja", exact: true }).check();
    await page.getByRole("checkbox", { name: "UF", exact: true }).uncheck();
    await expect(page.getByText("1 célula(s) serão alteradas.")).toBeVisible();
    await page.getByRole("button", { name: "Aplicar em 1 célula(s)" }).click();

    await page.getByRole("button", { name: /Preencher vazios/ }).click();
    await page.getByRole("checkbox", { name: "Loja", exact: true }).uncheck();
    await page.getByRole("checkbox", { name: "Obs", exact: true }).check();
    await page.getByLabel("Valor para as células vazias").fill("sem obs");
    await page.getByRole("button", { name: "Aplicar em 2 célula(s)" }).click();

    await page.getByRole("button", { name: "Visão geral" }).click();
    const table = page.locator("table").last();
    await expect(table.getByRole("cell", { name: "Acao Center", exact: true })).toBeVisible();
    await expect(table.getByRole("cell", { name: "São Paulo", exact: true })).toHaveCount(2);
    await expect(table.getByRole("cell", { name: "sem obs", exact: true })).toHaveCount(2);

    // Every step is one undo step.
    await page.keyboard.press("Control+z");
    await expect(table.getByRole("cell", { name: "sem obs", exact: true })).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await expect(table.getByRole("cell", { name: "Ação Center", exact: true })).toBeVisible();
  });

  test("splits a column into several, moves and deletes columns, and undoes each step", async ({ page }) => {
    await withoutAiNetwork(page);
    await page.goto("/workspace");
    await importCsv(page, "equipe.csv", ["Nome,Cargo,Ramal", "Ana Lima,Dev,101", "Bruno Dias,QA,102"].join(nl));
    await page.getByRole("button", { name: "Qualidade" }).click();
    const headers = (visible: import("@playwright/test").Page) => visible.locator("table").last().locator("thead th");

    await page.getByRole("button", { name: "Dividir Nome em colunas" }).click();
    await page.getByLabel("Separador").fill(" ");
    await expect(page.getByText("Cria 2 coluna(s): Nome 1, Nome 2.")).toBeVisible();
    await page.getByRole("button", { name: "Dividir em colunas", exact: true }).click();

    await page.getByRole("button", { name: "Mover Ramal para a esquerda" }).click();
    await page.getByRole("button", { name: "Excluir coluna Cargo" }).click();
    await page.getByRole("button", { name: "Confirmar exclusão" }).click();

    await page.getByRole("button", { name: "Visão geral" }).click();
    await expect(headers(page)).toContainText(["#", "Nome", "Nome 1", "Nome 2", "Ramal"]);
    await expect(headers(page).filter({ hasText: "Cargo" })).toHaveCount(0);
    const table = page.locator("table").last();
    await expect(table.getByRole("cell", { name: "Lima", exact: true })).toBeVisible();
    await expect(table.getByRole("cell", { name: "Dias", exact: true })).toBeVisible();

    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    // "#" is the row-number header, then the three original columns again.
    await expect(headers(page)).toHaveCount(4);
    await expect(headers(page)).toContainText(["#", "Nome", "Cargo", "Ramal"]);
  });

  test("crosses two files by a key (PROCV) even when the CPF is punctuated differently", async ({ page }) => {
    await withoutAiNetwork(page);
    await page.goto("/workspace");
    await page.locator('input[type="file"]').setInputFiles([
      { name: "clientes.csv", mimeType: "text/csv", buffer: Buffer.from(["cpf,nome", "529.982.247-25,Ana", "111.444.777-35,Bruno", "390.533.447-05,Carla", ""].join(nl)) },
      { name: "pedidos.csv", mimeType: "text/csv", buffer: Buffer.from(["cpf,valor", "52998224725,100", "11144477735,250", ""].join(nl)) },
    ]);
    await expect(page.getByRole("heading", { name: "pedidos.csv" })).toBeVisible();

    await page.getByRole("button", { name: "Consolidar" }).click();
    await page.getByRole("button", { name: /Cruzar por chave/ }).click();
    await expect(page.getByLabel("Chave no arquivo A")).toHaveValue(/cpf/);
    await page.getByRole("button", { name: "Cruzar arquivos" }).click();

    await expect(page.getByRole("main").getByRole("status").first()).toContainText("clientes + pedidos criado com 3 linhas");
    await expect(page.getByText(/1 linha do arquivo A não encontrou correspondência/)).toBeVisible();
    // The keys that were not found are listed, to diagnose how they are written.
    await expect(page.getByText("390.533.447-05")).toBeVisible();

    // The result is a new open file with the brought column filled in.
    await page.getByRole("button", { name: "Visão geral" }).click();
    await expect(page.getByRole("heading", { name: "clientes + pedidos" })).toBeVisible();
    const table = page.locator("table").last();
    await expect(table.getByRole("columnheader", { name: /^valor/ })).toBeVisible();
    await expect(table.getByRole("cell", { name: "250", exact: true })).toBeVisible();
  });

  test("compares two files, shows what changed and downloads the report", async ({ page }) => {
    await page.goto("/workspace");
    await page.locator('input[type="file"]').setInputFiles([
      { name: "a.csv", mimeType: "text/csv", buffer: Buffer.from(["cliente,plano", "1,220MB", "2,420MB", ""].join(nl)) },
      { name: "b.csv", mimeType: "text/csv", buffer: Buffer.from(["cliente,plano", "1,420MB", "2,420MB", ""].join(nl)) },
    ]);
    await page.getByRole("button", { name: "Comparar" }).click();
    await page.getByRole("button", { name: "Executar comparação" }).click();

    await expect(page.getByText("plano: 220MB → 420MB")).toBeVisible();

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Exportar relatório (XLSX)" }).click();
    expect((await download).suggestedFilename()).toBe("relatorio-comparacao.xlsx");
  });
});

test.describe("Faster workflows", () => {
  const csv = (name: string, rows: string[]) => ({
    name,
    mimeType: "text/csv",
    buffer: Buffer.from(["nome,cidade", ...rows, ""].join("\n")),
  });

  test("a new user can try the sample and is guided to the fixes", async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: false, message: "off" } }));
    await page.goto("/workspace");

    await page.getByRole("button", { name: "Usar planilha de exemplo" }).click();
    await expect(page.getByRole("heading", { name: "exemplo-clientes.csv" })).toBeVisible();
    await expect(page.getByText(/correç(ão|ões) automática/)).toBeVisible();

    await page.getByRole("button", { name: /Ver correções/ }).click();
    await expect(page.locator("h1")).toHaveText("Qualidade dos dados");
    expect(problems).toEqual([]);
  });

  test("the table names each column's type instead of showing 'Desconhecido'", async ({ page }) => {
    await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: false, message: "off" } }));
    await page.goto("/workspace");
    await page.getByRole("button", { name: "Usar planilha de exemplo" }).click();
    await expect(page.getByRole("heading", { name: "exemplo-clientes.csv" })).toBeVisible();

    const header = (name: RegExp) => page.locator("table").last().getByRole("columnheader", { name });
    await expect(header(/^Nome/)).toContainText("Texto");
    // Dirty values, so the header decides: these used to read "Desconhecido".
    await expect(header(/^Telefone/)).toContainText("Telefone");
    await expect(header(/^CPF/)).toContainText("Documento");
    await expect(header(/^Data de cadastro/)).toContainText("Data");
    await expect(page.locator("table").last().getByText("Desconhecido")).toHaveCount(0);
  });

  test("a column of Brazilian amounts is a number and sorts by value, not by text", async ({ page }) => {
    await page.route("**/api/ai/status*", (route) => route.fulfill({ json: { configured: false, message: "off" } }));
    await page.goto("/workspace");
    await page.locator('input[type="file"]').setInputFiles({
      name: "precos.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        ["Produto,Preço", 'A,"R$ 1.250,50"', 'B,"R$ 99,90"', 'C,"R$ 10.000,00"', 'D,"R$ 5,00"', ""].join("\n"),
      ),
    });
    await expect(page.getByRole("heading", { name: "precos.csv" })).toBeVisible();
    const table = page.locator("table").last();
    await expect(table.getByRole("columnheader", { name: /^Preço/ })).toContainText("Número");

    const prices = () => table.locator("tbody tr td:nth-child(3)").allTextContents();
    await page.getByRole("button", { name: /^Preço/ }).click();
    // As text, "R$ 10.000,00" would come before "R$ 5,00".
    expect(await prices()).toEqual(["R$ 5,00", "R$ 99,90", "R$ 1.250,50", "R$ 10.000,00"]);
  });

  test("the command palette navigates, filters without accents and closes with Escape", async ({ page }) => {
    await page.goto("/workspace");
    await expect(page.getByText("Arraste sua planilha aqui")).toBeVisible();

    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Paleta de comandos" });
    await expect(dialog).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Buscar comando" })).toBeFocused();

    // "visao" must find "Visão geral": accents and case are ignored.
    await page.keyboard.type("visao");
    await expect(dialog.getByRole("option")).toHaveCount(1);
    await expect(dialog.getByRole("option")).toContainText("Visão geral");

    await page.keyboard.press("Control+a");
    await page.keyboard.type("LIMPEZA");
    await expect(dialog.getByRole("option")).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(page.locator("h1")).toHaveText("Limpeza com IA");

    await page.keyboard.press("Control+k");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("Alt+number jumps between modules", async ({ page }) => {
    await page.goto("/workspace");
    // The theme toggle is only rendered once React has hydrated, which is when
    // the keyboard listener exists. Pressing earlier is silently ignored.
    await expect(page.getByRole("button", { name: /Ativar tema (claro|escuro)/ })).toBeVisible();
    await page.keyboard.press("Alt+2");
    await expect(page.locator("h1")).toHaveText("Qualidade dos dados");
    await page.keyboard.press("Alt+1");
    await expect(page.locator("h1")).toHaveText("Visão geral");
  });

  test("a cell can be edited by hand, marked with its old value, and undone", async ({ page }) => {
    await page.goto("/workspace");
    await page.locator('input[type="file"]').setInputFiles({
      name: "pessoas.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(["nome,cidade", "Ana,Natal", "Bruno,Recife", ""].join("\n")),
    });
    await expect(page.getByRole("heading", { name: "pessoas.csv" })).toBeVisible();
    const table = page.locator("table").last();

    // Double click, type, Enter.
    await table.getByRole("cell", { name: "Natal", exact: true }).dblclick();
    const editor = page.getByRole("textbox", { name: "Editar cidade, linha 1" });
    await expect(editor).toHaveValue("Natal");
    await editor.fill("Natal - RN");
    await editor.press("Enter");

    const edited = table.getByRole("cell", { name: "Natal - RN", exact: true });
    await expect(edited).toBeVisible();
    await expect(edited).toHaveAttribute("title", 'Antes: "Natal"');
    await expect(page.getByText("1 célula alterada em 1 linha")).toBeVisible();
    // A hand edit is not a plan: no "Operações aplicadas" card.
    await expect(page.getByText("Operações aplicadas")).toHaveCount(0);

    // Ctrl+Z inside the editor is the text field's own undo, not the workspace's.
    await edited.focus();
    await edited.press("Enter");
    const again = page.getByRole("textbox", { name: "Editar cidade, linha 1" });
    await again.press("Control+z");
    await expect(again).toBeVisible();
    await again.press("Escape");
    await expect(table.getByRole("cell", { name: "Natal - RN", exact: true })).toBeFocused();

    // Keyboard only: arrows to the cell below, Enter, type, Enter.
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Olinda");
    await page.keyboard.press("Enter");
    await expect(table.getByRole("cell", { name: "Olinda", exact: true })).toBeVisible();

    // Undo twice brings back the original file.
    const undo = page.getByRole("button", { name: "Desfazer última alteração" }).first();
    await undo.click();
    await expect(table.getByRole("cell", { name: "Recife", exact: true })).toBeVisible();
    await undo.click();
    await expect(table.getByRole("cell", { name: "Natal", exact: true })).toBeVisible();
    await expect(table.locator("td[title^='Antes']")).toHaveCount(0);
  });

  test("files can be switched and removed, and undo/redo work from the keyboard", async ({ page }) => {
    await page.goto("/workspace");
    const input = page.locator('input[type="file"]');
    await input.setInputFiles([csv("a.csv", ["Ana,SP"]), csv("b.csv", ["Bia,RJ"])]);

    const bar = page.getByRole("navigation", { name: "Arquivos importados" });
    await expect(bar.getByRole("button", { name: /^b\.csv/ })).toHaveAttribute("aria-current", "true");

    await bar.getByRole("button", { name: /^a\.csv/ }).click();
    await expect(page.getByRole("heading", { name: "a.csv" })).toBeVisible();

    await bar.getByRole("button", { name: "Remover a.csv" }).click();
    await expect(bar.getByRole("button", { name: /^a\.csv/ })).toHaveCount(0);

    await page.keyboard.press("Control+z");
    await expect(bar.getByRole("button", { name: /^a\.csv/ })).toBeVisible();

    await page.keyboard.press("Control+Shift+z");
    await expect(bar.getByRole("button", { name: /^a\.csv/ })).toHaveCount(0);
  });

  test("Ctrl+Z inside the search box edits text and does not undo the workspace", async ({ page }) => {
    await page.goto("/workspace");
    await page.locator('input[type="file"]').setInputFiles([csv("a.csv", ["Ana,SP"])]);
    await expect(page.getByRole("heading", { name: "a.csv" })).toBeVisible();

    await page.getByRole("searchbox", { name: "Buscar nas linhas" }).fill("ana");
    await page.keyboard.press("Control+z");
    await expect(page.getByRole("navigation", { name: "Arquivos importados" })).toBeVisible();
  });

  test("a file dropped anywhere on the page is imported", async ({ page }) => {
    await page.goto("/workspace");
    const data = await page.evaluateHandle(() => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(["nome,cidade\nAna,SP\n"], "solto.csv", { type: "text/csv" }));
      return transfer;
    });

    await page.dispatchEvent("main", "dragenter", { dataTransfer: data });
    await expect(page.getByText("Solte para importar")).toBeVisible();
    await page.dispatchEvent("main", "drop", { dataTransfer: data });
    await expect(page.getByRole("heading", { name: "solto.csv" })).toBeVisible();
    await expect(page.getByText("Solte para importar")).toBeHidden();
  });

  test("the table can be searched and sorted without changing the file", async ({ page }) => {
    await page.goto("/workspace");
    await page.locator('input[type="file"]').setInputFiles([
      csv("lista.csv", ["João,SP", "ana,RJ", "Bruno,MG"]),
    ]);
    await expect(page.getByRole("heading", { name: "lista.csv" })).toBeVisible();
    const table = page.locator("table").last();
    const names = () => table.locator("tbody tr td:nth-child(2)").allTextContents();

    await page.getByRole("button", { name: /^nome/ }).click();
    expect(await names()).toEqual(["ana", "Bruno", "João"]);

    await page.getByRole("searchbox", { name: "Buscar nas linhas" }).fill("joao");
    await expect(page.getByText("1 de 3 linhas")).toBeVisible();
    expect(await names()).toEqual(["João"]);

    // Sorting and searching are only a view: the file order comes back.
    await page.getByRole("button", { name: "Limpar busca" }).click();
    await page.getByRole("button", { name: /^nome/ }).click(); // desc
    await page.getByRole("button", { name: /^nome/ }).click(); // off
    expect(await names()).toEqual(["João", "ana", "Bruno"]);
  });
});

test.describe("Files without a header row", () => {
  const records = ["Maria Silva,maria@exemplo.com,São Paulo", "João Souza,joao@exemplo.com,Rio", ""].join("\n");
  const upload = (page: import("@playwright/test").Page, name = "sem-cabecalho.csv") =>
    page.locator('input[type="file"]').setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(records) });
  const question = (page: import("@playwright/test").Page) =>
    page.getByRole("dialog", { name: "A primeira linha parece ser um dado" });

  test("asks when the first row looks like a record and imports it as data", async ({ page }) => {
    await page.goto("/workspace");
    await upload(page);

    await expect(question(page)).toBeVisible();
    await question(page).getByRole("button", { name: "Tratar como dado" }).click();

    await expect(page.getByRole("heading", { name: "sem-cabecalho.csv" })).toBeVisible();
    await expect(question(page)).toBeHidden();
    const table = page.locator("table").last();
    await expect(table.getByRole("columnheader", { name: /Coluna 1/ })).toBeVisible();
    // Both records are rows, none became a column name.
    await expect(table.getByRole("cell", { name: "maria@exemplo.com" })).toBeVisible();
    await expect(table.getByRole("cell", { name: "joao@exemplo.com" })).toBeVisible();
  });

  test("keeps the first row as the header when the user says so, and then keeps it away from the AI", async ({ page }) => {
    let planCalls = 0;
    await page.route("**/api/ai/status*", (route) =>
      route.fulfill({ json: { configured: true, model: "m", reachable: true } }),
    );
    await page.route("**/api/ai/plan", (route) => {
      planCalls += 1;
      return route.fulfill({ json: {} });
    });
    await page.goto("/workspace");
    await upload(page);

    await question(page).getByRole("button", { name: "Manter como cabeçalho" }).click();
    await expect(page.getByRole("heading", { name: "sem-cabecalho.csv" })).toBeVisible();

    await page.getByRole("button", { name: "Limpeza com IA" }).click();
    await page.getByLabel("Instrução para a IA").fill("remova os espaços");
    await page.getByRole("button", { name: "Gerar plano" }).click();

    await expect(page.getByRole("alert").filter({ hasText: "nada foi enviado à IA" })).toBeVisible();
    expect(planCalls).toBe(0);
  });

  test("Escape keeps the file as parsed (first row stays the header)", async ({ page }) => {
    await page.goto("/workspace");
    await upload(page);
    await expect(question(page)).toBeVisible();
    await page.keyboard.press("Escape");

    await expect(page.getByRole("heading", { name: "sem-cabecalho.csv" })).toBeVisible();
    await expect(page.locator("table").last().getByRole("columnheader", { name: /maria@exemplo\.com/ })).toBeVisible();
  });

  test("the option 'Primeira linha é cabeçalho' imports as data without asking", async ({ page }) => {
    await page.goto("/workspace");
    await page.getByRole("checkbox", { name: "Primeira linha é cabeçalho" }).uncheck();
    await upload(page, "dados.csv");

    await expect(page.getByRole("heading", { name: "dados.csv" })).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    await expect(page.locator("table").last().getByRole("columnheader", { name: /Coluna 1/ })).toBeVisible();

    // The choice is still available once files exist.
    await expect(
      page.getByRole("navigation", { name: "Arquivos importados" }).getByRole("checkbox", { name: "Primeira linha é cabeçalho" }),
    ).not.toBeChecked();
  });

  test("an ordinary file is not questioned", async ({ page }) => {
    await page.goto("/workspace");
    await page.locator('input[type="file"]').setInputFiles({
      name: "normal.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("Nome,E-mail\nAna,ana@exemplo.com\n"),
    });
    await expect(page.getByRole("heading", { name: "normal.csv" })).toBeVisible();
    await expect(question(page)).toHaveCount(0);
  });
});
