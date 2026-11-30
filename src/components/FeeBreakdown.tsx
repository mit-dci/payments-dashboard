'use client';

import { FeeBreakdownItem, FeeCategory } from '@/types';
import { formatFxConversionPoint } from '@/utils/formatters';

interface FeeBreakdownProps {
  breakdown: FeeBreakdownItem[];
  totalCost: { min: number; typical: number; max: number };
  fxConversionPoint?: string;
  amount: number;
  compact?: boolean;
}

const CATEGORY_COLORS: Record<FeeCategory, string> = {
  flat: 'var(--accent-teal-01)',   // bright sky-blue — clearly visible, signals "transparent/stated"
  fx: 'var(--accent-amber-02)',
  onramp: 'var(--accent-blue-10)',
  offramp: 'var(--accent-blue-05)',
  network: 'var(--accent-teal-08)',
};

const CATEGORY_TAGS: Record<FeeCategory, string> = {
  flat: 'QUOTED',
  fx: 'FX SPREAD',
  onramp: 'ON-RAMP',
  offramp: 'OFF-RAMP',
  network: 'NETWORK',
};

function FeeJourney({
  amount,
  breakdown,
  netReceived,
}: {
  amount: number;
  breakdown: FeeBreakdownItem[];
  netReceived: number;
}) {
  if (breakdown.length === 0) return null;
  return (
    <div
      style={{
        padding: '10px 16px 10px',
        background: 'var(--border-56)',
      }}
    >
      <div
        style={{
          fontSize: 9,
          fontWeight: 700,
          letterSpacing: '0.12em',
          textTransform: 'uppercase',
          color: 'var(--border-17)',
          marginBottom: 8,
        }}
      >
        Money Flow
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        {/* You Send */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingLeft: 14 }}>
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: 'var(--text-02)',
              fontFamily: 'ui-monospace, monospace',
              minWidth: 72,
              textAlign: 'right',
            }}
          >
            ${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </span>
          <span style={{ fontSize: 9, color: 'var(--text-26)' }}>You Send</span>
        </div>

        {/* Fee deductions */}
        {breakdown.map((item, i) => {
          const color = CATEGORY_COLORS[item.feeCategory];
          // Negative typicalCost = credit (e.g. stablecoin premium at off-ramp).
          // Show as "+$X.XX" in green to communicate it's a benefit, not a fee.
          const isCredit = item.typicalCost < 0;
          const absAmount = Math.abs(item.typicalCost).toFixed(2);
          return (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 10, color: 'var(--border-26)', width: 14, textAlign: 'center', flexShrink: 0 }}>
                {isCredit ? '↑' : '↓'}
              </span>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: isCredit ? 'var(--accent-green-07)' : 'var(--accent-red-06)',
                  fontFamily: 'ui-monospace, monospace',
                  minWidth: 62,
                  textAlign: 'right',
                  flexShrink: 0,
                }}
              >
                {isCredit ? '+' : '−'}${absAmount}
              </span>
              <span style={{ fontSize: 9, color: 'var(--text-17)', flexShrink: 0 }}>{item.label}</span>
              <span
                style={{
                  fontSize: 8,
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  padding: '1px 5px',
                  borderRadius: 2,
                  color: color,
                  background: color + '18',
                  border: `1px solid ${color}35`,
                  flexShrink: 0,
                  whiteSpace: 'nowrap',
                }}
              >
                {CATEGORY_TAGS[item.feeCategory]}
              </span>
            </div>
          );
        })}

        {/* Divider */}
        <div style={{ height: 1, background: 'var(--border-28)', margin: '5px 0 5px 14px' }} />

        {/* Recipient Gets — always shows real amount */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingLeft: 14 }}>
          <span
            style={{
              fontSize: 13,
              fontWeight: 700,
              color: 'var(--accent-green-08)',
              fontFamily: 'ui-monospace, monospace',
              minWidth: 72,
              textAlign: 'right',
            }}
          >
            ${Math.max(0, netReceived).toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </span>
          <span style={{ fontSize: 9, color: 'var(--text-26)' }}>Recipient Gets</span>
        </div>
      </div>
    </div>
  );
}

export default function FeeBreakdown({ breakdown, totalCost, fxConversionPoint, amount, compact }: FeeBreakdownProps) {
  if (breakdown.length === 0) {
    return (
      <div className="px-4 py-3 text-slate-500 text-xs" style={{ background: 'var(--border-48)' }}>
        No fees for this transfer method
      </div>
    );
  }

  // Compact mode: stacked layout for narrow column cards
  if (compact) {
    return (
      <div style={{ background: 'var(--border-61)', padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 0 }}>
        {/* Money flow waterfall — inline */}
        <div style={{ fontSize: 8, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--border-16)', marginBottom: 5 }}>
          Money Flow
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-02)', fontFamily: 'ui-monospace, monospace', minWidth: 60, textAlign: 'right' }}>
              ${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </span>
            <span style={{ fontSize: 8, color: 'var(--border-08)' }}>You Send</span>
          </div>
          {breakdown.map((item, i) => {
            const color = CATEGORY_COLORS[item.feeCategory];
            const isCredit = item.typicalCost < 0;
            const absAmount = Math.abs(item.typicalCost).toFixed(2);
            return (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 8, color: 'var(--border-26)', width: 14, textAlign: 'center', flexShrink: 0 }}>{isCredit ? '↑' : '↓'}</span>
                <span style={{ fontSize: 10, fontWeight: 600, color: isCredit ? 'var(--accent-green-07)' : 'var(--accent-red-09)', fontFamily: 'ui-monospace, monospace', minWidth: 46, textAlign: 'right' }}>
                  {isCredit ? '+' : '−'}${absAmount}
                </span>
                <span style={{ fontSize: 7.5, color: 'var(--text-28)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
                <span style={{ fontSize: 7, fontWeight: 700, padding: '0px 3px', borderRadius: 2, color, background: color + '18', border: `1px solid ${color}35`, flexShrink: 0 }}>
                  {CATEGORY_TAGS[item.feeCategory]}
                </span>
              </div>
            );
          })}
          <div style={{ height: 1, background: 'var(--border-28)', margin: '4px 0 4px 14px' }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-green-08)', fontFamily: 'ui-monospace, monospace', minWidth: 60, textAlign: 'right' }}>
              ${Math.max(0, amount - totalCost.typical).toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </span>
            <span style={{ fontSize: 8, color: 'var(--border-08)' }}>Recipient Gets</span>
          </div>
        </div>
        {fxConversionPoint && fxConversionPoint !== 'N/A (domestic)' && (
          <div style={{ fontSize: 7, color: 'var(--border-16)', marginTop: 4 }}>{formatFxConversionPoint(fxConversionPoint)}</div>
        )}
      </div>
    );
  }

  return (
    <div style={{ background: 'var(--border-48)', borderTop: '1px solid var(--border-37)' }}>
      <FeeJourney amount={amount} breakdown={breakdown} netReceived={totalCost ? amount - totalCost.typical : 0} />
      {fxConversionPoint && fxConversionPoint !== 'N/A (domestic)' && (
        <div style={{ fontSize: 9, color: 'var(--border-16)', padding: '0 16px 10px 30px' }}>
          {formatFxConversionPoint(fxConversionPoint)}
        </div>
      )}
    </div>
  );
}
