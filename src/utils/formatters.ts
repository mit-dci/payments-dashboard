import { RangeValue } from '@/types';

/**
 * Format a number as USD currency
 */
export function formatCurrency(amount: number, decimals: number = 2): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(amount);
}

/**
 * Format a percentage value
 */
export function formatPercent(value: number, decimals: number = 2): string {
  return `${value.toFixed(decimals)}%`;
}

/**
 * Format a range of currency values as "min - max" or single value
 */
export function formatCurrencyRange(
  min: number,
  max: number,
  typical?: number
): string {
  if (min === max) {
    return formatCurrency(min);
  }
  if (typical !== undefined && typical !== min && typical !== max) {
    return `${formatCurrency(min)} / ${formatCurrency(typical)} / ${formatCurrency(max)}`;
  }
  return `${formatCurrency(min)} – ${formatCurrency(max)}`;
}

/**
 * Format min/typical/max values for display
 */
export function formatMinTypMax(
  min: number,
  typical: number,
  max: number
): string {
  if (min === typical && typical === max) {
    return formatCurrency(min);
  }
  return `${formatCurrency(min)} / ${formatCurrency(typical)} / ${formatCurrency(max)}`;
}

/**
 * Format a RangeValue for display
 */
export function formatRangeValue(range: RangeValue | undefined): string {
  if (!range) return 'N/A';

  if (range.approx !== undefined) {
    return `~${formatCurrency(range.approx)}`;
  }

  if (range.min !== undefined && range.max !== undefined) {
    if (range.min === range.max) {
      return formatCurrency(range.min);
    }
    return `${formatCurrency(range.min)} – ${formatCurrency(range.max)}`;
  }

  if (range.value !== undefined) {
    return formatCurrency(range.value);
  }

  if (range.note) {
    return range.note;
  }

  return 'N/A';
}

/**
 * Format max limit with note
 */
export function formatMaxLimit(limit: RangeValue | undefined): string {
  if (!limit) return 'No limit specified';

  let result = '';

  if (limit.approx !== undefined) {
    result = `~${formatCurrency(limit.approx, 0)}`;
  } else if (limit.min !== undefined && limit.max !== undefined) {
    result = `${formatCurrency(limit.min, 0)} – ${formatCurrency(limit.max, 0)}`;
  } else if (limit.note) {
    return limit.note;
  }

  if (limit.note && result) {
    result += ` (${limit.note})`;
  }

  return result || 'No limit specified';
}

/**
 * Get color class based on cost relative to amount
 */
export function getCostColorClass(cost: number, amount: number): string {
  const percentage = (cost / amount) * 100;

  if (percentage <= 1) return 'text-[var(--accent-green-08)]';   // electric green  — ≤1%
  if (percentage <= 3) return 'text-[var(--accent-green-02)]';   // mint green      — ≤3%
  if (percentage <= 5) return 'text-[var(--accent-yellow-01)]';   // bright amber    — ≤5%
  if (percentage <= 10) return 'text-[var(--accent-amber-07)]';  // vivid orange    — ≤10%
  return 'text-[var(--accent-red-02)]';                        // bright red      — >10%
}

/**
 * Get background color class based on cost relative to amount
 */
export function getCostBgClass(cost: number, amount: number): string {
  const percentage = (cost / amount) * 100;

  if (percentage <= 1) return 'bg-emerald-50';
  if (percentage <= 3) return 'bg-green-50';
  if (percentage <= 5) return 'bg-amber-50';
  if (percentage <= 10) return 'bg-orange-50';
  return 'bg-red-50';
}

/**
 * Format speed/time string
 */
export function formatSpeed(speed: string): string {
  return speed;
}

/**
 * Label for where currency conversion happens. Data strings mostly read
 * "At Bitso (USDC/MXN)", so prefixing a literal "FX at" doubled it
 * ("FX at At Bitso …"). "None — recipient holds BTC" and free-text bank
 * notes don't fit "FX at …" at all, so they get "FX: …".
 */
export function formatFxConversionPoint(point: string): string {
  const atMatch = point.match(/^at\s+(.+)$/i);
  if (atMatch) return `FX at ${atMatch[1]}`;
  return `FX: ${point}`;
}

/**
 * Format a local currency amount (e.g. "17,787 MXN")
 */
export function formatLocalAmount(amount: number, currencyCode: string): string {
  const noDecimals = ['IDR', 'VND', 'KRW', 'JPY'];
  const decimals = noDecimals.includes(currencyCode) ? 0 : 0;
  return (
    new Intl.NumberFormat('en-US', {
      maximumFractionDigits: decimals,
      minimumFractionDigits: decimals,
    }).format(Math.round(amount)) +
    ' ' +
    currencyCode
  );
}

/**
 * Truncate text with ellipsis
 */
export function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength - 3) + '...';
}

/** US Eastern wall clock; labeled EST year-round per product preference. */
const EASTERN_TZ = 'America/New_York';

/**
 * Format an ISO timestamp for dashboard freshness badges:
 * e.g. "Jul 13 · 05:02 EST"
 */
export function formatEasternIso(iso: string, opts?: { includeYear?: boolean }): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  const date = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: EASTERN_TZ,
    ...(opts?.includeYear ? { year: 'numeric' } : {}),
  });
  const time = d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: EASTERN_TZ,
    hour12: false,
  });
  return `${date} · ${time} EST`;
}

/**
 * Compact Eastern timestamp for rate tooltips / detail rows:
 * e.g. "Jul 13, 05:02 EST"
 */
export function formatEasternDateTime(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return timestamp;
  return (
    date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: EASTERN_TZ,
      hour12: false,
    }) + ' EST'
  );
}
