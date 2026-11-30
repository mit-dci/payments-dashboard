// scripts/analyze-remit-vs-crypto.ts
// Head-to-head: remittance providers (Wise/WU) vs stablecoins (USDC/USDT).
// Remittance numbers reused from /tmp/winners.json (already fetched).
// Crypto recomputed per-method from the engine with the SAME interbank reference.
import { getCorridorCategories } from '@/data/corridors';
import { calculateCategoryResults } from '@/utils/costCalculator';
import { DEFAULT_FEE_TOGGLES } from '@/types';
import fxSnap from '../public/data/quotes/fx-current.json';
import { readFileSync } from 'node:fs';

const log = (s: string) => process.stdout.write(s + '\n');
const W = JSON.parse(readFileSync('/tmp/winners.json', 'utf8'));
const AMTS = [200, 500, 1000, 5000, 10000];
const T2: Record<string, string> = { 'US-MX':'MX','US-IN':'IN','US-PH':'PH','US-BR':'BR','US-TR':'TR','US-GT':'GT','US-DO':'DO','US-VN':'VN','US-NG':'NG','US-ID':'ID' };

const mids: Record<string, number> = {};
for (const [k, v] of Object.entries((fxSnap as any).rates ?? {})) {
  const m = (v as any).mid; if (typeof m === 'number' && m > 0) mids[k] = m;
}
const pc = (n: number, a: number) => (n >= 0 ? '' : '') + (n / a * 100).toFixed(2) + '%';
const cell = (x: { name?: string; total: number } | null, a: number) =>
  x ? `$${x.total.toFixed(2).padStart(8)} ${pc(x.total, a).padStart(7)}` : `${'—'.padStart(8)}        `;

for (const [key, cInfo] of Object.entries(W) as any) {
  const ib = cInfo.interbank;
  const cats = getCorridorCategories('US', T2[key]).categories;
    const cryptoMethods = cats.find((x: any) => x.category === 'crypto_routes')!.methods
      .filter((method: any) => method.id.startsWith('usdc_') || method.id.startsWith('usdt_'));
  log(`\n${key} [${cInfo.cur}, interbank ${ib?.toFixed(4)}]`);
    log(`  amount   ${'REMITTANCE'.padStart(16)}        ${'USDC'.padStart(8)}        ${'USDT'.padStart(8)}        WINNER`);
  for (const a of AMTS) {
    const cr = calculateCategoryResults(cryptoMethods, { fromCountry: 'US', toCountry: T2[key], amount: a },
      DEFAULT_FEE_TOGGLES, 3, { cryptoMids: mids, midMarketRate: ib, localCurrency: cInfo.cur });
    const available = cr.filter(r => r.isAvailable !== false);
    const byPrefix = (p: string) => available.filter(r => r.methodId.startsWith(p)).sort((x, y) => x.totalCost.typical - y.totalCost.typical)[0];
    const usdc = byPrefix('usdc'); const usdt = byPrefix('usdt');
    const remit = W[key].byAmount[a]?.remit ?? null;
    const bestCrypto = available[0] ? { name: available[0].methodName, total: available[0].totalCost.typical } : null;

    // winner among remittance vs crypto ONLY
    const contenders = [remit && { who: 'REMIT', ...remit }, bestCrypto && { who: 'CRYPTO', ...bestCrypto }].filter(Boolean) as any[];
    contenders.sort((x, y) => x.total - y.total);
    const win = contenders[0];
    const winLabel = win ? `${win.who} ${win.name?.slice(0, 20)} ($${win.total.toFixed(2)}, ${pc(win.total, a)})` : '—';

    const remCell = remit ? `$${remit.total.toFixed(2).padStart(7)} ${pc(remit.total, a).padStart(6)} ${remit.name.replace('· ','').slice(0,6)}` : '       —        ';
    log(`  $${String(a).padStart(6)}  ${remCell.padEnd(22)}  ${cell(usdc && {total:usdc.totalCost.typical}, a)}  ${cell(usdt && {total:usdt.totalCost.typical}, a)}  ${winLabel}`);
  }
}
