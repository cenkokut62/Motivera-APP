import { expect, test } from "@playwright/test";
import { HQ, mockBackend, signInHq } from "./mock";

test("a signed-out visitor is sent to the sign-in page", async ({ page }) => {
  await mockBackend(page);
  await page.goto("/firmalar");
  await expect(page).toHaveURL(/\/giris$/);
});

test("sign-in shows what is missing before anything is sent", async ({ page }) => {
  const calls = await mockBackend(page);
  await page.goto("/giris");
  await page.getByRole("button", { name: "Devam et" }).click();
  await expect(page.getByText("Şifrenizi yazın")).toBeVisible();
  expect(calls["/v1/auth/hq/login"]).toBeUndefined();
});

test("a demo firm's flow is added to the library", async ({ page }) => {
  const calls = await mockBackend(page, {
    ...HQ,
    rpc: {
      my_hq_permissions: ["hq.templates.manage"],
      hq_demo_flows: [{ flow_id: "f1", firm: "Örnek Demo", name: "Fazla mesai" }],
    },
  });
  await signInHq(page);
  await page.goto("/sablonlar");
  await page.getByRole("combobox", { name: "Akış" }).click();
  await page.getByRole("option", { name: "Fazla mesai (Örnek Demo)" }).click();
  await page.getByLabel("Şablon adı").fill("Fazla mesai onayı");
  await page.getByLabel("Açıklama").fill("Yönetici onaylar");
  await page.getByRole("button", { name: "Şablonu ekle" }).click();
  await expect(page.getByText("Şablon eklendi")).toBeVisible();
  expect(calls["hq_template_from_flow"]).toMatchObject([
    { p_flow_id: "f1", p_name: "Fazla mesai onayı" },
  ]);
});
