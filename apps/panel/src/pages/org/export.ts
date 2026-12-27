import { t } from "@motivera/ui/i18n";
import { KIND, type State, type Unit, byId, childrenOf, managerOf } from "./model";

export async function download(s: State) {
  const { default: write } = await import("write-excel-file/browser");
  const head = [
    t("Üst birim"),
    t("Birim"),
    t("Tür"),
    t("Görev"),
    t("Ad soyad"),
    t("Yöneticisi"),
  ].map((value) => ({ value, fontWeight: "bold" as const }));
  const rows = s.people.map((p) => {
    const u = byId(s, p.unit);
    const led = u?.head === p.id ? u.title : s.roles.find((r) => r.id === p.role)?.name;
    return [
      byId(s, u?.parent ?? null)?.name,
      u?.name,
      u && KIND[u.kind].label,
      led,
      p.name,
      managerOf(s, p)?.name,
    ].map((value) => ({ value: value ?? "" }));
  });
  await write([head, ...rows]).toFile("organizasyon.xlsx");
}

/** The tree as an indented list in the browser's print window, saved as PDF from there. */
export function print(s: State, company: string) {
  const w = window.open("", "_blank");
  if (!w) return;
  const doc = w.document;
  doc.title = `${t("Organizasyon yapısı")} - ${company}`;
  const style = doc.createElement("style");
  style.textContent =
    "body{font:13px system-ui;margin:32px;color:#06123c}ul{list-style:none;padding-left:18px;border-left:1px solid #ccc}li{margin:6px 0;break-inside:avoid}small{color:#555}";
  doc.head.append(style);
  const title = doc.createElement("h1");
  title.textContent = company;
  doc.body.append(title);
  // Built with text nodes only: names are what users typed.
  const list = (units: Unit[]) => {
    const ul = doc.createElement("ul");
    for (const u of units) {
      const li = doc.createElement("li");
      const name = doc.createElement("strong");
      name.textContent = u.name;
      const who = doc.createElement("small");
      const head = s.people.find((p) => p.id === u.head)?.name;
      who.textContent = head ? `  ${u.kind === "executive" ? head : `${head}, ${u.title}`}` : "";
      li.append(name, who);
      const kids = childrenOf(s, u.id);
      if (kids.length) li.append(list(kids));
      ul.append(li);
    }
    return ul;
  };
  doc.body.append(list(s.units.filter((u) => !u.parent)));
  w.print();
}
