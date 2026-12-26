import { norm } from "@motivera/ui";
import { describe, expect, it } from "vitest";
import { readAddress, writeAddress } from "./employee-address";

describe("the personnel list's address", () => {
  it("comes back as it was written and keeps what it does not own", () => {
    for (const address of [
      "ara=ko%C3%A7&durum=calisan",
      "departman=Sat%C4%B1%C5%9F&departman=Y%C3%B6netim&panel=yes",
      "deneme=1&durum=left",
    ]) {
      const query = new URLSearchParams(address);
      expect(writeAddress(query, readAddress(query)).toString()).toBe(query.toString());
    }
  });

  it("drops a cleared search and filter", () => {
    const query = new URLSearchParams("ara=ali&lokasyon=Bursa&bildirim=1");
    expect(writeAddress(query, { query: "", columns: [] }).toString()).toBe("bildirim=1");
  });
});

describe("the list's search", () => {
  it("finds Turkish letters typed without their marks", () => {
    for (const [typed, name] of [
      ["koc", "Selin Koç"],
      ["sahin", "Burak ŞAHİN"],
      ["ipek", "İpek Şen"],
      ["ILGIN", "ılgın"],
    ])
      expect(norm(name!)).toContain(norm(typed!));
  });
});
