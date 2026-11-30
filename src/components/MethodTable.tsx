'use client';

import { useState, useRef, useEffect, Fragment } from 'react';
import { ComputedCost, FeeBreakdownItem, FeeCategory, FeeToggles, ProviderFlow } from '@/types';
import { formatCurrency, formatEasternDateTime, formatLocalAmount, formatMaxLimit, getCostColorClass } from '@/utils/formatters';
import FeeBreakdown from './FeeBreakdown';

export interface CategoryResult {
  categoryId: string;
  categoryName: string;
  results: ComputedCost[];
}

interface MethodTableProps {
  categoryResults: CategoryResult[];
  amount: number;
  midMarketRate: number | null;
  toggles?: FeeToggles;
  currencyCode: string;
}

const CATEGORY_DOT: Record<string, string> = {
  traditional_methods:  'var(--accent-red-02)',
  digital_wallets:      'var(--accent-yellow-01)',
  remittance_services:  'var(--accent-teal-03)',
  crypto_routes:        'var(--accent-green-08)',
};

const CATEGORY_DESC: Record<string, string> = {
  traditional_methods: 'International bank wires',
  digital_wallets:     'P2P apps (e.g. PayPal)',
  remittance_services: 'Remittance Services (e.g. Wise, Western Union)',
  crypto_routes:       'Stablecoin routes (USDC and USDT)',
};

const FEE_CATEGORY_COLORS: Record<FeeCategory, string> = {
  flat: 'var(--accent-teal-01)',
  fx: 'var(--accent-amber-06)',
  onramp: 'var(--accent-blue-15)',
  offramp: 'var(--accent-blue-13)',
  network: 'var(--accent-teal-12)',
};

function CompositionBar({ breakdown, totalCost }: { breakdown: FeeBreakdownItem[]; totalCost: number }) {
  if (totalCost <= 0 || breakdown.length === 0) return null;
  return (
    <div style={{ display: 'flex', height: 5, borderRadius: 3, overflow: 'hidden', marginTop: 5, gap: 1 }}>
      {breakdown.map((item, i) => {
        const pct = (item.typicalCost / totalCost) * 100;
        if (pct < 1) return null;
        return (
          <div
            key={i}
            title={`${item.label}: $${item.typicalCost.toFixed(2)}`}
            style={{ width: `${pct}%`, minWidth: 5, background: FEE_CATEGORY_COLORS[item.feeCategory], borderRadius: 2, opacity: 0.85 }}
          />
        );
      })}
    </div>
  );
}

const CATEGORY_SUMMARY: Record<FeeCategory, string> = {
  flat:    'Service fee',
  fx:      'FX spread',
  onramp:  'On-ramp',
  offramp: 'Off-ramp',
  network: 'Network fee',
};

function feeSummary(breakdown: FeeBreakdownItem[]): string {
  if (breakdown.length === 0) return '';
  const seen = new Set<FeeCategory>();
  const parts: string[] = [];
  for (const item of breakdown) {
    if (seen.has(item.feeCategory)) continue;
    seen.add(item.feeCategory);
    const name = CATEGORY_SUMMARY[item.feeCategory];
    if (item.feeCategory === 'fx') {
      const pct = item.label.match(/\(([^)]+%)\)/)?.[1];
      parts.push(pct ? `FX spread (${pct})` : name);
    } else {
      parts.push(name);
    }
  }
  return parts.join(' · ');
}

function formatRateTimestamp(timestamp: string | null): string {
  if (!timestamp) return 'timestamp unavailable';
  return formatEasternDateTime(timestamp);
}

const PROVIDER_NAMES: Record<string, string> = {
  'WU': 'Western Union', 'Wise': 'Wise',
  'PayPal': 'PayPal', 'Venmo': 'Venmo', 'Zelle': 'Zelle',
  'Ethereum': 'Ethereum', 'USDC': 'USDC', 'Bank Wire': 'Bank Wire',
  'ACH': 'ACH', 'Cash App': 'Cash App',
};

type ChipStyle = { bg: string; border: string; color: string };

const SOURCE_STYLE: Record<string, ChipStyle> = {
  'Debit':   { bg: 'var(--accentfill-blue-09)', border: 'var(--accent-blue-20)', color: 'var(--accent-blue-10)' },
  'Credit':  { bg: 'var(--accentfill-violet-01)', border: 'var(--accent-violet-03)', color: 'var(--accent-violet-02)' },
  'Cash':    { bg: 'var(--accentfill-amber-04)', border: 'var(--accentfill-amber-02)', color: 'var(--accent-amber-02)' },
  'Bank':    { bg: 'var(--accentfill-blue-13)', border: 'var(--accentfill-teal-01)', color: 'var(--accent-teal-06)' },
  'ACH':     { bg: 'var(--accentfill-teal-04)', border: 'var(--accentfill-teal-02)', color: 'var(--accent-teal-08)' },
  'Wire':    { bg: 'var(--border-40)', border: 'var(--border-09)', color: 'var(--accent-blue-08)' },
  'Card':    { bg: 'var(--accentfill-violet-02)', border: 'var(--accentfill-pink-01)', color: 'var(--accent-pink-01)' },
  'Network': { bg: 'var(--accentfill-green-09)', border: 'var(--accentfill-green-05)', color: 'var(--accent-green-04)' },
  'Standard price': { bg: 'var(--border-46)', border: 'var(--border-27)', color: 'var(--border-07)' },
};

