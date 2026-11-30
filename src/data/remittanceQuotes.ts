// src/data/remittanceQuotes.ts
//
// Bridge layer between scraped remittance quotes (fetched at runtime by
// src/app/page.tsx from the `data` branch's remittance-current/*.json) and
// the ComputedCost shape that MethodTable / MethodGrid / WorldMap consume.
//
// Each scraped quote is dated. On-top fees are normalized to a total-send
// budget at the provider's quoted rate before comparing providers:
//   • totalCost  = sendAmount − (budgetReceiveLocal / interbankRate)
//   • netReceived = sendAmount − totalCost (USD)
//   • feeBreakdown = [flat provider fee, remainder as signed FX]
//
// FX spread is priced against the interbank rate recorded when the quote was
// scraped (`q.interbankRate`), so the quote and its benchmark come from the
// same moment. Comparing a days-old quote with today's live rate books every
// market move since the scrape as provider markup. The live mid-market rate
// passed in by page.tsx is only a fallback for quotes scraped without one.

import type { ComputedCost, FeeBreakdownItem } from '@/types';
import { speedTierFromMinutes } from '@/utils/costCalculator';

// ─── Types (mirror scripts/build-quotes.ts) ────────────────────────────────

export type PayInCategory =
  | 'debit_card' | 'credit_card' | 'bank_account' | 'wallet' | 'cash' | 'other';

export type PayOutCategory =
  | 'bank_deposit' | 'cash_pickup' | 'mobile_wallet'
  | 'debit_card_push' | 'home_delivery' | 'other';

export type SpeedBucket = 'instant' | 'same_day' | 'multi_day';

export interface RemittanceQuote {
  provider: 'wise' | 'western_union';
  corridor: string;
  sendAmount: number;
  sendCurrency: string;
  receiveCurrency: string;
  payIn: string;
  payInLabel: string;
  payInCategory: PayInCategory;
  payOut: string;
  payOutLabel: string;
  payOutCategory: PayOutCategory;
  fxRate: number;
  receiveAmount: number;
  feeUSD: number;
  totalChargedUSD: number;
  speedLabel: string;
  speedMinutesMin: number;
  speedMinutesMax: number;
  speedBucket: SpeedBucket;
  fetchedAt: string;
  /** Interbank USD→receiveCurrency at scrape time; null/absent on older scrapes. */
  interbankRate?: number | null;
}

export const QUOTE_AMOUNTS = [1, 10, 50, 100, 200, 500, 1000, 5000, 10000] as const;

/** Amount presets for the dashboard slider (same as scraped quote tiers). */
export const DASHBOARD_AMOUNTS = QUOTE_AMOUNTS;

// ─── Public lookup helpers ─────────────────────────────────────────────────
// All functions below take the fetched `quotes` array as their first
// argument — the caller (page.tsx) owns the data after fetching it at
// runtime from the `data` branch.

/** Snap an arbitrary slider value to the nearest scraped amount. */
export function nearestScrapedAmount(target: number): number {
  let best: number = QUOTE_AMOUNTS[0];
  let bestDelta = Math.abs(target - best);
  for (const amt of QUOTE_AMOUNTS) {
    const d = Math.abs(target - amt);
    if (d < bestDelta) { best = amt; bestDelta = d; }
  }
  return best;
}

/** All quotes for a given corridor at the snapped-nearest amount. */
export function getQuotesFor(
  quotes: RemittanceQuote[],
  corridor: string,
  rawAmount: number,
): RemittanceQuote[] {
  const amount = nearestScrapedAmount(rawAmount);
  return quotes.filter((q) => q.corridor === corridor && q.sendAmount === amount);
}

// ─── Display helpers ───────────────────────────────────────────────────────

const PROVIDER_DISPLAY: Record<RemittanceQuote['provider'], string> = {
  wise:           'Wise',
  western_union:  'Western Union',
};

const PROVIDER_SOURCE_URL: Record<RemittanceQuote['provider'], string> = {
  wise:           'https://wise.com/us/pricing/send-money',
  western_union:  'https://www.westernunion.com/us/en/web/send-money/start',
};

/** Chip-friendly source label that parseMethodName() can colorize. */
function payInToChip(cat: PayInCategory, raw: string): string {
  switch (cat) {
    case 'debit_card':   return 'Debit';
    case 'credit_card':  return 'Credit';
    // Both of Wise's bank rails are `bank_account`, but they are not the same
    // product: BANK_TRANSFER is the domestic wire (~$12.07 on US-MX at $1k,
    // ~24h) and DIRECT_DEBIT is ACH (~$7.67, seconds). Defaulting the category
    // to 'ACH' labelled both of them "ACH → Bank".
    // WU's AC (slow ACH) / AR (instant) split is left as it was.
    case 'bank_account':
      if (raw === 'BANK_TRANSFER' || raw === 'SWIFT') return 'Wire';
      if (raw === 'AR') return 'Bank';
      return 'ACH';
    case 'wallet':       return 'Card';
    case 'cash':         return 'Cash';
    default:             return raw || 'Unknown';
  }
}

