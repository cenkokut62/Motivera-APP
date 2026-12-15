import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";

/** 6 digits, cryptographically random (doc §6). Never logged or stored in plain. */
export const newTempCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

/** Six digits are guessable from a plain hash: the stored value is keyed with TEMP_CODE_SECRET. */
export const tempCodeHash = (secret: string, code: string) =>
  createHmac("sha256", secret).update(code).digest("hex");

/** Set-password ticket: 32 random bytes; only its sha256 is stored. */
export const newTicket = () => randomBytes(32).toString("base64url");
export const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
