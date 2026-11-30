// scripts/build-quotes.ts
//
// Fetches live remittance quotes from Wise and Western Union for
// every supported corridor × send amount, normalises them into a shared
// `RemittanceQuote` shape, and writes one JSON file per provider to
// `remittance-current/{provider}.json`, plus a compact appended row per
// quote to `remittance-history.jsonl`. Every quote carries the interbank rate
// at fetch time (`interbankRate`); the dashboard prices FX cost against it so
// the quote and its benchmark come from the same moment.
//
// Run with:  npm run scrape:quotes
//
// A GitHub Action (`.github/workflows/scrape-quotes.yml`) runs this weekly
// and commits the refreshed files straight to `main`. DATA_OUT can override
// the output directory (defaults to `public/data/quotes`) for local testing.

import fs from 'node:fs/promises';
import path from 'node:path';

import * as wise from '../src/adapters/wise';
import * as wu from '../src/adapters/westernUnion';
import { fetchInterbankRates, isFreshEnoughToPair, type InterbankSnapshot } from './lib/interbank';

// ─── Config ────────────────────────────────────────────────────────────────

const AMOUNTS = [1, 10, 50, 100, 200, 500, 1000, 5000, 10000];

// ── Provider rail whitelists ───────────────────────────────────────────────
// Money Map is a consumer remittance comparison tool. We keep only the
// payment rails a typical US sender would actually use. Wise's API returns
// ~18 options per quote — most are duplicate card-network sub-codes
// (MC_DEBIT_OR_PREPAID ≡ DEBIT), business cards, or international-issuer
// variants that don't apply to US senders. Drop them at ingest.
const WISE_PAY_IN_KEEP = new Set([
  'DIRECT_DEBIT',    // ACH — cheapest US rail under ~$2k; only v4 exposes it
  'BANK_TRANSFER',   // domestic wire (v3 mislabels this as ACH)
  'DEBIT',           // generic debit card
  'CREDIT',          // generic credit card
  'APPLE_PAY',
  'GOOGLE_PAY',
  'BALANCE',         // Wise balance
  'PISP',            // open banking
  'SWIFT',           // wire
]);

// WU returns ~7 fundIn codes per quote. We keep only the 4 distinct rails:
//   CC = credit card,  DC = debit card,
//   AC = slow ACH (1–4 days),  AR = fast ACH (instant).
// Dropped: AD (duplicate of AR), AP/GP (Apple/Google Pay are wallet UX
// wrappers that price identically to the underlying DC/CC).
// All four payouts (MM, DB, MB, D2) are distinct delivery rails — keep all.
const WU_PAY_IN_KEEP = new Set([
  'CC',  // credit card
  'DC',  // debit card
  'AC',  // ACH (slow, 1–4 days)
  'AR',  // ACH instant rail
]);

// Master corridor table. ISO2 is the canonical key used everywhere in the app.
interface CorridorDef {
  key: string;          // 'US-MX'
  fromIso2: string;
  fromCurrency: string;
  toIso2: string;
  toCurrency: string;
  senderState?: string; // WU requires a US state
}

