// Shared interbank USD→local fetch used by fetch-fx-rates.ts and generate-blog-report.ts.
// Same source as the dashboard: api.exchangerate.fun (FreeExchangeRateApi).

import { getSupportedCorridors } from '@/data/corridors';

export const INTERBANK_SOURCE = 'exchangerate.fun';
export const INTERBANK_API_URL = 'https://api.exchangerate.fun/latest?base=USD';

export interface InterbankSnapshot {
  generatedAt: string;
  source: string;
  rates: Record<string, number>;
}

export function corridorCurrencyCodes(): string[] {
  return Array.from(new Set(getSupportedCorridors().map((corridor) => corridor.currencyCode)));
}

/** Fallback when exchangerate.fun refuses us (it 403s some clients/IPs). Updates once a day. */
export const INTERBANK_FALLBACK_SOURCE = 'open.er-api.com';
const INTERBANK_FALLBACK_URL = 'https://open.er-api.com/v6/latest/USD';

// Some rate APIs reject default library user agents outright.
const REQUEST_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; MoneyMap/1.0; +https://github.com/mit-dci)',
  Accept: 'application/json',
};

async function fetchJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: REQUEST_HEADERS });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

function pickRates(all: Record<string, number> | undefined, currencyCodes: string[]): Record<string, number> {
  const rates: Record<string, number> = {};
  for (const code of currencyCodes) {
    const rate = all?.[code];
    if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) {
      rates[code] = rate;
    }
  }
  if (Object.keys(rates).length === 0) {
    throw new Error('no corridor currency rates in response');
  }
  return rates;
}

async function fromExchangeRateFun(currencyCodes: string[]): Promise<InterbankSnapshot> {
  const data = (await fetchJson(INTERBANK_API_URL)) as { timestamp?: number; rates?: Record<string, number> };
  const generatedAt =
    typeof data.timestamp === 'number'
      ? new Date(data.timestamp * 1000).toISOString()
      : new Date().toISOString();
  return { generatedAt, source: INTERBANK_SOURCE, rates: pickRates(data.rates, currencyCodes) };
}

async function fromOpenErApi(currencyCodes: string[]): Promise<InterbankSnapshot> {
  const data = (await fetchJson(INTERBANK_FALLBACK_URL)) as {
    result?: string;
    time_last_update_unix?: number;
    rates?: Record<string, number>;
  };
  if (data.result !== 'success') throw new Error(`result=${data.result ?? 'missing'}`);
  const generatedAt =
    typeof data.time_last_update_unix === 'number'
      ? new Date(data.time_last_update_unix * 1000).toISOString()
      : new Date().toISOString();
  return { generatedAt, source: INTERBANK_FALLBACK_SOURCE, rates: pickRates(data.rates, currencyCodes) };
}

export async function fetchInterbankRates(
  currencyCodes: string[] = corridorCurrencyCodes(),
): Promise<InterbankSnapshot> {
  try {
    return await fromExchangeRateFun(currencyCodes);
  } catch (primaryErr) {
    const reason = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
    console.warn(`interbank: ${INTERBANK_SOURCE} failed (${reason}); trying ${INTERBANK_FALLBACK_SOURCE}`);
    return await fromOpenErApi(currencyCodes);
  }
}

/**
 * Max age of an interbank snapshot that may be paired with a quote or price
 * taken "now". The fallback source updates daily — pairing a day-old rate
 * with a fresh quote would book a day of market movement as provider FX cost,
 * which is the bug this whole snapshot exists to avoid.
 */
export const INTERBANK_MAX_PAIRING_AGE_MS = 2 * 60 * 60 * 1000;

export function isFreshEnoughToPair(snapshot: InterbankSnapshot | null, at: Date = new Date()): boolean {
  if (!snapshot) return false;
  const age = at.getTime() - new Date(snapshot.generatedAt).getTime();
  return Number.isFinite(age) && age <= INTERBANK_MAX_PAIRING_AGE_MS;
}