function payOutToChip(cat: PayOutCategory, raw: string): string {
  switch (cat) {
    case 'bank_deposit':    return 'Bank deposit';
    case 'cash_pickup':     return 'Cash pickup';
    case 'mobile_wallet':   return 'Mobile wallet';
    case 'debit_card_push': return 'Card deposit';
    case 'home_delivery':   return 'Home delivery';
    default:
      // WU's HD is home delivery but isn't in the scraper's category map.
      return raw === 'HD' ? 'Home delivery' : 'Other payout';
  }
}

function formatMethodName(q: RemittanceQuote): string {
  const provider = PROVIDER_DISPLAY[q.provider];
  const source = payInToChip(q.payInCategory, q.payIn);
  const delivery = payOutToChip(q.payOutCategory, q.payOut);
  return `${provider} · ${source} → ${delivery}`;
}

// ─── The transform ──────────────────────────────────────────────────────────

/** Benchmark for a quote's FX cost: its own scrape-time rate, else the live one. */
function benchmarkRate(q: RemittanceQuote, liveMidMarketRate: number | null | undefined): number | null {
  if (typeof q.interbankRate === 'number' && q.interbankRate > 0) return q.interbankRate;
  return liveMidMarketRate && liveMidMarketRate > 0 ? liveMidMarketRate : null;
}

/**
 * Convert a scraped quote into the ComputedCost shape the dashboard already
 * renders. When no benchmark rate is available (neither the quote's own
 * scrape-time rate nor `midMarketRate`), FX spread is omitted (we just show
 * the explicit fee).
 */
export function quoteToComputed(
  q: RemittanceQuote,
  midMarketRate: number | null,
): ComputedCost {
  const flatFee = q.feeUSD;

  // Normalize every quote to the slider's total-send budget. Wise's fee is
  // already inside the quoted principal; WU can add it on top, so
  // their recipient amount is scaled down at the provider's quoted rate.
  // FX is SIGNED: positive = recipient got less than interbank (a cost);
  // negative = provider beat the benchmark (a benefit). Matches crypto.
  const benchmark = benchmarkRate(q, midMarketRate);
  const onTopFee = Math.max(0, q.totalChargedUSD - q.sendAmount);
  const quotedLocalPerDollar = q.sendAmount > 0 ? q.receiveAmount / q.sendAmount : 0;
  // The slider is a total USD budget. For providers that add a fee on top of
  // the quoted principal, estimate the smaller principal at the same quote rate.
  const budgetReceiveLocal = Math.max(0, q.receiveAmount - onTopFee * quotedLocalPerDollar);
  let totalCostUSD = flatFee;
  if (benchmark && q.receiveAmount > 0) {
    totalCostUSD = q.sendAmount - budgetReceiveLocal / benchmark;
  }
  const fxCostUSD = totalCostUSD - flatFee;
  // Floor at 0 only for pathological over-cost; do not cap above sendAmount —
  // with a signed FX benefit, netReceived can legitimately exceed the send.
  const netReceivedUSD = Math.max(0, q.sendAmount - totalCostUSD);

  const feeBreakdown: FeeBreakdownItem[] = [];
  if (flatFee > 0) {
    feeBreakdown.push({
      label: `${PROVIDER_DISPLAY[q.provider]} service fee`,
      minCost: flatFee,
      typicalCost: flatFee,
      maxCost: flatFee,
      feeCategory: 'flat',
    });
  }
  if (Math.abs(fxCostUSD) > 0.005) {
    const pct = (fxCostUSD / q.sendAmount) * 100;
    // Same signed-% convention as crypto's "Estimated off-ramp rate (…%)".
    feeBreakdown.push({
      label: `FX spread (${pct.toFixed(2)}%)`,
      minCost: fxCostUSD,
      typicalCost: fxCostUSD,
      maxCost: fxCostUSD,
      feeCategory: 'fx',
    });
  }
  // If nothing else made the cut (e.g. promo $0 fee, no mid-mkt rate),
  // emit a zero-flat placeholder so the table doesn't render a blank row.
  if (feeBreakdown.length === 0) {
    feeBreakdown.push({
      label: `${PROVIDER_DISPLAY[q.provider]} service fee`,
      minCost: 0, typicalCost: 0, maxCost: 0,
      feeCategory: 'flat',
    });
  }

  return {
    // Speed is part of the identity: WU quotes the same pay-in/pay-out pair at
    // several delivery speeds (e.g. "Minutes" and "0-1 days").
    methodId:          `${q.provider}-${q.payIn}-${q.payOut}-${q.speedBucket}`,
    methodName:        formatMethodName(q),
    availability:      'International',
    speed:             q.speedLabel,
    maxLimit:          undefined,
    totalCost:         { min: totalCostUSD, typical: totalCostUSD, max: totalCostUSD },
    netReceived:       { min: netReceivedUSD, typical: netReceivedUSD, max: netReceivedUSD },
    receiveAmountLocal: budgetReceiveLocal,
    feeBreakdown,
    fxConversionPoint: benchmark ? `At ${PROVIDER_DISPLAY[q.provider]}` : undefined,
    receiveCurrency:   q.receiveCurrency,
    source:            PROVIDER_SOURCE_URL[q.provider],
    payInCategory:     q.payInCategory,
    payOutCategory:    q.payOutCategory,
  };
}