const CORRIDORS: CorridorDef[] = [
  { key: 'US-MX', fromIso2: 'US', fromCurrency: 'USD', toIso2: 'MX', toCurrency: 'MXN', senderState: 'MA' },
  { key: 'US-IN', fromIso2: 'US', fromCurrency: 'USD', toIso2: 'IN', toCurrency: 'INR', senderState: 'MA' },
  { key: 'US-PH', fromIso2: 'US', fromCurrency: 'USD', toIso2: 'PH', toCurrency: 'PHP', senderState: 'MA' },
  { key: 'US-BR', fromIso2: 'US', fromCurrency: 'USD', toIso2: 'BR', toCurrency: 'BRL', senderState: 'MA' },
  { key: 'US-TR', fromIso2: 'US', fromCurrency: 'USD', toIso2: 'TR', toCurrency: 'TRY', senderState: 'MA' },
  { key: 'US-GT', fromIso2: 'US', fromCurrency: 'USD', toIso2: 'GT', toCurrency: 'GTQ', senderState: 'MA' },
  { key: 'US-DO', fromIso2: 'US', fromCurrency: 'USD', toIso2: 'DO', toCurrency: 'DOP', senderState: 'MA' },
  { key: 'US-AR', fromIso2: 'US', fromCurrency: 'USD', toIso2: 'AR', toCurrency: 'ARS', senderState: 'MA' },
  { key: 'US-NG', fromIso2: 'US', fromCurrency: 'USD', toIso2: 'NG', toCurrency: 'NGN', senderState: 'MA' },
  { key: 'US-ID', fromIso2: 'US', fromCurrency: 'USD', toIso2: 'ID', toCurrency: 'IDR', senderState: 'MA' },
];

// ─── Canonical shape ───────────────────────────────────────────────────────

export type PayInCategory =
  | 'debit_card'
  | 'credit_card'
  | 'bank_account'
  | 'wallet'
  | 'cash'
  | 'other';

export type PayOutCategory =
  | 'bank_deposit'
  | 'cash_pickup'
  | 'mobile_wallet'
  | 'debit_card_push'
  | 'home_delivery'
  | 'other';

export type SpeedBucket = 'instant' | 'same_day' | 'multi_day';

export interface RemittanceQuote {
  provider: 'wise' | 'western_union';
  corridor: string;             // 'US-MX'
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
  /**
   * Interbank USD→receiveCurrency at fetch time (null if unavailable or too
   * old to pair). The dashboard prices FX cost against this, not its live
   * rate, so market moves since the scrape aren't booked as provider markup.
   */
  interbankRate?: number | null;
  raw: unknown;
}

export interface QuoteFile {
  provider: RemittanceQuote['provider'];
  generatedAt: string;
  amounts: number[];
  corridors: string[];
  quotes: RemittanceQuote[];
  failures: Array<{ corridor: string; amount: number; error: string }>;
}

// ─── Category mappings ─────────────────────────────────────────────────────

const WU_PAY_IN: Record<string, PayInCategory> = {
  CC: 'credit_card',
  DC: 'debit_card',
  AC: 'bank_account', // ACH
  AD: 'bank_account', // ACH debit variant
  AR: 'bank_account', // ACH
  AP: 'wallet',       // Apple Pay
  GP: 'wallet',       // Google Pay
};

const WU_PAY_OUT: Record<string, PayOutCategory> = {
  MM: 'cash_pickup',     // Money in Minutes
  DB: 'bank_deposit',    // Direct to Bank
  MB: 'mobile_wallet',
  D2: 'debit_card_push', // Direct to Debit Card (card push)
};

const WU_PAY_IN_LABELS: Record<string, string> = {
  CC: 'Credit card',
  DC: 'Debit card',
  AC: 'Bank account (ACH)',
  AD: 'Bank account (ACH debit)',
  AR: 'Bank account (ACH)',
  AP: 'Apple Pay',
  GP: 'Google Pay',
};

const WISE_PAY_IN: Record<string, PayInCategory> = {
  DIRECT_DEBIT: 'bank_account',
  BANK_TRANSFER: 'bank_account',
  DEBIT: 'debit_card',
  CREDIT: 'credit_card',
  BALANCE: 'wallet',
  APPLE_PAY: 'wallet',
  GOOGLE_PAY: 'wallet',
  PISP: 'bank_account',
  SWIFT: 'bank_account',
  INT_DEBIT_WITH_EUROPEAN_CARD: 'debit_card',
  INT_CREDIT_WITH_EUROPEAN_CARD: 'credit_card',
  INTERNATIONAL_DEBIT: 'debit_card',
  INTERNATIONAL_CREDIT: 'credit_card',
  VISA_BUSINESS_DEBIT: 'debit_card',
  VISA_BUSINESS_CREDIT: 'credit_card',
  VISA_CREDIT: 'credit_card',
  VISA_DEBIT_OR_PREPAID: 'debit_card',
  MC_BUSINESS_DEBIT: 'debit_card',
  MC_BUSINESS_CREDIT: 'credit_card',
  MC_CREDIT: 'credit_card',
  MC_DEBIT_OR_PREPAID: 'debit_card',
  CARD: 'debit_card',
  MAESTRO: 'debit_card',
};