const DELIVERY_STYLE: Record<string, ChipStyle> = {
  'Bank':          { bg: 'var(--accentfill-teal-04)', border: 'var(--accentfill-teal-02)', color: 'var(--accent-teal-07)' },
  'Cash':          { bg: 'var(--accentfill-amber-03)', border: 'var(--accentfill-amber-01)', color: 'var(--accent-amber-01)' },
  'Wallet':        { bg: 'var(--accentfill-blue-11)', border: 'var(--accent-blue-23)', color: 'var(--accent-blue-05)' },
  'Bank deposit':  { bg: 'var(--accentfill-teal-04)', border: 'var(--accentfill-teal-02)', color: 'var(--accent-teal-07)' },
  'Cash pickup':   { bg: 'var(--accentfill-amber-03)', border: 'var(--accentfill-amber-01)', color: 'var(--accent-amber-01)' },
  'Home delivery': { bg: 'var(--accentfill-amber-03)', border: 'var(--accentfill-amber-01)', color: 'var(--accent-amber-01)' },
  'Mobile wallet': { bg: 'var(--accentfill-blue-11)', border: 'var(--accent-blue-23)', color: 'var(--accent-blue-05)' },
  'Card deposit':  { bg: 'var(--accentfill-violet-02)', border: 'var(--accentfill-pink-01)', color: 'var(--accent-pink-01)' },
  'Other payout':  { bg: 'var(--border-46)', border: 'var(--border-27)', color: 'var(--border-07)' },
  'Domestic':      { bg: 'var(--border-47)', border: 'var(--accentfill-green-06)', color: 'var(--accent-green-01)' },
  'International': { bg: 'var(--accentfill-blue-14)', border: 'var(--accentfill-blue-01)', color: 'var(--accent-teal-01)' },
};

const SCOPE_STYLE: ChipStyle = { bg: 'var(--border-46)', border: 'var(--border-27)', color: 'var(--border-07)' };

interface ParsedMethod {
  provider: string;
  source: string | null;
  delivery: string | null;
  extra: string | null;
}

function parseMethodName(name: string): ParsedMethod {
  if (name.includes('·')) {
    const [rawProv, ...rest] = name.split('·').map(s => s.trim());
    const provider = PROVIDER_NAMES[rawProv] ?? rawProv;
    const descriptor = rest.join('·').trim();
    const arrowMatch = descriptor.match(/^(.+?)\s*→\s*(.+)$/);
    if (arrowMatch) return { provider, source: arrowMatch[1].trim(), delivery: arrowMatch[2].trim(), extra: null };
    if (descriptor === 'Debit Card')    return { provider, source: 'Debit',  delivery: null,   extra: null };
    if (descriptor === 'Credit Card')   return { provider, source: 'Credit', delivery: null,   extra: null };
    if (descriptor === 'Bank Transfer') return { provider, source: null,     delivery: 'Bank', extra: null };
    const single: Record<string, [string|null, string|null]> = {
      'Bank': [null, 'Bank'], 'Cash': [null, 'Cash'], 'ACH': ['ACH', null], 'Wallet': [null, 'Wallet'],
    };
    if (single[descriptor]) {
      const [src, del] = single[descriptor];
      return { provider, source: src, delivery: del, extra: null };
    }
    return { provider, source: null, delivery: null, extra: descriptor };
  }
  const parenMatch = name.match(/^(.+?)\s*\((.+)\)$/);
  if (parenMatch) {
    const provider = PROVIDER_NAMES[parenMatch[1].trim()] ?? parenMatch[1].trim();
    const scope = parenMatch[2].trim();
    if (scope.toLowerCase().includes('network')) return { provider, source: 'Network', delivery: null, extra: null };
    if (scope.toLowerCase().includes('card'))    return { provider, source: 'Card',    delivery: null, extra: null };
    if (scope.toLowerCase().includes('ach'))     return { provider, source: 'ACH',     delivery: null, extra: null };
    if (scope === 'Domestic')      return { provider, source: null, delivery: 'Domestic',      extra: null };
    if (scope === 'International') return { provider, source: null, delivery: 'International', extra: null };
    return { provider, source: null, delivery: null, extra: scope };
  }
  return { provider: PROVIDER_NAMES[name] ?? name, source: null, delivery: null, extra: null };
}

