// scripts/fetch-network-fees.ts
//
// Prices the on-chain gas cost of one stablecoin transfer on every chain a
// corridor could actually use, then writes `network-fees-current.json`
// (overwritten) and appends to `network-fees-history.jsonl` one row per
// corridor+asset (its chosen chain), one per priced chain (`kind: "chain"`),
// and one per native asset (`kind: "native"`, ETH/BTC). The current file also
// carries 7-day per-chain stats from that history, which the page uses as the
// fee range around the live value.
//
// Gas only. Exchange withdrawal fees are maintained by hand in
// corridor-overrides.json and are not touched here.
//
// Which chains are eligible comes from public/data/chain-support.json — the
// intersection of what Coinbase can send and what the corridor's off-ramp
// exchange accepts as a deposit. See that file for sources and confidence.
//
// Run with:  npm run fetch:network-fees
//
// Runs hourly in `.github/workflows/fetch-fx-rates.yml`, alongside the FX
// fetch. DATA_OUT can override the output directory for local testing.

import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

import { fetchNetworkFeeSnapshot, type ChainGasQuote } from './lib/gas';
import { loadChainSupport, resolveRoutes } from './lib/chain-support';

const OUT_DIR = path.resolve(process.env.DATA_OUT ?? 'public/data/quotes');
const CURRENT_OUT = path.join(OUT_DIR, 'network-fees-current.json');
const HISTORY_OUT = path.join(OUT_DIR, 'network-fees-history.jsonl');

interface RouteOutput {
  offRamp: string;
  offRampLabel: string;
  asset: string;
  /** Cheapest chain both legs support, and what it costs right now. */
  chain: string | null;
  transferFeeUSD: number | null;
  /**
   * Every viable chain, cheapest first. Measured chains sort ahead of
   * documented constants (`estimated`), which only win if nothing else is
   * priced: a hand-set Tempo figure should not out-rank a live gas market.
   */
  options: Array<{ chain: string; transferFeeUSD: number; estimated?: boolean }>;
  /**
   * Chains the off-ramp accepts but Coinbase cannot send on, with what they
   * would have cost — this is where the "cheap rail exists but is unreachable"
   * story lives (e.g. TRC-20 USDT into Luno or CoinDCX).
   */
  unreachable: Array<{ chain: string; transferFeeUSD: number | null; reason: string }>;
  unverified: boolean;
  confidenceNote?: string;
}

function priceOf(chains: Record<string, ChainGasQuote>, chainId: string): number | null {
  const q = chains[chainId];
  return q ? q.transferFeeUSD : null;
}

const STATS_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

interface FeeStats {
  samples: number;
  p10: number;
  median: number;
  p90: number;
}

function quantile(sorted: number[], q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];
}

/**
 * Per-chain 7-day fee distribution from the history file plus this run.
 * Rows before per-chain logging only recorded each route's chosen chain, so
 * those are folded in too (deduplicated per timestamp) to keep a full window.
 */
