import * as React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AiPlanningPanel } from "./ai-planning-panel";
import { WorkspaceProvider } from "./workspace-context";
import { ToastProvider } from "@/components/ui/toast";
import { makeDataset } from "@/tests/fixtures";

const SECRET = "(11) 98888-7777";

const dataset = makeDataset(
  [
    { id: "col_nome_0", name: "Nome" },
    { id: "col_tel_1", name: "Telefone", inferredType: "phone" },
  ],
  [
    { col_nome_0: "  ana  ", col_tel_1: SECRET },
    { col_nome_0: "bia", col_tel_1: "11977776666" },
    { col_nome_0: "carla", col_tel_1: "1133334444" },
  ],
);

const plan = {
  version: 1,
  summary: "Remove espaços e coloca em maiúsculas.",
  operations: [
    { type: "TRIM_WHITESPACE", columns: [{ columnId: "col_nome_0", columnName: "Nome" }], description: "Remove espaços do nome." },
    { type: "NORMALIZE_CASE", columns: [{ columnId: "col_nome_0", columnName: "Nome" }], mode: "UPPER", description: "Nome em maiúsculas." },
    { type: "REMOVE_DUPLICATES", keyColumns: [{ columnId: "col_nome_0", columnName: "Nome" }], strategy: "KEEP_FIRST", description: "Remove repetidos." },
  ],
  warnings: ["Verifique o resultado."],
};

type Json = Record<string, unknown>;
const reply = (status: number, body: Json) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

