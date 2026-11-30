'use client';

import { FeeToggles, SPEED_TIERS } from '@/types';

function getScenarioDesc(toggles: FeeToggles): { label: string; color: string } {
  const { sendingInUSD, receivingInUSD } = toggles;
  if (sendingInUSD && receivingInUSD)
    return { label: 'Full on-ramp + off-ramp · most realistic for remittance', color: 'var(--accent-green-08)' };
  if (sendingInUSD && !receivingInUSD)
    return { label: 'On-ramp only · recipient holds crypto', color: 'var(--accent-blue-10)' };
  if (!sendingInUSD && receivingInUSD)
    return { label: 'Off-ramp only · sender already holds crypto', color: 'var(--accent-violet-01)' };
  return { label: 'Network fee only · both parties hold crypto', color: 'var(--accent-pink-01)' };
}

interface Props {
  toggles: FeeToggles;
  onChange: (t: FeeToggles) => void;
  speedFilter: number;
  onSpeedChange: (tier: number) => void;
}

function Chip({
  active,
  color,
  emoji,
  label,
  sublabel,
  sepLeft,
  onClick,
}: {
  active: boolean;
  color: string;
  emoji: string;
  label: string;
  sublabel?: string;
  sepLeft?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '0 14px',
        height: '100%',
        background: 'transparent',
        border: 'none',
        borderLeft: sepLeft ? '1px solid var(--border-28)' : 'none',
        cursor: 'pointer',
        outline: 'none',
        flexShrink: 0,
        transition: 'background 0.14s',
      }}
    >
      {/* Active glow chip */}
      {active && (
        <span
          style={{
            position: 'absolute',
            inset: '6px 4px',
            borderRadius: 3,
            background: `${color}22`,
            border: `1.5px solid ${color}cc`,
            boxShadow: `0 0 20px ${color}40, 0 0 8px ${color}20, inset 0 0 10px ${color}14`,
            pointerEvents: 'none',
          }}
        />
      )}

      <span style={{ fontSize: 12, lineHeight: 1, position: 'relative', zIndex: 1 }}>{emoji}</span>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 1, position: 'relative', zIndex: 1 }}>
        <span
          style={{
            fontSize: 11,
            fontWeight: active ? 700 : 500,
            color: active ? color : 'var(--border-12)',
            whiteSpace: 'nowrap',
            transition: 'color 0.14s',
            textShadow: active ? `0 0 14px ${color}aa, 0 0 6px ${color}60` : 'none',
            letterSpacing: active ? '0.01em' : '0',
          }}
        >
          {label}
        </span>
        {sublabel && (
          <span style={{ fontSize: 8.5, color: active ? `${color}99` : 'var(--border-23)', whiteSpace: 'nowrap' }}>
            {sublabel}
          </span>
        )}
      </div>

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

export default function FeeToggleBar({ toggles, onChange, speedFilter, onSpeedChange }: Props) {
  const scenario = getScenarioDesc(toggles);

  return (
    <div
      style={{
        flexShrink: 0,
        background: 'var(--border-59)',
        borderBottom: '1px solid var(--border-33)',
        display: 'flex',
        alignItems: 'stretch',
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        height: 44,
      }}
    >
      {/* ── SENDER ──────────────────────────────────── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          padding: '0 10px 0 16px',
          borderRight: '1px solid var(--border-28)',
          flexShrink: 0,
          gap: 0,
        }}
      >
        <span
          style={{
            fontSize: 8.5,
            fontWeight: 700,
            letterSpacing: '0.16em',
            textTransform: 'uppercase',
            color: 'var(--border-04)',
          }}
        >
          Sender
        </span>
      </div>

      <Chip
        active={toggles.sendingInUSD}
        color="var(--accent-blue-10)"
        emoji="💵"
        label="USD"
        onClick={() => onChange({ ...toggles, sendingInUSD: true })}
      />
      <Chip
        active={!toggles.sendingInUSD}
        color="var(--accent-violet-01)"
        emoji="₿"
        label="Crypto"
        sepLeft
        onClick={() => onChange({ ...toggles, sendingInUSD: false })}
      />

      {/* ── Network Fee ─────────────────────────────── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '0 14px',
          borderLeft: '1px solid var(--border-28)',
          borderRight: '1px solid var(--border-28)',
          flexShrink: 0,
        }}
      >
        <span style={{ color: 'var(--border-19)', fontSize: 12 }}>→</span>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 11px',
            borderRadius: 3,
            border: '1px solid var(--accent-teal-16)',
            background: 'var(--accent-teal-14)',
            boxShadow: '0 0 14px var(--accent-teal-15), inset 0 0 6px var(--accent-teal-13)',
          }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: 'var(--accent-teal-12)',
              boxShadow: '0 0 8px var(--accent-teal-17), 0 0 2px var(--accent-teal-12)',
              display: 'inline-block',
              flexShrink: 0,
            }}
          />
          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent-teal-12)', letterSpacing: '0.01em' }}>
            Network Fee
          </span>
        </div>
        <span style={{ color: 'var(--border-19)', fontSize: 12 }}>→</span>
      </div>

      {/* ── RECIPIENT ───────────────────────────────── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          padding: '0 10px',
          borderRight: '1px solid var(--border-28)',
          flexShrink: 0,
        }}
      >
        <span
          style={{
            fontSize: 8.5,
            fontWeight: 700,
            letterSpacing: '0.16em',
            textTransform: 'uppercase',
            color: 'var(--border-04)',
          }}
        >
          Recipient
        </span>
      </div>

      <Chip
        active={toggles.receivingInUSD}
        color="var(--accent-green-06)"
        emoji="💵"
        label="USD"
        onClick={() => onChange({ ...toggles, receivingInUSD: true })}
      />
      <Chip
        active={!toggles.receivingInUSD}
        color="var(--accent-pink-01)"
        emoji="₿"
        label="Crypto"
        sepLeft
        onClick={() => onChange({ ...toggles, receivingInUSD: false })}
      />

      {/* ── Scenario description ────────────────────── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          padding: '0 16px',
          borderLeft: '1px solid var(--border-28)',
          minWidth: 0,
          overflow: 'hidden',
          flexShrink: 1,
        }}
      >
        <span
          style={{
            fontSize: 10,
            color: `${scenario.color}88`,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            fontStyle: 'italic',
          }}
        >
          {scenario.label}
        </span>
      </div>

      {/* ── Speed filter — far right ─────────────────── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'stretch',
          marginLeft: 'auto',
          borderLeft: '1px solid var(--border-28)',
          flexShrink: 0,
        }}
      >
        {SPEED_TIERS.map((st, i) => {
          const color =
            st.tier === 0 ? 'var(--accent-amber-02)'
            : st.tier === 1 ? 'var(--accent-green-06)'
            : st.tier === 2 ? 'var(--accent-blue-10)'
            : 'var(--text-11)';
          return (
            <Chip
              key={st.tier}
              active={speedFilter === st.tier}
              color={color}
              emoji={st.icon}
              label={st.label}
              sublabel={st.sublabel}
              sepLeft={i > 0}
              onClick={() => onSpeedChange(st.tier)}
            />
          );
        })}
      </div>
    </div>
  );
}
