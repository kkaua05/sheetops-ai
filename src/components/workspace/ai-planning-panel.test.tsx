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

describe("AiPlanningPanel - availability", () => {
  it("explains how to enable the AI and blocks generation when no key is configured", async () => {
    mockServer({
      status: () => reply(200, { configured: false, message: "Defina GROQ_API_KEY no arquivo .env.local e reinicie." }),
    });
    renderPanel();

    expect(await screen.findByText(/Defina GROQ_API_KEY/)).toBeInTheDocument();
    fireEvent.change(promptBox(), { target: { value: "remova duplicados" } });
    expect(generateButton()).toBeDisabled();
  });

  it("shows the connected model when the probe succeeds", async () => {
    mockServer({});
    renderPanel();
    expect(await screen.findByText(/IA conectada · modelo openai\/gpt-oss-120b/)).toBeInTheDocument();
  });

  it("warns but still lets the user try when the probe fails", async () => {
    mockServer({
      status: () => reply(200, { configured: true, model: "m", reachable: false, message: "A Groq recusou a chave de API." }),
    });
    renderPanel();

    expect(await screen.findByText(/recusou a chave/)).toBeInTheDocument();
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
