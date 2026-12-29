import { type PlanRecord, planFromRecord, publicPlan } from "@motivera/shared";
import { createHash, randomBytes } from "node:crypto";
import { type SupabaseClient, createClient } from "@supabase/supabase-js";
import type { AccountsBackend, IssuedCode } from "./routes/accounts";
import type { AuthBackend } from "./routes/auth";
import type { BillingBackend } from "./routes/billing";
import type { BankTransferBackend } from "./routes/bank-transfer";
import type { LifecycleBackend, TenantNotice } from "./routes/cron";
import type { PlanRow, PlansBackend } from "./routes/hq-plans";
import type { ApprovalLinkBackend } from "./routes/approval-link";
import type { HookRow } from "./hooks";
import type { FirmApiBackend } from "./routes/firm-api";
import type { OutboxBackend } from "./routes/outbox";
import type { HqBillingBackend } from "./routes/hq-billing";
import type { LoadLocale, LoadTemplate } from "./mail";
import type { ReferenceSource } from "./reference-lists";
import type { SecurityBackend } from "./security";
import type { HqPermissionCheck } from "./routes/hq-sms";
import type { HqStaffBackend } from "./routes/hq-staff";
import type { MobileBackend } from "./routes/mobile";
import type { SignupBackend } from "./routes/signup";
import type { TenantInviteBackend } from "./routes/tenant-invite";

export function createSupabaseBackend(
  url: string,
  publishableKey: string,
  secretKey: string,
): SignupBackend {
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  // Public client for signUp so Supabase checks the Turnstile token and sends the confirmation e-mail.
  const publicClient = createClient(url, publishableKey, opts);
  const admin = createClient(url, secretKey, opts);

  return {
    async conflicts(slug, phone, emailDomain) {
      const { data, error } = await admin.rpc("signup_conflicts", {
        p_slug: slug,
        p_phone: phone,
        p_email_domain: emailDomain,
      });
      if (error) throw error;
      return (data as string[] | null) ?? [];
    },

    async signUp({ email, password, fullName, captchaToken, redirectTo }) {
      const { data, error } = await publicClient.auth.signUp({
        email,
        password,
        options: { captchaToken, emailRedirectTo: redirectTo, data: { full_name: fullName } },
      });
      if (error) {
        if (error.code === "captcha_failed") return { error: "captcha_failed" };
        if (error.status === 429) return { error: "rate_limited" };
        if (error.code === "user_already_exists" || error.code === "email_exists")
          return { error: "email_taken" };
        throw error;
      }
      // With e-mail confirmation on, an existing address returns a placeholder user without identities.
      if (!data.user || data.user.identities?.length === 0) return { error: "email_taken" };
      return { userId: data.user.id };
    },

    async createTenant(t) {
      const { error } = await admin.rpc("create_tenant_signup", {
        p_owner_user_id: t.userId,
        p_company_name: t.companyName,
        p_slug: t.slug,
        p_owner_phone: t.phone,
        p_email_domain: t.emailDomain,
        p_is_personal_email: t.isPersonalEmail,
        p_employee_range: t.employeeRange,
        p_sector: t.sector,
        p_title: t.title,
        p_referral_source: t.referralSource,
        p_terms_version: t.termsVersion,
        p_marketing_consent: t.marketingConsent,
      });
      if (error) throw error;
    },

    async deleteUser(userId) {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error) throw error;
    },
  };
}