function Chip({ label, style }: { label: string; style: ChipStyle }) {
  return (
    <span style={{
      fontSize: 8, fontWeight: 700, letterSpacing: '0.08em',
      padding: '1px 5px', borderRadius: 3, lineHeight: '14px',
      background: style.bg, border: `1px solid ${style.border}`, color: style.color,
      whiteSpace: 'nowrap', flexShrink: 0,
    }}>
      {label.toUpperCase()}
    </span>
  );
}

function MethodChipsOnly({ name, toggles }: { name: string; toggles?: FeeToggles }) {
  const { source, delivery, extra } = parseMethodName(name);
  const sourceStyle   = source   ? (SOURCE_STYLE[source]     ?? SOURCE_STYLE['Cash'])   : null;
  const deliveryStyle = delivery ? (DELIVERY_STYLE[delivery] ?? DELIVERY_STYLE['Bank']) : null;
  const showSource = !source || source === 'Network' || !toggles || toggles.sendingInUSD !== false;
  if (!source && !delivery && !extra) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
      {showSource && source   && sourceStyle   && <Chip label={source}   style={sourceStyle} />}
      {showSource && source   && delivery      && <span style={{ fontSize: 9, color: 'var(--accent-blue-16)', fontWeight: 700 }}>→</span>}
      {delivery && deliveryStyle && <Chip label={delivery} style={deliveryStyle} />}
      {extra    && <Chip label={extra} style={SCOPE_STYLE} />}
    </div>
  );
}

function speedColor(speed: string): string {
  const s = speed.toLowerCase();
  if (s.includes('instant') || s.includes('minute')) return 'var(--accent-green-08)';
  if (s.includes('same day')) return 'var(--accent-green-04)';
  if (s.includes('hour')) return 'var(--accent-amber-02)';
  if (s.includes('1') && (s.includes('day') || s.includes('-2'))) return 'var(--accent-amber-01)';
  if (s.includes('3') || s.includes('4') || s.includes('5')) return 'var(--text-06)';
  return 'var(--text-19)';
}

// ── Provider flow line ────────────────────────────────────────────────────
/**
 * "Coinbase ACH → USDC on Base → Bitso → SPEI" for multi-leg (crypto) routes.
 * On-/off-ramp legs drop out when the fee toggles say the sender already holds
 * crypto or the recipient keeps it.
 */
export function ProviderFlowLine({ flow, toggles }: { flow: ProviderFlow; toggles?: FeeToggles }) {
  const showOnRamp  = !toggles || toggles.sendingInUSD !== false;
  const showOffRamp = !toggles || toggles.receivingInUSD !== false;
  const segs: { label: string; color: string }[] = [];
  if (showOnRamp  && flow.onRamp)     segs.push({ label: flow.onRamp,     color: 'var(--accent-blue-10)' });
  if (flow.network)                   segs.push({ label: flow.network,    color: 'var(--accent-teal-08)' });
  if (showOffRamp && flow.offRamp)    segs.push({ label: flow.offRamp,    color: 'var(--accent-blue-05)' });
  if (showOffRamp && flow.settlement) segs.push({ label: flow.settlement, color: 'var(--accent-green-06)' });
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap' }}>
      {segs.map((seg, i) => (
        <span key={i} style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          {i > 0 && <span style={{ fontSize: 9, color: 'var(--text-29)' }}>→</span>}
          <span style={{ fontSize: 9, fontWeight: 500, color: seg.color }}>{seg.label}</span>
        </span>
      ))}
    </div>
  );
}

// ── Grouped provider type ─────────────────────────────────────────────────
type ProviderGroup = {
  providerKey: string;
  provider: string;
  methods: ComputedCost[];   // sorted cheapest → most expensive
  cheapest: ComputedCost;
};

function groupByProvider(categoryId: string, results: ComputedCost[]): ProviderGroup[] {
  const map = new Map<string, ComputedCost[]>();
  for (const r of results) {
    const { provider } = parseMethodName(r.methodName);
    if (!map.has(provider)) map.set(provider, []);
    map.get(provider)!.push(r);
  }
  return Array.from(map.entries())
    .map(([provider, methods]) => {
      const sorted = [...methods].sort((a, b) => {
        if (a.isAvailable === false && b.isAvailable !== false) return 1;
        if (a.isAvailable !== false && b.isAvailable === false) return -1;
        return a.totalCost.typical - b.totalCost.typical;
      });
      return { providerKey: `${categoryId}__${provider}`, provider, methods: sorted, cheapest: sorted[0] };
    })
    .sort((a, b) => a.cheapest.totalCost.typical - b.cheapest.totalCost.typical);
}

