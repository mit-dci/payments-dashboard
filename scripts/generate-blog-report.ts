import fs from 'node:fs/promises';
import path from 'node:path';

import { getSupportedCorridors, getCorridorCategories } from '@/data/corridors';
import {
  getQuotesFor,
  quoteToComputed,
  QUOTE_AMOUNTS,
  type RemittanceQuote,
} from '@/data/remittanceQuotes';
import { calculateCategoryResults } from '@/utils/costCalculator';
import { formatEasternIso } from '@/utils/formatters';
import {
  DEFAULT_FEE_TOGGLES,
  type ComputedCost,
  type TransferMethod,
} from '@/types';

import fxSnapshot from '../public/data/quotes/fx-current.json';
import wiseFile from '../public/data/quotes/remittance-current/wise.json';
import wuFile from '../public/data/quotes/remittance-current/western_union.json';

import {
  cryptoMidsFromSnapshot,
  fetchStablecoinFxSnapshot,
} from './lib/exchange-bids';
import {
  DEFAULT_STABLECOIN_ASSETS,
  methodMatchesStablecoinAsset,
  stablecoinAssetsForCorridor,
} from './lib/corridor-stablecoin-assets';
import {
  fetchInterbankRates,
  isFreshEnoughToPair,
  type InterbankSnapshot,
} from './lib/interbank';

// Quotes are fetched at runtime by the live dashboard (from the `data`
// branch); this report script runs locally against whatever's on disk, so a
// plain static import is fine here.
const ALL_QUOTES: RemittanceQuote[] = [
  ...(wiseFile.quotes as RemittanceQuote[]),
  ...(wuFile.quotes as RemittanceQuote[]),
];

interface QuoteSourceMeta {
  provider: string;
  generatedAt: string;
  quoteCount: number;
}

const QUOTE_SOURCES: QuoteSourceMeta[] = [
  { provider: 'Wise',          generatedAt: wiseFile.generatedAt,    quoteCount: wiseFile.quotes.length    },
  { provider: 'Western Union', generatedAt: wuFile.generatedAt,      quoteCount: wuFile.quotes.length      },
];

const REPORT_AMOUNT_MIN = 200;
const REPORT_AMOUNT_MAX = 10_000;
const AMOUNTS = QUOTE_AMOUNTS.filter(
  (amount) => amount >= REPORT_AMOUNT_MIN && amount <= REPORT_AMOUNT_MAX,
);
const OUTPUT_DIR = path.join(process.cwd(), 'reports');
const CSV_PATH = path.join(OUTPUT_DIR, 'blog-data-rows.csv');
const JSON_PATH = path.join(OUTPUT_DIR, 'blog-data-summary.json');
const MARKDOWN_PATH = path.join(OUTPUT_DIR, 'blog-data-report.md');

interface FxSnapshotFile {
  generatedAt?: string;
  interbank?: InterbankSnapshot;
  rates?: Record<string, { mid?: number; source?: string; timestamp?: string; bidDepthBase?: number }>;
}

/** Matches scripts/lib/exchange-bids.ts + dashboard exchange wiring. */
const STABLECOIN_FX_BY_CORRIDOR: Record<string, string> = {
  'US-MX': 'Bitso public order-book bids',
  'US-BR': 'Mercado Bitcoin public order-book bids',
  'US-IN': 'CoinDCX public order-book bids',
  'US-PH': 'Coins Pro public order-book bids',
  'US-ID': 'Indodax public order-book bids',
  'US-TR': 'BtcTurk public order-book bids',
  'US-AR': 'Bitso public order-book bids',
  'US-NG': 'Luno USDT bid (committed fx-current.json snapshot) + Quidax USDC (usdcusdt × usdtngn bids)',
};

interface StablecoinFxContext {
  cryptoMids: Record<string, number>;
  cryptoRateMeta: Record<string, { source: string; timestamp: string | null; isStale: boolean; bidDepthBase?: number }>;
  generatedAt: string;
  fxRatesFileGeneratedAt: string | null;
  errors: Array<{ key: string; error: string }>;
  sourcesByCorridor: Record<string, string>;
  stablecoinDataAsOfByCorridor: Record<string, string>;
}

