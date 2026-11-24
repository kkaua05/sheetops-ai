import { describe, it, expect } from "vitest";
import { diagnoseDataset } from "./diagnose";
import { getDiagnosis, getHealth, getProfile } from "./analysis";
import { profileDataset } from "@/lib/profiler/profile-dataset";
import { executePlan } from "@/lib/transformations/engine";
import { makeDataset } from "@/tests/fixtures";
import type { Dataset } from "@/types/dataset";

const columns = [
  { id: "nome", name: "Nome" },
  { id: "email", name: "Email" },
  { id: "cpf", name: "CPF" },
  { id: "tel", name: "Telefone" },
  { id: "nasc", name: "Nascimento" },
];

/** A deliberately messy but realistic customer sheet. */
function messy(): Dataset {
  return makeDataset(columns, [
    { nome: "  JOÃO DA SILVA ", email: "Joao@Exemplo.com", cpf: "52998224725", tel: "11988887777", nasc: "1990-05-17" },
    { nome: "maria  souza", email: "maria@exemplo.com", cpf: "111.444.777-35", tel: "(21) 3333-4444", nasc: "17/05/1991" },
    { nome: "Pedro Alves", email: "pedro@exemplo", cpf: "529.982.247-25", tel: "21988887777", nasc: "03/12/1985" },
    { nome: "Ana Lima", email: "ana@exemplo.com", cpf: "11144477735", tel: "123", nasc: "1995-01-02" },
    { nome: null, email: null, cpf: null, tel: null, nasc: null },
    { nome: "Ana Lima", email: "ana@exemplo.com", cpf: "11144477735", tel: "123", nasc: "1995-01-02" },
  ]);
}

const find = (diagnosis: ReturnType<typeof diagnoseDataset>, id: string) => diagnosis.fixes.find((f) => f.id === id);

describe("diagnoseDataset - safe fixes", () => {
  const dataset = messy();
  const diagnosis = diagnoseDataset(dataset, profileDataset(dataset));

  it("finds whitespace problems with exact counts", () => {
    expect(find(diagnosis, "trim")).toMatchObject({ count: 1, columns: ["Nome"], destructive: false });
    // The operation collapses runs AND trims, so it also touches "  JOÃO DA SILVA ".
    expect(find(diagnosis, "multiple-spaces")).toMatchObject({ count: 2, columns: ["Nome"] });
  });

  it("suggests name casing only where values would actually change", () => {
    const casing = find(diagnosis, "title-case");
    expect(casing?.columns).toEqual(["Nome"]);
    // "  JOÃO DA SILVA " and "maria  souza" change; the other names are fine.
    expect(casing?.count).toBe(2);
  });

  it("lower-cases e-mails that have capitals", () => {
    expect(find(diagnosis, "email-lowercase")).toMatchObject({ count: 1, columns: ["Email"] });
  });

  it("reformats phones, dates and documents that are valid but not in canonical form", () => {
    expect(find(diagnosis, "phone")?.count).toBe(2); // 11988887777 and 21988887777
    expect(find(diagnosis, "date")?.count).toBe(3); // three ISO dates
    expect(find(diagnosis, "document")?.count).toBe(3); // 52998224725, 11144477735 twice
  });

  it("carries the exact operation to run, limited to the affected columns", () => {
    const phone = find(diagnosis, "phone");
    expect(phone?.operation).toMatchObject({ type: "NORMALIZE_PHONE_BR", columns: [{ columnId: "tel", columnName: "Telefone" }] });
  });
});

