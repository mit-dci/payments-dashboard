// scripts/fetch-fx-rates.ts
//
// Fetches sell-side stablecoin/local-currency bids from public exchange books,
// plus interbank USD→local
// (exchangerate.fun, open.er-api.com fallback), then writes `fx-current.json`
// (overwritten) and appends one compact row per pair — including the
// interbank rate recorded at fetch time — to `fx-history.jsonl`. The page
// benchmarks the stablecoin bids against that same `interbank` snapshot.
//
// Run with:  npm run fetch:fx-rates
//
// A GitHub Action (`.github/workflows/fetch-fx-rates.yml`) runs this hourly
// and commits the refreshed files straight to `main`. DATA_OUT can override
// the output directory (defaults to `public/data/quotes`) for local testing.

import fs from 'node:fs/promises';
import path from 'node:path';

import {
  fetchStablecoinFxSnapshot,
  type StablecoinFxRate,
} from './lib/exchange-bids';
import { fetchInterbankRates, isFreshEnoughToPair } from './lib/interbank';

const OUT_DIR = path.resolve(process.env.DATA_OUT ?? 'public/data/quotes');
const CURRENT_OUT = path.join(OUT_DIR, 'fx-current.json');
const HISTORY_OUT = path.join(OUT_DIR, 'fx-history.jsonl');

async function main() {
  console.log('Stablecoin FX: exchange public sell-side order books');

  const [bidSnapshot, fetchedInterbank] = await Promise.all([
    fetchStablecoinFxSnapshot(),
    fetchInterbankRates().catch((e) => {
      console.warn(`interbank fetch failed: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }),
  ]);
  // Only keep a snapshot from roughly the same moment as the stablecoin bids;
  // the page compares the two, so a stale benchmark would show market drift
  // as stablecoin premium.
  const interbank = isFreshEnoughToPair(fetchedInterbank, new Date(bidSnapshot.generatedAt))
    ? fetchedInterbank
    : null;
  if (interbank) {
    console.log(`interbank: ${interbank.source} @ ${interbank.generatedAt}`);
  } else if (fetchedInterbank) {
    console.warn(`interbank: ${fetchedInterbank.source} snapshot from ${fetchedInterbank.generatedAt} is too old to pair; omitted`);
  }

  const rates: Record<string, StablecoinFxRate> = bidSnapshot.rates;
  const pairCount = Object.keys(rates).length;
  if (pairCount === 0) throw new Error('No stablecoin pairs succeeded; preserving the previous snapshot');

  const payload = {
    generatedAt: bidSnapshot.generatedAt,
    source: bidSnapshot.source,
    ...(interbank ? { interbank } : {}),
    rates,
  };

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(CURRENT_OUT, JSON.stringify(payload, null, 2) + '\n');

  // The same interbank snapshot is what the page benchmarks these bids against
  // (fx-current.json `interbank`), so history records the exact pairing shown.
  const historyLines = Object.entries(rates)
    .map(([key, r]) => {
      const [market, pair] = key.split(':');
      const currency = pair.split('-')[1];
      const interbankRate = interbank?.rates[currency] ?? null;
      return JSON.stringify({ ts: r.timestamp, pair, mid: r.mid, bid: r.mid, priceType: r.priceType, exchangeId: r.exchangeId, source: r.source, market, interbankRate, bidDepthBase: r.bidDepthBase ?? null });
    })
    .join('\n');
  if (historyLines) {
    await fs.appendFile(HISTORY_OUT, historyLines + '\n');
  }

  console.log(
    `fetch-fx-rates: ${pairCount} stablecoin/local keys via public exchange books → ${path.relative(process.cwd(), CURRENT_OUT)}`,
  );
  if (interbank) {
    console.log(
      `  interbank: ${Object.keys(interbank.rates).length} currencies via ${interbank.source} @ ${interbank.generatedAt}`,
    );
    for (const [code, rate] of Object.entries(interbank.rates)) {
      console.log(`    USD/${code}: ${rate}`);
    }
  }
  for (const [key, r] of Object.entries(rates)) {
    console.log(`  ${key}: bid=${r.mid} (${r.source}/${r.exchangeId}, ${r.timestamp})`);
  }
  if (bidSnapshot.errors.length) {
    console.log(`errors (${bidSnapshot.errors.length}):`);
    for (const { key, error } of bidSnapshot.errors) {
      console.log(`  ${key}: ${error}`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
