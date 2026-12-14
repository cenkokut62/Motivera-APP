import { Hono } from "hono";
import { cors } from "hono/cors";
import { type SignupBackend, signupRoutes } from "./routes/signup";
import { smsHookRoutes } from "./routes/sms-hook";
import type { SendSms } from "./sms";

export interface AppDeps {
  signup: SignupBackend | null;
  sendSms: SendSms | null;
  smsHookSecret?: string;
  allowedOrigins: string[];
  panelUrl: string;
  now?: () => number;
}

export function createApp(deps: AppDeps) {
  const app = new Hono();

  app.get("/health", (c) => c.json({ ok: true }));

  // Browser-facing routes only; hooks are server-to-server.
  app.use(
    "/v1/signup/*",
    cors({ origin: deps.allowedOrigins, allowMethods: ["GET", "POST"], maxAge: 600 }),
  );
  app.use("/v1/signup", cors({ origin: deps.allowedOrigins, allowMethods: ["POST"], maxAge: 600 }));
  app.route("/v1/signup", signupRoutes(deps.signup, deps.panelUrl, deps.now));
  app.route("/v1/hooks/send-sms", smsHookRoutes(deps.smsHookSecret, deps.sendSms, deps.now));

  return app;
}