export function createSupabaseAuthBackend(
  url: string,
  publishableKey: string,
  secretKey: string,
): AuthBackend {
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secretKey, opts);
  // A fresh public client per call: signIn would otherwise keep a session on a shared client.
  const publicClient = (accessToken?: string) =>
    createClient(url, publishableKey, {
      ...opts,
      global: accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : undefined,
    });

  return {
    async tenantName(slug) {
      const { data, error } = await admin
        .from("tenants")
        .select("name")
        .eq("slug", slug)
        .not("status", "in", "(anonymization_ready,anonymized)")
        .maybeSingle();
      if (error) throw error;
      if (data) return data.name;
      // Sent e-mails may still carry an address the firm has given up.
      const old = await admin
        .from("tenant_old_slugs")
        .select("tenant:tenants!inner(name, status)")
        .eq("slug", slug)
        .gt("redirects_until", new Date().toISOString())
        .maybeSingle<{ tenant: { name: string; status: string } }>();
      if (old.error) throw old.error;
      const tenant = old.data?.tenant;
      return tenant && !["anonymization_ready", "anonymized"].includes(tenant.status)
        ? tenant.name
        : null;
    },

    async lockedUntil(email) {
      const { data, error } = await admin.rpc("login_locked_until", { p_email: email });
      if (error) throw error;
      return data ? new Date(data as string) : null;
    },

    async recordFailure(email) {
      const { data, error } = await admin.rpc("login_failed", { p_email: email }).single();
      if (error) throw error;
      const row = data as { locked_until: string | null; notify: boolean };
      return {
        lockedUntil: row.locked_until ? new Date(row.locked_until) : null,
        notify: row.notify,
      };
    },

    async recordSuccess(email) {
      const { error } = await admin.rpc("login_succeeded", { p_email: email });
      if (error) throw error;
    },

    async signIn({ email, phone, password, captchaToken, userAgent }) {
      const options = { captchaToken };
      // The session is named after the person's device in their list of open sessions, not after this server.
      const client = userAgent
        ? createClient(url, publishableKey, {
            ...opts,
            global: { headers: { "User-Agent": userAgent } },
          })
        : publicClient();
      const { data, error } = await client.auth.signInWithPassword(
        email ? { email, password, options } : { phone: phone!, password, options },
      );
      if (error) {
        if (error.code === "captcha_failed") return { error: "captcha_failed" };
        if (error.code === "email_not_confirmed") return { error: "email_not_confirmed" };
        if (error.code === "invalid_credentials") return { error: "invalid_credentials" };
        if (error.status === 429) return { error: "rate_limited" };
        throw error;
      }
      return {
        userId: data.user.id,
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
      };
    },

    async verifyTempCode({ email, phone, codeHash, ticketHash }) {
      const { data, error } = await admin.rpc("verify_temp_code", {
        p_email: email ?? null,
        p_phone: phone ?? null,
        p_code_hash: codeHash,
        p_ticket_hash: ticketHash,
      });
      if (error) throw error;
      return data as "ok" | "invalid" | "revoked";
    },

    async ticketUser(ticketHash) {
      const { data, error } = await admin.rpc("temp_code_ticket_user", {
        p_ticket_hash: ticketHash,
      });
      if (error) throw error;
      return (data as string | null) ?? null;
    },

    async setPassword(userId, password) {
      const { error } = await admin.auth.admin.updateUserById(userId, { password });
      if (!error) return "ok";
      if (error.code === "weak_password" || error.status === 422) return "weak_password";
      throw error;
    },

    async setOwnPassword(accessToken, password) {
      // Raw call: supabase-js updateUser needs a stored session, and this is a one-off token.
      const res = await fetch(`${url}/auth/v1/user`, {
        method: "PUT",
        headers: {
          apikey: publishableKey,
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ password }),
      });
      if (res.ok) return "ok";
      const err = (await res.json().catch(() => ({}))) as { error_code?: string; code?: string };
      const code = err.error_code ?? err.code;
      // insufficient_aal: the person has an authenticator app and this session (mobile) has not entered its code.
      if (code === "reauthentication_needed" || code === "insufficient_aal") return "reauth_needed";
      if (code === "weak_password" || code === "same_password" || res.status === 422)
        return "weak_password";
      throw new Error(`change password: HTTP ${res.status}`);
    },

    async hasMobileCard(userId) {
      const { data, error } = await admin
        .from("employees")
        .select("id")
        .eq("user_id", userId)
        .neq("status", "left")
        .limit(1);
      if (error) throw error;
      return data.length > 0;
    },

    async resetPasswordCode(phone, codeHash) {
      const { data, error } = await admin
        .rpc("reset_code_by_phone", { p_phone: phone, p_code_hash: codeHash })
        .maybeSingle<{ user_id: string; phone: string; tenant_name: string }>();
      if (error) throw error;
      return data
        ? {
            userId: data.user_id,
            phone: data.phone,
            tenantName: data.tenant_name,
            locale: await localeOfUser(admin, data.user_id),
          }
        : null;
    },

    async resendTempCode(phone, codeHash) {
      const { data, error } = await admin
        .rpc("resend_temp_code", { p_phone: phone, p_code_hash: codeHash })
        .maybeSingle<{ user_id: string; phone: string; tenant_name: string }>();
      if (error) throw error;
      return data
        ? {
            userId: data.user_id,
            phone: data.phone,
            tenantName: data.tenant_name,
            locale: await localeOfUser(admin, data.user_id),
          }
        : null;
    },

    async markNotified(userId, err, smsOrderId) {
      const { error } = await admin.rpc("mark_temp_code_notified", {
        p_user_id: userId,
        p_error: err,
        p_sms_order_id: smsOrderId ?? null,
      });
      if (error) throw error;
    },

    async finishTempCode(userId) {
      const { error } = await admin.rpc("finish_temp_code", { p_user_id: userId });
      if (error) throw error;
    },

    async hasPanel(accessToken) {
      const client = publicClient(accessToken);
      // RLS: the person's own tenants; panel_access then checks panel.access in each.
      const { data, error } = await client.from("tenants").select("slug");
      if (error) throw error;
      const checks = await Promise.all(
        data.map((t) => client.rpc("panel_access", { p_slug: t.slug }).maybeSingle()),
      );
      for (const c of checks) if (c.error) throw c.error;
      return checks.some((c) => c.data);
    },

    async hqAccess(accessToken) {
      // RLS: a user reads only their own hq_staff row before 2FA.
      const { data, error } = await publicClient(accessToken)
        .from("hq_staff")
        .select("user_id")
        .maybeSingle();
      if (error) throw error;
      return data !== null;
    },

    async sessionUser(accessToken) {
      const { data, error } = await admin.auth.getUser(accessToken);
      if (error || !data.user) return null;
      return {
        userId: data.user.id,
        email: data.user.email ?? null,
        phone: data.user.phone || null,
      };
    },

    async startOwnerTransfer(accessToken, userId, slug, employeeId) {
      // As the person: owned_tenant also asks for their second factor.
      const owned = await publicClient(accessToken).rpc("owned_tenant", { p_slug: slug });
      if (owned.error) throw owned.error;
      if (!owned.data) return { error: "forbidden" };
      const { data, error } = await admin.rpc("start_owner_transfer", {
        p_actor: userId,
        p_slug: slug,
        p_employee_id: employeeId,
      });
      if (error?.code === "42501") return { error: "forbidden" };
      // P0001 texts are Turkish and written for the person.
      if (error?.code === "P0001") return { error: "refused", message: error.message };
      if (error) throw error;
      return { until: data as string };
    },

    async signOut(accessToken) {
      const { error } = await admin.auth.admin.signOut(accessToken, "local");
      if (error) throw error;
    },

    async recover({ email, captchaToken, redirectTo }) {
      const { error } = await publicClient().auth.resetPasswordForEmail(email, {
        captchaToken,
        redirectTo,
      });
      if (!error) return "ok";
      if (error.code === "captcha_failed") return "captcha_failed";
      if (error.status === 429) return "rate_limited";
      throw error;
    },
  };
}

