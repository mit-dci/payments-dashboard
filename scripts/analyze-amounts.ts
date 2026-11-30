// scripts/analyze-amounts.ts — how cost scales with transfer size.
// Crypto + banks are exact (engine math). Remittance uses the STATIC model
// (remittance.json) because scraped quotes cap at $1,000 — flagged as such.
import { getCorridorCategories, getSupportedCorridors } from '@/data/corridors';
import { calculateCategoryResults } from '@/utils/costCalculator';
import { DEFAULT_FEE_TOGGLES, ComputedCost } from '@/types';
import fxSnap from '../public/data/quotes/fx-current.json';

const INTERBANK: Record<string, number> = {
  MXN: 17.216549, INR: 94.5471, PHP: 60.351497, BRL: 5.0764, TRY: 46.2956,
  GTQ: 7.62406, DOP: 58.780716, VND: 26288.117771, NGN: 1358.26, IDR: 17703.90932,
};
const cryptoMids: Record<string, number> = {};
for (const [k, v] of Object.entries((fxSnap as any).rates ?? {})) {
  const m = (v as any).mid; if (typeof m === 'number' && m > 0) cryptoMids[k] = m;
}
const AMOUNTS = [1000, 5000, 10000];
const f = (n: number, d = 2) => n.toFixed(d);

for (const corr of getSupportedCorridors()) {
  const cur = corr.currencyCode; const ib = INTERBANK[cur] ?? null;
  const { categories } = getCorridorCategories(corr.from, corr.to);
  const crypto = categories.find(c => c.category === 'crypto_routes')!;
  const stablecoinMethods = crypto.methods.filter(method => method.id.startsWith('usdc_') || method.id.startsWith('usdt_'));
  const trad   = categories.find(c => c.category === 'traditional_methods')!;
  const remit  = categories.find(c => c.category === 'remittance_services')!;
  const fxCtx = { cryptoMids, midMarketRate: ib, localCurrency: cur };
  const cheapest = (methods: any[], amount: number, ctx?: any): ComputedCost | null => {
    const r = calculateCategoryResults(methods, { fromCountry: corr.from, toCountry: corr.to, amount }, DEFAULT_FEE_TOGGLES, 3, ctx);
    return r.find(result => result.isAvailable !== false) ?? null;
  };
  console.log(`\n${corr.from}-${corr.to}  ${corr.label}  [${cur}]`);
  console.log(`  amount    CRYPTO(live)            BANK(flat-heavy)        REMIT(static model)`);
  for (const a of AMOUNTS) {
    const c = cheapest(stablecoinMethods, a, fxCtx);
    const b = cheapest(trad.methods, a);
    const r = cheapest(remit.methods, a);
    const fmt = (x: ComputedCost | null) => x ? `$${f(x.totalCost.typical).padStart(8)} ${f(x.totalCost.typical/a*100).padStart(6)}% ${x.methodName.slice(0,12)}` : '   —';
    console.log(`  $${String(a).padStart(6)}  ${fmt(c).padEnd(24)}${fmt(b).padEnd(24)}${fmt(r)}`);
  }
}
