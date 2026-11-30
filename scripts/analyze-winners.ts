// scripts/analyze-winners.ts
// (1) Verify each corridor's USDC/USDT live-FX pair resolves to the right
//     local currency. (2) Winner per amount
//     [200,500,1000,5000,10000] across ALL methods.
// Report -> stderr. Run: npx tsx --tsconfig tsconfig.json scripts/analyze-winners.ts 1>/dev/null
import * as wise from '../src/adapters/wise';
import * as wu from '../src/adapters/westernUnion';
import { getCorridorCategories } from '@/data/corridors';
import { calculateCategoryResults } from '@/utils/costCalculator';
import { getRemittanceComputed, type RemittanceQuote } from '@/data/remittanceQuotes';
import { DEFAULT_FEE_TOGGLES } from '@/types';
import fxSnap from '../public/data/quotes/fx-current.json';
import wiseFile from '../public/data/quotes/remittance-current/wise.json';
import wuFile from '../public/data/quotes/remittance-current/western_union.json';
import { writeFileSync } from 'node:fs';

const ALL_QUOTES: RemittanceQuote[] = [
  ...(wiseFile.quotes as RemittanceQuote[]),
  ...(wuFile.quotes as RemittanceQuote[]),
];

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
const SCRAPED = [200, 500, 1000];
const LIVE = [5000, 10000];
const ALL_AMTS = [...SCRAPED, ...LIVE];
const WISE_KEEP = new Set(['BANK_TRANSFER','DEBIT','CREDIT','APPLE_PAY','GOOGLE_PAY','BALANCE','PISP','SWIFT']);
const WU_KEEP = new Set(['CC','DC','AC','AR']);
const STABLE = new Set(['USDC','USDT','DAI','PYUSD','USDP']);

const mids: Record<string, number> = {};
for (const [k, v] of Object.entries((fxSnap as any).rates ?? {})) {
  const m = (v as any).mid; if (typeof m === 'number' && m > 0) mids[k] = m;
}
const allIn = (send: number, fee: number, recv: number, mid: number) => fee + (send * mid - recv) / mid;