export function createSupabaseTenantInviteBackend(
  url: string,
  secretKey: string,
): TenantInviteBackend {
  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return {
    async conflicts(slug, emailDomain) {
      const { data, error } = await admin.rpc("signup_conflicts", {
        p_slug: slug,
        p_phone: "",
        p_email_domain: emailDomain,
      });
      if (error) throw error;
      return (data as string[] | null) ?? [];
    },
    async create(i) {
      const { data, error } = await admin.rpc("create_tenant_invite", {
        p_actor: i.actorId,
        p_company_name: i.companyName,
        p_slug: i.slug,
        p_owner_name: i.ownerName,
        p_owner_email: i.ownerEmail,
        p_token_hash: i.tokenHash,
      });
      if (error) throw error;
      return data as { id: string } | { error: "slug" | "invited" };
    },
    async renew(actorId, id, tokenHash) {
      const { data, error } = await admin.rpc("renew_tenant_invite", {
        p_actor: actorId,
        p_id: id,
        p_token_hash: tokenHash,
      });
      if (error) throw error;
      const row = data as
        | { error: "slug" }
        | { company_name: string; owner_name: string; owner_email: string }
        | null;
      if (!row || "error" in row) return row;
      return {
        companyName: row.company_name,
        ownerName: row.owner_name,
        ownerEmail: row.owner_email,
      };
    },
    async find(tokenHash) {
      const { data, error } = await admin
        .rpc("tenant_invite", { p_token_hash: tokenHash })
        .maybeSingle<{
          company_name: string;
          slug: string;
          owner_name: string;
          owner_email: string;
          has_account: boolean;
          has_phone: boolean;
        }>();
      if (error) throw error;
      return (
        data && {
          companyName: data.company_name,
          slug: data.slug,
          ownerName: data.owner_name,
          ownerEmail: data.owner_email,
          hasAccount: data.has_account,
          hasPhone: data.has_phone,
        }
      );
    },
    async createUser({ email, password, fullName }) {
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password,
        // The link reached this address, so it is confirmed.
        email_confirm: true,
        user_metadata: { full_name: fullName },
      });
      if (!error) return { userId: data.user.id };
      if (error.code === "email_exists") return { error: "email_exists" };
      if (error.code === "weak_password") return { error: "weak_password" };
      throw error;
    },
    async accept(i) {
      const { data, error } = await admin.rpc("accept_tenant_invite", {
        p_token_hash: i.tokenHash,
        p_user_id: i.userId,
        p_phone: i.phone,
        p_email_domain: i.emailDomain,
        p_is_personal_email: i.isPersonalEmail,
        p_employee_range: i.employeeRange,
        p_sector: i.sector,
        p_title: i.title,
        p_terms_version: i.termsVersion,
        p_marketing_consent: i.marketingConsent,
      });
      if (error) throw error;
      return data as string;
    },
    async deleteUser(userId) {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error) throw error;
    },
  };
}

export function createSupabaseHqStaffBackend(
  url: string,
  publishableKey: string,
  secretKey: string,
): HqStaffBackend {
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secretKey, opts);

  return {
    async findUser(email) {
      const { data, error } = await admin
        .from("user_profiles")
        .select("user_id, activated")
        .eq("email", email)
        .maybeSingle();
      if (error) throw error;
      return data ? { id: data.user_id, activated: data.activated } : null;
    },

    async inviteUser({ email, fullName, redirectTo }) {
      const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
        data: { full_name: fullName },
        redirectTo,
      });
      if (!error) return { userId: data.user.id };
      if (error.status === 429) return { error: "rate_limited" };
      if (error.code === "email_exists" || error.status === 422) return { error: "email_exists" };
      throw error;
    },

    async inviterId(accessToken, roleIds) {
      const { data: auth, error: authError } = await admin.auth.getUser(accessToken);
      if (authError || !auth.user) return null;
      // Runs as the inviter: is_hq() reads the aal claim of their own token.
      const asUser = createClient(url, publishableKey, {
        ...opts,
        global: { headers: { Authorization: `Bearer ${accessToken}` } },
      });
      const { data, error } = await asUser.rpc("hq_invite_check", { p_role_ids: roleIds });
      if (error) throw error;
      return data === true ? auth.user.id : null;
    },

    async addStaff(userId, roleIds, actorId) {
      const { data, error } = await admin.rpc("add_hq_staff", {
        p_user_id: userId,
        p_role_ids: roleIds,
        p_actor: actorId,
      });
      if (error) throw error;
      return data as boolean;
    },

    async staffRoleIds(userId) {
      // No row when the user is not HQ staff.
      const { data, error } = await admin.rpc("hq_staff_role_ids", { p_user_id: userId });
      if (error) throw error;
      return data as string[] | null;
    },

    async resetSecondFactor(userId, actorId) {
      const { data, error } = await admin.auth.admin.mfa.listFactors({ userId });
      if (error) throw error;
      for (const f of data.factors) {
        const res = await admin.auth.admin.mfa.deleteFactor({ userId, id: f.id });
        if (res.error) throw res.error;
      }
      const log = await admin.rpc("hq_second_factor_reset", {
        p_user_id: userId,
        p_actor: actorId,
      });
      if (log.error) throw log.error;
    },
  };
}

/** camelCase plan fields to columns (only the keys given). */
function planColumns(p: Partial<PlanRow>) {
  const map: Record<string, string> = {
    name: "name",
    description: "description",
    monthlyPrice: "monthly_price",
    yearlyPrice: "yearly_price",
    minSeats: "min_seats",
    storageGb: "storage_gb",
    smsPerMonth: "sms_per_month",
    flowLimit: "flow_limit",
    isActive: "is_active",
    features: "features",
    tagline: "tagline",
    badge: "badge",
    isFeatured: "is_featured",
    sortOrder: "sort_order",
    highlights: "highlights",
    polarMonthlyProductId: "polar_monthly_product_id",
    polarYearlyProductId: "polar_yearly_product_id",
  };
  return Object.fromEntries(
    Object.entries(p)
      .filter(([k, v]) => k in map && v !== undefined)
      .map(([k, v]) => [map[k], v]),
  );
}

export function createSupabaseHqPermissionCheck(
  url: string,
  publishableKey: string,
): HqPermissionCheck {
  return async (accessToken, key) => {
    // Runs as the caller: my_hq_permissions reads the aal claim of their own token.
    const asUser = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    const { data, error } = await asUser.rpc("my_hq_permissions");
    return !error && ((data ?? []) as string[]).includes(key);
  };
}

