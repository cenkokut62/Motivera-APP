// Decision doc §14.4 / §16. Personal domains are allowed but flagged in HQ; disposable ones are refused.
const PERSONAL = new Set([
  "gmail.com",
  "googlemail.com",
  "hotmail.com",
  "hotmail.com.tr",
  "outlook.com",
  "outlook.com.tr",
  "live.com",
  "msn.com",
  "yahoo.com",
  "yahoo.com.tr",
  "icloud.com",
  "me.com",
  "yandex.com",
  "yandex.com.tr",
  "mynet.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "aol.com",
]);

// shortcut: short hand-picked list; switch to a maintained disposable-domain list before public launch.
const DISPOSABLE = new Set([
  "mailinator.com",
  "guerrillamail.com",
  "10minutemail.com",
  "tempmail.com",
  "temp-mail.org",
  "yopmail.com",
  "trashmail.com",
  "getnada.com",
  "sharklasers.com",
  "dispostable.com",
  "maildrop.cc",
  "throwawaymail.com",
  "emailondeck.com",
  "mohmal.com",
  "tempmail.plus",
]);

export const emailDomain = (email: string) => email.slice(email.lastIndexOf("@") + 1);
export const isPersonalDomain = (domain: string) => PERSONAL.has(domain);
export const isDisposableDomain = (domain: string) => DISPOSABLE.has(domain);
