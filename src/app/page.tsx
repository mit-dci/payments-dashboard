'use client';

import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import Header from '@/components/Header';
import WorldMap, { CategoryArc } from '@/components/WorldMap';
import { CategoryData, ComputedCost, TransferMethod } from '@/types';
import SummaryCards from '@/components/SummaryCards';
import MethodTable from '@/components/MethodTable';
import MethodGrid, { CostSpectrum } from '@/components/MethodGrid';
import Flag from '@/components/Flag';
import FeeToggleBar from '@/components/FeeToggleBar';
import { getCategoryInfo } from '@/data';
import { getCorridorCategories, getSupportedCorridors, type CorridorMeta } from '@/data/corridors';
import { calculateCategoryResults, type CryptoFxContext } from '@/utils/costCalculator';
import { FeeToggles, DEFAULT_FEE_TOGGLES } from '@/types';
import {
  DASHBOARD_AMOUNTS,
  getRemittanceComputed,
  getQuotesFor,
  getAvailablePayInCategories,
  getAvailablePayOutCategories,
  type RemittanceQuote,
} from '@/data/remittanceQuotes';
import PayMethodFilter from '@/components/PayMethodFilter';
import TransferLoader from '@/components/TransferLoader';
import MobileDashboard from '@/components/MobileDashboard';
import { formatCurrency, formatEasternIso } from '@/utils/formatters';
import fxCurrentData from '../../public/data/quotes/fx-current.json';
import networkFeesData from '../../public/data/quotes/network-fees-current.json';
import chainSupportData from '../../public/data/chain-support.json';
import wiseFile from '../../public/data/quotes/remittance-current/wise.json';
import wuFile from '../../public/data/quotes/remittance-current/western_union.json';

// FX/quote data refreshed hourly (FX) / weekly (quotes) by GitHub Actions,
// committed straight to main and baked into the bundle at build time — see
// .github/workflows/{fetch-fx-rates,scrape-quotes}.yml.
interface FxCurrentPayload {
  generatedAt?: string;
  /** Interbank USD→local captured with the exchange prices (absent if that fetch failed). */
  interbank?: { generatedAt?: string; source?: string; rates?: Record<string, number> };
  rates?: Record<string, { mid?: number; source?: string; exchangeId?: string; timestamp?: string; priceType?: string; bidDepthBase?: number }>;
}

const FX_CURRENT = fxCurrentData as FxCurrentPayload;

/** Stablecoin/local sell prices, keyed "market:instrument" (legacy market key retained). */
const CRYPTO_MIDS: Record<string, number> = {};
for (const [key, rate] of Object.entries(FX_CURRENT.rates ?? {})) {
  if (typeof rate?.mid === 'number' && rate.mid > 0) CRYPTO_MIDS[key] = rate.mid;
}

/**
 * Per-price source, time and visible bid depth for the route detail labels.
 * No stale flag: an old snapshot is flagged by the header's Delayed badge
 * rather than by switching every stablecoin route off.
 */
const CRYPTO_RATE_META: NonNullable<CryptoFxContext['cryptoRateMeta']> = Object.fromEntries(
  Object.entries(FX_CURRENT.rates ?? {}).map(([key, rate]) => [key, {
    source: rate.priceType === 'bestBid' ? `${rate.source ?? rate.exchangeId ?? 'Exchange'} best bid` : (rate.source ?? 'Exchange quote'),
    timestamp: rate.timestamp ?? FX_CURRENT.generatedAt ?? null,
    bidDepthBase: rate.bidDepthBase,
  }]),
);

/**
 * Interbank rates from the same hourly snapshot as CRYPTO_MIDS. Stablecoin
 * premium/discount is measured against these, not the live browser fetch,
 * so currency moves since the snapshot don't show up as stablecoin FX cost.
 */
const CRYPTO_BENCHMARK_RATES: Record<string, number> = FX_CURRENT.interbank?.rates ?? {};

interface NetworkFeesPayload {
  chains?: Record<string, { label?: string; transferFeeUSD?: number; estimated?: boolean }>;
  stats7d?: Record<string, { p10?: number; p90?: number }>;
}

type CoinbaseSendFeeModel =
  | { type: 'gasMarkup'; markup: number }
  | { type: 'flat'; feeUSD: number };

/** What Coinbase bills per chain, calibrated from its send-review screen (chain-support.json). */
const COINBASE_SEND_FEE_MODEL = (chainSupportData as unknown as {
  onRamp: { coinbase: { sendFees?: { model?: Record<string, CoinbaseSendFeeModel> } } };
}).onRamp.coinbase.sendFees?.model ?? {};

/**
 * Network fee per chain for routes with `networkFeeSource`, i.e. what the
 * sender pays Coinbase to send. Starts from the hourly gas snapshot (same
 * build as FX_CURRENT): this hour's price as typical, the 7-day p10–p90 as the
 * range, widened so a spike above p90 still shows as the max. Then Coinbase's
 * billing model: a markup over gas (Ethereum) or a flat fee (Polygon).
 * Estimated constants (Tempo) are left out so routes fall back to static values.
 */
const NETWORK_FEES_USD: Record<string, { min: number; typical: number; max: number; label: string }> = {};
for (const [chain, q] of Object.entries((networkFeesData as NetworkFeesPayload).chains ?? {})) {
  const now = q.transferFeeUSD;
  if (typeof now !== 'number' || !(now >= 0) || q.estimated) continue;
  const stats = (networkFeesData as NetworkFeesPayload).stats7d?.[chain];
  const gas = { min: Math.min(now, stats?.p10 ?? now), typical: now, max: Math.max(now, stats?.p90 ?? now) };
  const chainLabel = q.label ?? chain;
  const model = COINBASE_SEND_FEE_MODEL[chain];
  if (model?.type === 'flat') {
    NETWORK_FEES_USD[chain] = { min: model.feeUSD, typical: model.feeUSD, max: model.feeUSD, label: `Network Fee (${chainLabel} · Coinbase)` };
  } else if (model?.type === 'gasMarkup') {
    NETWORK_FEES_USD[chain] = {
      min: gas.min * model.markup,
      typical: gas.typical * model.markup,
      max: gas.max * model.markup,
      label: `Network Fee (${chainLabel} · Coinbase, hourly gas)`,
    };
  } else {
    NETWORK_FEES_USD[chain] = { ...gas, label: `Network Fee (${chainLabel} · hourly gas)` };
  }
}

const ALL_REMITTANCE_QUOTES: RemittanceQuote[] = [
  ...(wiseFile.quotes as RemittanceQuote[]),
  ...(wuFile.quotes as RemittanceQuote[]),
];

function latestQuotesGeneratedAt(): string | null {
  let latest = 0;
  for (const f of [wiseFile, wuFile]) {
    const t = new Date(f.generatedAt).getTime();
    if (Number.isFinite(t) && t > latest) latest = t;
  }
  return latest > 0 ? new Date(latest).toISOString() : null;
}

// ── Payment-method filter helpers ────────────────────────────────────────────
// Derives a payInCategory from a crypto route's providerFlow.onRamp label.
function deriveCryptoPayIn(onRamp?: string): string | undefined {
  if (!onRamp) return undefined;
  const l = onRamp.toLowerCase();
  if (l.includes('ach') || (l.includes('bank') && !l.includes('bitcoin') && !l.includes('btc'))) return 'bank_account';
  if (l.includes('credit')) return 'credit_card';
  if (l.includes('card') || l.includes('debit')) return 'debit_card';
  return undefined;
}