const STORY_ROLE: Record<string, { regimeTag: string; regimeNote: string }> = {
  'US-MX': {
    regimeTag: 'open_liquid_offramp',
    regimeNote: 'Bitso off-ramp and SPEI settlement make this a clean efficiency case.',
  },
  'US-IN': {
    regimeTag: 'capital_controlled',
    regimeNote: 'CoinDCX stablecoin pairs can trade at a premium versus interbank INR.',
  },
  'US-PH': {
    regimeTag: 'open_liquid_offramp',
    regimeNote: 'Coins Pro plus local wallet/bank rails keep stablecoin exit friction low.',
  },
  'US-BR': {
    regimeTag: 'strong_domestic_rails',
    regimeNote: 'PIX keeps incumbent payout rails highly competitive.',
  },
  'US-TR': {
    regimeTag: 'edge_case',
    regimeNote: 'Bitlo spot books price USDC/USDT-TRY; off-ramp fees still model BtcTurk. Spread to remittance stays narrow.',
  },
  'US-GT': {
    regimeTag: 'no_modeled_offramp',
    regimeNote: 'No modeled local stablecoin off-ramp, so remittance wins by default.',
  },
  'US-DO': {
    regimeTag: 'no_modeled_offramp',
    regimeNote: 'No modeled local stablecoin off-ramp, so remittance wins by default.',
  },
  'US-AR': {
    regimeTag: 'edge_case',
    regimeNote: 'Bitso USDC/USDT-ARS public sell-side bids; supported in the app but not yet in the current blog draft.',
  },
  'US-NG': {
    regimeTag: 'capital_controlled',
    regimeNote: 'Luno USDT-NGN from the committed fx-rates snapshot, Quidax USDC (via USDT) live; Luno USDC/NGN is disabled for insufficient liquidity. Local dollar demand can flip outcomes day to day.',
  },
  'US-ID': {
    regimeTag: 'open_liquid_offramp',
    regimeNote: 'Local exchange exit is available, but the winning stablecoin can flip.',
  },
};

type RailType = 'remittance' | 'stablecoin';
type Provenance =
  | 'scraped_remittance_quote'
  | 'modeled_stablecoin_route';

interface ReportRow {
  corridorKey: string;
  corridorLabel: string;
  corridorSubtitle: string;
  toCountry: string;
  currencyCode: string;
  corridorEstimated: boolean;
  regimeTag: string;
  regimeNote: string;
  amountUSD: number;
  railType: RailType;
  providerGroup: string;
  methodId: string;
  methodName: string;
  provenance: Provenance;
  rankWithinRail: number;
  available: boolean;
  unavailableReason: string;
  totalCostUSD: number | null;
  totalCostPct: number | null;
  netReceivedUSD: number | null;
  receiveLocal: number | null;
  interbankRate: number | null;
  feeFlatUSD: number | null;
  feeFxUSD: number | null;
  feeRampUSD: number | null;
  estimatedOffRampRate: number | null;
  estimatedOffRampSource: string;
  speed: string;
  payInCategory: string;
  payOutCategory: string;
  source: string;
  dataAsOf: string;
}

interface CellSummary {
  amountUSD: number;
  bestRemittance: ReportRow | null;
  bestStablecoin: ReportRow | null;
  cheaperRail: 'remittance' | 'stablecoin' | 'tie' | 'no_comparison';
}

interface CorridorSummary {
  corridorKey: string;
  corridorLabel: string;
  corridorSubtitle: string;
  toCountry: string;
  currencyCode: string;
  corridorEstimated: boolean;
  regimeTag: string;
  regimeNote: string;
  comparableCells: number;
  stablecoinWins: number;
  remittanceWins: number;
  ties: number;
  cells: CellSummary[];
}

interface JsonSummary {
  generatedAt: string;
  fxSnapshotGeneratedAt: string | null;
  fxRatesFileGeneratedAt: string | null;
  stablecoinFxErrors: Array<{ key: string; error: string }>;
  stablecoinFxByCorridor: Record<string, string>;
  interbankGeneratedAt: string | null;
  interbankSource: string | null;
  quoteSources: typeof QUOTE_SOURCES;
  amounts: number[];
  rowCount: number;
  summary: {
    comparableCells: number;
    stablecoinWins: number;
    remittanceWins: number;
    ties: number;
  };
  corridors: CorridorSummary[];
}

