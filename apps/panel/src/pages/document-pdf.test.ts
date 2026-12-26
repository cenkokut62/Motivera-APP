import type { JSONContent } from "@tiptap/react";
import { describe, expect, it } from "vitest";
import { pdfDefinition, renderedContent } from "./document-pdf";

const info = {
  title: "Avans yönetmeliği",
  firm: "Kaya Tekstil A.Ş.",
  letterhead: false,
  date: "25 Aralık 2026",
};
const t = (text: string, ...marks: JSONContent["marks"] & object) => ({
  type: "text",
  text,
  marks,
});
const p = (...content: JSONContent[]) => ({ type: "paragraph", content });
const cell = (text: string, attrs = {}, type = "tableCell") => ({
  type,
  attrs,
  content: [p(t(text))],
});
/** What stands under the title. */
const body = (...content: JSONContent[]) =>
  (pdfDefinition({ type: "doc", content }, info).content as unknown[]).slice(1) as Record<
    string,
    never
  >[];

describe("pdfDefinition", () => {
  it("keeps marks, links and line breaks", () => {
    const [out] = body(
      p(
        t("Kalın", { type: "bold" }, { type: "underline" }),
        { type: "hardBreak" },
        t("site", { type: "link", attrs: { href: "https://motivera.app" } }, { type: "strike" }),
      ),
    );
    expect(out!.text).toEqual([
      { text: "Kalın", bold: true, decoration: ["underline"] },
      { text: "\n" },
      { text: "site", decoration: ["underline", "lineThrough"], link: "https://motivera.app" },
    ]);
  });

  it("prints every block the editor allows", () => {
    const item = { type: "listItem", content: [p(t("Madde"))] };
    const out = body(
      { type: "heading", attrs: { level: 2, textAlign: "center" }, content: [t("Amaç")] },
      p(),
      { type: "bulletList", content: [item] },
      { type: "orderedList", attrs: { start: 4 }, content: [item, item] },
      { type: "blockquote", content: [p(t("Not"))] },
      { type: "horizontalRule" },
      { type: "image", attrs: { src: "data:image/png;base64,AA", width: 35, align: "right" } },
    );
    expect(out).toHaveLength(7);
    expect(out[0]).toMatchObject({ alignment: "center", headlineLevel: 2, bold: true });
    expect(out[1]!.text).toBe(" ");
    expect(out[2]!.ul).toHaveLength(1);
    expect(out[3]).toMatchObject({ start: 4 });
    expect(out[4]!.table).toBeDefined();
    expect(out[5]!.canvas).toBeDefined();
    expect(out[6]).toMatchObject({ alignment: "right" });
    expect(out[6]!.fit).toEqual([expect.closeTo(171.9, 1), 620]);
  });

  it("starts a page where asked, but adds no empty last page", () => {
    const out = body(p(t("a")), { type: "pageBreak" }, p(t("b")), { type: "pageBreak" });
    expect(out.map((x) => x.pageBreak)).toEqual([undefined, "before"]);
  });

  it("gives every table row all its columns, merged cells included", () => {
    const [out] = body({
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [cell("Ay", {}, "tableHeader"), cell("Tutar", { colspan: 2 }, "tableHeader")],
        },
        { type: "tableRow", content: [cell("Ocak", { rowspan: 2 }), cell("1"), cell("2")] },
        { type: "tableRow", content: [cell("3"), cell("4")] },
      ],
    });
    const table = out!.table as unknown as { headerRows: number; body: { stack?: unknown }[][] };
    expect(table.headerRows).toBe(1);
    expect(table.body.map((r) => r.map((c) => Boolean(c.stack)))).toEqual([
      [true, true, false],
      [true, true, true],
      [false, true, true],
    ]);
  });
});

describe("renderedContent", () => {
  // Stand-ins for DOM nodes; only what the converter reads.
  const text = (value: string) =>
    ({ nodeName: "#text", childNodes: [], textContent: value }) as unknown as Node;
  const el = (nodeName: string, ...childNodes: Node[]) =>
    ({
      nodeName,
      childNodes,
      textContent: childNodes.map((c) => c.textContent).join(""),
    }) as unknown as Node;

  it("keeps headings, lists and words that stand directly in a box", () => {
    const out = renderedContent(
      el(
        "DIV",
        el("DIV", el("H3", text("Amaç")), el("P", text("Metin"))),
        el("UL", el("LI", text("Madde"))),
        el("DIV", text("Limit "), el("STRONG", text("5.000 TL"))),
      ),
    ) as unknown as Record<string, unknown>[];
    expect(out).toHaveLength(4);
    expect(out[0]).toMatchObject({ headlineLevel: 2, text: [{ text: "Amaç" }] });
    expect(out[1]).toMatchObject({ text: [{ text: "Metin" }] });
    expect(out[2]!.ul).toEqual([{ text: [{ text: "Madde" }] }]);
    expect(out[3]).toMatchObject({
      text: [{ text: "Limit " }, { text: [{ text: "5.000 TL" }], bold: true }],
    });
  });
});
