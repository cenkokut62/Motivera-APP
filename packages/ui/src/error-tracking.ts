import { COLLECT_NOTHING, cleanErrorEvent, type ErrorEvent as CleanEvent } from "@motivera/shared";
import * as Sentry from "@sentry/browser";

export interface ErrorTrackingOptions {
  /** Empty: tracking stays off and nothing is sent. */
  dsn: string | undefined;
  release: string | undefined;
  /** Route pattern (`/:slug/personel/:employeeId`), never the address itself: it names the firm and the record. */
  route: () => string;
  transport?: Sentry.BrowserOptions["transport"];
}

/** Errors only: no replay, no traces, no breadcrumbs, no sessions (doc §22). */
export function startErrorTracking({ dsn, release, route, transport }: ErrorTrackingOptions) {
  if (!dsn) return;
  Sentry.init({
    dsn,
    release: release || undefined,
    environment: "production",
    defaultIntegrations: false,
    integrations: [
      Sentry.eventFiltersIntegration(),
      Sentry.functionToStringIntegration(),
      Sentry.globalHandlersIntegration(),
      Sentry.linkedErrorsIntegration(),
      Sentry.dedupeIntegration(),
    ],
    sendClientReports: false,
    dataCollection: COLLECT_NOTHING satisfies Sentry.ExhaustiveDataCollection,
    // A page chunk missing after a deploy reloads the page by itself.
    ignoreErrors: [/dynamically imported module|Importing a module script/i],
    denyUrls: [/extension:\/\//],
    beforeSend: (event) =>
      cleanErrorEvent({ ...event, tags: { route: route() } } as CleanEvent) as typeof event,
    ...(transport && { transport }),
  });
}

/** For errors a boundary catches, which never reach the window handlers. */
export function captureError(error: unknown) {
  Sentry.captureException(error);
}
