import { describe, it, expect } from "vitest";
import { safeFileName } from "./download";

describe("safeFileName", () => {
  it("keeps ordinary names, including accents and an extension", () => {
    expect(safeFileName("Relatório março-limpo.xlsx")).toBe("Relatório março-limpo.xlsx");
  });

  it("removes path separators and traversal so the name cannot point elsewhere", () => {
    expect(safeFileName("../../etc/passwd")).toBe("etc_passwd");
    expect(safeFileName("C:\\Windows\\system32\\x.csv")).toBe("C_Windows_system32_x.csv");
  });

  it("removes control characters and characters Windows forbids", () => {
    expect(safeFileName('a\u0000b\nc<d>e|f?g*h"i.csv')).toBe("a_b_c_d_e_f_g_h_i.csv");
  });

  it("never returns an empty or hidden-file name", () => {
    expect(safeFileName("")).toBe("arquivo");
    expect(safeFileName("...")).toBe("arquivo");
    expect(safeFileName(".htaccess")).toBe("htaccess");
  });

  it("bounds the length", () => {
    expect(safeFileName("a".repeat(500)).length).toBeLessThanOrEqual(150);
  });
});
