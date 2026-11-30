'use client';

/**
 * Phone layout (< 768px) for the corridor dashboard. The desktop page is a
 * dense multi-pane tool; on a phone it read as a wall of unlabeled controls.
 * This view is a calculator first — "you send / they get" — then a plain
 * answer, a by-type comparison and a ranked list. Filters live in a sheet.
 * Same data and state as the desktop page (page.tsx passes everything in).
 */

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ComputedCost, FeeCategory, FeeToggles, SPEED_TIERS } from '@/types';
import type { CorridorMeta } from '@/data/corridors';
import type { PayInCategory, PayOutCategory } from '@/data/remittanceQuotes';
import { formatLocalAmount } from '@/utils/formatters';
import Flag from './Flag';
import WorldMap, { CategoryArc } from './WorldMap';
import { ProviderFlowLine } from './MethodTable';
import { providerName, routeAsFlow, routeLabel } from './MethodGrid';
import { SEND_CONFIGS, RECEIVE_CONFIGS } from './PayMethodFilter';
import LiveBadge from './LiveBadge';
import { LAST_HOURLY_UPDATE } from '@/data/freshness';

// ─── Category copy ──────────────────────────────────────────────────────────

// name: section headings · tag: inside a row · plural: filter chips
const TYPE_META: Record<string, { name: string; tag: string; plural: string; color: string }> = {
  traditional_methods: { name: 'Bank transfer',          tag: 'Bank',             plural: 'Banks',             color: 'var(--mm-bank)' },
  digital_wallets:     { name: 'Payment app',            tag: 'App',              plural: 'Apps',              color: 'var(--mm-wallet)' },
  remittance_services: { name: 'Money transfer service', tag: 'Transfer service', plural: 'Transfer services', color: 'var(--mm-remit)' },
  crypto_routes:       { name: 'Stablecoin',             tag: 'Stablecoin',       plural: 'Stablecoins',       color: 'var(--mm-coin)' },
};
const typeMeta = (id: string) => TYPE_META[id] ?? { name: id, tag: id, plural: id, color: 'var(--mm-faint)' };

const FEE_KIND: Record<FeeCategory, string> = {
  flat: 'Fee',
  fx: 'Exchange rate',
  onramp: 'Buying crypto',
  offramp: 'Selling crypto',
  network: 'Network',
};

const MAX_COLLAPSED_ROWS = 8;

// ─── Helpers ────────────────────────────────────────────────────────────────

const usd = (n: number, decimals = 2) =>
  '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

/** A negative cost means the recipient gets more than at the mid-market rate. */
const feeText = (cost: number) => (cost < 0 ? `+${usd(cost)}` : usd(cost));

function feeColor(cost: number, amount: number): string {
  const pct = amount > 0 ? (cost / amount) * 100 : 0;
  if (pct <= 3) return 'var(--mm-good)';
  if (pct <= 8) return 'var(--mm-warn)';
  return 'var(--mm-bad)';
}

/** Rough upper-bound delivery time in hours, for "fastest first". */
function speedHours(speed: string): number {
  const s = speed.toLowerCase();
  if (s.includes('hold')) return 120;
  if (s.includes('second')) return 0.01;
  if (s.includes('next day')) return 24;
  if (s.includes('same day')) return 12;
  if (s.includes('hours or longer')) return 24;
  const units: [RegExp, number][] = [[/day/, 24], [/(hour|hr)/, 1], [/minute/, 1 / 60]];
  let unitHours: number | null = null;
  let unitAt = -1;
  for (const [re, h] of units) {
    const at = s.search(new RegExp(`${re.source}(?!.*${re.source})`));
    if (at > unitAt) { unitAt = at; unitHours = h; }
  }
  if (unitHours === null) return s.includes('instant') ? 0 : 999;
  const nums = s.slice(0, unitAt).match(/\d+/g);
  const n = nums ? Number(nums[nums.length - 1]) : 1;
  return n * unitHours;
}

/** Provider name; stablecoin routes ("USDC (Coinbase Base, ACH)") read as "USDC via Bitso". */
function displayName(r: ComputedCost, categoryId: string, toggles: FeeToggles): string {
  const name = providerName(r.methodName);
  const offRamp = r.providerFlow?.offRamp;
  return categoryId === 'crypto_routes' && offRamp && toggles.receivingInUSD ? `${name} via ${offRamp}` : name;
}

function routeSummary(r: ComputedCost) {
  const route = routeLabel(r.methodName);
  return { flow: r.providerFlow ?? routeAsFlow(route), route };
}

// ─── Small building blocks ─────────────────────────────────────────────────

function SectionTitle({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, margin: '0 0 10px' }}>
      <h2 style={{ fontSize: 17, fontWeight: 700, color: 'var(--mm-text)', letterSpacing: '-0.01em', margin: 0 }}>{children}</h2>
      {aside}
    </div>
  );
}

function Pill({ active, onClick, children, color }: { active: boolean; onClick: () => void; children: React.ReactNode; color?: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      style={{
        flex: '0 0 auto',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
        minHeight: 36, padding: '0 14px', borderRadius: 999,
        border: `1px solid ${active ? 'var(--mm-accent)' : 'var(--mm-line)'}`,
        background: active ? 'var(--mm-accent-soft)' : 'var(--mm-card)',
        color: active ? 'var(--mm-text)' : 'var(--mm-muted)',
        fontSize: 13, fontWeight: active ? 650 : 500, whiteSpace: 'nowrap',
      }}
    >
      {color && <span style={{ width: 8, height: 8, borderRadius: 999, background: color }} />}
      {children}
    </button>
  );
}

