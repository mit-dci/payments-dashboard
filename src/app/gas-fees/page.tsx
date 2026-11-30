import Link from 'next/link';
import Header from '@/components/Header';

const chains = [
  {
    name: 'Ethereum Mainnet',
    typicalFee: '$0.15 – $2.00',
    speed: '12–24 sec',
    color: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    barWidth: 'w-full',
    note: 'Fees fluctuate with network demand',
  },
  {
    name: 'Base (L2)',
    typicalFee: '$0.01 – $0.50',
    speed: '~2 sec',
    color: 'bg-blue-100 text-blue-800 border-blue-200',
    barWidth: 'w-1/4',
    note: 'Ethereum rollup by Coinbase',
  },
  {
    name: 'Solana',
    typicalFee: '$0.001 – $0.01',
    speed: '~0.4 sec',
    color: 'bg-purple-100 text-purple-800 border-purple-200',
    barWidth: 'w-[6%]',
    note: 'Very low, consistent fees',
  },
  {
    name: 'TRON',
    typicalFee: '$0.50 – $1.00',
    speed: '~3 sec',
    color: 'bg-red-100 text-red-800 border-red-200',
    barWidth: 'w-[40%]',
    note: 'Popular for USDT transfers',
  },
];

export default function GasFeesPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <Header />

      <main className="flex-1 max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8">
        {/* Breadcrumb */}
        <div className="mb-6">
          <Link
            href="/"
            className="text-sm text-slate-500 hover:text-emerald-600 transition-colors flex items-center gap-1"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            Back to Cost Comparison
          </Link>
        </div>

        {/* Title */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-white mb-2">
            What Are Gas Fees?
          </h1>
          <p className="text-lg text-slate-600">
            A plain-language guide to blockchain network fees
          </p>
        </div>

        {/* Intro */}
        <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 mb-6">
          <p className="text-slate-700 leading-relaxed">
            When you send cryptocurrency or stablecoins on a blockchain, you pay a small
            <strong> network fee</strong> — commonly called a <strong>&ldquo;gas fee.&rdquo;</strong>{' '}
            This fee goes to the <strong>validators</strong> (or miners) who process and
            confirm your transaction on the network. It is <em>not</em> a service fee
            charged by any company — it&rsquo;s the cost of using the decentralized
            network itself.
          </p>
          <p className="text-slate-700 leading-relaxed mt-4">
            Think of it like postage: you pay a small amount to have the network
            &ldquo;deliver&rdquo; your transaction and record it permanently on the
            blockchain.
          </p>
        </section>

        {/* Fee Components */}
        <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 mb-6">
          <h2 className="text-xl font-semibold text-slate-900 mb-4">
            How Gas Fees Work
          </h2>

          <div className="space-y-4">
            <div className="flex gap-4">
              <div className="w-10 h-10 bg-amber-100 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5">
                <span className="text-lg">⛽</span>
              </div>
              <div>
                <h3 className="font-semibold text-slate-800">Base Fee</h3>
                <p className="text-sm text-slate-600 mt-1">
                  The minimum fee required for a transaction to be included in a block.
                  On Ethereum, this adjusts automatically based on network congestion —
                  busier network means a higher base fee.
                </p>
              </div>
            </div>

            <div className="flex gap-4">
              <div className="w-10 h-10 bg-cyan-100 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5">
                <span className="text-lg">🚀</span>
              </div>
              <div>
                <h3 className="font-semibold text-slate-800">Priority Fee (Tip)</h3>
                <p className="text-sm text-slate-600 mt-1">
                  An optional tip you can add to incentivize validators to process your
                  transaction faster. Higher tip = faster confirmation, but for simple
                  stablecoin transfers, the default priority fee is usually sufficient.
                </p>
              </div>
            </div>

            <div className="flex gap-4">
              <div className="w-10 h-10 bg-violet-100 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5">
                <span className="text-lg">📊</span>
              </div>
              <div>
                <h3 className="font-semibold text-slate-800">Why Fees Fluctuate</h3>
                <p className="text-sm text-slate-600 mt-1">
                  Gas fees change in real time based on how many people are trying to
                  use the network. During high demand (e.g., a popular NFT drop or
                  market volatility), fees spike. During quiet periods, they drop to
                  fractions of a cent on some networks.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Chain Comparison */}
        <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 mb-6">
          <h2 className="text-xl font-semibold text-slate-900 mb-2">
            Gas Fees by Network
          </h2>
          <p className="text-sm text-slate-500 mb-6">
            Typical cost to send a stablecoin (USDC / USDT) transfer
          </p>

          <div className="space-y-4">
            {chains.map((chain) => (
              <div key={chain.name} className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-800 text-sm">
                    {chain.name}
                  </span>
                  <span className={`text-xs font-medium px-2 py-0.5 rounded-full border ${chain.color}`}>
                    {chain.typicalFee}
                  </span>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden">
                  <div
                    className={`h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-500 ${chain.barWidth}`}
                  />
                </div>
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>{chain.note}</span>
                  <span>Speed: {chain.speed}</span>
                </div>
              </div>
            ))}
          </div>

          <p className="text-xs text-slate-400 mt-4">
            Bar length represents relative cost. Fees are approximate and vary with network conditions.
          </p>
        </section>

        {/* When gas fees are included */}
        <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 mb-6">
          <h2 className="text-xl font-semibold text-slate-900 mb-4">
            Gas Fees &amp; Quoted Transfer Costs
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
              <h3 className="font-semibold text-emerald-800 text-sm mb-2">
                When Gas Fees ARE Included
              </h3>
              <ul className="text-sm text-emerald-700 space-y-1.5">
                <li className="flex items-start gap-2">
                  <svg className="w-4 h-4 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  Self-custody wallet-to-wallet transfers (you pay gas directly)
                </li>
                <li className="flex items-start gap-2">
                  <svg className="w-4 h-4 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  Our &ldquo;Network Fee&rdquo; line item in cost breakdowns
                </li>
              </ul>
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
              <h3 className="font-semibold text-amber-800 text-sm mb-2">
                When Gas Fees Are NOT Included
              </h3>
              <ul className="text-sm text-amber-700 space-y-1.5">
                <li className="flex items-start gap-2">
                  <svg className="w-4 h-4 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                  Exchange-to-exchange transfers (exchange may cover gas)
                </li>
                <li className="flex items-start gap-2">
                  <svg className="w-4 h-4 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                  Some services bundle gas into their flat fee
                </li>
              </ul>
            </div>
          </div>
        </section>

        {/* Back link */}
        <div className="text-center mt-8">
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-6 py-3 bg-slate-900 text-white rounded-xl hover:bg-slate-800 transition-colors text-sm font-medium"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            Back to Cost Comparison
          </Link>
        </div>

        {/* Footer */}
        <div className="mt-12 text-center text-sm text-slate-500">
          <p>
            This is an educational resource. Gas fees change in real time.
          </p>
          <p className="mt-1">
            <a
              href="https://dci.mit.edu"
              className="text-emerald-600 hover:underline"
              target="_blank"
              rel="noopener noreferrer"
            >
              MIT Digital Currency Initiative
            </a>
          </p>
        </div>
      </main>
    </div>
  );
}
