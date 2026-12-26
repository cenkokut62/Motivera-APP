import { serverText, serverTexts } from "@motivera/shared";
import { describe, expect, it } from "vitest";
import { translatingFetch } from "./server-language";

const answer = (status: number, body: unknown) => () =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

describe("database messages", () => {
  it("fills the values back in, and translates a message inside one", () => {
    expect(serverText('"Tutar" alanını doldurun', "de")).toBe("Füllen Sie das Feld „Tutar“ aus");
    expect(serverText("Satır 3: Çalışan bulunamadı", "en")).toBe("Row 3: Employee not found");
    expect(serverText("forbidden", "de")).toBe("forbidden");
    expect(serverText("Çalışan bulunamadı", "tr")).toBe("Çalışan bulunamadı");
    expect(Object.keys(serverTexts("fr")).length).toBeGreaterThan(300);
  });

  it("rewrites a refusal and keeps the original in hint", async () => {
    const send = translatingFetch("en", answer(400, { code: "P0001", message: "Liste kapalı" }));
    expect(await (await send("x")).json()).toEqual({
      code: "P0001",
      message: "The list is closed",
      hint: "Liste kapalı",
    });
  });

  it("leaves a good answer and Turkish alone", async () => {
    const ok = translatingFetch("en", answer(200, { message: "Liste kapalı" }));
    expect(await (await ok("x")).json()).toEqual({ message: "Liste kapalı" });
    const tr = translatingFetch("tr", answer(400, { message: "Liste kapalı" }));
    expect(await (await tr("x")).json()).toEqual({ message: "Liste kapalı" });
  });
});
