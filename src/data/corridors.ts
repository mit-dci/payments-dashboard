import { CategoryData, BaseFee } from '@/types';
import { allCategories } from './index';
import overridesJson from '../../public/data/corridor-overrides.json';

type FeeOverrides = Record<string, Partial<Record<string, BaseFee>>>;

interface CorridorConfig {
  label:     string;
  estimated: boolean;
  overrides: FeeOverrides;
}

// corridor-overrides.json is written by `npm run scrape`.
// Each key maps a method ID → fee property → BaseFee.
const jsonOverrides = overridesJson as unknown as Record<string, FeeOverrides>;

const corridorConfigs: Record<string, CorridorConfig> = {
  // ── Real data (US→MX has been manually researched) ───────────────────────
  'US-MX': {
    label:     'US → Mexico',
    estimated: false,
    overrides:  jsonOverrides['US-MX'] ?? {},
  },

  // ── Scraped / estimated data ──────────────────────────────────────────────
  'US-IN': {
    label:     'US → India',
    estimated: false,
    overrides:  jsonOverrides['US-IN'] ?? {},
  },
  'US-PH': {
    label:     'US → Philippines',
    estimated: true,
    overrides:  jsonOverrides['US-PH'] ?? {},
  },
  'US-BR': {
    label:     'US → Brazil',
    estimated: false,
    overrides:  jsonOverrides['US-BR'] ?? {},
  },
  'US-TR': {
    label:     'US → Turkey',
    estimated: true,
    overrides:  jsonOverrides['US-TR'] ?? {},
  },
  'US-GT': {
    label:     'US → Guatemala',
    estimated: false,
    overrides:  jsonOverrides['US-GT'] ?? {},
  },
  'US-DO': {
    label:     'US → Dominican Republic',
    estimated: false,
    overrides:  jsonOverrides['US-DO'] ?? {},
  },
  'US-AR': {
    label:     'US → Argentina',
    estimated: false,
    overrides:  jsonOverrides['US-AR'] ?? {},
  },
  'US-NG': {
    label:     'US → Nigeria',
    estimated: false,
    overrides:  jsonOverrides['US-NG'] ?? {},
  },
  'US-ID': {
    label:     'US → Indonesia',
    estimated: false,
    overrides:  jsonOverrides['US-ID'] ?? {},
  },
};

const SPECIAL_KEYS = new Set(['_speed', '_fxConversionPoint', '_providerFlow', '_speedBreakdown', '_source', '_name', '_fxRateSource', '_offRampUnavailable', '_networkFeeSource', '_receiveNote']);

function applyOverrides(
  categories: CategoryData[],
  overrides: FeeOverrides
): CategoryData[] {
  return categories.map((cat) => ({
    ...cat,
    methods: cat.methods.map((method) => {
      const methodOverrides = overrides[method.id];
      if (!methodOverrides) return method;
      const raw = methodOverrides as Record<string, unknown>;
      const feeEntries = Object.entries(methodOverrides).filter(([k]) => !SPECIAL_KEYS.has(k));
      const flowNetwork = (raw['_providerFlow'] as { network?: string } | undefined)?.network;
      const offRamp = (raw['_providerFlow'] as { offRamp?: string } | undefined)?.offRamp ?? method.providerFlow?.offRamp;
      const effectiveChain = flowNetwork?.match(/^USDC on ([A-Za-z]+)/)?.[1];
      const effectiveName = raw['_name'] as string | undefined
        ?? (effectiveChain && method.name.includes('Coinbase Base')
          ? method.name.replace('Coinbase Base', `Coinbase ${effectiveChain}`)
          : method.name);
      const offRampNote = offRamp === 'Mercado Bitcoin'
        ? 'PIX withdrawal is free; unverified accounts are limited to R$1,000 per 24 hours and verified accounts to R$50,000 per 24 hours.'
        : offRamp === 'Luno'
          ? 'Luno Nigeria requires verification for larger withdrawals: Level 1 is limited to ₦200,000 total, Level 2 to ₦500,000 per month.'
          : offRamp === 'Coins Pro'
            ? 'InstaPay cash-out requires identity and phone verification; each transfer is capped at ₱50,000. Larger payouts need multiple transfers or a separate PESONet option.'
            : offRamp === 'CoinDCX'
              ? 'INR withdrawal requires KYC and a verified bank account.'
              : null;
      return {
        ...method,
        name: effectiveName,
        ...(offRampNote || raw['_receiveNote'] ? { receiveNote: [method.receiveNote, offRampNote, raw['_receiveNote']].filter(Boolean).join(' ') } : {}),
        ...(raw['_speed']             ? { speed:             raw['_speed']             as string         } : {}),
        ...(raw['_fxConversionPoint'] ? { fxConversionPoint: raw['_fxConversionPoint'] as string         } : {}),
        ...(raw['_providerFlow']      ? { providerFlow:    { ...method.providerFlow,    ...(raw['_providerFlow']   as object) } } : {}),
        ...(raw['_speedBreakdown']    ? { speedBreakdown:  { ...method.speedBreakdown,  ...(raw['_speedBreakdown'] as object) } } : {}),
        ...(raw['_source']            ? { source:            raw['_source']            as string                                } : {}),
        // _fxRateSource swaps which exchange/instrument the live off-ramp FX
        // price is fetched from for this corridor. Used when the default
        // fxRateSource on the method belongs to a different region's off-ramp
        // (e.g. global methods carry Bitso/MXN but US-IN needs CoinDCX/INR).
        ...(raw['_fxRateSource']      ? { fxRateSource:      raw['_fxRateSource']      as { market: string; instrument: string } } : {}),
        // _offRampUnavailable greys the route out with this reason: the
        // corridor's off-ramp lists the asset but can't actually sell it.
        ...(raw['_offRampUnavailable'] ? { offRampUnavailableReason: raw['_offRampUnavailable'] as string } : {}),
        // _networkFeeSource prices the network fee from that chain's live gas,
        // for corridors that reroute a route onto a chain that charges it.
        ...(raw['_networkFeeSource'] ? { networkFeeSource: raw['_networkFeeSource'] as { chain: string } } : {}),
        fees: { ...method.fees, ...Object.fromEntries(feeEntries) } as typeof method.fees,
      };
    }),
  }));
}

