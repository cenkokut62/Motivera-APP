import { createClient } from "@supabase/supabase-js";
import type { AuthBackend } from "./routes/auth";
import type { HqStaffBackend } from "./routes/hq-staff";
import type { MembersBackend } from "./routes/members";
import type { SignupBackend } from "./routes/signup";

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
      return data?.name ?? null;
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

    async signIn({ email, password, captchaToken }) {
      const { data, error } = await publicClient().auth.signInWithPassword({
        email,
        password,
        options: { captchaToken },
      });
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

    async panelAccess(accessToken, slug) {
      const { data, error } = await publicClient(accessToken)
        .rpc("panel_access", { p_slug: slug })
        .maybeSingle();
      if (error) throw error;
      return (data as { tenant_name: string } | null)?.tenant_name ?? null;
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

export function createSupabaseMembersBackend(
  url: string,
  publishableKey: string,
  secretKey: string,
): MembersBackend {
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, secretKey, opts);

  return {
    async inviteContext(accessToken, slug, roleIds) {
      const { data: auth, error: authError } = await admin.auth.getUser(accessToken);
      if (authError || !auth.user) return null;
      // The check runs as the inviter, so RLS and has_permission see their own permissions.
      const asUser = createClient(url, publishableKey, {
        ...opts,
        global: { headers: { Authorization: `Bearer ${accessToken}` } },
      });
      const { data: tenantId, error } = await asUser.rpc("invite_check", {
        p_slug: slug,
        p_role_ids: roleIds,
      });
      if (error) throw error;
      if (!tenantId) return null;
      const { data: tenant, error: tenantError } = await admin
        .from("tenants")
        .select("name")
        .eq("id", tenantId as string)
        .single();
      if (tenantError) throw tenantError;
      return { tenantId: tenantId as string, tenantName: tenant.name, actorId: auth.user.id };
    },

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

    async addMember(tenantId, userId, roleIds, actorId) {
      const { data, error } = await admin.rpc("add_invited_member", {
        p_tenant_id: tenantId,
        p_user_id: userId,
        p_role_ids: roleIds,
        p_actor: actorId,
      });
      if (error) throw error;
      return data as boolean;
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
  const members = createSupabaseMembersBackend(url, publishableKey, secretKey);

  return {
    findUser: members.findUser,
    inviteUser: members.inviteUser,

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
  };
}
