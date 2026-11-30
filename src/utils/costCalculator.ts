import {
  TransferMethod,
  ComputedCost,
  FeeBreakdownItem,
  BaseFee,
  TransferInput,
  FeeToggles,
} from '@/types';

// ---------------------------------------------------------------------------
// Speed tier classification
// 0 = Instant  (seconds / minutes)
// 1 = Same Day (hours, < 24 h)
// 2 = Under 3 Days
// 3 = Slow / Any (3–5 days or more)
// ---------------------------------------------------------------------------
const SPEED_TIER_MAP: Record<string, number> = {
  '12–24 seconds globally':                          0,
  'Instant':                                         0,
  'Instant or minutes':                              0,
  '< 1 hour':                                        0,
  'Minutes to 2 days':                               1,
  'Less than 24 hours':                              1,
  'Hours or longer':                                 1,
  'Same day':                                        1,
  'Same day to 2 days':                              1,
  'Instant on-ramp + 1–3 days off-ramp':             2,
  'Instant on-ramp + ~30–60 min network':            2,
  'Instant on-ramp + 1–3 days withdrawal hold':      2,
  '1–3 days (ACH)':                                  2,
  '1–3 days':                                        2,
  '2–3 days':                                        2,
  '1–4 days':                                        3,
  'Instant buy/trade, 3–5 days withdrawal hold':     2,
  'Instant buy, 3–5 days withdrawal hold':           2,
  '3–5 days':                                        3,
  // Speed breakdown sub-strings (on-ramp / network / off-ramp legs)
  '12–24 sec (ETH mainnet)':                         0,
  '< 1 min (Base L2)':                               0,
  '~30–60 min (3 confirmations)':                    0,
  '~10–45 min (SPEI, MX)':                           0,
  '~1–5 min (GCash/InstaPay)':                       0,
  'Instant (card)':                                  0,
  'Instant buy, 3–5 day ACH hold':                   2,
  'Varies by exchange':                              1,
};

/** Tier for a worst-case delivery time in minutes (same thresholds as the filter chips). */
export function speedTierFromMinutes(maxMinutes: number): number {
  if (maxMinutes <= 60) return 0;
  if (maxMinutes <= 24 * 60) return 1;
  if (maxMinutes <= 3 * 24 * 60) return 2;
  return 3;
}

const SPEED_UNIT_MINUTES: Array<[RegExp, number]> = [
  [/^s(ec|econds?)?$/, 1 / 60],
  [/^m(in|ins|inutes?)?$/, 1],
  [/^(h|hrs?|hours?)$/, 60],
  [/^(days?|business days?)$/, 24 * 60],
  [/^weeks?$/, 7 * 24 * 60],
];

/**
 * Worst-case minutes in a free-text speed label, e.g. "~10 sec (Polygon)",
 * "6–12 hours (Luno bank transfer)", "~10 min (FAST) – 2 hrs (EFT)": the
 * largest number-with-unit wins. Falls back to keywords, then null.
 */
function parseSpeedMinutes(speed: string): number | null {
  const label = speed.toLowerCase();
  let worst: number | null = null;
  const re = /(\d+(?:\.\d+)?)\s*(business days?|[a-z]+)/g;
  for (let m = re.exec(label); m !== null; m = re.exec(label)) {
    const word = m[2];
    const unit = SPEED_UNIT_MINUTES.find(([unitRe]) => unitRe.test(word));
    if (!unit) continue;
    const minutes = Number(m[1]) * unit[1];
    if (worst === null || minutes > worst) worst = minutes;
  }
  if (worst !== null) return worst;
  if (/next day/.test(label)) return 2 * 24 * 60;
  if (/same day|hours/.test(label)) return 12 * 60;
  if (/instant|seconds|minutes/.test(label)) return 0;
  return null;
}

export function getSpeedTier(speed: string): number {
  const mapped = SPEED_TIER_MAP[speed];
  if (mapped !== undefined) return mapped;
  const minutes = parseSpeedMinutes(speed);
  return minutes === null ? 3 : speedTierFromMinutes(minutes);
}

