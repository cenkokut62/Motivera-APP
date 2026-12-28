import { parseMoney } from "@motivera/shared";

export interface ReceiptGuess {
  amount?: number;
  /** yyyy-mm-dd */
  date?: string;
}

// The left boundary keeps "1234,50" from being read as "234,50".
const AMOUNT = /(?<![\d.,])(?:\d{1,3}(?:[.\s]\d{3})+|\d+)[.,]\d{2}(?!\d)/g;

/** The total and the date of a receipt's text; what is not found is left out. */
export function guessReceipt(text: string, today = new Date()): ReceiptGuess {
  const lines = text.toLocaleUpperCase("tr-TR").split("\n");
  // The most specific wording first; tax and subtotal lines also say "TOPLAM".
  const wanted = [/GENEL\s*TOPLAM|ÖDENECEK/, /TOPLAM/, /TUTAR/];
  let amount: number | undefined;
  for (const label of wanted) {
    const line = lines.findLast((l) => label.test(l) && !/KDV|ARA\s*TOP|MATRAH|İNDİRİM/.test(l));
    const found = line?.match(AMOUNT)?.at(-1);
    if (!found) continue;
    // A printed total may use a point for the cents (125.50).
    const n = parseMoney(found.replace(/\.(\d{2})$/, ",$1"));
    if (n && n > 0) {
      amount = n;
      break;
    }
  }
  let date: string | undefined;
  for (const [, d, m, y] of text.matchAll(/\b(\d{2})[./-](\d{2})[./-](20\d{2})\b/g)) {
    const at = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    if (at.getUTCDate() === Number(d) && at.getUTCMonth() === Number(m) - 1 && at <= today) {
      date = `${y}-${m}-${d}`;
      break;
    }
  }
  return { ...(amount && { amount }), ...(date && { date }) };
}

/** Reads a receipt photo in the browser; the text is used for the guess and dropped. PDFs are not read. */
export async function readReceipt(file: File): Promise<ReceiptGuess> {
  if (!file.type.startsWith("image/")) return {};
  const { createWorker } = await import("tesseract.js");
  const at = `${location.origin}${import.meta.env.BASE_URL}ocr`;
  const worker = await createWorker("tur", 1, {
    workerPath: `${at}/worker.min.js`,
    corePath: at,
    langPath: at,
    workerBlobURL: false,
  });
  try {
    return guessReceipt((await worker.recognize(file)).data.text);
  } finally {
    await worker.terminate();
  }
}