function Sheet({ open, onClose, title, children, footer }: {
  open: boolean; onClose: () => void; title: string; children: React.ReactNode; footer?: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label={title} style={{ position: 'fixed', inset: 0, zIndex: 100 }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'var(--mm-scrim)' }} />
      <div
        className="mm-sheet"
        style={{
          position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '86dvh',
          display: 'flex', flexDirection: 'column',
          background: 'var(--mm-bg)', borderTop: '1px solid var(--mm-line)',
          borderRadius: '18px 18px 0 0', boxShadow: '0 -12px 40px rgba(0,0,0,0.35)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'center', padding: '8px 0 2px' }}>
          <span style={{ width: 36, height: 4, borderRadius: 999, background: 'var(--mm-line)' }} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 16px 10px' }}>
          <h2 style={{ fontSize: 17, fontWeight: 700, color: 'var(--mm-text)', margin: 0 }}>{title}</h2>
          <button onClick={onClose} aria-label="Close" style={{ width: 36, height: 36, borderRadius: 999, border: 'none', background: 'var(--mm-card-2)', color: 'var(--mm-muted)', fontSize: 18, lineHeight: 1 }}>×</button>
        </div>
        <div style={{ overflowY: 'auto', padding: '0 16px 16px', flex: 1, minHeight: 0 }}>{children}</div>
        {footer && <div style={{ padding: '12px 16px calc(12px + env(safe-area-inset-bottom))', borderTop: '1px solid var(--mm-line)' }}>{footer}</div>}
      </div>
    </div>
  );
}

function Switch({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <label style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '10px 0', cursor: 'pointer' }}>
      <span style={{ flex: 1 }}>
        <span style={{ display: 'block', fontSize: 14, color: 'var(--mm-text)', fontWeight: 550 }}>{label}</span>
        <span style={{ display: 'block', fontSize: 12, color: 'var(--mm-muted)', marginTop: 2, lineHeight: 1.4 }}>{hint}</span>
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mm-switch" />
    </label>
  );
}

// ─── Fee breakdown (inside an opened row) ─────────────────────────────────

function Breakdown({ r, amount, gets }: { r: ComputedCost; amount: number; gets: string }) {
  const line = (label: React.ReactNode, value: React.ReactNode, opts: { strong?: boolean; color?: string } = {}) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '7px 0', fontSize: 13 }}>
      <span style={{ color: opts.strong ? 'var(--mm-text)' : 'var(--mm-muted)', fontWeight: opts.strong ? 650 : 400, minWidth: 0 }}>{label}</span>
      <span style={{ color: opts.color ?? 'var(--mm-text)', fontWeight: opts.strong ? 700 : 550, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{value}</span>
    </div>
  );
  return (
    <div style={{ background: 'var(--mm-card)', border: '1px solid var(--mm-line)', borderRadius: 12, padding: '4px 12px' }}>
      {line('You send', usd(amount), { strong: true })}
      <div style={{ borderTop: '1px dashed var(--mm-line)' }}>
        {r.feeBreakdown.map((b, i) => {
          const gain = b.typicalCost < 0;
          return (
            <div key={i}>
              {line(
                <>
                  <span style={{ display: 'block', fontSize: 11, color: 'var(--mm-faint)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{FEE_KIND[b.feeCategory]}</span>
                  <span>{b.label}</span>
                </>,
                Math.abs(b.typicalCost) < 0.005 ? 'Free' : `${gain ? '+' : '−'}${usd(b.typicalCost)}`,
                { color: gain ? 'var(--mm-good)' : undefined },
              )}
            </div>
          );
        })}
      </div>
      <div style={{ borderTop: '1px solid var(--mm-line)' }}>
        {line('They get', gets, { strong: true })}
      </div>
    </div>
  );
}

// ─── Option row (the ranked list) ──────────────────────────────────────────

function OptionRow({ r, categoryId, rank, isBest, amount, midMarketRate, currencyCode, toggles, open, onToggle }: {
  r: ComputedCost; categoryId: string; rank: number; isBest: boolean; amount: number;
  midMarketRate: number | null; currencyCode: string; toggles: FeeToggles; open: boolean; onToggle: () => void;
}) {
  const meta = typeMeta(categoryId);
  const cost = r.totalCost.typical;
  const unavailable = r.isAvailable === false;
  const { flow, route } = routeSummary(r);
  const getsUSD = r.receiveCurrency === 'USD' || (!midMarketRate && r.receiveAmountLocal === undefined);
  const gets = getsUSD ? usd(r.netReceived.typical) : formatLocalAmount(r.receiveAmountLocal ?? r.netReceived.typical * (midMarketRate ?? 0), currencyCode);

  return (
    <li style={{ listStyle: 'none', borderBottom: '1px solid var(--mm-line)' }}>
      <button
        onClick={onToggle}
        aria-expanded={open}
        style={{
          width: '100%', textAlign: 'left', background: 'transparent', border: 'none',
          display: 'grid', gridTemplateColumns: '22px 1fr auto', gap: '0 10px', alignItems: 'start',
          padding: '12px 0', opacity: unavailable ? 0.6 : 1, color: 'inherit',
        }}
      >
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--mm-faint)', paddingTop: 2, fontVariantNumeric: 'tabular-nums' }}>
          {unavailable ? '–' : rank}
        </span>
        <span style={{ minWidth: 0 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 15, fontWeight: 650, color: 'var(--mm-text)' }}>{displayName(r, categoryId, toggles)}</span>
            {isBest && (
              <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.04em', color: 'var(--mm-good)', border: '1px solid var(--mm-good)', borderRadius: 4, padding: '1px 5px' }}>
                CHEAPEST
              </span>
            )}
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3, fontSize: 12, color: 'var(--mm-muted)', minWidth: 0 }}>
            <span style={{ width: 7, height: 7, borderRadius: 999, background: meta.color, flexShrink: 0 }} />
            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{meta.tag} · {r.speed}</span>
          </span>
          {!open && route && (
            <span style={{ display: 'block', marginTop: 2, fontSize: 12, color: 'var(--mm-faint)' }}>{route}</span>
          )}
        </span>
        <span style={{ textAlign: 'right' }}>
          {unavailable ? (
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--mm-warn)' }}>Not available</span>
          ) : (
            <>
              <span style={{ display: 'block', fontSize: 16, fontWeight: 700, color: cost < 0 ? 'var(--mm-good)' : feeColor(cost, amount), fontVariantNumeric: 'tabular-nums' }}>
                {feeText(cost)}
              </span>
              <span style={{ display: 'block', fontSize: 11, color: 'var(--mm-faint)', marginTop: 1 }}>
                {cost < 0 ? 'more than mid-market' : `fee · ${((cost / amount) * 100).toFixed(1)}%`}
              </span>
              <span style={{ display: 'block', fontSize: 12, color: 'var(--mm-muted)', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
                gets {gets}
              </span>
            </>
          )}
        </span>
      </button>

      {open && (
        <div style={{ padding: '0 0 14px 32px' }}>
          {unavailable && r.unavailableReason && (
            <p style={{ fontSize: 13, color: 'var(--mm-muted)', margin: '0 0 10px', lineHeight: 1.45 }}>
              <strong style={{ color: 'var(--mm-warn)' }}>{r.unavailableTitle ?? 'Not available'}:</strong> {r.unavailableReason}
            </p>
          )}
          {flow && (
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--mm-faint)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 4 }}>How the money moves</div>
              <ProviderFlowLine flow={flow} toggles={toggles} />
            </div>
          )}
          {r.receiveNote && <p style={{ fontSize: 12, lineHeight: 1.45, color: 'var(--mm-muted)', margin: '0 0 10px' }}>{r.receiveNote}</p>}
          {!unavailable && r.feeBreakdown.length > 0 && (
            <Breakdown r={r} amount={amount} gets={gets} />
          )}
          {r.totalCost.min !== r.totalCost.max && !unavailable && (
            <p style={{ fontSize: 12, color: 'var(--mm-faint)', margin: '8px 0 0' }}>
              Fee can range from {feeText(r.totalCost.min)} to {feeText(r.totalCost.max)}.
            </p>
          )}
        </div>
      )}
    </li>
  );
}