/** HQ's text of a system e-mail. Gives up after a second: the mail then leaves with the default text. */
export function createSupabaseTemplateLoader(url: string, secretKey: string): LoadTemplate {
  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return async (key) => {
    const { data, error } = await admin
      .rpc("email_template", { p_key: key })
      .abortSignal(AbortSignal.timeout(1000))
      .maybeSingle();
    if (error) throw new Error(error.code || "unreachable");
    return data as Awaited<ReturnType<LoadTemplate>>;
  };
}

/** A person's chosen language; none, or a failed read, is Turkish and never holds a message back. */
async function localeOfUser(admin: SupabaseClient, userId: string) {
  const { data } = await admin
    .from("user_profiles")
    .select("locale")
    .eq("user_id", userId)
    .maybeSingle();
  return (data as { locale?: string | null } | null)?.locale ?? undefined;
}

/** user_profiles.locale by address, for the mailer. */
export function createSupabaseLocaleLoader(url: string, secretKey: string): LoadLocale {
  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return async (email) => {
    const { data, error } = await admin
      .from("user_profiles")
      .select("locale")
      .eq("email", email.toLowerCase())
      .limit(1)
      .abortSignal(AbortSignal.timeout(1000))
      .maybeSingle<{ locale: string | null }>();
    if (error) throw new Error(error.code || "unreachable");
    return data?.locale ?? null;
  };
}

export function createSupabasePlansBackend(
  url: string,
  publishableKey: string,
  secretKey: string,
): PlansBackend {
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secretKey, opts);

  return {
    async canManage(accessToken) {
      // Runs as the caller: hq_has_permission reads the aal claim of their own token.
      const asUser = createClient(url, publishableKey, {
        ...opts,
        global: { headers: { Authorization: `Bearer ${accessToken}` } },
      });
      const { data, error } = await asUser.rpc("my_hq_permissions");
      if (error) return false;
      return ((data ?? []) as string[]).includes("hq.plans.manage");
    },

    async get(id) {
      const { data, error } = await admin
        .from("plans")
        // "*": checkout must also work in the minutes between a deploy and its migration.
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (error) {
        if (error.code === "22P02") return null; // not a uuid
        throw error;
      }
      if (!data) return null;
      const r = data as unknown as PlanRecord & {
        polar_monthly_product_id: string | null;
        polar_yearly_product_id: string | null;
      };
      return {
        ...planFromRecord(r),
        polarMonthlyProductId: r.polar_monthly_product_id,
        polarYearlyProductId: r.polar_yearly_product_id,
      };
    },

    async listPublic() {
      const { data, error } = await admin
        .from("plans")
        .select("*")
        .eq("is_active", true)
        .order("sort_order")
        .order("monthly_price");
      if (error) throw error;
      return (data as unknown as PlanRecord[]).map(publicPlan);
    },

    async insert(plan) {
      const { data, error } = await admin
        .from("plans")
        .insert(planColumns(plan))
        .select("id")
        .single();
      if (error?.code === "23505") return { error: "duplicate" };
      if (error) throw error;
      return { id: data.id as string };
    },

    async update(id, patch) {
      const { error } = await admin
        .from("plans")
        .update({ ...planColumns(patch), updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error?.code === "23505") return { error: "duplicate" };
      if (error) throw error;
      return { ok: true };
    },

    async remove(id) {
      const { error } = await admin.from("plans").delete().eq("id", id);
      if (error) throw error;
    },
  };
}

/** Subscription statuses after which a new checkout may start. */
const ENDED = ["canceled", "unpaid", "incomplete_expired"];