function filterByCorridor(categories: CategoryData[], key: string): CategoryData[] {
  return categories.map((cat) => {
    const active = cat.methods.filter((m) => !m.corridors || m.corridors.includes(key));
    const replacedIds = new Set(active.map((m) => m.replaces).filter(Boolean));
    return {
      ...cat,
      methods: active.filter((m) => !replacedIds.has(m.id)),
    };
  });
}

export function getCorridorCategories(
  from: string,
  to: string
): { categories: CategoryData[]; estimated: boolean } {
  const key    = `${from}-${to}`;
  const config = corridorConfigs[key];
  if (!config) {
    return { categories: filterByCorridor(allCategories, key), estimated: false };
  }

  const raw       = (jsonOverrides as Record<string, Record<string, unknown>>)[key] ?? {};
  const excludeIds = new Set<string>(Array.isArray(raw['_exclude']) ? (raw['_exclude'] as string[]) : []);

  let categories = filterByCorridor(applyOverrides(allCategories, config.overrides), key);
  if (excludeIds.size > 0) {
    categories = categories.map((cat) => ({
      ...cat,
      methods: cat.methods.filter((m) => !excludeIds.has(m.id)),
    }));
  }

  return { categories, estimated: config.estimated };
}

export interface CorridorMeta {
  from:         string;
  to:           string;
  label:        string;
  subtitle:     string;
  estimated:    boolean;
  currencyCode: string;
}

// Subtitles: each country's remittances received from ALL senders, not just the US
// (World Bank WDI BX.TRF.PWKR.CD.DT, latest year, API checked 2026-10-07).
export function getSupportedCorridors(): CorridorMeta[] {
  return [
    { from: 'US', to: 'MX', label: 'US → Mexico',           subtitle: '~$64B/yr from all countries (2025)',    estimated: false, currencyCode: 'MXN' },
    { from: 'US', to: 'IN', label: 'US → India',            subtitle: '~$151B/yr from all countries (2025)',   estimated: false, currencyCode: 'INR' },
    { from: 'US', to: 'PH', label: 'US → Philippines',      subtitle: '~$42B/yr from all countries (2025)',    estimated: true,  currencyCode: 'PHP' },
    { from: 'US', to: 'BR', label: 'US → Brazil',           subtitle: '~$4.8B/yr from all countries (2025)',   estimated: false, currencyCode: 'BRL' },
    { from: 'US', to: 'TR', label: 'US → Turkey',           subtitle: '~$1B/yr from all countries (2024)',     estimated: true,  currencyCode: 'TRY' },
    { from: 'US', to: 'GT', label: 'US → Guatemala',        subtitle: '~$22B/yr from all countries (2024)',    estimated: false, currencyCode: 'GTQ' },
    { from: 'US', to: 'DO', label: 'US → Dominican Rep.',   subtitle: '~$12B/yr from all countries (2025)',    estimated: false, currencyCode: 'DOP' },
    { from: 'US', to: 'AR', label: 'US → Argentina',        subtitle: '~$0.9B/yr from all countries (2025)',   estimated: false, currencyCode: 'ARS' },
    { from: 'US', to: 'NG', label: 'US → Nigeria',          subtitle: '~$23B/yr from all countries (2025)',    estimated: false, currencyCode: 'NGN' },
    { from: 'US', to: 'ID', label: 'US → Indonesia',        subtitle: '~$18B/yr from all countries (2025)',    estimated: false, currencyCode: 'IDR' },
  ];
}
