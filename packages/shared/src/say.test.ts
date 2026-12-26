import { afterAll, expect, it } from "vitest";
import { auditDetail } from "./audit";
import { fileProblem } from "./messages";
import { phrase, setSharedLanguage } from "./say";

afterAll(() =>
  setSharedLanguage(
    (s) => s,
    () => "tr-TR",
  ),
);

it("is Turkish with filled placeholders until an app sets a language", () => {
  expect(phrase("{count} alan", { count: 2 })).toBe("2 alan");
  expect(fileProblem({ name: "a.pdf", size: 0 })).toBe("a.pdf: dosya boş.");
});

it("builds its sentences with the app's translator", () => {
  setSharedLanguage(
    (s, vars) => `[${s}|${vars?.count}]`,
    () => "de-DE",
  );
  expect(auditDetail({ table_name: "x", action: "update", count: 3 } as never)).toBe(
    "[{count} kayıt|3]",
  );
});
