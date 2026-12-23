/**
 * What may leave our systems in an error report (doc §22: no personal data in Sentry events).
 * Built from an allowlist, so a field a new SDK version adds stays out until someone adds it here.
 */
interface Frame {
  filename?: string;
  function?: string;
  lineno?: number;
  colno?: number;
  in_app?: boolean;
}
interface ErrorValue {
  type?: string;
  value?: string;
  mechanism?: { type: string; handled?: boolean; synthetic?: boolean };
  stacktrace?: { frames?: Frame[] };
}
export interface ErrorEvent {
  event_id?: string;
  timestamp?: number;
  platform?: string;
  level?: string;
  release?: string;
  environment?: string;
  logger?: string;
  message?: string;
  fingerprint?: string[];
  extra?: Record<string, unknown>;
  tags?: Record<string, unknown>;
  exception?: { values?: ErrorValue[] };
}

/** Removes the parts of an error message that can carry a value someone typed. */
// shortcut: a name written into a message without quotes stays; do not put names in thrown messages.
export function redactMessage(text: string): string {
  return (
    text
      .replace(/=\(.*\)/gs, "=(…)")
      .replace(/(https?:\/\/[^\s/'"]+)[^\s'")]*/g, "$1/…")
      // Greedy: quoted text can hold quotes of its own (a JSON parse error shows the JSON).
      .replace(/".*"|"[^"]*$/gs, '"…"')
      .replace(/[?#][^\s)]*=[^\s)]*/g, "")
      .replace(/[^\s@<>()]+@[^\s@<>()]+/g, "[e-posta]")
      .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, "[kimlik]")
      .replace(/eyJ[\w-]+(\.[\w-]+)*/g, "[anahtar]")
      .replace(/\+?\d(?:[ ()-]*\d){5,}/g, "[sayı]")
      .slice(0, 300)
  );
}

/** Only the script name: a page address holds the firm, record ids and sometimes a sign-in token. */
function scriptName(filename: string | undefined) {
  const name = filename?.replace(/[?#].*$/, "").match(/[^/\\]+\.[cm]?[jt]sx?$/)?.[0];
  return `app:///${name ?? "page"}`;
}

function errorText(e: ErrorValue, fromConsole: boolean, logged: unknown) {
  // Something other than an Error was thrown, e.g. a database reply: its text is data.
  if (!fromConsole && e.mechanism?.synthetic) return undefined;
  // A logged text has no error type and its value joins every argument.
  const text = fromConsole && !e.type ? logged : e.value;
  // Database messages quote the row they are about.
  if (typeof text !== "string" || e.type === "PostgrestError") return undefined;
  return redactMessage(text);
}

export function cleanErrorEvent(event: ErrorEvent): ErrorEvent {
  // Our console.error calls start with a fixed text; what follows can be a provider's message.
  const logged =
    event.logger === "console" ? (event.extra?.arguments as unknown[])?.[0] : undefined;
  const message = event.logger === "console" ? logged : event.message;
  const route = event.tags?.route;
  return {
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    release: event.release,
    environment: event.environment,
    ...(typeof route === "string" && { tags: { route } }),
    ...(typeof message === "string" && !event.exception && { message: redactMessage(message) }),
    ...(event.exception && {
      exception: {
        values: event.exception.values?.map((e) => ({
          type: e.type,
          value: errorText(e, event.logger === "console", logged),
          ...(e.mechanism && {
            mechanism: { type: e.mechanism.type, handled: e.mechanism.handled },
          }),
          ...(e.stacktrace && {
            stacktrace: {
              frames: e.stacktrace.frames?.map((f) => ({
                filename: scriptName(f.filename),
                function: f.function,
                lineno: f.lineno,
                colno: f.colno,
                in_app: f.in_app,
              })),
            },
          }),
        })),
      },
    }),
  };
}

/** Every category the SDK can collect on its own, off. `satisfies ExhaustiveDataCollection` at the call sites. */
export const COLLECT_NOTHING = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: false, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 0,
};
