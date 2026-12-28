import { describe, expect, it } from "vitest";
import {
  findColumns,
  hasDirection,
  parseKurus,
  parseStatementDay,
  readStatement,
  statementEntries,
  transferCodes,
} from "./statement";

describe("bank statement", () => {
  it("reads money and days however the bank writes them", () => {
    expect(
      ["1.430.400,00", "1,234.56", "1.192", "-70,5 TL", 5370.1, "abc"].map(parseKurus),
    ).toEqual([143040000, 123456, 119200, -7050, 537010, null]);
    expect(
      ["25.12.2026 14:00", "5/1/2026", "2026-12-25", new Date("2026-12-25T00:00:00Z"), "x"].map(
        parseStatementDay,
      ),
    ).toEqual(["2026-12-25", "2026-01-05", "2026-12-25", "2026-12-25", null]);
  });

  it("finds codes without their hyphens", () => {
    expect(transferCodes("FAST mtr 2026 8517 ve MTR202684920 / MTR-2026-8517")).toEqual([
      "MTR-2026-8517",
      "MTR-2026-84920",
    ]);
  });

  it("finds the header under a preamble and keeps incoming money", () => {
    const rows = [
      ["Hesap Hareketleri"],
      ["İşlem Tarihi", "Açıklama", "İşlem Tutarı", "Bakiye"],
      ["25.12.2026", "MTR-2026-8517 ödeme", "5.370,00", "1"],
      ["26.12.2026", "Kira", "-1.000,00", "1"],
    ];
    const lines = readStatement(rows, findColumns(rows)!);
    expect(lines).toEqual([
      {
        paid_on: "2026-12-25",
        amount: 537000,
        description: "MTR-2026-8517 ödeme",
        codes: ["MTR-2026-8517"],
      },
    ]);
  });

  it("handles a Borç/Alacak mark and separate columns", () => {
    const marked = [
      ["Tarih", "Açıklama", "Tutar", "Borç/Alacak"],
      ["25.12.2026", "a", "10", "A"],
      ["25.12.2026", "b", "10", "B"],
    ];
    expect(readStatement(marked, findColumns(marked)!).map((l) => l.description)).toEqual(["a"]);
    const split = [
      ["Tarih", "Açıklama", "Borç", "Alacak"],
      ["25.12.2026", "a", "", "10"],
      ["25.12.2026", "b", "10", ""],
    ];
    expect(readStatement(split, findColumns(split)!).map((l) => l.description)).toEqual(["a"]);
    expect(findColumns([["a", "b"]])).toBeNull();
  });

  it("knows a B/A mark, and says when nothing shows direction", () => {
    const marked = [
      ["Tarih", "Açıklama", "Tutar", "B/A"],
      ["25.12.2026", "a", "10", "A"],
      ["25.12.2026", "b", "10", "B"],
    ];
    expect(readStatement(marked, findColumns(marked)!)).toHaveLength(1);
    const bare = [
      ["Tarih", "Açıklama", "Tutar"],
      ["25.12.2026", "a", "10"],
    ];
    expect(hasDirection(bare, findColumns(bare)!)).toBe(false);
    expect(hasDirection(marked, findColumns(marked)!)).toBe(true);
  });

  it("numbers identical lines", () => {
    const line = {
      code: "MTR-2026-0001",
      paid_on: "2026-12-25",
      amount: 1,
      description: "",
      codes: [],
    };
    expect(statementEntries([line, line]).map((e) => e.seq)).toEqual([1, 2]);
  });
});
