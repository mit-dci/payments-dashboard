

export interface Corridor {
  senderCountry: string;   // ISO2, e.g. "US"
  senderCurrency: string;  // ISO3, e.g. "USD"
  receiverCountry: string; // ISO2, e.g. "MX"
  receiverCurrency: string;// ISO3, e.g. "MXN"
}

export interface Quote {
  provider: 'wise';
  corridor: string;             // "US-MX"
  sendAmount: number;
  sendCurrency: string;
  receiveCurrency: string;
  payIn: string;                // "BANK_TRANSFER" | "DEBIT" | "CREDIT" | "BALANCE" | "APPLE_PAY" | "GOOGLE_PAY" | …
  payOut: string;               // typically "BANK_TRANSFER"
  payInLabel: string;           // human-readable
  fxRate: number;
  receiveAmount: number;
  feeUSD: number;               // total fee after discount
  providerFeeUSD: number;       // Wise's "our fee"
  payInFeeUSD: number;          // payment-method-specific fee (ACH, debit, credit, …)
  discountUSD: number;          // volume discount (negative number, or 0)
  totalChargedUSD: number;      // what the customer pays (sourceAmount; fee already inside)
  feePercentage?: number;       // feePercentage from response (decimal, e.g. 0.0051 = 0.51%)
  estimatedDelivery?: string;   // ISO timestamp from response
  estimatedDeliveryMs?: number; // ETA in ms from now
  speedLabel: string;           // human-readable, e.g. "Seconds" or "1 business day"
  fetchedAt: string;            // ISO timestamp
}

const ENDPOINT = 'https://wise.com/gateway/v3/quotes/';

const HEADERS = {
  'Content-Type': 'application/json',
  Accept: 'application/json',
};

const PAY_IN_LABELS: Record<string, string> = {
  // v3's BANK_TRANSFER carries the *wire* fee, not ACH — cross-checked against
  // wise.com's own pay-in picker (wire 12.07 / ACH 7.67 on US-MX at $1,000)
  // and against v4 comparisons, where payInMethod=BANK_TRANSFER returns the
  // same 12.07. ACH is a separate rail; see DIRECT_DEBIT below.
  BANK_TRANSFER: 'Wire transfer',
  DIRECT_DEBIT: 'Bank transfer (ACH)',
  DEBIT: 'Debit card',
  CREDIT: 'Credit card',
  BALANCE: 'Wise balance',
  APPLE_PAY: 'Apple Pay',
  GOOGLE_PAY: 'Google Pay',
  PISP: 'Open banking',
  SWIFT: 'SWIFT wire',
};

interface RawPriceItem {
  type: string;                       // "PAYIN" | "TRANSFERWISE" | "DISCOUNT" | …
  label?: string;
  value: { amount: number; currency: string; label?: string };
  adjustments?: {
    items?: Array<{
      type: string;                   // e.g. "HAT_VOLUME_DISCOUNT"
      value: { amount: number; currency: string };
    }>;
  };
}

interface RawPaymentOption {
  payIn: string;
  payOut: string;
  sourceCurrency: string;
  targetCurrency: string;
  sourceAmount: number;
  targetAmount: number;
  estimatedDelivery?: string;
  formattedEstimatedDelivery?: string;
  feePercentage?: number;
  disabled?: boolean;
  fee?: {
    transferwise: number;
    payIn: number;
    discount: number;
    total: number;
  };
  price?: {
    total?: { value: { amount: number; currency: string } };
    items?: RawPriceItem[];
  };
}

interface RawResponse {
  sourceAmount: number;
  rate: number;                 // mid-market conversion rate (fee is not baked in)
  paymentOptions: RawPaymentOption[];
}

// ─── v4 comparisons (the only source for the ACH rail) ─────────────────────
//
// v3/quotes does not expose Wise's US ACH pay-in at all — verified by calling
// it with preferredPayIn ACH / DIRECT_DEBIT, with payInMethod, with no
// preference, and from wise.com's own origin with its cookies. All return the
// same 19 options, none of them ACH. The marketing page gets ACH from this
// endpoint instead (keyless, no auth), so we use it for that one rail.
//
// v4 is deliberately NOT the primary source: it returns one option per
// request, drops the transferwise/payIn fee split, 400s on CARD, and — worst
// for a data pipeline — *silently defaults* on values it does not recognise
// (BALANCE, PISP and SWIFT all echo the DIRECT_DEBIT price rather than
// erroring). Hence the cross-check in fetchQuotes before we trust a row.

const COMPARISONS_ENDPOINT = 'https://wise.com/gateway/v4/comparisons';

interface RawComparisonQuote {
  fee: number;
  rate: number;
  receivedAmount: number;
  markup?: number;
  isConsideredMidMarketRate?: boolean;
  deliveryEstimation?: {
    duration?: { min?: string; max?: string };
  };
}

interface RawComparisonResponse {
  providers?: Array<{
    alias?: string;
    name?: string;
    quotes?: RawComparisonQuote[];
  }>;
}

