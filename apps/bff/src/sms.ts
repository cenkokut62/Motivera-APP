// Provider-agnostic SMS sending (decision doc §2.5): no provider is chosen yet.
export type SendSms = (to: string, text: string) => Promise<void>;

/** Returns null while no provider is configured (SMS_PROVIDER empty or "none"). */
export function createSmsSender(provider: string | undefined): SendSms | null {
  switch (provider ?? "") {
    case "":
    case "none":
      return null;
    default:
      throw new Error(`Unknown SMS_PROVIDER: ${provider}`);
  }
}
