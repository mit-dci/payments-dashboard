'use client';

import type { PayInCategory, PayOutCategory } from '@/data/remittanceQuotes';

// ── Display config ─────────────────────────────────────────────────────────

export const SEND_CONFIGS: { cat: PayInCategory; label: string; color: string }[] = [
  { cat: 'bank_account', label: 'Bank / ACH',     color: 'var(--accent-teal-06)' },
  { cat: 'debit_card',   label: 'Debit Card',     color: 'var(--accent-green-04)' },
  { cat: 'credit_card',  label: 'Credit Card',    color: 'var(--accent-pink-01)' },
  { cat: 'wallet',       label: 'Digital Wallet', color: 'var(--accent-violet-02)' },
  { cat: 'cash',         label: 'Cash',           color: 'var(--accent-amber-02)' },
  { cat: 'other',        label: 'Other',          color: 'var(--text-06)' },
];

export const RECEIVE_CONFIGS: { cat: PayOutCategory; label: string; color: string }[] = [
  { cat: 'bank_deposit',    label: 'Bank Deposit',   color: 'var(--accent-teal-06)' },
  { cat: 'cash_pickup',     label: 'Cash Pickup',    color: 'var(--accent-amber-02)' },
  { cat: 'mobile_wallet',   label: 'Mobile Wallet',  color: 'var(--accent-violet-02)' },
  { cat: 'debit_card_push', label: 'Debit Push',     color: 'var(--accent-green-04)' },
  { cat: 'home_delivery',   label: 'Home Delivery',  color: 'var(--accent-amber-01)' },
  { cat: 'other',           label: 'Other',          color: 'var(--text-06)' },
];

// ── Types ──────────────────────────────────────────────────────────────────

interface Props {
  availableSendMethods: PayInCategory[];
  availableReceiveMethods: PayOutCategory[];
  sendFilter: string[];
  receiveFilter: string[];
  onSendFilterChange: (f: string[]) => void;
  onReceiveFilterChange: (f: string[]) => void;
}

// ── Helpers ────────────────────────────────────────────────────────────────

function toggle(arr: string[], val: string): string[] {
  return arr.includes(val) ? arr.filter((v) => v !== val) : [...arr, val];
}

// ── Sub-components ─────────────────────────────────────────────────────────

function MethodChip({
  label,
  color,
  active,
  onClick,
  sepLeft,
}: {
  label: string;
  color: string;
  active: boolean;
  onClick: () => void;
  sepLeft?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        gap: 5,
        padding: '0 10px',
        height: '100%',
        background: 'transparent',
        border: 'none',
        borderLeft: sepLeft ? '1px solid var(--border-36)' : 'none',
        cursor: 'pointer',
        outline: 'none',
        flexShrink: 0,
        transition: 'background 0.14s',
      }}
    >
      {/* Inactive: subtle border so chips read as clickable */}
      {!active && (
        <span
          style={{
            position: 'absolute',
            inset: '5px 3px',
            borderRadius: 3,
            border: '1px solid var(--border-24)',
            pointerEvents: 'none',
          }}
        />
      )}
      {/* Active: bright glow border */}
      {active && (
        <span
          style={{
            position: 'absolute',
            inset: '5px 3px',
            borderRadius: 3,
            background: `${color}22`,
            border: `1.5px solid ${color}dd`,
            boxShadow: `0 0 18px ${color}55, 0 0 6px ${color}33, inset 0 0 8px ${color}18`,
            pointerEvents: 'none',
          }}
        />
      )}
      <span
        style={{
          fontSize: 10,
          fontWeight: active ? 700 : 500,
          color: active ? color : 'var(--text-12)',
          whiteSpace: 'nowrap',
          position: 'relative',
          zIndex: 1,
          textShadow: active ? `0 0 12px ${color}cc, 0 0 4px ${color}88` : 'none',
          transition: 'color 0.14s',
          letterSpacing: active ? '0.02em' : '0',
        }}
      >
        {label}
      </span>
      {active && (
        <span
          style={{
            width: 5,
            height: 5,
            borderRadius: '50%',
            background: color,
            boxShadow: `0 0 10px ${color}, 0 0 4px ${color}`,
            display: 'inline-block',
            flexShrink: 0,
            position: 'relative',
            zIndex: 1,
          }}
        />
      )}
    </button>
  );
}

