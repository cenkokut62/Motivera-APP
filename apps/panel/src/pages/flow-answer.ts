/** A typed number with "," or "." as the decimal sign; null when it could be read two ways ("1.500"). */
export function parseAnswerNumber(text: string): number | null {
  const t = text.trim();
  return /^-?\d+([.,]\d{1,2})?$/.test(t) ? Number(t.replace(",", ".")) : null;
}
