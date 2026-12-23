import { COLLECT_NOTHING, cleanErrorEvent, type ErrorEvent } from "@motivera/shared";
import * as Sentry from "@sentry/node";

/**
 * Sends every console.error (Hono logs an unhandled route error that way too) and every crash.
 * Errors only, cleaned by the shared allowlist (doc §22). Without a DSN nothing starts.
 */
export function startErrorTracking(
  dsn: string | undefined,
  transport?: Sentry.NodeOptions["transport"],
) {
  if (!dsn) return;
  Sentry.initWithoutDefaultIntegrations({
    dsn,
    environment: "production",
    integrations: [
      Sentry.captureConsoleIntegration({ levels: ["error"] }),
      Sentry.linkedErrorsIntegration(),
      Sentry.onUncaughtExceptionIntegration(),
      // "strict" keeps Node's own behaviour: an unhandled rejection ends the process.
      Sentry.onUnhandledRejectionIntegration({ mode: "strict" }),
    ],
    sendClientReports: false,
    dataCollection: COLLECT_NOTHING satisfies Sentry.ExhaustiveDataCollection,
    beforeSend: (event) => cleanErrorEvent(event as ErrorEvent) as typeof event,
    ...(transport && { transport }),
  });
}
