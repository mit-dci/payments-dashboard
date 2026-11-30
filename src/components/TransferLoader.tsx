// src/components/TransferLoader.tsx
//
// Brief, centered overlay that plays a "transferring quotes" animation when
// the corridor or send amount changes. Pure SVG + CSS keyframes — no JS
// animation loop, no external deps. Driven by a `triggerKey` prop: changing
// the key remounts the component and replays the animation from frame 0.

'use client';

import { useEffect, useRef, useState } from 'react';

interface TransferLoaderProps {
  /** Re-mount the loader whenever this string changes (e.g. corridor key). */
  triggerKey: string;
  /** From-country ISO2, e.g. "US" — used in the corner badge. */
  from?: string;
  /** To-country ISO2, e.g. "MX". */
  to?: string;
  /** Send amount, USD — formatted in the corner badge. */
  amount?: number;
  /** Total visible duration in ms before fade-out (default 600). */
  duration?: number;
}

/**
 * Internal: a single play of the animation. The parent uses `key` to remount
 * this for each trigger event so the CSS keyframes restart from 0%.
 */
function LoaderInner({ from, to, amount, duration }: Omit<TransferLoaderProps, 'triggerKey'> & { duration: number }) {
  const [visible, setVisible] = useState(true);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    timerRef.current = setTimeout(() => setVisible(false), duration);
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [duration]);

  return (
    <div
      aria-hidden
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'none',
        zIndex: 50,
        opacity: visible ? 1 : 0,
        transition: 'opacity 220ms ease',
        background:
          'radial-gradient(ellipse at center, var(--tint-a01) 0%, var(--tint-a02) 45%, var(--tint-a22) 78%)',
        backdropFilter: 'blur(2px)',
        WebkitBackdropFilter: 'blur(2px)',
      }}
    >
      <svg
        width="220"
        height="120"
        viewBox="0 0 220 120"
        style={{ overflow: 'visible' }}
      >
        <defs>
          <linearGradient id="tl-arc" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%"  stopColor="var(--accent-green-08)" stopOpacity="0.05" />
            <stop offset="50%" stopColor="var(--accent-teal-03)" stopOpacity="1"    />
            <stop offset="100%" stopColor="var(--accent-yellow-01)" stopOpacity="0.05" />
          </linearGradient>
          <filter id="tl-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Sender / receiver endpoints — concentric pulses */}
        {[28, 192].map((cx, i) => (
          <g key={cx}>
            <circle
              cx={cx} cy={60} r={14}
              fill="none"
              stroke={i === 0 ? 'var(--accent-green-11)' : 'var(--accent-teal-04)'}
              strokeWidth={1}
              className="tl-pulse"
              style={{ animationDelay: `${i * 120}ms` }}
            />
            <circle
              cx={cx} cy={60} r={6}
              fill={i === 0 ? 'var(--accent-green-08)' : 'var(--accent-teal-03)'}
              filter="url(#tl-glow)"
            />
          </g>
        ))}

        {/* Arc connecting them — drawn with stroke-dashoffset for "scanning" */}
        <path
          d="M 28 60 Q 110 -10 192 60"
          fill="none"
          stroke="url(#tl-arc)"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeDasharray="6 4"
          className="tl-flow"
        />

        {/* A small marker (the "money") riding the arc */}
        <circle
          r={3.5}
          fill="var(--accent-yellow-01)"
          filter="url(#tl-glow)"
          className="tl-coin"
        >
          <animateMotion dur={`${duration}ms`} repeatCount="1" rotate="auto"
            path="M 28 60 Q 110 -10 192 60" />
        </circle>

        {/* From / to / amount text labels */}
        {from && (
          <text x={28} y={92} textAnchor="middle"
            fontFamily="ui-monospace, monospace" fontWeight={700}
            fontSize={11} fill="var(--accent-teal-01)" letterSpacing="0.08em">
            {from}
          </text>
        )}
        {to && (
          <text x={192} y={92} textAnchor="middle"
            fontFamily="ui-monospace, monospace" fontWeight={700}
            fontSize={11} fill="var(--accent-amber-02)" letterSpacing="0.08em">
            {to}
          </text>
        )}
        {amount !== undefined && (
          <text x={110} y={108} textAnchor="middle"
            fontFamily="ui-monospace, monospace" fontWeight={800}
            fontSize={12} fill="var(--accent-blue-03)" letterSpacing="0.04em">
            ${amount.toLocaleString('en-US')}
          </text>
        )}
        {/* Caption */}
        <text x={110} y={36} textAnchor="middle"
          fontFamily="ui-sans-serif, system-ui" fontWeight={700}
          fontSize={9} fill="var(--text-15)" letterSpacing="0.2em">
          REFRESHING QUOTES
        </text>
      </svg>

      <style jsx>{`
        :global(.tl-pulse) {
          transform-origin: center;
          animation: tl-pulse 700ms ease-out 1;
        }
        :global(.tl-flow) {
          stroke-dashoffset: 100;
          animation: tl-flow 700ms linear 1;
        }
        @keyframes tl-pulse {
          0%   { transform: scale(0.4); opacity: 0.9; }
          100% { transform: scale(1.6); opacity: 0;   }
        }
        @keyframes tl-flow {
          from { stroke-dashoffset: 100; }
          to   { stroke-dashoffset: 0;   }
        }
      `}</style>
    </div>
  );
}

export default function TransferLoader({ triggerKey, ...rest }: TransferLoaderProps) {
  const duration = rest.duration ?? 600;
  // Key forces the animation to restart on every change.
  return <LoaderInner key={triggerKey} duration={duration} {...rest} />;
}
