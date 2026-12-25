import { expect, test } from "@playwright/test";
import { mockBackend, signIn } from "./mock";

test("sign-in opens the firm's panel", async ({ page }) => {
  const calls = await mockBackend(page);
  await signIn(page);
  expect(calls["/v1/auth/login"]).toEqual([
    { email: "ik@ornektekstil.test", password: "deneme-sifresi", turnstileToken: "e2e-token" },
  ]);
});

test("sign-in shows what is missing before anything is sent", async ({ page }) => {
  const calls = await mockBackend(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await expect(page.getByText("Şifrenizi yazın")).toBeVisible();
  expect(calls["/v1/auth/login"]).toBeUndefined();
});

test("sign-up refuses an empty form without sending it", async ({ page }) => {
  const calls = await mockBackend(page);
  await page.goto("/kayit");
  await page
    .getByRole("button", { name: /devam|oluştur|başla|kaydol/i })
    .first()
    .click();
  await expect(page.locator("[aria-invalid=true]").first()).toBeVisible();
  expect(Object.keys(calls).filter((k) => k.startsWith("/v1/"))).toEqual([]);
});

test("an approval is decided from the inbox", async ({ page }) => {
  const calls = await mockBackend(page, {
    rpc: {
      my_approvals: [
        {
          id: "00000000-0000-4000-a000-0000000000c1",
          flow_name: "Avans talebi",
          subject_name: "Mert Aydın",
          requested_at: "2026-12-24T09:00:00Z",
          input: { Tutar: 5000 },
        },
      ],
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/onaylar");
  await page.getByRole("button", { name: "Onayla" }).click();
  await page.getByLabel("Açıklama (isteğe bağlı)").fill("Uygun");
  await page.getByRole("dialog").getByRole("button", { name: "Onayla" }).click();
  await expect(page.getByText("Onaylandı")).toBeVisible();
  expect(calls["decide_approval"]).toEqual([
    { p_approval_id: "00000000-0000-4000-a000-0000000000c1", p_approve: true, p_comment: "Uygun" },
  ]);
});
