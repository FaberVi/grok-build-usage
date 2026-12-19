import type { TokenRatesPerMillion } from "./model-pricing-types";

const ENGLISH_MONTHS: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

/**
 * Dated list-price clause in catalog/docs notes.
 * Examples:
 * - From December 1, 2026: $4 input, $0.20 cache read, $20 output
 * - After December 15, 2026 at 4:00 PM PST, it bills at $0.07 input, $0.002 cache read, and $0.35 output
 */
const SCHEDULED_NOTE_RATES =
  /(From|After) ([A-Za-z]+ \d{1,2}, \d{4})(?:\s+at\s+[^.,]+)?[:,]?\s*(?:it bills at\s+)?\$([0-9]+(?:\.[0-9]+)?) input, \$([0-9]+(?:\.[0-9]+)?) cache read, (?:and )?\$([0-9]+(?:\.[0-9]+)?) output/i;

export type ScheduledRateSource = {
  rates: TokenRatesPerMillion;
  notes?: string;
};

export function isScheduledPricingNote(text: string): boolean {
  return SCHEDULED_NOTE_RATES.test(text);
}

function englishDateToIso(text: string): string | null {
  const match = text.match(/^([A-Za-z]+) (\d{1,2}), (\d{4})$/);
  if (!match) return null;
  const month = ENGLISH_MONTHS[match[1]!.toLowerCase()];
  const day = Number(match[2]);
  if (!month || !Number.isInteger(day) || day < 1 || day > 31) return null;
  return `${match[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function scheduledNoteApplies(keyword: string, effective: string, asOf: string): boolean {
  if (keyword.toLowerCase() === "after") return asOf > effective;
  return asOf >= effective;
}

/** Applies a dated From/After rate clause once `asOf` reaches that day. */
export function applyScheduledNoteRates<T extends ScheduledRateSource>(row: T, asOf: string): T {
  const notes = row.notes;
  if (!notes) return row;
  const match = notes.match(SCHEDULED_NOTE_RATES);
  if (!match) return row;
  const effective = englishDateToIso(match[2]!);
  if (!effective || !scheduledNoteApplies(match[1]!, effective, asOf)) return row;
  const input = Number(match[3]);
  const cacheRead = Number(match[4]);
  const output = Number(match[5]);
  if (![input, cacheRead, output].every((value) => Number.isFinite(value) && value >= 0)) {
    return row;
  }
  return {
    ...row,
    rates: {
      ...row.rates,
      input,
      cacheRead,
      output,
    },
  };
}