export function createSupabaseBillingBackend(
  url: string,
  publishableKey: string,
  secretKey: string,
): BillingBackend {
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secretKey, opts);

  return {
    async owner(accessToken, slug) {
      const { data: auth, error: authError } = await admin.auth.getUser(accessToken);
      if (authError || !auth.user) return null;
      // As the person: owned_tenant also asks for their second factor.
      const { data, error } = await createClient(url, publishableKey, {
        ...opts,
        global: { headers: { Authorization: `Bearer ${accessToken}` } },
      }).rpc("owned_tenant", { p_slug: slug });
      if (error) throw error;
      return data ? { tenantId: data as string } : null;
    },

    async plan(id) {
      const { data, error } = await admin
        .from("plans")
        .select("polar_monthly_product_id, polar_yearly_product_id, min_seats")
        .eq("id", id)
        .eq("is_active", true)
        .maybeSingle();
      if (error) throw error;
      if (!data?.polar_monthly_product_id || !data.polar_yearly_product_id) return null;
      return {
        monthlyProductId: data.polar_monthly_product_id as string,
        yearlyProductId: data.polar_yearly_product_id as string,
        minSeats: data.min_seats as number,
      };
    },

    async isBlocked(tenantId) {
      const { data, error } = await admin.rpc("tenant_blocked", { p_tenant_id: tenantId });
      if (error) throw error;
      return Boolean(data);
    },

    async paymentHold(tenantId) {
      const [problems, waiting] = await Promise.all([
        admin.rpc("invoice_problems", { p_tenant_id: tenantId }),
        admin.rpc("transfer_waiting", { p_tenant_id: tenantId }),
      ]);
      if (problems.error || waiting.error) throw problems.error ?? waiting.error;
      if (waiting.data) return "transfer_waiting";
      return (problems.data as string[]).length ? "invoice" : null;
    },

    async canStartCheckout(tenantId) {
      const { data, error } = await admin
        .from("tenant_subscriptions")
        .select("status, provider")
        .eq("tenant_id", tenantId)
        .maybeSingle();
      if (error) throw error;
      // A firm that pays by transfer may switch to its card; the webhook then replaces the transfer.
      return !data || data.provider === "transfer" || ENDED.includes(data.status as string);
    },

    async subscriptionId(tenantId) {
      const { data, error } = await admin
        .from("tenant_subscriptions")
        .select("polar_subscription_id")
        .eq("tenant_id", tenantId)
        .maybeSingle();
      if (error) throw error;
      return (data?.polar_subscription_id as string | undefined) ?? null;
    },

    async staff(tenantId) {
      const { count, error } = await admin
        .from("employees")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenantId)
        .neq("status", "left");
      if (error) throw error;
      return count ?? 0;
    },

    async cardSeats(tenantId) {
      const { data, error } = await admin
        .from("tenant_subscriptions")
        .select("polar_subscription_id, billing_interval, seats, next_seats, plans(min_seats)")
        .eq("tenant_id", tenantId)
        .eq("provider", "polar")
        .in("status", ["active", "trialing"])
        .eq("cancel_at_period_end", false)
        .maybeSingle();
      if (error) throw error;
      const row = data as unknown as {
        polar_subscription_id: string;
        billing_interval: "month" | "year";
        seats: number;
        next_seats: number | null;
        plans: { min_seats: number } | null;
      } | null;
      return (
        row && {
          subscriptionId: row.polar_subscription_id,
          interval: row.billing_interval,
          seats: row.seats,
          nextSeats: row.next_seats,
          planMin: row.plans?.min_seats ?? 1,
        }
      );
    },

    async checkoutCoupon(tenantId, interval) {
      const { data, error } = await admin.rpc("checkout_coupon", {
        p_tenant_id: tenantId,
        p_interval: interval,
      });
      if (error) throw error;
      return data as string | null;
    },

    async couponUsed(tenantId, subscriptionId, discountId) {
      const { error } = await admin.rpc("coupon_used", {
        p_tenant_id: tenantId,
        p_subscription_id: subscriptionId,
        p_polar_discount_id: discountId,
      });
      if (error) throw error;
    },

    async applySubscription(s) {
      const { data, error } = await admin.rpc("apply_polar_subscription", {
        p_tenant_id: s.tenantId,
        p_subscription_id: s.subscriptionId,
        p_product_id: s.productId,
        p_seats: s.seats,
        p_status: s.status,
        p_current_period_end: s.currentPeriodEnd,
        p_cancel_at_period_end: s.cancelAtPeriodEnd,
        p_modified_at: s.modifiedAt,
        p_next_seats: s.nextSeats,
      });
      // Not ours (product outside our packages, unknown tenant): acknowledge so Polar stops retrying.
      if (error?.code === "P0002" || error?.code === "22P02") {
        console.warn("polar webhook: ignored", error.message);
        return false;
      }
      if (error) throw error;
      return data as boolean;
    },
  };
}

export function createSupabaseHqBillingBackend(
  url: string,
  publishableKey: string,
  secretKey: string,
): HqBillingBackend {
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secretKey, opts);
  // Runs as the caller: the database checks the permission and names who did it.
  const asUser = (accessToken: string) =>
    createClient(url, publishableKey, {
      ...opts,
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });

  return {
    async card(tenantId) {
      const { data, error } = await admin
        .rpc("card_subscriptions", { p_tenant_id: tenantId })
        .single();
      if (error) throw error;
      const r = data as {
        ids: string[];
        current_id: string | null;
        status: string | null;
        canceling: boolean | null;
      };
      return {
        ids: r.ids,
        currentId: r.current_id,
        status: r.status,
        canceling: r.canceling ?? false,
      };
    },

    async logEnd(accessToken, tenantId, end, reason) {
      const { error } = await asUser(accessToken).rpc("hq_log_card_end", {
        p_tenant_id: tenantId,
        p_end: end,
        p_reason: reason,
      });
      if (error) throw error;
    },

    async couponNameTaken(accessToken, name) {
      const { data, error } = await asUser(accessToken).rpc("hq_coupons");
      if (error) throw error;
      const lower = (s: string) => s.trim().toLowerCase();
      return (data as { name: string }[]).some((c) => lower(c.name) === lower(name));
    },

    async createCoupon(accessToken, coupon, discountId) {
      const { data, error } = await asUser(accessToken).rpc("hq_create_coupon", {
        p_name: coupon.name,
        p_percent: coupon.percent,
        p_duration: coupon.duration,
        p_months: coupon.months,
        p_polar_discount_id: discountId,
      });
      if (error?.code === "23505") return { error: "duplicate" };
      if (error) throw error;
      return { id: data as string };
    },

    async couponDiscount(tenantId, couponId) {
      const { data, error } = await admin.rpc("coupon_discount", {
        p_tenant_id: tenantId,
        p_coupon_id: couponId,
      });
      if (error) throw error;
      return data as string | null;
    },

    async setCoupon(accessToken, tenantId, couponId, reason, subscriptionId) {
      const { error } = await asUser(accessToken).rpc("hq_set_coupon", {
        p_tenant_id: tenantId,
        p_coupon_id: couponId,
        p_reason: reason,
        p_subscription_id: subscriptionId,
      });
      if (error) throw error;
    },
  };
}

export function createSupabaseBankTransferBackend(
  url: string,
  publishableKey: string,
  secretKey: string,
): BankTransferBackend {
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secretKey, opts);
  return {
    async rpc(accessToken, fn, args) {
      // Runs as the caller: the database checks who may.
      const { data, error } = await createClient(url, publishableKey, {
        ...opts,
        global: { headers: { Authorization: `Bearer ${accessToken}` } },
      }).rpc(fn, args);
      return error ? { code: error.code, message: error.message } : { data };
    },
    async hqEmails(key) {
      const { data, error } = await admin.rpc("hq_emails_with", { p_key: key });
      if (error) throw error;
      return data as string[];
    },
    async email(accessToken) {
      const { data } = await admin.auth.getUser(accessToken);
      return data.user?.email ?? null;
    },
    async file(path) {
      const { data, error } = await admin.storage.from("billing-files").download(path);
      return error ? null : Buffer.from(await data.arrayBuffer()).toString("base64");
    },
  };
}