async function resolveInterbankRates(): Promise<InterbankSnapshot> {
  const snapshot = fxSnapshot as FxSnapshotFile;
  const cached = snapshot.interbank;
  if (cached?.rates && Object.keys(cached.rates).length > 0) {
    if (isFreshEnoughToPair(cached)) {
      return cached;
    }
    process.stderr.write(
      `interbank snapshot in fx-current.json is stale (${cached.generatedAt}); fetching fresh rates\n`,
    );
  } else {
    process.stderr.write('no interbank block in fx-current.json; fetching fresh rates\n');
  }
  const fresh = await fetchInterbankRates();
  if (!isFreshEnoughToPair(fresh)) throw new Error(`Interbank benchmark is too old to pair with live exchange bids: ${fresh.generatedAt}`);
  return fresh;
}

async function resolveStablecoinFx(): Promise<StablecoinFxContext> {
  const committed = fxSnapshot as FxSnapshotFile;
  const live = await fetchStablecoinFxSnapshot();
  const cryptoMids = cryptoMidsFromSnapshot(live);
  const rateMeta = (rate: { source?: string; timestamp?: string; bidDepthBase?: number }) => {
    const age = rate.timestamp ? Date.now() - new Date(rate.timestamp).getTime() : Infinity;
    return { source: `${rate.source ?? 'Exchange'} best bid`, timestamp: rate.timestamp ?? null,
      isStale: !Number.isFinite(age) || age > 3 * 60 * 60 * 1000, bidDepthBase: rate.bidDepthBase };
  };
  const cryptoRateMeta = Object.fromEntries(Object.entries(live.rates).map(([key, rate]) => [key, rateMeta(rate)]));
  const fxRatesFileGeneratedAt = committed.generatedAt ?? null;

  // Nigeria: use committed luno:* keys so the report matches the static dashboard.
  let lunoFromFile = false;
  for (const [key, val] of Object.entries(committed.rates ?? {})) {
    if (!key.startsWith('luno:')) continue;
    const mid = val?.mid;
    if (typeof mid === 'number' && mid > 0) {
      cryptoMids[key] = mid;
      cryptoRateMeta[key] = rateMeta({ ...val, timestamp: val.timestamp ?? committed.generatedAt });
      lunoFromFile = true;
    }
  }

  const errors = live.errors.filter((entry) => {
    if (entry.key.startsWith('luno:') && lunoFromFile && cryptoMids[entry.key] > 0) {
      return false;
    }
    return true;
  });

  const sourcesByCorridor: Record<string, string> = { ...STABLECOIN_FX_BY_CORRIDOR };
  if (lunoFromFile && fxRatesFileGeneratedAt) {
    sourcesByCorridor['US-NG'] =
      `Luno via fx-current.json @ ${formatReportTime(fxRatesFileGeneratedAt)} (dashboard snapshot)`;
  } else if (!lunoFromFile) {
    sourcesByCorridor['US-NG'] = 'Luno REST API (live — no committed snapshot keys)';
  }

  const stablecoinDataAsOfByCorridor: Record<string, string> = {};
  for (const corridorKey of Object.keys(STABLECOIN_FX_BY_CORRIDOR)) {
    stablecoinDataAsOfByCorridor[corridorKey] =
      corridorKey === 'US-NG' && lunoFromFile && fxRatesFileGeneratedAt
        ? fxRatesFileGeneratedAt
        : live.generatedAt;
  }

  const requiredKeys = ['MXN', 'BRL', 'INR', 'PHP', 'IDR', 'TRY', 'ARS']
    .flatMap((currency) => ['USDC', 'USDT'].map((asset) => `coingecko:${asset}-${currency}`))
    .concat(['luno:USDT-NGN', 'quidax:USDC-NGN', 'quidax:USDT-NGN']);
  const missingKeys = requiredKeys.filter((key) => !(cryptoMids[key] > 0));
  if (missingKeys.length) throw new Error(`Cannot generate blog report with missing exchange bids: ${missingKeys.join(', ')}`);

  return {
    cryptoMids,
    cryptoRateMeta,
    generatedAt: live.generatedAt,
    fxRatesFileGeneratedAt,
    errors,
    sourcesByCorridor,
    stablecoinDataAsOfByCorridor,
  };
}

function sumFees(result: ComputedCost) {
  let flat = 0;
  let fx = 0;
  let ramp = 0;
  for (const item of result.feeBreakdown) {
    if (item.feeCategory === 'flat') flat += item.typicalCost;
    else if (item.feeCategory === 'fx') fx += item.typicalCost;
    else ramp += item.typicalCost;
  }
  return { flat, fx, ramp };
}

function percent(cost: number | null, amount: number): number | null {
  return cost === null ? null : (cost / amount) * 100;
}