// Tiny helper used to render market names (e.g. "bitso" → "Bitso") in labels.
function capitalize(s: string): string {
  return s.length === 0 ? s : s.charAt(0).toUpperCase() + s.slice(1);
}

interface FeeCalcResult {
  min: number;
  typical: number;
  max: number;
}

function extractFeeValues(fee: BaseFee | undefined, amount?: number): FeeCalcResult {
  if (!fee) return { min: 0, typical: 0, max: 0 };
  if (fee.tiers && amount !== undefined) {
    const tier = fee.tiers.find(t => amount <= t.maxAmount) ?? fee.tiers[fee.tiers.length - 1];
    return { min: tier.min, typical: tier.value, max: tier.max };
  }
  const min = fee.min ?? fee.value ?? 0;
  const max = fee.max ?? fee.value ?? 0;
  const typical = fee.value ?? (min + max) / 2;
  return { min, typical, max };
}

function calculatePercentageFee(amount: number, feePercent: BaseFee | undefined): FeeCalcResult {
  if (!feePercent) return { min: 0, typical: 0, max: 0 };
  const percentValues = extractFeeValues(feePercent, amount);
  let min = (amount * percentValues.min) / 100;
  let typical = (amount * percentValues.typical) / 100;
  let max = (amount * percentValues.max) / 100;
  if (feePercent.minFeeUSD !== undefined) {
    min = Math.max(min, feePercent.minFeeUSD);
    typical = Math.max(typical, feePercent.minFeeUSD);
    max = Math.max(max, feePercent.minFeeUSD);
  }
  if (feePercent.maxFeeUSD !== undefined) {
    min = Math.min(min, feePercent.maxFeeUSD);
    typical = Math.min(typical, feePercent.maxFeeUSD);
    max = Math.min(max, feePercent.maxFeeUSD);
  }
  return { min, typical, max };
}

function addFees(a: FeeCalcResult, b: FeeCalcResult): FeeCalcResult {
  return { min: a.min + b.min, typical: a.typical + b.typical, max: a.max + b.max };
}

function feeLabel(baseLabel: string, fee: BaseFee | undefined, amount?: number, withPercent = false): string {
  if (!fee) return baseLabel;
  if (fee.description) return fee.description;
  if (!withPercent) return baseLabel;
  const pv = extractFeeValues(fee, amount);
  return `${baseLabel} (${pv.typical}%)`;
}

/**
 * Estimated off-ramp FX context. Rates are exchange sell-side bids keyed by
 * `"market:instrument"` and compared against the interbank USD/local rate. The
 * resulting % delta overrides the static `fxLossPercent` value in crypto.json.
 *
 * The override is *signed*: when the exchange pays more local currency per
 * stablecoin than interbank (e.g. USDC trading at a premium in LATAM), the FX
 * line shows up as a *negative* cost — i.e. the recipient nets MORE than
 * mid-market.
 */
export interface CryptoFxContext {
  cryptoMids: Record<string, number>;    // Legacy name; values are estimated sell-side bids.
  cryptoRateMeta?: Record<string, {
    source: string;
    timestamp: string | null;
    isStale?: boolean;
    isAnomaly?: boolean;
    bidDepthBase?: number;
  }>;
  midMarketRate: number | null;          // 1 USD = X local currency
  localCurrency: string | null;          // ISO 4217 of the recipient leg, e.g. "MXN"
  /**
   * Per-chain network fee the sender pays Coinbase, keyed by chain id
   * ("ethereum"), built from the hourly gas snapshot and Coinbase's billing
   * model; `label` is the full breakdown label. Used for methods with
   * `networkFeeSource`.
   */
  networkFeesUSD?: Record<string, { min: number; typical: number; max: number; label: string }>;
}

/**
 * Network name from a route's providerFlow label: "USDC on Solana (Quidax does
 * not accept Base)" → "Solana", "USDT on Polygon" → "Polygon".
 */
