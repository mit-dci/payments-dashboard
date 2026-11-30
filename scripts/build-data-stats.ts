// scripts/build-data-stats.ts
//
// Summarises the append-only history files and the current remittance quotes
// into a small `public/data/quotes/data-stats.json` the site can import: row
// counts, distinct run counts, first/last timestamps, and per-provider quote
// coverage. The sources are megabytes — too big to ship to the browser just
// to count them.
//
// Run with:  npm run build:data-stats
//
// Runs after the fetches in `.github/workflows/fetch-fx-rates.yml` (hourly) and
// `scrape-quotes.yml` (weekly), and is committed alongside their output.

import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const QUOTES_DIR = path.join(process.cwd(), 'public', 'data', 'quotes');

interface HistoryStats {
  rows: number;
  /** Distinct pipeline runs that wrote to this file (see `runKey`). */
  snapshots: number;
  firstTs: string | null;
  lastTs: string | null;
}

/**
 * `runKey` maps a row timestamp to its pipeline run. FX and gas rows share one
 * timestamp per hourly run; remittance rows are stamped per request, so a
 * scrape run is a calendar day.
 */
async function summarise(file: string, tsField: string, runKey: (ts: string) => string = (ts) => ts): Promise<HistoryStats> {
  const stats: HistoryStats = { rows: 0, snapshots: 0, firstTs: null, lastTs: null };
  const runs = new Set<string>();
  const lines = readline.createInterface({ input: createReadStream(path.join(QUOTES_DIR, file)), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    stats.rows++;
    let ts: unknown;
    try {
      ts = (JSON.parse(line) as Record<string, unknown>)[tsField];
    } catch {
      continue;
    }
    if (typeof ts !== 'string') continue;
    runs.add(runKey(ts));
    if (!stats.firstTs || ts < stats.firstTs) stats.firstTs = ts;
    if (!stats.lastTs || ts > stats.lastTs) stats.lastTs = ts;
  }
  stats.snapshots = runs.size;
  return stats;
}

interface QuoteRow {
  corridor: string;
  sendAmount: number;
  payIn: string;
  payOut: string;
  payInCategory: string;
  payOutCategory: string;
}

const PROVIDERS = [
  { id: 'wise', name: 'Wise' },
  { id: 'western_union', name: 'Western Union' },
];

async function summariseQuotes() {
  const all: QuoteRow[] = [];
  const providers = [];
  for (const { id, name } of PROVIDERS) {
    const file = JSON.parse(await fs.readFile(path.join(QUOTES_DIR, 'remittance-current', `${id}.json`), 'utf8')) as { generatedAt: string; quotes: QuoteRow[] };
    all.push(...file.quotes);
    providers.push({
      id,
      name,
      quotes: file.quotes.length,
      corridors: new Set(file.quotes.map((q) => q.corridor)).size,
      amounts: Array.from(new Set(file.quotes.map((q) => q.sendAmount))).sort((a, b) => a - b),
      /** Distinct pay-in × payout products this provider offers. */
      options: new Set(file.quotes.map((q) => `${q.payIn}>${q.payOut}`)).size,
      generatedAt: file.generatedAt,
    });
  }
  return {
    providers,
    quotes: all.length,
    payInMethods: new Set(all.map((q) => q.payInCategory)).size,
    payOutMethods: new Set(all.map((q) => q.payOutCategory)).size,
  };
}

async function main() {
  const out = {
    generatedAt: new Date().toISOString(),
    remittanceQuotes: await summariseQuotes(),
    history: {
      fx: await summarise('fx-history.jsonl', 'ts'),
      networkFees: await summarise('network-fees-history.jsonl', 'ts'),
      remittance: await summarise('remittance-history.jsonl', 'fetchedAt', (ts) => ts.slice(0, 10)),
    },
  };
  const dest = path.join(QUOTES_DIR, 'data-stats.json');
  await fs.writeFile(dest, JSON.stringify(out, null, 2) + '\n');
  const h = out.history;
  console.log(`data-stats: fx ${h.fx.rows} rows / ${h.fx.snapshots} runs, network ${h.networkFees.rows} / ${h.networkFees.snapshots}, remittance ${h.remittance.rows} / ${h.remittance.snapshots} → ${path.relative(process.cwd(), dest)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