function receiveLocalFromUsd(netReceivedUSD: number | null, interbankRate: number | null): number | null {
  if (netReceivedUSD === null || interbankRate === null) return null;
  return netReceivedUSD * interbankRate;
}

function providerGroupFor(methodId: string, methodName: string): string {
  const haystack = `${methodId} ${methodName}`.toLowerCase();
  if (haystack.includes('usdc')) return 'USDC';
  if (haystack.includes('usdt')) return 'USDT';
  if (haystack.includes('wise')) return 'Wise';
  if (haystack.includes('western') || haystack.includes('wu')) return 'Western Union';
  return methodName.split(' ')[0] ?? 'Unknown';
}

function csvEscape(value: string | number | boolean | null): string {
  if (value === null) return '';
  const text = String(value);
  if (text.includes(',') || text.includes('"') || text.includes('\n')) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function formatUsd(value: number | null): string {
  return value === null ? 'n/a' : `$${value.toFixed(2)}`;
}

function formatPct(value: number | null): string {
  return value === null ? 'n/a' : `${value.toFixed(2)}%`;
}

/** Dashboard-style Eastern time for table cells, e.g. "Oct 7 · 22:10 EST". */
function formatShortEastern(iso: string | null | undefined): string {
  return iso ? formatEasternIso(iso) : '';
}

/**
 * Header/source times: Eastern for reading, the stored UTC ISO in brackets so
 * the report still matches the data files exactly.
 */
function formatReportTime(iso: string | null | undefined): string {
  if (!iso) return 'n/a';
  return `${formatEasternIso(iso, { includeYear: true })} (${iso})`;
}

function formatBestOffer(row: ReportRow | null): string {
  if (!row || row.totalCostUSD === null || row.totalCostPct === null) return 'n/a';
  const cost = `${row.providerGroup} ${formatPct(row.totalCostPct)} (${formatUsd(row.totalCostUSD)})`;
  const asOf = formatShortEastern(row.dataAsOf);
  return asOf ? `${cost} · ${asOf}` : cost;
}

function sortRowsForRanking(rows: ReportRow[]): ReportRow[] {
  return [...rows].sort((a, b) => {
    if (a.available !== b.available) return a.available ? -1 : 1;
    const aCost = a.totalCostUSD ?? Number.POSITIVE_INFINITY;
    const bCost = b.totalCostUSD ?? Number.POSITIVE_INFINITY;
    return aCost - bCost;
  });
}

function rankRows(rows: ReportRow[]): ReportRow[] {
  return sortRowsForRanking(rows).map((row, index) => ({
    ...row,
    rankWithinRail: index + 1,
  }));
}

function buildRowFromComputed(params: {
  corridorKey: string;
  corridorLabel: string;
  corridorSubtitle: string;
  toCountry: string;
  currencyCode: string;
  corridorEstimated: boolean;
  regimeTag: string;
  regimeNote: string;
  amountUSD: number;
  railType: RailType;
  provenance: Provenance;
  interbankRate: number | null;
  sourceMethod?: TransferMethod;
  sourceUrl?: string;
  payInCategory?: string;
  payOutCategory?: string;
  receiveLocal?: number | null;
  dataAsOf?: string;
  result: ComputedCost;
}): ReportRow {
  const {
    corridorKey,
    corridorLabel,
    corridorSubtitle,
    toCountry,
    currencyCode,
    corridorEstimated,
    regimeTag,
    regimeNote,
    amountUSD,
    railType,
    provenance,
    interbankRate,
    sourceMethod,
    sourceUrl,
    payInCategory,
    payOutCategory,
    receiveLocal,
    dataAsOf,
    result,
  } = params;
  const fees = sumFees(result);
  return {
    corridorKey,
    corridorLabel,
    corridorSubtitle,
    toCountry,
    currencyCode,
    corridorEstimated,
    regimeTag,
    regimeNote,
    amountUSD,
    railType,
    providerGroup: providerGroupFor(result.methodId, result.methodName),
    methodId: result.methodId,
    methodName: result.methodName,
    provenance,
    rankWithinRail: 0,
    available: result.isAvailable !== false,
    unavailableReason: result.unavailableReason ?? '',
    totalCostUSD: Number.isFinite(result.totalCost.typical) ? result.totalCost.typical : null,
    totalCostPct: percent(Number.isFinite(result.totalCost.typical) ? result.totalCost.typical : null, amountUSD),
    netReceivedUSD: Number.isFinite(result.netReceived.typical) ? result.netReceived.typical : null,
    receiveLocal: receiveLocal ?? result.receiveAmountLocal ?? receiveLocalFromUsd(
      Number.isFinite(result.netReceived.typical) ? result.netReceived.typical : null,
      interbankRate,
    ),
    interbankRate,
    feeFlatUSD: fees.flat,
    feeFxUSD: fees.fx,
    feeRampUSD: fees.ramp,
    estimatedOffRampRate: result.estimatedOffRampRate?.rate ?? null,
    estimatedOffRampSource: result.estimatedOffRampRate?.source ?? '',
    speed: result.speed,
    payInCategory: payInCategory ?? result.payInCategory ?? '',
    payOutCategory: payOutCategory ?? result.payOutCategory ?? '',
    source: sourceUrl ?? sourceMethod?.source ?? result.source ?? '',
    dataAsOf: dataAsOf ?? '',
  };
}

function exactRemittanceRows(params: {
  corridorKey: string;
  corridorLabel: string;
  corridorSubtitle: string;
  toCountry: string;
  currencyCode: string;
  corridorEstimated: boolean;
  regimeTag: string;
  regimeNote: string;
  amountUSD: number;
  interbankRate: number | null;
}): ReportRow[] {
  const quotes = getQuotesFor(ALL_QUOTES, params.corridorKey, params.amountUSD)
    .filter((quote) => quote.sendAmount === params.amountUSD);
  const rows = quotes.map((quote) => {
    const computed = quoteToComputed(quote, params.interbankRate);
    return buildRowFromComputed({
      ...params,
      railType: 'remittance',
      provenance: 'scraped_remittance_quote',
      result: computed,
      sourceUrl: computed.source,
      payInCategory: quote.payInCategory,
      payOutCategory: quote.payOutCategory,
      receiveLocal: computed.receiveAmountLocal ?? quote.receiveAmount,
      dataAsOf: quote.fetchedAt,
    });
  });
  return rankRows(rows);
}

function modeledRows(params: {
  corridorKey: string;
  corridorLabel: string;
  corridorSubtitle: string;
  toCountry: string;
  currencyCode: string;
  corridorEstimated: boolean;
  regimeTag: string;
  regimeNote: string;
  amountUSD: number;
  interbankRate: number | null;
  railType: RailType;
  provenance: Provenance;
  methods: TransferMethod[];
  fxCtx?: {
    cryptoMids: Record<string, number>;
    cryptoRateMeta?: StablecoinFxContext['cryptoRateMeta'];
    midMarketRate: number | null;
    localCurrency: string | null;
  };
  dataAsOf?: string;
}): ReportRow[] {
  const methodById = new Map(params.methods.map((method) => [method.id, method]));
  const rows = calculateCategoryResults(
    params.methods,
    { fromCountry: 'US', toCountry: params.toCountry, amount: params.amountUSD },
    DEFAULT_FEE_TOGGLES,
    3,
    params.fxCtx,
  ).map((result) =>
    buildRowFromComputed({
      corridorKey: params.corridorKey,
      corridorLabel: params.corridorLabel,
      corridorSubtitle: params.corridorSubtitle,
      toCountry: params.toCountry,
      currencyCode: params.currencyCode,
      corridorEstimated: params.corridorEstimated,
      regimeTag: params.regimeTag,
      regimeNote: params.regimeNote,
      amountUSD: params.amountUSD,
      railType: params.railType,
      provenance: params.provenance,
      interbankRate: params.interbankRate,
      sourceMethod: methodById.get(result.methodId),
      dataAsOf: params.dataAsOf,
      result,
    }),
  );
  return rankRows(rows);
}

function cheapestRemittance(rows: ReportRow[]): ReportRow | null {
  return sortRowsForRanking(rows.filter((row) => row.railType === 'remittance'))
    .find((row) => row.available && row.totalCostUSD !== null) ?? null;
}

/** Pick the cheapest route per asset (USDC / USDT), then the lower of the two. */
function cheapestStablecoin(rows: ReportRow[]): ReportRow | null {
  const eligible = rows.filter(
    (row) =>
      row.railType === 'stablecoin' &&
      row.available &&
      row.totalCostUSD !== null &&
      DEFAULT_STABLECOIN_ASSETS.includes(row.providerGroup as 'USDC' | 'USDT'),
  );
  if (eligible.length === 0) return null;

  const bestByAsset = new Map<string, ReportRow>();
  for (const row of eligible) {
    const prev = bestByAsset.get(row.providerGroup);
    if (!prev || row.totalCostUSD! < prev.totalCostUSD!) {
      bestByAsset.set(row.providerGroup, row);
    }
  }

  let best: ReportRow | null = null;
  for (const row of bestByAsset.values()) {
    if (!best || row.totalCostUSD! < best.totalCostUSD!) best = row;
  }
  return best;
}

function buildSummary(
  rows: ReportRow[],
  interbank: InterbankSnapshot,
  stablecoinFx: StablecoinFxContext,
): JsonSummary {
  const generatedAt = new Date().toISOString();
  const corridorIndex = new Map<string, CorridorSummary>();

  for (const row of rows) {
    if (!corridorIndex.has(row.corridorKey)) {
      corridorIndex.set(row.corridorKey, {
        corridorKey: row.corridorKey,
        corridorLabel: row.corridorLabel,
        corridorSubtitle: row.corridorSubtitle,
        toCountry: row.toCountry,
        currencyCode: row.currencyCode,
        corridorEstimated: row.corridorEstimated,
        regimeTag: row.regimeTag,
        regimeNote: row.regimeNote,
        comparableCells: 0,
        stablecoinWins: 0,
        remittanceWins: 0,
        ties: 0,
        cells: [],
      });
    }
  }

  for (const corridor of Array.from(corridorIndex.values())) {
    const corridorRows = rows.filter((row) => row.corridorKey === corridor.corridorKey);
    for (const amountUSD of AMOUNTS) {
      const cellRows = corridorRows.filter((row) => row.amountUSD === amountUSD);
      const remittance = cheapestRemittance(cellRows);
      const stablecoin = cheapestStablecoin(cellRows);
      let cheaperRail: CellSummary['cheaperRail'] = 'no_comparison';

      if (remittance && stablecoin && remittance.totalCostUSD !== null && stablecoin.totalCostUSD !== null) {
        corridor.comparableCells += 1;
        const delta = stablecoin.totalCostUSD - remittance.totalCostUSD;
        if (Math.abs(delta) < 0.005) {
          cheaperRail = 'tie';
          corridor.ties += 1;
        } else if (delta < 0) {
          cheaperRail = 'stablecoin';
          corridor.stablecoinWins += 1;
        } else {
          cheaperRail = 'remittance';
          corridor.remittanceWins += 1;
        }
      }

      corridor.cells.push({
        amountUSD,
        bestRemittance: remittance,
        bestStablecoin: stablecoin,
        cheaperRail,
      });
    }
  }

  const corridors = Array.from(corridorIndex.values());
  return {
    generatedAt,
    fxSnapshotGeneratedAt: stablecoinFx.generatedAt,
    fxRatesFileGeneratedAt: stablecoinFx.fxRatesFileGeneratedAt,
    stablecoinFxErrors: stablecoinFx.errors,
    stablecoinFxByCorridor: stablecoinFx.sourcesByCorridor,
    interbankGeneratedAt: interbank.generatedAt ?? null,
    interbankSource: interbank.source ?? null,
    quoteSources: QUOTE_SOURCES,
    amounts: [...AMOUNTS],
    rowCount: rows.length,
    summary: {
      comparableCells: corridors.reduce((sum, corridor) => sum + corridor.comparableCells, 0),
      stablecoinWins: corridors.reduce((sum, corridor) => sum + corridor.stablecoinWins, 0),
      remittanceWins: corridors.reduce((sum, corridor) => sum + corridor.remittanceWins, 0),
      ties: corridors.reduce((sum, corridor) => sum + corridor.ties, 0),
    },
    corridors,
  };
}

function buildCsv(rows: ReportRow[]): string {
  const headers: Array<keyof ReportRow> = [
    'corridorKey',
    'corridorLabel',
    'corridorSubtitle',
    'toCountry',
    'currencyCode',
    'corridorEstimated',
    'regimeTag',
    'regimeNote',
    'amountUSD',
    'railType',
    'providerGroup',
    'methodId',
    'methodName',
    'provenance',
    'rankWithinRail',
    'available',
    'unavailableReason',
    'totalCostUSD',
    'totalCostPct',
    'netReceivedUSD',
    'receiveLocal',
    'interbankRate',
    'feeFlatUSD',
    'feeFxUSD',
    'feeRampUSD',
    'estimatedOffRampRate',
    'estimatedOffRampSource',
    'speed',
    'payInCategory',
    'payOutCategory',
    'source',
  ];
  const lines = [
    headers.join(','),
    ...rows.map((row) => headers.map((header) => csvEscape(row[header] as any)).join(',')),
  ];
  return `${lines.join('\n')}\n`;
}

function buildMarkdown(summary: JsonSummary): string {
  const lines: string[] = [];
  lines.push('# Blog Data Report');
  lines.push('');
  lines.push(`Generated: ${formatReportTime(summary.generatedAt)}`);
  lines.push('');
  lines.push('Times are US Eastern (labelled EST, as on the dashboard); stored UTC timestamps are in brackets.');
  lines.push('');
  lines.push('## What This Contains');
  lines.push('');
  lines.push(`- Master row set: \`reports/blog-data-rows.csv\` (${summary.rowCount} rows)`);
  lines.push(`- Summary JSON: \`reports/blog-data-summary.json\``);
  lines.push(`- FX snapshot timestamp (live exchange order-book fetch): ${formatReportTime(summary.fxSnapshotGeneratedAt)}`);
  lines.push(`- Committed fx-current.json: ${formatReportTime(summary.fxRatesFileGeneratedAt)}`);
  lines.push(`- Interbank benchmark: ${summary.interbankSource ?? 'n/a'} @ ${formatReportTime(summary.interbankGeneratedAt)}`);
  lines.push('- Amount tiers: $200, $500, $1,000, $5,000, and $10,000.');
  lines.push('- Remittance rows use scraped Wise / Western Union quotes at each tier; on-top fees are normalized to the stated total-send budget at the quoted rate.');
  lines.push('- Stablecoin FX: public sell-side order-book bids at report generation time; Nigeria uses `luno:*` keys from committed `fx-current.json` (same as the static dashboard).');
  lines.push('- Best stablecoin = cheapest available route across USDC and USDT (per asset, then pick the lower).');
  lines.push('');
  lines.push('## Topline');
  lines.push('');
  lines.push(`- Comparable corridor-amount cells: ${summary.summary.comparableCells}`);
  lines.push(`- Stablecoin wins: ${summary.summary.stablecoinWins}`);
  lines.push(`- Remittance wins: ${summary.summary.remittanceWins}`);
  lines.push(`- Ties: ${summary.summary.ties}`);
  const closeCells = summary.corridors.flatMap((corridor) => corridor.cells
    .filter((cell) => cell.bestRemittance?.totalCostUSD != null && cell.bestStablecoin?.totalCostUSD != null
      && Math.abs(cell.bestStablecoin.totalCostUSD - cell.bestRemittance.totalCostUSD) < cell.amountUSD * 0.005)
    .map((cell) => `${corridor.corridorKey} $${cell.amountUSD.toLocaleString('en-US')}`));
  lines.push(`- Close calls (cost gap under 0.5% of send amount): ${closeCells.length}. These are directional estimates, not robust winner claims; the threshold is a review heuristic, not an error bound.`);
  if (closeCells.length) lines.push(`- Close-call cells: ${closeCells.join(', ')}.`);
  lines.push('');
  lines.push('## Corridor Scoreboard');
  lines.push('');
  lines.push('| Corridor | Regime | Comparable Cells | Stablecoin Wins | Remittance Wins | Ties |');
  lines.push('|---|---|---:|---:|---:|---:|');
  for (const corridor of summary.corridors) {
    lines.push(
      `| ${corridor.corridorLabel} | ${corridor.regimeTag} | ${corridor.comparableCells} | ${corridor.stablecoinWins} | ${corridor.remittanceWins} | ${corridor.ties} |`,
    );
  }
  lines.push('');

  for (const corridor of summary.corridors) {
    lines.push(`## ${corridor.corridorLabel}`);
    lines.push('');
    lines.push(`${corridor.corridorSubtitle}`);
    lines.push('');
    lines.push(`Story role: \`${corridor.regimeTag}\``);
    lines.push('');
    lines.push(`${corridor.regimeNote}`);
    lines.push('');
    lines.push('| Amount | Best Remittance | Best Stablecoin | Cheaper Rail |');
    lines.push('|---|---|---|---|');
    for (const cell of corridor.cells) {
      const winnerLabel =
        cell.cheaperRail === 'no_comparison'
          ? 'No comparison'
          : cell.cheaperRail === 'tie'
            ? 'Tie'
            : cell.cheaperRail === 'stablecoin'
              ? 'Stablecoin'
              : 'Remittance';
      lines.push(
        `| $${cell.amountUSD.toLocaleString('en-US')} | ${formatBestOffer(cell.bestRemittance)} | ${formatBestOffer(cell.bestStablecoin)} | ${winnerLabel} |`,
      );
    }
    lines.push('');
  }

  lines.push('## Sources');
  lines.push('');
  for (const source of summary.quoteSources) {
    lines.push(`- ${source.provider}: ${formatReportTime(source.generatedAt)} (${source.quoteCount} quotes)`);
  }
  lines.push(`- Interbank USD/local: ${summary.interbankSource ?? 'n/a'} @ ${formatReportTime(summary.interbankGeneratedAt)}`);
  lines.push('- Stablecoin/local FX by corridor:');
  for (const [corridorKey, source] of Object.entries(summary.stablecoinFxByCorridor)) {
    lines.push(`  - ${corridorKey}: ${source}`);
  }
  if (summary.stablecoinFxErrors.length) {
    lines.push(`- Stablecoin FX warnings (${summary.stablecoinFxErrors.length}):`);
    for (const { key, error } of summary.stablecoinFxErrors) {
      lines.push(`  - ${key}: ${error}`);
    }
  }
  lines.push('');

  return `${lines.join('\n')}\n`;
}

async function main() {
  const [stablecoinFx, interbank] = await Promise.all([
    resolveStablecoinFx(),
    resolveInterbankRates(),
  ]);
  const { cryptoMids, stablecoinDataAsOfByCorridor } = stablecoinFx;
  if (stablecoinFx.errors.length) {
    process.stderr.write(
      `stablecoin FX warnings (${stablecoinFx.errors.length}):\n${
        stablecoinFx.errors.map((e) => `  ${e.key}: ${e.error}`).join('\n')
      }\n`,
    );
  }
  const rows: ReportRow[] = [];

  for (const corridor of getSupportedCorridors()) {
    const corridorKey = `${corridor.from}-${corridor.to}`;
    const interbankRate = interbank.rates[corridor.currencyCode] ?? null;
    const storyRole = STORY_ROLE[corridorKey] ?? {
      regimeTag: 'needs_review',
      regimeNote: 'No story-role note has been assigned yet.',
    };
    const { categories, estimated } = getCorridorCategories(corridor.from, corridor.to);
    const stableAssets = stablecoinAssetsForCorridor(corridorKey);
    const stablecoinMethods = (categories.find((category) => category.category === 'crypto_routes')?.methods ?? [])
      .filter((method) => methodMatchesStablecoinAsset(method.id, stableAssets));

    for (const amountUSD of AMOUNTS) {
      rows.push(
        ...exactRemittanceRows({
          corridorKey,
          corridorLabel: corridor.label,
          corridorSubtitle: corridor.subtitle,
          toCountry: corridor.to,
          currencyCode: corridor.currencyCode,
          corridorEstimated: estimated,
          regimeTag: storyRole.regimeTag,
          regimeNote: storyRole.regimeNote,
          amountUSD,
          interbankRate,
        }),
      );

      rows.push(
        ...modeledRows({
          corridorKey,
          corridorLabel: corridor.label,
          corridorSubtitle: corridor.subtitle,
          toCountry: corridor.to,
          currencyCode: corridor.currencyCode,
          corridorEstimated: estimated,
          regimeTag: storyRole.regimeTag,
          regimeNote: storyRole.regimeNote,
          amountUSD,
          interbankRate,
          railType: 'stablecoin',
          provenance: 'modeled_stablecoin_route',
          methods: stablecoinMethods,
          dataAsOf: stablecoinDataAsOfByCorridor[corridorKey] ?? stablecoinFx.generatedAt,
          fxCtx: {
            cryptoMids,
            cryptoRateMeta: stablecoinFx.cryptoRateMeta,
            midMarketRate: interbankRate,
            localCurrency: corridor.currencyCode,
          },
        }),
      );
    }
  }

  const summary = buildSummary(rows, interbank, stablecoinFx);
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  await Promise.all([
    fs.writeFile(CSV_PATH, buildCsv(rows), 'utf8'),
    fs.writeFile(JSON_PATH, JSON.stringify(summary, null, 2), 'utf8'),
    fs.writeFile(MARKDOWN_PATH, buildMarkdown(summary), 'utf8'),
  ]);

  process.stdout.write([
    `Wrote ${CSV_PATH}`,
    `Wrote ${JSON_PATH}`,
    `Wrote ${MARKDOWN_PATH}`,
  ].join('\n') + '\n');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