export function createSupabaseLifecycleBackend(url: string, secretKey: string): LifecycleBackend {
  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return {
    async claim() {
      const { data, error } = await admin.rpc("claim_tenant_notices");
      if (error) throw error;
      return (
        (data ?? []) as {
          tenant_id: string;
          tenant_name: string;
          slug: string;
          owner_email: string;
          kind: TenantNotice["kind"];
          ref: string;
          day: number;
          deadline: string;
        }[]
      ).map((r) => ({
        tenantId: r.tenant_id,
        tenantName: r.tenant_name,
        slug: r.slug,
        ownerEmail: r.owner_email,
        kind: r.kind,
        ref: r.ref,
        day: r.day,
        deadline: r.deadline,
      }));
    },
    async release(n) {
      const { error } = await admin.rpc("release_tenant_notice", {
        p_tenant_id: n.tenantId,
        p_kind: n.kind,
        p_ref: n.ref,
        p_day: n.day,
      });
      if (error) throw error;
    },
    async ran(result) {
      const { error } = await admin.rpc("worker_ran", { p_name: "lifecycle", p_result: result });
      if (error) throw error;
    },
    async removeAnonymizedFiles() {
      let removed = 0;
      // shortcut: at most 20,000 files a run, the rest waits for the next hour.
      for (let round = 0; round < 20; round++) {
        const { data, error } = await admin.rpc("anonymized_tenant_files");
        if (error) throw error;
        const files = (data ?? []) as { bucket_id: string; name: string }[];
        if (files.length === 0) break;
        for (const bucket of new Set(files.map((f) => f.bucket_id))) {
          const names = files.filter((f) => f.bucket_id === bucket).map((f) => f.name);
          const res = await admin.storage.from(bucket).remove(names);
          if (res.error) throw res.error;
          // An empty answer means nothing was deleted: stop instead of asking for the same files again.
          if (res.data.length === 0) throw new Error(`nothing removed from ${bucket}`);
          removed += res.data.length;
        }
      }
      return removed;
    },
    async dueAccounts() {
      const { data, error } = await admin.rpc("due_account_deletions");
      if (error) throw error;
      return Promise.all(
        (
          (data ?? []) as {
            user_id: string;
            email: string | null;
            phone: string | null;
            avatars: string[];
          }[]
        ).map(async (r) => ({
          userId: r.user_id,
          email: r.email,
          phone: r.phone,
          avatars: r.avatars,
          // Read now: the profile goes with the account.
          locale: await localeOfUser(admin, r.user_id),
        })),
      );
    },
    async deleteAccount(a) {
      if (a.avatars.length > 0) {
        const { error } = await admin.storage.from("avatars").remove(a.avatars);
        if (error) throw error;
      }
      const { data: cleared, error } = await admin.rpc("clear_account_data", {
        p_user_id: a.userId,
      });
      if (error) throw error;
      // Cancelled since the list was read.
      if (!cleared) throw new Error("no longer due");
      const { error: deleteError } = await admin.auth.admin.deleteUser(a.userId);
      if (deleteError) throw deleteError;
    },
    async seatDrift() {
      const { data, error } = await admin.rpc("seat_drift");
      if (error) throw error;
      return (
        (data ?? []) as {
          tenant_id: string;
          polar_subscription_id: string;
          seats: number;
          billing_interval: "month" | "year";
        }[]
      ).map((r) => ({
        tenantId: r.tenant_id,
        subscriptionId: r.polar_subscription_id,
        seats: r.seats,
        interval: r.billing_interval,
      }));
    },
    async rateDays(since) {
      const { data, error } = await admin.from("exchange_rates").select("day").gte("day", since);
      if (error) throw error;
      return (data ?? []).map((r) => r.day as string);
    },
    async saveRates(day, rates) {
      const { error } = await admin.from("exchange_rates").upsert({ day, rates });
      if (error) throw error;
    },
    async dueLists() {
      const { data, error } = await admin.rpc("reference_due");
      if (error) throw error;
      return data as { source: ReferenceSource; version: string | null }[];
    },
    async saveList(source, items, version) {
      const { error } = await admin.rpc("save_reference", {
        p_source: source,
        p_items: items,
        p_version: version,
      });
      // The database's code says why (57014: too slow); "list too short" is the caller's own case.
      if (error)
        throw new Error(error.message === "list too short" ? error.message : `db_${error.code}`);
    },
    async listFailed(source, code) {
      const { error } = await admin.rpc("reference_failed", { p_source: source, p_error: code });
      if (error) throw error;
    },
  };
}

