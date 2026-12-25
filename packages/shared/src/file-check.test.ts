import { expect, it } from "vitest";
import { contentProblem } from "./file-check";

const file = (s: string) => new Blob([Uint8Array.from(s, (c) => c.charCodeAt(0))]);

it("passes what it says it is, stops programs, macros and disguises", async () => {
  expect(await contentProblem(file("%PDF-1.7 ..."), "a.pdf")).toBeNull();
  expect(await contentProblem(file("PK\x03\x04word/document.xml"), "a.docx")).toBeNull();
  expect(await contentProblem(file("MZ\x90\x00"), "a.pdf")).toMatch("Program");
  expect(await contentProblem(file("#!/bin/sh"), "a.txt")).toMatch("Program");
  expect(await contentProblem(file("hello"), "a.png")).toMatch("uyuşmuyor");
  expect(await contentProblem(file("PK\x03\x04word/vbaProject.bin"), "a.docx")).toMatch("Makro");
  expect(
    await contentProblem(
      file("\xd0\xcf\x11\xe0..._\x00V\x00B\x00A\x00_\x00P\x00R\x00O\x00J\x00E\x00C\x00T"),
      "a.xls",
    ),
  ).toMatch("Makro");
});
