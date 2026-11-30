'use client';

import { useState } from 'react';
import { ComputedCost, FeeCategory, FeeToggles, ProviderFlow } from '@/types';
import { formatCurrency, formatEasternDateTime, formatFxConversionPoint, formatLocalAmount } from '@/utils/formatters';
import FeeBreakdown from './FeeBreakdown';
import { CategoryResult, ProviderFlowLine } from './MethodTable';

// ─── Constants ────────────────────────────────────────────────────────────────

const CATEGORY_COLOR: Record<string, string> = {
  traditional_methods: 'var(--accent-red-02)',
  digital_wallets:     'var(--accent-yellow-01)',
  remittance_services: 'var(--accent-teal-03)',
  crypto_routes:       'var(--accent-green-08)',
};

const CATEGORY_LABEL: Record<string, string> = {
  traditional_methods: 'Traditional',
  digital_wallets:     'Digital Wallet',
  remittance_services: 'Remittance',
  crypto_routes:       'Crypto',
};

const FEE_COLORS: Record<FeeCategory, string> = {
  flat:    'var(--accent-teal-01)',
  fx:      'var(--accent-amber-06)',
  onramp:  'var(--accent-blue-15)',
  offramp: 'var(--accent-blue-13)',
  network: 'var(--accent-teal-12)',
};

function speedColor(speed: string): string {
  const s = speed.toLowerCase();
  if (s.includes('instant') || s.includes('minute')) return 'var(--accent-green-08)';
  if (s.includes('same day')) return 'var(--accent-green-04)';
  if (s.includes('hour')) return 'var(--accent-amber-02)';
  if (s.includes('1') && (s.includes('day') || s.includes('-2'))) return 'var(--accent-amber-01)';
  if (s.includes('3') || s.includes('4') || s.includes('5')) return 'var(--text-06)';
  return 'var(--text-19)';
}

/** Extract readable provider name from raw method name */
export function providerName(name: string): string {
  return (name.split('·')[0].split('(')[0]).trim();
}

/**
 * A two-leg route label ("ACH → Bank", "Debit → Cash") as a flow, so
 * remittance cards get the same colour-coded line as crypto routes: how the
 * sender pays, then how the recipient gets it.
 */
export function routeAsFlow(route: string | null): ProviderFlow | null {
  const legs = route?.split('→').map((s) => s.trim()).filter(Boolean) ?? [];
  return legs.length === 2 ? { onRamp: legs[0], settlement: legs[1] } : null;
}

/** Short route label — e.g. "Debit → Bank", "CARD", "ACH → Bank" */
export function routeLabel(name: string): string | null {
  if (name.includes('·')) {
    const rest = name.split('·').slice(1).join('·').trim();
    return rest || null;
  }
  const m = name.match(/\((.+)\)$/);
  return m ? m[1] : null;
}

function formatRateTimestamp(timestamp: string | null): string {
  if (!timestamp) return 'timestamp unavailable';
  return formatEasternDateTime(timestamp);
}

// ─── Cost Spectrum ─────────────────────────────────────────────────────────────

export interface SpectrumMethod {
  methodId: string;
  methodName: string;
  categoryId: string;
  cost: number;
}

const TRACK_GRADIENT = 'linear-gradient(to right, var(--accent-green-08) 0%, var(--accent-green-04) 18%, var(--accent-green-05) 36%, var(--accent-amber-02) 52%, var(--accent-amber-05) 72%, var(--accent-red-06) 100%)';

/**
 * Dots that share a price point stack vertically; a big cluster (a dozen WU
 * variants at the same cost) would tower over the surrounding layout. Show at
 * most this many per cluster — the count badge still reports the full group.
 */
const MAX_STACKED_DOTS = 3;

