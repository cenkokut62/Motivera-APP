import type { Context, MiddlewareHandler } from "hono";
import { clientIp } from "./client-ip";
import type { SendMail } from "./mail";
import type { SendSms } from "./sms";

// HQ security screen (doc §16): turns away blocked addresses and numbers, counts what goes wrong and
// sends the alert e-mails. Counts wait in memory and go to the database together, so a flood does not
// become a flood of writes. Nothing here is logged with an address or a number.

export type SecurityKind =
  "login_failed" | "login_locked" | "rate_limited" | "sms_code" | "blocked";
export interface SecurityEvent {
  kind: SecurityKind;
  ip: string;
  phone: string | null;
  path: string;
  hits: number;
}
export interface SecurityBackend {
  blocklist(): Promise<{ kind: "ip" | "phone"; value: string }[]>;
  record(rows: SecurityEvent[]): Promise<{
    alerts: { kind: SecurityKind; hits: number; minutes: number }[];
    emails: string[];
  }>;
}

const ALERT_NAMES: Partial<Record<SecurityKind, string>> = {
  login_failed: "hatalı giriş",
  login_locked: "kilitli giriş denemesi",
  rate_limited: "hız sınırı aşımı",
  sms_code: "SMS kodu isteği",
};
/** A new block takes at most this long to apply. */
const LIST_MS = 30_000;
const FLUSH_MS = 10_000;
/** Distinct rows held between two writes; more than this is a flood that the counts already show. */
const MAX_ROWS = 2000;

/** +90… however it was typed, so a block matches every spelling. */
const e164 = (phone: string) => {
  const d = phone.replace(/\D/g, "");
  return d.length === 11 && d.startsWith("0")
    ? `+9${d}`
    : d.length === 10 && d.startsWith("5")
      ? `+90${d}`
      : `+${d}`;
};

export function createSecurity(
  backend: SecurityBackend | null,
  sendMail: SendMail | null,
  hqUrl: string,
  now: () => number = Date.now,
) {
  let list = new Set<string>();
  let loadedAt = -LIST_MS;
  const rows = new Map<string, SecurityEvent>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function isBlocked(kind: "ip" | "phone", value: string) {
    if (!backend) return false;
    if (now() - loadedAt >= LIST_MS) {
      loadedAt = now();
      try {
        list = new Set((await backend.blocklist()).map((b) => `${b.kind} ${b.value}`));
      } catch (err) {
        // The last list stays: an outage here must not stop sign-ins.
        console.error("security_blocklist_failed", (err as Error).message);
      }
    }
    return list.has(`${kind} ${kind === "phone" ? e164(value) : value}`);
  }

  async function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (!backend || !rows.size) return;
    const batch = [...rows.values()];
    rows.clear();
    try {
      const { alerts, emails } = await backend.record(batch);
      for (const a of alerts) {
        const summary = `Son ${a.minutes} dakikada ${a.hits} ${ALERT_NAMES[a.kind] ?? a.kind}`;
        // One bad address must not keep the others from hearing: the hour's cooldown is already used.
        for (const email of emails)
          await sendMail?.(email, "security_alert", {
            summary,
            hqUrl: `${hqUrl}/guvenlik`,
          })?.catch((err: Error) => console.error("security_alert_failed", err.message));
      }
    } catch (err) {
      console.error("security_record_failed", (err as Error).message);
    }
  }

  function note(kind: SecurityKind, ip: string, phone: string | null, path: string) {
    if (!backend) return;
    const number = phone && e164(phone).slice(0, 20);
    const key = `${kind} ${ip} ${number} ${path}`;
    const row = rows.get(key);
    if (row) row.hits++;
    else if (rows.size < MAX_ROWS)
      rows.set(key, { kind, ip, phone: number, path: path.slice(0, 100), hits: 1 });
    if (!timer) {
      timer = setTimeout(() => void flush(), FLUSH_MS);
      timer.unref();
    }
  }

  /** No SMS leaves for a blocked number, whoever asks for it. */
  const guardSms = (send: SendSms | null): SendSms | null =>
    send &&
    (async (phone, text) => {
      if (await isBlocked("phone", phone)) throw new Error("blocked_number");
      return send(phone, text);
    });

  /** For the public sign-up, sign-in and invite routes. */
  const gate: MiddlewareHandler = async (c, next) => {
    if (c.req.method === "OPTIONS") return next();
    const ip = clientIp((n) => c.req.header(n));
    const path = c.req.path;
    const body = (await c.req.json().catch(() => null)) as { phone?: unknown } | null;
    // Only where the number is the caller's own: HR typing a colleague's number is not turned away here.
    const own = path.startsWith("/v1/auth/") || path === "/v1/signup";
    const phone = own && typeof body?.phone === "string" ? body.phone : null;
    const sms =
      path === "/v1/auth/mobile/resend-code" || path === "/v1/auth/mobile/forgot-password";

    // HQ sign-in is counted but never blocked, so a wrong block cannot lock out those who lift it (they have 2FA).
    const open = path.startsWith("/v1/auth/hq/");

    if (!open && (await isBlocked("ip", ip))) {
      note("blocked", ip, null, path);
      return sms ? c.json({ ok: true }) : tooMany(c);
    }
    if (!open && phone && (await isBlocked("phone", phone))) {
      note("blocked", ip, phone, path);
      // The code routes always answer ok; the others look like a rate limit, which every app version knows.
      return sms ? c.json({ ok: true }) : tooMany(c);
    }

    await next();

    const status = c.res.status;
    if (status === 401 && path.endsWith("login")) note("login_failed", ip, null, path);
    else if (status === 429) {
      const answer = (await c.res
        .clone()
        .json()
        .catch(() => null)) as { error?: string } | null;
      note(answer?.error === "locked" ? "login_locked" : "rate_limited", ip, null, path);
    } else if (sms && status === 200) note("sms_code", ip, phone, path);
  };

  return { gate, guardSms, flush };
}

const tooMany = (c: Context) => c.json({ error: "rate_limited" }, 429);
