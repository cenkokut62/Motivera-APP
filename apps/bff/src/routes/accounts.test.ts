import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { SendMail } from "../mail";
import type { SendSms } from "../sms";
import { tempCodeHash } from "../temp-code";
import type { AccountsBackend } from "./accounts";

const CARD = "2c9d4e1f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const card = {
  employee: {
    first_name: "Mehmet",
    last_name: "Kaya",
    work_email: " Mehmet.Kaya@KayaTekstil.com.tr",
  },
  personal: { mobile_phone: "+905321234567" },
};

function setup(overrides: Partial<AccountsBackend> = {}, sms: SendSms | null = null) {
  const backend: AccountsBackend = {
    caller: vi.fn(async () => ({ actorId: "a1", tenantId: "t1", tenantName: "Kaya Tekstil" })),
    resolveAccount: vi.fn(async () => ({ result: "new" as const, userId: null })),
    createUser: vi.fn(async () => "u2"),
    deleteUser: vi.fn(async () => undefined),
    createCard: vi.fn(async () => ({ id: CARD })),
    cardWithoutAccount: vi.fn(async () => ({
      email: "mehmet.kaya@kayatekstil.com.tr",
      phone: "+905321234567",
      fullName: "Mehmet Kaya",
    })),
    linkAccount: vi.fn(async () => "ok" as const),
    issueCode: vi.fn(async () => ({
      userId: "u2",
      email: "mehmet.kaya@kayatekstil.com.tr",
      phone: "905321234567",
      tenantName: "Kaya Tekstil",
    })),
    markNotified: vi.fn(async () => undefined),
    recordSmsDelivery: vi.fn(async () => undefined),
    setLoginPhone: vi.fn(async () => "ok" as const),
    unnotified: vi.fn(async () => []),
    ...overrides,
  };
  const sendMail = vi.fn(async () => undefined);
  const app = createApp({
    signup: null,
    auth: null,
    accounts: backend,
    tempCodeSecret: "test-secret",
    sendMail: sendMail as unknown as SendMail,
    sendSms: sms,
    allowedOrigins: ["https://panel.motivera.app"],
    panelUrl: "https://panel.motivera.app",
    sleep: async () => undefined,
  });
  return { app, backend, sendMail };
}

