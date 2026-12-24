import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase", () => ({ supabase: {} }));
import { seatNote } from "./seat-note";

const u = { staff: 48, seats: 50, interval: "month" as const, grows: true };

describe("seatNote", () => {
  it("speaks only when the new people do not fit", () => {
    expect(seatNote(u, 2)).toBeNull();
    expect(seatNote(u, 3)).toContain("50 çalışanlık. Kaydettiğinizde kendiliğinden 51 çalışana");
    expect(seatNote(u, 3)).toContain("sonraki ödemeye");
    expect(seatNote({ ...u, interval: "year" }, 3)).toContain("kayıtlı karttan");
  });
  it("is silent in a trial, on a transfer and when nobody is added", () => {
    expect(seatNote({ staff: 9, seats: null, interval: null, grows: false }, 5)).toBeNull();
    expect(seatNote({ ...u, grows: false }, 9)).toBeNull();
    expect(seatNote({ ...u, staff: 60 }, 0)).toBeNull();
    expect(seatNote(null, 1)).toBeNull();
  });
});
