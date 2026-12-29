import { writeFileSync } from "node:fs";
import { type Page, type Route, expect, test } from "@playwright/test";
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

const APPROVAL = (n: number, name: string) => ({
  id: `00000000-0000-4000-a000-0000000000c${n}`,
  run_id: `00000000-0000-4000-a000-0000000000d${n}`,
  flow_name: "Yıllık izin",
  subject_name: name,
  requested_at: "2026-12-24T09:00:00Z",
  input: { tarih: { from: "2027-01-12", to: "2027-01-16" }, aciklama: "Aile ziyareti" },
});

const DETAIL = {
  input: { tarih: { from: "2027-01-12", to: "2027-01-16" }, aciklama: "Aile ziyareti" },
  fields: [
    { key: "tarih", label: "İzin tarihleri", type: "date_range" },
    { key: "aciklama", label: "Açıklama", type: "text" },
  ],
  flow_id: "f1",
  rules: [{ label: "Kalan izin yeterli", ok: true }],
  upcoming: [[{ kind: "top_manager" }]],
  approvals: [{ name: "Elif Kaya", status: "pending", auto: false }],
  people: {},
  can_message: true,
  can_write: true,
  can_remind: false,
  budget: null,
  decider: {
    position: "Satış Uzmanı",
    department: "Satış",
    previous: [
      {
        started_at: "2026-09-01T09:00:00Z",
        status: "completed",
        outcome: "approved",
        input: { tarih: { from: "2026-09-02", to: "2026-09-04" } },
      },
    ],
    team_off: [{ name: "Can Öztürk", from: "2027-01-13", to: "2027-01-14" }],
  },
};

const TIMELINE = [
  { at: "2026-12-24T09:00:00Z", kind: "started", actor_name: "Mert Aydın", detail: null },
  { at: "2026-12-24T09:00:00Z", kind: "approval_requested", actor_name: "Elif Kaya", detail: null },
];