/**
 * Parse the ISO-8601 durations v4 actually emits (PT1S, PT30M, PT24H, P1D).
 * Returns ms, or undefined if the shape is unfamiliar — we would rather fall
 * back to a label than invent a delivery time.
 */
export function parseIsoDurationMs(iso?: string): number | undefined {
  if (!iso) return undefined;
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso.trim());
  if (!m) return undefined;
  const [, d, h, min, s] = m;
  if (!d && !h && !min && !s) return undefined;
  return (
    (Number(d ?? 0) * 86_400 + Number(h ?? 0) * 3_600 + Number(min ?? 0) * 60 + Number(s ?? 0)) * 1000
  );
}

interface ComparisonQuote {
  feeUSD: number;
  rate: number;
  receiveAmount: number;
  deliveryMaxMs?: number;
}

async function fetchComparisonQuote(
  corridor: Corridor,
  sendAmount: number,
  payInMethod: string,
): Promise<ComparisonQuote | null> {
  const url =
    `${COMPARISONS_ENDPOINT}?sendAmount=${sendAmount}` +
    `&sourceCurrency=${corridor.senderCurrency}` +
    `&targetCurrency=${corridor.receiverCurrency}` +
    `&sourceCountry=${corridor.senderCountry}` +
    `&filter=POPULAR&includeWise=true&numberOfProviders=3` +
    `&payInMethod=${payInMethod}`;

  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) return null;

  const data = (await res.json()) as RawComparisonResponse;
  const wiseRow = (data.providers ?? []).find((p) => /wise/i.test(p.alias ?? p.name ?? ''));
  const quote = wiseRow?.quotes?.[0];
  if (!quote || !Number.isFinite(quote.fee) || !Number.isFinite(quote.rate)) return null;

  return {
    feeUSD: quote.fee,
    rate: quote.rate,
    receiveAmount: quote.receivedAmount,
    deliveryMaxMs: parseIsoDurationMs(quote.deliveryEstimation?.duration?.max),
  };
}

function speedFromDeliveryMs(ms?: number): string {
  if (ms === undefined) return 'Unknown';
  if (ms <= 60_000) return 'Seconds';
  if (ms <= 30 * 60_000) return 'Minutes';
  const hours = ms / 3_600_000;
  if (hours <= 1.5) return '~1 hour';
  if (hours <= 24) return `Within ${Math.ceil(hours)} hours`;
  const days = Math.ceil(hours / 24);
  return days === 1 ? '1 business day' : `${days} business days`;
}

function buildPayload(corridor: Corridor, sendAmount: number) {
  return {
    sourceCurrency: corridor.senderCurrency,
    targetCurrency: corridor.receiverCurrency,
    sourceAmount: sendAmount,
    profileCountry: corridor.senderCountry,
    preferredPayIn: 'BANK_TRANSFER',
  };
}

/**
 * Wise's fee comes out of the principal, so the recipient should get
 * (sendAmount − fee) × rate. If that identity breaks, Wise changed a
 * convention on us and every downstream cost is suspect — say so loudly
 * rather than publishing it.
 */
function warnIfConventionMismatch(
  corridorKey: string,
  payIn: string,
  sendAmount: number,
  feeUSD: number,
  rate: number,
  targetAmount: number,
): void {
  if (!Number.isFinite(rate) || !Number.isFinite(targetAmount)) return;
  const impliedTarget = (sendAmount - feeUSD) * rate;
  if (Math.abs(impliedTarget - targetAmount) > 0.5) {
    console.warn(
      `Wise quote convention mismatch: ${corridorKey} amount=${sendAmount} payIn=${payIn} ` +
        `impliedTarget=${impliedTarget} actualTarget=${targetAmount} rate=${rate} fee=${feeUSD}`,
    );
  }
}