/**
 * Get all remittance results for a corridor + amount, sorted cheapest first.
 * This is what page.tsx splices into `categoryResults` in place of the
 * calculator output for the `remittance_services` category.
 *
 * Optional sendFilter / receiveFilter are arrays of PayInCategory /
 * PayOutCategory strings. Empty array = no filter (all pass).
 * maxSpeedTier (0=Instant … 3=Any) filters on each quote's worst-case delivery time.
 */
export function getRemittanceComputed(
  quotes: RemittanceQuote[],
  corridor: string,
  rawAmount: number,
  midMarketRate: number | null,
  sendFilter?: string[],
  receiveFilter?: string[],
  maxSpeedTier?: number,
): ComputedCost[] {
  return getQuotesFor(quotes, corridor, rawAmount)
    .filter((q) => !sendFilter?.length || sendFilter.includes(q.payInCategory))
    .filter((q) => !receiveFilter?.length || receiveFilter.includes(q.payOutCategory))
    .filter((q) => maxSpeedTier === undefined || speedTierFromMinutes(q.speedMinutesMax) <= maxSpeedTier)
    .map((q) => quoteToComputed(q, midMarketRate))
    .sort((a, b) => a.totalCost.typical - b.totalCost.typical)
    // WU's scrape returns exact repeats of one option (same pay-in, pay-out,
    // speed and price); duplicate methodIds collide as React keys, so keep
    // only the cheapest of each.
    .filter((r, i, all) => all.findIndex((o) => o.methodId === r.methodId) === i);
}

/** Unique payInCategory values available for a corridor (across all amounts). */
export function getAvailablePayInCategories(quotes: RemittanceQuote[], corridor: string): PayInCategory[] {
  const seen = new Set<PayInCategory>();
  for (const q of quotes) {
    if (q.corridor === corridor) seen.add(q.payInCategory);
  }
  return Array.from(seen);
}

/** Unique payOutCategory values available for a corridor (across all amounts). */
export function getAvailablePayOutCategories(quotes: RemittanceQuote[], corridor: string): PayOutCategory[] {
  const seen = new Set<PayOutCategory>();
  for (const q of quotes) {
    if (q.corridor === corridor) seen.add(q.payOutCategory);
  }
  return Array.from(seen);
}

/**
 * Cheap helper for the sidebar best-cost summary across corridors — returns
 * just the lowest total cost at the snapped amount, using the same FX benchmark
 * as quoteToComputed.
 *
 * sendFilter / receiveFilter mirror the same params as getRemittanceComputed.
 * Empty array = no filter.
 */
export function getRemittanceBestFee(
  quotes: RemittanceQuote[],
  corridor: string,
  rawAmount: number,
  sendFilter?: string[],
  receiveFilter?: string[],
  midMarketRate?: number | null,
): number | null {
  const matched = getQuotesFor(quotes, corridor, rawAmount)
    .filter((q) => !sendFilter?.length || sendFilter.includes(q.payInCategory))
    .filter((q) => !receiveFilter?.length || receiveFilter.includes(q.payOutCategory));
  if (matched.length === 0) return null;
  let best = Infinity;
  for (const q of matched) {
    const result = quoteToComputed(q, midMarketRate ?? null);
    if (result.isAvailable !== false && result.totalCost.typical < best) best = result.totalCost.typical;
  }
  return Number.isFinite(best) ? best : null;
}