test("an approval is decided from the inbox", async ({ page }) => {
  const calls = await mockBackend(page, {
    rpc: {
      my_approvals: [APPROVAL(1, "Mert Aydın"), APPROVAL(2, "Ayşe Demir")],
      my_tasks: [],
      iban_requests: [],
      my_approval_dues: [{ id: "00000000-0000-4000-a000-0000000000c1", due_at: null }],
      request_detail: DETAIL,
      request_timeline: TIMELINE,
      my_decisions: [
        {
          id: "x",
          run_id: "r",
          flow_name: "Masraf",
          subject_name: "Burak Şahin",
          decision: "rejected",
          note: "Fiş okunmuyor.",
          decided_at: "2026-12-22T10:00:00Z",
        },
      ],
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/onaylar");
  await expect(page.getByText("Kalan izin yeterli")).toBeVisible();
  await expect(page.getByText("İzin tarihleri")).toBeVisible();
  await expect(page.getByText("En üst yönetici")).toBeVisible();
  await page.getByRole("tab", { name: "Önceki talepler (1)" }).click();
  await expect(page.getByText("02.09.2026 – 04.09.2026")).toBeVisible();
  await page.getByRole("tab", { name: "Verdiğim kararlar" }).click();
  await expect(page.getByText("Fiş okunmuyor.")).toBeVisible();
  await page.getByRole("tab", { name: /Bekleyen/ }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: /Mert Aydın/ }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  await page.getByRole("button", { name: "Onayla" }).click();
  await page.getByLabel("Açıklama (isteğe bağlı)").fill("Uygun");
  await page.getByRole("dialog").getByRole("button", { name: "Onayla" }).click();
  await expect(page.getByText("Onaylandı").first()).toBeVisible();
  expect(calls["decide_approval"]).toEqual([
    { p_approval_id: "00000000-0000-4000-a000-0000000000c1", p_approve: true, p_comment: "Uygun" },
  ]);
});

test("marked approvals are approved together and a refused one is named", async ({ page }) => {
  await mockBackend(page, {
    rpc: {
      my_approvals: [APPROVAL(1, "Mert Aydın"), APPROVAL(2, "Ayşe Demir")],
      my_tasks: [],
      iban_requests: [],
    },
  });
  let tried = 0;
  await page.route(/rest\/v1\/rpc\/decide_approval/, (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    tried += 1;
    return route.fulfill({
      status: tried === 2 ? 500 : 200,
      json: tried === 2 ? { code: "XX000", message: "hata" } : "approved",
      headers: { "access-control-allow-origin": "*" },
    });
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/onaylar");
  await page.getByRole("checkbox", { name: "Mert Aydın seç" }).check();
  await page.getByRole("checkbox", { name: "Ayşe Demir seç" }).check();
  await page.getByRole("button", { name: "Seçilenleri onayla" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Onayla" }).click();
  await expect(page.getByRole("dialog")).toContainText("Şunlar kaydedilemedi: Yıllık izin · Ayşe");
  expect(tried).toBe(2);
});

test("my requests shows the path and opens a similar one", async ({ page }) => {
  await mockBackend(page, {
    rpc: {
      my_requests: [
        {
          id: "00000000-0000-4000-a000-0000000000d1",
          flow_name: "Yıllık izin",
          status: "completed",
          outcome: "approved",
          started_at: "2026-12-24T09:00:00Z",
          ended_at: "2026-12-25T09:00:00Z",
          can_withdraw: false,
        },
      ],
      request_flows: [
        {
          flow_id: "f1",
          name: "Yıllık izin",
          form: { fields: [{ key: "aciklama", label: "Açıklama", type: "text" }] },
          defaults: {},
        },
      ],
      my_exceptions: [],
      request_detail: { ...DETAIL, decider: null, upcoming: [] },
      request_timeline: TIMELINE,
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/talepler");
  await expect(page.getByRole("heading", { name: "Yeni talep aç" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Takvime ekle" })).toBeVisible();
  await page.getByRole("button", { name: "Benzerini aç" }).click();
  await expect(page.getByRole("dialog").getByLabel("Açıklama")).toHaveValue("Aile ziyareti");
});

type Line = Record<string, unknown>;

/** The organization tables, with apply_org_changes writing to them; `calls` is what it was sent. */
async function structure(page: Page, { fail = () => false } = {}) {
  const rows: Record<string, Line[]> = { organizations: [], departments: [], positions: [] };
  const calls: Record<string, Line[]>[] = [];
  const headers = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "*",
  };
  await page.route(/supabase\.test\/rest\/v1\/(organizations|departments|positions)/, (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ json: {}, headers });
    const table = new URL(request.url()).pathname.split("/").pop()!;
    let out = rows[table]!;
    if (request.method() === "POST") {
      out = [request.postDataJSON()].flat().map((row) => ({ ...row, id: "o1" }));
      rows[table]!.push(...out);
    }
    const one = request.headers().accept?.includes("vnd.pgrst.object");
    return route.fulfill({ json: one ? out[0] : out, headers });
  });
  await page.route(/supabase\.test\/rest\/v1\/rpc\/apply_org_changes/, (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ json: {}, headers });
    const changes = request.postDataJSON().p_changes as Record<string, Line[]>;
    calls.push(changes);
    if (fail()) return route.fulfill({ status: 403, json: { code: "42501" }, headers });
    for (const u of changes.add_units ?? [])
      rows.departments!.push({
        id: u.id,
        organization_id: u.organization_id,
        parent_department_id: u.parent,
        kind: u.kind,
        name: u.name,
        manager_title: u.title,
      });
    for (const u of changes.set_units ?? []) {
      const row = rows.departments!.find((d) => d.id === u.id)!;
      if ("name" in u) row.name = u.name;
      if ("title" in u) row.manager_title = u.title;
      if ("parent" in u) row.parent_department_id = u.parent;
    }
    for (const id of changes.del_units ?? [])
      rows.departments = rows.departments!.filter((d) => d.id !== (id as unknown));
    return route.fulfill({ json: null, headers });
  });
  return { rows, calls };
}

const names = (rows: Record<string, Line[]>) => rows.departments!.map((d) => d.name);

test("an empty firm builds its structure; typing saves once and undo takes it back", async ({
  page,
}) => {
  await mockBackend(page, {
    rpc: { my_permissions: ["panel.access", "org.view", "org.edit", "employees.view"] },
  });
  const { rows, calls } = await structure(page);
  await signIn(page);
  await page.goto("/ornek-tekstil/organizasyon");
  await page.getByRole("button", { name: "Şirket ekle" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ekle", exact: true }).click();

  await page.getByRole("button", { name: "Liste", exact: true }).click();
  const add = page.getByLabel("Departman ekle, Enter");
  await add.fill("Muhasebe");
  await add.press("Enter");
  await add.fill("Satış");
  await add.press("Enter");
  await expect.poll(() => names(rows)).toEqual(["Muhasebe", "Satış"]);

  // A new row indented with Tab goes under the row above it, not under the last one.
  await page.getByLabel("Birim adı").first().press("Enter");
  const fresh = page.locator("#line-new");
  await fresh.press("Tab");
  await fresh.fill("Bordro");
  await fresh.press("Enter");
  await expect.poll(() => names(rows)).toEqual(["Muhasebe", "Satış", "Bordro"]);
  const id = (name: string) => rows.departments!.find((d) => d.name === name)!.id;
  expect(rows.departments!.find((d) => d.name === "Bordro")!.parent_department_id).toBe(
    id("Muhasebe"),
  );
  await expect(fresh).toHaveValue("");
  await page.locator("#line-new").press("Escape");
  await page.getByRole("button", { name: "Geri al" }).click();
  await expect.poll(() => names(rows)).toEqual(["Muhasebe", "Satış"]);

  const before = calls.length;
  const line = page.getByLabel("Birim adı").first();
  await line.press("End");
  await line.pressSequentially(" Birimi");
  expect(calls).toHaveLength(before);
  await line.blur();
  await expect.poll(() => names(rows)).toEqual(["Muhasebe Birimi", "Satış"]);
  expect(calls).toHaveLength(before + 1);

  await page.getByRole("button", { name: "Geri al" }).click();
  await expect.poll(() => names(rows)).toEqual(["Muhasebe", "Satış"]);

  // A draft writes nothing until it is applied.
  await page.getByRole("button", { name: "Taslakta dene" }).click();
  const sent = calls.length;
  await add.fill("Depo");
  await add.press("Enter");
  await expect(page.getByLabel("Birim adı")).toHaveCount(3);
  expect(calls).toHaveLength(sent);
  await page.getByRole("button", { name: "Uygula" }).click();
  await expect.poll(() => names(rows)).toEqual(["Muhasebe", "Satış", "Depo"]);
});

test("a load that started before the last save does not clear undo", async ({ page }) => {
  await mockBackend(page, {
    rpc: { my_permissions: ["panel.access", "org.view", "org.edit", "employees.view"] },
    tables: { organizations: [{ id: "o1", name: "Örnek Tekstil A.Ş." }] },
  });
  const { rows, calls } = await structure(page);
  rows.organizations!.push({ id: "o1", name: "Örnek Tekstil A.Ş.", head_approval: true });
  rows.departments!.push({ id: "d1", organization_id: "o1", name: "Muhasebe" });

  // Holds matching requests once armed; `release` lets them answer with what they read then.
  const hold = async (url: RegExp, answer: (route: Route) => () => Promise<void>) => {
    const gate = { armed: false, held: [] as (() => Promise<void>)[] };
    await page.route(url, async (route) => {
      if (!gate.armed || route.request().method() === "OPTIONS") return route.fallback();
      gate.held.push(answer(route));
    });
    return {
      gate,
      release: async () => {
        gate.armed = false;
        for (const send of gate.held.splice(0)) await send();
      },
    };
  };
  const load = await hold(/supabase\.test\/rest\/v1\/departments/, (route) => {
    const json = structuredClone(rows.departments);
    return () => route.fulfill({ json, headers: { "access-control-allow-origin": "*" } });
  });
  const access = await hold(
    /supabase\.test\/rest\/v1\/rpc\/panel_access/,
    (route) => () => route.fallback(),
  );

  await signIn(page);
  await page.goto("/ornek-tekstil/organizasyon");
  await page.getByRole("button", { name: "Liste", exact: true }).click();
  const add = page.getByLabel("Departman ekle, Enter");

  // The reload after the first save is under way when the second save finishes.
  load.gate.armed = true;
  await add.fill("Satış");
  await add.press("Enter");
  await expect.poll(() => load.gate.held.length).toBe(1);
  access.gate.armed = true;
  await add.fill("Depo");
  await add.press("Enter");
  await expect.poll(() => access.gate.held.length).toBe(1);
  expect(calls).toHaveLength(2);
  const answered = page.waitForResponse(/rest\/v1\/departments/);
  await load.release();
  await answered;

  await expect(page.getByLabel("Birim adı")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Geri al" })).toBeEnabled();
  await access.release();
  await page.getByRole("button", { name: "Geri al" }).click();
  await expect.poll(() => names(rows)).toEqual(["Muhasebe", "Satış"]);
});

test("a refused change is taken back and someone without the right cannot edit", async ({
  page,
}) => {
  await mockBackend(page, {
    rpc: { my_permissions: ["panel.access", "org.view", "org.edit", "employees.view"] },
    tables: { organizations: [{ id: "o1", name: "Örnek Tekstil A.Ş." }] },
  });
  let refuse = true;
  const { calls } = await structure(page, { fail: () => refuse });
  await page.route(/supabase\.test\/rest\/v1\/organizations/, (route) =>
    route.fulfill({
      json: [{ id: "o1", name: "Örnek Tekstil A.Ş." }],
      headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
    }),
  );
  await signIn(page);
  await page.goto("/ornek-tekstil/organizasyon");
  await page.getByRole("button", { name: "Liste", exact: true }).click();
  const add = page.getByLabel("Departman ekle, Enter");
  await add.fill("Muhasebe");
  await add.press("Enter");
  await expect(page.getByText("Kaydedilemedi.", { exact: false })).toBeVisible();
  await expect(page.getByLabel("Birim adı")).toHaveCount(0);
  expect(calls).toHaveLength(1);
  refuse = false;
  await add.fill("Muhasebe");
  await add.press("Enter");
  await expect(page.getByLabel("Birim adı")).toHaveCount(1);

  await mockBackend(page, { rpc: { my_permissions: ["panel.access", "org.view"] } });
  const seen = await structure(page);
  seen.rows.organizations!.push({ id: "o1", name: "Örnek Tekstil A.Ş." });
  seen.rows.departments!.push({ id: "d1", name: "Muhasebe", organization_id: "o1" });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Organizasyon yapısı" })).toBeVisible();
  // Without the right to see staff, an open unit claims nothing about who is in it.
  await page.getByRole("button", { name: "Muhasebe", exact: true }).click();
  await expect(page.getByRole("list", { name: "Hiyerarşi" })).toBeVisible();
  await expect(page.getByText("yönetici yok")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Taslakta dene" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Geri al" })).toHaveCount(0);
});

test("a unit and a person can be dragged on the chart", async ({ page }) => {
  await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "org.view", "org.edit", "employees.view", "employees.edit"],
    },
    tables: {
      employees: [
        { id: "e9", first_name: "Deniz", last_name: "Aksoy", position_id: "p1", status: "active" },
      ],
    },
  });
  const { rows, calls } = await structure(page);
  rows.organizations!.push({ id: "o1", name: "Örnek Tekstil A.Ş." });
  for (const [id, name] of [
    ["d1", "Muhasebe"],
    ["d2", "Satış"],
  ])
    rows.departments!.push({
      id,
      name,
      organization_id: "o1",
      kind: "department",
      parent_department_id: null,
    });
  rows.positions!.push({ id: "p1", name: "Uzman", department_id: "d1" });
  await signIn(page);
  await page.goto("/ornek-tekstil/organizasyon");

  await page
    .locator("#unit-d1")
    .getByRole("button", { name: "Deniz Aksoy kartını aç" })
    .dragTo(page.locator("#unit-d2"));
  // Moving somebody out of a unit asks first.
  await page.getByRole("alertdialog").getByRole("button").last().click();
  await expect.poll(() => calls.flatMap((c) => c.people ?? [])).toHaveLength(1);

  await page
    .locator("#unit-d2")
    .getByTitle("Sürükleyip başka kartın üstüne bırakın")
    .dragTo(page.locator("#unit-d1"));
  await expect
    .poll(() => rows.departments!.find((d) => d.id === "d2")!.parent_department_id)
    .toBe("d1");
});

const ME = "00000000-0000-4000-a000-000000000001";
const OWNER_CARD = {
  id: "e1",
  user_id: ME,
  employee_no: "1",
  first_name: "Elif",
  last_name: "Kaya",
  status: "active",
  hire_date: "2026-12-26",
  hire_date_verified: false,
};
const FRESH = {
  rpc: {
    my_permissions: [
      "panel.access",
      "settings.edit",
      "org.edit",
      "calendars.manage",
      "employees.create",
      "employees.edit",
      "members.invite",
      "flows.manage",
    ],
    my_features: ["flows", "leave"],
    setup_steps: [
      { step: "hire_date", done: false },
      { step: "employees", done: false },
    ],
    unnotified_account_count: 0,
  },
  tables: {
    tenants: [
      {
        slug: "ornek-tekstil",
        name: "Örnek Tekstil A.Ş.",
        status: "active",
        owner_user_id: ME,
        trial_ends_at: null,
        setup_hidden_at: null,
      },
    ],
    employees: [OWNER_CARD],
    organizations: [{ id: "o1", name: "Örnek Tekstil A.Ş." }],
  },
};

/** Inserts answer with a new id; returns what each table was sent. */
async function writes(page: Page) {
  const sent: Record<string, unknown[]> = {};
  await page.route(
    /supabase\.test\/rest\/v1\/(departments|positions|work_calendars|employees)\?/,
    (route) => {
      const request = route.request();
      if (!["POST", "PATCH"].includes(request.method())) return route.fallback();
      const table = new URL(request.url()).pathname.split("/").pop()!;
      (sent[table] ??= []).push(request.postDataJSON());
      return route.fulfill({
        json: [{ id: "new-1" }],
        headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
      });
    },
  );
  return sent;
}

test("a new firm's owner is walked through the setup and each step is saved", async ({ page }) => {
  await mockBackend(page, FRESH);
  const sent = await writes(page);
  await signIn(page).catch(() => {});
  await page.waitForURL("**/ornek-tekstil/kurulum");

  await page.getByLabel("Sizin işe giriş tarihiniz", { exact: false }).fill("2019-03-04");
  // A refused write keeps the step (row rules answer with no row and no error).
  const refuse = /supabase\.test\/rest\/v1\/employees\?.*select=id/;
  await page.route(refuse, (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({ json: [], headers: { "access-control-allow-origin": "*" } })
      : route.fallback(),
  );
  await page.getByRole("button", { name: "Devam et" }).click();
  await expect(page.getByText("Kaydedilemedi.", { exact: false })).toBeVisible();
  await page.unroute(refuse);
  await page.getByRole("button", { name: "Devam et" }).click();

  await expect(page.getByRole("heading", { name: "Ekipleriniz nasıl ayrılıyor?" })).toBeVisible();
  expect(sent.employees).toEqual([{ hire_date: "2019-03-04", hire_date_verified: true }]);
  await page.getByRole("button", { name: "Üretim" }).click();
  // A name typed and not yet added is saved too.
  await page.getByLabel("Listede olmayan departman").fill("Ar-Ge");
  await page.getByRole("button", { name: "Devam et" }).click();

  await expect(page.getByRole("heading", { name: "Haftanız nasıl geçiyor?" })).toBeVisible();
  expect(sent.departments).toEqual([
    [
      { name: "Üretim", organization_id: "o1" },
      { name: "Ar-Ge", organization_id: "o1" },
    ],
  ]);
  expect(sent.positions).toEqual([[{ department_id: "new-1", name: "Çalışan" }]]);
  await page.getByRole("button", { name: "Devam et" }).click();

  await expect(page.getByRole("heading", { name: "Ekibinizi çağırın" })).toBeVisible();
  expect(sent.work_calendars).toHaveLength(1);
  await page.getByRole("button", { name: "Atla" }).click();

  // Nothing is published without the fields filled and the box ticked.
  await expect(
    page.getByRole("heading", { name: "Aydınlatma metninizi yayınlayın" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Devam et" }).click();
  await expect(page.getByText(/boş alanları doldurun|okuduğunuzu işaretleyin/)).toBeVisible();
  await page.getByRole("button", { name: "Atla" }).click();

  await expect(page.getByRole("heading", { name: "İlk talep nasıl yürüsün?" })).toBeVisible();
  await page.getByRole("button", { name: "Atla" }).click();
  await page.getByRole("button", { name: "Panele geç" }).click();
  await page.waitForURL((url) => url.pathname === "/ornek-tekstil");
  await page.waitForTimeout(800);
  expect(new URL(page.url()).pathname).toBe("/ornek-tekstil");
});

test("only the owner gets the wizard", async ({ page }) => {
  await mockBackend(page, {
    ...FRESH,
    tables: {
      tenants: [
        { slug: "ornek-tekstil", name: "Örnek Tekstil A.Ş.", status: "active", owner_user_id: "x" },
      ],
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/kurulum");
  await page.waitForURL((url) => url.pathname !== "/ornek-tekstil/kurulum");
});

test("the setup wizard fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBackend(page, FRESH);
  await signIn(page).catch(() => {});
  await page.waitForURL("**/ornek-tekstil/kurulum");
  for (let step = 1; step <= 6; step++) {
    await page.goto(`/ornek-tekstil/kurulum?adim=${step}`);
    await expect(page.getByText(`${step} / 6`)).toBeVisible();
    await page.waitForTimeout(1200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
  }
});

test("the wizard imports staff, publishes the privacy notice and the first flow", async ({
  page,
}) => {
  const definition = {
    start: "a",
    nodes: { a: { type: "approval", approvers: [{ kind: "manager" }] } },
  };
  const template = (key: string, name: string, policy_template_key: string | null) => ({
    key,
    name,
    policy_template_key,
    definition,
    hidden: false,
    sectors: null,
  });
  const calls = await mockBackend(page, {
    rpc: { ...FRESH.rpc, create_flow_from_template: "flow-1" },
    tables: {
      ...FRESH.tables,
      departments: [{ id: "d1", organization_id: "o1", name: "Üretim" }],
      positions: [{ id: "p1", department_id: "d1", name: "Çalışan" }],
      flow_templates: [
        template("general_request", "Genel talep", null),
        template("annual_leave", "Yıllık izin", "annual_leave"),
      ],
      flow_versions: [{ id: "version-1", status: "draft" }],
    },
  });
  await signIn(page).catch(() => {});
  await page.waitForURL("**/ornek-tekstil/kurulum");

  await page.goto("/ornek-tekstil/kurulum?adim=4");
  await page.getByRole("button", { name: "Excel'den aktar" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/ornek-tekstil/kurulum?adim=5");
  await page.getByLabel("Şirket adresi").fill("Organize Sanayi Bölgesi 3. Cadde, Aydın");
  await page.getByLabel("KVKK başvuruları için e-posta adresi").fill("kvkk@ornektekstil.test");
  await page.getByLabel(/başvuru yöntemi/).fill("e-posta");
  await page.getByRole("checkbox", { name: "Okudum" }).click();
  await page.getByRole("button", { name: "Devam et" }).click();

  await expect(page.getByRole("radio", { name: "Genel talep" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Yıllık izin" })).toHaveCount(0);
  expect(calls.publish_legal_text).toHaveLength(1);
  expect(JSON.stringify(calls.publish_legal_text)).not.toMatch(/"p_body":"[^"]*\[/);
  await page.getByRole("button", { name: "Kurulumu bitir" }).click();
  await expect(page.getByRole("button", { name: "Panele geç" })).toBeVisible();
  expect(calls.create_flow_from_template).toHaveLength(1);
  expect(calls.publish_flow_version).toEqual([{ p_version_id: "version-1" }]);
});

test("the start page's numbers open the list they count", async ({ page }) => {
  const doc = (id: string, title: string, validUntil: string | null) => ({
    id,
    title,
    category: null,
    version: 1,
    audience: "all",
    target_ids: [],
    requires_ack: false,
    valid_until: validUntil,
    status: "active",
    updated_at: "2026-12-01T09:00:00Z",
    acked: 0,
    people: 0,
    source_path: null,
  });
  await mockBackend(page, {
    rpc: {
      overview: {
        me: { approvals: 2, tasks: 0, tasks_overdue: 0, documents: 0, assets: 0 },
        firm: { documents_expiring: 1, assets_with_leavers: 1 },
      },
      overview_charts: {
        departments: [{ name: "Satış", count: 4 }],
        departments_total: 4,
        away_days: [{ date: "2027-01-05", count: 1 }],
      },
      list_documents: [
        doc("d1", "Süresi dolmuş talimat", "2020-01-01"),
        doc("d2", "Süresiz yönetmelik", null),
      ],
      my_documents: [],
      list_assets: [
        {
          id: "a1",
          tag: "PC-1",
          name: "Ayrılandaki bilgisayar",
          status: "assigned",
          holder_id: "00000000-0000-4000-a000-0000000000e1",
          holder_name: "Burak Yıldız",
          holder_status: "left",
          assigned_at: "2026-11-01T09:00:00Z",
        },
        { id: "a2", tag: "PC-2", name: "Depodaki bilgisayar", status: "in_stock" },
      ],
      my_assets: [],
      asset_leavers: ["a1"],
      my_permissions: ["panel.access", "employees.view", "assets.manage", "documents.manage"],
      my_features: ["flows", "leave", "assets", "documents"],
    },
  });
  await signIn(page);

  await page.getByRole("link", { name: "Satış" }).click();
  await expect(page).toHaveURL(/personel\?durum=calisan&departman=Sat/);

  await page.goto("/ornek-tekstil");
  await page.getByRole("link", { name: "Süresi 30 gün içinde dolan evrak" }).click();
  await expect(page.getByText("Süzülmüş görünüm: 1 kayıt.")).toBeVisible();
  await expect(page.getByText("Size gönderilenler")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Süresi dolmuş talimat" })).toBeVisible();
  await expect(page.getByText("Süresiz yönetmelik")).toHaveCount(0);
  await page.getByRole("link", { name: "Tümünü göster" }).click();
  await expect(page.getByRole("button", { name: /Süresiz yönetmelik/ })).toBeVisible();

  await page.goto("/ornek-tekstil");
  await page.getByRole("link", { name: "Ayrılan kişilerde zimmet" }).click();
  await expect(page.getByText("Ayrılandaki bilgisayar")).toBeVisible();
  await expect(page.getByText("Depodaki bilgisayar")).toHaveCount(0);

  await page.goto("/ornek-tekstil");
  await page.getByRole("link", { name: /kişi izinde/ }).click();
  await expect(page).toHaveURL(/izin-takvimi\?gun=2027-01-05/);
});

test("the notice goes only to the chosen person, and search shows their picture", async ({
  page,
}) => {
  const person = (id: string, first_name: string, last_name: string, employee_no: string) => ({
    id,
    first_name,
    last_name,
    employee_no,
    title: "Satış uzmanı",
    status: "active",
  });
  const selin = "00000000-0000-4000-a000-0000000000e1";
  const calls = await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "employees.view", "members.invite"],
      unnotified_account_ids: [selin, "00000000-0000-4000-a000-0000000000e2"],
    },
    tables: {
      employees: [
        person(selin, "Selin", "Koç", "S-001"),
        person("00000000-0000-4000-a000-0000000000e2", "Mert", "Aydın", "S-002"),
      ],
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/personel");
  await page.getByRole("checkbox", { name: "Selin Koç: seç" }).click();
  await page.getByRole("button", { name: "Bildirim gönder (1)" }).click();
  await expect
    .poll(() => calls["/v1/tenants/ornek-tekstil/account-notices"])
    .toEqual([{ ids: [selin] }]);

  await page.getByRole("searchbox").fill("koc");
  await expect(page).toHaveURL(/\?ara=koc$/);

  await page.getByRole("combobox", { name: "Kişi, sayfa veya kayıt ara" }).fill("selin");
  await expect(page.getByRole("option", { name: /Selin Koç/ })).toBeVisible();
});

test("the flow list counts runs across versions and filters by its figures", async ({ page }) => {
  const id = (n: string) => `00000000-0000-4000-a000-0000000000${n}`;
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  const version = (v: string, flow: string, status: string, n: number | null) => ({
    id: v,
    flow_id: flow,
    status,
    version: n,
    trigger: null,
  });
  await mockBackend(page, {
    rpc: { my_permissions: ["panel.access", "flows.view", "flows.manage"] },
    tables: {
      flows: [
        { id: id("f1"), name: "Avans talebi", enabled: true },
        { id: id("f2"), name: "Zimmet sayımı", enabled: true },
      ],
      flow_versions: [
        version(id("a1"), id("f1"), "archived", 1),
        version(id("a2"), id("f1"), "published", 2),
        version(id("b1"), id("f2"), "draft", null),
      ],
      flow_runs: [
        { flow_version_id: id("a1"), status: "waiting", started_at: daysAgo(90) },
        { flow_version_id: id("a2"), status: "completed", started_at: daysAgo(2) },
        { flow_version_id: id("a2"), status: "completed", started_at: daysAgo(3) },
      ],
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/akislar");
  const row = page.getByRole("listitem").filter({ hasText: "Avans talebi" });
  await expect(row).toContainText(/Süren\s*1/);
  await expect(row).toContainText(/Son 30 gün\s*2/);

  await page.getByRole("button", { name: /Taslağı olan/ }).click();
  await expect(page).toHaveURL(/durum=taslak/);
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: /Taslağı olan/ }).click();

  await page.getByRole("button", { name: "Avans talebi akışını sil" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expect(page).toHaveURL(/akislar$/);
  await page.keyboard.press("Escape");

  await row.click({ position: { x: 400, y: 20 } });
  await expect(page).toHaveURL(new RegExp(`akislar/${id("f1")}$`));
});

test("the flow editor undoes, shows a dry run and saves after publishing", async ({ page }) => {
  const def = {
    start: "onay",
    form: { fields: [{ key: "tutar", label: "Tutar", type: "money", required: true }] },
    nodes: {
      onay: {
        type: "approval",
        approvers: [{ kind: "manager" }],
        quorum: "any",
        approved: "tamam",
        rejected: "ret",
      },
      tamam: { type: "end", outcome: "approved" },
      ret: { type: "end", outcome: "rejected" },
    },
  };
  await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "flows.view", "flows.manage"],
      check_flow_definition: null,
      publish_flow_version: 2,
      test_flow: {
        status: "completed",
        outcome: "approved",
        steps: [
          { node: "onay", type: "approval", output: {} },
          { node: "tamam", type: "end", output: { outcome: "approved" } },
        ],
      },
    },
    tables: {
      flows: [{ id: "f1", name: "Avans talebi", policy_id: null }],
      flow_versions: [
        {
          id: "v1",
          flow_id: "f1",
          status: "draft",
          version: null,
          definition: def,
          flows: { id: "f2", name: "Başka akış" },
        },
      ],
      employees: [{ id: "e1", first_name: "Elif", last_name: "Kaya", status: "active" }],
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/akislar/f1");
  const cards = page.locator(".react-flow__node");
  await expect(cards).toHaveCount(3);
  const add = async () => {
    await page.getByRole("button", { name: "Adım ekle" }).click();
    await page.getByRole("menuitem", { name: /Bir süre ya da tarihe/ }).click();
  };
  await add();
  await expect(cards).toHaveCount(4);
  await page.getByRole("button", { name: "Geri al" }).click();
  await expect(cards).toHaveCount(3);
  await page.getByRole("button", { name: "İleri al" }).click();
  await expect(cards).toHaveCount(4);
  await page.keyboard.press("Control+z");
  await expect(cards).toHaveCount(3);
  await add();
  await expect(cards).toHaveCount(4);
  await page.keyboard.press("Control+z");

  await cards.filter({ hasText: "Onaylandı" }).click();
  await page.getByRole("button", { name: "Akış ayarları" }).click();
  await expect(page.getByLabel("Akışın adı")).toBeVisible();

  await page.getByRole("button", { name: "Dene" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Dene" }).click();
  await page.getByRole("button", { name: "Tuvalde göster" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Deneme yolu" })).toBeVisible();
  await add();
  await expect(page.getByRole("status").filter({ hasText: "Deneme yolu" })).toHaveCount(0);
  await page.getByRole("button", { name: "Geri al" }).click();
  await expect(cards).toHaveCount(3);

  // The question in front keeps the keys: what is about to be published does not change under it.
  await add();
  await page.getByRole("button", { name: "Yayınla" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Vazgeç" }).focus();
  await page.keyboard.press("Control+z");
  await expect(cards).toHaveCount(4);
  await page.getByRole("alertdialog").getByRole("button", { name: "Vazgeç" }).click();
  // Publishing freezes the draft; the next change still has somewhere to be saved.
  await page.getByRole("button", { name: "Yayınla" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Yayınla" }).click();
  await expect(page.getByText("Akış yayınlandı (sürüm 2)")).toBeVisible();
  await add();
  const created = page.waitForRequest(
    (r) => r.method() === "POST" && r.url().includes("/rest/v1/flow_versions"),
  );
  await page.getByRole("button", { name: "Kaydet" }).click();
  await created;
  await expect(page.getByText("Taslak kaydedildi")).toBeVisible();
});

test("policy text is kept when a draft is opened and written before publishing", async ({
  page,
}) => {
  const version = (id: string, status: string, body: string) => ({
    id,
    status,
    version: status === "published" ? 1 : null,
    body,
    published_at: status === "published" ? "2026-12-10T09:00:00Z" : null,
    published_by: null,
    policy_parameters: [
      {
        id: `${id}-p`,
        code: "P-01",
        label: "Kıdem",
        topic: null,
        sentence: "En az {value} çalışmış olmalı.",
        help: null,
        type: "number",
        unit: "gün",
        options: null,
        option_labels: null,
        value: 90,
        sort: 1,
        policy_parameter_overrides: [],
      },
    ],
  });
  const policy = {
    id: "pol1",
    name: "Avans Yönetmeliği",
    template_key: null,
    employee_visible: true,
    require_ack: false,
    policy_versions: [version("v1", "published", "## Amaç\nAvans kuralları.")],
  };
  const calls = await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "policies.view", "policies.manage"],
      create_policy_draft: "v2",
      publish_policy_version: 2,
    },
    tables: { policies: [policy], policy_versions: [version("v1", "published", "Avans.")] },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/yonetmelikler");
  await page.getByRole("tab", { name: "Geçmiş" }).click();
  await expect(page.getByText("İlk yayın")).toBeVisible();

  // The draft appears after the page has loaded, as it does when the button is pressed.
  policy.policy_versions.push(version("v2", "draft", "## Amaç\nAvans kuralları."));
  await page.getByRole("button", { name: "Değişiklik yap" }).click();
  await page.getByRole("tab", { name: "Yönetmelik metni" }).click();
  const editor = page.getByRole("textbox", { name: "Yönetmelik metni" });
  await expect(editor).toContainText("Avans kuralları.");
  await page.waitForTimeout(1600);
  expect(calls["PATCH policy_versions"]).toBeUndefined();

  await editor.getByText("Avans kuralları.").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Yeni cümle: Ar-Ge & İK, www.ornek.com.tr");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("alt satır");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("1. Birinci");
  await page.getByRole("button", { name: "Taslağı yayınla" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Yayınla" }).click();
  await expect.poll(() => calls.publish_policy_version?.length).toBe(1);
  const written = (calls["PATCH policy_versions"]!.at(-1) as { body: string }).body;
  expect(written).toContain("Ar-Ge & İK, www.ornek.com.tr");
  expect(written).toContain("1. Birinci");
  expect(written).not.toMatch(/&amp;|&nbsp;|\]\(/);

  // The PDF and an old version's text.
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "İndir", exact: true }).click();
  expect((await download).suggestedFilename()).toContain(".pdf");
  await page.getByRole("tab", { name: "Geçmiş" }).click();
  await page.getByRole("button", { name: "Metni gör" }).click();
  await expect(page.getByRole("dialog")).toContainText("Avans.");
});

test("policy confirmations: only people who can be reminded are sent", async ({ page }) => {
  const person = (id: string, full_name: string, extra: Record<string, unknown> = {}) => ({
    employee_id: id,
    full_name,
    acked_at: null,
    department: "Üretim",
    job: "Operatör",
    reminded_at: null,
    has_account: true,
    ...extra,
  });
  const policy = {
    id: "pol1",
    name: "Avans Yönetmeliği",
    template_key: null,
    employee_visible: true,
    require_ack: true,
    ack_auto_remind: false,
    review_date: null,
    policy_versions: [
      {
        id: "v1",
        status: "published",
        version: 1,
        body: "Avans.",
        published_at: "2026-12-10T09:00:00Z",
        published_by: null,
        policy_parameters: [],
      },
    ],
  };
  const calls = await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "policies.view", "policies.manage"],
      policy_ack_report: [
        person("e1", "Ayşe Demir", { department: "Satış" }),
        person("e5", "Burak Şahin"),
        person("e2", "Mehmet Yıldız", { has_account: false }),
        person("e3", "Elif Kaya", { reminded_at: new Date().toISOString() }),
        person("e4", "Can Öztürk", { acked_at: "2026-12-11T08:00:00Z" }),
      ],
      remind_policy: 1,
    },
    tables: { policies: [policy] },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/yonetmelikler");
  await page.getByRole("tab", { name: "Çalışanlar" }).click();
  await expect(page.getByText("Hesabı yok")).toBeVisible();
  await page.getByRole("button", { name: /^Satış/ }).click();
  await page.getByRole("button", { name: "Bekleyenlere hatırlat" }).click();
  await expect(page.getByText("1 kişiye hatırlatma gönderildi")).toBeVisible();
  expect(calls.remind_policy).toEqual([{ p_policy_id: "pol1", p_employee_ids: ["e1"] }]);
  await page.getByRole("switch", { name: /Otomatik hatırlat/ }).click();
  await expect.poll(() => calls["PATCH policies"]).toEqual([{ ack_auto_remind: true }]);
  await page.getByRole("tab", { name: "Geçmiş" }).click();
  const date = page.getByLabel("Gözden geçirme tarihi");
  await date.fill("2027-06-10");
  // Straight to another tab: the field must not lose what was typed.
  await page.getByRole("tab", { name: /Kurallar/ }).click();
  await expect.poll(() => calls["PATCH policies"]?.at(-1)).toEqual({ review_date: "2027-06-10" });
});

test("the firm sets the frame of its PDFs and sees the real file", async ({ page }) => {
  const calls = await mockBackend(page, {
    rpc: { my_permissions: ["panel.access", "settings.edit"] },
    tables: {
      tenant_document_styles: [],
      tenant_profiles: [
        {
          logo_path: null,
          legal_name: "Örnek Tekstil Sanayi ve Dış Ticaret Anonim Şirketi Bursa Şubesi",
          address: "Organize Sanayi Bölgesi 4. Cadde No: 12",
          district: "Nilüfer",
          province: "Bursa",
          phone: "+902240000000",
          email: "info@ornektekstil.test",
          tax_office: "Uludağ",
          tax_no: "0000000000",
        },
      ],
    },
  });
  await page.route(/rest\/v1\/tenant_document_styles/, (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    calls["style"] = [route.request().postDataJSON()];
    return route.fulfill({
      json: [{ tenant_id: "t" }],
      headers: { "access-control-allow-origin": "*" },
    });
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/belge-tasarimi");
  const sheet = page.locator('iframe[title="PDF önizlemesi"]');
  await expect(sheet).toHaveAttribute("src", /^blob:/);
  await page.getByLabel("Alt yazı (en çok 3 satır)").fill("{firma} İK\nİkinci satır\nÜçüncü satır");
  await page.getByRole("switch", { name: "Gizlilik notu" }).click();
  await page.getByRole("switch", { name: "İmza alanları" }).click();
  // The file itself, to look at.
  await page.waitForTimeout(1500);
  const bytes = await page.evaluate(async () => {
    const src = document.querySelector("iframe")!.src.split("#")[0]!;
    return [...new Uint8Array(await (await fetch(src)).arrayBuffer())];
  });
  writeFileSync("test-results/belge.pdf", Buffer.from(bytes));
  await page.getByRole("tab", { name: "Genişliğe sığdır" }).click();
  await expect(sheet).toHaveAttribute("src", /view=FitH/);
  await page.getByRole("button", { name: "Ayarları gizle" }).click();
  await expect(page.getByLabel("Üst yazı")).toBeHidden();
  await page.screenshot({ path: "test-results/belge-genis.png" });
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.getByRole("tab", { name: "Tam sayfa" }).click();
  await page.getByRole("button", { name: "Ayarları göster" }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: "test-results/belge-1920.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/belge-390.png", fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect(page.getByText("Kaydedildi")).toBeVisible();
  expect(calls["style"]).toEqual([
    expect.objectContaining({ confidential: true, signatures: true }),
  ]);
});

test("a message is sent, the requester reminds, a draft is kept and rules show", async ({
  page,
}) => {
  const calls = await mockBackend(page, {
    rpc: {
      my_requests: [
        {
          id: "00000000-0000-4000-a000-0000000000d1",
          flow_name: "Yıllık izin",
          status: "waiting",
          outcome: null,
          started_at: "2026-12-24T09:00:00Z",
          ended_at: null,
          can_withdraw: false,
        },
      ],
      request_flows: [
        {
          flow_id: "f1",
          name: "Yıllık izin",
          form: { fields: [{ key: "aciklama", label: "Açıklama", type: "text", required: true }] },
          defaults: {},
        },
      ],
      my_exceptions: [],
      request_detail: { ...DETAIL, decider: null, can_remind: true },
      request_timeline: TIMELINE,
      request_messages: [
        {
          id: "m1",
          author_name: "Elif Kaya",
          mine: false,
          body: "Tarih kesin mi?",
          created_at: "2026-12-24T10:00:00Z",
        },
      ],
      remind_request: 1,
      check_request: {
        rules: [{ label: "Kalan izin yeterli", ok: false }],
        approvers: ["Elif Kaya"],
      },
    },
    tables: {
      request_drafts: [
        {
          id: "00000000-0000-4000-a000-0000000000e1",
          flow_id: "f1",
          input: { aciklama: "Yarım kalan" },
          updated_at: "2026-12-23T09:00:00Z",
        },
      ],
      employees: [{ id: "00000000-0000-4000-a000-0000000000f1" }],
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/talepler");
  await expect(page.getByText("Tarih kesin mi?")).toBeVisible();
  await page.getByRole("textbox", { name: "Mesajınız" }).fill("Evet, kesin.");
  await page.getByRole("button", { name: "Gönder" }).click();
  await expect.poll(() => calls["send_request_message"]?.length).toBe(1);
  await page.getByRole("button", { name: "Hatırlat" }).click();
  await expect(page.getByText("Hatırlatma gönderildi")).toBeVisible();
  await page.getByRole("button", { name: "Devam et" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Açıklama")).toHaveValue("Yarım kalan");
  await expect(dialog.getByText("İlk onay: Elif Kaya")).toBeVisible();
  await dialog.getByLabel("Açıklama").fill("Tamamlandı");
  await expect(dialog.getByText("Taslak kaydedildi")).toBeVisible();
  expect(calls["PATCH request_drafts"]?.at(-1)).toMatchObject({
    input: { aciklama: "Tamamlandı" },
  });
  await dialog.getByRole("button", { name: "Gönder" }).click();
  await expect.poll(() => calls["DELETE request_drafts"]?.length).toBe(1);
});

test("an approver hands over to the deputy while away", async ({ page }) => {
  const calls = await mockBackend(page, {
    rpc: {
      my_approvals: [],
      my_tasks: [],
      iban_requests: [],
      my_delegation: { deputy: "Can Öztürk", on: false },
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/onaylar");
  await page.getByRole("switch", { name: "İzindeyim, Can Öztürk kişisine devret" }).click();
  await expect.poll(() => calls["set_delegation"]?.[0]).toMatchObject({ p_on: true });
});

test("an announcement is published with a file and a link, and the link opens the form", async ({
  page,
}) => {
  const draft = "00000000-0000-4000-a000-0000000000a1";
  const row = {
    id: draft,
    title: "Yılbaşında yarım gün çalışılacak",
    published_at: "2026-12-24T09:00:00Z",
    created_at: "2026-12-24T09:00:00Z",
    require_ack: false,
    kind: "general",
    read_at: null,
    acked_at: null,
    pinned: true,
    status: "published",
    audience: "all",
    recipients: 3,
    read: 0,
    acked: 0,
    publish_at: null,
    last_reminded_at: null,
    auto_remind: false,
  };
  const link = { kind: "request", id: "f1", title: "Yıllık izin" };
  const calls = await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "announcements.manage"],
      my_features: ["flows", "announcements"],
      my_announcements: [row],
      list_announcements: [row],
      open_announcement: [{ ...row, body: "Mesai 13:00'te biter." }],
      announcement_details: {
        audience: "all",
        signed: "none",
        publisher: null,
        files: [],
        links: [link],
      },
      announcement_report: [],
      announcement_link_options: [link],
      announcement_reach: 3,
      celebrations: [],
      save_announcement: draft,
      request_flows: [
        {
          flow_id: "f1",
          name: "Yıllık izin",
          form: { fields: [{ key: "aciklama", label: "Açıklama", type: "text" }] },
          defaults: {},
        },
      ],
      my_requests: [],
      my_exceptions: [],
    },
  });
  // The first upload fails; saving again retries it under the same draft.
  const uploads: string[] = [];
  await page.route(/storage\/v1\/object\/announcement-files\//, (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    uploads.push(new URL(route.request().url()).pathname);
    return route.fulfill({
      status: uploads.length === 1 ? 500 : 200,
      json: uploads.length === 1 ? { message: "hata" } : { Key: "k" },
      headers: { "access-control-allow-origin": "*" },
    });
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/duyurular");
  await page.getByRole("button", { name: "Yeni duyuru" }).click();
  await page.getByRole("textbox", { name: "Başlık" }).fill(row.title);
  await page.locator("[contenteditable=true]").fill("Mesai 13:00'te biter.");
  await page.locator("input[type=file]").setInputFiles({
    name: "Nöbet listesi.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%%EOF"),
  });
  await page.getByRole("button", { name: "Kayıt ekle" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Yıllık izin/ })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Tamam" }).click();
  await page.getByRole("switch", { name: /Başa sabitle/ }).click();
  await page.getByRole("button", { name: "Yayınla" }).click();
  await expect(page.getByText("Taslak kaydedildi ama bir dosya yüklenemedi")).toBeVisible();
  await page.getByRole("button", { name: "Yayınla" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Yayınla" }).click();
  await expect.poll(() => calls["publish_announcement"]).toEqual([{ p_id: draft }]);
  expect(uploads).toHaveLength(2);
  expect(calls["save_announcement"]).toMatchObject([{ p_id: null }, { p_id: draft }]);
  expect(calls["set_announcement_extras"]).toMatchObject([
    {
      p_id: draft,
      p_signed: "person",
      p_files: [{ name: "Nöbet listesi.pdf" }],
      p_links: [{ kind: "request", id: "f1" }],
    },
  ]);
  expect(calls["pin_announcement"]).toEqual([{ p_id: draft, p_pinned: true }]);

  await page.getByRole("tab", { name: /Bana gelen/ }).click();
  await page.getByRole("button", { name: /Yılbaşında/ }).click();
  await page.getByRole("button", { name: /Yıllık izin/ }).click();
  await expect(page.getByRole("dialog").getByLabel("Açıklama")).toBeVisible();
});

test("a survey is opened, answered and its result handed to the announcement editor", async ({
  page,
}) => {
  const questions = [
    { id: "q1", kind: "enps", text: "Bu işyerini bir tanıdığınıza ne kadar tavsiye edersiniz?" },
  ];
  const survey = {
    id: "s1",
    title: "Aralık nabız anketi",
    status: "closed",
    opened_on: "2026-12-01",
    closed_on: "2026-12-10",
    asked: 42,
    summary: { responses: 30, promoters: 14, passives: 10, detractors: 6 },
    questions,
    audience: "all",
    targets: [],
    repeat: "once",
    days: 7,
    closes_on: null,
    remind: true,
    reminded_at: null,
    actions: [],
  };
  const calls = await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "surveys.manage", "announcements.manage"],
      my_features: ["survey", "announcements"],
      survey_list: [survey],
      my_survey_forms: [{ id: "o1", title: "Yıl sonu anketi", closes_on: null, questions }],
      survey_audience: { all: 42, departments: [], locations: [] },
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/anketler");

  await page.getByRole("button", { name: "Yeni anket" }).click();
  await page.getByRole("button", { name: /Nabız anketi/ }).click();
  await page.getByRole("button", { name: "Anketi aç" }).click();
  await expect.poll(() => calls.save_survey?.length).toBe(1);
  expect(calls.save_survey![0]).toMatchObject({
    p_survey: { action: "open", repeat: "monthly", days: 7 },
  });

  await page.getByRole("tab", { name: /Bana gelen/ }).click();
  await page.locator("label").filter({ hasText: /^10$/ }).click();
  await page.getByRole("button", { name: "Gönder" }).click();
  await expect.poll(() => calls.answer_survey_form?.length).toBe(1);
  expect(calls.answer_survey_form![0]).toMatchObject({ p_answers: { q1: "10" } });

  await page.getByRole("tab", { name: /Anket yönetimi/ }).click();
  await page.getByRole("button", { name: "Sonucu duyur" }).click();
  await expect(page).toHaveURL(/duyurular/);
  await expect(page.locator('input[value^="Anket sonucu"]')).toBeVisible();
  // The handed-over text is used once.
  await page.reload();
  await expect(page.locator('input[value^="Anket sonucu"]')).toHaveCount(0);
});

test("documents: the reader confirms, a manager pages the unconfirmed and reminds them", async ({
  page,
}) => {
  const base = {
    category: "El kitabı",
    description: null,
    requires_ack: true,
    valid_until: null,
    version: 2,
    file_path: "t/a.pdf",
    file_name: "a.pdf",
    updated_at: "2027-01-02T09:00:00Z",
  };
  const mine = {
    ...base,
    id: "d1",
    title: "Çalışan el kitabı",
    acked_at: null as string | null,
    note: "Servis saatleri",
  };
  await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "documents.manage"],
      my_features: ["documents"],
      my_documents: [mine],
      list_documents: [
        {
          ...base,
          id: "d1",
          title: "Çalışan el kitabı",
          status: "active",
          acked: 0,
          people: 14,
          audience: "all",
          target_ids: [],
          source_path: null,
        },
      ],
      document_stats: [{ added: 1, acked: 0, expected: 14, acked_before: 2, expected_before: 14 }],
      document_report: Array.from({ length: 14 }, (_, i) => ({
        employee_id: `e${i}`,
        full_name: `Çalışan ${String(i + 1).padStart(2, "0")}`,
        acked_at: null,
        department: "Depo",
      })),
      document_versions_of: [],
      ack_document: null,
      remind_document: 14,
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/evrak");

  await expect(page.getByText("Bu sürümde değişen: Servis saatleri")).toBeVisible();
  mine.acked_at = "2027-01-03T09:00:00Z";
  await page.getByRole("button", { name: "Okudum, onayladım" }).click();
  await expect(page.getByText("Okuduğunuz kaydedildi")).toBeVisible();
  // The last confirmation must not move the reader to the other tab.
  await expect(page.getByText("Bu sürümü onayladınız.")).toBeVisible();

  await page.getByRole("tab", { name: "Evrak yönetimi" }).click();
  await expect(page.getByRole("heading", { name: "Onaylamayanlar (14)" })).toBeVisible();
  await expect(page.getByText("Çalışan 12")).toBeVisible();
  await expect(page.getByText("Çalışan 13")).toHaveCount(0);
  await page.getByRole("button", { name: "Sonraki sayfa" }).click();
  await expect(page.getByText("Çalışan 13")).toBeVisible();
  await page.getByRole("button", { name: "Hatırlat" }).click();
  await expect(page.getByText("14 kişiye hatırlatma gönderildi")).toBeVisible();

  await page.getByRole("combobox", { name: "Süz" }).click();
  await page.getByRole("option", { name: "Arşivde" }).click();
  await expect(page.getByText("Eşleşen evrak yok")).toBeVisible();
});

test("an old saved report opens from its link with its department", async ({ page }) => {
  await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "employees.view"],
      my_features: ["flows", "reports"],
      employee_report: [
        ["1001", "Zeynep Şahin", "Satış"],
        ["1002", "Burak Çelik", "Üretim"],
      ].map(([employee_no, full_name, department]) => ({ employee_no, full_name, department })),
    },
    tables: {
      saved_reports: [
        {
          id: "s1",
          report: "personel",
          name: "Satış ekibi",
          department: "Satış",
          person: "",
          period: null,
          from_on: null,
          to_on: null,
          schedule: null,
          owner_id: "00000000-0000-4000-a000-000000000001",
          shared: false,
          view: {},
        },
      ],
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/raporlar?kayit=s1");
  await expect(page.getByRole("cell", { name: "Zeynep Şahin" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Burak Çelik" })).toBeHidden();
  await expect(page.getByText("Bölüm: Satış")).toBeVisible();
});

test("a new report opens from the list and is logged when downloaded", async ({ page }) => {
  const calls = await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "employees.view"],
      my_features: ["flows", "reports"],
      headcount_report: [
        { id: "a", department: "Satış", position_name: "Uzman", location: "Merkez", people: 3 },
      ],
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/raporlar");
  await page.getByRole("button", { name: "Kadro dağılımı" }).click();
  await expect(page.getByRole("cell", { name: "Uzman" })).toBeVisible();
  await page.getByRole("button", { name: "İndir", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "CSV" }).click();
  await download;
  expect(calls["log_report_export"]).toEqual([
    expect.objectContaining({ p_report: "kadro", p_format: "csv" }),
  ]);
});

test("the approval, communication and compliance reports open under their own keys", async ({
  page,
}) => {
  const person = { id: "a", employee_id: "e1", employee_no: "1001", full_name: "Zeynep Şahin" };
  await mockBackend(page, {
    rpc: {
      my_permissions: [
        "panel.access",
        "flows.view",
        "checklists.manage",
        "announcements.manage",
        "surveys.manage",
        "policies.manage",
        "employees.training.view",
        "performance.manage",
        "employees.discipline.view",
      ],
      my_features: [
        "flows",
        "reports",
        "hr_checklists",
        "announcements",
        "survey",
        "training",
        "performance",
        "hr_discipline",
      ],
      request_report: [{ ...person, flow_name: "Yıllık izin", state: "approved" }],
      approval_time_report: [{ ...person, flow_name: "Yıllık izin", state: "approved", hours: 3 }],
      checklist_task_report: [{ ...person, title: "Kart teslimi", state: "overdue" }],
      announcement_read_report: [{ ...person, title: "Yangın tatbikatı", state: "unread" }],
      survey_participation_report: [{ id: "s", title: "Nabız", asked: 7, answered: 5, rate: 71 }],
      policy_ack_overview: [{ ...person, title: "KVKK", version: 1, state: "waiting" }],
      training_record_report: [{ ...person, training: "İş güvenliği", validity: "valid" }],
      performance_report: [{ ...person, period: "2026 yıl sonu", stage: "shared", score: 4 }],
      discipline_report: [{ ...person, stage: "recorded", kind: "written_warning" }],
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/raporlar");
  for (const [group, title, cell] of [
    ["Onay ve süreçler", "Tüm talepler", "Yıllık izin"],
    ["", "Onay süreleri", "Yıllık izin"],
    ["", "Süreç görevleri", "Kart teslimi"],
    ["İletişim ve evrak", "Duyuru okunma", "Yangın tatbikatı"],
    ["", "Anket katılımı", "Bölüm ayrımı yok"],
    ["", "Yönetmelik onayları", "KVKK"],
    ["Gelişim ve uyum", "Eğitim kayıtları", "İş güvenliği"],
    ["", "Performans değerlendirme", "2026 yıl sonu"],
    ["", "Disiplin kayıtları", "Elle kayıt"],
  ] as const) {
    if (group) await page.getByText(group, { exact: true }).click();
    await page.getByRole("button", { name: title, exact: true }).click();
    await expect(page.getByRole("cell", { name: cell }).first()).toBeVisible();
  }
});

test("asking for a defence uploads the notice and sends it with the step", async ({ page }) => {
  const calls = await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "employees.discipline.view", "employees.discipline.edit"],
      my_features: ["hr_discipline"],
      discipline_cases: [
        {
          id: "c1",
          employee_id: "e1",
          case_no: 7,
          name: "Zeynep Şahin",
          position_name: "Operatör",
          status: "open",
          incident_on: "2026-12-18",
          has_account: true,
        },
      ],
      discipline_case_text: { incident: "Koruyucu gözlük takılmadı.", files: [] },
    },
  });
  const uploads: string[] = [];
  await page.route("http://supabase.test/storage/v1/object/discipline/**", (route) => {
    if (route.request().method() === "POST") uploads.push(route.request().url());
    return route.fulfill({
      json: { Key: "x" },
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "*",
      },
    });
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/disiplin");
  await page.getByRole("button", { name: "Savunma iste", exact: true }).click();
  await page.getByLabel("Savunma son günü").fill("2099-01-15");
  await page.getByRole("button", { name: "Savunma iste", exact: true }).click();
  await expect(page.getByText("Kaydedildi")).toBeVisible();
  expect(uploads).toHaveLength(1);
  const sent = calls.discipline_case_step![0] as { p_step: string; p_values: { files: string[] } };
  expect(sent.p_step).toBe("request");
  expect(uploads[0]).toContain(sent.p_values.files[0]!);
});

test("performance: people without goals are asked about before reviews start", async ({ page }) => {
  const calls = await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "performance.manage"],
      my_features: ["performance"],
      perf_periods: [
        {
          id: "p1",
          name: "2027 ilk yarı",
          stage: "goals",
          goal_weight: 60,
          goals_due: null,
          review_due: null,
          calibration_due: null,
          use_peers: true,
          use_calibration: true,
        },
      ],
      perf_people: [
        { employee_id: "e1", full_name: "Deniz Acar", role: "hr", done: false, score: null },
      ],
      perf_overview: [{ employee_id: "e1", full_name: "Deniz Acar", goals: 0, exempt: false }],
      perf_view: {
        goals: [],
        competencies: [],
        peer_ids: [],
        history: [],
        exempt: false,
        score: null,
      },
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/performans");
  await page.getByRole("button", { name: "Değerlendirmeyi başlat" }).click();
  await expect(page.getByText("1 kişinin hedefi yok", { exact: false })).toBeVisible();
  await page.getByRole("checkbox", { name: /Deniz Acar/ }).check();
  await page.getByRole("button", { name: "Devam et" }).click();
  await expect.poll(() => calls.perf_advance?.length).toBe(1);
  expect(calls.perf_exempt![0]).toMatchObject({ p_employee_id: "e1", p_exempt: true });
  expect(calls.perf_advance![0]).toMatchObject({ p_accept_missing: true });
});

const perfPeriod = {
  id: "p1",
  name: "2027 ilk yarı",
  stage: "review",
  goal_weight: 60,
  goals_due: null,
  review_due: null,
  calibration_due: null,
  use_peers: true,
  use_calibration: true,
};
const perfRow = {
  employee_id: "e1",
  full_name: "Deniz Acar",
  job: "Operatör",
  team: "Üretim",
  manager_id: "e2",
  manager_name: "Ahmet Demir",
  goals: 1,
  exempt: false,
  self_done: true,
  self_score: 4,
  manager_done: true,
  manager_score: 3,
  peers_total: 0,
  peers_done: 0,
  peer_score: null,
  raw_score: 3,
  calibrated_score: null,
  calibration_reason: null,
  stale: false,
  acknowledged_on: null,
  planned: false,
};
const perfView = {
  goals: [{ id: "g1", title: "Fire oranını azaltmak", weight: 100 }],
  competencies: [{ id: "c1", name: "İletişim", weight: 100 }],
  mine: null,
  self: null,
  manager: null,
  peers: null,
  peer_ids: [],
  history: [],
  exempt: false,
  score: null,
};

for (const [name, period, check] of [
  [
    "with 360 off says nothing about colleagues",
    { ...perfPeriod, stage: "calibration", use_peers: false },
    async (page: Page) => {
      await expect(page.getByRole("button", { name: "Sonuçları paylaş" })).toBeVisible();
      await expect(page.getByRole("button", { name: /Görüş verenleri seç/ })).toHaveCount(0);
      await page.getByRole("tab", { name: "Kalibrasyon tablosu" }).click();
      await expect(page.getByRole("cell", { name: /Deniz Acar/ }).first()).toBeVisible();
      await expect(page.getByText("Görüş yetersiz", { exact: false })).toHaveCount(0);
      await expect(page.getByText(/Arkadaş/)).toHaveCount(0);
      await expect(page.getByRole("button", { name: /Görüş verenleri seç/ })).toHaveCount(0);
    },
  ],
  [
    "without calibration warns that reviews are shared for good",
    { ...perfPeriod, use_calibration: false },
    async (page: Page) => {
      await expect(page.getByRole("button", { name: "Kalibrasyona geç" })).toHaveCount(0);
      await page.getByRole("button", { name: "Sonuçları paylaş" }).click();
      await expect(page.getByRole("alertdialog")).toContainText("geri alınamaz");
    },
  ],
] as const) {
  test(`performance: a period ${name}`, async ({ page }) => {
    await mockBackend(page, {
      rpc: {
        my_permissions: ["panel.access", "performance.manage"],
        my_features: ["performance"],
        perf_periods: [period],
        perf_people: [
          { employee_id: "e1", full_name: "Deniz Acar", role: "hr", done: true, score: 3 },
        ],
        perf_overview: [perfRow],
        perf_view: perfView,
      },
    });
    await signIn(page);
    await page.goto("/ornek-tekstil/performans");
    await check(page);
  });
}

test("performance: a manager without rights reviews, and resends after goals changed", async ({
  page,
}) => {
  const calls = await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access"],
      my_features: ["performance"],
      perf_periods: [perfPeriod],
      perf_people: [
        { employee_id: "e1", full_name: "Deniz Acar", role: "manager", done: false, score: null },
      ],
      // A goal that was deleted after the review was sent is still in the old scores.
      perf_view: { ...perfView, mine: { scores: { g1: 3, gone: 5 }, comment: null } },
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/performans");
  await page.getByRole("button", { name: "İletişim: 4" }).click();
  for (const hidden of ["Yeni dönem", "Aşamayı geri al", "Kalibrasyona geç"])
    await expect(page.getByRole("button", { name: hidden })).toHaveCount(0);
  await page.getByRole("button", { name: "Değerlendirmeyi güncelle" }).click();
  await expect.poll(() => calls.perf_submit?.length).toBe(1);
  expect(calls.perf_submit![0]).toMatchObject({ p_kind: "manager" });
  expect((calls.perf_submit![0] as { p_scores: object }).p_scores).toEqual({ g1: 3, c1: 4 });
  expect(calls.perf_overview).toBeUndefined();
});

test("reports filter the table and log every download", async ({ page }) => {
  const calls = await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "employees.view", "employees.leave.view"],
      my_features: ["flows", "leave", "reports"],
      leave_report: [
        ["1001", "Zeynep Şahin", "Satış", 14, -2],
        ["1002", "Burak Çelik", "Üretim", 20, 8],
        ["1003", "Selin Arslan", "Üretim", 26, 11],
      ].map(([employee_no, full_name, department, accrued, balance]) => ({
        employee_no,
        full_name,
        department,
        hire_date: "2024-03-01",
        accrued,
        adjusted: 0,
        used: 4,
        balance,
        next_accrual_on: "2027-03-01",
      })),
      report_export_list: [],
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/raporlar");
  await page.getByText("İzin ve devam").click();
  await page.getByRole("button", { name: "Yıllık izin bakiyeleri" }).click();
  await expect(page.getByRole("cell", { name: "Zeynep Şahin" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "1001" })).toBeVisible();

  await page.getByRole("button", { name: "Filtrele" }).click();
  await page.getByLabel("Bölüm", { exact: true }).click();
  await page.getByRole("checkbox", { name: "Üretim" }).check();
  await expect(page.getByRole("cell", { name: "Zeynep Şahin" })).toBeHidden();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "İndir" }).click();
  const file = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "CSV" }).click();
  expect((await file).suggestedFilename()).toMatch(/^izin-bakiyeleri-.*\.csv$/);
  expect(calls["log_report_export"]).toEqual([
    expect.objectContaining({ p_report: "izin", p_format: "csv", p_rows: 2 }),
  ]);
});

const CHAT_ME = "00000000-0000-4000-a000-000000000001";
const CHAT_MERT = "00000000-0000-4000-a000-0000000000e1";
const chatMember = (user_id: string, name: string, manager: boolean) => ({
  user_id,
  name,
  avatar_path: null,
  manager,
  detail: "Muhasebe Uzmanı",
  active: true,
  last_read_at: "2026-12-27T09:00:00Z",
});
const CHAT_GROUP = {
  id: "00000000-0000-4000-a000-0000000000f1",
  title: "Ocak bordrosu",
  direct: false,
  last_message_at: "2026-12-27T09:00:00Z",
  last: null,
  unread: 0,
  muted: false,
  manageable: true,
  members: [chatMember(CHAT_ME, "Elif Kaya", true), chatMember(CHAT_MERT, "Mert Aksoy", false)],
  about: "Puantaj ve ödeme hazırlığı",
  photo_path: null,
  send_admins_only: false,
  info_admins_only: true,
  add_admins_only: true,
};

test("chat mentions by id and manages a group", async ({ page }) => {
  const calls = await mockBackend(page, {
    rpc: {
      my_features: ["chat"],
      chat_list: [CHAT_GROUP],
      chat_messages_of: [],
      chat_reactions_of: [],
    },
  });
  await signIn(page);
  await page.goto(`/ornek-tekstil/sohbet/${CHAT_GROUP.id}`);

  const box = page.getByRole("textbox", { name: "Mesaj", exact: true });
  await box.pressSequentially("Merhaba @me");
  await expect(page.getByRole("option", { name: /Mert Aksoy/ })).toBeVisible();
  await box.press("Enter");
  await expect(box).toHaveValue("Merhaba @Mert Aksoy ");
  expect(calls["chat_send"]).toBeUndefined();
  await box.press("Enter");
  await expect.poll(() => calls["chat_send"]?.length).toBe(1);
  expect(calls["chat_send"]![0]).toMatchObject({ p_mentions: [CHAT_MERT] });

  await page.getByRole("button", { name: "Grup bilgisi" }).click();
  await page.getByRole("button", { name: "Mert Aksoy: yönetici yap" }).click();
  await expect
    .poll(() => calls["chat_set_admin"])
    .toEqual([{ p_conversation_id: CHAT_GROUP.id, p_user_id: CHAT_MERT, p_admin: true }]);
  await page.getByRole("switch", { name: "Yalnızca yöneticiler yazsın" }).click();
  await expect
    .poll(() => calls["chat_set_rules"])
    .toEqual([{ p_conversation_id: CHAT_GROUP.id, p_send_admins: true }]);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Bildirim sesi" }).click();
  await page.getByRole("button", { name: "Damla" }).click();
  expect(await page.evaluate(() => localStorage.getItem("motivera-chat-sound"))).toContain("damla");
});

const CHAT_DIRECT = {
  ...CHAT_GROUP,
  id: "00000000-0000-4000-a000-0000000000f2",
  title: null,
  direct: true,
  manageable: false,
  unread: 2,
  about: null,
};

test("chat filters its list and shows who is away", async ({ page }) => {
  await mockBackend(page, {
    rpc: {
      my_features: ["chat", "leave"],
      chat_list: [CHAT_DIRECT, CHAT_GROUP],
      chat_messages_of: [],
      chat_reactions_of: [],
      chat_leave: [{ user_id: CHAT_MERT, back_on: "2027-01-04" }],
      chat_mentions: [
        {
          id: "00000000-0000-4000-a000-0000000000b1",
          conversation_id: CHAT_GROUP.id,
          author_name: "Mert Aksoy",
          body: "@Elif Kaya puantaj hazır",
          created_at: "2026-12-27T09:00:00Z",
        },
      ],
    },
  });
  await signIn(page);
  await page.goto(`/ornek-tekstil/sohbet/${CHAT_DIRECT.id}`);
  await expect(page.getByRole("heading", { name: "Mert Aksoy" })).toBeVisible();
  await expect(page.getByText("İzinde · dönüş 4 Ocak").first()).toBeVisible();

  const list = page.getByRole("navigation", { name: "Sohbetler" });
  const filter = page.getByRole("combobox", { name: "Sohbetleri süz" });
  const pick = async (name: string) => {
    await filter.click();
    await page.getByRole("option", { name }).click();
  };
  await pick("Gruplar");
  await expect(list.getByRole("link")).toHaveCount(1);
  await expect(list.getByRole("link", { name: /Ocak bordrosu/ })).toBeVisible();
  // The open conversation stays although the group has nothing unread.
  await pick("Okunmayanlar");
  await expect(list.getByRole("link")).toHaveCount(1);
  await expect(list.getByRole("link", { name: /Mert Aksoy/ })).toBeVisible();
  await pick("Bahsetmeler");
  await expect(list.getByRole("link", { name: /puantaj hazır/ })).toBeVisible();
  await page.screenshot({ path: "test-results/chat-1280.png" });
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto("/ornek-tekstil/sohbet");
  await filter.click();
  await page.screenshot({ path: "test-results/chat-375.png" });
});

test("chat settings are one dialog for the firm's editor", async ({ page }) => {
  const calls = await mockBackend(page, {
    rpc: {
      my_features: ["chat", "leave"],
      my_permissions: ["panel.access", "settings.edit"],
      chat_list: [CHAT_GROUP],
    },
    tables: {
      tenants: [
        {
          slug: "ornek-tekstil",
          name: "Örnek Tekstil A.Ş.",
          status: "active",
          owner_user_id: CHAT_ME,
          trial_ends_at: null,
          chat_retention_months: null,
          chat_leave_status: false,
        },
      ],
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/sohbet");
  await page.getByRole("button", { name: "Sohbet ayarları" }).click();
  await expect(page.getByText("çevrimiçi görür")).toBeVisible();
  await expect(page.getByText("“İzinde” ibaresini")).toHaveCount(0);
  await page.getByRole("switch", { name: "Sohbette izin durumunu göster" }).click();
  await expect.poll(() => calls["PATCH tenants"]).toEqual([{ chat_leave_status: true }]);
  await expect(page.getByText("“İzinde” ibaresini")).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/chat-settings.png" });
  await page.keyboard.press("Escape");
  const filter = page.getByRole("combobox", { name: "Sohbetleri süz" });
  await filter.click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/chat-filter-1280.png" });
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 375, height: 700 });
  await filter.click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/chat-filter-375.png" });
});

test("chat pins, saves, forwards and asks for a confirmation", async ({ page }) => {
  const message = {
    id: "00000000-0000-4000-a000-0000000000a1",
    conversation_id: CHAT_GROUP.id,
    author_id: CHAT_MERT,
    author_name: "Mert Aksoy",
    body: "Puantajı cuma 17:00'ye kadar kontrol edin.",
    reply: null,
    files: [],
    edited: false,
    deleted: false,
    created_at: "2026-12-27T09:00:00.000000+00:00",
    event: null,
    subject_name: null,
  };
  const calls = await mockBackend(page, {
    rpc: {
      my_features: ["chat"],
      my_permissions: ["panel.access"],
      chat_list: [CHAT_GROUP],
      chat_messages_of: [message],
      chat_marks_of: [
        {
          message_id: message.id,
          important: true,
          forwarded: false,
          pinned: true,
          saved: false,
          acked: false,
          ack_count: 1,
          ack_total: 3,
          ack_users: [CHAT_ME],
        },
      ],
      chat_pins: [{ id: message.id, author_name: "Mert Aksoy", body: message.body }],
      chat_saved: [message],
    },
  });
  await signIn(page);
  await page.goto(`/ornek-tekstil/sohbet/${CHAT_GROUP.id}`);
  const chat = page.getByRole("region", { name: "Ocak bordrosu" });
  await expect(chat.getByText("1 / 3 kişi onayladı")).toBeVisible();
  await expect(chat.getByText("Sabitlenen mesaj")).toBeAttached();
  await page.screenshot({ path: "test-results/chat-pins-1280.png" });
  await chat.getByRole("button", { name: "Okudum" }).click();
  await expect.poll(() => calls.chat_ack).toEqual([{ p_message_id: message.id }]);

  const menu = () => chat.getByRole("button", { name: /seçenekler/ }).click();
  await menu();
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/chat-menu.png" });
  await page.getByRole("menuitem", { name: "Kaydet", exact: true }).click();
  await expect.poll(() => calls.chat_save).toEqual([{ p_message_id: message.id, p_on: true }]);
  await menu();
  await page.getByRole("menuitem", { name: "Sabiti kaldır" }).click();
  await expect.poll(() => calls.chat_pin).toEqual([{ p_message_id: message.id, p_on: false }]);
  await menu();
  await page.getByRole("menuitem", { name: "İlet" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ocak bordrosu" }).click();
  await expect
    .poll(() => calls.chat_send?.[0])
    .toMatchObject({ p_body: message.body, p_forwarded: true, p_mentions: [] });

  await chat.getByRole("button", { name: "Önemli: okuyanlardan onay iste" }).click();
  await chat.getByRole("textbox", { name: "Mesaj" }).fill("Herkes onaylasın.");
  await chat.getByRole("button", { name: "Gönder", exact: true }).click();
  await expect.poll(() => calls.chat_send?.[1]).toMatchObject({ p_important: true });

  await page.getByRole("combobox", { name: "Sohbetleri süz" }).click();
  await page.getByRole("option", { name: "Kaydettiklerim" }).click();
  await expect(page.getByRole("navigation", { name: "Sohbetler" }).getByRole("link")).toContainText(
    "Puantajı",
  );
  await page.setViewportSize({ width: 375, height: 700 });
  await page.screenshot({ path: "test-results/chat-pins-375.png" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await page.screenshot({ path: "test-results/chat-pins-375-dark.png" });
});

test("a full chat keeps the confirmation button on screen", async ({ page }) => {
  const message = (n: number, author: string, name: string) => ({
    id: `00000000-0000-4000-a000-000000000b${String(n).padStart(2, "0")}`,
    conversation_id: CHAT_GROUP.id,
    author_id: author,
    author_name: name,
    body: n === 30 ? "Fuar nöbet listesini onaylayın." : `Puantaj notu ${n}`,
    reply: null,
    files: [],
    edited: false,
    deleted: false,
    created_at: `2026-12-27T09:${String(n).padStart(2, "0")}:00.000000+00:00`,
    event: null,
    subject_name: null,
  });
  const all = Array.from({ length: 30 }, (_, i) =>
    i === 27 || i === 28
      ? message(i + 1, CHAT_ME, "Elif Kaya")
      : message(i + 1, CHAT_MERT, "Mert Aksoy"),
  );
  const mark = (id: string, more: object) => ({
    message_id: id,
    important: false,
    forwarded: false,
    pinned: false,
    saved: false,
    acked: false,
    ack_count: null,
    ack_total: null,
    ack_users: null,
    ...more,
  });
  await mockBackend(page, {
    rpc: {
      my_features: ["chat"],
      my_permissions: ["panel.access"],
      chat_list: [CHAT_GROUP],
      // Newest first, as the database sends them.
      chat_messages_of: [...all].reverse(),
      chat_marks_of: [
        mark(all[27]!.id, { forwarded: true, saved: true }),
        mark(all[28]!.id, {
          important: true,
          ack_count: 1,
          ack_total: 1,
          ack_users: [CHAT_MERT],
        }),
        mark(all[29]!.id, {
          important: true,
          pinned: true,
          ack_count: 0,
          ack_total: 1,
        }),
      ],
      chat_pins: [{ id: all[29]!.id, author_name: "Mert Aksoy", body: all[29]!.body }],
    },
  });
  await signIn(page);
  await page.goto(`/ornek-tekstil/sohbet/${CHAT_GROUP.id}`);
  await expect(page.getByRole("button", { name: "Okudum" })).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/chat-full.png" });
});

test("chat answers in a thread beside the conversation", async ({ page }) => {
  const message = (id: string, body: string) => ({
    id: `00000000-0000-4000-a000-000000000c${id}`,
    author_id: CHAT_MERT,
    author_name: "Mert Aksoy",
    body,
    reply: null,
    files: [],
    deleted: false,
    edited_at: null,
    created_at: `2026-12-27T09:${id}:00.000000+00:00`,
    event: null,
    event_name: null,
  });
  const root = message("01", "Yeni dönem hedeflerini yayınladım, herkes okuyabilir.");
  const calls = await mockBackend(page, {
    rpc: {
      my_features: ["chat"],
      my_permissions: ["panel.access"],
      chat_list: [CHAT_GROUP],
      chat_messages_of: [root],
      chat_threads_of: [
        // An older thread whose first message is not among the loaded ones.
        { root_id: "00000000-0000-4000-a000-000000000c00", replies: 1, unread: 1 },
        { root_id: root.id, replies: 2, unread: 1 },
      ],
      chat_thread_of: [
        root,
        message("02", "Ankara hedefi geçen yıla göre yüksek, konuşalım mı?"),
        message("03", "Salı 10:00 uygun."),
      ],
    },
  });
  await signIn(page);
  await page.goto(`/ornek-tekstil/sohbet/${CHAT_GROUP.id}`);
  const chat = page.getByRole("region", { name: "Ocak bordrosu" });
  await expect(chat.getByText("1 yeni")).toBeVisible();
  const thread = page.getByRole("region", { name: "Yanıt dizisi" });
  await chat.getByRole("button", { name: "2 dizide yeni yanıt" }).click();
  await expect
    .poll(() => calls.chat_thread_of?.[0])
    .toEqual({ p_root: "00000000-0000-4000-a000-000000000c00" });
  await page.keyboard.press("Escape");
  await expect(thread).toHaveCount(0);
  calls.chat_thread_read = [];
  await chat.getByRole("button", { name: /2 yanıt/ }).click();

  await expect(thread.getByText("Salı 10:00 uygun.")).toBeVisible();
  await expect.poll(() => calls.chat_thread_read?.[0]).toEqual({ p_root: root.id });
  await thread.getByRole("textbox", { name: "Diziye yanıt" }).fill("Takvime ekledim.");
  await thread.getByRole("button", { name: "Gönder", exact: true }).click();
  await expect
    .poll(() => calls.chat_send?.[0])
    .toMatchObject({ p_body: "Takvime ekledim.", p_thread: root.id });
  await page.screenshot({ path: "test-results/chat-thread-1280.png" });
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.screenshot({ path: "test-results/chat-thread-1600.png" });
  await page.setViewportSize({ width: 375, height: 700 });
  await page.screenshot({ path: "test-results/chat-thread-375.png" });
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await page.screenshot({ path: "test-results/chat-thread-375-dark.png" });
  await thread.getByRole("button", { name: "Diziyi kapat" }).click();
  await expect(thread).toHaveCount(0);
});

test("chat sets a reminder and makes a task from a message", async ({ page }) => {
  const message = {
    id: "00000000-0000-4000-a000-000000000d01",
    author_id: CHAT_MERT,
    author_name: "Mert Aksoy",
    body: "Bayi fiyat listesini güncelleyelim.",
    reply: null,
    files: [],
    deleted: false,
    edited_at: null,
    created_at: "2026-12-27T09:00:00.000000+00:00",
    event: null,
    event_name: null,
  };
  const calls = await mockBackend(page, {
    rpc: {
      my_features: ["chat"],
      my_permissions: ["panel.access"],
      chat_list: [CHAT_GROUP],
      chat_messages_of: [message],
      chat_tasks_of: [
        {
          id: "00000000-0000-4000-a000-000000000d02",
          message_id: message.id,
          title: "Fiyat listesini gözden geçir",
          assignee_name: "Elif Kaya",
          due_on: "2026-12-30",
          done: false,
          can_close: true,
          can_delete: true,
        },
      ],
      chat_my_tasks: [
        {
          id: "00000000-0000-4000-a000-000000000d02",
          conversation_id: CHAT_GROUP.id,
          message_id: message.id,
          title: "Fiyat listesini gözden geçir",
          from_name: "Mert Aksoy",
          due_on: "2026-12-30",
          created_at: message.created_at,
        },
      ],
    },
  });
  await signIn(page);
  await page.goto(`/ornek-tekstil/sohbet/${CHAT_GROUP.id}`);
  const chat = page.getByRole("region", { name: "Ocak bordrosu" });
  await expect(chat.getByText("Fiyat listesini gözden geçir")).toBeVisible();
  const menu = () => chat.getByRole("button", { name: /seçenekler/ }).click();

  await menu();
  await page.getByRole("menuitem", { name: "Bana hatırlat" }).click();
  await page.screenshot({ path: "test-results/chat-remind.png" });
  await page.getByRole("dialog").getByRole("button", { name: "Yarın 09:00" }).click();
  await expect.poll(() => calls.chat_remind?.[0]).toMatchObject({ p_message_id: message.id });

  await menu();
  await page.getByRole("menuitem", { name: "Görev oluştur" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Görev" }).fill("Listeyi bayilere gönder");
  await dialog.getByRole("combobox", { name: "Kime" }).click();
  await page.getByRole("option", { name: "Mert Aksoy" }).click();
  await page.screenshot({ path: "test-results/chat-task.png" });
  await dialog.getByRole("button", { name: "Görevi ver" }).click();
  await expect
    .poll(() => calls.chat_task_create?.[0])
    .toMatchObject({ p_title: "Listeyi bayilere gönder", p_assignee: CHAT_MERT });
  await page.screenshot({ path: "test-results/chat-task-line.png" });

  await chat.getByRole("button", { name: "Fiyat listesini gözden geçir görevini sil" }).click();
  await page.getByRole("button", { name: "Vazgeç" }).click();

  // Phone, dark.
  await page.setViewportSize({ width: 375, height: 760 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await page.screenshot({ path: "test-results/chat-task-line-phone.png" });
  await menu();
  await page.getByRole("menuitem", { name: "Bana hatırlat" }).click();
  await page.screenshot({ path: "test-results/chat-remind-phone.png" });
  await page.keyboard.press("Escape");
  await menu();
  await page.getByRole("menuitem", { name: "Görev oluştur" }).click();
  await page.screenshot({ path: "test-results/chat-task-phone.png" });
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 720 });

  await page.goto("/ornek-tekstil/onaylar");
  await expect(page.getByRole("heading", { name: "Fiyat listesini gözden geçir" })).toBeVisible();
  await page.screenshot({ path: "test-results/chat-task-inbox.png" });
  await page.getByRole("button", { name: "Tamamladım" }).click();
  await expect
    .poll(() => calls.chat_task_close?.[0])
    .toEqual({ p_task_id: "00000000-0000-4000-a000-000000000d02" });
});

test("chat starts a poll and a task from the slash commands", async ({ page }) => {
  const message = {
    id: "00000000-0000-4000-a000-000000000e01",
    author_id: CHAT_MERT,
    author_name: "Mert Aksoy",
    body: "Ekip yemeği hangi gün olsun?",
    reply: null,
    files: [],
    deleted: false,
    edited_at: null,
    created_at: "2026-12-27T09:00:00.000000+00:00",
    event: null,
    event_name: null,
  };
  const calls = await mockBackend(page, {
    rpc: {
      my_features: ["chat"],
      my_permissions: ["panel.access"],
      chat_list: [CHAT_GROUP],
      chat_messages_of: [message],
      chat_polls_of: [
        {
          message_id: message.id,
          options: ["7 Ocak Perşembe", "8 Ocak Cuma"],
          counts: [5, 8],
          mine: null,
        },
      ],
    },
  });
  await signIn(page);
  await page.goto(`/ornek-tekstil/sohbet/${CHAT_GROUP.id}`);
  const chat = page.getByRole("region", { name: "Ocak bordrosu" });
  await chat.getByRole("button", { name: /8 Ocak Cuma/ }).click();
  await expect.poll(() => calls.chat_vote?.[0]).toEqual({ p_message_id: message.id, p_choice: 1 });

  const box = chat.getByRole("textbox", { name: "Mesaj" });
  await box.fill("/");
  await expect(page.getByRole("option")).toHaveCount(4);
  await page.screenshot({ path: "test-results/chat-commands.png" });
  // The button does not wipe what was typed.
  await box.fill("/klasör/dosya");
  await expect(chat.getByRole("button", { name: "Komutlar" })).toBeDisabled();
  // A path is an ordinary message.
  await box.fill("/klasör/dosya");
  await expect(page.getByRole("option")).toHaveCount(0);
  await box.press("Enter");
  await expect.poll(() => calls.chat_send?.[0]).toMatchObject({ p_body: "/klasör/dosya" });

  await box.fill("/anket");
  await box.press("Enter");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Soru" }).fill("Toplantı ne zaman?");
  await dialog.getByRole("textbox", { name: "1. seçenek" }).fill("Sabah");
  await dialog.getByRole("textbox", { name: "2. seçenek" }).fill("Öğleden sonra");
  await page.screenshot({ path: "test-results/chat-poll-new.png" });
  await dialog.getByRole("button", { name: "Anketi gönder" }).click();
  await expect
    .poll(() => calls.chat_poll_create?.[0])
    .toMatchObject({ p_question: "Toplantı ne zaman?", p_options: ["Sabah", "Öğleden sonra"] });

  await chat.getByRole("button", { name: "Komutlar" }).click();
  await page.getByRole("option", { name: /Görev ver/ }).click();
  await dialog.getByRole("textbox", { name: "Görev" }).fill("Salonu ayırt");
  await dialog.getByRole("combobox", { name: "Kime" }).click();
  await page.getByRole("option", { name: "Mert Aksoy" }).click();
  await dialog.getByRole("button", { name: "Görevi ver" }).click();
  await expect.poll(() => calls.chat_task_create?.[0]).toMatchObject({ p_title: "Salonu ayırt" });
  expect(calls.chat_task_create![0]!.p_message_id).toBe(calls.chat_send![1]!.p_id);

  await page.setViewportSize({ width: 375, height: 760 });
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await box.fill("/");
  await page.screenshot({ path: "test-results/chat-poll-phone.png" });
});

test("chat shares a record, decides it from the card and keeps quick replies", async ({ page }) => {
  const message = (n: number, body: string) => ({
    id: `00000000-0000-4000-a000-000000000f0${n}`,
    author_id: CHAT_MERT,
    author_name: "Mert Aksoy",
    body,
    reply: null,
    files: [],
    deleted: false,
    edited_at: null,
    created_at: `2026-12-27T09:0${n}:00.000000+00:00`,
    event: null,
    event_name: null,
  });
  const direct = {
    ...CHAT_GROUP,
    id: "00000000-0000-4000-a000-000000000f10",
    title: null,
    direct: true,
    members: CHAT_GROUP.members
      .filter((m) => m.user_id === CHAT_ME || m.user_id === CHAT_MERT)
      .map((m) => (m.user_id === CHAT_MERT ? { ...m, detail: "Muhasebe Uzmanı · Finans" } : m)),
  };
  const calls = await mockBackend(page, {
    rpc: {
      my_features: ["chat", "documents", "announcements"],
      my_permissions: ["panel.access"],
      chat_list: [direct],
      chat_last_seen: "2026-12-20T14:12:00+00:00",
      chat_messages_of: [
        message(4, "Bir duyuru paylaştı"),
        message(3, "Prosedüre bakın"),
        message(2, "Bir evrak paylaştı"),
        message(1, "Bir talep paylaştı"),
      ],
      open_announcement: [
        {
          id: "00000000-0000-4000-a000-000000000f41",
          title: "Yılbaşı tatili",
          body: "31 Aralık öğleden sonra ofis kapalı.",
          published_at: "2026-12-24T09:00:00+00:00",
          require_ack: true,
          kind: "general",
          read_at: "2026-12-27T09:00:00+00:00",
          acked_at: null,
        },
      ],
      announcement_details: { audience: "all", publisher: null, files: [], links: [] },
      chat_cards_of: [
        {
          message_id: message(1, "").id,
          kind: "request",
          ref_id: "00000000-0000-4000-a000-000000000f21",
          info: {
            title: "Seyahat avansı",
            person: "Burak Şahin",
            status: "waiting",
            outcome: null,
            date: "2026-12-26T09:00:00+00:00",
            mine: false,
            values: [{ key: "tutar", type: "money", value: 12500 }],
            approval_id: "00000000-0000-4000-a000-000000000f31",
          },
        },
        { message_id: message(2, "").id, kind: "document", ref_id: null, info: null },
        {
          message_id: message(3, "").id,
          kind: "document",
          ref_id: "00000000-0000-4000-a000-000000000f61",
          info: {
            title: "Yıllık izin prosedürü",
            requires_ack: true,
            acked: false,
            version: 3,
            file_path: "ornek/izin.pdf",
            file_name: "izin.pdf",
            updated_at: "2026-12-20T09:00:00+00:00",
          },
        },
        {
          message_id: message(4, "").id,
          kind: "announcement",
          ref_id: "00000000-0000-4000-a000-000000000f41",
          info: { title: "Yılbaşı tatili", require_ack: true, acked: false },
        },
      ],
      my_announcements: [
        {
          id: "00000000-0000-4000-a000-000000000f41",
          title: "Yılbaşı tatili",
          published_at: "2026-12-24T09:00:00+00:00",
        },
      ],
      chat_quick_replies_of: [
        { id: "00000000-0000-4000-a000-000000000f51", body: "Bakıyorum, döneceğim." },
      ],
    },
  });
  await signIn(page);
  await page.goto(`/ornek-tekstil/sohbet/${direct.id}`);
  const chat = page.getByRole("region", { name: "Mert Aksoy" });
  await expect(chat.getByRole("heading")).toContainText("- Muhasebe Uzmanı · Finans");
  await expect(chat.getByText(/Son görülme 20 Aralık/)).toBeVisible();
  await expect(chat.getByText("Bu kaydı görme yetkiniz yok")).toBeVisible();
  await expect(chat.getByText(/12\.500/)).toBeVisible();
  await page.screenshot({ path: "test-results/chat-cards.png" });
  await chat.getByRole("button", { name: "Onayla" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Onayla" }).click();
  await expect
    .poll(() => calls.decide_approval?.[0])
    .toMatchObject({ p_approve: true, p_approval_id: "00000000-0000-4000-a000-000000000f31" });

  const box = chat.getByRole("textbox", { name: "Mesaj" });
  // A shared record opens over the chat: same address, and what was being written stays.
  await box.fill("Yarım kalan cümle");
  const address = page.url();
  const reader = page.getByRole("dialog");
  await chat.getByRole("button", { name: "Yılbaşı tatili" }).click();
  await expect(reader.getByText("31 Aralık öğleden sonra ofis kapalı.")).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/chat-view-announcement.png" });
  await page.keyboard.press("Escape");
  await chat.getByRole("button", { name: "Yıllık izin prosedürü" }).click();
  await expect(reader.getByRole("heading", { name: "Yıllık izin prosedürü" })).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/chat-view-document.png" });
  await reader.getByRole("button", { name: /onaylıyorum|Okudum/i }).click();
  await expect
    .poll(() => calls.ack_document?.[0])
    .toEqual({ p_document_id: "00000000-0000-4000-a000-000000000f61", p_version: 3 });
  await page.keyboard.press("Escape");
  expect(page.url()).toBe(address);
  await expect(box).toHaveValue("Yarım kalan cümle");
  await box.fill("/duyuru");
  await box.press("Enter");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Yılbaşı tatili/ }).click();
  await page.screenshot({ path: "test-results/chat-share.png" });
  const asked = calls.chat_cards_of!.length;
  await dialog.getByRole("button", { name: "Paylaş" }).click();
  await expect
    .poll(() => calls.chat_card_send?.[0])
    .toMatchObject({
      p_kind: "announcement",
      p_ref: "00000000-0000-4000-a000-000000000f41",
      p_note: "Bir duyuru paylaştı",
    });
  // The cards are read again, so the new one shows without a reload.
  await expect.poll(() => calls.chat_cards_of!.length).toBeGreaterThan(asked);

  await box.fill("/hazır");
  await box.press("Enter");
  await page.screenshot({ path: "test-results/chat-reply.png" });
  await dialog.getByRole("button", { name: "Bakıyorum, döneceğim.", exact: true }).click();
  await expect(box).toHaveValue("Bakıyorum, döneceğim.");
  await expect(box).toBeFocused();
  // The name stays whole on a phone; the unit gives way.
  await page.setViewportSize({ width: 375, height: 760 });
  await page.screenshot({ path: "test-results/chat-header-phone.png" });
});

test("chat schedules, pins, marks unread and narrows a search", async ({ page }) => {
  const calls = await mockBackend(page, {
    rpc: {
      my_features: ["chat", "leave"],
      my_permissions: ["panel.access"],
      chat_list: [CHAT_GROUP, { ...CHAT_DIRECT, unread: 0, pinned: true }],
      chat_messages_of: [
        {
          id: "00000000-0000-4000-a000-000000000e01",
          author_id: CHAT_MERT,
          author_name: "Mert Aksoy",
          body: "Puantaj dosyası hazır mı?",
          reply: null,
          files: [],
          deleted: false,
          edited_at: null,
          created_at: "2026-12-27T09:00:00.000000+00:00",
          event: null,
          event_name: null,
        },
      ],
      chat_leave: [{ user_id: CHAT_MERT, back_on: "2099-01-04" }],
      chat_scheduled_of: [
        {
          id: "00000000-0000-4000-a000-000000000e02",
          conversation_id: CHAT_GROUP.id,
          body: "Pazartesi puantajı kapatıyoruz.",
          send_at: "2027-01-04T06:00:00+00:00",
          failed: null,
          files: [{ path: "ornek/z", name: "puantaj.xlsx" }],
          reply_to: null,
          mentions: [],
        },
      ],
      chat_reschedule: true,
      chat_search: [],
    },
  });
  // The upload is not JSON, so it does not go through the fake RPCs.
  await page.route("**/storage/v1/object/chat-files/**", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ json: { Key: "k" }, headers: { "access-control-allow-origin": "*" } })
      : route.fallback(),
  );
  await signIn(page);
  await page.goto(`/ornek-tekstil/sohbet/${CHAT_DIRECT.id}`);
  const list = page.getByRole("navigation", { name: "Sohbetler" });
  await expect(list.getByRole("link").first()).toContainText("Mert Aksoy");
  const chat = page.getByRole("region", { name: "Mert Aksoy" });
  const box = chat.getByRole("textbox", { name: "Mesaj" });
  await box.fill("Dönünce bakar mısın?");
  await chat.getByRole("button", { name: "Döndüğünde gönder" }).click();
  await expect
    .poll(() => calls.chat_schedule?.[0])
    .toMatchObject({ p_conversation_id: CHAT_DIRECT.id, p_body: "Dönünce bakar mısın?" });
  await expect(box).toHaveValue("");
  expect(calls.chat_send).toBeUndefined();

  // A reply keeps its quote when it waits.
  await chat.getByRole("button", { name: /seçenekler/ }).click();
  await page.getByRole("menuitem", { name: "Yanıtla" }).click();
  await box.fill("Hazır olunca gönderirim.");
  await chat.getByRole("button", { name: "Sonra gönder" }).click();
  await page.getByRole("dialog").getByRole("button").nth(1).click();
  await expect
    .poll(() => calls.chat_schedule?.[1])
    .toMatchObject({ p_reply_to: "00000000-0000-4000-a000-000000000e01", p_files: [] });
  await expect(box).toHaveValue("");

  // A file without a word can wait too.
  await chat.locator("input[type=file]").setInputFiles({
    name: "puantaj.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Ocak puantajı"),
  });
  const attached = chat.getByRole("list", { name: "Eklenen dosyalar" });
  await expect(attached.getByText("puantaj.txt")).toBeVisible();
  await chat.getByRole("button", { name: "Sonra gönder" }).click();
  await page.getByRole("dialog").getByRole("button").nth(1).click();
  await expect
    .poll(() => calls.chat_schedule?.[2])
    .toMatchObject({ p_body: "", p_files: [{ name: "puantaj.txt" }] });
  expect((calls.chat_schedule![2] as { p_files: { path: string }[] }).p_files[0]!.path).toMatch(
    /\.txt$/,
  );
  await expect(attached).toHaveCount(0);

  await chat.getByRole("button", { name: "Sohbet bilgisi" }).click();
  await page.getByRole("switch", { name: "Sohbeti üste sabitle" }).click();
  await expect
    .poll(() => calls.chat_pin_chat)
    .toEqual([{ p_conversation_id: CHAT_DIRECT.id, p_on: false }]);
  await page.keyboard.press("Escape");

  await box.fill("Yarım kalan cümle");
  await list.getByRole("link", { name: /Ocak bordrosu/ }).click();
  await expect(list.getByRole("link", { name: /Mert Aksoy/ })).toContainText(
    "Taslak: Yarım kalan cümle",
  );
  await page.screenshot({ path: "test-results/chat-list-draft.png" });

  await page.getByRole("button", { name: /seçenekler/ }).click();
  await page.getByRole("menuitem", { name: "Buradan itibaren okunmadı" }).click();
  await expect
    .poll(() => calls.chat_mark_unread)
    .toEqual([{ p_message_id: "00000000-0000-4000-a000-000000000e01" }]);
  await expect(page).toHaveURL(/\/sohbet$/);
  // Opening it again reads it.
  const read = calls.chat_mark_read?.length ?? 0;
  await list.getByRole("link", { name: /Ocak bordrosu/ }).click();
  await expect.poll(() => calls.chat_mark_read?.length ?? 0).toBeGreaterThan(read);
  await list.getByRole("link", { name: /Mert Aksoy/ }).click();
  await page.setViewportSize({ width: 375, height: 700 });
  await chat.getByRole("textbox", { name: "Mesaj" }).fill("Telefonda da sığıyor mu?");
  await page.waitForTimeout(5000);
  await page.screenshot({ path: "test-results/chat-composer-375.png" });
  await page.setViewportSize({ width: 1280, height: 720 });
  await chat.getByRole("textbox", { name: "Mesaj" }).fill("");

  await page.getByRole("searchbox").fill("puantaj");
  await page.getByRole("button", { name: "Dosyalı" }).click();
  await expect.poll(() => calls.chat_search?.at(-1)).toMatchObject({ p_files: true });
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/chat-search.png" });
  await page.getByRole("searchbox").fill("");
  await page.getByRole("button", { name: "Dosyalı" }).click();

  await page.getByRole("combobox", { name: "Sohbetleri süz" }).click();
  await page.getByRole("option", { name: "Zamanlanmış" }).click();
  await expect(list.getByText("Dosya: puantaj.xlsx")).toBeVisible();
  await list.getByRole("button", { name: /mesajını düzenle/ }).click();
  const edit = page.getByRole("dialog");
  await edit.getByLabel("Mesaj").fill("Salı puantajı kapatıyoruz.");
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/chat-scheduled-edit.png" });
  await edit.getByRole("button", { name: "Kaydet" }).click();
  await expect
    .poll(() => calls.chat_reschedule?.[0])
    .toMatchObject({
      p_id: "00000000-0000-4000-a000-000000000e02",
      p_body: "Salı puantajı kapatıyoruz.",
    });
  await expect(list.getByText("Pazartesi puantajı kapatıyoruz.")).toBeVisible();
  await page.screenshot({ path: "test-results/chat-scheduled.png" });
  await list.getByRole("button", { name: /mesajını iptal et/ }).click();
  await expect
    .poll(() => calls.chat_unschedule)
    .toEqual([{ p_id: "00000000-0000-4000-a000-000000000e02" }]);
});

test("chat lists shared files and links, views them in place and shows who a member is", async ({
  page,
}) => {
  const file = (n: number, name: string, mime: string) => ({
    path: `ornek/${n}`,
    name,
    mime,
    size: 248_000,
  });
  const at = (n: number) => `2026-12-27T09:0${n}:00.000000+00:00`;
  const message = (n: number, body: string, files: ReturnType<typeof file>[] = []) => ({
    id: `00000000-0000-4000-a000-000000000d0${n}`,
    author_id: n % 2 ? CHAT_ME : CHAT_MERT,
    author_name: n % 2 ? "Elif Kaya" : "Mert Aksoy",
    body,
    reply: null,
    files,
    deleted: false,
    edited_at: null,
    created_at: at(n),
    event: null,
    event_name: null,
  });
  const photos = [file(1, "fuar-standi.jpg", "image/jpeg"), file(2, "vitrin.png", "image/png")];
  const group = {
    ...CHAT_GROUP,
    members: CHAT_GROUP.members.map((m) =>
      m.user_id === CHAT_MERT ? { ...m, employee_id: "00000000-0000-4000-a000-000000000d99" } : m,
    ),
  };
  await mockBackend(page, {
    rpc: {
      my_features: ["chat"],
      my_permissions: ["panel.access", "employees.view"],
      chat_list: [group],
      chat_messages_of: [
        message(3, "@Mert Aksoy fuar fotoğrafları ektedir.", photos),
        message(2, "Plan burada: https://motivera.app/yardim"),
        message(1, "Fuar hazırlığı için buradan yazalım."),
      ],
      chat_files_of: photos.map((f) => ({
        ...f,
        message_id: message(3, "").id,
        author_name: "Elif Kaya",
        created_at: at(3),
      })),
      chat_links_of: [
        {
          message_id: message(2, "").id,
          body: "Plan burada: https://motivera.app/yardim",
          author_name: "Mert Aksoy",
          created_at: at(2),
        },
      ],
    },
  });
  await signIn(page);
  await page.goto(`/ornek-tekstil/sohbet/${group.id}`);
  const chat = page.getByRole("region", { name: "Ocak bordrosu" });
  const box = chat.getByRole("textbox", { name: "Mesaj" });
  await box.fill("Yarım kalan cümle");
  const address = page.url();
  await page.screenshot({ path: "test-results/chat-rows-1280.png" });

  await chat.getByRole("button", { name: "Grup bilgisi" }).click();
  const info = page.getByRole("complementary", { name: "Grup bilgisi" });
  await page.screenshot({ path: "test-results/chat-info-1280.png" });
  await info.getByRole("tab", { name: "Dosyalar" }).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/chat-info-files.png" });
  await info.getByRole("button", { name: "fuar-standi.jpg" }).click();
  const viewer = page.getByRole("dialog");
  await expect(viewer.getByText("1 / 2")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(viewer.getByRole("heading", { name: "vitrin.png" })).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/chat-image-viewer.png" });
  await page.keyboard.press("Escape");
  await info.getByRole("tab", { name: "Bağlantılar" }).click();
  await expect(info.getByRole("link", { name: "https://motivera.app/yardim" })).toBeVisible();

  await info.getByRole("tab", { name: "Grup" }).click();
  await info.getByRole("button", { name: "Mert Aksoy: kişi kartı" }).click();
  const card = page.getByRole("dialog");
  await expect(card.getByRole("link", { name: "Personel kartını aç" })).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/chat-person.png" });
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await info.getByRole("button", { name: "Kapat" }).click();
  expect(page.url()).toBe(address);
  await expect(box).toHaveValue("Yarım kalan cümle");

  await page.setViewportSize({ width: 375, height: 760 });
  await page.screenshot({ path: "test-results/chat-rows-375.png" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await page.screenshot({ path: "test-results/chat-rows-375-dark.png" });
  await chat.getByRole("button", { name: "Grup bilgisi" }).click();
  await page.screenshot({ path: "test-results/chat-info-375-dark.png" });
  // On a phone the panel makes way for the message it jumps to.
  await info.getByRole("tab", { name: "Bağlantılar" }).click();
  await info.getByRole("button", { name: "Mesaja git" }).click();
  await expect(info).toHaveCount(0);
  await expect(chat.getByRole("link", { name: "https://motivera.app/yardim" })).toBeInViewport();
});

test("chat opens a PDF in place and writes to a member without offering the personnel card", async ({
  page,
}) => {
  const message = (
    n: number,
    author: string,
    name: string,
    body: string,
    files: unknown[] = [],
  ) => ({
    id: `00000000-0000-4000-a000-000000000e0${n}`,
    author_id: author,
    author_name: name,
    body,
    reply: null,
    files,
    deleted: false,
    edited_at: null,
    created_at: `2026-12-27T09:0${n}:00.000000+00:00`,
    event: null,
    event_name: null,
  });
  const pdf = { path: "ornek/p", name: "fuar-plani.pdf", mime: "application/pdf", size: 180_000 };
  const calls = await mockBackend(page, {
    rpc: {
      my_features: ["chat"],
      my_permissions: ["panel.access"],
      chat_list: [CHAT_GROUP],
      chat_messages_of: [
        message(3, CHAT_ME, "Elif Kaya", "Ben de bakıyorum."),
        message(2, CHAT_MERT, "Mert Aksoy", "Plan ektedir.", [pdf]),
        message(1, CHAT_ME, "Elif Kaya", "Fuar hazırlığı için buradan yazalım."),
      ],
      chat_start: CHAT_DIRECT.id,
    },
  });
  await signIn(page);
  await page.goto(`/ornek-tekstil/sohbet/${CHAT_GROUP.id}`);
  const chat = page.getByRole("region", { name: "Ocak bordrosu" });
  await expect(chat.getByText("Ben de bakıyorum.")).toBeVisible();
  // Mine on the right, theirs on the left.
  const left = async (text: string) => (await chat.getByText(text).boundingBox())!.x;
  expect(await left("Ben de bakıyorum.")).toBeGreaterThan((await left("Plan ektedir.")) + 100);
  await page.screenshot({ path: "test-results/chat-rows-talk.png" });
  await chat.getByRole("button", { name: /fuar-plani.pdf/ }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: pdf.name })).toBeVisible();
  await page.keyboard.press("Escape");

  await chat.getByRole("button", { name: "Mert Aksoy: kişi kartı" }).click();
  const card = page.getByRole("dialog");
  await expect(card.getByRole("button", { name: "Mesaj gönder" })).toBeVisible();
  await expect(card.getByRole("link", { name: "Personel kartını aç" })).toHaveCount(0);
  await card.getByRole("button", { name: "Mesaj gönder" }).click();
  await expect.poll(() => calls.chat_start?.[0]).toMatchObject({ p_users: [CHAT_MERT] });
  await expect(page).toHaveURL(new RegExp(`/sohbet/${CHAT_DIRECT.id}$`));
});

test("the leave calendar draws people on the month and records a late arrival against the shift", async ({
  page,
}) => {
  const person = {
    id: "00000000-0000-4000-a000-0000000000e1",
    first_name: "Ayşe",
    last_name: "Demirtaş",
    positions: { departments: { name: "Üretim" } },
  };
  const leave = {
    employee_id: person.id,
    full_name: "Ayşe Demirtaş",
    from_date: "2027-01-12",
    to_date: "2027-01-14",
    half: false,
    pending: false,
    run_id: "00000000-0000-4000-a000-0000000000f1",
    start_time: null,
    end_time: null,
    department_id: "d1",
    department: "Üretim",
  };
  const calls = await mockBackend(page, {
    rpc: {
      leave_calendar: [leave],
      firm_days_off: [{ day: "2027-01-01", name: "Yılbaşı" }],
      employee_shift: [
        {
          calendar: "Merkez ofis",
          hours: [
            ["09:00", "12:30"],
            ["13:30", "18:00"],
          ],
        },
      ],
      my_permissions: ["panel.access", "employees.leave.view", "employees.leave.edit"],
      my_features: ["flows", "leave"],
    },
    tables: { employees: [person] },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/izin-takvimi?gun=2027-01-12");

  await page.getByRole("button", { name: /1 kişi izinde/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Ayşe Demirtaş");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Devamsızlık ekle" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Geç geldi" }).click();
  await dialog.getByLabel("Tarih").fill("2027-01-12");
  await dialog.getByLabel("Çalışan").click();
  await page.getByRole("option", { name: /Ayşe Demirtaş/ }).click();
  await dialog.getByLabel("Geldiği saat").fill("10:25");
  await expect(dialog.getByText("1 saat 25 dakika geç geldi.")).toBeVisible();
  await dialog.getByRole("button", { name: "Kaydet" }).click();
  await expect.poll(() => calls["POST absences"]).toHaveLength(1);
  expect(calls["POST absences"]![0]).toMatchObject({ kind: "late", at_time: "10:25" });
});

test("processes: tasks by due date, follow-up, and an owner taken from the organisation", async ({
  page,
}) => {
  const ayse = { id: "00000000-0000-4000-a000-0000000000e1", name: "Ayşe Demirtaş" };
  const unit = "00000000-0000-4000-a000-0000000000a1";
  const calls = await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "checklists.manage", "employees.view"],
      my_features: ["flows", "hr_checklists"],
      my_checklist_tasks: [
        {
          id: "t1",
          title: "Bilgisayar ve telefon hazırla",
          due_on: "2026-01-05",
          kind: "onboarding",
          person_name: ayse.name,
          employee_id: ayse.id,
          shared: true,
          owner_name: "Bilgi İşlem",
          comments: 0,
          run_id: "r1",
        },
      ],
      list_checklist_runs: [
        {
          id: "r1",
          employee_id: ayse.id,
          full_name: ayse.name,
          kind: "onboarding",
          anchor_on: "2026-01-07",
          status: "open",
          total: 3,
          done: 1,
          overdue: 1,
          next_title: "Bilgisayar ve telefon hazırla",
          next_due: "2026-01-05",
          next_who: "unit",
          next_assignee_id: null,
          next_assignee: null,
          next_owner: "Bilgi İşlem",
          waiting: [],
        },
      ],
      list_checklist_templates: [
        {
          kind: "onboarding",
          auto_start: false,
          items: [
            {
              title: "Oryantasyon",
              who: "manager",
              owner_id: null,
              due_days: 0,
              system_check: null,
            },
          ],
        },
      ],
      checklist_owner_options: [
        { who: "hr", owner_id: null, name: null, people: [ayse] },
        { who: "unit", owner_id: unit, name: "Bilgi İşlem", people: [ayse] },
      ],
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/surecler");

  await expect(page.getByRole("heading", { name: /Geciken 1/ })).toBeVisible();
  await expect(page.getByText("Bilgi İşlem ortak görevi")).toBeVisible();

  await page.getByRole("button", { name: /Geciken görev/ }).click();
  await expect(page.getByText(/Bilgi İşlem birimi · \d+ gün gecikti/)).toBeVisible();

  await page.getByRole("tab", { name: "Listeler" }).click();
  await page.getByRole("button", { name: "Kim yapar" }).click();
  await page.getByRole("option", { name: /Bilgi İşlem birimi/ }).click();
  await expect(page.getByText("Bugün: Ayşe Demirtaş")).toBeVisible();
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect.poll(() => calls["save_checklist_template"]).toHaveLength(1);
  expect(calls["save_checklist_template"]![0]).toMatchObject({
    p_items: [{ who: "unit", owner_id: unit }],
  });
});

test("items are paged, and a damaged return needs a note", async ({ page }) => {
  const item = (n: number) => ({
    id: `a${n}`,
    tag: `ZMT-${String(n).padStart(3, "0")}`,
    name: `Dizüstü ${n}`,
    category: "Bilgisayar",
    serial_no: null,
    status: "in_stock",
    holder_id: null,
    assignment_id: null,
    warranty_until: null,
  });
  const held = {
    ...item(1),
    status: "assigned",
    holder_id: "00000000-0000-4000-a000-0000000000e1",
    holder_name: "Burak Yıldız",
    holder_status: "active",
    assignment_id: "s1",
    assigned_at: "2026-11-01T09:00:00Z",
    confirmed_at: "2026-11-02T09:00:00Z",
  };
  const calls = await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "assets.manage"],
      my_features: ["assets"],
      list_assets: [held, ...Array.from({ length: 12 }, (_, i) => item(i + 2))],
      my_assets: [],
      return_assets: 1,
      employee_assets: [{ ...held, note: null }],
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/zimmet");

  await expect(page.getByText("Dizüstü 10", { exact: true })).toBeVisible();
  await expect(page.getByText("Dizüstü 11", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Sonraki" }).click();
  await expect(page.getByText("Dizüstü 11", { exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "Kişiler" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Tutanak" }).click();
  expect((await download).suggestedFilename()).toBe("Zimmet tutanağı Burak Yıldız.pdf");
  await page.getByRole("button", { name: "İade al" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Hasarlı" }).click();
  await expect(dialog.getByRole("button", { name: "İade al" })).toBeDisabled();
  await dialog.getByLabel("Dizüstü 1: ne olduğunu yazın").fill("Ekran çatlak");
  await dialog.getByRole("button", { name: "İade al" }).click();
  await expect
    .poll(() => calls.return_assets?.[0])
    .toEqual({ p_items: [{ id: "s1", condition: "damaged", note: "Ekran çatlak" }] });
});

test("advances: postpone, confirm deductions and close a travel advance", async ({ page }) => {
  const base = {
    departed: false,
    status: "paid",
    payable_from: "2026-10-01",
    paid_on: "2026-10-05",
    note: null,
    run_id: null,
    created_at: "2026-10-02T10:00:00Z",
    can_manage: true,
    return_on: null,
    due_on: null,
    converts_on: null,
    converted_on: null,
    flag: null,
    doc_due_on: null,
    doc_status: null,
    doc_count: 0,
    doc_can_open: false,
    doc_can_mark: false,
  };
  const calls = await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "advances.view", "advances.manage"],
      my_features: ["advance"],
      advance_list: [
        {
          ...base,
          id: "a1",
          employee_id: "e1",
          employee_no: "EMP-101",
          name: "Emre Şahin",
          kind: "salary",
          amount: 3000,
          installments: 1,
          remaining: 3000,
        },
        {
          ...base,
          id: "a2",
          employee_id: "e2",
          employee_no: "EMP-102",
          name: "Burak Yıldız",
          kind: "travel",
          amount: 7500,
          installments: 1,
          remaining: 7000,
          return_on: "2026-12-05",
          due_on: "2026-12-12",
          converts_on: "2026-12-31",
        },
      ],
      settlement_candidates: [
        { run_id: "r1", title: "Ankara ziyareti", started_at: "2026-12-09T09:00:00Z", total: 4820 },
      ],
    },
    tables: {
      advance_installments: [
        {
          id: "i1",
          advance_id: "a1",
          seq: 1,
          month: "2026-12-01",
          amount: 3000,
          deducted_on: null,
          original_month: null,
          moved_reason: null,
          deducted_source: null,
        },
      ],
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/avanslar");

  await page.getByRole("tab", { name: /Kesintiler/ }).click();
  const tab = page.getByRole("tabpanel");
  await tab.getByRole("button", { name: "1 kesintiyi onayla" }).click();
  await expect
    .poll(() => calls.deduct_advance_installments)
    .toEqual([{ p_ids: ["i1"], p_done: true }]);

  await tab.getByRole("button", { name: /Emre/ }).click();
  await page.getByRole("button", { name: "Ertele" }).click();
  await page.getByLabel("Nedeni").fill("Ücretsiz izinde");
  await page.getByRole("dialog").getByRole("button", { name: "Ertele" }).click();
  await expect
    .poll(() => calls.postpone_advance_installment)
    .toMatchObject([{ p_id: "i1", p_reason: "Ücretsiz izinde" }]);

  await page.getByRole("tab", { name: /Takip/ }).click();
  await tab.getByRole("button", { name: "Kapat" }).click();
  await page.getByText("Ankara ziyareti").click();
  await page.getByLabel("Geri verilen nakit (TL)").fill("180");
  await page.getByRole("button", { name: "Kapatmaya ekle" }).click();
  await expect
    .poll(() => calls.settle_advance_many)
    .toEqual([{ p_advance_id: "a2", p_run_ids: ["r1"], p_cash: 180, p_note: null }]);
});

test("an hour changed on the work calendar's bars is saved as the week", async ({ page }) => {
  await mockBackend(page, {
    rpc: { my_permissions: ["panel.access", "calendars.manage"], my_features: ["leave"] },
    tables: {
      work_calendars: [
        {
          id: "c1",
          name: "Merkez ofis",
          is_default: true,
          week: { "1": [["09:00", "18:00"]] },
        },
      ],
    },
  });
  const sent = await writes(page);
  await signIn(page);
  await page.goto("/ornek-tekstil/takvim");
  await page.getByRole("tab", { name: "Haftalık düzen" }).click();
  await page.getByLabel("Pazartesi bitiş").fill("17:00");
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect.poll(() => sent.work_calendars).toEqual([{ week: { "1": [["09:00", "17:00"]] } }]);
});

const PLAN_ROW = {
  id: "00000000-0000-4000-a000-0000000000b1",
  name: "Başlangıç",
  description: "Küçük ekipler için",
  monthly_price: 14900,
  yearly_price: 151980,
  min_seats: 5,
  storage_gb: null,
  sms_per_month: null,
  flow_limit: null,
  highlights: [],
  is_featured: true,
  is_active: true,
};
const BANK = {
  id: "00000000-0000-4000-a000-0000000000c1",
  iban: "TR330006100519786457841326",
  bank_name: "Ziraat Bankası",
  branch: "Fethiye",
  holder: "Deneme Yazılım Ltd. Şti.",
};
const INVOICE = {
  company_type: "limited",
  legal_name: "Örnek Tekstil A.Ş.",
  tax_no: "1234567890",
  tax_office: "Fethiye",
  billing_email: "muhasebe@ornektekstil.test",
  province: "Muğla",
  district: "Fethiye",
  address: "Cumhuriyet Mahallesi Atatürk Caddesi No 4",
  national_id_mask: null,
};
const TRANSFER = {
  banks: [BANK],
  invoice: INVOICE,
  problems: [] as string[],
  card_running: false,
  blocked: false,
  next_from: "2026-12-28",
  staff: 8,
  order: null,
  notices: [] as unknown[],
};

const subscriptionMocks = (transfer: Partial<typeof TRANSFER>) => ({
  tables: { plans: [PLAN_ROW] },
  rpc: {
    my_transfer: { ...TRANSFER, ...transfer },
    seat_usage: { staff: 8, seats: null, interval: null, grows: false },
    create_transfer_order: {
      id: "00000000-0000-4000-a000-0000000000d1",
      code: "MTR-2026-8492",
      amount: 119200,
      discount: 0,
    },
  },
});

test("subscription: missing invoice details stop both ways of paying", async ({ page }) => {
  await mockBackend(
    page,
    subscriptionMocks({ problems: ["tax_no"], invoice: { ...INVOICE, tax_no: "" } }),
  );
  await signIn(page);
  await page.goto("/ornek-tekstil/abonelik");
  await expect(page.getByText("Eksik ya da hatalı: Vergi kimlik no")).toBeVisible();
  await expect(page.getByRole("button", { name: "Ödemeye geç" })).toBeDisabled();
  await page.getByRole("radio", { name: "Havale / EFT / FAST" }).click();
  await page.getByRole("checkbox").check();
  await expect(page.getByRole("button", { name: "Havale bilgilerini göster" })).toBeDisabled();
});

test("subscription: a transfer order shows the account and code, then opens the report", async ({
  page,
}) => {
  const calls = await mockBackend(page, subscriptionMocks({}));
  await signIn(page);
  await page.goto("/ornek-tekstil/abonelik");
  // Fewer seats than people on the payroll cannot be chosen.
  await expect(page.getByLabel("Çalışan sayısı")).toHaveValue("8");
  await expect(page.getByRole("button", { name: "Bir kişi azalt" })).toBeDisabled();
  await page.getByRole("radio", { name: "Havale / EFT / FAST" }).click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Havale bilgilerini göster" }).click();
  await expect(page.getByText("MTR-2026-8492").first()).toBeVisible();
  expect(calls.create_transfer_order).toHaveLength(1);
  await page.getByRole("button", { name: "Ödemeyi yaptım, bildir" }).click();
  await page.getByRole("button", { name: "Bildirimi gönder" }).click();
  await expect(page.getByText("Dekontu ekleyin")).toBeVisible();
  // Typed the Turkish way: dots group thousands, the dot key is the comma, deleting works.
  const amount = page.getByLabel("Gönderdiğiniz tutar (TRY)");
  await expect(amount).toHaveValue("1.192,00");
  await amount.fill("");
  await amount.pressSequentially("11925.5");
  await expect(amount).toHaveValue("11.925,5");
  await amount.press("Home");
  await amount.press("ArrowRight");
  await amount.press("Delete");
  await expect(amount).toHaveValue("1.925,5");
  // A phone keyboard sends the whole composed text with every key; it is still typing.
  await amount.fill("");
  await amount.evaluate((el: HTMLInputElement) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    for (const text of ["1", "12", "125"]) {
      set.call(el, text);
      el.dispatchEvent(
        new InputEvent("input", { bubbles: true, inputType: "insertCompositionText", data: text }),
      );
    }
  });
  await expect(amount).toHaveValue("125");
  await amount.fill("1192");
  await amount.blur();
  await expect(amount).toHaveValue("1.192,00");
  await page.getByLabel("Gönderdiğiniz banka").click();
  await page.getByRole("option", { name: "Akbank" }).click();
  await page.getByLabel("İşlem saati").fill("10:30");
  await page.locator('input[type="file"]').setInputFiles({
    name: "dekont.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  });
  await page.route("http://bff.test/**/transfer-notice", (route) =>
    route.request().method() === "OPTIONS"
      ? route.fallback()
      : route.fulfill({
          status: 201,
          json: { id: "n1" },
          headers: { "access-control-allow-origin": "*" },
        }),
  );
  const sent = page.waitForRequest(
    (r) => r.url().endsWith("/transfer-notice") && r.method() === "POST",
  );
  await page.getByRole("button", { name: "Bildirimi gönder" }).click();
  const body = (await sent).postDataJSON() as Record<string, unknown>;
  expect(body).toMatchObject({
    orderId: "00000000-0000-4000-a000-0000000000d1",
    amount: 119200,
    sender: "Örnek Tekstil A.Ş.",
    sendingBank: "Akbank",
    paidTime: "10:30",
    codeWritten: false,
    note: "",
  });
  expect(body.receiptPath).toMatch(
    /^00000000-0000-4000-a000-00000000000a\/receipt\/[0-9a-f-]{36}\.pdf$/,
  );
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("subscription: a waiting report hides payment", async ({ page }) => {
  await mockBackend(
    page,
    subscriptionMocks({
      notices: [
        {
          id: "n1",
          order_id: "o1",
          status: "pending",
          code: "MTR-2026-8492",
          plan: "Başlangıç",
          months: 1,
          seats: 8,
          expected: 119200,
          amount: 119200,
          paid_on: "2026-12-28",
          submitted_at: "2026-12-28T09:00:00Z",
          reject_reason: null,
          hold_until: null,
          invoice_no: null,
          invoice_path: null,
          voided: false,
        },
      ],
    }),
  );
  await signIn(page);
  await page.goto("/ornek-tekstil/abonelik");
  await expect(page.getByText("Ödeme bildiriminiz inceleniyor")).toBeVisible();
  await expect(page.getByRole("button", { name: "Ödemeye geç" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Havale bilgilerini göster" })).toBeHidden();
});

test("subscription: the invoice form saves what was typed", async ({ page }) => {
  const calls = await mockBackend(
    page,
    subscriptionMocks({ problems: ["tax_office"], invoice: { ...INVOICE, tax_office: "" } }),
  );
  await signIn(page);
  await page.goto("/ornek-tekstil/abonelik");
  await page.getByLabel("Vergi dairesi").fill("Fethiye");
  await page.getByRole("button", { name: "Bilgileri kaydet" }).click();
  await expect.poll(() => calls.save_invoice_info).toHaveLength(1);
  expect(calls.save_invoice_info![0]).toMatchObject({
    p_data: { tax_office: "Fethiye", tax_no: "1234567890", company_type: "limited" },
  });
});

const notice = (over: Record<string, unknown>) => ({
  id: "n1",
  order_id: "o1",
  status: "approved",
  code: "MTR-2026-1111",
  plan: "Başlangıç",
  months: 1,
  seats: 8,
  expected: 119200,
  amount: 119200,
  paid_on: "2026-11-28",
  submitted_at: "2026-11-28T09:00:00Z",
  reject_reason: null,
  hold_until: null,
  invoice_no: "MTV-1",
  invoice_path: "x/invoice/a.pdf",
  voided: false,
  ...over,
});

const subscribed = (row: Record<string, unknown>, notices: unknown[] = []) => {
  const mocks = subscriptionMocks({ notices });
  return {
    ...mocks,
    tables: {
      ...mocks.tables,
      tenant_subscriptions: [
        {
          provider: "polar",
          billing_interval: "month",
          seats: 10,
          next_seats: null,
          status: "active",
          current_period_end: "2027-02-28T00:00:00Z",
          cancel_at_period_end: false,
          locks_at: null,
          plans: { name: "Başlangıç" },
          ...row,
        },
      ],
    },
  };
};

test("subscription: a card subscription is summed up without a new payment", async ({ page }) => {
  await mockBackend(page, subscribed({}));
  await signIn(page);
  await page.goto("/ornek-tekstil/abonelik");
  await expect(page.getByRole("heading", { name: "Başlangıç paketi" })).toBeVisible();
  await expect(page.getByText("8 / 10")).toBeVisible();
  await expect(page.getByRole("button", { name: "Ödemeye geç" })).toBeHidden();
});

test("subscription: a paid transfer period renews early by transfer only", async ({ page }) => {
  await mockBackend(
    page,
    subscribed({ provider: "transfer" }, [
      notice({
        id: "n2",
        order_id: "o2",
        status: "rejected",
        code: "MTR-2026-2222",
        reject_reason: "Dekont okunmuyor",
        invoice_path: null,
      }),
      notice({}),
    ]),
  );
  await signIn(page);
  await page.goto("/ornek-tekstil/abonelik");
  await expect(page.getByText("Dekont okunmuyor")).toBeVisible();
  await expect(page.getByRole("button", { name: "Yeniden bildir" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Fatura" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Kredi / banka kartı" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Havale bilgilerini göster" })).toBeVisible();
});

test("profile: an IBAN is typed in groups and sent without spaces", async ({ page }) => {
  const calls = await mockBackend(page, {
    rpc: {
      my_iban: { current: "TR** **** **** **** **** 1326", request: null },
      request_iban_change: null,
    },
    tables: {
      employees: [
        {
          id: "00000000-0000-4000-a000-0000000000e1",
          first_name: "Elif",
          last_name: "Kaya",
          employee_no: "S-001",
          hire_date: "2024-01-02",
          avatar_path: null,
          position: null,
          employee_personal: [],
        },
      ],
    },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/profil");
  await expect(page.getByText("TR** **** **** **** **** **13 26")).toBeVisible();
  await page.getByRole("button", { name: "Değiştir" }).last().click();
  const box = page.getByLabel("Yeni IBAN");
  await box.pressSequentially("tr330006100519786457841326");
  await expect(box).toHaveValue("TR33 0006 1005 1978 6457 8413 26");
  // Backspace on a space takes the digit before it, not nothing.
  for (let i = 0; i < 2; i++) await box.press("ArrowLeft");
  await box.press("Backspace");
  await expect(box).toHaveValue("TR33 0006 1005 1978 6457 8412 6");
  await box.fill("TR33 0006 1005 1978 6457 8413 26");
  await page.getByRole("button", { name: "Gönder" }).click();
  await expect.poll(() => calls.request_iban_change?.length).toBe(1);
  expect(calls.request_iban_change![0]).toMatchObject({ p_iban: "TR330006100519786457841326" });
});

test("employment is ended from the personnel list", async ({ page }) => {
  const id = "00000000-0000-4000-a000-0000000000e1";
  const calls = await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "employees.view", "employees.edit", "employees.offboard"],
      employee_assets: [{ name: "Dizüstü bilgisayar", returned_at: null }],
    },
    tables: {
      employees: [
        {
          id,
          first_name: "Mert",
          last_name: "Aydın",
          employee_no: "17",
          status: "active",
          hire_date: "2024-03-01",
        },
      ],
    },
  });
  await signIn(page);
  // The card says it in plain sight.
  await page.goto(`/ornek-tekstil/personel/${id}`);
  await expect(page.getByRole("button", { name: "İşten ayır" })).toBeVisible();
  await page.screenshot({ path: "test-results/offboard-card.png" });
  await page.goto("/ornek-tekstil/personel");
  await page.getByRole("button", { name: "Mert Aydın için işlemler" }).click();
  await page.getByRole("menuitem", { name: "İşten ayır" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Üzerinde 1 zimmet var")).toBeVisible();
  await dialog.getByLabel("Son çalışma günü").fill("2024-05-31");
  await dialog.getByRole("combobox").click();
  await page.getByRole("option", { name: /^03 / }).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/offboard.png" });
  await dialog.getByRole("button", { name: "İşten ayır" }).click();
  await expect
    .poll(() => calls["PATCH employees"])
    .toEqual([{ status: "left", leave_date: "2024-05-31", leave_reason: "03" }]);
});

test("leaving is planned from the card, called off, and a refused write is not called a success", async ({
  page,
}) => {
  const id = "00000000-0000-4000-a000-0000000000e2";
  const person = {
    id,
    first_name: "Ayşe",
    last_name: "Demir",
    employee_no: "18",
    status: "active",
    hire_date: "2024-03-01",
    position_id: null,
  };
  const calls = await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "employees.view", "employees.edit", "employees.offboard"],
    },
    tables: { employees: [person] },
  });
  await signIn(page);
  await page.goto(`/ornek-tekstil/personel/${id}`);
  const open = async () => {
    await page.getByRole("button", { name: "İşten ayır" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Son çalışma günü").fill("2099-05-31");
    await dialog.getByRole("combobox").click();
    await page.getByRole("option", { name: /^03 / }).click();
    await dialog.getByRole("button", { name: "Ayrılışı planla" }).click();
    return dialog;
  };
  // The update policy filters the row out: no error, no row.
  const refuse = (route: import("@playwright/test").Route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({ json: [], headers: { "access-control-allow-origin": "*" } })
      : route.fallback();
  await page.route("http://supabase.test/rest/v1/employees*", refuse);
  const dialog = await open();
  await expect(dialog.getByText("yetkiniz yok")).toBeVisible();
  await page.unroute("http://supabase.test/rest/v1/employees*", refuse);
  await dialog.getByRole("button", { name: "Vazgeç" }).click();

  person.status = "leaving";
  Object.assign(person, { leave_date: "2099-05-31", leave_reason: "03" });
  await page.reload();
  await expect(page.getByText("Erişim ertesi gün kendiliğinden kapanır")).toBeVisible();
  await page.getByRole("button", { name: "Ayrılıştan vazgeç" }).click();
  await page.getByRole("button", { name: "Vazgeçildi olarak işaretle" }).click();
  await expect
    .poll(() => calls["PATCH employees"])
    .toContainEqual({ status: "active", leave_date: null, leave_reason: null });
});

test("the personnel card shows what waits and offers what is done most", async ({ page }) => {
  const id = "00000000-0000-4000-a000-0000000000e3";
  await mockBackend(page, {
    rpc: {
      my_permissions: [
        "panel.access",
        "employees.view",
        "employees.edit",
        "employees.offboard",
        "employees.leave.view",
        "employees.leave.edit",
        "assets.manage",
      ],
      employee_leave: [{ balance: 14, used: 6, next_accrual_on: "2027-03-01" }],
      employee_assets: [{ name: "Dizüstü bilgisayar", confirmed_at: null, returned_at: null }],
    },
    tables: {
      employees: [
        {
          id,
          first_name: "Zeynep",
          last_name: "Kaya",
          employee_no: "24",
          status: "active",
          hire_date: "2024-03-01",
          mobile_phone: "+905321234567",
          work_email: "zeynep.kaya@ornektekstil.com.tr",
          position_id: null,
        },
      ],
    },
  });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await signIn(page);
  await page.goto(`/ornek-tekstil/personel/${id}`);
  await expect(page.getByRole("button", { name: "1 teslim onayı bekliyor" })).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: "test-results/card.png" });
  await page.setViewportSize({ width: 390, height: 1400 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/card-phone.png" });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.getByRole("button", { name: "İzin", exact: true }).click();
  await expect(page).toHaveURL(/sekme=izin|#izin|izin/);
});

test("the card gathers what other modules hold on the person", async ({ page }) => {
  const id = "00000000-0000-4000-a000-0000000000e4";
  await mockBackend(page, {
    rpc: {
      my_permissions: [
        "panel.access",
        "employees.view",
        "flows.view",
        "employees.training.view",
        "policies.manage",
        "documents.manage",
        "performance.manage",
      ],
      my_features: ["flows", "performance", "documents", "leave"],
      card_delegation: [{ deputy_name: "Can Öztürk", since: "2026-12-20T09:00:00Z" }],
      card_pending_documents: [{ document_id: "b1", title: "Çalışma kuralları", version: 1 }],
      perf_periods: [{ id: "d1", name: "2026 ikinci yarı", stage: "shared" }],
      perf_overview: [{ employee_id: id, raw_score: 3.4, calibrated_score: 3.6 }],
    },
    tables: {
      employees: [
        {
          id,
          first_name: "Burak",
          last_name: "Şahin",
          employee_no: "31",
          status: "active",
          hire_date: "2024-03-01",
          position_id: null,
        },
      ],
      flow_runs: [
        {
          id: "r1",
          status: "completed",
          outcome: "approved",
          started_at: "2026-11-03T09:00:00Z",
          flow_versions: { flows: { name: "Yıllık izin talebi" } },
        },
      ],
      training_records: [
        {
          id: "t1",
          completed_on: "2025-01-15",
          expires_on: "2026-01-15",
          training_id: "s1",
          trainings: { name: "Temel İSG eğitimi" },
        },
        {
          id: "t0",
          completed_on: "2023-01-10",
          expires_on: "2024-01-10",
          training_id: "s1",
          trainings: { name: "Temel İSG eğitimi" },
        },
      ],
      flow_approvals: [
        {
          id: "a1",
          created_at: "2026-12-20T09:00:00Z",
          flow_runs: {
            flow_versions: { flows: { name: "Avans talebi" } },
            employees: { first_name: "Ayşe", last_name: "Demir" },
          },
        },
      ],
      policies: [{ id: "p1", name: "Uzaktan çalışma", policy_versions: [{ version: 2 }] }],
      policy_acks: [{ policy_id: "p1", version: 1, acked_at: "2026-01-05T09:00:00Z" }],
      document_acks: [],
    },
  });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await signIn(page);
  await page.goto(`/ornek-tekstil/personel/${id}?sekme=kayitlar`);
  await expect(page.getByText("Yıllık izin talebi")).toBeVisible();
  await expect(page.getByText("Temel İSG eğitimi")).toHaveCount(2);
  // Only the latest record of a training is judged.
  await expect(page.getByText(/Süresi doldu/)).toHaveCount(1);
  await expect(page.getByText("Avans talebi")).toBeVisible();
  await expect(page.getByText("Onay bekliyor")).toHaveCount(2);
  await expect(page.getByText(/Can Öztürk/)).toBeVisible();
  await expect(page.getByText("Çalışma kuralları")).toBeVisible();
  await expect(page.getByText("2026 ikinci yarı")).toBeVisible();
  await expect(page.getByText("3,6")).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/records.png" });
});

test("the personnel card prints an ID card", async ({ page }) => {
  const id = "00000000-0000-4000-a000-0000000000e5";
  await mockBackend(page, {
    rpc: {
      my_permissions: [
        "panel.access",
        "employees.view",
        "employees.edit",
        "employees.personal.view",
      ],
    },
    tables: {
      employees: [
        {
          id,
          first_name: "Burak",
          last_name: "Şahin",
          employee_no: "31",
          status: "active",
          hire_date: "2024-03-01",
          position_id: null,
          title: "Satış Uzmanı",
        },
      ],
      employee_personal: [{ employee_id: id, mobile_phone: "+905324812064" }],
    },
  });
  await signIn(page);
  await page.goto(`/ornek-tekstil/personel/${id}`);
  await page.getByRole("button", { name: "Kimlik kartı" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Sicil no")).toBeVisible();
  await expect(dialog.getByText("31", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("img", { name: "Rehbere ekleme QR kodu" })).toBeVisible();
  await expect(dialog.getByText("+905324812064")).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-results/id-card.png" });
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "PDF indir" }).click();
  await (await download).saveAs("test-results/id-card.pdf");
});

test("the trainings page offers the statutory repeat period", async ({ page }) => {
  await mockBackend(page, {
    rpc: {
      my_features: ["flows", "training"],
      my_permissions: ["panel.access", "employees.training.view", "employees.training.edit"],
    },
    tables: { tenant_profiles: [{ hazard_class: "medium" }], trainings: [], training_records: [] },
  });
  await signIn(page);
  await page.goto("/ornek-tekstil/egitimler");
  await expect(page.getByText(/en geç 24 ayda bir/)).toBeVisible();
  await page.getByRole("button", { name: "Forma doldur" }).click();
  await expect(page.getByLabel("Geçerlilik (ay, isteğe bağlı)")).toHaveValue("24");
});

test("an ending contract is extended and missing details are asked for by message", async ({
  page,
}) => {
  const id = "00000000-0000-4000-a000-0000000000e3";
  const chat = "00000000-0000-4000-a000-0000000000c3";
  const ends = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
  const calls = await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "employees.view", "employees.edit"],
      my_features: ["flows", "chat"],
      chat_start: chat,
      chat_people: [{ user_id: "00000000-0000-4000-a000-0000000000f3" }],
      chat_list: [{ ...CHAT_DIRECT, id: chat }],
    },
    tables: {
      employees: [
        {
          id,
          user_id: "00000000-0000-4000-a000-0000000000f3",
          first_name: "Elif",
          last_name: "Şahin",
          employee_no: "19",
          status: "active",
          hire_date: "2025-01-06",
          contract_type: "fixed_term",
          contract_end_date: ends,
          position_id: null,
        },
      ],
    },
  });
  await signIn(page);
  await page.goto(`/ornek-tekstil/personel/${id}`);
  await page.getByRole("button", { name: "Uzat", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Yeni bitiş tarihi").fill("2030-12-31");
  await dialog.getByRole("button", { name: "Süreyi uzat" }).click();
  await expect.poll(() => calls["PATCH employees"]).toEqual([{ contract_end_date: "2030-12-31" }]);
  await page.getByRole("button", { name: "Uzat", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Süresize çevir" }).click();
  await expect.poll(() => calls["PATCH employees"]).toContainEqual({ contract_type: "indefinite" });
  await page.screenshot({ path: "test-results/shortcuts.png", fullPage: true });
  await page.goto(`/ornek-tekstil/personel/${id}?sekme=organizasyon`);
  await expect(page.getByRole("listitem").filter({ hasText: "İşe giriş" }).last()).toBeVisible();
  await page.screenshot({ path: "test-results/history.png", fullPage: true });
  await page.goto(`/ornek-tekstil/personel/${id}`);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.screenshot({ path: "test-results/shortcuts-narrow.png", fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });
  const lists = calls.chat_list?.length ?? 0;
  await page.getByRole("button", { name: "Kişiden mesajla iste" }).click();
  await page.waitForURL(`**/sohbet/${chat}`);
  await expect(page.getByRole("textbox").last()).toHaveValue(/eksik: İş e-postası/);
  expect(calls.chat_list!.length).toBeGreaterThan(lists);
  expect(calls.chat_start![0]).toMatchObject({
    p_users: ["00000000-0000-4000-a000-0000000000f3"],
  });
});

test("no chat request is offered for someone without panel access", async ({ page }) => {
  const id = "00000000-0000-4000-a000-0000000000e4";
  await mockBackend(page, {
    rpc: {
      my_permissions: ["panel.access", "employees.view", "employees.edit"],
      my_features: ["flows", "chat"],
      chat_people: [],
    },
    tables: {
      employees: [
        {
          id,
          user_id: "00000000-0000-4000-a000-0000000000f4",
          first_name: "Can",
          last_name: "Öz",
          employee_no: "20",
          status: "active",
          hire_date: "2025-01-06",
          position_id: null,
        },
      ],
    },
  });
  await signIn(page);
  await page.goto(`/ornek-tekstil/personel/${id}`);
  await expect(page.getByRole("button", { name: "İş e-postası ekle" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Kişiden mesajla iste" })).toHaveCount(0);
});