const post = (
  app: ReturnType<typeof createApp>,
  path: string,
  payload: unknown = {},
  token = "at",
) =>
  app.request(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
const create = (app: ReturnType<typeof createApp>, payload: unknown = card, token = "at") =>
  post(app, "/v1/tenants/kaya-tekstil/employees", payload, token);

describe("POST /v1/tenants/:slug/employees", () => {
  it("opens the card with a new account and e-mails a 6-digit code stored only as a hash", async () => {
    const { app, backend, sendMail } = setup();
    const res = await create(app);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: CARD, account: "created", notice: "sent" });
    expect(backend.resolveAccount).toHaveBeenCalledWith(
      "mehmet.kaya@kayatekstil.com.tr",
      "+905321234567",
    );
    expect(backend.createUser).toHaveBeenCalledWith({
      email: "mehmet.kaya@kayatekstil.com.tr",
      phone: "+905321234567",
      fullName: "Mehmet Kaya",
    });
    expect(backend.createCard).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: "a1", tenantId: "t1", userId: "u2", newAccount: true }),
    );
    const [, key, vars] = sendMail.mock.calls[0] as unknown as [string, string, { code: string }];
    expect(key).toBe("account_created");
    expect(vars.code).toMatch(/^\d{6}$/);
    const hash = (backend.issueCode as ReturnType<typeof vi.fn>).mock.calls[0]![3];
    expect(hash).toBe(tempCodeHash("test-secret", vars.code));
    expect(hash).not.toContain(vars.code);
    expect(backend.markNotified).toHaveBeenCalledWith("u2", null, undefined);
  });

  it("refuses a caller without employees.create + members.invite in this firm (another firm's session)", async () => {
    const { app, backend } = setup({ caller: vi.fn(async () => null) });
    const res = await create(app);
    expect(res.status).toBe(403);
    expect(backend.caller).toHaveBeenCalledWith("at", "kaya-tekstil");
    expect(backend.resolveAccount).not.toHaveBeenCalled();
    expect(backend.createUser).not.toHaveBeenCalled();
  });

  it("refuses without a session", async () => {
    const { app } = setup();
    expect((await create(app, card, "")).status).toBe(403);
  });

  it("an e-mail or phone of another account: one generic conflict, nothing created", async () => {
    const { app, backend } = setup({
      resolveAccount: vi.fn(async () => ({ result: "conflict" as const, userId: null })),
    });
    const res = await create(app);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "account_conflict" });
    expect(backend.createUser).not.toHaveBeenCalled();
    expect(backend.createCard).not.toHaveBeenCalled();
  });

  it("links an existing account (both identifiers match): no code, a 'member_added' notice", async () => {
    const { app, backend, sendMail } = setup({
      resolveAccount: vi.fn(async () => ({ result: "existing" as const, userId: "u7" })),
    });
    const res = await create(app);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: CARD, account: "linked" });
    expect(backend.createUser).not.toHaveBeenCalled();
    expect(backend.createCard).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u7", newAccount: false }),
    );
    expect(backend.issueCode).not.toHaveBeenCalled();
    expect(sendMail).toHaveBeenCalledWith("mehmet.kaya@kayatekstil.com.tr", "member_added", {
      tenantName: "Kaya Tekstil",
      loginUrl: "https://panel.motivera.app/kaya-tekstil",
    });
  });

  it("compensation: the new account is deleted when the card fails", async () => {
    const { app, backend, sendMail } = setup({
      createCard: vi.fn(async () => ({
        error: {
          code: "23505",
          message: 'duplicate key value violates unique constraint "employees_no_idx"',
        },
      })),
    });
    const res = await create(app);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("23505");
    expect(backend.deleteUser).toHaveBeenCalledWith("u2");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("compensation also runs when the database call throws", async () => {
    const { app, backend } = setup({
      createCard: vi.fn(async () => {
        throw new Error("network");
      }),
    });
    expect((await create(app)).status).toBe(400);
    expect(backend.deleteUser).toHaveBeenCalledWith("u2");
  });

  it("an existing account is never deleted when its card fails", async () => {
    const { app, backend } = setup({
      resolveAccount: vi.fn(async () => ({ result: "existing" as const, userId: "u7" })),
      createCard: vi.fn(async () => ({ error: { code: "23505", message: "dup" } })),
    });
    await create(app);
    expect(backend.deleteUser).not.toHaveBeenCalled();
  });

  it("a failed e-mail keeps the card and the account and records send_failed", async () => {
    const { app, backend, sendMail } = setup();
    sendMail.mockRejectedValueOnce(new Error("resend 500"));
    const res = await create(app);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: CARD, account: "created", notice: "send_failed" });
    expect(backend.deleteUser).not.toHaveBeenCalled();
    expect(backend.markNotified).toHaveBeenCalledWith("u2", "send_failed", undefined);
  });

  it("no e-mail: the account is still created and the card shows no_email", async () => {
    const { app, backend, sendMail } = setup({
      issueCode: vi.fn(async () => ({
        userId: "u2",
        email: null,
        phone: "905321234567",
        tenantName: "Kaya Tekstil",
      })),
    });
    const res = await create(app, { employee: { first_name: "Ali" }, personal: card.personal });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: CARD, account: "created", notice: "no_email" });
    expect(backend.createUser).toHaveBeenCalledWith(expect.objectContaining({ email: null }));
    expect(sendMail).not.toHaveBeenCalled();
    expect(backend.markNotified).toHaveBeenCalledWith("u2", "no_email", undefined);
  });

  it("sends the SMS text through sendSms when a provider exists", async () => {
    const sms = vi.fn(async () => "104525848");
    const { app, backend } = setup({}, sms);
    await create(app);
    expect(backend.markNotified).toHaveBeenCalledWith("u2", null, "104525848");
    expect(sms).toHaveBeenCalledWith(
      "+905321234567",
      expect.stringMatching(
        /^Kaya Tekstil firmasında personel hesabınız açıldı\. Geçici kodunuz: \d{6} \(7 gün geçerli\)\./,
      ),
    );
  });

  it("a card without a valid mobile phone is refused before any account work", async () => {
    const { app, backend } = setup();
    const res = await create(app, { employee: card.employee, personal: {} });
    expect(res.status).toBe(400);
    expect(backend.resolveAccount).not.toHaveBeenCalled();
  });
});