// Returns false only when a filter is active AND the method has data that
// contradicts it. Methods with no payIn/payOut info pass through.
function matchesMethodFilters(
  result: ComputedCost,
  sendFilter: string[],
  receiveFilter: string[],
): boolean {
  if (!sendFilter.length && !receiveFilter.length) return true;
  const payIn  = result.payInCategory  ?? deriveCryptoPayIn(result.providerFlow?.onRamp);
  // Every known crypto off-ramp (Bitso, Luno, Indodax, etc.) delivers to a bank account.
  const payOut = result.payOutCategory ?? (result.providerFlow?.offRamp ? 'bank_deposit' : undefined);
  const sendOk    = !sendFilter.length    || (payIn  ? sendFilter.includes(payIn)    : true);
  const receiveOk = !receiveFilter.length || (payOut ? receiveFilter.includes(payOut) : true);
  return sendOk && receiveOk;
}

// Blog-style comparisons: USDC/USDT only — BTC/ETH per-dollar FX isn't modeled.
function methodsForCategory(category: string, methods: TransferMethod[]): TransferMethod[] {
  if (category !== 'crypto_routes') return methods;
  return methods.filter((m) => m.id.startsWith('usdc_') || m.id.startsWith('usdt_'));
}

interface CategoryResultsOptions {
  amount: number;
  feeToggles: FeeToggles;
  speedFilter: number;
  sendMethodFilter: string[];
  receiveMethodFilter: string[];
  /** Live browser USD→local rate; remittance/crypto fall back to it. */
  midMarketRate: number | null;
}

/**
 * Per-category results for one corridor — the single calculation behind both
 * the main panel and the sidebar's per-corridor best cost, so they agree.
 */
function computeCategoryResults(
  categories: CategoryData[],
  corridor: Pick<CorridorMeta, 'from' | 'to' | 'currencyCode'>,
  { amount, feeToggles, speedFilter, sendMethodFilter, receiveMethodFilter, midMarketRate }: CategoryResultsOptions,
) {
  const corridorKey = `${corridor.from}-${corridor.to}`;
  const cryptoBenchmarkRate = CRYPTO_BENCHMARK_RATES[corridor.currencyCode] ?? midMarketRate;
  // Sender or recipient holding crypto leaves only stablecoin routes comparable;
  // filtering here keeps the table, summaries, ranges and sidebar in agreement.
  const cryptoOnly = !feeToggles.sendingInUSD || !feeToggles.receivingInUSD;
  return categories.filter((category) => !cryptoOnly || category.category === 'crypto_routes').map((category) => {
    // ── Remittance: use live scraped quotes from the `data` branch
    //    (refreshed weekly). Falls back to the static calculator only
    //    when no scraped quote exists for this combo.
    if (category.category === 'remittance_services') {
      const scraped = getRemittanceComputed(ALL_REMITTANCE_QUOTES, corridorKey, amount, midMarketRate, sendMethodFilter, receiveMethodFilter, speedFilter);
      if (getQuotesFor(ALL_REMITTANCE_QUOTES, corridorKey, amount).length > 0 || sendMethodFilter.length > 0 || receiveMethodFilter.length > 0) {
        return { category, info: getCategoryInfo(category.category), results: scraped };
      }
    }
    const raw = calculateCategoryResults(methodsForCategory(category.category, category.methods), {
        fromCountry: corridor.from,
        toCountry: corridor.to,
        amount,
      }, feeToggles, speedFilter, { cryptoMids: CRYPTO_MIDS, cryptoRateMeta: CRYPTO_RATE_META, midMarketRate: cryptoBenchmarkRate, localCurrency: corridor.currencyCode ?? null, networkFeesUSD: NETWORK_FEES_USD });
    return {
      category,
      info: getCategoryInfo(category.category),
      results: raw.filter((r) => matchesMethodFilters(r, sendMethodFilter, receiveMethodFilter)),
    };
  });
}

/** Cheapest route across categories, ignoring routes shown as unavailable. */
function bestAvailableCost(categoryResults: Array<{ results: ComputedCost[] }>): number | null {
  let best: number | null = null;
  for (const { results } of categoryResults) {
    const first = results.find((r) => r.isAvailable !== false);
    if (first && (best === null || first.totalCost.typical < best)) best = first.totalCost.typical;
  }
  return best;
}

function fmtIso(iso: string): string {
  return formatEasternIso(iso);
}


const CORRIDORS = getSupportedCorridors();

const CATEGORY_ARC_COLORS: Record<string, string> = {
  traditional_methods: 'var(--accent-red-02)',
  digital_wallets:     'var(--accent-yellow-01)',
  remittance_services: 'var(--accent-teal-03)',
  crypto_routes:       'var(--accent-green-08)',
};

// Header height in px — must match Header's h-11 (44px)
const HEADER_H = 44;