function routeNetworkName(label?: string): string | null {
  const name = label?.replace(/\s*\(.*$/, '').replace(/^\S+\s+on\s+/i, '').trim();
  return name || null;
}

/** A short generic headline speed must not contradict a slower settlement leg. */
function withSettlementSpeed(method: TransferMethod, toggles?: FeeToggles): TransferMethod {
  const offRamp = method.speedBreakdown?.offRamp;
  if (offRamp && (!toggles || toggles.receivingInUSD) && getSpeedTier(method.speed) < getSpeedTier(offRamp)) {
    return { ...method, speed: `${offRamp} after arrival` };
  }
  return method;
}

export function calculateCost(
  amount: number,
  method: TransferMethod,
  toggles?: FeeToggles,
  fxCtx?: CryptoFxContext
): ComputedCost {
  method = withSettlementSpeed(method, toggles);
  const fees = method.fees as Record<string, BaseFee | undefined>;
  const breakdown: FeeBreakdownItem[] = [];
  let totalCost: FeeCalcResult = { min: 0, typical: 0, max: 0 };

  // Flat fees, FX spread, and network fee always apply regardless of scenario
  const inclFlat    = true;
  const inclFx      = true;
  const inclNetwork = true;
  // On-ramp applies only when sender is paying in USD (needs to buy crypto first)
  const inclOnRamp  = !toggles || toggles.sendingInUSD;
  // Off-ramp applies only when recipient receives fiat (needs to convert crypto back)
  const inclOffRamp = !toggles || toggles.receivingInUSD;

  // Send fee (flat USD) — FLAT
  if (inclFlat && fees.sendFeeUSD) {
    const f = extractFeeValues(fees.sendFeeUSD, amount);
    if (f.max > 0) {
      breakdown.push({ label: 'Send Fee', minCost: f.min, typicalCost: f.typical, maxCost: f.max, feeCategory: 'flat' });
      totalCost = addFees(totalCost, f);
    }
  }

  // Send fee (percentage) — FLAT
  if (inclFlat && fees.sendFeePercent) {
    const f = calculatePercentageFee(amount, fees.sendFeePercent);
    if (f.max > 0) {
      breakdown.push({ label: feeLabel('Send Fee', fees.sendFeePercent, amount, true), minCost: f.min, typicalCost: f.typical, maxCost: f.max, feeCategory: method.providerFlow?.network ? 'network' : 'flat' });
      totalCost = addFees(totalCost, f);
    }
  }

  // Receive fee — FLAT
  if (inclFlat && fees.receiveFeeUSD) {
    const f = extractFeeValues(fees.receiveFeeUSD, amount);
    if (f.max > 0) {
      breakdown.push({ label: 'Receive Fee', minCost: f.min, typicalCost: f.typical, maxCost: f.max, feeCategory: 'flat' });
      totalCost = addFees(totalCost, f);
    }
  }

  // FX Spread — FX (hidden)
  if (inclFx && fees.fxSpreadPercent) {
    const f = calculatePercentageFee(amount, fees.fxSpreadPercent);
    if (f.max > 0) {
      breakdown.push({ label: feeLabel('FX Spread', fees.fxSpreadPercent, amount, true), minCost: f.min, typicalCost: f.typical, maxCost: f.max, feeCategory: 'fx' });
      totalCost = addFees(totalCost, f);
    }
  }

  // SWIFT/Intermediary fee — FLAT
  if (inclFlat && fees.swiftFeeUSD) {
    const f = extractFeeValues(fees.swiftFeeUSD, amount);
    if (f.max > 0) {
      breakdown.push({ label: 'SWIFT/Intermediary Fee', minCost: f.min, typicalCost: f.typical, maxCost: f.max, feeCategory: 'flat' });
      totalCost = addFees(totalCost, f);
    }
  }

  // On-ramp fee percent — ONRAMP
  if (inclOnRamp && fees.onRampFeePercent) {
    const f = calculatePercentageFee(amount, fees.onRampFeePercent);
    const hasOnRamp =
      !!(method.providerFlow?.onRamp?.trim()) ||
      !!(method.speedBreakdown?.onRamp);
    if (f.max > 0) {
      breakdown.push({ label: feeLabel('On-Ramp Fee', fees.onRampFeePercent, amount, true), minCost: f.min, typicalCost: f.typical, maxCost: f.max, feeCategory: 'onramp' });
      totalCost = addFees(totalCost, f);
    } else if (f.max === 0 && hasOnRamp) {
      breakdown.push({
        label: feeLabel('On-Ramp Fee', fees.onRampFeePercent, amount, true),
        minCost: 0,
        typicalCost: 0,
        maxCost: 0,
        feeCategory: 'onramp',
      });
    }
  }

  // On-ramp fee USD — ONRAMP
  if (inclOnRamp && fees.onRampFeeUSD) {
    const f = extractFeeValues(fees.onRampFeeUSD, amount);
    if (f.max > 0) {
      breakdown.push({ label: feeLabel('On-Ramp Fee', fees.onRampFeeUSD, amount), minCost: f.min, typicalCost: f.typical, maxCost: f.max, feeCategory: 'onramp' });
      totalCost = addFees(totalCost, f);
    }
  }

  // On-ramp spread (e.g. Coinbase Simple Trade quote spread) — ONRAMP
  if (inclOnRamp && fees.onRampSpreadPercent) {
    const f = calculatePercentageFee(amount, fees.onRampSpreadPercent);
    if (f.max > 0) {
      breakdown.push({ label: feeLabel('On-Ramp Spread', fees.onRampSpreadPercent, amount, true), minCost: f.min, typicalCost: f.typical, maxCost: f.max, feeCategory: 'onramp' });
      totalCost = addFees(totalCost, f);
    }
  }

  // Network fee — NETWORK
  // Always shown for routes with a network leg, even at $0 (USDC on Base,
  // Solana, …: Coinbase covers it), so the breakdown says it was considered.
  const networkName = routeNetworkName(method.providerFlow?.network);
  const liveNetworkFee = method.networkFeeSource ? fxCtx?.networkFeesUSD?.[method.networkFeeSource.chain] : undefined;
  if (inclNetwork && liveNetworkFee) {
    const f = { min: liveNetworkFee.min, typical: liveNetworkFee.typical, max: liveNetworkFee.max };
    breakdown.push({ label: liveNetworkFee.label, minCost: f.min, typicalCost: f.typical, maxCost: f.max, feeCategory: 'network' });
    totalCost = addFees(totalCost, f);
  } else if (inclNetwork && fees.networkFeeUSD) {
    const f = extractFeeValues(fees.networkFeeUSD, amount);
    if (f.max > 0) {
      const label = fees.networkFeeUSD.description || (networkName ? `Network Fee (${networkName})` : 'Network Fee');
      breakdown.push({ label, minCost: f.min, typicalCost: f.typical, maxCost: f.max, feeCategory: 'network' });
      totalCost = addFees(totalCost, f);
    } else if (networkName) {
      breakdown.push({ label: `Network Fee (${networkName} · free on Coinbase)`, minCost: 0, typicalCost: 0, maxCost: 0, feeCategory: 'network' });
    }
  }

  // Off-ramp fee percent — OFFRAMP
  if (inclOffRamp && fees.offRampFeePercent) {
    const f = calculatePercentageFee(amount, fees.offRampFeePercent);
    if (f.max > 0) {
      if (method.providerFlow?.offRamp === 'CoinDCX') {
        const tradingShare = 0.59 / 1.59;
        const split = (share: number) => ({ minCost: f.min * share, typicalCost: f.typical * share, maxCost: f.max * share });
        breakdown.push({ label: 'CoinDCX trading fee (0.50% + 18% GST)', ...split(tradingShare), feeCategory: 'offramp' });
        breakdown.push({ label: 'India TDS withheld (1%; may be creditable on tax filing)', ...split(1 - tradingShare), feeCategory: 'offramp' });
      } else {
        breakdown.push({ label: feeLabel('Off-Ramp Fee', fees.offRampFeePercent, amount, true), minCost: f.min, typicalCost: f.typical, maxCost: f.max, feeCategory: 'offramp' });
      }
      totalCost = addFees(totalCost, f);
    }
  }

  // Off-ramp fee USD — OFFRAMP
  if (inclOffRamp && fees.offRampFeeUSD) {
    // Coins.ph charges ₱5 per InstaPay cash-out, capped at ₱50,000 each.
    const isCoinsInstapay = method.providerFlow?.offRamp === 'Coins Pro'
      && /InstaPay/.test(method.providerFlow?.settlement ?? '');
    const rateKey = method.fxRateSource && `${method.fxRateSource.market}:${method.fxRateSource.instrument}`;
    const localPerUSD = (rateKey && fxCtx?.cryptoMids[rateKey]) || fxCtx?.midMarketRate || 0;
    const payoutBeforeFx = Math.max(0, amount - totalCost.typical);
    const cashOutCount = isCoinsInstapay && localPerUSD > 0
      ? Math.max(1, Math.ceil(payoutBeforeFx * localPerUSD / 50_000)) : 0;
    const f = cashOutCount > 0 && fxCtx?.midMarketRate
      ? { min: cashOutCount * 5 / fxCtx.midMarketRate, typical: cashOutCount * 5 / fxCtx.midMarketRate, max: cashOutCount * 5 / fxCtx.midMarketRate }
      : extractFeeValues(fees.offRampFeeUSD, amount);
    if (f.max > 0) {
      const label = cashOutCount > 0 ? `InstaPay cash-out (${cashOutCount} × ₱5; ₱50,000 per transfer)` : feeLabel('Off-Ramp Fee', fees.offRampFeeUSD, amount);
      breakdown.push({ label, minCost: f.min, typicalCost: f.typical, maxCost: f.max, feeCategory: 'offramp' });
      totalCost = addFees(totalCost, f);
    }
  }

  // FX Loss (crypto) — FX
  // An estimated FX override only makes sense for *stablecoin* off-ramp pairs (USDC,
  // USDT, DAI, ...) where 1 token ≈ $1 — that's what makes the exchange's
  // token/local price directly comparable to the interbank USD/local rate.
  // For BTC/ETH the pair is priced *per asset*, not per dollar, so the math
  // would compare e.g. 1,146,175 MXN/BTC against 17.30 MXN/USD — bogus.
  const STABLECOIN_BASES = new Set(['USDC', 'USDT', 'DAI', 'PYUSD', 'USDP']);
  const configuredInstrument = method.fxRateSource?.instrument.split('-') ?? [];
  const configuredBase = configuredInstrument[0];
  const methodIdBase = method.id.split('_')[0].toUpperCase();
  const isStablecoinMethod = STABLECOIN_BASES.has(configuredBase) || STABLECOIN_BASES.has(methodIdBase);
  // A route whose off-ramp can't sell this asset is unavailable outright, so
  // there is no FX estimate to compute for it.
  const offRampUnavailableReason = inclOffRamp ? method.offRampUnavailableReason ?? null : null;
  const requiresEstimatedFx = inclFx && inclOffRamp && isStablecoinMethod && offRampUnavailableReason === null;
  let liveFxPct: number | null = null;
  let fxUnavailableReason: string | null = null;
  let liveFxDetail: {
    base: string;
    quote: string;
    rate: number;
    market: string;
    source: string;
    timestamp: string | null;
    isAnomaly?: boolean;
  } | null = null;

  if (requiresEstimatedFx && !method.fxRateSource) {
    fxUnavailableReason = 'Estimated off-ramp rate unavailable for this stablecoin route.';
  } else if (requiresEstimatedFx && (!fxCtx?.midMarketRate || !fxCtx.localCurrency)) {
    fxUnavailableReason = 'Estimated off-ramp rate is waiting for FX benchmark data.';
  } else if (requiresEstimatedFx && fxCtx && method.fxRateSource && fxCtx.midMarketRate && fxCtx.localCurrency) {
    const [base, quote] = method.fxRateSource.instrument.split('-');
    // Guard 1: quote currency must match the corridor's local currency.
    // Guard 2: base must be a stablecoin (see comment above).
    if (quote !== fxCtx.localCurrency || !STABLECOIN_BASES.has(base)) {
      fxUnavailableReason = 'Estimated off-ramp rate does not match the destination currency.';
    } else {
      const key = `${method.fxRateSource.market}:${method.fxRateSource.instrument}`;
      const cryptoMid = fxCtx.cryptoMids[key];
      const meta = fxCtx.cryptoRateMeta?.[key];
      if (meta?.isStale) {
        fxUnavailableReason = 'Estimated off-ramp rate is stale.';
      } else if (meta?.bidDepthBase !== undefined && meta.bidDepthBase < amount) {
        fxUnavailableReason = 'The exchange order book has insufficient visible bids for this transfer size.';
      } else if (cryptoMid && cryptoMid > 0) {
        // (interbank − exchange) / interbank × 100.
        // Positive → exchange pays less local than interbank (real FX cost).
        // Negative → exchange pays more (stablecoin premium; net benefit).
        const candidate = ((fxCtx.midMarketRate - cryptoMid) / fxCtx.midMarketRate) * 100;
        // Guard 3: belt-and-suspenders sanity. A real off-ramp FX delta is
        // measured in tenths of a percent, occasionally a few percent in
        // illiquid pairs. Anything beyond ±20% indicates a data or scale bug
        // (e.g. someone tagged a non-stablecoin instrument). Refuse to apply.
        if (Math.abs(candidate) < 20) {
          liveFxPct = candidate;
          liveFxDetail = {
            base,
            quote,
            rate: cryptoMid,
            market: method.fxRateSource.market,
            source: meta?.source ?? capitalize(method.fxRateSource.market),
            timestamp: meta?.timestamp ?? null,
            isAnomaly: meta?.isAnomaly,
          };
        } else {
          fxUnavailableReason = 'Estimated off-ramp rate failed the sanity check.';
        }
      } else {
        fxUnavailableReason = 'Estimated off-ramp rate unavailable from the configured source.';
      }
    }
  }

  if (inclFx && inclOffRamp && (liveFxPct !== null || (!isStablecoinMethod && fees.fxLossPercent))) {
    let pct: number;
    if (liveFxPct !== null) {
      pct = liveFxPct;
    } else {
      pct = extractFeeValues(fees.fxLossPercent, amount).typical;
    }
    // Compute signed fee. We don't clamp negatives — per UX choice we surface
    // the real signed delta so users see when a stablecoin trades at a premium.
    const feeValue = (amount * pct) / 100;
    if (feeValue !== 0) {
      // Format the live rate with sensible precision: stablecoin/local pairs
      // are typically displayed to 4 dp (e.g. "17.3295 MXN").
      const label = liveFxDetail
        ? `Estimated off-ramp rate (${pct.toFixed(2)}%) · 1 ${liveFxDetail.base} ≈ ${liveFxDetail.rate.toFixed(4)} ${liveFxDetail.quote} · ${liveFxDetail.source}`
        : `FX Loss (${pct}%)`;
      breakdown.push({
        label,
        minCost: feeValue,
        typicalCost: feeValue,
        maxCost: feeValue,
        feeCategory: 'fx',
      });
      totalCost = addFees(totalCost, { min: feeValue, typical: feeValue, max: feeValue });
    }
  }

  // Additional fees USD — FLAT
  if (inclFlat && fees.additionalFeesUSD) {
    const f = extractFeeValues(fees.additionalFeesUSD, amount);
    if (f.max > 0) {
      breakdown.push({ label: fees.additionalFeesUSD.description || 'Additional Fees', minCost: f.min, typicalCost: f.typical, maxCost: f.max, feeCategory: 'flat' });
      totalCost = addFees(totalCost, f);
    }
  }

  // Additional fees percent — FLAT
  if (inclFlat && fees.additionalFeesPercent) {
    const f = calculatePercentageFee(amount, fees.additionalFeesPercent);
    if (f.max > 0) {
      const pv = extractFeeValues(fees.additionalFeesPercent, amount);
      breakdown.push({ label: `Additional Fees (${pv.typical}%)`, minCost: f.min, typicalCost: f.typical, maxCost: f.max, feeCategory: 'flat' });
      totalCost = addFees(totalCost, f);
    }
  }

  const netReceived = {
    min: amount - totalCost.max,
    typical: amount - totalCost.typical,
    max: amount - totalCost.min,
  };

  const usd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  const localWithdrawalMinimum = inclOffRamp && fxCtx?.midMarketRate && fxCtx.localCurrency
    ? method.providerFlow?.offRamp === 'CoinDCX' && fxCtx.localCurrency === 'INR'
      ? { value: 100, label: '₹100', provider: 'CoinDCX' }
      : method.providerFlow?.offRamp === 'Indodax' && fxCtx.localCurrency === 'IDR'
        ? { value: 100_000, label: 'Rp100,000', provider: 'Indodax' }
        : method.providerFlow?.offRamp === 'Luno' && fxCtx.localCurrency === 'NGN'
          ? { value: 1_500, label: '₦1,500', provider: 'Luno' }
          : null
    : null;
  const amountUnavailableReason =
      method.maxAmountUSD !== undefined && amount > method.maxAmountUSD
      ? `${method.name} caps transfers at ${usd(method.maxAmountUSD)}.`
      : method.minAmountUSD !== undefined && amount < method.minAmountUSD
        ? `${method.name} has a ${usd(method.minAmountUSD)} minimum.`
        : localWithdrawalMinimum && netReceived.typical * fxCtx!.midMarketRate! < localWithdrawalMinimum.value
          ? `${localWithdrawalMinimum.provider} requires at least ${localWithdrawalMinimum.label} for a bank withdrawal after conversion.`
        : netReceived.typical <= 0
          ? `Fees (~${usd(Math.round(totalCost.typical * 100) / 100)}) are more than the ${usd(amount)} sent.`
          : null;

  return {
    methodId: method.id,
    methodName: method.name,
    availability: method.availability,
    speed: method.speed,
    speedBreakdown: method.speedBreakdown,
    providerFlow: method.providerFlow,
    maxLimit: method.maxLimitUSD,
    totalCost: { min: totalCost.min, typical: totalCost.typical, max: totalCost.max },
    netReceived,
    ...(inclOffRamp && fxCtx?.midMarketRate && method.receiveCurrency !== 'USD'
      ? { receiveAmountLocal: netReceived.typical * fxCtx.midMarketRate } : {}),
    feeBreakdown: breakdown,
    fxConversionPoint: inclOffRamp ? method.fxConversionPoint : undefined,
    receiveCurrency: method.receiveCurrency,
    source: method.source,
    receiveNote: method.receiveNote,
    isAvailable: offRampUnavailableReason === null && amountUnavailableReason === null && fxUnavailableReason === null,
    ...(offRampUnavailableReason
      ? { unavailableReason: offRampUnavailableReason, unavailableTitle: 'Not available' }
      : amountUnavailableReason
        ? { unavailableReason: amountUnavailableReason, unavailableTitle: 'Not available' }
        : fxUnavailableReason ? { unavailableReason: fxUnavailableReason } : {}),
    ...(liveFxDetail ? {
      estimatedOffRampRate: {
        rate: liveFxDetail.rate,
        base: liveFxDetail.base,
        quote: liveFxDetail.quote,
        source: liveFxDetail.source,
        timestamp: liveFxDetail.timestamp,
        ...(liveFxDetail.isAnomaly !== undefined ? { isAnomaly: liveFxDetail.isAnomaly } : {}),
      },
    } : {}),
  };
}

export function isMethodAvailable(
  method: TransferMethod,
  input: TransferInput,
  toggles?: FeeToggles
): boolean {
  const availability = method.availability.toLowerCase();
  const isDomestic = input.fromCountry === input.toCountry;
  const isFromUS = input.fromCountry === 'US';
  if (availability.includes('us only') || availability.includes('us via')) {
    if (!(isFromUS && (isDomestic || availability.includes('via')))) return false;
  } else if (availability === 'domestic only') {
    if (!isDomestic) return false;
  } else if (availability.includes('international')) {
    if (isDomestic) return false;
  }

  // Crypto scenario filtering — only applies when toggles are set
  if (toggles) {
    const fees = method.fees as Record<string, BaseFee | undefined>;

    // Detect crypto methods by presence of networkFeeUSD or any ramp fee
    const isCryptoMethod =
      fees.networkFeeUSD !== undefined ||
      fees.onRampFeePercent !== undefined ||
      fees.onRampFeeUSD !== undefined ||
      fees.offRampFeePercent !== undefined ||
      fees.offRampFeeUSD !== undefined;

    if (isCryptoMethod) {
      // Ramp presence is structural (provider flow / speed legs), not fee > 0 —
      // Coinbase ACH USDC has 0% on-ramp fee but still buys crypto with fiat.
      const hasOnRamp =
        !!(method.providerFlow?.onRamp?.trim()) ||
        !!(method.speedBreakdown?.onRamp);

      const hasOffRamp =
        !!(method.providerFlow?.offRamp?.trim()) ||
        !!(method.speedBreakdown?.offRamp);

      // Sender pays USD → method must handle fiat → crypto on-ramp
      if (toggles.sendingInUSD && !hasOnRamp) return false;

      // Recipient receives USD → method must handle crypto → fiat off-ramp
      if (toggles.receivingInUSD && !hasOffRamp) return false;
    }
  }

  return true;
}

function getEffectiveSpeedTier(method: TransferMethod, toggles?: FeeToggles): number {
  const sb = method.speedBreakdown;
  if (!sb) return getSpeedTier(method.speed);

  const inclOnRamp  = !toggles || toggles.sendingInUSD;
  const inclOffRamp = !toggles || toggles.receivingInUSD;

  const activeSpeeds: string[] = [];
  if (inclOnRamp && sb.onRamp)   activeSpeeds.push(sb.onRamp);
  if (sb.network)                activeSpeeds.push(sb.network);
  if (inclOffRamp && sb.offRamp) activeSpeeds.push(sb.offRamp);

  if (activeSpeeds.length === 0) return getSpeedTier(method.speed);

  // The effective tier is the slowest (highest) tier among active legs
  return Math.max(...activeSpeeds.map((s) => getSpeedTier(s)));
}

// Extract asset prefix from crypto method IDs (e.g. "bitcoin_ach_buy_sell" → "bitcoin")
function cryptoAssetKey(methodId: string): string {
  const idx = methodId.indexOf('_');
  return idx > 0 ? methodId.slice(0, idx) : methodId;
}

export function calculateCategoryResults(
  methods: TransferMethod[],
  input: TransferInput,
  toggles?: FeeToggles,
  maxSpeedTier?: number,  // 0=Instant 1=Same Day 2=<3Days 3=Any (undefined = no filter)
  fxCtx?: CryptoFxContext
): ComputedCost[] {
  let results = methods
    .map((method) => withSettlementSpeed(method, toggles))
    .filter((method) => isMethodAvailable(method, input, toggles))
    .filter((method) => maxSpeedTier === undefined || getEffectiveSpeedTier(method, toggles) <= maxSpeedTier)
    .map((method) => calculateCost(input.amount, method, toggles, fxCtx))
    .sort((a, b) => {
      if (a.isAvailable === false && b.isAvailable !== false) return 1;
      if (a.isAvailable !== false && b.isAvailable === false) return -1;
      return a.totalCost.typical - b.totalCost.typical;
    });

  // When crypto→crypto (no on-ramp, no off-ramp), routes for the same asset
  // collapse to identical costs — keep only the cheapest per asset.
  if (toggles && !toggles.sendingInUSD && !toggles.receivingInUSD) {
    const seen = new Set<string>();
    results = results.filter((r) => {
      const key = cryptoAssetKey(r.methodId);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  return results;
}
