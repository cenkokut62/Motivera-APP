import { expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { LifecycleBackend } from "./cron";

it("reads one list again for HQ, a few times an hour", async () => {
  const can = vi.fn(async () => true);
  const updateLists = vi.fn(async () => ({ updated: 1, failed: 0 }));
  const lifecycle = {} as LifecycleBackend;
  const app = createApp({
    signup: null,
    auth: null,
    hqPermission: can,
    lifecycle,
    updateLists,
    sendMail: null,
    sendSms: null,
    allowedOrigins: ["https://hq.motivera.app"],
    panelUrl: "https://panel.motivera.app",
  });
  const post = (source: string, token: string | null = "tok") =>
    app.request(`/v1/hq/lists/${source}/refresh`, {
      method: "POST",
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });

  expect((await post("address", null)).status).toBe(401);
  can.mockResolvedValueOnce(false);
  expect((await post("address")).status).toBe(403);
  expect(can).toHaveBeenLastCalledWith("tok", "hq.system.view");
  expect((await post("baska")).status).toBe(404);
  expect(updateLists).not.toHaveBeenCalled();

  expect((await post("address")).status).toBe(200);
  expect(updateLists).toHaveBeenCalledWith(lifecycle, ["address"]);
  updateLists.mockResolvedValueOnce({ updated: 0, failed: 1 });
  expect((await post("university")).status).toBe(502);
  for (let i = 0; i < 4; i++) await post("address");
  expect((await post("address")).status).toBe(429);
});
