import { expect, test } from "vitest";
import { audienceText, matches } from "./audience";

test("audience text", () => {
  expect(audienceText("all", 0)).toBe("Tüm firma");
  expect(audienceText("departments", 2)).toBe("2 bölüm");
  expect(audienceText("locations", 0)).toBe("Hedefi kalmadı, kimse görmüyor");
});

test("search ignores case in Turkish and outer spaces", () => {
  expect(matches("Işıl Çınar", " IŞIL ")).toBe(true);
  expect(matches("İbrahim Kaya", "ibrahim")).toBe(true);
  expect(matches("Finans", "üretim")).toBe(false);
});