describe("temporary code resend and bulk notices", () => {
  it("'Yeni geçici kod gönder' issues a new code (the old one is replaced) and mails it", async () => {
    const { app, backend, sendMail } = setup();
    const res = await post(app, `/v1/tenants/kaya-tekstil/employees/${CARD}/temp-code`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ notice: "sent" });
    expect(backend.issueCode).toHaveBeenCalledWith("a1", "t1", CARD, expect.any(String));
    expect(sendMail).toHaveBeenCalledOnce();
  });

  it("no pending account (password already set, other firm, left): 404", async () => {
    const { app } = setup({ issueCode: vi.fn(async () => null) });
    const res = await post(app, `/v1/tenants/kaya-tekstil/employees/${CARD}/temp-code`);
    expect(res.status).toBe(404);
  });

  it("bulk sends at most 25 per call and reports what is left", async () => {
    const ids = Array.from({ length: 30 }, (_, i) => `id-${i}`);
    const { app, backend } = setup({ unnotified: vi.fn(async () => ids) });
    const res = await post(app, "/v1/tenants/kaya-tekstil/account-notices");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 25, no_email: 0, send_failed: 0, remaining: 5 });
    expect(backend.issueCode).toHaveBeenCalledTimes(25);
  });

  it("sends only to the chosen people who wait", async () => {
    const other = "3d0e5f2a-6b7c-4d8e-9f0a-1b2c3d4e5f60";
    const { app, backend } = setup({ unnotified: vi.fn(async () => [CARD, "id-2"]) });
    const res = await post(app, "/v1/tenants/kaya-tekstil/account-notices", { ids: [CARD, other] });
    expect(await res.json()).toEqual({ sent: 1, no_email: 0, send_failed: 0, remaining: 0 });
    expect(backend.issueCode).toHaveBeenCalledTimes(1);
  });

  it("never turns an empty or broken choice into everyone", async () => {
    const { app, backend } = setup({ unnotified: vi.fn(async () => [CARD]) });
    const empty = await post(app, "/v1/tenants/kaya-tekstil/account-notices", { ids: [] });
    expect(await empty.json()).toEqual({ sent: 0, no_email: 0, send_failed: 0, remaining: 0 });
    for (const ids of [CARD, [1], ["x"], null])
      expect((await post(app, "/v1/tenants/kaya-tekstil/account-notices", { ids })).status).toBe(
        400,
      );
    expect(backend.issueCode).not.toHaveBeenCalled();
  });
});