export function createSupabaseAccountsBackend(
  url: string,
  publishableKey: string,
  secretKey: string,
): AccountsBackend {
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secretKey, opts);

  return {
    async caller(accessToken, slug) {
      const { data: auth, error: authError } = await admin.auth.getUser(accessToken);
      if (authError || !auth.user) return null;
      // Runs as the user: has_permission sees their own roles in this tenant only.
      const asUser = createClient(url, publishableKey, {
        ...opts,
        global: { headers: { Authorization: `Bearer ${accessToken}` } },
      });
      const { data, error } = await asUser
        .rpc("account_check", { p_slug: slug })
        .maybeSingle<{ tenant_id: string; tenant_name: string }>();
      if (error) throw error;
      if (!data) return null;
      return { actorId: auth.user.id, tenantId: data.tenant_id, tenantName: data.tenant_name };
    },

    async resolveAccount(email, phone) {
      const { data, error } = await admin
        .rpc("resolve_account", { p_email: email, p_phone: phone })
        .single<{ result: "new" | "existing" | "conflict"; user_id: string | null }>();
      if (error) throw error;
      return { result: data.result, userId: data.user_id };
    },

    async createUser({ email, phone, fullName }) {
      const { data, error } = await admin.auth.admin.createUser({
        ...(email ? { email, email_confirm: true } : {}),
        phone,
        phone_confirm: true,
        // Never shown or stored: the person signs in with the temporary code and sets their own.
        password: randomBytes(48).toString("base64url"),
        user_metadata: { full_name: fullName },
      });
      if (!error) return data.user.id;
      if (error.code === "email_exists" || error.code === "phone_exists" || error.status === 422)
        return null;
      throw error;
    },

    async deleteUser(userId) {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error) throw error;
    },

    async createCard(i) {
      const { data, error } = await admin.rpc("create_employee_account", {
        p_actor: i.actorId,
        p_tenant_id: i.tenantId,
        p_user_id: i.userId,
        p_new_account: i.newAccount,
        p_employee: i.employee,
        p_personal: i.personal,
      });
      if (error) return { error: { code: error.code ?? "unknown", message: error.message } };
      return { id: data as string };
    },

    async cardWithoutAccount(actorId, tenantId, employeeId) {
      const { data, error } = await admin
        .rpc("card_without_account", {
          p_actor: actorId,
          p_tenant_id: tenantId,
          p_employee_id: employeeId,
        })
        .maybeSingle<{ email: string | null; phone: string | null; full_name: string }>();
      if (error) throw error;
      return data && { email: data.email, phone: data.phone, fullName: data.full_name };
    },

    async linkAccount(i) {
      const { data, error } = await admin.rpc("link_employee_account", {
        p_actor: i.actorId,
        p_tenant_id: i.tenantId,
        p_employee_id: i.employeeId,
        p_user_id: i.userId,
        p_new_account: i.newAccount,
      });
      if (error) throw error;
      return data as "ok" | "taken" | "not_found";
    },

    async issueCode(actorId, tenantId, employeeId, codeHash) {
      const { data, error } = await admin
        .rpc("issue_temp_code", {
          p_actor: actorId,
          p_tenant_id: tenantId,
          p_employee_id: employeeId,
          p_code_hash: codeHash,
        })
        .maybeSingle<{
          user_id: string;
          email: string | null;
          phone: string | null;
          tenant_name: string;
        }>();
      if (error) throw error;
      if (!data) return null;
      return {
        userId: data.user_id,
        email: data.email,
        phone: data.phone,
        tenantName: data.tenant_name,
      } satisfies IssuedCode;
    },

    async markNotified(userId, err, smsOrderId) {
      const { error } = await admin.rpc("mark_temp_code_notified", {
        p_user_id: userId,
        p_error: err,
        p_sms_order_id: smsOrderId ?? null,
      });
      if (error) throw error;
    },

    async setLoginPhone(actorId, tenantId, employeeId) {
      const { data, error } = await admin.rpc("set_login_phone", {
        p_actor: actorId,
        p_tenant_id: tenantId,
        p_employee_id: employeeId,
      });
      if (error) throw error;
      return data as "ok" | "taken" | "not_found";
    },

    async recordSmsDelivery(orderId, status) {
      const { error } = await admin.rpc("record_sms_delivery", {
        p_order_id: orderId,
        p_status: status,
      });
      if (error) throw error;
    },

    async unnotified(actorId, tenantId) {
      const { data, error } = await admin.rpc("unnotified_accounts", {
        p_actor: actorId,
        p_tenant_id: tenantId,
      });
      if (error) throw error;
      return (data as string[] | null) ?? [];
    },
  };
}

export function createSupabaseMobileBackend(url: string, secretKey: string): MobileBackend {
  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return {
    async versions(platform) {
      const { data, error } = await admin
        .from("mobile_app_versions")
        .select("min_version, latest_version, store_url, note")
        .eq("platform", platform)
        .maybeSingle();
      if (error) throw error;
      return data
        ? {
            minVersion: data.min_version,
            latestVersion: data.latest_version,
            storeUrl: data.store_url,
            note: data.note,
          }
        : null;
    },
    async recordRelease(release) {
      const { data, error } = await admin.rpc("record_mobile_release", { p: release });
      if (error) throw error;
      return data as boolean;
    },
    async countRequests(rows) {
      const { error } = await admin.rpc("count_mobile_requests", { p_rows: rows });
      if (error) throw error;
    },
  };
}

