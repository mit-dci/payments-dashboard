'use client';

import { useEffect, useState } from 'react';

/** Re-renders every 30s. Null until mounted so the static export's HTML never bakes in a stale "x min ago". */
export function useNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function timeAgo(iso: string | null, now: number | null): string | null {
  if (!iso || now === null) return null;
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

/** Hourly data older than this reads as stale (the cron may have failed). */
export const STALE_AFTER_MS = 3 * 60 * 60 * 1000;

export function isStale(iso: string | null, now: number | null, after = STALE_AFTER_MS): boolean {
  return !!iso && now !== null && now - new Date(iso).getTime() > after;
}

/** Pulsing dot + "Live · updated 18 min ago". Colours come from the caller. */
export default function LiveBadge({ iso, prefix = 'Live', label = 'updated', good, warn, text, staleAfterMs }: {
  iso: string | null;
  prefix?: string;
  label?: string;
  good: string;
  warn: string;
  text: string;
  /** Defaults to STALE_AFTER_MS (hourly sources); weekly sources pass more. */
  staleAfterMs?: number;
}) {
  const now = useNow();
  const ago = timeAgo(iso, now);
  const stale = isStale(iso, now, staleAfterMs);
  const color = stale ? warn : good;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, color: text, whiteSpace: 'nowrap' }}>
      <span className={stale ? undefined : 'live-dot'} style={{ width: 8, height: 8, borderRadius: 999, background: color, color, flexShrink: 0 }} />
      <span>
        <strong style={{ color, fontWeight: 650 }}>{stale ? 'Delayed' : prefix}</strong>
        {ago && <> · {label} {ago}</>}
      </span>
    </span>
  );
}
