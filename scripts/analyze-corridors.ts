// scripts/analyze-corridors.ts
// One-off research script: drives the REAL cost engine to tabulate per-corridor
// comparisons. Not part of the app. Run: npx tsx --tsconfig tsconfig.json scripts/analyze-corridors.ts
import { getCorridorCategories, getSupportedCorridors } from '@/data/corridors';
import { calculateCategoryResults } from '@/utils/costCalculator';
import { getRemittanceComputed, type RemittanceQuote } from '@/data/remittanceQuotes';
import { DEFAULT_FEE_TOGGLES, ComputedCost } from '@/types';
import fxSnap from '../public/data/quotes/fx-current.json';
import wiseFile from '../public/data/quotes/remittance-current/wise.json';
import wuFile from '../public/data/quotes/remittance-current/western_union.json';

const ALL_QUOTES: RemittanceQuote[] = [
  ...(wiseFile.quotes as RemittanceQuote[]),
  ...(wuFile.quotes as RemittanceQuote[]),
];

// Interbank USD→local snapshot from exchangerate.fun (the app's live source),
// captured 2026-06-15 (unix 1781571600). Pinned here for reproducibility.
const INTERBANK: Record<string, number> = {
  MXN: 17.216549, INR: 94.5471, PHP: 60.351497, BRL: 5.0764, TRY: 46.2956,
  GTQ: 7.62406, DOP: 58.780716, VND: 26288.117771, NGN: 1358.26, IDR: 17703.90932,
};

const cryptoMids: Record<string, number> = {};
for (const [k, v] of Object.entries((fxSnap as any).rates ?? {})) {
  const m = (v as any).mid;
  if (typeof m === 'number' && m > 0) cryptoMids[k] = m;
}

const CAT_LABEL: Record<string, string> = {
  traditional_methods: 'BANK', digital_wallets: 'WALLET',
  remittance_services: 'REMIT', crypto_routes: 'CRYPTO',
};

function feeSplit(c: ComputedCost) {
  let flat = 0, fx = 0, other = 0;
  for (const b of c.feeBreakdown) {
    if (b.feeCategory === 'fx') fx += b.typicalCost;
    else if (b.feeCategory === 'flat') flat += b.typicalCost;
    else other += b.typicalCost; // onramp/offramp/network
  }
  return { flat, fx, other };
}

const AMOUNTS = [200, 1000];
const corridors = getSupportedCorridors();
const out: any = {};

for (const corr of corridors) {
  const key = `${corr.from}-${corr.to}`;
  const cur = corr.currencyCode;
  const interbank = INTERBANK[cur] ?? null;
  const { categories, estimated } = getCorridorCategories(corr.from, corr.to);
  out[key] = { label: corr.label, currency: cur, interbank, estimated, byAmount: {} };

  for (const amount of AMOUNTS) {
    const rows: any[] = [];
    let cryptoStaticBest: number | null = null;
    let cryptoLiveBest: number | null = null;

    for (const cat of categories) {
      if (cat.category === 'remittance_services') {
        const q = getRemittanceComputed(ALL_QUOTES, key, amount, interbank);
        for (const r of q) {
          const s = feeSplit(r);
          rows.push({ cat: 'REMIT', name: r.methodName, total: r.totalCost.typical,
            flat: s.flat, fx: s.fx, other: s.other, speed: r.speed });
        }
        continue;
      }
      const methods = cat.category === 'crypto_routes'
        ? cat.methods.filter(method => method.id.startsWith('usdc_') || method.id.startsWith('usdt_'))
        : cat.methods;
      // Live estimated rates are required for stablecoins; there is no zero-FX fallback.
      const live = calculateCategoryResults(methods,
        { fromCountry: corr.from, toCountry: corr.to, amount },
        DEFAULT_FEE_TOGGLES, 3, { cryptoMids, midMarketRate: interbank, localCurrency: cur })
        .filter(result => result.isAvailable !== false);
      const stat = calculateCategoryResults(methods,
        { fromCountry: corr.from, toCountry: corr.to, amount },
        DEFAULT_FEE_TOGGLES, 3)
        .filter(result => result.isAvailable !== false);
      const statById = new Map(stat.map(r => [r.methodId, r.totalCost.typical]));
      for (const r of live) {
        const s = feeSplit(r);
        rows.push({ cat: CAT_LABEL[cat.category], name: r.methodName, total: r.totalCost.typical,
          flat: s.flat, fx: s.fx, other: s.other, speed: r.speed,
          staticTotal: statById.get(r.methodId) });
      }
      if (cat.category === 'crypto_routes') {
        for (const r of live)  cryptoLiveBest   = cryptoLiveBest   === null ? r.totalCost.typical : Math.min(cryptoLiveBest, r.totalCost.typical);
        for (const r of stat) cryptoStaticBest = cryptoStaticBest === null ? r.totalCost.typical : Math.min(cryptoStaticBest, r.totalCost.typical);
      }
    }
    rows.sort((a, b) => a.total - b.total);
    out[key].byAmount[amount] = { rows, cryptoStaticBest, cryptoLiveBest };
  }
}

// ---- Human-readable report ----
const f = (n: number | null | undefined, d = 2) => n === null || n === undefined ? '  —  ' : n.toFixed(d);
for (const [key, c] of Object.entries(out) as any) {
  console.log(`\n${'='.repeat(78)}\n${key}  ${c.label}   [${c.currency}, interbank=${f(c.interbank,4)}]  estimated=${c.estimated}`);
  for (const amount of AMOUNTS) {
    const A = c.byAmount[amount];
    console.log(`\n  --- $${amount} sent ---  (n=${A.rows.length} methods)   cryptoBest static=$${f(A.cryptoStaticBest)} live=$${f(A.cryptoLiveBest)}`);
    console.log(`  ${'CAT'.padEnd(7)}${'METHOD'.padEnd(34)}${'TOTAL'.padStart(8)}${'%'.padStart(7)}${'flat'.padStart(8)}${'fx'.padStart(8)}${'ramp'.padStart(8)}  ${'staticTot'.padStart(9)}`);
    for (const r of A.rows) {
      const pct = (r.total / amount) * 100;
      console.log(`  ${r.cat.padEnd(7)}${r.name.slice(0,33).padEnd(34)}${f(r.total).padStart(8)}${f(pct).padStart(7)}${f(r.flat).padStart(8)}${f(r.fx).padStart(8)}${f(r.other).padStart(8)}  ${(r.staticTotal!==undefined?f(r.staticTotal):'').padStart(9)}`);
    }
    const cheapest = A.rows[0], dearest = A.rows[A.rows.length - 1];
    console.log(`  >> cheapest: ${cheapest.cat} ${cheapest.name} $${f(cheapest.total)} (${f(cheapest.total/amount*100)}%)`);
    console.log(`  >> dearest : ${dearest.cat} ${dearest.name} $${f(dearest.total)} (${f(dearest.total/amount*100)}%)  spread=$${f(dearest.total-cheapest.total)}`);
  }
}

// dump JSON for downstream use
import { writeFileSync } from 'node:fs';
writeFileSync('/tmp/corridor-analysis.json', JSON.stringify(out, null, 2));
console.log('\n[wrote /tmp/corridor-analysis.json]');
