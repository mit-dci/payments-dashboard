'use client';

import { ComputedCost, CategoryInfo } from '@/types';
import { formatCurrency } from '@/utils/formatters';

interface SummaryCardsProps {
  categoryResults: {
    category: { category: string };
    info: CategoryInfo | undefined;
    results: ComputedCost[];
  }[];
  estimated?: boolean;
  amount?: number;
  vertical?: boolean;
  compact?: boolean;
  traditionalBestCost?: number | null;
  mapFocus?: boolean;
}

const STRIP_CATEGORIES: { id: string; label: string; color: string; desc: string }[] = [
  { id: 'traditional_methods', label: 'Traditional Banking', color: 'var(--accent-red-02)', desc: 'SWIFT wires · highest fees · universal coverage' },
  { id: 'remittance_services', label: 'Remittance Services', color: 'var(--accent-teal-03)', desc: 'Wise, WU · built for cross-border' },
  { id: 'crypto_routes',       label: 'Stablecoins',         color: 'var(--accent-green-08)', desc: 'USDC / USDT · blockchain settled' },
];

export default function SummaryCards({ categoryResults, estimated, amount, vertical, compact, traditionalBestCost, mapFocus }: SummaryCardsProps) {
  const summaries = STRIP_CATEGORIES.map((sc) => {
    const match = categoryResults.find((cr) => cr.category.category === sc.id);
    const best = match?.results.find((r) => r.isAvailable !== false) ?? null;
    return { id: sc.id, label: sc.label, color: sc.color, desc: sc.desc, best };
  });

  const lowestCost = summaries.reduce<number | null>((min, s) => {
    if (!s.best) return min;
    if (min === null) return s.best.totalCost.typical;
    return Math.min(min, s.best.totalCost.typical);
  }, null);

  // ── Vertical layout (Bloomberg sidebar) ────────────────────────────────────
  if (vertical) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: mapFocus ? 'auto' : '100%', overflow: 'hidden' }}>
        {/* Panel header */}
        <div style={{ flexShrink: 0, background: 'var(--surface-09)', borderBottom: '1px solid var(--surface-02)', padding: compact ? '4px 8px' : '6px 12px' }}>
          <span style={{ fontSize: compact ? 8 : 9, fontWeight: 700, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--text-22)' }}>
            Best Rates —
          </span>
        </div>

        {/* Cards */}
        <div style={{ flex: mapFocus ? undefined : 1, display: 'flex', flexDirection: 'column', overflowY: (mapFocus || compact) ? 'visible' : 'auto' }} className="custom-scrollbar">
          {summaries.map(({ id, label, color, desc, best }, i) => {
            const isLowest =
              best !== null && lowestCost !== null && best.totalCost.typical === lowestCost;
            const pct =
              best && amount && amount > 0
                ? ((best.totalCost.typical / amount) * 100).toFixed(2)
                : null;
            const isLast = i === summaries.length - 1;

            if (compact) {
              return (
                <div
                  key={id}
                  style={{
                    flexShrink: 0,
                    borderLeft: `2px solid ${color}`,
                    borderBottom: isLast ? 'none' : '1px solid var(--surface-02)',
                    background: isLowest ? 'var(--tint-a18)' : 'transparent',
                    padding: '5px 8px',
                  }}
                >
                  {/* Row 1: label + method + badge */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <span style={{ fontSize: 7.5, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color }}>{label}</span>
                      {best && <span style={{ fontSize: 7, color: 'var(--text-26)', marginLeft: 5 }}>· {best.methodName.split('·')[0].split('(')[0].trim()}</span>}
                    </div>
                    {isLowest && (
                      <span style={{ fontSize: 6.5, fontWeight: 700, color: 'var(--accent-green-08)', background: 'var(--accentfill-green-07)', border: '1px solid var(--accent-green-10)', padding: '1px 4px', borderRadius: 2, flexShrink: 0, marginLeft: 4 }}>★ LOWEST</span>
                    )}
                  </div>
                  {best ? (
                    <>
                      {/* Row 2: cost (left) + recipient/speed (right) */}
                      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
                          <span style={{ fontSize: 14, fontWeight: 800, fontFamily: 'ui-monospace, monospace', color: isLowest ? 'var(--accent-green-08)' : 'var(--text-01)', lineHeight: 1 }}>
                            {formatCurrency(best.totalCost.typical)}
                          </span>
                          {pct && (
                            <span style={{ fontSize: 9, fontWeight: 700, color: parseFloat(pct) < 1 ? 'var(--accent-green-08)' : parseFloat(pct) < 3 ? 'var(--accent-yellow-01)' : 'var(--accent-red-02)' }}>
                              {pct}%
                            </span>
                          )}
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: 7, color: 'var(--text-18)' }}>Recipient <span style={{ color: 'var(--text-06)', fontWeight: 600 }}>{formatCurrency(best.netReceived.typical)}</span></div>
                          <div style={{ fontSize: 7, color: 'var(--text-10)' }}>⏱ {best.speed}</div>
                        </div>
                      </div>
                      {/* Row 3: comparison */}
                      {traditionalBestCost != null && id !== 'traditional_methods' && (
                        <div style={{ fontSize: 6.5, marginTop: 2, color: best.totalCost.typical < traditionalBestCost ? 'var(--text-23)' : 'var(--text-24)' }}>
                          {best.totalCost.typical < traditionalBestCost
                            ? `${formatCurrency(traditionalBestCost - best.totalCost.typical)} less than bank wire`
                            : `${formatCurrency(best.totalCost.typical - traditionalBestCost)} more than bank wire`}
                        </div>
                      )}
                    </>
                  ) : (
                    <div style={{ fontSize: 8, color: 'var(--text-26)', marginTop: 2 }}>No methods available</div>
                  )}
                </div>
              );
            }

            return (
              <div
                key={id}
                style={{
                  flexShrink: 0,
                  borderLeft: `2px solid ${color}`,
                  borderBottom: isLast ? 'none' : '1px solid var(--surface-02)',
                  background: isLowest ? 'var(--tint-a18)' : 'transparent',
                  padding: '8px 10px',
                }}
              >
                {/* Category label row */}
                <div className="flex items-center justify-between" style={{ marginBottom: 2 }}>
                  <span
                    className="text-[8.5px] font-bold tracking-widest uppercase"
                    style={{ color: color }}
                  >
                    {label}
                  </span>
                  {isLowest && (
                    <span className="text-[7px] font-bold tracking-wider px-1 rounded" style={{ color: 'var(--accent-green-08)', background: 'var(--accentfill-green-07)', border: '1px solid var(--accent-green-10)' }}>
                      ★ LOWEST
                    </span>
                  )}
                </div>
                {/* Category description */}
                <div className="text-[7.5px] leading-snug" style={{ color: 'var(--border-08)', marginBottom: 5 }}>
                  {desc}
                </div>

                {best ? (
                  <>
                    <div className="text-[8px] truncate" style={{ color: 'var(--text-09)', marginBottom: 3 }}>
                      {best.methodName}
                    </div>
                    <div className="flex items-baseline gap-1.5" style={{ marginBottom: 3 }}>
                      <span
                        className="text-[17px] font-bold tabular-nums leading-none"
                        style={{ color: isLowest ? 'var(--accent-green-08)' : 'var(--text-01)' }}
                      >
                        {formatCurrency(best.totalCost.typical)}
                      </span>
                      {pct && (
                        <span
                          className="text-[11px] font-bold tabular-nums leading-none"
                          style={{
                            color: parseFloat(pct) < 1 ? 'var(--accent-green-08)'
                                 : parseFloat(pct) < 3 ? 'var(--accent-yellow-01)'
                                 : 'var(--accent-red-02)',
                          }}
                        >
                          {pct}%
                        </span>
                      )}
                    </div>
                    <div className="text-[8px]" style={{ color: 'var(--text-18)', marginBottom: 2 }}>
                      Recipient{' '}
                      <span className="font-semibold tabular-nums" style={{ color: 'var(--text-06)' }}>
                        {formatCurrency(best.netReceived.typical)}
                      </span>
                    </div>
                    <div className="text-[7.5px]" style={{ color: 'var(--text-26)', marginBottom: 2 }}>
                      ⏱ <span style={{ color: 'var(--text-10)' }}>{best.speed}</span>
                    </div>
                    {traditionalBestCost != null && id !== 'traditional_methods' && (
                      <div className="text-[7.5px]" style={{ color: 'var(--text-26)' }}>
                        {best.totalCost.typical < traditionalBestCost
                          ? <span style={{ color: 'var(--text-23)' }}>{formatCurrency(traditionalBestCost - best.totalCost.typical)} less than bank wire</span>
                          : <span style={{ color: 'var(--text-24)' }}>{formatCurrency(best.totalCost.typical - traditionalBestCost)} more than bank wire</span>
                        }
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-[9px] text-slate-600 mt-1">No methods available</div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ── Horizontal layout (fallback) ────────────────────────────────────────────
  return (
    <div>
      {estimated && (
        <div className="flex items-center gap-2 px-4 py-1.5 bg-amber-950/30 border-b border-amber-800/30 text-[10px] text-amber-400/80">
          <svg className="w-3 h-3 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          Fees for this corridor are estimated and may differ from actual provider rates.
        </div>
      )}
      <div className="grid grid-cols-3 divide-x divide-slate-800">
        {summaries.map(({ id, label, best }) => {
          const isLowest =
            best !== null && lowestCost !== null && best.totalCost.typical === lowestCost;
          const isStablecoins = id === 'crypto_routes';

          return (
            <div
              key={id}
              className={`px-4 py-3 ${isLowest && isStablecoins ? 'bg-emerald-950/30' : ''}`}
            >
              <div className="flex items-center gap-1 mb-1">
                <span className="text-[10px] font-semibold tracking-widest text-slate-500 uppercase">
                  {label}
                </span>
                {isLowest && (
                  <span className="text-[10px] font-semibold text-teal-400 uppercase ml-1">
                    ✓ Lowest
                  </span>
                )}
              </div>
              {best ? (
                <>
                  <div className="text-[11px] text-slate-300 mb-1 truncate">{best.methodName}</div>
                  <div
                    className={`text-2xl font-bold tabular-nums leading-none ${
                      isLowest ? 'text-teal-400' : 'text-slate-200'
                    }`}
                  >
                    {formatCurrency(best.totalCost.typical)}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-1">
                    Recipient gets{' '}
                    <span className="text-slate-400">{formatCurrency(best.netReceived.typical)}</span>
                  </div>
                </>
              ) : (
                <div className="text-[11px] text-slate-600 mt-1">No methods available</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