// ─── Stablecoin sandwich ───────────────────────────────────────────────────

/**
 * The research focus: a stablecoin route is dollars → stablecoin (on-ramp),
 * a blockchain hop, then stablecoin → local currency (off-ramp). Two exchanges
 * are the bread, the chain is the filling; each layer is costed separately.
 */
function Sandwich({ r, amount, gets, currencyCode, toggles }: {
  r: ComputedCost; amount: number; gets: string; currencyCode: string; toggles: FeeToggles;
}) {
  const sum = (cats: FeeCategory[]) =>
    r.feeBreakdown.filter((b) => cats.includes(b.feeCategory)).reduce((t, b) => t + b.typicalCost, 0);
  const buy = sum(['onramp']);
  const move = sum(['network']);
  const sell = sum(['offramp', 'fx', 'flat']);
  const asset = providerName(r.methodName);
  const flow = r.providerFlow ?? {};
  const chain = (flow.network ?? '').replace(asset, '').replace(/^\s*on\s+/i, '').trim() || 'a blockchain';
  const coins = (n: number) => `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${asset}`;
  const cost = (n: number) => (Math.abs(n) < 0.005 ? 'Free' : n < 0 ? `+${usd(n)}` : usd(n));

  const layers = [
    {
      key: 'buy', step: 1, kind: 'bun-top' as const, skipped: !toggles.sendingInUSD,
      title: `Buy ${asset} with dollars`,
      sub: flow.onRamp ?? 'Exchange',
      fee: buy, speed: r.speedBreakdown?.onRamp,
      skippedText: `Skipped: you already hold ${asset}`,
    },
    {
      key: 'move', step: 2, kind: 'filling' as const, skipped: false,
      title: `Send it over ${chain}`,
      sub: 'Blockchain network fee',
      fee: move, speed: r.speedBreakdown?.network,
      skippedText: '',
    },
    {
      key: 'sell', step: 3, kind: 'bun-bottom' as const, skipped: !toggles.receivingInUSD,
      title: `Sell it for ${currencyCode}`,
      sub: [flow.offRamp, flow.settlement && `paid out by ${flow.settlement}`].filter(Boolean).join(', ') || 'Exchange',
      fee: sell, speed: r.speedBreakdown?.offRamp,
      skippedText: `Skipped: your recipient keeps the ${asset}`,
    },
  ];
  const stages = [
    toggles.sendingInUSD ? usd(amount) + ' USD' : coins(amount),
    coins(amount - (toggles.sendingInUSD ? buy : 0)),
    coins(amount - (toggles.sendingInUSD ? buy : 0) - move),
    toggles.receivingInUSD ? gets : coins(r.netReceived.typical),
  ];

  const Stage = ({ children }: { children: React.ReactNode }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0 6px 14px', fontSize: 12, color: 'var(--mm-muted)', fontVariantNumeric: 'tabular-nums' }}>
      <span aria-hidden style={{ color: 'var(--mm-faint)' }}>↓</span>
      {children}
    </div>
  );

  return (
    <div>
      <div style={{ fontSize: 14, fontWeight: 650, color: 'var(--mm-text)', padding: '0 0 8px 2px', fontVariantNumeric: 'tabular-nums' }}>
        You send {stages[0]}
      </div>
      {layers.map((l, i) => {
        const radius = l.kind === 'bun-top' ? '22px 22px 8px 8px' : l.kind === 'bun-bottom' ? '8px 8px 22px 22px' : '8px';
        const bg = l.kind === 'filling' ? 'var(--mm-filling)' : 'var(--mm-bun)';
        const line = l.kind === 'filling' ? 'var(--mm-filling-line)' : 'var(--mm-bun-line)';
        return (
          <div key={l.key}>
            <div
              style={{
                display: 'grid', gridTemplateColumns: '28px 1fr auto', gap: 10, alignItems: 'center',
                padding: l.kind === 'filling' ? '10px 14px' : '14px 14px',
                borderRadius: radius, background: l.skipped ? 'transparent' : bg,
                border: `1px ${l.skipped ? 'dashed' : 'solid'} ${line}`,
                opacity: l.skipped ? 0.65 : 1,
              }}
            >
              <span style={{ width: 28, height: 28, borderRadius: 999, display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 700, background: 'var(--mm-card)', color: 'var(--mm-text)', border: `1px solid ${line}` }}>{l.step}</span>
              <span style={{ minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 14, fontWeight: 650, color: 'var(--mm-text)' }}>{l.title}</span>
                <span style={{ display: 'block', fontSize: 12, color: 'var(--mm-muted)', marginTop: 1 }}>{l.skipped ? l.skippedText : l.sub}</span>
              </span>
              {!l.skipped && (
                <span style={{ textAlign: 'right' }}>
                  <span style={{ display: 'block', fontSize: 15, fontWeight: 700, color: l.fee < 0 ? 'var(--mm-good)' : 'var(--mm-text)', fontVariantNumeric: 'tabular-nums' }}>{cost(l.fee)}</span>
                  {l.speed && <span style={{ display: 'block', fontSize: 11, color: 'var(--mm-faint)', marginTop: 1 }}>{l.speed}</span>}
                </span>
              )}
            </div>
            {i < layers.length - 1 && <Stage>{stages[i + 1]}</Stage>}
          </div>
        );
      })}
      <div style={{ fontSize: 14, fontWeight: 650, color: 'var(--mm-text)', padding: '8px 0 0 2px', fontVariantNumeric: 'tabular-nums' }}>
        They get {stages[3]}
      </div>
    </div>
  );
}