// ── Main component ─────────────────────────────────────────────────────────

export default function PayMethodFilter({
  availableSendMethods,
  availableReceiveMethods,
  sendFilter,
  receiveFilter,
  onSendFilterChange,
  onReceiveFilterChange,
}: Props) {
  const visibleSend = SEND_CONFIGS.filter((c) => availableSendMethods.includes(c.cat));
  const visibleReceive = RECEIVE_CONFIGS.filter((c) => availableReceiveMethods.includes(c.cat));
  const hasFilter = sendFilter.length > 0 || receiveFilter.length > 0;

  if (visibleSend.length === 0 && visibleReceive.length === 0) return null;

  return (
    <div
      style={{
        flexShrink: 0,
        background: 'var(--border-60)',
        borderBottom: '1px solid var(--border-39)',
        display: 'flex',
        alignItems: 'stretch',
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        height: 36,
      }}
    >
      {/* ── SEND VIA ─────────────────────────────────── */}
      {visibleSend.length > 0 && (
        <>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              padding: '0 10px 0 14px',
              flexShrink: 0,
              gap: 0,
            }}
          >
            <span
              style={{
                fontSize: 7.5,
                fontWeight: 700,
                letterSpacing: '0.16em',
                textTransform: 'uppercase',
                color: 'var(--border-01)',
              }}
            >
              Send via
            </span>
          </div>

          {visibleSend.map((cfg, i) => (
            <MethodChip
              key={cfg.cat}
              label={cfg.label}
              color={cfg.color}
              active={sendFilter.includes(cfg.cat)}
              sepLeft={i > 0}
              onClick={() => onSendFilterChange(toggle(sendFilter, cfg.cat))}
            />
          ))}
        </>
      )}

      {/* ── RECEIVE VIA ──────────────────────────────── */}
      {visibleReceive.length > 0 && (
        <>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              padding: '0 10px',
              borderLeft: '1px solid var(--border-28)',
              flexShrink: 0,
            }}
          >
            <span
              style={{
                fontSize: 7.5,
                fontWeight: 700,
                letterSpacing: '0.16em',
                textTransform: 'uppercase',
                color: 'var(--border-01)',
              }}
            >
              Receive via
            </span>
          </div>

          {visibleReceive.map((cfg, i) => (
            <MethodChip
              key={cfg.cat}
              label={cfg.label}
              color={cfg.color}
              active={receiveFilter.includes(cfg.cat)}
              sepLeft={i > 0}
              onClick={() => onReceiveFilterChange(toggle(receiveFilter, cfg.cat))}
            />
          ))}
        </>
      )}

      {/* ── Clear filter ─────────────────────────────── */}
      {hasFilter && (
        <button
          onClick={() => { onSendFilterChange([]); onReceiveFilterChange([]); }}
          style={{
            display: 'flex',
            alignItems: 'center',
            padding: '0 12px',
            background: 'transparent',
            border: 'none',
            borderLeft: '1px solid var(--border-28)',
            cursor: 'pointer',
            color: 'var(--border-04)',
            fontSize: 9,
            fontWeight: 700,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
            flexShrink: 0,
            transition: 'color 0.14s',
            marginLeft: 'auto',
          } as React.CSSProperties}
          onMouseEnter={(e) => ((e.currentTarget as HTMLElement).style.color = 'var(--accent-blue-10)')}
          onMouseLeave={(e) => ((e.currentTarget as HTMLElement).style.color = 'var(--border-04)')}
        >
          Clear
        </button>
      )}
    </div>
  );
}
