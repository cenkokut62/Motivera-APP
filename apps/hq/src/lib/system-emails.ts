import type { EmailTemplateKey } from "@motivera/shared";
import { useCallback, useEffect, useState } from "react";
import { bffPost, supabase } from "./supabase";

/** One saved version (rpc hq_email_templates). The texts are null when it put the default back. */
export interface EmailVersion {
  id: number;
  key: EmailTemplateKey;
  subject: string | null;
  html: string | null;
  text: string | null;
  is_default: boolean;
  created_at: string;
  author: string | null;
}

export const emailTimeFmt = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "long",
  timeStyle: "short",
});
export const versionLine = (v: EmailVersion) =>
  `${v.author ?? "Ayrılan ekip üyesi"}, ${emailTimeFmt.format(new Date(v.created_at))}`;

/** With a key its versions, newest first; without one the newest version of every changed e-mail. */
export function useEmailVersions(key?: EmailTemplateKey) {
  const [versions, setVersions] = useState<EmailVersion[]>();
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("hq_email_templates", key ? { p_key: key } : {});
    setFailed(Boolean(error));
    if (error) return null;
    setVersions(data as EmailVersion[]);
    return data as EmailVersion[];
  }, [key]);
  useEffect(() => {
    void load();
  }, [load]);
  return { versions, failed, load };
}

export async function sendTestEmail(draft: {
  key: EmailTemplateKey;
  subject: string;
  html: string;
  text: string;
}) {
  const { data } = await supabase.auth.getSession();
  return bffPost<{ to?: string }>("/v1/hq/email-templates/test", draft, data.session?.access_token);
}

/** A mail to firm owners with sample values, to the caller. */
export async function sendTestFirmMail(draft: {
  subject: string;
  body: string;
  html: string | null;
}) {
  const { data } = await supabase.auth.getSession();
  return bffPost<{ to?: string }>(
    "/v1/hq/email-templates/firm-test",
    draft,
    data.session?.access_token,
  );
}

/** False while Supabase still sends the auth mails with its own copy of the texts; undefined: not known. */
export function useEmailHookReady(enabled = true) {
  const [ready, setReady] = useState<boolean>();
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void (async () => {
      const { data } = await supabase.auth.getSession();
      const res = await bffPost<{ hookReady?: boolean }>(
        "/v1/hq/email-templates",
        null,
        data.session?.access_token,
        "GET",
      );
      if (live && res.status === 200) setReady(res.data.hookReady);
    })();
    return () => {
      live = false;
    };
  }, [enabled]);
  return ready;
}