// ─── Main component ────────────────────────────────────────────────────────

export interface MobileCategory {
  categoryId: string;
  categoryName: string;
  results: ComputedCost[];
}

interface MobileDashboardProps {
  corridors: CorridorMeta[];
  selectedIdx: number;
  onSelectCorridor: (idx: number) => void;
  corridorBestCosts: (number | null)[];
  amount: number;
  onAmountChange: (n: number) => void;
  amountPresets: number[];
  categories: MobileCategory[];
  midMarketRate: number | null;
  fxRateDate: string | null;
  quotesTs: string | null;
  cryptoTs: string | null;
  feeToggles: FeeToggles;
  onFeeTogglesChange: (t: FeeToggles) => void;
  speedFilter: number;
  onSpeedFilterChange: (tier: number) => void;
  availableSendMethods: PayInCategory[];
  availableReceiveMethods: PayOutCategory[];
  sendFilter: string[];
  receiveFilter: string[];
  onSendFilterChange: (f: string[]) => void;
  onReceiveFilterChange: (f: string[]) => void;
  categoryArcs: CategoryArc[];
  bestCost: number | null;
}

export default function MobileDashboard(props: MobileDashboardProps) {
  const {
    corridors, selectedIdx, onSelectCorridor, corridorBestCosts,
    amount, onAmountChange, amountPresets,
    categories, midMarketRate, fxRateDate, quotesTs, cryptoTs,
    feeToggles, onFeeTogglesChange, speedFilter, onSpeedFilterChange,
    availableSendMethods, availableReceiveMethods, sendFilter, receiveFilter,
    onSendFilterChange, onReceiveFilterChange, categoryArcs, bestCost,
  } = props;
  const corridor = corridors[selectedIdx];
  const country = corridor.label.replace('US → ', '');

  const [countryOpen, setCountryOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'cost' | 'speed'>('cost');
  const [openId, setOpenId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => { setTypeFilter(null); setOpenId(null); setShowAll(false); }, [selectedIdx]);


  const all = useMemo(
    () => categories.flatMap((c) => c.results.map((r) => ({ r, categoryId: c.categoryId }))),
    [categories],
  );
  const available = useMemo(
    () => all.filter((x) => x.r.isAvailable !== false).sort((a, b) => a.r.totalCost.typical - b.r.totalCost.typical),
    [all],
  );
  const best = available[0] ?? null;

  const bankBest = available.find((x) => x.categoryId === 'traditional_methods') ?? null;
  const transferBest = available.find((x) => x.categoryId === 'remittance_services') ?? null;
  const coinBest = available.find((x) => x.categoryId === 'crypto_routes') ?? null;

  const byType = useMemo(() => categories
    .map((c) => {
      const first = [...c.results].filter((r) => r.isAvailable !== false).sort((a, b) => a.totalCost.typical - b.totalCost.typical)[0];
      const providers = Array.from(new Set(c.results.map((r) => providerName(r.methodName)))).slice(0, 3);
      return first ? { categoryId: c.categoryId, best: first, count: c.results.length, providers } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.best.totalCost.typical - b.best.totalCost.typical), [categories]);

  const listed = useMemo(() => {
    const rows = available.filter((x) => !typeFilter || x.categoryId === typeFilter);
    if (sortBy === 'speed') {
      return [...rows].sort((a, b) => speedHours(a.r.speed) - speedHours(b.r.speed) || a.r.totalCost.typical - b.r.totalCost.typical);
    }
    return rows;
  }, [available, typeFilter, sortBy]);
  const unavailable = all.filter((x) => x.r.isAvailable === false && (!typeFilter || x.categoryId === typeFilter));
  const visible = showAll ? listed : listed.slice(0, MAX_COLLAPSED_ROWS);

  const cryptoOnly = !feeToggles.sendingInUSD || !feeToggles.receivingInUSD;
  const activeFilterCount = sendFilter.length + receiveFilter.length + (speedFilter < 3 ? 1 : 0);

  const resetFilters = () => {
    onSendFilterChange([]);
    onReceiveFilterChange([]);
    onSpeedFilterChange(3);
  };

  const getsText = (r: ComputedCost) =>
    r.receiveCurrency === 'USD' || (!midMarketRate && r.receiveAmountLocal === undefined)
      ? usd(r.netReceived.typical)
      : formatLocalAmount(r.receiveAmountLocal ?? r.netReceived.typical * (midMarketRate ?? 0), corridor.currencyCode);
  const bestGets = best ? getsText(best.r) : '—';

  const toggleIn = (arr: string[], v: string) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  return (
    <div className="mm" style={{ background: 'var(--mm-bg)', color: 'var(--mm-text)', minHeight: '100dvh', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <main style={{ padding: '20px 16px 32px', display: 'flex', flexDirection: 'column', gap: 28 }}>

        {/* ── Intro ─────────────────────────────────────────── */}
        <section>
          <h1 style={{ fontSize: 26, lineHeight: 1.15, fontWeight: 750, letterSpacing: '-0.02em', margin: 0 }}>
            What does it really cost to send money abroad?
          </h1>
          <p style={{ fontSize: 15, lineHeight: 1.5, color: 'var(--mm-muted)', margin: '8px 0 0' }}>
            Compare banks, payment apps, money transfer services and stablecoins.
            Every fee counts, including the hidden markup on the exchange rate.
          </p>
          <Link
            href="/data"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 14, padding: '10px 12px', borderRadius: 12, border: '1px solid var(--mm-line)', background: 'var(--mm-card)', fontSize: 13, textDecoration: 'none' }}
          >
            <LiveBadge iso={LAST_HOURLY_UPDATE} label="prices updated" good="var(--mm-good)" warn="var(--mm-warn)" text="var(--mm-muted)" />
            <span style={{ color: 'var(--mm-accent)', fontWeight: 600, whiteSpace: 'nowrap' }}>The data →</span>
          </Link>
        </section>

        {/* ── Route map: full-bleed, edges fade into the page ─ */}
        <section aria-label="Route map" style={{ margin: '-12px -16px -16px' }}>
          <div className="mm-map" style={{ position: 'relative', height: 260 }}>
            <WorldMap
              compact
              toCountry={corridor.to}
              bestCost={bestCost}
              amount={amount}
              onCountryClick={(code) => {
                const idx = corridors.findIndex((c) => c.to === code);
                if (idx !== -1) onSelectCorridor(idx);
              }}
              categoryArcs={categoryArcs}
              hoveredCategory={typeFilter}
              feeToggles={feeToggles}
            />
          </div>
          {categoryArcs.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '4px 14px', padding: '0 16px', fontSize: 11, color: 'var(--mm-muted)' }}>
              {categoryArcs.map((a) => (
                <span key={a.categoryId} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 14, height: 2, background: `repeating-linear-gradient(90deg, ${a.color} 0 4px, transparent 4px 7px)` }} />
                  {typeMeta(a.categoryId).plural}
                </span>
              ))}
            </div>
          )}
        </section>

        {/* ── Calculator ────────────────────────────────────── */}
        <section aria-label="Transfer calculator" style={{ background: 'var(--mm-card)', border: '1px solid var(--mm-line)', borderRadius: 16, overflow: 'hidden' }}>
          <div style={{ padding: '14px 16px 12px' }}>
            <div style={{ fontSize: 13, color: 'var(--mm-muted)', fontWeight: 550 }}>You send</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4 }}>
              <span style={{ fontSize: 30, fontWeight: 700, color: 'var(--mm-faint)' }}>$</span>
              <span style={{ flex: 1, minWidth: 0, fontSize: 32, fontWeight: 700, color: 'var(--mm-text)', fontVariantNumeric: 'tabular-nums' }}>
                {amount.toLocaleString('en-US')}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 10px', borderRadius: 999, background: 'var(--mm-card-2)', fontSize: 14, fontWeight: 600 }}>
                <Flag code="US" size={18} /> USD
              </span>
            </div>
            <div role="group" aria-label="Send amount" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginTop: 10 }}>
              {amountPresets.map((p) => (
                <Pill key={p} active={amount === p} onClick={() => onAmountChange(p)}>
                  ${p.toLocaleString('en-US')}
                </Pill>
              ))}
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--mm-line)', padding: '12px 16px', background: 'var(--mm-card-2)' }}>
            <span style={{ fontSize: 13, color: 'var(--mm-muted)', fontWeight: 550 }}>To</span>
            <button
              onClick={() => setCountryOpen(true)}
              aria-haspopup="dialog"
              style={{ marginTop: 6, width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 12, border: '1px solid var(--mm-line)', background: 'var(--mm-card)', color: 'var(--mm-text)', textAlign: 'left' }}
            >
              <Flag code={corridor.to} size={24} />
              <span style={{ flex: 1 }}>
                <span style={{ display: 'block', fontSize: 16, fontWeight: 650 }}>{country}</span>
                <span style={{ display: 'block', fontSize: 12, color: 'var(--mm-muted)' }}>Paid out in {corridor.currencyCode}</span>
              </span>
              <span style={{ fontSize: 13, color: 'var(--mm-accent)', fontWeight: 600 }}>Change</span>
            </button>
          </div>

          <div style={{ borderTop: '1px solid var(--mm-line)', padding: '14px 16px' }}>
            <div style={{ fontSize: 13, color: 'var(--mm-muted)', fontWeight: 550 }}>They get, with the cheapest option</div>
            <div style={{ fontSize: 28, fontWeight: 750, marginTop: 2, fontVariantNumeric: 'tabular-nums', color: 'var(--mm-text)' }}>{bestGets}</div>
            {midMarketRate && (
              <div style={{ fontSize: 12, color: 'var(--mm-faint)', marginTop: 4 }}>
                Mid-market rate: 1 USD = {midMarketRate.toLocaleString('en-US', { maximumFractionDigits: 4 })} {corridor.currencyCode}
                {fxRateDate ? ` · ${fxRateDate}` : ''}
              </div>
            )}
          </div>
        </section>

        {/* ── The answer ───────────────────────────────────── */}
        {best && (
          <section aria-label="Cheapest option" style={{ borderRadius: 16, padding: 16, background: 'var(--mm-good-soft)', border: '1px solid var(--mm-good-line)' }}>
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--mm-good)' }}>Cheapest way right now</div>
            <div style={{ fontSize: 20, fontWeight: 700, marginTop: 6 }}>{displayName(best.r, best.categoryId, feeToggles)}</div>
            <div style={{ fontSize: 13, color: 'var(--mm-muted)', marginTop: 2 }}>{typeMeta(best.categoryId).name} · {best.r.speed}</div>
            {best.r.providerFlow && (
              <div style={{ marginTop: 8 }}><ProviderFlowLine flow={best.r.providerFlow} toggles={feeToggles} /></div>
            )}
            <div style={{ display: 'flex', gap: 24, marginTop: 14 }}>
              <div>
                <div style={{ fontSize: 12, color: 'var(--mm-muted)' }}>{best.r.totalCost.typical < 0 ? 'They get extra' : 'Total cost'}</div>
                <div style={{ fontSize: 22, fontWeight: 750, color: 'var(--mm-good)', fontVariantNumeric: 'tabular-nums' }}>{feeText(best.r.totalCost.typical)}</div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: 'var(--mm-muted)' }}>{best.r.totalCost.typical < 0 ? 'Above mid-market' : 'Of what you send'}</div>
                <div style={{ fontSize: 22, fontWeight: 750, fontVariantNumeric: 'tabular-nums' }}>{(Math.abs(best.r.totalCost.typical / amount) * 100).toFixed(2)}%</div>
              </div>
            </div>
            {bankBest && bankBest !== best && bankBest.r.totalCost.typical > best.r.totalCost.typical && (
              <p style={{ fontSize: 14, margin: '12px 0 0', lineHeight: 1.45 }}>
                That&apos;s <strong>{usd(bankBest.r.totalCost.typical - best.r.totalCost.typical)} less</strong> than the cheapest bank transfer ({providerName(bankBest.r.methodName)}, {usd(bankBest.r.totalCost.typical)}).
              </p>
            )}
            {best.categoryId === 'crypto_routes' && (
              <button
                onClick={() => document.getElementById('mm-sandwich')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                style={{ marginTop: 12, padding: 0, background: 'none', border: 'none', color: 'var(--mm-coin)', fontSize: 14, fontWeight: 650 }}
              >
                See how the stablecoin route works ↓
              </button>
            )}
          </section>
        )}

        {/* ── Ranking by type ──────────────────────────────── */}
        {byType.length > 1 && (
          <section aria-label="Ranking by type of service">
            <SectionTitle>How each type ranks</SectionTitle>
            <p style={{ fontSize: 13, color: 'var(--mm-muted)', margin: '-4px 0 12px', lineHeight: 1.45 }}>
              The cheapest option of each type, for sending {usd(amount, 0)}. Tap one to see all its options.
            </p>
            <ol style={{ margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {byType.map((t, i) => {
                const meta = typeMeta(t.categoryId);
                const cost = t.best.totalCost.typical;
                const diff = cost - byType[0].best.totalCost.typical;
                const first = i === 0;
                return (
                  <li key={t.categoryId} style={{ listStyle: 'none' }}>
                    <button
                      onClick={() => {
                        setTypeFilter(t.categoryId);
                        setShowAll(false);
                        document.getElementById('mm-options')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      style={{
                        width: '100%', textAlign: 'left', display: 'grid', gridTemplateColumns: '36px 1fr auto', gap: 12, alignItems: 'center',
                        padding: '12px 14px', borderRadius: 12, color: 'var(--mm-text)',
                        borderTop: `1px solid ${first ? 'var(--mm-good-line)' : 'var(--mm-line)'}`,
                        borderRight: `1px solid ${first ? 'var(--mm-good-line)' : 'var(--mm-line)'}`,
                        borderBottom: `1px solid ${first ? 'var(--mm-good-line)' : 'var(--mm-line)'}`,
                        borderLeft: `4px solid ${meta.color}`,
                        background: first ? 'var(--mm-good-soft)' : 'var(--mm-card)',
                      }}
                    >
                      <span aria-label={`Rank ${i + 1}`} style={{
                        width: 36, height: 36, borderRadius: 999, display: 'grid', placeItems: 'center',
                        fontSize: 16, fontWeight: 800,
                        background: first ? 'var(--mm-good)' : 'var(--mm-card-2)',
                        color: first ? 'var(--mm-on-accent)' : 'var(--mm-muted)',
                      }}>
                        {i + 1}
                      </span>
                      <span style={{ minWidth: 0 }}>
                        <span style={{ display: 'block', fontSize: 15, fontWeight: 650 }}>{meta.name}</span>
                        <span style={{ display: 'block', fontSize: 12, color: 'var(--mm-muted)', marginTop: 2 }}>
                          {displayName(t.best, t.categoryId, feeToggles)} · {t.count} option{t.count !== 1 ? 's' : ''}
                        </span>
                      </span>
                      <span style={{ textAlign: 'right' }}>
                        <span style={{ display: 'block', fontSize: 17, fontWeight: 750, color: cost < 0 ? 'var(--mm-good)' : 'var(--mm-text)', fontVariantNumeric: 'tabular-nums' }}>{feeText(cost)}</span>
                        <span style={{ display: 'block', fontSize: 12, marginTop: 2, fontWeight: 600, color: first ? 'var(--mm-good)' : 'var(--mm-faint)', whiteSpace: 'nowrap' }}>
                          {first ? 'Cheapest' : `+${usd(diff)} more`}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {/* ── Stablecoin sandwich (research focus) ─────────── */}
        <section id="mm-sandwich" aria-label="How the stablecoin route works" style={{ borderRadius: 18, border: '1px solid var(--mm-coin-line)', background: 'linear-gradient(180deg, var(--mm-coin-soft) 0%, transparent 70%)', padding: 16, scrollMarginTop: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--mm-coin)' }}>The stablecoin sandwich</div>
          <h2 style={{ fontSize: 20, fontWeight: 700, margin: '6px 0 0', letterSpacing: '-0.01em' }}>How sending with a stablecoin works</h2>
          <p style={{ fontSize: 14, color: 'var(--mm-muted)', lineHeight: 1.5, margin: '6px 0 14px' }}>
            Dollars are swapped for a stablecoin (a digital dollar), sent over a blockchain, then swapped for {corridor.currencyCode}.
            The two exchanges are the bread, the blockchain is the filling, and each layer has its own cost.
          </p>
          {coinBest ? (
            <>
              <Sandwich r={coinBest.r} amount={amount} gets={getsText(coinBest.r)} currencyCode={corridor.currencyCode} toggles={feeToggles} />
              <div style={{ marginTop: 14, padding: '12px 14px', borderRadius: 12, background: 'var(--mm-card)', border: '1px solid var(--mm-line)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
                  <span style={{ fontSize: 14, fontWeight: 650 }}>Whole sandwich: {displayName(coinBest.r, 'crypto_routes', feeToggles)}</span>
                  <span style={{ fontSize: 18, fontWeight: 750, color: 'var(--mm-coin)', fontVariantNumeric: 'tabular-nums' }}>{feeText(coinBest.r.totalCost.typical)}</span>
                </div>
                {[transferBest, bankBest].filter((x): x is NonNullable<typeof x> => !!x).map((x) => {
                  const diff = x.r.totalCost.typical - coinBest.r.totalCost.typical;
                  return (
                    <div key={x.categoryId} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 8, fontSize: 13, color: 'var(--mm-muted)' }}>
                      <span>vs. best {typeMeta(x.categoryId).name.toLowerCase()} ({providerName(x.r.methodName)}, {feeText(x.r.totalCost.typical)})</span>
                      <span style={{ fontWeight: 650, whiteSpace: 'nowrap', color: diff > 0 ? 'var(--mm-good)' : diff < 0 ? 'var(--mm-bad)' : 'var(--mm-muted)', fontVariantNumeric: 'tabular-nums' }}>
                        {Math.abs(diff) < 0.005 ? 'same' : diff > 0 ? `${usd(diff)} cheaper` : `${usd(diff)} more`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <p style={{ fontSize: 14, lineHeight: 1.5, margin: 0, padding: '12px 14px', borderRadius: 12, background: 'var(--mm-card)', border: '1px solid var(--mm-line)' }}>
              No exchange here sells stablecoins for {corridor.currencyCode} yet, so this route only works if your recipient keeps the stablecoins.
            </p>
          )}
          <div style={{ marginTop: 10 }}>
            <Switch
              checked={!feeToggles.sendingInUSD}
              onChange={(v) => onFeeTogglesChange({ ...feeToggles, sendingInUSD: !v })}
              label="I already hold stablecoins"
              hint="Removes the top slice: no need to buy them."
            />
            <Switch
              checked={!feeToggles.receivingInUSD}
              onChange={(v) => onFeeTogglesChange({ ...feeToggles, receivingInUSD: !v })}
              label="My recipient keeps stablecoins"
              hint="Removes the bottom slice: no need to sell them."
            />
            {cryptoOnly && (
              <p style={{ fontSize: 12, color: 'var(--mm-warn)', margin: '2px 0 0' }}>Only stablecoin routes are compared below while either switch is on.</p>
            )}
          </div>
        </section>

        {/* ── All options ──────────────────────────────────── */}
        <section id="mm-options" aria-label="All options" style={{ scrollMarginTop: 12 }}>
          <SectionTitle
            aside={
              <button
                onClick={() => setFiltersOpen(true)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 36, padding: '0 12px', borderRadius: 999, border: '1px solid var(--mm-line)', background: activeFilterCount ? 'var(--mm-accent-soft)' : 'var(--mm-card)', color: 'var(--mm-text)', fontSize: 13, fontWeight: 600 }}
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M2 4h12M4 8h8M6 12h4" /></svg>
                Filters{activeFilterCount ? ` · ${activeFilterCount}` : ''}
              </button>
            }
          >
            All options
          </SectionTitle>
          <p style={{ fontSize: 13, color: 'var(--mm-muted)', margin: '-4px 0 12px', lineHeight: 1.45 }}>
            Fee = everything you lose compared with the mid-market rate: transfer fees plus any exchange-rate markup. Tap an option for the breakdown.
          </p>

          <div className="mm-hscroll" style={{ display: 'flex', gap: 6, overflowX: 'auto', margin: '0 -16px', padding: '0 16px 4px' }}>
            <Pill active={typeFilter === null} onClick={() => { setTypeFilter(null); setShowAll(false); }}>All · {available.length}</Pill>
            {byType.map((t) => (
              <Pill key={t.categoryId} active={typeFilter === t.categoryId} color={typeMeta(t.categoryId).color} onClick={() => { setTypeFilter(t.categoryId); setShowAll(false); }}>
                {typeMeta(t.categoryId).plural}
              </Pill>
            ))}
          </div>

          <div role="radiogroup" aria-label="Sort" style={{ display: 'flex', gap: 4, marginTop: 10, padding: 3, borderRadius: 10, background: 'var(--mm-card-2)', border: '1px solid var(--mm-line)' }}>
            {([['cost', 'Cheapest first'], ['speed', 'Fastest first']] as const).map(([id, label]) => (
              <button
                key={id}
                role="radio"
                aria-checked={sortBy === id}
                onClick={() => setSortBy(id)}
                style={{ flex: 1, minHeight: 34, borderRadius: 8, border: 'none', background: sortBy === id ? 'var(--mm-card)' : 'transparent', color: sortBy === id ? 'var(--mm-text)' : 'var(--mm-muted)', fontSize: 13, fontWeight: 600, boxShadow: sortBy === id ? '0 1px 2px rgba(0,0,0,0.2)' : 'none' }}
              >
                {label}
              </button>
            ))}
          </div>

          {listed.length === 0 ? (
            <div style={{ padding: '24px 0', textAlign: 'center', fontSize: 14, color: 'var(--mm-muted)' }}>
              No options match these filters.{' '}
              <button onClick={() => { resetFilters(); setTypeFilter(null); onFeeTogglesChange({ sendingInUSD: true, receivingInUSD: true }); }} style={{ background: 'none', border: 'none', color: 'var(--mm-accent)', fontWeight: 600, fontSize: 14 }}>Clear filters</button>
            </div>
          ) : (
            <ul style={{ margin: '6px 0 0', padding: 0 }}>
              {visible.map(({ r, categoryId }, i) => (
                <OptionRow
                  key={r.methodId}
                  r={r}
                  categoryId={categoryId}
                  rank={i + 1}
                  isBest={best?.r.methodId === r.methodId}
                  amount={amount}
                  midMarketRate={midMarketRate}
                  currencyCode={corridor.currencyCode}
                  toggles={feeToggles}
                  open={openId === r.methodId}
                  onToggle={() => setOpenId((id) => (id === r.methodId ? null : r.methodId))}
                />
              ))}
            </ul>
          )}

          {listed.length > MAX_COLLAPSED_ROWS && (
            <button
              onClick={() => setShowAll((v) => !v)}
              style={{ width: '100%', marginTop: 12, minHeight: 44, borderRadius: 12, border: '1px solid var(--mm-line)', background: 'var(--mm-card)', color: 'var(--mm-text)', fontSize: 14, fontWeight: 600 }}
            >
              {showAll ? 'Show fewer' : `Show all ${listed.length} options`}
            </button>
          )}

          {unavailable.length > 0 && (
            <details style={{ marginTop: 14 }}>
              <summary style={{ fontSize: 13, color: 'var(--mm-muted)', cursor: 'pointer', padding: '6px 0' }}>
                {unavailable.length} route{unavailable.length !== 1 ? 's' : ''} not available for {country}
              </summary>
              <ul style={{ margin: 0, padding: 0 }}>
                {unavailable.map(({ r, categoryId }) => (
                  <OptionRow
                    key={r.methodId}
                    r={r}
                    categoryId={categoryId}
                    rank={0}
                    isBest={false}
                    amount={amount}
                    midMarketRate={midMarketRate}
                    currencyCode={corridor.currencyCode}
                    toggles={feeToggles}
                    open={openId === r.methodId}
                    onToggle={() => setOpenId((id) => (id === r.methodId ? null : r.methodId))}
                  />
                ))}
              </ul>
            </details>
          )}
        </section>

        {/* ── About the data ──────────────────────────────── */}
        <footer style={{ fontSize: 12, lineHeight: 1.55, color: 'var(--mm-faint)', borderTop: '1px solid var(--mm-line)', paddingTop: 16 }}>
          <p style={{ margin: 0 }}>
            Money transfer service prices are real quotes from Wise and Western Union{quotesTs ? ` (updated ${quotesTs})` : ''}.
            Stablecoin prices come from exchange order books{cryptoTs ? ` (updated ${cryptoTs})` : ''}.
            Bank and payment-app fees are modelled from published fee schedules.
          </p>
          <p style={{ margin: '8px 0 0' }}>
            <Link href="/data" style={{ color: 'var(--mm-accent)', fontWeight: 600 }}>See everything Money Map tracks and how fresh it is →</Link>
          </p>
          <p style={{ margin: '8px 0 0' }}>
            An educational tool from the MIT Digital Currency Initiative, not financial advice. Check the final price with the provider before you send.
          </p>
        </footer>
      </main>

      {/* ── Country picker ──────────────────────────────── */}
      <Sheet open={countryOpen} onClose={() => setCountryOpen(false)} title="Send to">
        <p style={{ fontSize: 13, color: 'var(--mm-muted)', margin: '0 0 8px' }}>Cheapest total cost to send {usd(amount, 0)} from the US.</p>
        <ul style={{ margin: 0, padding: 0 }}>
          {corridors.map((c, idx) => {
            const cBest = corridorBestCosts[idx];
            const active = idx === selectedIdx;
            return (
              <li key={`${c.from}-${c.to}`} style={{ listStyle: 'none' }}>
                <button
                  onClick={() => { onSelectCorridor(idx); setCountryOpen(false); }}
                  aria-current={active}
                  style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 10px', margin: '2px 0', borderRadius: 12, border: active ? '1px solid var(--mm-accent)' : '1px solid transparent', background: active ? 'var(--mm-accent-soft)' : 'transparent', color: 'var(--mm-text)', textAlign: 'left' }}
                >
                  <Flag code={c.to} size={24} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 15, fontWeight: 600 }}>{c.label.replace('US → ', '')}</span>
                    <span style={{ display: 'block', fontSize: 12, color: 'var(--mm-muted)' }}>{c.currencyCode} · {c.subtitle}</span>
                  </span>
                  {cBest !== null && (
                    <span style={{ textAlign: 'right' }}>
                      <span style={{ display: 'block', fontSize: 15, fontWeight: 700, color: 'var(--mm-good)', fontVariantNumeric: 'tabular-nums' }}>{feeText(cBest)}</span>
                      <span style={{ display: 'block', fontSize: 11, color: 'var(--mm-faint)' }}>{cBest < 0 ? 'they gain' : 'best fee'}</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </Sheet>

      {/* ── Filters ─────────────────────────────────────── */}
      <Sheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filters"
        footer={
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={resetFilters} style={{ flex: 1, minHeight: 46, borderRadius: 12, border: '1px solid var(--mm-line)', background: 'var(--mm-card)', color: 'var(--mm-text)', fontSize: 15, fontWeight: 600 }}>Reset</button>
            <button onClick={() => setFiltersOpen(false)} style={{ flex: 2, minHeight: 46, borderRadius: 12, border: 'none', background: 'var(--mm-accent)', color: 'var(--mm-on-accent)', fontSize: 15, fontWeight: 700 }}>
              Show {available.length} option{available.length !== 1 ? 's' : ''}
            </button>
          </div>
        }
      >
        {availableSendMethods.length > 0 && (
          <fieldset style={{ border: 'none', padding: 0, margin: '0 0 18px' }}>
            <legend style={{ fontSize: 14, fontWeight: 650, color: 'var(--mm-text)', marginBottom: 8 }}>How you pay</legend>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {SEND_CONFIGS.filter((c) => availableSendMethods.includes(c.cat)).map((c) => (
                <Pill key={c.cat} active={sendFilter.includes(c.cat)} onClick={() => onSendFilterChange(toggleIn(sendFilter, c.cat))}>{c.label}</Pill>
              ))}
            </div>
          </fieldset>
        )}
        {availableReceiveMethods.length > 0 && (
          <fieldset style={{ border: 'none', padding: 0, margin: '0 0 18px' }}>
            <legend style={{ fontSize: 14, fontWeight: 650, color: 'var(--mm-text)', marginBottom: 8 }}>How they receive it</legend>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {RECEIVE_CONFIGS.filter((c) => availableReceiveMethods.includes(c.cat)).map((c) => (
                <Pill key={c.cat} active={receiveFilter.includes(c.cat)} onClick={() => onReceiveFilterChange(toggleIn(receiveFilter, c.cat))}>{c.label}</Pill>
              ))}
            </div>
            <p style={{ fontSize: 12, color: 'var(--mm-faint)', margin: '8px 0 0' }}>Banks and payment apps don&apos;t list these details, so they stay in the list.</p>
          </fieldset>
        )}
        <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
          <legend style={{ fontSize: 14, fontWeight: 650, color: 'var(--mm-text)', marginBottom: 8 }}>How fast it must arrive</legend>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {SPEED_TIERS.map((t) => (
              <Pill key={t.tier} active={speedFilter === t.tier} onClick={() => onSpeedFilterChange(t.tier)}>{t.tier === 3 ? 'Any time' : t.label}</Pill>
            ))}
          </div>
        </fieldset>
      </Sheet>
    </div>
  );
}