describe("POST /v1/tenants/:slug/employees/import", () => {
  const importRows = (app: ReturnType<typeof createApp>, rows: unknown, token = "at") =>
    post(app, "/v1/tenants/kaya-tekstil/employees/import", { rows }, token);

  it("opens each card and account without sending a code, row by row", async () => {
    const { app, backend, sendMail } = setup({
      createCard: vi
        .fn()
        .mockResolvedValueOnce({ id: CARD })
        .mockResolvedValueOnce({ error: { code: "23505", message: "Sicil no kullanılıyor" } }),
    });
    const res = await importRows(app, [card, card, { employee: {}, personal: {} }]);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      results: [
        { id: CARD, account: "created" },
        { error: "save_failed", code: "23505", message: "Sicil no kullanılıyor" },
        { error: "validation" },
      ],
    });
    expect(backend.issueCode).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
    // The failed row's new account is removed again.
    expect(backend.deleteUser).toHaveBeenCalledTimes(1);
  });

  it("marks imported rows so they do not count as new hires, and only imports", async () => {
    const createCard = vi.fn(async () => ({ id: CARD }));
    const { app } = setup({ createCard });
    await importRows(app, [{ ...card, employee: { ...card.employee } }]);
    await post(
      app,
      "/v1/tenants/kaya-tekstil/employees",
      { ...card, employee: { ...card.employee, imported: true } },
      "at",
    );
    const sent = createCard.mock.calls.map((c) => JSON.stringify(c).includes('"imported":true'));
    expect(sent).toEqual([true, false]);
  });

  it("takes 1 to 25 rows and only from a caller who may open cards", async () => {
    const { app } = setup();
    expect((await importRows(app, [])).status).toBe(400);
    expect((await importRows(app, Array(26).fill(card))).status).toBe(400);
    expect((await importRows(app, "x")).status).toBe(400);
    const denied = setup({ caller: vi.fn(async () => null) });
    expect((await importRows(denied.app, [card])).status).toBe(403);
    expect(denied.backend.createCard).not.toHaveBeenCalled();
  });
});

describe("Giriş numarasını güncelle", () => {
  it("moves the sign-in phone and reports a taken number", async () => {
    const { app, backend } = setup();
    const path = `/v1/tenants/kaya-tekstil/employees/${CARD}/login-phone`;
    expect((await post(app, path)).status).toBe(200);
    expect(backend.setLoginPhone).toHaveBeenCalledWith("a1", "t1", CARD);
    vi.mocked(backend.setLoginPhone).mockResolvedValueOnce("taken");
    const res = await post(app, path);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "phone_taken" });
  });
});

describe("POST /v1/tenants/:slug/employees/:employeeId/account", () => {
  const path = `/v1/tenants/kaya-tekstil/employees/${CARD}/account`;

  it("opens a new account for a card without one and sends the first code", async () => {
    const { app, backend, sendMail } = setup();
    const res = await post(app, path);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ account: "created", notice: "sent" });
    expect(backend.linkAccount).toHaveBeenCalledWith(
      expect.objectContaining({ employeeId: CARD, userId: "u2", newAccount: true }),
    );
    expect(sendMail).toHaveBeenCalledOnce();
  });

  it("links the person's own account without a code", async () => {
    const { app, backend } = setup({
      resolveAccount: vi.fn(async () => ({ result: "existing" as const, userId: "u9" })),
    });
    expect(await (await post(app, path)).json()).toEqual({ account: "linked" });
    expect(backend.createUser).not.toHaveBeenCalled();
    expect(backend.issueCode).not.toHaveBeenCalled();
  });

  it("removes the new account when the card cannot take it", async () => {
    const { app, backend } = setup({ linkAccount: vi.fn(async () => "not_found" as const) });
    expect((await post(app, path)).status).toBe(404);
    expect(backend.deleteUser).toHaveBeenCalledWith("u2");
  });

  it("never deletes an existing account that is already on another card", async () => {
    const { app, backend } = setup({
      resolveAccount: vi.fn(async () => ({ result: "existing" as const, userId: "u9" })),
      linkAccount: vi.fn(async () => "taken" as const),
    });
    expect((await post(app, path)).status).toBe(409);
    expect(backend.deleteUser).not.toHaveBeenCalled();
  });

  it("asks for a phone first, and hides cards the caller cannot open", async () => {
    const none = setup({
      cardWithoutAccount: vi.fn(async () => ({
        email: null,
        phone: null,
        fullName: "Mehmet Kaya",
      })),
    });
    expect((await post(none.app, path)).status).toBe(400);
    const hidden = setup({ cardWithoutAccount: vi.fn(async () => null) });
    expect((await post(hidden.app, path)).status).toBe(404);
    expect(hidden.backend.createUser).not.toHaveBeenCalled();
  });
});
