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

test("an empty firm builds its structure from nothing and sees it as one chart", async ({
  page,
}) => {
  await mockBackend(page, {
    rpc: { my_permissions: ["panel.access", "org.view", "org.edit"] },
  });
  // The three tables the structure lives in remember what is written to them.
  const rows: Record<string, Record<string, unknown>[]> = {
    organizations: [],
    departments: [],
    positions: [],
  };
  let next = 0;
  await page.route(/supabase\.test\/rest\/v1\/(organizations|departments|positions)/, (route) => {
    const request = route.request();
    const table = new URL(request.url()).pathname.split("/").pop()!;
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "*",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ json: {}, headers });
    let out = rows[table]!;
    if (request.method() === "POST") {
      out = [request.postDataJSON()].flat().map((row) => ({
        parent_department_id: null,
        parent_position_id: null,
        manager_employee_id: null,
        team_id: null,
        location_id: null,
        headcount: null,
        ...row,
        id: `00000000-0000-4000-a000-${String(++next).padStart(12, "0")}`,
      }));
      rows[table]!.push(...out);
    }
    const one = request.headers().accept?.includes("vnd.pgrst.object");
    return route.fulfill({ json: one ? out[0] : out, headers });
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/organizasyon");
  await page.getByRole("button", { name: "Departmanları seç" }).click();
  const dialog = page.getByRole("dialog");
  for (const name of ["Muhasebe", "Satış"]) {
    await dialog.getByLabel("Listede yok mu?").fill(name);
    await dialog.getByLabel("Listede yok mu?").press("Enter");
  }
  await dialog.getByRole("button", { name: "2 departmanı ekle" }).click();
  await expect(page.getByRole("region", { name: "Satış departmanı" })).toBeVisible();
  expect(rows.organizations).toHaveLength(1);
  expect(rows.departments!.map((d) => d.name)).toEqual(["Muhasebe", "Satış"]);

  // Roles: one click opens the field, then only typing; it stays open for the next one.
  const sales = page.getByRole("region", { name: "Satış departmanı" });
  await sales.getByRole("button", { name: "Görev ekle" }).click();
  for (const name of ["Satış Müdürü", "Satış Temsilcisi"]) {
    await sales.getByLabel("Görev ekle").fill(name);
    // Enabled once the previous one is saved; Enter before that keeps the text and does nothing.
    await expect(sales.getByRole("button", { name: "Ekle", exact: true })).toBeEnabled();
    await sales.getByLabel("Görev ekle").press("Enter");
    await expect(sales.getByText(name).first()).toBeVisible();
  }

  await page.getByRole("tab", { name: "Şema" }).click();
  const card = page.getByRole("group", { name: "Satış departmanı" });
  await expect(card.getByRole("button", { name: /Satış Temsilcisi/ })).toBeVisible();
});