export async function fetchQuotes(
  corridor: Corridor,
  sendAmount: number,
): Promise<Quote[]> {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify(buildPayload(corridor, sendAmount)),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Wise request failed: ${res.status} ${res.statusText} ${text.slice(0, 200)}`);
  }

  const data = (await res.json()) as RawResponse;

  const fetchedAt = new Date().toISOString();
  const now = Date.now();
  const corridorKey = `${corridor.senderCountry}-${corridor.receiverCountry}`;
  const quotes: Quote[] = [];

  for (const opt of data.paymentOptions ?? []) {
    if (opt.disabled) continue;

    const providerFee = opt.fee?.transferwise ?? 0;
    const payInFee = opt.fee?.payIn ?? 0;
    const discount = opt.fee?.discount ?? 0;
    const totalFee = opt.fee?.total ?? providerFee + payInFee - discount;

    // Wise's `rate` is the mid-market conversion applied to the post-fee
    // principal. Do not derive it from target/source — that bakes the fee
    // into the FX rate and makes it appear to change with transfer size.
    const fxRate = data.rate;

    warnIfConventionMismatch(corridorKey, opt.payIn, opt.sourceAmount, totalFee, fxRate, opt.targetAmount);

    const etaMs = opt.estimatedDelivery
      ? Math.max(0, new Date(opt.estimatedDelivery).getTime() - now)
      : undefined;

    quotes.push({
      provider: 'wise',
      corridor: corridorKey,
      sendAmount: opt.sourceAmount,
      sendCurrency: opt.sourceCurrency,
      receiveCurrency: opt.targetCurrency,
      payIn: opt.payIn,
      payOut: opt.payOut,
      payInLabel: PAY_IN_LABELS[opt.payIn] ?? opt.payIn,
      fxRate,
      receiveAmount: opt.targetAmount,
      feeUSD: totalFee,
      providerFeeUSD: providerFee,
      payInFeeUSD: payInFee,
      discountUSD: discount,
      totalChargedUSD: opt.sourceAmount,
      feePercentage: opt.feePercentage,
      estimatedDelivery: opt.estimatedDelivery,
      estimatedDeliveryMs: etaMs,
      speedLabel: opt.formattedEstimatedDelivery ?? speedFromDeliveryMs(etaMs),
      fetchedAt,
    });
  }

  // ─── ACH, via v4 comparisons ─────────────────────────────────────────────
  //
  // We ask v4 for the wire as well as ACH purely as a guard: because v4
  // silently substitutes the default price for pay-in methods it does not
  // recognise, a DIRECT_DEBIT row is only trustworthy if the endpoint is
  // demonstrably honouring payInMethod at all. Getting v3's exact wire fee
  // back from v4's BANK_TRANSFER proves it is, and that the two endpoints
  // agree on the corridor. If either fails, publish the v3 rails alone
  // rather than a number we cannot attribute to a rail.
  const wireFromV3 = quotes.find((q) => q.payIn === 'BANK_TRANSFER');

  const [achV4, wireV4] = await Promise.all([
    fetchComparisonQuote(corridor, sendAmount, 'DIRECT_DEBIT').catch(() => null),
    fetchComparisonQuote(corridor, sendAmount, 'BANK_TRANSFER').catch(() => null),
  ]);

  const endpointsAgree =
    achV4 !== null &&
    wireV4 !== null &&
    wireFromV3 !== undefined &&
    Math.abs(wireV4.feeUSD - wireFromV3.feeUSD) < 0.01 &&
    Math.abs(achV4.feeUSD - wireV4.feeUSD) >= 0.01;

  if (achV4 && !endpointsAgree) {
    console.warn(
      `Wise ACH skipped: ${corridorKey} amount=${sendAmount} — v4 did not corroborate v3 ` +
        `(v3 wire=${wireFromV3?.feeUSD} v4 wire=${wireV4?.feeUSD} v4 ach=${achV4.feeUSD})`,
    );
  }

  if (achV4 && endpointsAgree) {
    warnIfConventionMismatch(
      corridorKey, 'DIRECT_DEBIT', sendAmount, achV4.feeUSD, achV4.rate, achV4.receiveAmount,
    );

    quotes.push({
      provider: 'wise',
      corridor: corridorKey,
      sendAmount,
      sendCurrency: corridor.senderCurrency,
      receiveCurrency: corridor.receiverCurrency,
      payIn: 'DIRECT_DEBIT',
      payOut: 'BANK_TRANSFER',
      payInLabel: PAY_IN_LABELS.DIRECT_DEBIT,
      fxRate: achV4.rate,
      receiveAmount: achV4.receiveAmount,
      feeUSD: achV4.feeUSD,
      // v4 does not break the fee into transferwise/payIn components. Leave
      // them at 0 rather than guessing a split; feeUSD is the authoritative
      // total and the only figure the cost engine consumes.
      providerFeeUSD: 0,
      payInFeeUSD: 0,
      discountUSD: 0,
      totalChargedUSD: sendAmount,
      estimatedDeliveryMs: achV4.deliveryMaxMs,
      speedLabel: speedFromDeliveryMs(achV4.deliveryMaxMs),
      fetchedAt,
    });

    // v3 reports ~32 minutes for BANK_TRANSFER, but that is the ACH-like
    // speed attached to the wire's price. v4 says PT24H and wise.com's own
    // picker agrees ("should arrive by Friday"), so take v4's estimate —
    // otherwise the wire lands in the wrong speed bucket.
    if (wireFromV3 && wireV4?.deliveryMaxMs !== undefined) {
      wireFromV3.estimatedDeliveryMs = wireV4.deliveryMaxMs;
      wireFromV3.speedLabel = speedFromDeliveryMs(wireV4.deliveryMaxMs);
    }
  }

  return quotes;
}

export async function fetchQuotesForAmounts(
  corridor: Corridor,
  sendAmounts: number[],
): Promise<Quote[]> {
  const all: Quote[] = [];
  for (const amt of sendAmounts) {
    const quotes = await fetchQuotes(corridor, amt);
    all.push(...quotes);
    // small delay between requests
    await new Promise((r) => setTimeout(r, 400));
  }
  return all;
}