async function chainStats(
  now: Date,
  current: Record<string, ChainGasQuote>,
): Promise<Record<string, FeeStats>> {
  const since = now.getTime() - STATS_WINDOW_MS;
  const byChain = new Map<string, Map<string, number>>();
  const add = (chain: string, ts: string, fee: number) => {
    if (!byChain.has(chain)) byChain.set(chain, new Map());
    byChain.get(chain)!.set(ts, fee);
  };

  try {
    const lines = readline.createInterface({ input: createReadStream(HISTORY_OUT), crlfDelay: Infinity });
    for await (const line of lines) {
      if (!line.trim()) continue;
      const row = JSON.parse(line) as { ts?: string; kind?: string; chain?: string | null; feeUSD?: number | null };
      if (row.kind === 'native' || !row.ts || !row.chain || typeof row.feeUSD !== 'number') continue;
      if (new Date(row.ts).getTime() < since) continue;
      add(row.chain, row.ts, row.feeUSD);
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  for (const q of Object.values(current)) add(q.chainId, now.toISOString(), q.transferFeeUSD);

  const out: Record<string, FeeStats> = {};
  for (const [chain, samples] of byChain) {
    const sorted = [...samples.values()].sort((a, b) => a - b);
    out[chain] = {
      samples: sorted.length,
      p10: quantile(sorted, 0.1),
      median: quantile(sorted, 0.5),
      p90: quantile(sorted, 0.9),
    };
  }
  return out;
}

async function main() {
  const support = loadChainSupport();
  const snapshot = await fetchNetworkFeeSnapshot();
  const routes = resolveRoutes('coinbase');

  const routeOutput: Record<string, Record<string, RouteOutput>> = {};

  for (const route of routes) {
    const priced = route.viableChains
      .flatMap((chain) => {
        const q = snapshot.chains[chain];
        if (!q) return [];
        return [{ chain, transferFeeUSD: q.transferFeeUSD, ...(q.estimated ? { estimated: true } : {}) }];
      })
      .sort((a, b) =>
        Number(!!a.estimated) - Number(!!b.estimated) || a.transferFeeUSD - b.transferFeeUSD,
      );

    const unreachable = route.blockedByOnRamp.map((chain) => ({
      chain,
      transferFeeUSD: priceOf(snapshot.chains, chain),
      reason: `Coinbase cannot send ${route.asset} on ${chain}`,
    }));

    routeOutput[route.corridorKey] ??= {};
    routeOutput[route.corridorKey][route.asset] = {
      offRamp: route.offRampId,
      offRampLabel: route.offRampLabel,
      asset: route.asset,
      chain: priced[0]?.chain ?? null,
      transferFeeUSD: priced[0]?.transferFeeUSD ?? null,
      options: priced,
      unreachable,
      unverified: route.unverified,
      ...(route.confidenceNote ? { confidenceNote: route.confidenceNote } : {}),
    };
  }

  const stats7d = await chainStats(new Date(snapshot.generatedAt), snapshot.chains);

  const payload = {
    generatedAt: snapshot.generatedAt,
    basis:
      'Protocol gas for a single stablecoin transfer. This is NOT what a sender pays: ' +
      'Coinbase bills its own number (observed 2026-10-05 in its send flow: USDC free on ' +
      'every network except Ethereum (~$0.33); USDT ~$0.46 on Ethereum (~1.33x this gas) ' +
      'and ~$0.02 on Polygon). The page applies that model from chain-support.json ' +
      '(onRamp.coinbase.sendFees). Excludes exchange withdrawal fees, set commercially.',
    chainSupportVerifiedAt: support.verifiedAt,
    chains: snapshot.chains,
    stats7d,
    nativeAssets: snapshot.nativeAssets,
    routes: routeOutput,
    ...(snapshot.errors.length ? { errors: snapshot.errors } : {}),
  };

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(CURRENT_OUT, JSON.stringify(payload, null, 2) + '\n');

  const ts = snapshot.generatedAt;
  const historyLines = [
    ...Object.entries(routeOutput).flatMap(([corridorKey, assets]) =>
      Object.values(assets).map((r) =>
        JSON.stringify({
          ts,
          corridor: corridorKey,
          asset: r.asset,
          offRamp: r.offRamp,
          chain: r.chain,
          feeUSD: r.transferFeeUSD,
        }),
      ),
    ),
    // Every priced chain, not just each route's winner, so per-chain history
    // (and the stats above) cover chains no route currently picks.
    ...Object.values(snapshot.chains).map((q) =>
      JSON.stringify({ ts, kind: 'chain', chain: q.chainId, feeUSD: q.transferFeeUSD, ...(q.estimated ? { estimated: true } : {}) }),
    ),
    ...Object.values(snapshot.nativeAssets).map((n) =>
      JSON.stringify({ ts, kind: 'native', asset: n.asset, chain: n.chainId, feeUSD: n.transferFeeUSD }),
    ),
  ].join('\n');
  if (historyLines) await fs.appendFile(HISTORY_OUT, historyLines + '\n');

  // ---- report ----------------------------------------------------------
  console.log(`network fees @ ${snapshot.generatedAt}\n`);
  console.log('Per-chain gas for one stablecoin transfer:');
  for (const q of Object.values(snapshot.chains).sort((a, b) => a.transferFeeUSD - b.transferFeeUSD)) {
    const gwei = q.gasPriceGwei !== null ? ` (${q.gasPriceGwei.toFixed(4)} gwei)` : '';
    const est = q.estimated ? '  [estimate]' : '';
    console.log(`  ${q.label.padEnd(14)} $${q.transferFeeUSD.toFixed(4)}${gwei}${est}`);
  }

  console.log('\nNative-asset sends:');
  for (const n of Object.values(snapshot.nativeAssets)) {
    console.log(`  ${n.asset.padEnd(14)} $${n.transferFeeUSD.toFixed(4)}  (${n.method})`);
  }

  console.log('\nPer-corridor routing:');
  for (const [corridorKey, assets] of Object.entries(routeOutput)) {
    console.log(`  ${corridorKey}`);
    for (const r of Object.values(assets)) {
      if (r.chain === null) {
        console.log(`    ${r.asset}: NO VIABLE CHAIN via ${r.offRampLabel}`);
        continue;
      }
      const flag = r.unverified ? '  [unverified support]' : '';
      const alts = r.options
        .slice(1)
        .map((o) => `${o.chain} $${o.transferFeeUSD.toFixed(4)}`)
        .join(', ');
      console.log(
        `    ${r.asset}: ${r.chain} $${r.transferFeeUSD!.toFixed(4)} via ${r.offRampLabel}${flag}`,
      );
      if (alts) console.log(`        alternatives: ${alts}`);
      for (const u of r.unreachable) {
        const cost = u.transferFeeUSD !== null ? `$${u.transferFeeUSD.toFixed(4)}` : 'n/a';
        console.log(`        unreachable: ${u.chain} (${cost}) — ${u.reason}`);
      }
    }
  }

  if (snapshot.errors.length) {
    console.log(`\nerrors (${snapshot.errors.length}):`);
    for (const { chainId, error } of snapshot.errors) console.log(`  ${chainId}: ${error}`);
  }

  const pricedChains = Object.keys(snapshot.chains).length;
  if (pricedChains === 0) {
    console.error('fetch-network-fees: no chains priced; aborting');
    process.exit(1);
  }
  console.log(
    `\nfetch-network-fees: ${pricedChains} chains → ${path.relative(process.cwd(), CURRENT_OUT)}`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
