// scripts/analyze-remit-scale.ts — pull REAL Wise/WU quotes at
// $1k/$5k/$10k and compare against crypto (engine). Writes /tmp only.
// Report goes to stderr; run with:  npx tsx --tsconfig tsconfig.json scripts/analyze-remit-scale.ts 1>/dev/null
import * as wise from '../src/adapters/wise';
import * as wu from '../src/adapters/westernUnion';
import { getCorridorCategories } from '@/data/corridors';
import { calculateCategoryResults } from '@/utils/costCalculator';
import { DEFAULT_FEE_TOGGLES } from '@/types';
import fxSnap from '../public/data/quotes/fx-current.json';
import { writeFileSync } from 'node:fs';

const log = (s: string) => process.stderr.write(s + '\n');
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

const CORRIDORS = [
  { key: 'US-MX', t2: 'MX', cur: 'MXN' },
  { key: 'US-IN', t2: 'IN', cur: 'INR' },
  { key: 'US-PH', t2: 'PH', cur: 'PHP' },
  { key: 'US-BR', t2: 'BR', cur: 'BRL' },
  { key: 'US-TR', t2: 'TR', cur: 'TRY' },
  { key: 'US-GT', t2: 'GT', cur: 'GTQ' },
  { key: 'US-DO', t2: 'DO', cur: 'DOP' },
  { key: 'US-VN', t2: 'VN', cur: 'VND' },
  { key: 'US-NG', t2: 'NG', cur: 'NGN' },
  { key: 'US-ID', t2: 'ID', cur: 'IDR' },
];
const AMOUNTS = [1000, 5000, 10000];
const WISE_KEEP = new Set(['BANK_TRANSFER','DEBIT','CREDIT','APPLE_PAY','GOOGLE_PAY','BALANCE','PISP','SWIFT']);
const WU_KEEP = new Set(['CC','DC','AC','AR']);

const cryptoMids: Record<string, number> = {};
for (const [k, v] of Object.entries((fxSnap as any).rates ?? {})) {
  const m = (v as any).mid; if (typeof m === 'number' && m > 0) cryptoMids[k] = m;
}

// all-in cost (matches quoteToComputed): fee + signed mid-market shortfall
function allInCost(sendAmount: number, feeUSD: number, receiveAmount: number, mid: number) {
  const fxCost = (sendAmount * mid - receiveAmount) / mid;
  return feeUSD + fxCost;
}

async function main() {
  // fresh interbank (same source the app uses), used for BOTH provider FX cost and crypto
  const ib: Record<string, number> = await fetch('https://api.exchangerate.fun/latest?base=USD')
    .then(r => r.json()).then((d: any) => d.rates ?? {});
  log(`interbank fetched: ${JSON.stringify(Object.fromEntries(CORRIDORS.map(c => [c.cur, ib[c.cur]])))}`);

  const out: any = {};
  for (const c of CORRIDORS) {
    const mid = ib[c.cur];
    out[c.key] = { cur: c.cur, interbank: mid, byAmount: {} };
    const cats = getCorridorCategories('US', c.t2).categories;
    const cryptoMethods = cats.find(x => x.category === 'crypto_routes')!.methods
      .filter(method => method.id.startsWith('usdc_') || method.id.startsWith('usdt_'));

    for (const amt of AMOUNTS) {
      const row: any = { wise: null, wu: null, crypto: null };
      // ---- Wise ----
      try {
        const qs = (await wise.fetchQuotes({ senderCountry: 'US', senderCurrency: 'USD', receiverCountry: c.t2, receiverCurrency: c.cur }, amt))
          .filter(q => WISE_KEEP.has(q.payIn));
        row.wise = pick(qs.map(q => ({ rail: q.payIn, cost: allInCost(q.sendAmount, q.feeUSD, q.receiveAmount, mid), recv: q.receiveAmount, fee: q.feeUSD })));
      } catch (e) { row.wise = { err: String(e).slice(0, 60) }; }
      await sleep(400);
      // ---- WU ----
      try {
        const qs = (await wu.fetchQuotes({ senderCountry: 'US', senderCurrency: 'USD', senderState: 'MA', receiverCountry: c.t2, receiverCurrency: c.cur }, amt))
          .filter(q => WU_KEEP.has(q.fundIn));
        row.wu = pick(qs.map(q => ({ rail: `${q.fundIn}->${q.fundOut}`, cost: allInCost(q.sendAmount, q.feeUSD, q.receiveAmount, mid), recv: q.receiveAmount, fee: q.feeUSD })));
      } catch (e) { row.wu = { err: String(e).slice(0, 60) }; }
      await sleep(400);
      // ---- Crypto (engine, live FX) ----
      const cr = calculateCategoryResults(cryptoMethods, { fromCountry: 'US', toCountry: c.t2, amount: amt },
        DEFAULT_FEE_TOGGLES, 3, { cryptoMids, midMarketRate: mid, localCurrency: c.cur });
      const bestStablecoin = cr.find(result => result.isAvailable !== false);
      row.crypto = bestStablecoin ? { rail: bestStablecoin.methodName.slice(0, 16), cost: bestStablecoin.totalCost.typical } : null;
      out[c.key].byAmount[amt] = row;
      log(`  ${c.key} $${amt} done`);
    }
  }
  writeFileSync('/tmp/remit-scale.json', JSON.stringify(out, null, 2));

  // ---- report ----
  const f = (n: number | null | undefined) => (n === null || n === undefined || Number.isNaN(n)) ? '   —  ' : (n >= 0 ? ' ' : '') + n.toFixed(2);
  const pct = (n: number | null | undefined, a: number) => (n === null || n === undefined || Number.isNaN(n)) ? '  — ' : (n / a * 100).toFixed(2) + '%';
  for (const [key, c] of Object.entries(out) as any) {
    log(`\n${key}  [${c.cur}, interbank ${c.interbank?.toFixed(4)}]`);
    log(`  amount   ${'WISE'.padStart(8)}${'%'.padStart(7)}  ${'WU'.padStart(8)}${'%'.padStart(7)}  ${'CRYPTO'.padStart(8)}${'%'.padStart(7)}`);
    for (const a of AMOUNTS) {
      const r = c.byAmount[a];
      const cell = (x: any) => x && typeof x.cost === 'number' ? `${f(x.cost).padStart(8)}${pct(x.cost, a).padStart(7)}` : `${(x?.err ? 'ERR' : '—').padStart(8)}${''.padStart(7)}`;
      log(`  $${String(a).padStart(6)} ${cell(r.wise)}  ${cell(r.wu)}  ${cell(r.crypto)}`);
    }
  }
  log('\n[wrote /tmp/remit-scale.json]');
}
function pick(arr: Array<{ rail: string; cost: number; recv?: number; fee?: number }>) {
  const valid = arr.filter(x => Number.isFinite(x.cost));
  if (!valid.length) return null;
  return valid.reduce((a, b) => b.cost < a.cost ? b : a);
}
main().catch(e => { log('FATAL ' + e); process.exit(1); });
