// Quick test for the Western Union adapter.
// Usage: npx tsx scripts/test-wu-adapter.ts [corridor] [amount1,amount2,...]
// Example: npx tsx scripts/test-wu-adapter.ts US-MX 100,500,1000

import { fetchQuotesForAmounts, type Corridor } from '../src/adapters/westernUnion';

const CORRIDORS: Record<string, Corridor> = {
  'US-MX': { senderCountry: 'US', senderCurrency: 'USD', senderState: 'MA', receiverCountry: 'MX', receiverCurrency: 'MXN' },
  'US-BR': { senderCountry: 'US', senderCurrency: 'USD', senderState: 'MA', receiverCountry: 'BR', receiverCurrency: 'BRL' },
  'US-PH': { senderCountry: 'US', senderCurrency: 'USD', senderState: 'MA', receiverCountry: 'PH', receiverCurrency: 'PHP' },
  'US-IN': { senderCountry: 'US', senderCurrency: 'USD', senderState: 'MA', receiverCountry: 'IN', receiverCurrency: 'INR' },
  'US-TR': { senderCountry: 'US', senderCurrency: 'USD', senderState: 'MA', receiverCountry: 'TR', receiverCurrency: 'TRY' },
  'US-GT': { senderCountry: 'US', senderCurrency: 'USD', senderState: 'MA', receiverCountry: 'GT', receiverCurrency: 'GTQ' },
  'US-DO': { senderCountry: 'US', senderCurrency: 'USD', senderState: 'MA', receiverCountry: 'DO', receiverCurrency: 'DOP' },
  'US-AR': { senderCountry: 'US', senderCurrency: 'USD', senderState: 'MA', receiverCountry: 'AR', receiverCurrency: 'ARS' },
  'US-NG': { senderCountry: 'US', senderCurrency: 'USD', senderState: 'MA', receiverCountry: 'NG', receiverCurrency: 'NGN' },
  'US-ID': { senderCountry: 'US', senderCurrency: 'USD', senderState: 'MA', receiverCountry: 'ID', receiverCurrency: 'IDR' },
};

async function main() {
  const corridorKey = process.argv[2] ?? 'US-MX';
  const amountsArg = process.argv[3] ?? '200,500,1000';

  const corridor = CORRIDORS[corridorKey];
  if (!corridor) {
    console.error(`Unknown corridor: ${corridorKey}. Available: ${Object.keys(CORRIDORS).join(', ')}`);
    process.exit(1);
  }

  const amounts = amountsArg.split(',').map((s) => Number(s.trim())).filter((n) => !isNaN(n));

  console.log(`Fetching WU quotes for ${corridorKey} at amounts: ${amounts.join(', ')}`);
  console.log('---');

  const quotes = await fetchQuotesForAmounts(corridor, amounts);

  console.log(`Got ${quotes.length} quotes total.\n`);

  for (const amt of amounts) {
    const subset = quotes.filter((q) => q.sendAmount === amt);
    console.log(`=== Send $${amt} ===`);
    console.table(
      subset.map((q) => ({
        fundIn: q.fundIn,
        payout: q.fundOut,
        service: q.payoutService,
        fee: q.feeUSD,
        fxRate: q.fxRate,
        receive: q.receiveAmount,
        totalCharged: q.totalChargedUSD,
        speedRaw: q.speedRaw,
        speed: q.speedLabel,
      })),
    );
    console.log('');
  }
}

main().catch((err) => {
  console.error('Error:', err);
  process.exit(1);
});