const WISE_PAY_OUT: Record<string, PayOutCategory> = {
  BANK_TRANSFER: 'bank_deposit',
  SWIFT: 'bank_deposit',
  BALANCE: 'mobile_wallet',
};

// ─── Speed parsing ─────────────────────────────────────────────────────────

const DAY = 1440;

function bucketFor(maxMins: number): SpeedBucket {
  if (maxMins < 30) return 'instant';
  if (maxMins < DAY) return 'same_day';
  return 'multi_day';
}

// WU's `speedRaw` is one of: '0', 'N' (single digit), 'N-M' (range), 'M-N'
// Per project rule: '0' = instant; '0-4' is reported as 1–4 days (floor the 0).
function parseWUSpeed(raw: string): { min: number; max: number } {
  if (!raw) return { min: 0, max: 0 };
  if (raw === '0') return { min: 0, max: 0 };

  const single = raw.match(/^(\d+)$/);
  if (single) {
    const d = Number(single[1]);
    return { min: d * DAY, max: d * DAY };
  }

  const range = raw.match(/^(\d+)-(\d+)$/);
  if (range) {
    let lo = Number(range[1]);
    let hi = Number(range[2]);
    if (lo > hi) [lo, hi] = [hi, lo];
    // Floor: ranges that start at 0 but extend into days are reported as 1–N days.
    if (lo === 0 && hi > 0) lo = 1;
    return { min: lo * DAY, max: hi * DAY };
  }

  return { min: 0, max: 0 };
}

// Wise: prefer `estimatedDeliveryMs` (precise) over the label.
function parseWiseSpeed(label: string, etaMs: number | undefined): { min: number; max: number } {
  if (etaMs !== undefined && Number.isFinite(etaMs)) {
    const mins = Math.max(0, Math.round(etaMs / 60_000));
    return { min: mins, max: mins };
  }

  const l = label.toLowerCase();
  if (l.includes('second')) return { min: 0, max: 0 };
  if (l === 'minutes' || l.includes('minute')) {
    const m = l.match(/(\d+)\s*minute/);
    if (m) { const n = Number(m[1]); return { min: n, max: n }; }
    return { min: 1, max: 29 };
  }
  if (l.includes('hour')) {
    const m = l.match(/(\d+)\s*hour/);
    if (m) { const n = Number(m[1]); return { min: n * 60, max: n * 60 }; }
    return { min: 60, max: 60 };
  }
  if (l.includes('business day') || l.includes('day')) {
    const m = l.match(/(\d+)\s*(business\s*)?day/);
    if (m) { const n = Number(m[1]); return { min: n * DAY, max: n * DAY }; }
    return { min: DAY, max: DAY };
  }
  return { min: 0, max: 0 };
}

// ─── Normalisers ───────────────────────────────────────────────────────────

function normaliseWise(q: wise.Quote): RemittanceQuote {
  const speed = parseWiseSpeed(q.speedLabel, q.estimatedDeliveryMs);
  return {
    provider: 'wise',
    corridor: q.corridor,
    sendAmount: q.sendAmount,
    sendCurrency: q.sendCurrency,
    receiveCurrency: q.receiveCurrency,
    payIn: q.payIn,
    payInLabel: q.payInLabel,
    payInCategory: WISE_PAY_IN[q.payIn] ?? 'other',
    payOut: q.payOut,
    payOutLabel: q.payOut === 'BANK_TRANSFER' ? 'Bank deposit' : q.payOut,
    payOutCategory: WISE_PAY_OUT[q.payOut] ?? 'other',
    fxRate: q.fxRate,
    receiveAmount: q.receiveAmount,
    feeUSD: q.feeUSD,
    totalChargedUSD: q.totalChargedUSD,
    speedLabel: q.speedLabel,
    speedMinutesMin: speed.min,
    speedMinutesMax: speed.max,
    speedBucket: bucketFor(speed.max),
    fetchedAt: q.fetchedAt,
    raw: q,
  };
}