function visibleDots<T extends { methodId: string }>(
  grp: T[],
  cheapestId: string | null,
  mostExpensiveId: string | undefined,
  hoveredId: string | null,
): T[] {
  if (grp.length <= MAX_STACKED_DOTS) return grp;
  // Keep the dots that carry meaning (cheapest / priciest / hovered) visible.
  const rank = (m: T) =>
    m.methodId === cheapestId || m.methodId === mostExpensiveId ? 0 : m.methodId === hoveredId ? 1 : 2;
  return [...grp].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_STACKED_DOTS);
}

export function CostSpectrum({
  methods,
  cheapestId,
  hoveredId,
  onHover,
  onSelect,
}: {
  methods: SpectrumMethod[];
  cheapestId: string | null;
  hoveredId: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
}) {
  if (methods.length === 0) return null;

  const costs = methods.map(m => m.cost);
  const minCost = Math.min(...costs);
  const maxCost = Math.max(...costs);
  const range   = maxCost - minCost || 1;
  const savings = maxCost - minCost;

  // Sort ascending and group overlapping dots (within 3% of track width)
  const placed: Array<{ pct: number; methods: SpectrumMethod[] }> = [];
  for (const m of [...methods].sort((a, b) => a.cost - b.cost)) {
    const pct = ((m.cost - minCost) / range) * 100;
    const group = placed.find(p => Math.abs(p.pct - pct) < 3);
    if (group) group.methods.push(m);
    else placed.push({ pct, methods: [m] });
  }

  const cheapestMethod = methods.find(m => m.methodId === cheapestId);
  const mostExpensiveMethod = [...methods].sort((a, b) => b.cost - a.cost)[0];
  const hoveredMethod = hoveredId ? methods.find(m => m.methodId === hoveredId) : null;

  const toPct = (cost: number) => Math.min(96, Math.max(2, ((cost - minCost) / range) * 100));
  const hovPct = hoveredMethod ? toPct(hoveredMethod.cost) : 0;

  return (
    <div style={{ padding: '8px 16px 10px', background: 'var(--border-63)', borderBottom: '1px solid var(--border-37)', flexShrink: 0 }}>

      {/* ── Single header row: title · cheapest · priciest · legend ── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 7, flexWrap: 'nowrap' }}>

        {/* Title + count */}
        <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--accent-blue-16)', flexShrink: 0 }}>
          Cost Spectrum
        </span>
        <span style={{ fontSize: 9, color: 'var(--text-25)', flexShrink: 0 }}>
          {methods.length} methods
          <span style={{ color: 'var(--accent-amber-03)', margin: '0 4px' }}>·</span>
          <span style={{ color: 'var(--accent-amber-04)' }}>save up to {formatCurrency(savings)}</span>
        </span>

        <div style={{ flex: 1 }} />

        {/* CHEAPEST pill */}
        {cheapestMethod && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '3px 8px', borderRadius: 5, background: 'var(--tint-a13)', border: '1px solid var(--tint-a05)', flexShrink: 0 }}>
            <span style={{ fontSize: 8, fontWeight: 800, color: 'var(--accent-green-08)', letterSpacing: '0.06em', whiteSpace: 'nowrap' }}>★ CHEAPEST</span>
            <span style={{ width: 1, height: 10, background: 'var(--tint-a07)', flexShrink: 0 }} />
            <span style={{ fontSize: 8, color: 'var(--accent-green-14)', whiteSpace: 'nowrap' }}>{providerName(cheapestMethod.methodName)}</span>
            <span style={{ fontSize: 9, fontWeight: 700, color: 'var(--accent-green-08)', fontFamily: 'ui-monospace, monospace', whiteSpace: 'nowrap' }}>{formatCurrency(cheapestMethod.cost)}</span>
          </div>
        )}

        {/* PRICIEST pill */}
        {mostExpensiveMethod && mostExpensiveMethod.methodId !== cheapestId && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '3px 8px', borderRadius: 5, background: 'var(--tint-a15)', border: '1px solid var(--tint-a06)', flexShrink: 0 }}>
            <span style={{ fontSize: 9, fontWeight: 700, color: 'var(--accent-red-06)', fontFamily: 'ui-monospace, monospace', whiteSpace: 'nowrap' }}>{formatCurrency(mostExpensiveMethod.cost)}</span>
            <span style={{ width: 1, height: 10, background: 'var(--tint-a08)', flexShrink: 0 }} />
            <span style={{ fontSize: 8, fontWeight: 700, color: 'var(--accent-red-08)', letterSpacing: '0.06em', whiteSpace: 'nowrap' }}>PRICIEST</span>
          </div>
        )}

        {/* Divider */}
        <span style={{ width: 1, height: 16, background: 'var(--border-28)', flexShrink: 0 }} />

        {/* Category legend pills */}
        {Object.entries(CATEGORY_COLOR).map(([id, color]) => (
          <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '3px 8px', borderRadius: 5, background: color + '14', border: `1px solid ${color}35`, flexShrink: 0 }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: color, display: 'inline-block', flexShrink: 0, boxShadow: `0 0 6px ${color}cc` }} />
            <span style={{ fontSize: 9, fontWeight: 600, color: color + 'cc', letterSpacing: '0.03em' }}>{CATEGORY_LABEL[id]}</span>
          </div>
        ))}
      </div>

      {/* ── Gradient bar ─────────────────────────────────────────── */}
      <div style={{ position: 'relative' }}>

        {/* Hover tooltip — floats above bar, shown for ALL dots */}
        {hoveredMethod && (() => {
          const isCheap  = hoveredMethod.methodId === cheapestId;
          const isPricey = hoveredMethod.methodId === mostExpensiveMethod?.methodId;
          const catColor = CATEGORY_COLOR[hoveredMethod.categoryId] ?? 'var(--text-19)';
          // Anchor: left-edge → flush left; right-edge → flush right; else centred
          const transform = hovPct > 85 ? 'translateX(-100%)' : hovPct < 12 ? 'translateX(0%)' : 'translateX(-50%)';
          return (
            <div style={{
              position: 'absolute',
              left: `${Math.min(97, Math.max(1, hovPct))}%`,
              transform,
              bottom: 'calc(100% + 6px)',
              display: 'flex', alignItems: 'center', gap: 5,
              background: 'var(--surfacea-a03)',
              border: `1px solid ${isCheap ? 'var(--tint-a03)' : isPricey ? 'var(--tint-a04)' : 'var(--veil-a01)'}`,
              borderRadius: 5, padding: '3px 9px',
              boxShadow: '0 3px 12px var(--shadow-a01)',
              pointerEvents: 'none', zIndex: 50, whiteSpace: 'nowrap',
            }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: catColor, flexShrink: 0, boxShadow: `0 0 5px ${catColor}aa` }} />
              <span style={{ fontSize: 8.5, color: 'var(--text-07)' }}>{providerName(hoveredMethod.methodName)}</span>
              <span style={{ fontSize: 9.5, fontWeight: 700, color: 'var(--text-02)', fontFamily: 'ui-monospace, monospace' }}>{formatCurrency(hoveredMethod.cost)}</span>
              {isCheap  && <span style={{ fontSize: 7.5, fontWeight: 800, color: 'var(--accent-green-08)', letterSpacing: '0.06em' }}>★ CHEAPEST</span>}
              {isPricey && <span style={{ fontSize: 7.5, fontWeight: 800, color: 'var(--accent-red-06)', letterSpacing: '0.06em' }}>PRICIEST</span>}
            </div>
          );
        })()}

        {/* Bloom glow */}
        <div style={{
          position: 'absolute', inset: '-3px -2px',
          background: TRACK_GRADIENT, borderRadius: 14,
          filter: 'blur(9px)', opacity: 0.18, pointerEvents: 'none',
        }} />

        {/* Bar itself */}
        <div style={{
          position: 'relative', height: 36, borderRadius: 10,
          background: TRACK_GRADIENT, overflow: 'visible',
          boxShadow: '0 2px 14px var(--shadow-a02), inset 0 1px 0 var(--highlight-a04), inset 0 -1px 0 var(--shadow-a05)',
        }}>
          {/* Depth vignette */}
          <div style={{
            position: 'absolute', inset: 0, borderRadius: 10, pointerEvents: 'none',
            background: 'linear-gradient(to bottom, var(--shadow-a08) 0%, transparent 35%, transparent 65%, var(--shadow-a07) 100%)',
          }} />

          {/* Zone dividers — subtle vertical tick lines at 1/3 and 2/3 */}
          {[33, 66].map(p => (
            <div key={p} style={{
              position: 'absolute', left: `${p}%`, top: '15%', bottom: '15%',
              width: 1, background: 'var(--shadow-a06)', pointerEvents: 'none',
            }} />
          ))}

          {/* Dots */}
          {placed.map(({ pct, methods: grp }) => {
            const isHovered  = grp.some(m => m.methodId === hoveredId);
            const isCheapest = grp.some(m => m.methodId === cheapestId);
            const isMostExp  = grp.some(m => m.methodId === mostExpensiveMethod?.methodId);
            const clampedPct = Math.min(97, Math.max(1.5, pct));

            return (
              <div
                key={`dot-${pct}`}
                style={{
                  position: 'absolute',
                  left: `${clampedPct}%`,
                  top: '50%',
                  transform: 'translate(-50%, -50%)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 2,
                  zIndex: isHovered ? 20 : isCheapest || isMostExp ? 10 : 3,
                }}
              >
                {visibleDots(grp, cheapestId, mostExpensiveMethod?.methodId, hoveredId).map((m) => {
                  const isThis    = m.methodId === hoveredId;
                  const isLow     = m.methodId === cheapestId;
                  const isExp     = m.methodId === mostExpensiveMethod?.methodId;
                  const catColor  = CATEGORY_COLOR[m.categoryId] ?? 'var(--text-19)';
                  const size      = isLow ? 18 : isExp ? 16 : isThis ? 15 : 11;

                  return (
                    <div
                      key={m.methodId}
                      onMouseEnter={() => onHover(m.methodId)}
                      onMouseLeave={() => onHover(null)}
                      onClick={() => onSelect(m.methodId)}
                      title={`${providerName(m.methodName)} — ${formatCurrency(m.cost)}`}
                      style={{
                        width: size, height: size, borderRadius: '50%',
                        // Filled with category color — instantly readable
                        background: catColor,
                        border: `2px solid var(--highlight-a02)`,
                        boxShadow: isLow
                          ? `0 0 0 3px var(--tint-a03), 0 0 10px ${catColor}bb, 0 2px 8px var(--shadow-a01)`
                          : isExp
                            ? `0 0 0 2.5px var(--tint-a04), 0 0 8px ${catColor}99, 0 2px 6px var(--shadow-a02)`
                            : isThis
                              ? `0 0 0 2px var(--highlight-a03), 0 0 8px ${catColor}aa, 0 2px 6px var(--shadow-a03)`
                              : `0 0 5px ${catColor}55, 0 1px 4px var(--shadow-a01), 0 0 0 1px var(--shadow-a04)`,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                        flexShrink: 0,
                      }}
                    />
                  );
                })}

                {/* Count badge */}
                {grp.length > 1 && (
                  <div style={{
                    position: 'absolute', top: -7, right: -7,
                    width: 13, height: 13, borderRadius: '50%',
                    background: 'var(--border-54)', border: '1px solid var(--highlight-a01)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 7.5, fontWeight: 800, color: 'var(--platea-a01)',
                    lineHeight: 1, zIndex: 5,
                  }}>
                    {grp.length}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* ── Zone labels below bar ──────────────────────────────── */}
        <div style={{ display: 'flex', marginTop: 4, padding: '0 1%' }}>
          <div style={{ flex: '0 0 33%', fontSize: 7.5, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--accent-green-15)' }}>
            ← Best value
          </div>
          <div style={{ flex: '0 0 34%', fontSize: 7.5, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--accent-amber-03)', textAlign: 'center' }}>
            Mid Range
          </div>
          <div style={{ flex: '0 0 33%', fontSize: 7.5, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--accent-red-07)', textAlign: 'right' }}>
            Expensive →
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Method Card ────────────────────────────────────────────────────────────────

function MethodCard({
  result,
  categoryId,
  isLowest,
  isHovered,
  amount,
  midMarketRate,
  currencyCode,
  toggles,
  isExpanded,
  onToggle,
  onHover,
}: {
  result: ComputedCost;
  categoryId: string;
  isLowest: boolean;
  isHovered: boolean;
  amount: number;
  midMarketRate: number | null;
  currencyCode: string;
  toggles?: FeeToggles;
  isExpanded: boolean;
  onToggle: () => void;
  onHover: (id: string | null) => void;
}) {
  const catColor = CATEGORY_COLOR[categoryId] ?? 'var(--text-19)';
  const cost = result.totalCost.typical;
  const costPct = amount > 0 ? (cost / amount) * 100 : 0;
  const feeItems = result.feeBreakdown.filter(b => b.typicalCost > 0);
  const feeTotal = feeItems.reduce((s, b) => s + b.typicalCost, 0);
  const rateGain = -result.feeBreakdown.filter(b => b.typicalCost < 0).reduce((s, b) => s + b.typicalCost, 0);

  const fxCost = result.feeBreakdown
    .filter(b => b.feeCategory === 'fx')
    .reduce((s, b) => s + b.typicalCost, 0);
  const fxSpreadPct = amount > 0 ? (fxCost / amount) * 100 : 0;
  const localTypical = result.receiveAmountLocal ?? (midMarketRate ? result.netReceived.typical * midMarketRate : null);
  const providerRate = midMarketRate && amount > 0 ? midMarketRate * (1 - fxCost / amount) : null;
  const hasFx = Math.abs(fxSpreadPct) >= 0.01;
  const fxBenefit = fxSpreadPct < 0;

  const costColor = costPct > 8 ? 'var(--accent-red-06)' : costPct > 3 ? 'var(--accent-amber-02)' : 'var(--accent-green-04)';

  const route = routeLabel(result.methodName);
  const flow = result.providerFlow ?? routeAsFlow(route);
  const fxPoint = result.fxConversionPoint && result.fxConversionPoint !== 'N/A (domestic)'
    ? result.fxConversionPoint : null;

  const spColor = speedColor(result.speed);

  return (
    <div
      id={`method-card-${result.methodId}`}
      style={{
        display: 'flex',
        flexDirection: 'column',
        background: isExpanded ? 'var(--surface-04)' : isHovered ? 'var(--surface-05)' : 'var(--border-53)',
        border: `1px solid ${isExpanded ? catColor + '55' : isHovered ? 'var(--border-22)' : 'var(--border-35)'}`,
        borderLeft: `3px solid ${catColor}`,
        borderRadius: 6,
        cursor: 'pointer',
        transition: 'background 0.12s ease, border-color 0.12s ease, box-shadow 0.12s ease',
        overflow: 'hidden',
        boxShadow: isExpanded ? `0 0 0 1px ${catColor}30, 0 4px 20px ${catColor}15` : 'none',
      }}
      onMouseEnter={() => onHover(result.methodId)}
      onMouseLeave={() => onHover(null)}
      onClick={onToggle}
    >
      {/* ── Card body ── */}
      <div style={{ padding: '7px 10px 7px' }}>

        {/* Row 1: Name + Speed */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 6, marginBottom: 2 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            {isLowest && (
              <div style={{ marginBottom: 2 }}>
                <span style={{
                  fontSize: 7, fontWeight: 700, letterSpacing: '0.08em',
                  padding: '1px 4px', borderRadius: 2,
                  background: 'var(--accentfill-green-07)', border: '1px solid var(--accent-green-08)', color: 'var(--accent-green-08)',
                }}>
                  ★ LOWEST
                </span>
              </div>
            )}
            <div style={{
              fontSize: 11, fontWeight: 700, color: 'var(--accent-blue-02)', lineHeight: 1.2,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              {providerName(result.methodName)}
            </div>
            {flow ? (
              <div style={{ marginTop: 2 }}>
                <ProviderFlowLine flow={flow} toggles={toggles} />
              </div>
            ) : route && (
              <div style={{ fontSize: 9, color: 'var(--border-06)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {route}
              </div>
            )}
          </div>

          {/* Speed */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
            <span style={{
              width: 5, height: 5, borderRadius: '50%',
              background: spColor, boxShadow: `0 0 3px ${spColor}80`,
              display: 'inline-block', flexShrink: 0,
            }} />
            <span style={{ fontSize: 8, color: 'var(--text-19)', whiteSpace: 'nowrap' }}>
              {result.speed}
            </span>
          </div>
        </div>

        {/* Divider */}
        <div style={{ height: 1, background: 'var(--border-35)', margin: '5px 0' }} />

        {/* Row 2: Cost hero + Received */}
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 6 }}>
          {result.isAvailable === false ? (
            <div style={{ padding: '4px 0', width: '100%' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent-amber-02)' }}>{result.unavailableTitle ?? 'Estimated rate unavailable'}</div>
              <div style={{ fontSize: 8, color: 'var(--text-21)', marginTop: 3 }}>{result.unavailableReason}</div>
            </div>
          ) : (
            <>
          {/* Cost */}
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
              <span style={{
                fontSize: 16, fontWeight: 800, color: costColor,
                fontFamily: 'ui-monospace, monospace', lineHeight: 1,
              }}>
                {formatCurrency(cost)}
              </span>
              <span style={{ fontSize: 9, color: 'var(--border-08)' }}>
                {costPct.toFixed(2)}%
              </span>
            </div>
            {result.totalCost.min !== result.totalCost.max && (
              <div style={{ fontSize: 7, color: 'var(--border-16)', marginTop: 1, fontFamily: 'ui-monospace, monospace' }}>
                {formatCurrency(result.totalCost.min)}–{formatCurrency(result.totalCost.max)}
              </div>
            )}
          </div>

          {/* Received */}
          <div style={{ textAlign: 'right' }}>
            {result.receiveCurrency === 'USD' ? (
              <>
                <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-02)' }}>
                  {formatCurrency(result.netReceived.typical)}
                </div>
                <div style={{ fontSize: 7, color: 'var(--accent-amber-08)', marginTop: 1 }}>USD received</div>
              </>
            ) : localTypical !== null ? (
              <>
                <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-02)' }}>
                  {formatLocalAmount(localTypical, currencyCode)}
                </div>
                {result.estimatedOffRampRate ? (
                  <div>
                    <div style={{ fontSize: 7, color: 'var(--border-10)', marginTop: 1 }}>
                      Estimated off-ramp rate · 1 {result.estimatedOffRampRate.base} = {result.estimatedOffRampRate.rate.toFixed(4)} {result.estimatedOffRampRate.quote}
                    </div>
                    <div style={{ fontSize: 7, color: 'var(--border-15)', marginTop: 1 }}>
                      {result.estimatedOffRampRate.source} · {formatRateTimestamp(result.estimatedOffRampRate.timestamp)}
                      {result.estimatedOffRampRate.isAnomaly ? ' · flagged anomalous' : ''}
                    </div>
                  </div>
                ) : providerRate && (
                  <div style={{ fontSize: 7, color: 'var(--border-10)', marginTop: 1 }}>
                    1 USD = {providerRate.toFixed(2)} {currencyCode}
                  </div>
                )}
                {hasFx ? (
                  <div style={{
                    fontSize: 7,
                    color: fxBenefit ? 'var(--accent-green-06)' : fxSpreadPct > 2 ? 'var(--accent-red-01)' : 'var(--accent-amber-02)',
                    marginTop: 1,
                  }}>
                    {fxBenefit ? '▲' : '▼'} {Math.abs(fxSpreadPct).toFixed(2)}% vs mid-mkt
                  </div>
                ) : (
                  <div style={{ fontSize: 7, color: 'var(--accent-green-06)', marginTop: 1 }}>≈ mid-mkt rate</div>
                )}
              </>
            ) : (
              <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-02)' }}>
                {formatCurrency(result.netReceived.typical)}
              </div>
            )}
          </div>
            </>
          )}
        </div>

        {/* Row 3: Fee composition bar. Widths are shares of the fees paid, so a
            route whose rate gain outweighs its fees (negative total) still gets
            a bar; the gain is labelled separately rather than drawn as a fee. */}
        {result.isAvailable !== false && (feeTotal > 0 || rateGain > 0) && (
          <div style={{ marginTop: 7 }}>
            <div style={{ fontSize: 7, color: 'var(--accentfill-blue-05)', marginBottom: 2 }}>
              {feeItems.map(b => b.label).join(' · ')}
              {rateGain > 0 && (
                <span style={{ color: 'var(--accent-green-04)', fontWeight: 700 }}>
                  {feeItems.length > 0 ? ' · ' : ''}+{formatCurrency(rateGain)} rate gain
                </span>
              )}
            </div>
            <div style={{ display: 'flex', height: 4, borderRadius: 3, overflow: 'hidden', gap: 1 }}>
              {feeItems.map((item, i) => {
                const pct = (item.typicalCost / feeTotal) * 100;
                if (pct < 1) return null;
                return (
                  <div
                    key={i}
                    title={`${item.label}: ${formatCurrency(item.typicalCost)}`}
                    style={{
                      width: `${pct}%`, minWidth: 4,
                      background: FEE_COLORS[item.feeCategory],
                      borderRadius: 2, opacity: 0.9,
                    }}
                  />
                );
              })}
            </div>
          </div>
        )}

        {/* Row 4: FX point */}
        {fxPoint && (
          <div style={{ marginTop: 4, fontSize: 7, color: 'var(--accentfill-blue-05)' }}>
            {formatFxConversionPoint(fxPoint)}
          </div>
        )}

        {/* Expand hint */}
        <div style={{ marginTop: 4, fontSize: 7, color: isExpanded ? 'var(--accent-blue-24)' : 'var(--border-31)', textAlign: 'right' }}>
          {isExpanded ? '▲ close' : '▼ fee breakdown'}
        </div>
      </div>

      {/* ── Expanded fee breakdown ── */}
      {isExpanded && (
        <div onClick={e => e.stopPropagation()} style={{ borderTop: '1px solid var(--border-35)' }}>
          <FeeBreakdown
            breakdown={result.feeBreakdown}
            totalCost={result.totalCost}
            fxConversionPoint={result.fxConversionPoint}
            amount={amount}
            compact
          />
        </div>
      )}
    </div>
  );
}

// ─── Main Component ────────────────────────────────────────────────────────────

interface MethodGridProps {
  categoryResults: CategoryResult[];
  amount: number;
  midMarketRate: number | null;
  currencyCode: string;
  toggles?: FeeToggles;
}

export default function MethodGrid({
  categoryResults,
  amount,
  midMarketRate,
  currencyCode,
  toggles,
}: MethodGridProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [hoveredId, setHoveredId]     = useState<string | null>(null);

  const toggle = (id: string) => setExpandedIds(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  // Dot click → expand card + smooth scroll to it
  const handleSpectrumSelect = (id: string) => {
    setExpandedIds(prev => new Set(prev).add(id));
    setTimeout(() => {
      const el = document.getElementById(`method-card-${id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 40);
  };

  // Flatten all results for the spectrum
  const allMethods: SpectrumMethod[] = categoryResults.flatMap(cat =>
    cat.results.filter(r => r.isAvailable !== false).map(r => ({
      methodId:   r.methodId,
      methodName: r.methodName,
      categoryId: cat.categoryId,
      cost:       r.totalCost.typical,
    }))
  );

  // Cheapest across all
  const cheapestId = allMethods.reduce<string | null>((best, m) => {
    if (!best) return m.methodId;
    const bestCost = allMethods.find(x => x.methodId === best)?.cost ?? Infinity;
    return m.cost < bestCost ? m.methodId : best;
  }, null);

  const hasResults = allMethods.length > 0;

  if (!hasResults) {
    return (
      <div className="flex items-center justify-center h-24 text-slate-600 text-xs">
        No methods available for this transfer route.
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Cost Spectrum */}
      <CostSpectrum
        methods={allMethods}
        cheapestId={cheapestId}
        hoveredId={hoveredId}
        onHover={setHoveredId}
        onSelect={handleSpectrumSelect}
      />

      {/* Card sections per category */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px 16px' }} className="custom-scrollbar">

        {/* ── Best Route per Category ─────────────────────────── */}
        {(() => {
          const bestPerCategory = categoryResults
            .map(c => ({
              categoryId: c.categoryId,
              categoryName: c.categoryName,
              result: c.results.find(r => r.isAvailable !== false),
            }))
            .filter((item): item is { categoryId: string; categoryName: string; result: ComputedCost } => !!item.result);
          if (bestPerCategory.length < 2) return null;
          return (
            <div style={{ marginBottom: 22 }}>
              <div style={{
                display: 'flex', alignItems: 'center', gap: 8,
                marginBottom: 10, paddingBottom: 6,
                borderBottom: '1px solid var(--tint-a10)',
              }}>
                <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--accent-blue-16)' }}>
                  Best Route per Category
                </span>
                <span style={{ fontSize: 9, color: 'var(--border-17)' }}>
                  · cheapest from each method type
                </span>
              </div>
              <div style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${bestPerCategory.length}, minmax(180px, 1fr))`,
                gap: 10,
                alignItems: 'start',
              }}>
                {bestPerCategory.map(({ categoryId: catId, result }) => (
                  <MethodCard
                    key={`best-${catId}`}
                    result={result}
                    categoryId={catId}
                    isLowest={result.methodId === cheapestId}
                    isHovered={result.methodId === hoveredId}
                    amount={amount}
                    midMarketRate={midMarketRate}
                    currencyCode={currencyCode}
                    toggles={toggles}
                    isExpanded={expandedIds.has(result.methodId)}
                    onToggle={() => toggle(result.methodId)}
                    onHover={setHoveredId}
                  />
                ))}
              </div>
            </div>
          );
        })()}

        {categoryResults.map(({ categoryId, categoryName, results }) => {
          if (results.length === 0) return null;
          const color = CATEGORY_COLOR[categoryId] ?? 'var(--text-19)';

          return (
            <div key={categoryId} style={{ marginBottom: 20 }}>
              {/* Category header */}
              <div style={{
                display: 'flex', alignItems: 'center', gap: 8,
                marginBottom: 10, paddingBottom: 6,
                borderBottom: `1px solid ${color}25`,
              }}>
                <span style={{
                  width: 8, height: 8, borderRadius: '50%',
                  background: color, boxShadow: `0 0 5px ${color}`,
                  display: 'inline-block', flexShrink: 0,
                }} />
                <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color }}>
                  {categoryName}
                </span>
                <span style={{ fontSize: 9, color: 'var(--border-17)' }}>
                  · {results.length} method{results.length !== 1 ? 's' : ''}
                </span>
              </div>

              {/* 3-column card grid */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 260px))',
                gap: 10,
                alignItems: 'start',
              }}>
                {results.map(result => (
                  <MethodCard
                    key={result.methodId}
                    result={result}
                    categoryId={categoryId}
                    isLowest={result.methodId === cheapestId}
                    isHovered={result.methodId === hoveredId}
                    amount={amount}
                    midMarketRate={midMarketRate}
                    currencyCode={currencyCode}
                    toggles={toggles}
                    isExpanded={expandedIds.has(result.methodId)}
                    onToggle={() => toggle(result.methodId)}
                    onHover={setHoveredId}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