export default function Home() {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [autoRotate, setAutoRotate] = useState(true);
  const [amount, setAmount] = useState(1000);
  const [feeToggles, setFeeToggles] = useState<FeeToggles>({ ...DEFAULT_FEE_TOGGLES });
  const [speedFilter, setSpeedFilter] = useState<number>(3); // 3 = Any (no filter)
  const [hoveredCategory, setHoveredCategory] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [expandedMethod, setExpandedMethod] = useState<ComputedCost | null>(null);
  const [fxRates, setFxRates] = useState<Record<string, number>>({});
  const [fxRateDate, setFxRateDate] = useState<string | null>(null);
  const [splitPct, setSplitPct] = useState(30); // top panel height %
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [mapFocus, setMapFocus] = useState<'map' | 'methods'>('methods');
  const [showSummaryRail, setShowSummaryRail] = useState(true);
  const [sidebarMode, setSidebarMode] = useState<'collapsed' | 'default' | 'expanded'>('default');
  const [mapHighlightId, setMapHighlightId] = useState<string | null>(null);
  const [mapSpectrumHoverId, setMapSpectrumHoverId] = useState<string | null>(null);
  const [mapListCollapsed, setMapListCollapsed] = useState(false);
  const [sendMethodFilter, setSendMethodFilter] = useState<string[]>([]);
  const [receiveMethodFilter, setReceiveMethodFilter] = useState<string[]>([]);
  const rightPanelRef = useRef<HTMLDivElement>(null);
  const isDragging = useRef(false);
  const methodListRef = useRef<HTMLDivElement>(null);
  const methodRowRefs = useRef<Map<string, HTMLElement>>(new Map());

  const setMapFocusPreset = useCallback((mode: 'map' | 'methods') => {
    setMapFocus(mode);
    if (mode === 'map') {
      setSplitPct(62);
      setShowSummaryRail(true);
    } else {
      setSplitPct(30);
      setShowSummaryRail(false);
    }
  }, []);

  const onDividerMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDragging.current = true;
    const panel = rightPanelRef.current;
    if (!panel) return;

    const onMouseMove = (ev: MouseEvent) => {
      if (!isDragging.current) return;
      const rect = panel.getBoundingClientRect();
      const pct = ((ev.clientY - rect.top) / rect.height) * 100;
      const nextPct = Math.min(74, Math.max(28, pct));
      setSplitPct(nextPct);
      if (nextPct >= 45) setMapFocus('map');
      else setMapFocus('methods');
    };
    const onMouseUp = () => {
      isDragging.current = false;
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }, []);

  const selected = CORRIDORS[selectedIdx];

  // Manual corridor selection — stops auto-rotation
  const selectCorridor = useCallback((idx: number) => {
    setAutoRotate(false);
    setSelectedIdx(idx);
  }, []);

  // Phones get MobileDashboard, where a corridor changing under the reader
  // would be confusing — no auto-rotation below 768px.
  useEffect(() => {
    if (window.matchMedia('(max-width: 767px)').matches) setAutoRotate(false);
  }, []);

  // Auto-rotate corridors every 30s
  useEffect(() => {
    if (!autoRotate) return;
    const timer = setInterval(() => {
      setSelectedIdx((prev) => (prev + 1) % CORRIDORS.length);
    }, 30_000);
    return () => clearInterval(timer);
  }, [autoRotate]);

  // Reset expanded state and method filters when corridor changes
  useEffect(() => {
    setExpandedMethod(null);
    setSelectedCategory(null);
    setHoveredCategory(null);
    setSendMethodFilter([]);
    setReceiveMethodFilter([]);
  }, [selectedIdx]);

  useEffect(() => {
    // FreeExchangeRateApi (exchangerate.fun): CORS-OK, no auth, no rate limits.
    // Returns { timestamp: <unix int>, base, rates: { MXN, INR, PHP, ... } }.
    // Source: https://github.com/haxqer/FreeExchangeRateApi
    fetch('https://api.exchangerate.fun/latest?base=USD')
      .then((r) => r.json())
      .then((data: { rates?: Record<string, number>; timestamp?: number }) => {
        setFxRates(data.rates ?? {});
        if (typeof data.timestamp === 'number') {
          const d = new Date(data.timestamp * 1000);
          if (!isNaN(d.getTime())) {
            setFxRateDate(formatEasternIso(d.toISOString(), { includeYear: true }));
          }
        }
      })
      .catch(() => {}); // fail silently — USD fallback still works

    // Old API kept for reference (open.er-api.com). Switched to FreeExchangeRateApi
    // for cleaner licensing and per-currency coverage. Re-enable if exchangerate.fun
    // becomes unreliable.
    //
    // fetch('https://open.er-api.com/v6/latest/USD')
    //   .then((r) => r.json())
    //   .then((data: { rates?: Record<string, number>; time_last_update_utc?: string }) => {
    //     setFxRates(data.rates ?? {});
    //     if (data.time_last_update_utc) {
    //       // Parse "Mon, 07 Apr 2025 00:00:01 +0000" → "Apr 7, 2025"
    //       const d = new Date(data.time_last_update_utc);
    //       if (!isNaN(d.getTime())) {
    //         setFxRateDate(d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }));
    //       }
    //     }
    //   })
    //   .catch(() => {});
  }, []);

  const midMarketRate = fxRates[selected.currencyCode] ?? null;

  const quotesTs = useMemo(() => {
    const t = latestQuotesGeneratedAt();
    return t ? fmtIso(t) : null;
  }, []);
  const cgFetchedAt = useMemo(() => (FX_CURRENT.generatedAt ? fmtIso(FX_CURRENT.generatedAt) : null), []);

  // Only amounts we collect quotes for, so every remittance quote matches the entered amount.
  const AMOUNT_PRESETS = [...DASHBOARD_AMOUNTS];

  const { categories } = useMemo(
    () => getCorridorCategories(selected.from, selected.to),
    [selected.from, selected.to]
  );

  const corridorKey = `${selected.from}-${selected.to}`;
  const sellPriceSource = FX_CURRENT.rates?.[`coingecko:USDC-${selected.currencyCode}`]?.exchangeId
    ?? (selected.to === 'NG' ? 'luno' : 'exchange');

  // Available payIn / payOut categories for the current corridor (from quotes).
  const availableSendMethods = useMemo(
    () => getAvailablePayInCategories(ALL_REMITTANCE_QUOTES, corridorKey),
    [corridorKey],
  );
  const availableReceiveMethods = useMemo(
    () => getAvailablePayOutCategories(ALL_REMITTANCE_QUOTES, corridorKey),
    [corridorKey],
  );

  const categoryResults = useMemo(
    () => computeCategoryResults(categories, selected, { amount, feeToggles, speedFilter, sendMethodFilter, receiveMethodFilter, midMarketRate }),
    [categories, selected, amount, feeToggles, speedFilter, sendMethodFilter, receiveMethodFilter, midMarketRate]
  );

  const bestCost = useMemo(() => bestAvailableCost(categoryResults), [categoryResults]);

  // Most expensive method across all categories
  const worstCost = useMemo(() => {
    let worst: number | null = null;
    for (const { results } of categoryResults) {
      for (const r of results) {
        if (r.isAvailable === false) continue;
        if (worst === null || r.totalCost.typical > worst) worst = r.totalCost.typical;
      }
    }
    return worst;
  }, [categoryResults]);

  // Best cost from traditional banking (for savings comparison)
  const traditionalBestCost = useMemo(() => {
    const trad = categoryResults.find((cr) => cr.category.category === 'traditional_methods');
    return trad?.results.find((r) => r.isAvailable !== false)?.totalCost.typical ?? null;
  }, [categoryResults]);

  // Min/max net received across all methods
  const recipientRange = useMemo(() => {
    let min: number | null = null;
    let max: number | null = null;
    for (const { results } of categoryResults) {
      for (const r of results) {
        if (r.isAvailable === false) continue;
        const net = r.netReceived.typical;
        if (min === null || net < min) min = net;
        if (max === null || net > max) max = net;
      }
    }
    return { min, max };
  }, [categoryResults]);

  const tableCategories = useMemo(
    () => categoryResults.map(({ category, info, results }) => ({
      categoryId: category.category,
      categoryName: info?.name ?? category.category,
      results,
    })),
    [categoryResults]
  );

  const totalMethods = useMemo(
    () => tableCategories.reduce((sum, cat) => sum + cat.results.length, 0),
    [tableCategories]
  );
  const isMethodsFocused = mapFocus === 'methods';
  const isMapFocused = mapFocus === 'map';

  const spectrumMethods = useMemo(() =>
    tableCategories.flatMap(cat =>
      cat.results
        .filter(r => r.isAvailable !== false)
        .map(r => ({
          methodId: r.methodId,
          methodName: r.methodName,
          categoryId: cat.categoryId,
          cost: r.totalCost.typical,
        }))
    ).sort((a, b) => a.cost - b.cost),
    [tableCategories]
  );
  const sidebarCollapsed = sidebarMode === 'collapsed';
  const sidebarWidth = sidebarMode === 'collapsed' ? 96 : sidebarMode === 'expanded' ? 360 : 236;

  const categoryArcs = useMemo<CategoryArc[]>(
    () => tableCategories
      .filter(c => c.results.length > 0)
      .map(c => ({
        categoryId: c.categoryId,
        color: CATEGORY_ARC_COLORS[c.categoryId] ?? 'var(--text-19)',
        label: c.categoryName,
        bestCost: c.results.find(r => r.isAvailable !== false)?.totalCost.typical ?? null,
      })),
    [tableCategories]
  );

  // Same calculation and settings as the main panel, so each corridor's
  // sidebar figure matches what its panel shows as the best fee.
  const corridorBestCosts = useMemo(
    () =>
      CORRIDORS.map((corridor) =>
        bestAvailableCost(
          computeCategoryResults(getCorridorCategories(corridor.from, corridor.to).categories, corridor, {
            amount, feeToggles, speedFilter, sendMethodFilter, receiveMethodFilter,
            midMarketRate: fxRates[corridor.currencyCode] ?? null,
          }),
        ),
      ),
    [amount, feeToggles, speedFilter, sendMethodFilter, receiveMethodFilter, fxRates]
  );


  return (
    <>
    {/* Phone layout (< 768px); globals.css shows exactly one of the two. */}
    <div data-m="mobile-shell">
      <Header />
      <MobileDashboard
        corridors={CORRIDORS}
        selectedIdx={selectedIdx}
        onSelectCorridor={selectCorridor}
        corridorBestCosts={corridorBestCosts}
        amount={amount}
        onAmountChange={setAmount}
        amountPresets={AMOUNT_PRESETS}
        categories={tableCategories}
        midMarketRate={midMarketRate}
        fxRateDate={fxRateDate}
        quotesTs={quotesTs}
        cryptoTs={cgFetchedAt}
        feeToggles={feeToggles}
        onFeeTogglesChange={setFeeToggles}
        speedFilter={speedFilter}
        onSpeedFilterChange={setSpeedFilter}
        availableSendMethods={availableSendMethods}
        availableReceiveMethods={availableReceiveMethods}
        sendFilter={sendMethodFilter}
        receiveFilter={receiveMethodFilter}
        onSendFilterChange={setSendMethodFilter}
        onReceiveFilterChange={setReceiveMethodFilter}
        categoryArcs={categoryArcs}
        bestCost={bestCost}
      />
    </div>

    {/* Root shell — uses dvh + inline grid so Next.js wrapper divs don't break the layout */}
    <div
      data-m="root"
      style={{ height: '100dvh', display: 'flex', flexDirection: 'column', overflow: 'hidden', background: 'var(--surface-08)' }}
      className="text-slate-200"
    >
      <Header />

      {/* Two-column grid: 260px left panel | remaining right panel */}
      <div
       
        style={{
          display: 'grid',
          gridTemplateColumns: `${sidebarWidth}px 1fr`,
          flex: 1,
          minHeight: 0,
          height: `calc(100dvh - ${HEADER_H}px)`,
          overflow: 'hidden',
          transition: 'grid-template-columns 0.22s ease',
        }}
      >
        {/* ── LEFT PANEL ──────────────────────────────────────── */}
        <aside
         
          style={{
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            borderRight: '1px solid var(--border-33)',
            background: 'var(--border-59)',
          }}
        >
          {/* ── Header ──────────────────────────────────────────── */}
          <div className="flex-shrink-0" style={{ borderBottom: '1px solid var(--border-33)' }}>

            {/* Title row */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: sidebarCollapsed ? '12px 10px' : '12px 14px 10px' }}>
              {!sidebarCollapsed ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 8.5, fontWeight: 700, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--border-03)' }}>
                    Corridors
                  </span>
                  <span style={{ fontSize: 18, fontWeight: 800, color: 'var(--accent-blue-03)', fontFamily: 'ui-monospace, monospace', letterSpacing: '-0.02em', lineHeight: 1 }}>
                    ${amount.toLocaleString('en-US')}
                    <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--border-03)', marginLeft: 5, letterSpacing: '0.06em' }}>USD</span>
                  </span>
                </div>
              ) : (
                <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                  <span style={{ fontSize: 8, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--border-03)', lineHeight: 1 }}>Send</span>
                  <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--accent-green-08)', fontFamily: 'ui-monospace, monospace', lineHeight: 1, textShadow: '0 0 8px var(--accent-green-12)' }}>
                    ${amount >= 1000 ? `${amount / 1000}k` : amount}
                  </span>
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                {/* Collapse / shrink button */}
                <button
                  onClick={() => setSidebarMode(prev => prev === 'collapsed' ? 'default' : 'collapsed')}
                  aria-label={sidebarCollapsed ? 'Expand corridor sidebar' : 'Collapse corridor sidebar'}
                  style={{
                    width: 26, height: 26, borderRadius: 6,
                    border: '1px solid var(--accentfill-blue-04)', background: 'var(--border-45)',
                    color: 'var(--text-22)', cursor: 'pointer',
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    {sidebarCollapsed ? <path d="M4 2.5 7.5 6 4 9.5" /> : <path d="M8 2.5 4.5 6 8 9.5" />}
                  </svg>
                </button>
                {/* Expand / widen button (only when not collapsed) */}
                {!sidebarCollapsed && (
                  <button
                    onClick={() => setSidebarMode(prev => prev === 'expanded' ? 'default' : 'expanded')}
                    aria-label={sidebarMode === 'expanded' ? 'Shrink corridor sidebar' : 'Widen corridor sidebar'}
                    style={{
                      width: 26, height: 26, borderRadius: 6,
                      border: `1px solid ${sidebarMode === 'expanded' ? 'var(--accentfill-green-02)' : 'var(--accentfill-blue-04)'}`,
                      background: sidebarMode === 'expanded' ? 'var(--accentfill-green-08)' : 'var(--border-45)',
                      color: sidebarMode === 'expanded' ? 'var(--accent-green-04)' : 'var(--text-22)',
                      cursor: 'pointer',
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    }}
                  >
                    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      {sidebarMode === 'expanded'
                        ? <><path d="M8 2 5 6 8 10" /><path d="M4 2 1 6 4 10" /></>
                        : <><path d="M4 2 7 6 4 10" /><path d="M8 2 11 6 8 10" /></>
                      }
                    </svg>
                  </button>
                )}
              </div>
            </div>

            {/* Amount control */}
            {!sidebarCollapsed && (
              <div style={{ padding: '0 14px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                  {AMOUNT_PRESETS.map((preset) => {
                    const isActive = amount === preset;
                    return (
                      <button
                        key={preset}
                        onClick={() => { if (!isActive) setAmount(preset); }}
                        style={{
                          padding: '5px 0',
                          fontSize: 10,
                          fontWeight: isActive ? 700 : 500,
                          fontFamily: 'ui-monospace, monospace',
                          borderRadius: 4,
                          border: isActive ? '1px solid var(--accent-teal-18)' : '1px solid var(--border-25)',
                          background: isActive ? 'var(--accentfill-teal-03)' : 'var(--border-51)',
                          color: isActive ? 'var(--accent-teal-08)' : 'var(--text-27)',
                          cursor: isActive ? 'default' : 'pointer',
                          transition: 'all 0.12s',
                          textShadow: isActive ? '0 0 8px var(--accent-teal-11)' : 'none',
                        }}
                      >
                        {preset >= 1000 ? `$${preset / 1000}k` : `$${preset}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* ── Corridor list ──────────────────────────────────── */}
          <div style={{ flex: 1, overflowY: 'auto' }} className="custom-scrollbar">
            {CORRIDORS.map((corridor, idx) => {
              const isActive = idx === selectedIdx;
              const best = corridorBestCosts[idx];
              const feePct = best !== null ? ((best / amount) * 100).toFixed(2) : null;
              return (
                <button
                  key={`${corridor.from}-${corridor.to}`}
                  onClick={() => selectCorridor(idx)}
                  className="w-full text-left"
                  style={{
                    position: 'relative',
                    display: 'block',
                    borderLeft: isActive ? '2px solid var(--accent-green-08)' : '2px solid transparent',
                    borderBottom: '1px solid var(--border-44)',
                    background: isActive ? 'var(--tint-a18)' : 'transparent',
                    transition: 'background 0.12s',
                  }}
                  onMouseEnter={e => { if (!isActive) (e.currentTarget as HTMLElement).style.background = 'var(--border-50)'; }}
                  onMouseLeave={e => { if (!isActive) (e.currentTarget as HTMLElement).style.background = 'transparent'; }}
                >
                  {sidebarCollapsed ? (
                    <div style={{ padding: '10px 6px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 3, lineHeight: 1 }}>
                        <Flag code={corridor.from} size={16} />
                        <span style={{ color: 'var(--border-18)', fontSize: 8 }}>→</span>
                        <Flag code={corridor.to} size={16} />
                      </div>
                      <div style={{ fontSize: 9.5, fontWeight: 700, color: isActive ? 'var(--text-02)' : 'var(--text-09)', lineHeight: 1 }}>{corridor.to}</div>
                      {best !== null && (
                        <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--accent-green-08)', lineHeight: 1, fontFamily: 'ui-monospace, monospace', textShadow: isActive ? '0 0 8px var(--accent-green-12)' : 'none' }}>
                          ${best.toFixed(2)}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div style={{ padding: '10px 14px', display: 'grid', gridTemplateColumns: 'auto 1fr auto', gap: '0 10px', alignItems: 'center' }}>
                      {/* Inline flags */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 2, lineHeight: 1, flexShrink: 0 }}>
                        <Flag code={corridor.from} size={18} />
                        <span style={{ color: 'var(--accentfill-blue-05)', fontSize: 9, margin: '0 1px' }}>›</span>
                        <Flag code={corridor.to} size={18} />
                      </div>

                      {/* Country + subtitle */}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: isActive ? 'var(--accent-blue-01)' : 'var(--text-04)', lineHeight: 1.25, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {corridor.label.replace('US → ', '')}
                        </div>
                        <div style={{ fontSize: 9, color: isActive ? 'var(--border-02)' : 'var(--border-14)', marginTop: 2, lineHeight: 1.3 }}>
                          {corridor.subtitle}
                        </div>
                      </div>

                      {/* Fee */}
                      {best !== null && (
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2, paddingLeft: 6, flexShrink: 0 }}>
                          <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--accent-green-08)', fontFamily: 'ui-monospace, monospace', letterSpacing: '-0.01em', textShadow: isActive ? '0 0 10px var(--accent-green-13)' : 'none', lineHeight: 1 }}>
                            ${best.toFixed(2)}
                          </span>
                          {feePct && (
                            <span style={{ fontSize: 8.5, fontWeight: 600, color: isActive ? 'var(--accent-green-18)' : 'var(--accentfill-green-01)', fontFamily: 'ui-monospace, monospace', lineHeight: 1 }}>
                              {feePct}%
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

        </aside>

        {/* ── RIGHT PANEL ─────────────────────────────────────── */}
        <div ref={rightPanelRef} style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0, position: 'relative' }}>

          {/* Cool "refreshing quotes" overlay — plays briefly whenever the
              corridor or send amount changes. Pure SVG + CSS, no deps. */}
          <TransferLoader
            triggerKey={`${selected.from}-${selected.to}-${amount}`}
            from={selected.from}
            to={selected.to}
            amount={amount}
          />

          {/* Stats ticker bar */}
          <div style={{ flexShrink: 0, background: 'var(--border-60)', borderBottom: '1px solid var(--border-38)', overflow: 'hidden' }}>
            <div style={{ height: 2, background: 'linear-gradient(90deg, var(--accent-green-08) 0%, var(--accent-teal-03) 25%, var(--accent-yellow-01) 55%, var(--accent-red-02) 80%, var(--accent-violet-01) 100%)' }} />
            <div style={{ display: 'flex', alignItems: 'stretch', whiteSpace: 'nowrap', height: 46 }}>

              {/* ROUTE */}
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 3, padding: '0 18px', borderRight: '1px solid var(--border-38)', flexShrink: 0 }}>
                <span style={{ fontSize: 7.5, fontWeight: 700, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--border-16)', lineHeight: 1 }}>Route</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, lineHeight: 1 }}>
                  <Flag code={selected.from} size={18} />
                  <span style={{ color: 'var(--accentfill-blue-03)', fontSize: 9 }}>→</span>
                  <Flag code={selected.to} size={18} />
                  <span style={{ color: 'var(--accent-blue-04)', fontSize: 12, fontWeight: 700, marginLeft: 3, letterSpacing: '0.02em', fontFamily: 'ui-monospace, monospace' }}>{selected.from} → {selected.to}</span>
                </div>
              </div>

              {/* SENDING */}
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 3, padding: '0 16px', borderRight: '1px solid var(--border-38)', flexShrink: 0 }}>
                <span style={{ fontSize: 7.5, fontWeight: 700, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--border-16)', lineHeight: 1 }}>Sending</span>
                <span style={{ fontWeight: 800, color: 'var(--accent-blue-03)', fontFamily: 'ui-monospace, monospace', fontSize: 14, letterSpacing: '-0.01em', lineHeight: 1 }}>
                  ${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </span>
              </div>

              {/* METHODS */}
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 3, padding: '0 16px', borderRight: '1px solid var(--border-38)', flexShrink: 0 }}>
                <span style={{ fontSize: 7.5, fontWeight: 700, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--border-16)', lineHeight: 1 }}>Methods</span>
                <span style={{ fontWeight: 800, color: 'var(--accent-teal-03)', fontFamily: 'ui-monospace, monospace', fontSize: 14, textShadow: '0 0 12px var(--accent-teal-05)', lineHeight: 1 }}>
                  {totalMethods}
                </span>
              </div>

              {/* FX RATE */}
              {midMarketRate && (
                <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 3, padding: '0 16px', borderRight: '1px solid var(--border-38)', flexShrink: 0 }}>
                  <span style={{ fontSize: 7.5, fontWeight: 700, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--border-16)', lineHeight: 1 }}>FX Rate</span>
                  <span style={{ fontWeight: 700, color: 'var(--accent-yellow-01)', fontFamily: 'ui-monospace, monospace', fontSize: 12, textShadow: '0 0 8px var(--accent-yellow-04)', lineHeight: 1 }}>
                    1 USD = {midMarketRate.toFixed(4)} {selected.currencyCode}
                  </span>
                </div>
              )}

              {/* BEST FEE */}
              {bestCost !== null && (
                <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 3, padding: '0 18px', background: 'var(--tint-a16)', borderLeft: '1px solid var(--accent-green-09)', borderRight: '1px solid var(--border-38)', flexShrink: 0 }}>
                  <span style={{ fontSize: 7.5, fontWeight: 700, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--accent-green-19)', lineHeight: 1 }}>Best Fee</span>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, lineHeight: 1 }}>
                    <span style={{ fontWeight: 800, color: 'var(--accent-green-08)', fontFamily: 'ui-monospace, monospace', fontSize: 15, textShadow: '0 0 16px var(--accent-green-15)', letterSpacing: '-0.01em' }}>
                      ${bestCost.toFixed(2)}
                    </span>
                    <span style={{ fontWeight: 600, color: 'var(--accent-green-16)', fontFamily: 'ui-monospace, monospace', fontSize: 9.5, background: 'var(--tint-a09)', padding: '1px 5px', borderRadius: 3 }}>
                      {((bestCost / amount) * 100).toFixed(2)}%
                    </span>
                  </div>
                </div>
              )}

              {/* WORST FEE */}
              {worstCost !== null && (
                <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 3, padding: '0 18px', background: 'var(--tint-a17)', borderLeft: '1px solid var(--accent-red-03)', borderRight: '1px solid var(--border-38)', flexShrink: 0 }}>
                  <span style={{ fontSize: 7.5, fontWeight: 700, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--accent-red-11)', lineHeight: 1 }}>Worst Fee</span>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, lineHeight: 1 }}>
                    <span style={{ fontWeight: 800, color: 'var(--accent-red-02)', fontFamily: 'ui-monospace, monospace', fontSize: 15, textShadow: '0 0 16px var(--accent-red-05)', letterSpacing: '-0.01em' }}>
                      ${worstCost.toFixed(2)}
                    </span>
                    <span style={{ fontWeight: 600, color: 'var(--text-14)', fontFamily: 'ui-monospace, monospace', fontSize: 9.5, background: 'var(--tint-a12)', padding: '1px 5px', borderRadius: 3 }}>
                      {((worstCost / amount) * 100).toFixed(2)}%
                    </span>
                  </div>
                </div>
              )}

              {/* MAX SAVINGS */}
              {bestCost !== null && worstCost !== null && worstCost > bestCost && (
                <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 3, padding: '0 18px', background: 'var(--tint-a20)', borderLeft: '1px solid var(--accent-yellow-02)', flexShrink: 0 }}>
                  <span style={{ fontSize: 7.5, fontWeight: 700, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--accent-amber-09)', lineHeight: 1 }}>Max Savings</span>
                  <span style={{ fontWeight: 800, color: 'var(--accent-yellow-01)', fontFamily: 'ui-monospace, monospace', fontSize: 15, textShadow: '0 0 16px var(--accent-yellow-05)', letterSpacing: '-0.01em', lineHeight: 1 }}>
                    ${(worstCost - bestCost).toFixed(2)}
                  </span>
                </div>
              )}

            </div>
          </div>

          {/* Insight / narrative bar */}
          {bestCost !== null && worstCost !== null && !isMethodsFocused && (
            <div
              style={{ flexShrink: 0, background: 'var(--border-62)', borderBottom: '1px solid var(--border-28)' }}
              className="flex items-center gap-2 px-4 py-2 text-[10px] flex-wrap"
            >
              <span className="font-bold tracking-widest uppercase flex-shrink-0" style={{ color: 'var(--accent-blue-21)' }}>
                ANALYSIS
              </span>
              <span style={{ color: 'var(--border-18)' }}>›</span>
              <span style={{ color: 'var(--text-09)' }}>
                Sending{' '}
                <span style={{ color: 'var(--text-02)', fontWeight: 700 }}>
                  ${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </span>{' '}
                from{' '}
                <span style={{ color: 'var(--text-02)', fontWeight: 600 }}>United States</span>{' '}
                to{' '}
                <span style={{ color: 'var(--text-02)', fontWeight: 600 }}>{selected.label.replace('US → ', '')}</span>
                {' '}·{' '}
                <span style={{ color: 'var(--accent-teal-03)', fontWeight: 600 }}>{totalMethods} methods</span>{' '}
                compared
              </span>
              <span style={{ color: 'var(--border-18)' }}>·</span>
              <span style={{ color: 'var(--text-09)' }}>
                Fee range:{' '}
                <span style={{ color: 'var(--accent-green-08)', fontWeight: 700 }}>${bestCost.toFixed(2)}</span>
                {' '}–{' '}
                <span style={{ color: 'var(--accent-red-02)', fontWeight: 700 }}>${worstCost.toFixed(2)}</span>
              </span>
              {worstCost > bestCost && (
                <>
                  <span style={{ color: 'var(--border-18)' }}>·</span>
                  <span style={{ color: 'var(--text-09)' }}>
                    Fee spread:{' '}
                    <span style={{ color: 'var(--accent-yellow-01)', fontWeight: 600 }}>
                      ${(worstCost - bestCost).toFixed(2)}{' '}
                      ({(((worstCost - bestCost) / worstCost) * 100).toFixed(0)}%)
                    </span>{' '}
                    between cheapest and most expensive
                  </span>
                </>
              )}
              {recipientRange.min !== null && recipientRange.max !== null && (
                <>
                  <span style={{ color: 'var(--border-18)' }}>·</span>
                  <span style={{ color: 'var(--text-09)' }}>
                    Recipient gets{' '}
                    <span style={{ color: 'var(--accent-red-02)', fontWeight: 600 }}>${recipientRange.min.toFixed(0)}</span>
                    {' '}–{' '}
                    <span style={{ color: 'var(--accent-green-08)', fontWeight: 600 }}>${recipientRange.max.toFixed(0)}</span>
                    {' '}depending on method
                  </span>
                </>
              )}
            </div>
          )}


          {/* Fee toggle bar */}
          <FeeToggleBar
            toggles={feeToggles}
            onChange={setFeeToggles}
            speedFilter={speedFilter}
            onSpeedChange={setSpeedFilter}
          />

          {/* Payment method granularity filter — send via / receive via */}
          <PayMethodFilter
            availableSendMethods={availableSendMethods}
            availableReceiveMethods={availableReceiveMethods}
            sendFilter={sendMethodFilter}
            receiveFilter={receiveMethodFilter}
            onSendFilterChange={setSendMethodFilter}
            onReceiveFilterChange={setReceiveMethodFilter}
          />

          {/* Map + Summary side by side — resizable top panel */}
          <div
           
            style={{
              ...(isMapFocused
                ? { flex: 1, minHeight: 0 }
                : { height: `${splitPct}%`, minHeight: isMethodsFocused ? 220 : 320, flexShrink: 0 }),
              position: 'relative',
              overflow: 'hidden',
              ...(isMethodsFocused ? { display: 'flex', flexDirection: 'row' } : {}),
            }}
          >
            <div style={{ position: 'relative', height: '100%', ...(isMethodsFocused ? { flex: 1, minWidth: 0 } : {}) }} className="overflow-hidden">
              <WorldMap
                toCountry={selected.to}
                bestCost={bestCost}
                amount={amount}
                onCountryClick={(code) => {
                  const idx = CORRIDORS.findIndex((c) => c.to === code);
                  if (idx !== -1) selectCorridor(idx);
                }}
                categoryArcs={categoryArcs}
                hoveredCategory={selectedCategory ?? hoveredCategory}
                expandedProviderFlow={expandedMethod?.providerFlow}
                expandedMethodName={expandedMethod?.methodName}
                feeToggles={feeToggles}
                fullWorld={isMapFocused}
                legendBottom={isMapFocused ? 100 : 14}
              />

              <div
                style={{
                  position: 'absolute',
                  top: 14,
                  right: 14,
                  zIndex: 30,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  pointerEvents: 'auto',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: 4,
                    borderRadius: 7,
                    background: 'var(--surfacea-a07)',
                    border: '1px solid var(--accentfill-blue-06)',
                    backdropFilter: 'blur(8px)',
                  }}
                >
                  {[
                    { id: 'map' as const, label: 'Map Focus' },
                    { id: 'methods' as const, label: 'Methods Focus' },
                  ].map((option) => {
                    const isActive = mapFocus === option.id;
                    return (
                      <button
                        key={option.id}
                        onClick={() => setMapFocusPreset(option.id)}
                        style={{
                          border: 'none',
                          borderRadius: 5,
                          padding: '6px 10px',
                          background: isActive ? 'var(--accentfill-blue-07)' : 'transparent',
                          color: isActive ? 'var(--accent-teal-01)' : 'var(--text-15)',
                          fontSize: 10,
                          fontWeight: 700,
                          letterSpacing: '0.06em',
                          textTransform: 'uppercase',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  onClick={() => setShowSummaryRail((value) => !value)}
                  style={{
                    border: '1px solid var(--accentfill-blue-06)',
                    borderRadius: 7,
                    padding: '7px 10px',
                    background: 'var(--surfacea-a07)',
                    color: showSummaryRail ? 'var(--accent-yellow-01)' : 'var(--text-09)',
                    fontSize: 10,
                    fontWeight: 700,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    cursor: 'pointer',
                    backdropFilter: 'blur(8px)',
                  }}
                >
                  {showSummaryRail ? 'Hide Rates' : 'Show Rates'}
                </button>
              </div>

              {/* Map info overlay — fee range + recipient range */}
              <div
                style={{
                  position: 'absolute', zIndex: 20,
                  display: 'flex',
                  pointerEvents: 'none', userSelect: 'none',
                  bottom: isMapFocused ? 112 : 14,
                  left: 14,
                  flexDirection: 'row' as const,
                  flexWrap: 'wrap' as const,
                  gap: 6,
                  maxWidth: showSummaryRail ? 'min(680px, calc(100% - 330px))' : 'min(760px, calc(100% - 40px))',
                }}
              >
                {/* Fee range stat */}
                <div style={{ background: 'var(--surfacea-a07)', border: '1px solid var(--accentfill-blue-02)', borderRadius: 7, padding: '7px 14px' }}>
                  <div style={{ fontSize: 8, fontWeight: 700, letterSpacing: '0.14em', color: 'var(--accent-blue-18)', textTransform: 'uppercase', marginBottom: 3 }}>
                    Fee Range
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 700, fontFamily: 'ui-monospace, monospace', color: 'var(--text-02)', letterSpacing: '0.02em' }}>
                    {bestCost !== null && worstCost !== null
                      ? <><span style={{ color: 'var(--accent-green-08)', textShadow: '0 0 8px var(--accent-green-12)' }}>${bestCost.toFixed(2)}</span><span style={{ color: 'var(--border-08)', margin: '0 5px' }}>→</span><span style={{ color: 'var(--accent-red-02)', textShadow: '0 0 8px var(--accent-red-04)' }}>${worstCost.toFixed(2)}</span></>
                      : '—'}
                  </div>
                </div>

                {/* Recipient range stat */}
                <div style={{ background: 'var(--surfacea-a07)', border: '1px solid var(--accentfill-blue-02)', borderRadius: 7, padding: '7px 14px' }}>
                  <div style={{ fontSize: 8, fontWeight: 700, letterSpacing: '0.14em', color: 'var(--accent-blue-18)', textTransform: 'uppercase', marginBottom: 3 }}>
                    Recipient Gets
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 700, fontFamily: 'ui-monospace, monospace', letterSpacing: '0.02em' }}>
                    {recipientRange.min !== null && recipientRange.max !== null
                      ? <><span style={{ color: 'var(--accent-red-02)', textShadow: '0 0 8px var(--accent-red-04)' }}>${recipientRange.min.toFixed(0)}</span><span style={{ color: 'var(--border-08)', margin: '0 5px' }}>→</span><span style={{ color: 'var(--accent-green-08)', textShadow: '0 0 8px var(--accent-green-12)' }}>${recipientRange.max.toFixed(0)}</span></>
                      : '—'}
                  </div>
                </div>

                {/* Mid-market FX rate */}
                {midMarketRate && (
                  <div style={{ background: 'var(--surfacea-a07)', border: '1px solid var(--accentfill-blue-02)', borderRadius: 7, padding: '7px 14px' }}>
                    <div style={{ fontSize: 8, fontWeight: 700, letterSpacing: '0.14em', color: 'var(--accent-blue-18)', textTransform: 'uppercase', marginBottom: 3 }}>
                      Mid-Market Rate
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 700, fontFamily: 'ui-monospace, monospace', color: 'var(--accent-yellow-01)', letterSpacing: '0.02em', textShadow: '0 0 8px var(--accent-yellow-03)' }}>
                      1 USD = {midMarketRate.toFixed(4)} {selected.currencyCode}
                    </div>
                    {fxRateDate && (
                      <div style={{ fontSize: 8, color: 'var(--border-08)', marginTop: 3, fontFamily: 'ui-monospace, monospace' }}>
                        as of {fxRateDate} · exchangerate.fun
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div
                style={{
                  position: 'absolute',
                  top: 58,
                  right: 14,
                  ...(isMapFocused ? {} : { bottom: 14 }),
                  width: (showSummaryRail && !isMethodsFocused) ? 240 : 0,
                  opacity: (showSummaryRail && !isMethodsFocused) ? 1 : 0,
                  transform: `translateX(${(showSummaryRail && !isMethodsFocused) ? '0' : '18px'})`,
                  transition: 'width 0.22s ease, opacity 0.18s ease, transform 0.22s ease',
                  overflow: 'hidden',
                  zIndex: 25,
                  pointerEvents: showSummaryRail ? 'auto' : 'none',
                }}
              >
                <div
                  style={{
                    height: isMapFocused ? 'auto' : '100%',
                    background: 'var(--surfacea-a06)',
                    border: '1px solid var(--accentfill-blue-06)',
                    borderRadius: 8,
                    boxShadow: '0 14px 40px var(--shadow-a04)',
                    backdropFilter: 'blur(10px)',
                    overflow: 'hidden',
                  }}
                >
                  <SummaryCards categoryResults={categoryResults} amount={amount} traditionalBestCost={traditionalBestCost} vertical mapFocus={isMapFocused} />
                </div>
              </div>

              {/* ── Map Focus: left methods list overlay ─────────────── */}
              {isMapFocused && mapListCollapsed && (
                <button
                  onClick={() => setMapListCollapsed(false)}
                  style={{
                    position: 'absolute', top: 58, left: 14, zIndex: 26,
                    width: 26, height: 26, border: '1px solid var(--accentfill-blue-06)', borderRadius: 6,
                    background: 'var(--surfacea-a06)', color: 'var(--border-04)', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    backdropFilter: 'blur(10px)', boxShadow: '0 4px 12px var(--shadow-a05)',
                  }}
                >
                  <svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                    <path d="M3 2 7 5 3 8" />
                  </svg>
                </button>
              )}
              {isMapFocused && !mapListCollapsed && (
                <div
                  style={{
                    position: 'absolute',
                    top: 58,
                    left: 14,
                    bottom: 180,
                    width: 190,
                    zIndex: 25,
                    display: 'flex',
                    flexDirection: 'column',
                    background: 'var(--surfacea-a06)',
                    border: '1px solid var(--accentfill-blue-06)',
                    borderRadius: 8,
                    backdropFilter: 'blur(10px)',
                    boxShadow: '0 14px 40px var(--shadow-a04)',
                    overflow: 'hidden',
                  }}
                >
                  {/* Header with collapse toggle */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 8px 6px', borderBottom: '1px solid var(--accentfill-blue-12)', flexShrink: 0 }}>
                    <span style={{ fontSize: 8, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'var(--accent-blue-21)' }}>
                      Payment Methods
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 7.5, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--accentfill-green-04)' }}>Fee</span>
                    <button
                      onClick={() => setMapListCollapsed(true)}
                      style={{ width: 20, height: 20, border: '1px solid var(--accentfill-blue-06)', borderRadius: 4, background: 'transparent', color: 'var(--border-04)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                    >
                      <svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                        <path d="M7 2 3 5 7 8" />
                      </svg>
                    </button>
                    </div>
                  </div>

                  {/* Scrollable list */}
                  <div ref={methodListRef} style={{ flex: 1, minHeight: 0, overflowY: 'auto' }} className="custom-scrollbar">
                    {spectrumMethods.map((m) => {
                      const catColor = ({ traditional_methods: 'var(--accent-red-02)', digital_wallets: 'var(--accent-yellow-01)', remittance_services: 'var(--accent-teal-03)', crypto_routes: 'var(--accent-green-08)' } as Record<string,string>)[m.categoryId] ?? 'var(--text-19)';
                      const isHighlighted = m.methodId === mapHighlightId;
                      const feePct = ((m.cost / amount) * 100).toFixed(2);
                      const provName = (m.methodName.split('·')[0].split('(')[0]).trim();
                      const route = m.methodName.includes('·') ? m.methodName.split('·').slice(1).join('·').trim() : null;
                      return (
                        <div
                          key={m.methodId}
                          ref={(el) => { if (el) methodRowRefs.current.set(m.methodId, el); }}
                          style={{
                            padding: '7px 10px',
                            borderBottom: '1px solid var(--accentfill-blue-16)',
                            borderLeft: isHighlighted ? `2px solid ${catColor}` : '2px solid transparent',
                            background: isHighlighted ? `${catColor}10` : 'transparent',
                            transition: 'background 0.15s',
                            display: 'grid',
                            gridTemplateColumns: 'auto 1fr auto',
                            gap: '0 8px',
                            alignItems: 'center',
                            cursor: 'default',
                          }}
                        >
                          <span style={{ width: 7, height: 7, borderRadius: '50%', background: catColor, display: 'inline-block', flexShrink: 0, boxShadow: `0 0 5px ${catColor}99` }} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 10.5, fontWeight: 600, color: isHighlighted ? 'var(--text-02)' : 'var(--text-05)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.3 }}>
                              {provName}
                            </div>
                            {route && (
                              <div style={{ fontSize: 8, color: 'var(--accent-teal-19)', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{route}</div>
                            )}
                          </div>
                          <div style={{ textAlign: 'right', flexShrink: 0 }}>
                            <div style={{ fontSize: 11, fontWeight: 800, color: catColor, fontFamily: 'ui-monospace, monospace', lineHeight: 1, textShadow: isHighlighted ? `0 0 8px ${catColor}60` : 'none' }}>
                              {formatCurrency(m.cost)}
                            </div>
                            <div style={{ fontSize: 8, color: 'var(--accentfill-green-04)', fontFamily: 'ui-monospace, monospace', marginTop: 1 }}>{feePct}%</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ── Map Focus: cost spectrum bottom overlay ───────────── */}
              {isMapFocused && spectrumMethods.length > 0 && (
                <div style={{
                  position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 26,
                  background: 'var(--surfacea-a05)', borderTop: '1px solid var(--border-28)',
                  backdropFilter: 'blur(12px)',
                }}>
                  <CostSpectrum
                    methods={spectrumMethods}
                    cheapestId={spectrumMethods[0]?.methodId ?? null}
                    hoveredId={mapSpectrumHoverId}
                    onHover={setMapSpectrumHoverId}
                    onSelect={(id) => {
                      setMapHighlightId(id);
                      const el = methodRowRefs.current.get(id);
                      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }}
                  />
                </div>
              )}
            </div>

            {/* Methods Focus: Best Rates side panel */}
            {isMethodsFocused && (
              <div style={{
                width: showSummaryRail ? 260 : 0,
                flexShrink: 0,
                overflow: 'hidden',
                transition: 'width 0.22s ease',
                borderLeft: '1px solid var(--accentfill-blue-06)',
                background: 'var(--surfacea-a04)',
                display: 'flex',
                flexDirection: 'column',
              }}>
                <SummaryCards
                  categoryResults={categoryResults}
                  amount={amount}
                  traditionalBestCost={traditionalBestCost}
                  vertical
                  compact
                  mapFocus={false}
                />
              </div>
            )}
          </div>

          {/* Drag handle to resize top/bottom panels */}
          {!isMapFocused && (
            <div
             
              onMouseDown={onDividerMouseDown}
              style={{
                height: 5,
                flexShrink: 0,
                cursor: 'row-resize',
                background: 'var(--surface-02)',
                borderTop: '1px solid var(--surface-02)',
                borderBottom: '1px solid var(--surface-02)',
                transition: 'background 0.15s',
              }}
              onMouseEnter={e => (e.currentTarget.style.background = 'var(--border-17)')}
              onMouseLeave={e => (e.currentTarget.style.background = 'var(--surface-02)')}
            />
          )}

          {/* View toggle + method panel */}
          {!isMapFocused && <div style={{ flex: 1, minHeight: 320, display: 'flex', flexDirection: 'column' }}>
            {/* Toggle bar */}
            <div style={{
              flexShrink: 0, display: 'flex', alignItems: 'center', gap: 2,
              padding: '5px 16px', background: 'var(--surface-09)', borderBottom: '1px solid var(--border-37)',
            }}>
              <button
                onClick={() => setViewMode('grid')}
                style={{
                  display: 'flex', alignItems: 'center', gap: 5,
                  padding: '3px 10px', borderRadius: 4, border: 'none', cursor: 'pointer',
                  background: viewMode === 'grid' ? 'var(--accentfill-blue-08)' : 'transparent',
                  color: viewMode === 'grid' ? 'var(--accent-teal-03)' : 'var(--border-08)',
                  fontSize: 10, fontWeight: 700, transition: 'all 0.15s',
                }}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
                  <rect x="0" y="0" width="5" height="5" rx="1"/>
                  <rect x="7" y="0" width="5" height="5" rx="1"/>
                  <rect x="0" y="7" width="5" height="5" rx="1"/>
                  <rect x="7" y="7" width="5" height="5" rx="1"/>
                </svg>
                Grid
              </button>
              <button
                onClick={() => setViewMode('list')}
                style={{
                  display: 'flex', alignItems: 'center', gap: 5,
                  padding: '3px 10px', borderRadius: 4, border: 'none', cursor: 'pointer',
                  background: viewMode === 'list' ? 'var(--accentfill-blue-08)' : 'transparent',
                  color: viewMode === 'list' ? 'var(--accent-teal-03)' : 'var(--border-08)',
                  fontSize: 10, fontWeight: 700, transition: 'all 0.15s',
                }}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
                  <rect x="0" y="1" width="12" height="2" rx="1"/>
                  <rect x="0" y="5" width="12" height="2" rx="1"/>
                  <rect x="0" y="9" width="12" height="2" rx="1"/>
                </svg>
                List
              </button>

              {/* Data freshness — right-aligned in toggle bar */}
              <div style={{ flex: 1 }} />
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {quotesTs && (
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 5,
                    padding: '3px 8px', borderRadius: 4,
                    border: '1px solid var(--accentfill-blue-02)', background: 'var(--accentfill-blue-15)',
                  }}>
                    <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="var(--accent-teal-03)" strokeWidth="1.5" strokeLinecap="round">
                      <circle cx="6" cy="6" r="5"/><path d="M6 3v3l2 1.5"/>
                    </svg>
                    <span style={{ fontSize: 9, fontFamily: 'ui-monospace, monospace', color: 'var(--text-16)', letterSpacing: '0.02em' }}>
                      Remittance Quotes{' '}
                      <span style={{ color: 'var(--accent-teal-02)', fontWeight: 600 }}>{quotesTs}</span>
                    </span>
                  </div>
                )}
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 5,
                  padding: '3px 8px', borderRadius: 4,
                  border: '1px solid var(--border-29)',
                  background: 'var(--border-55)',
                }}>
                  <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="var(--accent-green-03)" strokeWidth="1.5" strokeLinecap="round">
                    <circle cx="6" cy="6" r="5"/><path d="M6 3v3l2 1.5"/>
                  </svg>
                  <span style={{ fontSize: 9, fontFamily: 'ui-monospace, monospace', color: 'var(--accent-green-04)', letterSpacing: '0.02em' }}>
                    USDC/USDT → {selected.currencyCode}{cgFetchedAt && <> · <span style={{ color: 'var(--accent-green-01)', fontWeight: 600 }}>{cgFetchedAt}</span></>}{' · '}
                    <span style={{ color: 'var(--accent-green-01)', fontWeight: 600 }}>{sellPriceSource.replaceAll('_', ' ')}{FX_CURRENT.rates?.[`coingecko:USDC-${selected.currencyCode}`]?.priceType === 'bestBid' ? ' bid' : ''}</span>
                  </span>
                </div>
              </div>
            </div>

            {/* View content */}
            {viewMode === 'grid' ? (
              <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                <MethodGrid key={selectedIdx} categoryResults={tableCategories} amount={amount} midMarketRate={midMarketRate} currencyCode={selected.currencyCode} toggles={feeToggles} />
              </div>
            ) : (
              <div style={{ flex: 1, overflowY: 'auto', minHeight: 0 }} className="custom-scrollbar">
                <MethodTable key={selectedIdx} categoryResults={tableCategories} amount={amount} midMarketRate={midMarketRate} currencyCode={selected.currencyCode} toggles={feeToggles} />
              </div>
            )}
          </div>}
        </div>
      </div>
    </div>
    </>
  );
}
