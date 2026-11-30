// What the site tracks and how fresh it is, derived from the data files the
// pipeline commits — nothing here is typed in by hand. Used by the /data page.
// Quote and history counts come pre-summarised in data-stats.json
// (scripts/build-data-stats.ts); the raw files are megabytes.

import fxCurrent from '../../public/data/quotes/fx-current.json';
import networkFees from '../../public/data/quotes/network-fees-current.json';
import chainSupport from '../../public/data/chain-support.json';
import dataStats from '../../public/data/quotes/data-stats.json';
import { getSupportedCorridors } from './corridors';
import { latestIso } from './freshness';

interface ExchangeEntry {
  label: string;
  corridors?: string[];
  sourceType?: string;
  confidence?: string;
  verifiedAt?: string;
}

const corridors = getSupportedCorridors();
const { providers, quotes, payInMethods, payOutMethods } = dataStats.remittanceQuotes;

const cs = chainSupport as unknown as {
  verifiedAt?: string;
  onRamp: Record<string, ExchangeEntry>;
  offRamp: Record<string, ExchangeEntry>;
};

const exchanges = [
  ...Object.entries(cs.onRamp).map(([id, e]) => ({ id, role: 'Buys stablecoins (US)', ...e })),
  ...Object.entries(cs.offRamp).map(([id, e]) => ({ id, role: `Sells for local currency (${(e.corridors ?? []).map((c) => c.replace('US-', '')).join(', ')})`, ...e })),
];

const fx = fxCurrent as { generatedAt?: string; source?: string; interbank?: { generatedAt?: string; rates?: Record<string, number> }; rates?: Record<string, { source?: string }> };
const pairKeys = Object.keys(fx.rates ?? {});

const nf = networkFees as unknown as { generatedAt?: string; chains?: Record<string, { label?: string; estimated?: boolean }> };
const chains = Object.entries(nf.chains ?? {}).map(([id, c]) => ({ id, label: c.label ?? id, estimated: !!c.estimated }));

const history = dataStats.history;

export const DATA_COVERAGE = {
  corridors: corridors.length,
  currencies: new Set(corridors.map((c) => c.currencyCode)).size,
  providers,
  quotes,
  payInMethods,
  payOutMethods,
  productOptions: providers.reduce((n, p) => n + p.options, 0),
  exchanges,
  pairs: pairKeys.length,
  priceSources: Array.from(new Set(pairKeys.map((k) => fx.rates?.[k]?.source ?? k.split(':')[0]))),
  chains,
  liveChains: chains.filter((c) => !c.estimated).length,
  historyRows: history.fx.rows + history.networkFees.rows + history.remittance.rows,
  history,
  trackingSince: [history.fx.firstTs, history.networkFees.firstTs, history.remittance.firstTs]
    .filter((x): x is string => !!x)
    .sort()[0] ?? null,
  chainSupportVerifiedAt: cs.verifiedAt ?? null,
  updated: {
    prices: fx.generatedAt ?? null,
    interbank: fx.interbank?.generatedAt ?? null,
    gas: nf.generatedAt ?? null,
    quotes: latestIso(...providers.map((p) => p.generatedAt)),
  },
};