function normaliseWU(q: wu.Quote): RemittanceQuote {
  const speed = parseWUSpeed(q.speedRaw);
  return {
    provider: 'western_union',
    corridor: q.corridor,
    sendAmount: q.sendAmount,
    sendCurrency: q.sendCurrency,
    receiveCurrency: q.receiveCurrency,
    payIn: q.fundIn,
    payInLabel: WU_PAY_IN_LABELS[q.fundIn] ?? q.fundIn,
    payInCategory: WU_PAY_IN[q.fundIn] ?? 'other',
    payOut: q.fundOut,
    payOutLabel: q.payoutService,
    payOutCategory: WU_PAY_OUT[q.fundOut] ?? 'other',
    fxRate: q.fxRate,
    receiveAmount: q.receiveAmount,
    feeUSD: q.feeUSD,
    totalChargedUSD: q.totalChargedUSD,
    speedLabel: q.speedLabel,
    speedMinutesMin: speed.min,
    speedMinutesMax: speed.max,
    speedBucket: bucketFor(speed.max),
    fetchedAt: q.fetchedAt,
    raw: q,
  };
}

// ─── Per-provider runners ─────────────────────────────────────────────────

async function runWise(): Promise<QuoteFile> {
  const file: QuoteFile = {
    provider: 'wise',
    generatedAt: new Date().toISOString(),
    amounts: AMOUNTS,
    corridors: CORRIDORS.map((c) => c.key),
    quotes: [],
    failures: [],
  };

  for (const c of CORRIDORS) {
    for (const amt of AMOUNTS) {
      try {
        const quotes = await wise.fetchQuotes(
          {
            senderCountry: c.fromIso2,
            senderCurrency: c.fromCurrency,
            receiverCountry: c.toIso2,
            receiverCurrency: c.toCurrency,
          },
          amt,
        );
        const kept = quotes.filter((q) => WISE_PAY_IN_KEEP.has(q.payIn));
        file.quotes.push(...kept.map(normaliseWise));
        console.log(
          `  wise ${c.key} $${amt} → ${kept.length}/${quotes.length} quotes (filtered)`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        file.failures.push({ corridor: c.key, amount: amt, error: msg });
        console.warn(`  wise ${c.key} $${amt} FAILED: ${msg}`);
      }
      await sleep(400);
    }
  }

  return file;
}

async function runWU(): Promise<QuoteFile> {
  const file: QuoteFile = {
    provider: 'western_union',
    generatedAt: new Date().toISOString(),
    amounts: AMOUNTS,
    corridors: CORRIDORS.map((c) => c.key),
    quotes: [],
    failures: [],
  };

  for (const c of CORRIDORS) {
    for (const amt of AMOUNTS) {
      try {
        const quotes = await wu.fetchQuotes(
          {
            senderCountry: c.fromIso2,
            senderCurrency: c.fromCurrency,
            senderState: c.senderState,
            receiverCountry: c.toIso2,
            receiverCurrency: c.toCurrency,
          },
          amt,
        );
        const kept = quotes.filter((q) => WU_PAY_IN_KEEP.has(q.fundIn));
        file.quotes.push(...kept.map(normaliseWU));
        console.log(
          `  wu      ${c.key} $${amt} → ${kept.length}/${quotes.length} quotes (filtered)`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        file.failures.push({ corridor: c.key, amount: amt, error: msg });
        console.warn(`  wu      ${c.key} $${amt} FAILED: ${msg}`);
      }
      await sleep(400);
    }
  }

  return file;
}

// ─── Entry point ──────────────────────────────────────────────────────────

function interbankRateFor(interbank: InterbankSnapshot | null, q: RemittanceQuote): number | null {
  if (!isFreshEnoughToPair(interbank, new Date(q.fetchedAt))) return null;
  return interbank?.rates[q.receiveCurrency] ?? null;
}

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const dataOut = path.resolve(process.env.DATA_OUT ?? 'public/data/quotes');
  const outDir = path.join(dataOut, 'remittance-current');
  const historyOut = path.join(dataOut, 'remittance-history.jsonl');
  await fs.mkdir(outDir, { recursive: true });

  // CLI: --only=wise|wu (or comma-separated) to run a subset.
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const only = onlyArg
    ? new Set(onlyArg.slice('--only='.length).split(',').map((s) => s.trim()))
    : null;
  const shouldRun = (p: string) => !only || only.has(p);

  // CLI: --corridor=US-MX (or comma-separated) to limit corridors.
  // ⚠️ Dry-run only — does NOT overwrite output files when set, so production
  // data isn't clobbered with a partial run.
  const corridorArg = process.argv.find((a) => a.startsWith('--corridor='));
  const dryRun = !!corridorArg;
  if (corridorArg) {
    const keep = new Set(corridorArg.slice('--corridor='.length).split(',').map((s) => s.trim()));
    const before = CORRIDORS.length;
    for (let i = CORRIDORS.length - 1; i >= 0; i--) {
      if (!keep.has(CORRIDORS[i].key)) CORRIDORS.splice(i, 1);
    }
    console.log(`Corridor filter: ${Array.from(keep).join(',')} (${before} → ${CORRIDORS.length})`);
    console.log(`Dry run: output files will NOT be written.\n`);
  }

  console.log(
    `Fetching quotes: ${CORRIDORS.length} corridors × ${AMOUNTS.length} amounts${
      only ? ` × providers [${Array.from(only).join(', ')}]` : ' × 2 providers'
    }\n`,
  );

  // Run providers in parallel (each provider serialises its own corridor×amount loop).
  const [wiseFile, wuFile, interbank] = await Promise.all([
    shouldRun('wise')    ? runWise()    : Promise.resolve(null),
    shouldRun('wu')      ? runWU()      : Promise.resolve(null),
    fetchInterbankRates().catch((e) => {
      console.warn(`interbank fetch failed: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }),
  ]);

  if (interbank) {
    console.log(`interbank: ${interbank.source} @ ${interbank.generatedAt}`);
  } else {
    console.warn('interbank: unavailable — quotes will carry interbankRate: null');
  }
  for (const file of [wiseFile, wuFile]) {
    for (const q of file?.quotes ?? []) q.interbankRate = interbankRateFor(interbank, q);
  }

  if (!dryRun) {
    const writes: Promise<void>[] = [];
    if (wiseFile)    writes.push(fs.writeFile(path.join(outDir, 'wise.json'),          JSON.stringify(wiseFile,    null, 2)));
    if (wuFile)      writes.push(fs.writeFile(path.join(outDir, 'western_union.json'), JSON.stringify(wuFile,      null, 2)));
    await Promise.all(writes);

    const historyLines = [wiseFile, wuFile]
      .filter((f): f is QuoteFile => f !== null)
      .flatMap((f) => f.quotes)
      .map(({ raw: _raw, ...compact }) => JSON.stringify(compact))
      .join('\n');
    if (historyLines) {
      await fs.appendFile(historyOut, historyLines + '\n');
    }
  } else {
    console.log('\n(dry run — files not written)');
  }

  console.log(`\nDone.`);
  if (wiseFile)    console.log(`  wise:    ${wiseFile.quotes.length}   (${wiseFile.failures.length} failed)`);
  if (wuFile)      console.log(`  wu:      ${wuFile.quotes.length}   (${wuFile.failures.length} failed)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
