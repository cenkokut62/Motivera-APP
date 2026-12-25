import { createHmac } from "node:crypto";
import { lookup as dnsLookup } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { renderDocument } from "./document";

// Firm-given addresses are called from our server: only public ones (doc §8.4 "SSRF koruması").
const private4 = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  private4.addSubnet(net, bits, "ipv4");
// IPv6 the other way round: only global unicast, which leaves out loopback, local, mapped and NAT64.
const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");
const special6 = new BlockList();
special6.addSubnet("2001::", 32, "ipv6"); // Teredo
special6.addSubnet("2001:db8::", 32, "ipv6");
special6.addSubnet("2002::", 16, "ipv6"); // 6to4 carries an IPv4 address inside

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !private4.check(ip, "ipv4");
  return family === 6 && global6.check(ip, "ipv6") && !special6.check(ip, "ipv6");
}

class Blocked extends Error {}

/** Resolves the name and connects only if every address it has is public, to one of those very addresses. */
export const publicLookup: LookupFunction = (hostname, options, done) => {
  dnsLookup(hostname, { all: true }, (error, found) => {
    if (error) return done(error, "", 0);
    if (!found.length || !found.every((a) => isPublicAddress(a.address)))
      return done(new Blocked("blocked_address"), "", 0);
    if (options.all) return done(null, found);
    done(null, found[0]!.address, found[0]!.family);
  });
};

/** Standard Webhooks headers, the same form our own incoming hooks are checked with. */
export function signWebhook(secret: string, id: string, body: string, now = Date.now()) {
  const timestamp = String(Math.floor(now / 1000));
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
  return {
    "webhook-id": id,
    "webhook-timestamp": timestamp,
    "webhook-signature": `v1,${signature}`,
  };
}

const TIMEOUT_MS = 10_000;

/** Sends one POST. Returns nothing on success, otherwise a short code that carries no data. */
export async function postWebhook(
  url: string,
  headers: Record<string, string>,
  body: string,
): Promise<{ error: string; final: boolean } | undefined> {
  const target = new URL(url);
  const host = target.hostname.replace(/^\[|\]$/g, "");
  // A literal address never goes through the lookup, so it is refused here.
  if (target.protocol !== "https:" || isIP(host) || (target.port && target.port !== "443"))
    return { error: "blocked_address", final: true };
  return new Promise((resolve) => {
    const req = request(
      target,
      {
        method: "POST",
        agent: false,
        lookup: publicLookup,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(body)),
          "user-agent": "Motivera-Webhook",
          ...headers,
        },
      },
      (res) => {
        // Only the status counts: redirects are not followed and the answer is not read.
        const status = res.statusCode ?? 0;
        res.destroy();
        resolve(
          status >= 200 && status < 300 ? undefined : { error: `http_${status}`, final: false },
        );
      },
    );
    req.on("error", (e: Error & { name: string }) =>
      resolve(
        e instanceof Blocked
          ? { error: "blocked_address", final: true }
          : { error: e.name === "AbortError" ? "timeout" : "unreachable", final: false },
      ),
    );
    req.end(body);
  });
}

export interface HookRow {
  id: string;
  channel: "webhook" | "document";
  data: {
    event?: Record<string, unknown>;
    title?: string;
    text?: string;
    values?: Record<string, unknown>;
    path?: string;
  };
  url: string | null;
  secret: string | null;
}

export interface HookBackend {
  /** Due webhook and document rows, leased for ten minutes (claim_hooks). */
  claimHooks(limit: number): Promise<HookRow[]>;
  /** False when the row is no longer wanted (finish_hook). */
  finishHook(id: string, error?: string, final?: boolean, size?: number): Promise<boolean>;
  uploadDocument(path: string, pdf: Uint8Array): Promise<void>;
  removeDocument(path: string): Promise<void>;
}

type Post = typeof postWebhook;

async function one(row: HookRow, backend: HookBackend, post: Post): Promise<boolean> {
  if (row.channel === "document") {
    const { title = "", text = "", values = {}, path } = row.data;
    if (!path) return (await backend.finishHook(row.id, "document_failed", true), false);
    let size: number;
    try {
      const pdf = await renderDocument(title, text, values);
      size = pdf.byteLength;
      await backend.uploadDocument(path, pdf);
    } catch (e) {
      // The kind of error only: its message may carry the text or the file path.
      console.error("hook run failed", row.channel, e instanceof Error ? e.name : "error");
      await backend.finishHook(row.id, "document_failed");
      return false;
    }
    // The run may have stopped while the file was made: then the file goes too.
    if (!(await backend.finishHook(row.id, undefined, false, size))) {
      await backend.removeDocument(path);
      return false;
    }
    return true;
  }
  if (!row.url || !row.secret)
    return (await backend.finishHook(row.id, "no_endpoint", true), false);
  const body = JSON.stringify({ type: "flow.webhook", ...row.data.event });
  const failed = await post(row.url, signWebhook(row.secret, row.id, body), body);
  await backend.finishHook(row.id, failed?.error, failed?.final);
  return !failed;
}

/** One run of the lane: a few at a time, so one slow address does not stand in front of the rest. */
export async function runHooks(backend: HookBackend, post: Post = postWebhook) {
  const rows = await backend.claimHooks(20);
  let sent = 0;
  let next = 0;
  const worker = async () => {
    for (let row = rows[next++]; row; row = rows[next++]) {
      try {
        if (await one(row, backend, post)) sent++;
      } catch (e) {
        // The lease runs out and the row is tried again.
        console.error("hook run failed", row.channel, e instanceof Error ? e.name : "error");
      }
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  return { sent, failed: rows.length - sent };
}