// ── Shared cell renderers ─────────────────────────────────────────────────
function ReceivedCell({ result, amount, midMarketRate, currencyCode }: {
  result: ComputedCost; amount: number; midMarketRate: number | null; currencyCode: string;
}) {
  if (result.isAvailable === false) {
    return (
      <div>
        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent-amber-02)' }}>{result.unavailableTitle ?? 'Estimated rate unavailable'}</div>
        <div style={{ fontSize: 8, color: 'var(--text-21)', marginTop: 2 }}>{result.unavailableReason}</div>
      </div>
    );
  }
  if (result.receiveCurrency === 'USD') {
    return (
      <div>
        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-02)', fontVariantNumeric: 'tabular-nums' }}>
          {formatCurrency(result.netReceived.typical)}
        </div>
        <div style={{ fontSize: 9, color: 'var(--accent-amber-08)', marginTop: 2 }}>NOTE: Received in USD</div>
      </div>
    );
  }
  if (!midMarketRate && result.receiveAmountLocal === undefined) {
    return (
      <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-02)', fontVariantNumeric: 'tabular-nums' }}>
        {formatCurrency(result.netReceived.typical)}
      </span>
    );
  }
  const fxCostTypical = result.feeBreakdown
    .filter(b => b.feeCategory === 'fx')
    .reduce((s, b) => s + b.typicalCost, 0);
  const fxSpreadPct  = amount > 0 ? (fxCostTypical / amount) * 100 : 0;
  const providerRate = midMarketRate ? midMarketRate * (1 - fxCostTypical / amount) : 0;
  const localTypical = result.receiveAmountLocal ?? result.netReceived.typical * (midMarketRate ?? 0);
  const hasFx = Math.abs(fxSpreadPct) >= 0.01;
  const fxBenefit = fxSpreadPct < 0;
  return (
    <div>
      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-02)', fontVariantNumeric: 'tabular-nums' }}>
        {formatLocalAmount(localTypical, currencyCode)}
      </div>
      {result.estimatedOffRampRate ? (
        <>
          <div style={{ fontSize: 9, color: 'var(--text-28)', marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
            Estimated off-ramp rate · 1 {result.estimatedOffRampRate.base} = {result.estimatedOffRampRate.rate.toFixed(4)} {result.estimatedOffRampRate.quote}
          </div>
          <div style={{ fontSize: 8, color: 'var(--border-13)', marginTop: 2 }}>
            {result.estimatedOffRampRate.source} · {formatRateTimestamp(result.estimatedOffRampRate.timestamp)}
            {result.estimatedOffRampRate.isAnomaly ? ' · flagged anomalous' : ''}
          </div>
        </>
      ) : midMarketRate ? (
        <div style={{ fontSize: 9, color: 'var(--text-28)', marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
          1 USD = {providerRate.toFixed(2)} {currencyCode}
        </div>
      ) : null}
      {hasFx ? (
        <div style={{
          fontSize: 9,
          color: fxBenefit ? 'var(--accent-green-06)' : fxSpreadPct > 2 ? 'var(--accent-red-01)' : 'var(--accent-amber-02)',
          marginTop: 2,
          fontVariantNumeric: 'tabular-nums',
        }}>
          {fxBenefit ? '▲' : '▼'} {Math.abs(fxSpreadPct).toFixed(2)}% vs mid-mkt
        </div>
      ) : (
        <div style={{ fontSize: 9, color: 'var(--accent-green-06)', marginTop: 2 }}>≈ mid-market rate</div>
      )}
    </div>
  );
}

function SpeedCell({ result, toggles, compact }: { result: ComputedCost; toggles?: FeeToggles; compact?: boolean }) {
  const fxPoint = result.fxConversionPoint && result.fxConversionPoint !== 'N/A (domestic)'
    ? result.fxConversionPoint : null;

  if (result.speedBreakdown && (result.speedBreakdown.onRamp || result.speedBreakdown.network || result.speedBreakdown.offRamp)) {
    const showOnRamp  = !toggles || toggles.sendingInUSD !== false;
    const showOffRamp = !toggles || toggles.receivingInUSD !== false;
    const sb = result.speedBreakdown;
    return (
      <div style={{ display: 'inline-flex', flexDirection: 'column', gap: 3, alignItems: 'flex-end' }}>
        {showOnRamp && sb.onRamp && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: compact ? 9 : 10, color: 'var(--text-06)' }}>{sb.onRamp}</span>
            <span style={{ fontSize: 7, fontWeight: 700, padding: '1px 4px', borderRadius: 2, color: 'var(--accent-blue-10)', background: 'var(--accent-blue-11)', border: '1px solid var(--accent-blue-12)' }}>ON</span>
          </div>
        )}
        {sb.network && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: compact ? 9 : 10, color: 'var(--text-06)' }}>{sb.network}</span>
            <span style={{ fontSize: 7, fontWeight: 700, padding: '1px 4px', borderRadius: 2, color: 'var(--accent-teal-08)', background: 'var(--accent-teal-09)', border: '1px solid var(--accent-teal-10)' }}>NET</span>
          </div>
        )}
        {showOffRamp && sb.offRamp && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: compact ? 9 : 10, color: 'var(--text-06)' }}>{sb.offRamp}</span>
            <span style={{ fontSize: 7, fontWeight: 700, padding: '1px 4px', borderRadius: 2, color: 'var(--accent-blue-05)', background: 'var(--accent-blue-06)', border: '1px solid var(--accent-blue-07)' }}>OFF</span>
          </div>
        )}
        {fxPoint && <div style={{ fontSize: 9, color: 'var(--border-17)' }}>{fxPoint}</div>}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'flex-end' }}>
        <span style={{
          width: 6, height: 6, borderRadius: '50%', flexShrink: 0,
          background: speedColor(result.speed),
          boxShadow: `0 0 4px ${speedColor(result.speed)}80`,
        }} />
        <span style={{ fontSize: compact ? 10 : 11, color: 'var(--text-06)', whiteSpace: 'nowrap' }}>{result.speed}</span>
      </div>
      {fxPoint && <div style={{ fontSize: 9, color: 'var(--border-17)' }}>{fxPoint}</div>}
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────
export default function MethodTable({ categoryResults, amount, midMarketRate, currencyCode, toggles }: MethodTableProps) {
  const [expandedProviders, setExpandedProviders] = useState<Set<string>>(new Set());
  const [expandedMethods, setExpandedMethods]     = useState<Set<string>>(new Set());
  const [sourcePopover, setSourcePopover]          = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!sourcePopover) return;
    const handler = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) setSourcePopover(null);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [sourcePopover]);

  const toggleProvider = (key: string) => {
    setExpandedProviders(prev => { const s = new Set(prev); if (s.has(key)) s.delete(key); else s.add(key); return s; });
  };

  const toggleMethod = (id: string) => {
    setExpandedMethods(prev => { const s = new Set(prev); if (s.has(id)) s.delete(id); else s.add(id); return s; });
  };

  // Global cheapest method id
  const cheapestId = (() => {
    let best: { id: string; cost: number } | null = null;
    for (const { results } of categoryResults) {
      for (const r of results) {
        if (r.isAvailable === false) continue;
        if (!best || r.totalCost.typical < best.cost) best = { id: r.methodId, cost: r.totalCost.typical };
      }
    }
    return best?.id ?? null;
  })();

  const maxCostTypical = Math.max(
    ...categoryResults.flatMap(c => c.results.filter(r => r.isAvailable !== false).map(r => r.totalCost.typical)), 0.01
  );

  if (!categoryResults.some(c => c.results.length > 0)) {
    return <div className="flex items-center justify-center h-24 text-slate-600 text-xs">No methods available for this transfer route.</div>;
  }

  return (
    <table className="w-full border-collapse" style={{ background: 'var(--surface-08)' }}>
      {/* Sticky header */}
      <thead className="sticky top-0 z-10" style={{ background: 'var(--surface-09)' }}>
        <tr style={{ borderBottom: '1px solid var(--surface-02)' }}>
          <th className="text-left px-4 py-2.5 w-[42%]" style={{ color: 'var(--text-20)' }}>
            <div className="flex items-baseline gap-2">
              <span className="text-[10px] font-semibold tracking-widest uppercase">Provider</span>
              <span className="text-[8px] font-normal normal-case" style={{ color: 'var(--border-17)' }}>↓ click to expand payment options</span>
            </div>
          </th>
          <th className="text-right px-3 py-2.5 text-[10px] font-semibold tracking-widest uppercase" style={{ color: 'var(--text-20)' }}>Best Cost</th>
          <th className="text-right px-3 py-2.5 text-[10px] font-semibold tracking-widest uppercase" style={{ color: 'var(--text-20)' }}>
            {midMarketRate ? <>{currencyCode} Received</> : 'Net Received'}
          </th>
          <th className="text-right px-4 py-2.5 text-[10px] font-semibold tracking-widest uppercase" style={{ color: 'var(--text-20)' }}>Speed</th>
        </tr>
      </thead>

      <tbody>
        {categoryResults.map(({ categoryId, categoryName, results }) => {
          if (results.length === 0) return null;
          const dotColor = CATEGORY_DOT[categoryId] ?? 'var(--text-19)';
          const groups   = groupByProvider(categoryId, results);

          return (
            <Fragment key={categoryId}>
              {/* Category header */}
              <tr style={{ background: 'var(--border-58)', borderTop: '1px solid var(--surface-02)', borderBottom: '1px solid var(--surface-02)' }}>
                <td colSpan={4} className="px-4 py-2">
                  <div className="flex items-start gap-2">
                    <span className="inline-block w-2 h-2 rounded-full flex-shrink-0 mt-0.5"
                      style={{ backgroundColor: dotColor, boxShadow: `0 0 6px ${dotColor}` }} />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold tracking-widest uppercase" style={{ color: dotColor }}>{categoryName}</span>
                        <span className="text-[9px] font-medium" style={{ color: 'var(--border-08)' }}>
                          · {groups.length} provider{groups.length !== 1 ? 's' : ''} · {results.length} method{results.length !== 1 ? 's' : ''}
                        </span>
                      </div>
                      {CATEGORY_DESC[categoryId] && (
                        <div className="text-[9px] mt-0.5 leading-snug" style={{ color: 'var(--border-11)' }}>{CATEGORY_DESC[categoryId]}</div>
                      )}
                    </div>
                  </div>
                </td>
              </tr>

              {groups.map((pg) => {
                const isSingle     = pg.methods.length === 1;
                const isExpanded   = !isSingle && expandedProviders.has(pg.providerKey);
                const isSingleOpen = isSingle && expandedMethods.has(pg.cheapest.methodId);
                const hasLowest    = pg.methods.some(m => m.methodId === cheapestId);
                const relCostPct   = (pg.cheapest.totalCost.typical / maxCostTypical) * 100;
                const relBarColor  = hasLowest ? 'var(--accent-green-08)' : relCostPct > 70 ? 'var(--accent-red-06)' : relCostPct > 35 ? 'var(--accent-amber-02)' : 'var(--accent-green-04)';
                const worstCost    = pg.methods[pg.methods.length - 1].totalCost.typical;
                const hasCostRange = !isSingle && worstCost - pg.cheapest.totalCost.typical > 0.01;
                const cheapestSummary = feeSummary(pg.cheapest.feeBreakdown);
                const rowActive    = isExpanded || isSingleOpen;

                return (
                  <Fragment key={pg.providerKey}>
                    {/* ── Provider card row ── */}
                    <tr
                      className="cursor-pointer select-none transition-colors"
                      style={{
                        borderBottom: rowActive ? 'none' : '1px solid var(--surface-03)',
                        background: rowActive ? 'var(--surface-07)' : undefined,
                      }}
                      onMouseEnter={e => { if (!rowActive) (e.currentTarget as HTMLElement).style.background = 'var(--surface-06)'; }}
                      onMouseLeave={e => { if (!rowActive) (e.currentTarget as HTMLElement).style.background = ''; }}
                      onClick={() => isSingle ? toggleMethod(pg.cheapest.methodId) : toggleProvider(pg.providerKey)}
                    >
                      <td className="px-4 py-3">
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                          {/* Chevron — only for multi-method providers */}
                          {!isSingle && (
                            <span style={{
                              color: isExpanded ? dotColor : 'var(--border-08)',
                              fontSize: 8, marginTop: 5, flexShrink: 0,
                              display: 'inline-block',
                              transform: isExpanded ? 'rotate(90deg)' : 'none',
                              transition: 'transform 0.15s ease',
                            }}>▶</span>
                          )}

                          <div style={{ flex: 1, minWidth: 0 }}>
                            {/* Provider name row */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                              {hasLowest && (
                                <span style={{ fontSize: 8, fontWeight: 700, padding: '1px 5px', borderRadius: 2, background: 'var(--accentfill-green-07)', border: '1px solid var(--accent-green-08)', color: 'var(--accent-green-08)', letterSpacing: '0.06em' }}>
                                  ★ LOWEST
                                </span>
                              )}
                              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--accent-blue-02)' }}>{pg.provider}</span>
                              {/* Options pill — only for multi-method */}
                              {!isSingle && (
                                <span style={{
                                  fontSize: 8, fontWeight: 600, padding: '1px 6px', borderRadius: 10,
                                  background: isExpanded ? `${dotColor}18` : 'var(--accentfill-blue-10)',
                                  border: `1px solid ${isExpanded ? `${dotColor}40` : 'var(--accentfill-blue-06)'}`,
                                  color: isExpanded ? dotColor : 'var(--accent-blue-19)',
                                }}>
                                  {pg.methods.length} options
                                </span>
                              )}
                            </div>

                            {/* Cheapest method chips */}
                            <MethodChipsOnly name={pg.cheapest.methodName} toggles={toggles} />

                            {/* Fee summary */}
                            {cheapestSummary && (
                              <div style={{ fontSize: 9, color: 'var(--text-26)', marginTop: 3 }}>{cheapestSummary}</div>
                            )}

                            {/* Composition bar */}
                            {pg.cheapest.isAvailable !== false && (
                              <CompositionBar breakdown={pg.cheapest.feeBreakdown} totalCost={pg.cheapest.totalCost.typical} />
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Best cost */}
                      <td className="px-3 py-3 text-right">
                        {pg.cheapest.isAvailable === false ? (
                          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent-amber-02)' }}>Unavailable</span>
                        ) : <><div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'flex-end', gap: 6 }}>
                          <span className={`text-[14px] font-bold tabular-nums ${getCostColorClass(pg.cheapest.totalCost.typical, amount)}`}>
                            {formatCurrency(pg.cheapest.totalCost.typical)}
                          </span>
                          {amount > 0 && (
                            <span style={{ fontSize: 10, color: 'var(--border-08)', fontVariantNumeric: 'tabular-nums' }}>
                              {((pg.cheapest.totalCost.typical / amount) * 100).toFixed(2)}%
                            </span>
                          )}
                        </div>
                        {hasCostRange && (
                          <div style={{ fontSize: 9, color: 'var(--text-26)', marginTop: 2, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                            up to {formatCurrency(worstCost)}
                          </div>
                        )}
                        {/* Relative bar */}
                        <div style={{ marginTop: 5, height: 3, background: 'var(--border-32)', borderRadius: 2, overflow: 'hidden' }}>
                          <div style={{ width: `${relCostPct}%`, height: '100%', background: relBarColor, borderRadius: 2, transition: 'width 0.3s ease' }} />
                        </div>
                        </>}
                      </td>

                      {/* Best received */}
                      <td className="px-3 py-3 text-right">
                        <ReceivedCell result={pg.cheapest} amount={amount} midMarketRate={midMarketRate} currencyCode={currencyCode} />
                      </td>

                      {/* Best speed */}
                      <td className="px-4 py-3 text-right">
                        <SpeedCell result={pg.cheapest} toggles={toggles} />
                      </td>
                    </tr>

                    {/* ── Single-method: inline fee breakdown ── */}
                    {isSingle && isSingleOpen && (
                      <tr>
                        <td colSpan={4} style={{ padding: 0, borderBottom: '1px solid var(--surface-03)' }}>
                          <FeeBreakdown
                            breakdown={pg.cheapest.feeBreakdown}
                            totalCost={pg.cheapest.totalCost}
                            fxConversionPoint={pg.cheapest.fxConversionPoint}
                            amount={amount}
                          />
                        </td>
                      </tr>
                    )}

                    {/* ── Multi-method: expanded sub-method rows ── */}
                    {!isSingle && isExpanded && (
                      <tr>
                        <td colSpan={4} style={{ padding: 0, borderBottom: '1px solid var(--surface-03)' }}>
                          <div style={{ borderLeft: `3px solid ${dotColor}25`, background: 'var(--border-57)' }}>
                            {/* Sub-header */}
                            <div style={{
                              padding: '5px 16px 4px 20px',
                              borderBottom: '1px solid var(--border-41)',
                              display: 'flex', alignItems: 'center', gap: 8,
                            }}>
                              <span style={{ fontSize: 8, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--border-16)' }}>
                                {pg.methods.length} payment option{pg.methods.length !== 1 ? 's' : ''} — sorted by lowest cost
                              </span>
                            </div>

                            {/* Method rows */}
                            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                              <tbody>
                                {pg.methods.map((method, idx) => {
                                  const isMethodExpanded = expandedMethods.has(method.methodId);
                                  const isBestInGroup    = idx === 0;
                                  const costDelta        = method.totalCost.typical - pg.cheapest.totalCost.typical;
                                  const methodSummary    = feeSummary(method.feeBreakdown);

                                  return (
                                    <Fragment key={method.methodId}>
                                      <tr
                                        className="cursor-pointer select-none"
                                        style={{
                                          borderTop: idx > 0 ? '1px solid var(--border-42)' : 'none',
                                          background: isMethodExpanded ? 'var(--border-43)' : undefined,
                                        }}
                                        onMouseEnter={e => { if (!isMethodExpanded) (e.currentTarget as HTMLElement).style.background = 'var(--border-49)'; }}
                                        onMouseLeave={e => { if (!isMethodExpanded) (e.currentTarget as HTMLElement).style.background = ''; }}
                                        onClick={() => toggleMethod(method.methodId)}
                                      >
                                        {/* Method chips + breakdown hint */}
                                        <td style={{ padding: '8px 12px 8px 28px', width: '42%' }}>
                                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                                            {/* Expand hint */}
                                            <span style={{ color: isMethodExpanded ? 'var(--text-08)' : 'var(--border-20)', fontSize: 8, marginTop: 3, flexShrink: 0 }}>
                                              {isMethodExpanded ? '▾' : '▸'}
                                            </span>
                                            <div>
                                              {isBestInGroup && pg.methods.length > 1 && (
                                                <span style={{
                                                  fontSize: 7, fontWeight: 700, padding: '1px 4px', borderRadius: 2,
                                                  background: 'var(--accentfill-green-10)', border: '1px solid var(--accentfill-green-03)', color: 'var(--accent-green-17)',
                                                  marginBottom: 3, display: 'inline-block', letterSpacing: '0.06em',
                                                }}>
                                                  BEST RATE
                                                </span>
                                              )}
                                              {/* Payment method chips */}
                                              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                                                <MethodChipsOnly name={method.methodName} toggles={toggles} />
                                                {/* Source link */}
                                                {method.source && (
                                                  <span
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      setSourcePopover(sourcePopover === method.methodId ? null : method.methodId);
                                                    }}
                                                    style={{
                                                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                                      width: 13, height: 13, borderRadius: 3, cursor: 'pointer',
                                                      background: sourcePopover === method.methodId ? 'var(--accentfill-blue-06)' : 'var(--border-41)',
                                                      border: '1px solid var(--border-21)', color: 'var(--text-13)', fontSize: 7,
                                                      position: 'relative',
                                                    }}
                                                    title="View data source"
                                                  >
                                                    ↗
                                                    {sourcePopover === method.methodId && (
                                                      <div
                                                        ref={popoverRef}
                                                        onClick={(e) => e.stopPropagation()}
                                                        style={{
                                                          position: 'absolute', bottom: '100%', left: 0, zIndex: 30, marginBottom: 2,
                                                          background: 'var(--text-03)', borderRadius: 3, padding: '6px 10px',
                                                          width: 'fit-content', whiteSpace: 'nowrap',
                                                          boxShadow: '0 4px 12px var(--shadow-a05)',
                                                        }}
                                                      >
                                                        <a href={method.source} target="_blank" rel="noopener noreferrer"
                                                          style={{ fontSize: 10, color: 'var(--accent-blue-17)', textDecoration: 'underline' }}>
                                                          {method.source}
                                                        </a>
                                                      </div>
                                                    )}
                                                  </span>
                                                )}
                                              </div>

                                              {/* Provider flow (crypto) */}
                                              {method.providerFlow ? (
                                                <div style={{ marginTop: 2 }}>
                                                  <ProviderFlowLine flow={method.providerFlow} toggles={toggles} />
                                                </div>
                                              ) : methodSummary ? (
                                                <div style={{ fontSize: 9, color: 'var(--border-10)', marginTop: 2 }}>{methodSummary}</div>
                                              ) : null}

                                              {(method.availability !== 'International' && method.availability !== 'US only' && method.availability !== 'Domestic only' && method.availability !== 'Global') || method.maxLimit || method.receiveNote ? (
                                                <div style={{ fontSize: 9, color: 'var(--text-26)', marginTop: 2, lineHeight: 1.35 }}>
                                                  {method.availability !== 'International' && method.availability !== 'US only' && method.availability !== 'Domestic only' && method.availability !== 'Global' && (
                                                    <div>{method.availability}</div>
                                                  )}
                                                  {method.maxLimit && (
                                                    <div>Limit: {formatMaxLimit(method.maxLimit)}</div>
                                                  )}
                                                  {method.receiveNote && (
                                                    <div style={{ color: 'var(--border-10)' }}>{method.receiveNote}</div>
                                                  )}
                                                </div>
                                              ) : null}

                                              {method.isAvailable !== false && (
                                                <CompositionBar breakdown={method.feeBreakdown} totalCost={method.totalCost.typical} />
                                              )}
                                            </div>
                                          </div>
                                        </td>

                                        {/* Method cost */}
                                        <td style={{ padding: '8px 12px', textAlign: 'right' }}>
                                          {method.isAvailable === false ? (
                                            <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--accent-amber-02)' }}>Unavailable</span>
                                          ) : <><div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'flex-end', gap: 5 }}>
                                            <span className={`tabular-nums font-bold ${getCostColorClass(method.totalCost.typical, amount)}`}
                                              style={{ fontSize: 13 }}>
                                              {formatCurrency(method.totalCost.typical)}
                                            </span>
                                            {amount > 0 && (
                                              <span style={{ fontSize: 10, color: 'var(--border-08)', fontVariantNumeric: 'tabular-nums' }}>
                                                {((method.totalCost.typical / amount) * 100).toFixed(2)}%
                                              </span>
                                            )}
                                          </div>
                                          {method.totalCost.min !== method.totalCost.max && (
                                            <div style={{ fontSize: 9, color: 'var(--text-26)', marginTop: 1, fontVariantNumeric: 'tabular-nums' }}>
                                              {formatCurrency(method.totalCost.min)}–{formatCurrency(method.totalCost.max)}
                                            </div>
                                          )}
                                          {costDelta > 0.01 && (
                                            <div style={{ fontSize: 8, color: 'var(--accent-red-10)', marginTop: 1, fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
                                              +{formatCurrency(costDelta)} vs best
                                            </div>
                                          )}
                                          </>}
                                        </td>

                                        {/* Received */}
                                        <td style={{ padding: '8px 12px', textAlign: 'right' }}>
                                          <ReceivedCell result={method} amount={amount} midMarketRate={midMarketRate} currencyCode={currencyCode} />
                                        </td>

                                        {/* Speed */}
                                        <td style={{ padding: '8px 16px', textAlign: 'right' }}>
                                          <SpeedCell result={method} toggles={toggles} compact />
                                        </td>
                                      </tr>

                                      {/* Inline fee breakdown */}
                                      {isMethodExpanded && (
                                        <tr>
                                          <td colSpan={4} style={{ padding: 0 }}>
                                            <div style={{ borderTop: '1px solid var(--border-34)' }}>
                                              <FeeBreakdown
                                                breakdown={method.feeBreakdown}
                                                totalCost={method.totalCost}
                                                fxConversionPoint={method.fxConversionPoint}
                                                amount={amount}
                                              />
                                            </div>
                                          </td>
                                        </tr>
                                      )}
                                    </Fragment>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