export function createSupabaseOutboxBackend(url: string, secretKey: string): OutboxBackend {
  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return {
    async claim(limit) {
      const { data, error } = await admin.rpc("claim_outbox", { p_limit: limit });
      if (error) throw error;
      return (
        (data ?? []) as {
          id: string;
          channel: "email" | "sms";
          template: string;
          data: {
            title?: string;
            report_id?: string;
            ticket_id?: string;
            number?: number;
            tenant_name?: string;
            firm_id?: string;
            rule_name?: string;
            event?: string;
            threshold?: number | null;
            locale?: string;
            subject?: string;
            body?: string;
            html?: string;
            name?: string;
            firm?: string;
          } | null;
          attempts: number;
          to_email: string | null;
          to_phone: string | null;
          to_name: string | null;
          tenant_slug: string;
          flow_name: string | null;
          subject_name: string | null;
        }[]
      ).map((r) => ({
        id: r.id,
        channel: r.channel,
        template: r.template,
        attempts: r.attempts,
        toEmail: r.to_email,
        toPhone: r.to_phone,
        toName: r.to_name,
        tenantSlug: r.tenant_slug,
        flowName: r.flow_name,
        subjectName: r.subject_name,
        locale: r.data?.locale,
        ...(r.data?.report_id && {
          report: { id: r.data.report_id, name: r.data.title ?? "Rapor" },
        }),
        ...(r.data?.ticket_id && {
          ticket: {
            id: r.data.ticket_id,
            number: r.data.number ?? 0,
            tenantName: r.data.tenant_name ?? "",
          },
        }),
        ...(r.data?.tenant_name && { tenantName: r.data.tenant_name }),
        ...(r.data?.firm_id && { firmId: r.data.firm_id }),
        ...(r.data?.rule_name && {
          rule: {
            name: r.data.rule_name,
            event: r.data.event ?? "",
            threshold: r.data.threshold ?? null,
          },
        }),
        ...(r.data?.subject &&
          r.data.body && {
            message: {
              subject: r.data.subject,
              body: r.data.body,
              html: r.data.html,
              name: r.data.name,
              firm: r.data.firm,
            },
          }),
      }));
    },
    async finish(id, error, final) {
      const { error: e } = await admin.rpc("finish_outbox", {
        p_id: id,
        p_error: error ?? null,
        p_final: final ?? false,
      });
      if (e) throw e;
    },
    async logo(tenantSlug) {
      const { data: tenant } = await admin
        .from("tenants")
        .select("tenant_profiles(logo_path)")
        .eq("slug", tenantSlug)
        .maybeSingle();
      const profile = [tenant?.tenant_profiles].flat()[0] as
        { logo_path: string | null } | undefined;
      if (!profile?.logo_path) return null;
      const { data, error } = await admin.storage.from("logos").download(profile.logo_path);
      if (error) return null;
      return {
        content: Buffer.from(await data.arrayBuffer()).toString("base64"),
        filename: `logo.${profile.logo_path.split(".").pop()}`,
      };
    },
    async link(id) {
      const token = randomBytes(32).toString("base64url");
      const { data, error } = await admin.rpc("create_approval_link", {
        p_outbox_id: id,
        p_hash: sha256(token),
      });
      if (error) throw error;
      return data ? token : null;
    },
    async claimPush(limit) {
      const { data, error } = await admin.rpc("claim_push", { p_limit: limit });
      if (error) throw error;
      return (
        (data ?? []) as {
          id: string;
          kind: string;
          data: {
            decision?: string;
            own?: boolean;
            announcement_id?: string;
            policy_id?: string;
            celebration?: string;
            task_id?: string;
            tenant_id?: string;
            locale?: string | null;
          } | null;
          tokens: string[];
          tenant_slug: string;
          run_id: string | null;
          flow_name: string | null;
        }[]
      ).map((r) => ({
        id: r.id,
        kind: r.kind,
        decision: r.data?.decision,
        // The database marks only the person's own request.
        own: r.data?.own ?? false,
        announcementId: r.data?.announcement_id,
        policyId: r.data?.policy_id,
        celebration: r.data?.celebration,
        taskId: r.data?.task_id,
        tenantId: r.data?.tenant_id,
        locale: r.data?.locale ?? undefined,
        tokens: r.tokens,
        tenantSlug: r.tenant_slug,
        runId: r.run_id,
        flowName: r.flow_name,
      }));
    },
    async finishPushes(ids) {
      const { error } = await admin.rpc("finish_pushes", { p_ids: ids });
      if (error) throw error;
    },
    async pushKeyOk(key) {
      const { data, error } = await admin.rpc("push_key_ok", { p_key: key });
      if (error) throw error;
      return data === true;
    },
    async claimHooks(limit) {
      const { data, error } = await admin.rpc("claim_hooks", { p_limit: limit });
      if (error) throw error;
      return (data ?? []) as HookRow[];
    },
    async finishHook(id, message, final = false, size) {
      const { data, error } = await admin.rpc("finish_hook", {
        p_id: id,
        p_error: message ?? null,
        p_final: final,
        p_size: size ?? null,
      });
      if (error) throw error;
      return data === true;
    },
    async uploadDocument(path, pdf) {
      // The same path on every try, so a retry replaces its own file.
      const { error } = await admin.storage
        .from("documents")
        .upload(path, pdf, { contentType: "application/pdf", upsert: true });
      if (error) throw error;
    },
    async removeDocument(path) {
      const { error } = await admin.storage.from("documents").remove([path]);
      if (error) throw error;
    },
    async ran(result) {
      const { error } = await admin.rpc("worker_ran", { p_name: "outbox", p_result: result });
      if (error) throw error;
    },
    async dropToken(token) {
      const { error } = await admin.rpc("drop_push_token", { p_token: token });
      if (error) throw error;
    },
  };
}

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

export function createSupabaseApprovalLinkBackend(
  url: string,
  secretKey: string,
): ApprovalLinkBackend {
  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return {
    async show(token) {
      const { data, error } = await admin.rpc("approval_link_show", { p_hash: sha256(token) });
      if (error) throw error;
      const r = (data as Record<string, unknown>[] | null)?.[0];
      if (!r) return null;
      return {
        state: r.state as "open" | "closed",
        flowName: r.flow_name as string,
        subjectName: (r.subject_name as string | null) ?? null,
        approverName: (r.approver_name as string | null) ?? null,
        fields: (r.fields as { label: string; value: unknown }[]) ?? [],
      };
    },
    async decide(token, approve, comment) {
      const { error } = await admin.rpc("approval_link_decide", {
        p_hash: sha256(token),
        p_approve: approve,
        p_comment: comment || null,
      });
      if (!error) return;
      if (error.code === "42501") throw { code: "forbidden" };
      if (error.code === "22023") throw { message: error.message };
      throw error;
    },
  };
}

export function createSupabaseSecurityBackend(url: string, secretKey: string): SecurityBackend {
  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return {
    async blocklist() {
      const { data, error } = await admin.rpc("security_blocklist");
      if (error) throw error;
      return data as Awaited<ReturnType<SecurityBackend["blocklist"]>>;
    },
    async record(rows) {
      const { data, error } = await admin.rpc("record_security_events", { p_rows: rows });
      if (error) throw error;
      return data as Awaited<ReturnType<SecurityBackend["record"]>>;
    },
  };
}

export function createSupabaseFirmApiBackend(url: string, secretKey: string): FirmApiBackend {
  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return {
    async read(keyHash, resource, after, limit) {
      const { data, error } = await admin.rpc("api_read", {
        p_hash: keyHash,
        p_resource: resource,
        p_after: after,
        p_limit: limit,
      });
      if (error?.code === "28000") return "key";
      if (error?.code === "42501") return "scope";
      if (error) throw new Error(error.code || "unreachable");
      return data as { data: unknown[]; next: string | null };
    },
  };
}
