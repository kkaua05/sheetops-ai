import { describe, it, expect } from "vitest";
import { applyNormalizePhone } from "./normalize-phone";
import { makeDataset } from "@/tests/fixtures";

const columns = [{ id: "c_phone", name: "Telefone" }];

describe("applyNormalizePhone", () => {
  it("normalizes a mobile number", () => {
    const dataset = makeDataset(columns, [{ c_phone: "11912345678" }]);
    const { dataset: result } = applyNormalizePhone(dataset, {
      type: "NORMALIZE_PHONE_BR",
      columns: [{ columnId: "c_phone", columnName: "Telefone" }],
    });
    expect(result.rows[0].c_phone).toBe("(11) 91234-5678");
  });

  it("leaves invalid values unchanged", () => {
    const dataset = makeDataset(columns, [{ c_phone: "123" }]);
    const { dataset: result, changes } = applyNormalizePhone(dataset, {
      type: "NORMALIZE_PHONE_BR",
      columns: [{ columnId: "c_phone", columnName: "Telefone" }],
    });
    expect(result.rows[0].c_phone).toBe("123");
    expect(changes).toHaveLength(0);
  });
});
describe("applyNormalizePhone - numeric cells", () => {
  it("formats a phone stored as a number", () => {
    const dataset = makeDataset(
      [{ id: "c_phone", name: "Telefone" }],
      [{ c_phone: 11988887777 }, { c_phone: 1133334444 }],
    );
    const { dataset: result, changes } = applyNormalizePhone(dataset, {
      type: "NORMALIZE_PHONE_BR",
      columns: [{ columnId: "c_phone", columnName: "Telefone" }],
    });
    expect(result.rows.map((r) => r.c_phone)).toEqual(["(11) 98888-7777", "(11) 3333-4444"]);
    expect(changes).toHaveLength(2);
  });
});