describe("diagnoseDataset - destructive fixes and attention items", () => {
  const dataset = messy();
  const diagnosis = diagnoseDataset(dataset, profileDataset(dataset));

  it("separates destructive fixes and lists them after the safe ones", () => {
    const destructiveIds = diagnosis.fixes.filter((f) => f.destructive).map((f) => f.id);
    expect(destructiveIds).toEqual(["invalid-email", "empty-rows", "duplicate-rows"]);
    const firstDestructive = diagnosis.fixes.findIndex((f) => f.destructive);
    expect(diagnosis.fixes.slice(firstDestructive).every((f) => f.destructive)).toBe(true);
  });

  it("counts invalid e-mails, empty rows and repeated rows", () => {
    expect(find(diagnosis, "invalid-email")?.count).toBe(1);
    expect(find(diagnosis, "empty-rows")?.count).toBe(1);
    expect(find(diagnosis, "duplicate-rows")?.count).toBe(1);
  });

  it("reports what needs a human decision", () => {
    const ids = diagnosis.attention.map((item) => item.id);
    expect(ids).toContain("invalid-phone");
    expect(diagnosis.attention.find((i) => i.id === "invalid-phone")?.count).toBe(2); // "123" twice
  });
});

describe("diagnoseDataset - behaviour", () => {
  it("returns nothing for clean data", () => {
    const clean = makeDataset(columns, [
      { nome: "Ana Lima", email: "ana@exemplo.com", cpf: "529.982.247-25", tel: "(11) 98888-7777", nasc: "17/05/1991" },
      { nome: "Bia Souza", email: "bia@exemplo.com", cpf: "111.444.777-35", tel: "(21) 3333-4444", nasc: "03/12/1985" },
      { nome: "Caio Dias", email: "caio@exemplo.com", cpf: "529.982.247-25", tel: "(31) 98888-1111", nasc: "01/01/2000" },
    ]);
    const diagnosis = diagnoseDataset(clean, profileDataset(clean));
    expect(diagnosis.fixes).toEqual([]);
    expect(diagnosis.attention).toEqual([]);
  });

  it("flags columns that are mostly or entirely empty", () => {
    const sparse = makeDataset(
      [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }],
      Array.from({ length: 10 }, (_, i) => ({ a: String(i), b: i < 3 ? "x" : null, c: null })),
    );
    const items = diagnoseDataset(sparse, profileDataset(sparse)).attention;
    expect(items.find((i) => i.id === "empty-c")?.title).toBe("Coluna totalmente vazia");
    expect(items.find((i) => i.id === "empty-b")?.detail).toContain("70%");
    expect(items.find((i) => i.id === "empty-a")).toBeUndefined();
  });

  it("handles an empty dataset", () => {
    const empty = makeDataset([], []);
    expect(diagnoseDataset(empty, profileDataset(empty))).toEqual({ fixes: [], attention: [] });
  });

  it("applying every safe fix makes those problems disappear", () => {
    const dataset = messy();
    const diagnosis = diagnoseDataset(dataset, profileDataset(dataset));
    const safe = diagnosis.fixes.filter((f) => !f.destructive);

    const result = executePlan(dataset, {
      version: 1,
      summary: "safe",
      operations: safe.map((f) => f.operation),
      warnings: [],
    });
    expect(result.warnings).toEqual([]);

    const after = diagnoseDataset(result.dataset, profileDataset(result.dataset));
    expect(after.fixes.filter((f) => !f.destructive)).toEqual([]);
    // Safe fixes never remove or blank anything.
    expect(result.rowsRemoved).toBe(0);
  });

  it("the count it shows equals what the fix really changes", () => {
    const dataset = messy();
    const diagnosis = diagnoseDataset(dataset, profileDataset(dataset));
    for (const fix of diagnosis.fixes.filter((f) => !f.destructive)) {
      const result = executePlan(dataset, { version: 1, summary: "", operations: [fix.operation], warnings: [] });
      expect(result.cellsChanged, fix.id).toBe(fix.count);
    }
  });
});

describe("shared analysis cache", () => {
  it("computes once per dataset object and recomputes for a changed dataset", () => {
    const dataset = messy();
    expect(getProfile(dataset)).toBe(getProfile(dataset));
    expect(getHealth(dataset)).toBe(getHealth(dataset));
    expect(getDiagnosis(dataset)).toBe(getDiagnosis(dataset));

    const changed = { ...dataset, rows: dataset.rows.slice(0, 2) };
    expect(getDiagnosis(changed)).not.toBe(getDiagnosis(dataset));
  });
});