function mockServer(handlers: { status?: () => Promise<Response>; plan?: (body: Json) => Promise<Response> }) {
  const planRequests: Json[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("/api/ai/status")) {
      return handlers.status ? handlers.status() : reply(200, { configured: true, model: "openai/gpt-oss-120b", reachable: true });
    }
    if (url === "/api/ai/plan") {
      const body = JSON.parse(String(init?.body)) as Json;
      planRequests.push(body);
      return handlers.plan ? handlers.plan(body) : reply(200, { plan });
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { planRequests, fetchMock };
}

function renderPanel() {
  return render(
    <ToastProvider>
      <WorkspaceProvider>
        <AiPlanningPanel dataset={dataset} />
      </WorkspaceProvider>
    </ToastProvider>,
  );
}

const promptBox = () => screen.getByLabelText("Instrução para a IA");
const generateButton = () => screen.getByRole("button", { name: /Gerar plano|Interpretando/ });

afterEach(() => vi.unstubAllGlobals());

const localPromptBox = () => screen.getByLabelText("Instrução para o assistente local");
const modeRadio = (name: RegExp) => screen.getByRole("radio", { name });

describe("AiPlanningPanel - availability", () => {
  it("works without AI when none is configured: no technical text, local assistant ready", async () => {
    const { planRequests } = mockServer({
      status: () => reply(200, { configured: false, reason: "not_configured" }),
    });
    renderPanel();

    expect(await screen.findByText(/A IA não está ativada nesta versão/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/GROQ|\.env|chave de API/i);
    // Nothing to choose between: the mode switch is not offered.
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();

    fireEvent.change(localPromptBox(), { target: { value: "remova espaços extras" } });
    expect(generateButton()).toBeEnabled();
    fireEvent.click(generateButton());
    expect(await screen.findByText("Plano de operações")).toBeInTheDocument();
    expect(screen.getByText(/Remove espaços extras em "Nome"/)).toBeInTheDocument();
    expect(planRequests).toHaveLength(0);
  });

  it("shows the technical hint, marked as for whoever hosts, when the server sends one", async () => {
    mockServer({
      status: () => reply(200, { configured: false, reason: "not_configured", message: "Defina GROQ_API_KEY no arquivo .env.local." }),
    });
    renderPanel();
    expect(await screen.findByText(/Para quem hospeda: Defina GROQ_API_KEY/)).toBeInTheDocument();
  });

  it("treats a switched-off AI like a missing one", async () => {
    mockServer({ status: () => reply(200, { configured: false, reason: "disabled" }) });
    renderPanel();
    expect(await screen.findByText(/A IA não está ativada/)).toBeInTheDocument();
    expect(localPromptBox()).toBeInTheDocument();
  });

  it("shows the connected model when the probe succeeds", async () => {
    mockServer({});
    renderPanel();
    expect(await screen.findByText(/IA conectada · modelo openai\/gpt-oss-120b/)).toBeInTheDocument();
  });

  it("warns, without technical words, but still lets the user try when the probe fails", async () => {
    mockServer({
      status: () => reply(200, { configured: true, model: "m", reachable: false, reason: "key_rejected" }),
    });
    renderPanel();

    expect(await screen.findByText(/A IA está indisponível no momento/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/chave|GROQ/i);
    fireEvent.change(promptBox(), { target: { value: "x" } });
    expect(generateButton()).toBeEnabled();
  });

  it("does not get in the way when the status endpoint itself is unreachable", async () => {
    mockServer({ status: () => Promise.reject(new TypeError("network")) });
    renderPanel();

    fireEvent.change(promptBox(), { target: { value: "x" } });
    await waitFor(() => expect(generateButton()).toBeEnabled());
  });
});

describe("AiPlanningPanel - local assistant", () => {
  it("can be chosen while the AI is available, and then sends nothing to the server", async () => {
    const { planRequests, fetchMock } = mockServer({});
    renderPanel();
    await screen.findByText(/IA conectada/);
    expect(modeRadio(/^IA/)).toBeChecked();

    fireEvent.click(modeRadio(/Assistente local/));
    expect(modeRadio(/Assistente local/)).toBeChecked();
    const calls = fetchMock.mock.calls.length;

    fireEvent.change(localPromptBox(), { target: { value: "coloque os nomes em maiúsculas" } });
    fireEvent.click(generateButton());
    expect(await screen.findByText("Plano de operações")).toBeInTheDocument();
    expect(screen.getByText(/Assistente local: 1 operação \(sem IA/)).toBeInTheDocument();
    expect(planRequests).toHaveLength(0);
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it("applies a local plan to the file like any other plan", async () => {
    mockServer({ status: () => reply(200, { configured: false, reason: "not_configured" }) });
    renderPanel();
    await screen.findByText(/A IA não está ativada/);

    fireEvent.change(localPromptBox(), { target: { value: "remova espaços extras" } });
    fireEvent.click(generateButton());
    await screen.findByText("Plano de operações");
    fireEvent.click(screen.getByRole("button", { name: /Aplicar operações \(1\/1\)/ }));

    const result = (await screen.findByText("Operações aplicadas")).closest("div")!.parentElement!;
    expect(within(result).getAllByRole("cell")[3].textContent).toBe("ana");
  });

  it("explains what it did not understand instead of guessing", async () => {
    mockServer({ status: () => reply(200, { configured: false, reason: "not_configured" }) });
    renderPanel();
    await screen.findByText(/A IA não está ativada/);

    fireEvent.change(localPromptBox(), { target: { value: "faça um café" } });
    fireEvent.click(generateButton());
    expect(await screen.findByText(/Não entendi/)).toBeInTheDocument();
    expect(screen.getByText("Nenhuma operação foi sugerida para esta instrução.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Aplicar operações/ })).toBeDisabled();
  });

  it("lists what it understands and fills the prompt from an example", async () => {
    mockServer({ status: () => reply(200, { configured: false, reason: "not_configured" }) });
    renderPanel();
    await screen.findByText(/A IA não está ativada/);

    fireEvent.click(screen.getByText("O que o assistente local entende"));
    fireEvent.click(screen.getByRole("button", { name: "Remova os acentos." }));
    expect((localPromptBox() as HTMLTextAreaElement).value).toBe("Remova os acentos.");
  });

  it("offers the local assistant when the AI fails, and uses the same instruction", async () => {
    const { planRequests } = mockServer({
      plan: () => reply(429, { error: "O limite diário de uso da IA foi atingido.", code: "daily_limit" }),
    });
    renderPanel();
    await screen.findByText(/IA conectada/);

    fireEvent.change(promptBox(), { target: { value: "remova espaços extras" } });
    fireEvent.click(generateButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("limite diário");

    fireEvent.click(screen.getByRole("button", { name: "Usar o assistente local com esta instrução" }));
    expect(await screen.findByText("Plano de operações")).toBeInTheDocument();
    expect(screen.getByText(/Assistente local: 1 operação/)).toBeInTheDocument();
    expect(modeRadio(/Assistente local/)).toBeChecked();
    expect(planRequests).toHaveLength(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("stops offering the AI when the server says it is unavailable", async () => {
    mockServer({ plan: () => reply(503, { error: "A IA não está disponível neste servidor.", code: "unavailable" }) });
    renderPanel();
    await screen.findByText(/IA conectada/);

    fireEvent.change(promptBox(), { target: { value: "remova espaços extras" } });
    fireEvent.click(generateButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("não está disponível");

    // From now on the local assistant is the only way: no switch, local prompt.
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(localPromptBox()).toBeInTheDocument();
  });

  it("does not offer the local assistant for a local failure", async () => {
    mockServer({ status: () => reply(200, { configured: false, reason: "not_configured" }) });
    renderPanel();
    await screen.findByText(/A IA não está ativada/);
    expect(screen.queryByRole("button", { name: /Usar o assistente local com esta instrução/ })).not.toBeInTheDocument();
  });

  it("does not turn a plan into the wrong file when the file changes while it is being made", async () => {
    mockServer({ status: () => reply(200, { configured: false, reason: "not_configured" }) });
    const other = makeDataset([{ id: "x", name: "Outra" }], [{ x: " a " }]);
    const view = (current: typeof dataset) => (
      <ToastProvider>
        <WorkspaceProvider>
          <AiPlanningPanel dataset={current} />
        </WorkspaceProvider>
      </ToastProvider>
    );
    const { rerender } = render(view(dataset));
    await screen.findByText(/A IA não está ativada/);

    fireEvent.change(localPromptBox(), { target: { value: "remova espaços extras" } });
    fireEvent.click(generateButton());
    rerender(view(other));

    await waitFor(() => expect(generateButton()).toBeEnabled());
    expect(screen.queryByText("Plano de operações")).not.toBeInTheDocument();
  });
});

describe("AiPlanningPanel - planning flow", () => {
  it("offers suggestions based on the columns and fills the prompt on click", async () => {
    mockServer({});
    renderPanel();

    const suggestion = await screen.findByRole("button", { name: /Padronize os telefones/ });
    fireEvent.click(suggestion);
    expect((promptBox() as HTMLTextAreaElement).value).toContain("telefones");
  });

  it("sends aggregate statistics but never a cell value", async () => {
    const { planRequests } = mockServer({});
    renderPanel();
    await screen.findByText(/IA conectada/);

    fireEvent.change(promptBox(), { target: { value: "limpe os dados" } });
    fireEvent.click(generateButton());
    await screen.findByText("Plano de operações");

    expect(planRequests).toHaveLength(1);
    const payload = JSON.stringify(planRequests[0]);
    expect(payload).not.toContain(SECRET);
    expect(payload).not.toContain("ana");
    const profiles = planRequests[0].datasets as Array<{ columns: Array<{ stats?: { edgeWhitespace: number } }> }>;
    expect(profiles).toHaveLength(1);
    expect(profiles[0].columns[0].stats?.edgeWhitespace).toBe(1);
  });

  it("shows the plan, marks destructive operations and applies only the ticked ones", async () => {
    mockServer({});
    renderPanel();
    await screen.findByText(/IA conectada/);

    fireEvent.change(promptBox(), { target: { value: "limpe os dados" } });
    fireEvent.click(generateButton());
    await screen.findByText("Plano de operações");

    expect(screen.getByText("Verifique o resultado.")).toBeInTheDocument();
    expect(screen.getByText("Remove ou apaga dados")).toBeInTheDocument();

    // Untick the upper-casing and the deduplication.
    fireEvent.click(screen.getByLabelText(/Aplicar operação 2/));
    fireEvent.click(screen.getByLabelText(/Aplicar operação 3/));
    const apply = screen.getByRole("button", { name: /Aplicar operações \(1\/3\)/ });
    fireEvent.click(apply);

    const result = (await screen.findByText("Operações aplicadas")).closest("div")!.parentElement!;
    // Trim ran ("  ana  " -> "ana"); upper-casing did not.
    const cells = within(result).getAllByRole("cell");
    expect(cells[3].textContent).toBe("ana");
    expect(within(result).queryByText("ANA")).not.toBeInTheDocument();
  });

  it("starts every new plan with all operations selected and consumes the plan on apply", async () => {
    mockServer({});
    renderPanel();
    await screen.findByText(/IA conectada/);

    fireEvent.change(promptBox(), { target: { value: "x" } });
    fireEvent.click(generateButton());
    await screen.findByText("Plano de operações");
    fireEvent.click(screen.getByRole("button", { name: /Aplicar operações/ }));

    await waitFor(() => expect(screen.queryByText("Plano de operações")).not.toBeInTheDocument());
  });

  it("shows the server's message when planning fails", async () => {
    mockServer({ plan: () => reply(502, { error: "A IA retornou um plano inválido. Reformule a instrução e tente novamente." }) });
    renderPanel();
    await screen.findByText(/IA conectada/);

    fireEvent.change(promptBox(), { target: { value: "x" } });
    fireEvent.click(generateButton());

    expect(await screen.findByRole("alert")).toHaveTextContent("plano inválido");
  });

  it("survives a non-JSON error page from a proxy", async () => {
    mockServer({ plan: () => Promise.resolve(new Response("<html>Bad gateway</html>", { status: 502 })) });
    renderPanel();
    await screen.findByText(/IA conectada/);

    fireEvent.change(promptBox(), { target: { value: "x" } });
    fireEvent.click(generateButton());

    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível gerar o plano");
  });

  it("generates with Ctrl+Enter", async () => {
    const { planRequests } = mockServer({});
    renderPanel();
    await screen.findByText(/IA conectada/);

    fireEvent.change(promptBox(), { target: { value: "x" } });
    fireEvent.keyDown(promptBox(), { key: "Enter", ctrlKey: true });

    await screen.findByText("Plano de operações");
    expect(planRequests).toHaveLength(1);
  });
});