async function main() {
  const ib: Record<string, number> = await fetch('https://api.exchangerate.fun/latest?base=USD')
    .then(r => r.json()).then((d: any) => d.rates ?? {});

  // ── (2) USDC / USDT FX-pair verification ──────────────────────────────────
  log('===== USDC / USDT live-FX pair check (does quote ccy == corridor local ccy?) =====');
  log(`corr   stable  resolved fxRateSource     quoteCcy  local  match  mid        interbank  premium%`);
  for (const c of CORRIDORS) {
    const cats = getCorridorCategories('US', c.t2).categories;
    const crypto = cats.find(x => x.category === 'crypto_routes')!.methods;
    for (const id of ['usdc_base_ach', 'usdt_eth_ach', 'usdc_arb_ach_bitcoinvn']) {
      const m = crypto.find(x => x.id === id);
      if (!m?.fxRateSource) continue;
      const [base, quote] = m.fxRateSource.instrument.split('-');
      const key = `${m.fxRateSource.market}:${m.fxRateSource.instrument}`;
      const mid = mids[key];
      const interbank = ib[c.cur];
      const match = quote === c.cur && STABLE.has(base);
      const prem = (match && mid && interbank) ? ((interbank - mid) / interbank * 100) : NaN;
      log(`${c.key} ${base.padEnd(6)} ${key.padEnd(24)} ${quote.padEnd(8)} ${c.cur.padEnd(6)} ${String(match).padEnd(6)} ${(mid ?? NaN).toFixed(4).padStart(10)} ${(interbank ?? NaN).toFixed(4).padStart(10)} ${Number.isNaN(prem) ? '   n/a' : prem.toFixed(3).padStart(7)}`);
    }
  }

  // ── (3) Winner per amount ─────────────────────────────────────────────────
  const out: any = {};
  for (const c of CORRIDORS) {
    const mid = ib[c.cur];
    const cats = getCorridorCategories('US', c.t2).categories;
    const engineMethods = (catId: string) => {
      const methods = cats.find(x => x.category === catId)?.methods ?? [];
      return catId === 'crypto_routes'
        ? methods.filter(method => method.id.startsWith('usdc_') || method.id.startsWith('usdt_'))
        : methods;
    };
    out[c.key] = { cur: c.cur, interbank: mid, byAmount: {} };

    for (const amt of ALL_AMTS) {
      const items: Array<{ cat: string; name: string; total: number }> = [];
      const eng = (catId: string, fxCtx?: any) =>
        calculateCategoryResults(engineMethods(catId), { fromCountry: 'US', toCountry: c.t2, amount: amt }, DEFAULT_FEE_TOGGLES, 3, fxCtx)
          .filter(r => r.isAvailable !== false)
          .forEach(r => items.push({ cat: catId === 'crypto_routes' ? 'CRYPTO' : catId === 'traditional_methods' ? 'BANK' : 'WALLET', name: r.methodName, total: r.totalCost.typical }));
      eng('crypto_routes', { cryptoMids: mids, midMarketRate: mid, localCurrency: c.cur });
      eng('traditional_methods');
      eng('digital_wallets');

      if (SCRAPED.includes(amt)) {
        for (const r of getRemittanceComputed(ALL_QUOTES, c.key, amt, mid)) items.push({ cat: 'REMIT', name: r.methodName, total: r.totalCost.typical });
      } else {
        try { (await wise.fetchQuotes({ senderCountry: 'US', senderCurrency: 'USD', receiverCountry: c.t2, receiverCurrency: c.cur }, amt))
          .filter(q => WISE_KEEP.has(q.payIn)).forEach(q => items.push({ cat: 'REMIT', name: `Wise ${q.payIn}`, total: allIn(q.sendAmount, q.feeUSD, q.receiveAmount, mid) })); } catch {}
        await sleep(400);
        try { (await wu.fetchQuotes({ senderCountry: 'US', senderCurrency: 'USD', senderState: 'MA', receiverCountry: c.t2, receiverCurrency: c.cur }, amt))
          .filter(q => WU_KEEP.has(q.fundIn)).forEach(q => items.push({ cat: 'REMIT', name: `WU ${q.fundIn}->${q.fundOut}`, total: allIn(q.sendAmount, q.feeUSD, q.receiveAmount, mid) })); } catch {}
        await sleep(400);
      }
      const valid = items.filter(i => Number.isFinite(i.total)).sort((a, b) => a.total - b.total);
      const cheapestCrypto = valid.filter(i => i.cat === 'CRYPTO')[0] ?? null;
      const cheapestRemit = valid.filter(i => i.cat === 'REMIT')[0] ?? null;
      out[c.key].byAmount[amt] = { winner: valid[0] ?? null, runnerUp: valid[1] ?? null, crypto: cheapestCrypto, remit: cheapestRemit, n: valid.length };
      log(`  ${c.key} $${amt} winner=${valid[0]?.cat} ${valid[0]?.name?.slice(0,18)} $${valid[0]?.total.toFixed(2)}`);
    }
  }
  writeFileSync('/tmp/winners.json', JSON.stringify(out, null, 2));

  // ── report table ──
  const pc = (n: number, a: number) => (n / a * 100).toFixed(2) + '%';
  log('\n===== WINNER PER AMOUNT (cheapest across crypto/bank/wallet/remittance) =====');
  for (const [key, c] of Object.entries(out) as any) {
    log(`\n${key} [${c.cur}]`);
    log(`  amount    WINNER (cat · method · cost · %)                         vs cheapest crypto / cheapest remit`);
    for (const a of ALL_AMTS) {
      const x = c.byAmount[a];
      if (!x?.winner) { log(`  $${String(a).padStart(6)}  — no data —`); continue; }
      const w = x.winner;
      const cr = x.crypto ? `crypto ${x.crypto.name.slice(0,14)} $${x.crypto.total.toFixed(2)} (${pc(x.crypto.total,a)})` : 'crypto —';
      const rm = x.remit ? `remit ${x.remit.name.slice(0,16)} $${x.remit.total.toFixed(2)} (${pc(x.remit.total,a)})` : 'remit —';
      log(`  $${String(a).padStart(6)}  ${(w.cat+' '+w.name).slice(0,32).padEnd(33)} $${w.total.toFixed(2).padStart(8)} ${pc(w.total,a).padStart(7)}   | ${cr}  |  ${rm}`);
    }
  }
  log('\n[wrote /tmp/winners.json]');
}
main().catch(e => { log('FATAL ' + e); process.exit(1); });
