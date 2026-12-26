import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { type RatesBackend, refreshRates } from "../exchange-rates";
import { type ReferenceBackend, refreshLists } from "../reference-lists";
import type { SendMail } from "../mail";
import type { SendSms } from "../sms";
import { type Polar, growth } from "../polar";
import { accountDeletedSms } from "../sms-texts";

export interface TenantNotice {
  tenantId: string;
  tenantName: string;
  slug: string;
  ownerEmail: string;
  kind: "trial" | "locked" | "transfer" | "transfer_due";
  ref: string;
  day: number;
  /**
   * trial: when the trial ends; locked: when data goes to the anonymization queue;
   * transfer: when the paid period ends; transfer_due: when the account locks.
   */
  deadline: string;
}

export interface DueAccount {
  userId: string;
  email: string | null;
  phone: string | null;
  avatars: string[];
  locale?: string;
}

export interface LifecycleBackend extends RatesBackend, ReferenceBackend {
  /** Due reminders, each handed out once (claim_tenant_notices). */
  claim(): Promise<TenantNotice[]>;
  /** Gives a reminder back when sending failed, so the next run retries it. */
  release(n: TenantNotice): Promise<void>;
  /** Card subscriptions with fewer seats than active staff, and that staff count (seat_drift). */
  seatDrift(): Promise<
    { tenantId: string; subscriptionId: string; seats: number; interval: "month" | "year" }[]
  >;
  /** Tells HQ "Sistem izleme" that a run finished (worker_ran). */
  ran(result: object): Promise<void>;
  /** Deletes Storage files of anonymized tenants (doc §14.3); returns how many. */
  removeAnonymizedFiles(): Promise<number>;
  /** Accounts whose owner asked for deletion and whose seven days are over (due_account_deletions). */
  dueAccounts(): Promise<DueAccount[]>;
  /** Photo files, then the account's data, then the account itself. Safe to repeat after a failure. */
  deleteAccount(a: DueAccount): Promise<void>;
}

const day = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Istanbul",
});

export function sameSecret(given: string | undefined, secret: string) {
  const a = Buffer.from(given ?? "");
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** POST /v1/cron/lifecycle: called hourly by a Hostinger cron job (bearer: CRON_SECRET). */
export function cronRoutes(
  secret: string | undefined,
  backend: LifecycleBackend | null,
  sendMail: SendMail | null,
  panelUrl: string,
  polar: Polar | null = null,
  updateRates: typeof refreshRates = refreshRates,
  sendSms: SendSms | null = null,
  updateLists: typeof refreshLists = refreshLists,
) {
  const app = new Hono();

  app.post("/lifecycle", async (c) => {
    if (!secret || !backend || !sendMail) return c.json({ error: "unavailable" }, 503);
    if (!sameSecret(c.req.header("authorization")?.replace(/^Bearer /, ""), secret))
      return c.json({ error: "unauthorized" }, 401);

    let sent = 0;
    let failed = 0;
    for (const n of await backend.claim()) {
      const billingUrl = `${panelUrl}/${n.slug}/abonelik`;
      try {
        if (n.kind === "trial")
          await sendMail(n.ownerEmail, "trial_reminder", {
            tenantName: n.tenantName,
            daysLeft: String(15 - n.day),
            endDate: day.format(new Date(n.deadline)),
            billingUrl,
          });
        else if (n.kind === "transfer")
          await sendMail(n.ownerEmail, "transfer_reminder", {
            tenantName: n.tenantName,
            daysLeft: String(n.day),
            endDate: day.format(new Date(n.deadline)),
            billingUrl,
          });
        else if (n.kind === "transfer_due")
          await sendMail(n.ownerEmail, "transfer_due", {
            tenantName: n.tenantName,
            lockDate: day.format(new Date(n.deadline)),
            billingUrl,
          });
        else
          await sendMail(n.ownerEmail, "locked_reminder", {
            tenantName: n.tenantName,
            queueDate: day.format(new Date(n.deadline)),
            billingUrl,
          });
        sent++;
      } catch (err) {
        failed++;
        console.error("cron lifecycle: send failed", (err as Error).message);
        await backend.release(n).catch(() => undefined);
      }
    }
    // More staff than paid for: the subscription grows by itself (doc §15). It never shrinks here.
    const seats = { updated: 0, failed: 0 };
    if (polar)
      for (const d of await backend.seatDrift()) {
        try {
          await polar.updateSeats(d.subscriptionId, d.seats, growth(d.interval));
          seats.updated++;
        } catch (err) {
          seats.failed++;
          console.error("cron seats: update failed", (err as Error).message);
        }
      }
    // null: failed, the next run starts over with what is left.
    const filesRemoved = await backend.removeAnonymizedFiles().catch((err: Error) => {
      console.error("cron files: delete failed", err.message);
      return null;
    });
    // Deletions people asked for themselves (doc §13). One failure waits for the next hour, the others go on.
    const accounts = { deleted: 0, failed: 0 };
    const due = await backend.dueAccounts().catch((err: Error) => {
      accounts.failed++;
      console.error("cron accounts: list failed", err.message);
      return [];
    });
    for (const a of due) {
      try {
        await backend.deleteAccount(a);
        accounts.deleted++;
      } catch (err) {
        accounts.failed++;
        console.error("cron accounts: delete failed", (err as Error).message);
        continue;
      }
      // The account is gone, so this notice cannot be retried; the app told the date beforehand.
      if (a.email)
        await sendMail(
          a.email,
          "account_deleted",
          { privacyUrl: "https://motivera.app/kvkk-aydinlatma" },
          { lang: a.locale },
        ).catch((err: Error) => console.error("cron accounts: mail failed", err.message));
      else if (a.phone && sendSms)
        await sendSms(`+${a.phone.replace(/^\+/, "")}`, accountDeletedSms(a.locale)).catch(
          (err: Error) => console.error("cron accounts: sms failed", err.message),
        );
    }
    // TCMB bulletins for expense claims; null: failed, the next run retries the missing days.
    const rateDays = await updateRates(backend).catch((err: Error) => {
      console.error("cron rates: update failed", err.message);
      return null;
    });
    // Address and university lists, once a month each. Last: the address files are 12 MB.
    const lists = await updateLists(backend).catch((err: Error) => {
      console.error("cron lists: due sources failed", err.message);
      return null;
    });
    const result = { sent, failed, seats, filesRemoved, accounts, rateDays, lists };
    // Monitoring only. Silent: a lost report already shows in HQ as a late job.
    await backend.ran(result).catch(() => undefined);
    return c.json(result);
  });

  return app;
}
