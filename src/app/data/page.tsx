'use client';

import Link from 'next/link';
import Header from '@/components/Header';
import LiveBadge from '@/components/LiveBadge';
import { DATA_COVERAGE as D } from '@/data/dataCoverage';
import { LAST_HOURLY_UPDATE } from '@/data/freshness';

const fmtInt = (n: number) => n.toLocaleString('en-US');
const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' }) : '—';

const HOUR = 60 * 60 * 1000;

function Stat({ value, label, sub }: { value: string; label: string; sub: string }) {
  return (
    <div style={{ background: 'var(--mm-card)', border: '1px solid var(--mm-line)', borderRadius: 14, padding: '14px 14px 12px' }}>
      <div style={{ fontSize: 28, fontWeight: 750, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>{value}</div>
      <div style={{ fontSize: 14, fontWeight: 650, marginTop: 4 }}>{label}</div>
      <div style={{ fontSize: 12, color: 'var(--mm-muted)', marginTop: 3, lineHeight: 1.4 }}>{sub}</div>
    </div>
  );
}

function H2({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div style={{ margin: '0 0 12px' }}>
      <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0, letterSpacing: '-0.01em' }}>{children}</h2>
      {sub && <p style={{ fontSize: 14, color: 'var(--mm-muted)', margin: '4px 0 0', lineHeight: 1.5 }}>{sub}</p>}
    </div>
  );
}

const card: React.CSSProperties = { background: 'var(--mm-card)', border: '1px solid var(--mm-line)', borderRadius: 14 };

export default function DataPage() {
  const amounts = Array.from(new Set(D.providers.flatMap((p) => p.amounts))).sort((a, b) => a - b);

  const sources: { what: string; from: string; cadence: string; iso: string | null; staleAfter?: number; fixed?: string }[] = [
    { what: 'Stablecoin prices', from: `USDC & USDT sell-side bids from ${D.priceSources.map((s) => (s === 'coingecko' ? 'CoinGecko exchange tickers' : s.replaceAll('_', ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()))).join(', ')}`, cadence: 'Every hour', iso: D.updated.prices },
    { what: 'Exchange-rate benchmark', from: 'Interbank USD rates (exchangerate.fun), also fetched live in your browser', cadence: 'Every hour', iso: D.updated.interbank },
    { what: 'Blockchain network fees', from: `Gas for one stablecoin transfer, from public RPCs on ${D.chains.length} chains`, cadence: 'Every hour', iso: D.updated.gas },
    { what: 'Money transfer quotes', from: D.providers.map((p) => p.name).join(', ') + ' pricing for every corridor and amount', cadence: 'Every Monday', iso: D.updated.quotes, staleAfter: 8 * 24 * HOUR },
    { what: 'Exchange network support', from: 'Which chains each exchange accepts, hand-verified with a source and confidence level per exchange', cadence: 'When it changes', iso: null, fixed: `Verified ${fmtDate(D.chainSupportVerifiedAt)}` },
    { what: 'Bank & payment-app fees', from: 'Modelled from published fee schedules', cadence: 'Reviewed by hand', iso: null, fixed: 'Estimates' },
  ];

  const steps = [
    { title: 'Collect', body: `Scheduled GitHub Actions pull stablecoin prices, interbank rates and gas every hour, and ${D.providers.length} transfer services' quotes every week.` },
    { title: 'Check', body: 'Readings are sanity-checked before they are used: stablecoin pairs only, the quote currency must match the corridor, and prices more than 20% off the benchmark are rejected.' },
    { title: 'Store', body: `Each run overwrites a current snapshot and appends to an append-only history, versioned in git: ${fmtInt(D.historyRows)} rows since ${fmtDate(D.trackingSince)}.` },
    { title: 'Publish', body: 'Every data commit triggers a rebuild of this static site, so the page you are reading carries the latest snapshot.' },
  ];

  return (
    <div className="mm" style={{ minHeight: '100dvh', background: 'var(--mm-bg)', color: 'var(--mm-text)' }}>
      <Header />
      <main style={{ maxWidth: 920, margin: '0 auto', padding: '24px 16px 48px', display: 'flex', flexDirection: 'column', gap: 36 }}>

        <section>
          <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--mm-accent)' }}>Money Map · Data</div>
          <h1 style={{ fontSize: 30, lineHeight: 1.15, fontWeight: 750, letterSpacing: '-0.02em', margin: '6px 0 0' }}>The data behind Money Map</h1>
          <p style={{ fontSize: 15, lineHeight: 1.55, color: 'var(--mm-muted)', margin: '10px 0 0', maxWidth: 680 }}>
            Money Map is not a static table. A scheduled pipeline pulls live prices from crypto exchanges, blockchains and money
            transfer services, keeps every reading, and rebuilds the site. Every number on this page is computed from the data it publishes.
          </p>
          <div style={{ marginTop: 14, fontSize: 14 }}>
            <LiveBadge iso={LAST_HOURLY_UPDATE} good="var(--mm-good)" warn="var(--mm-warn)" text="var(--mm-muted)" />
          </div>
        </section>

        <section aria-label="Coverage">
          <H2>What it tracks</H2>
          <div className="mm-stat-grid">
            <Stat value={fmtInt(D.corridors)} label="Corridors" sub={`From the US to ${D.corridors} countries, paid out in ${D.currencies} currencies`} />
            <Stat value={fmtInt(D.exchanges.length)} label="Crypto exchanges" sub={`1 to buy stablecoins, ${D.exchanges.length - 1} local exchanges to sell them`} />
            <Stat value={fmtInt(D.providers.length)} label="Money transfer services" sub={D.providers.map((p) => p.name).join(', ')} />
            <Stat value={fmtInt(D.quotes)} label="Live transfer quotes" sub={`Every corridor at ${amounts.length} send amounts ($${fmtInt(amounts[0])}–$${fmtInt(amounts[amounts.length - 1])})`} />
            <Stat value={fmtInt(D.productOptions)} label="Pay-in & payout options" sub={`${D.payInMethods} ways to pay × ${D.payOutMethods} ways to receive, per provider`} />
            <Stat value={fmtInt(D.pairs)} label="Stablecoin prices" sub="USDC and USDT against each local currency, every hour" />
            <Stat value={fmtInt(D.liveChains)} label="Blockchains" sub={`Gas priced live every hour${D.chains.length > D.liveChains ? `, plus ${D.chains.length - D.liveChains} estimated` : ''}`} />
            <Stat value={fmtInt(D.historyRows)} label="History rows" sub={`${fmtInt(D.history.fx.snapshots)} hourly price snapshots since ${fmtDate(D.history.fx.firstTs)}`} />
          </div>
        </section>

        <section aria-label="Freshness">
          <H2 sub="When each source was last refreshed in the snapshot this page was built from.">How fresh it is</H2>
          <div style={{ ...card, overflow: 'hidden' }}>
            {sources.map((s, i) => (
              <div key={s.what} className="mm-fresh-row" style={{ borderTop: i ? '1px solid var(--mm-line)' : 'none' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 650 }}>{s.what}</div>
                  <div style={{ fontSize: 12, color: 'var(--mm-muted)', marginTop: 2, lineHeight: 1.45 }}>{s.from}</div>
                </div>
                <div className="mm-fresh-meta">
                  <div style={{ fontSize: 12, color: 'var(--mm-faint)' }}>{s.cadence}</div>
                  <div style={{ fontSize: 13, marginTop: 2 }}>
                    {s.fixed
                      ? <span style={{ color: 'var(--mm-muted)' }}>{s.fixed}</span>
                      : <LiveBadge iso={s.iso} prefix={s.cadence === 'Every hour' ? 'Live' : 'Current'} good="var(--mm-good)" warn="var(--mm-warn)" text="var(--mm-muted)" staleAfterMs={s.staleAfter} />}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section aria-label="Pipeline">
          <H2>How the pipeline works</H2>
          <ol className="mm-steps" style={{ margin: 0, padding: 0 }}>
            {steps.map((s, i) => (
              <li key={s.title} style={{ ...card, listStyle: 'none', padding: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ width: 28, height: 28, borderRadius: 999, display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 700, background: 'var(--mm-accent-soft)', color: 'var(--mm-accent)' }}>{i + 1}</span>
                  <span style={{ fontSize: 15, fontWeight: 650 }}>{s.title}</span>
                </div>
                <p style={{ fontSize: 13, color: 'var(--mm-muted)', lineHeight: 1.5, margin: '8px 0 0' }}>{s.body}</p>
              </li>
            ))}
          </ol>
          <div style={{ ...card, marginTop: 10, padding: 14, display: 'grid', gap: 8 }}>
            {([
              ['Stablecoin prices', D.history.fx],
              ['Network fees', D.history.networkFees],
              ['Transfer quotes', D.history.remittance],
            ] as const).map(([name, h]) => (
              <div key={name} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
                <span style={{ color: 'var(--mm-muted)' }}>{name} history</span>
                <span style={{ fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
                  <strong>{fmtInt(h.rows)}</strong> rows · {fmtInt(h.snapshots)} runs · since {fmtDate(h.firstTs)}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section aria-label="Sources">
          <H2 sub="Where the stablecoin leg of each route goes, and how each exchange's network support was verified.">Exchanges</H2>
          <div style={{ ...card, overflow: 'hidden' }}>
            {D.exchanges.map((e, i) => (
              <div key={e.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '12px 14px', borderTop: i ? '1px solid var(--mm-line)' : 'none' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 650 }}>{e.label}</div>
                  <div style={{ fontSize: 12, color: 'var(--mm-muted)', marginTop: 2 }}>{e.role}</div>
                </div>
                <div style={{ textAlign: 'right', fontSize: 12, color: 'var(--mm-muted)', flexShrink: 0 }}>
                  <div>{e.sourceType === 'public-api' ? 'Public API' : 'Help centre'} · {e.confidence ?? '—'} confidence</div>
                  <div style={{ color: 'var(--mm-faint)', marginTop: 2 }}>Verified {fmtDate(e.verifiedAt ?? null)}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="mm-two-col" style={{ marginTop: 10 }}>
            <div style={{ ...card, padding: 14 }}>
              <div style={{ fontSize: 15, fontWeight: 650, marginBottom: 8 }}>Money transfer services</div>
              {D.providers.map((p) => (
                <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13, padding: '4px 0' }}>
                  <span>{p.name}</span>
                  <span style={{ color: 'var(--mm-muted)', fontVariantNumeric: 'tabular-nums' }}>{fmtInt(p.quotes)} quotes · {p.options} options</span>
                </div>
              ))}
            </div>
            <div style={{ ...card, padding: 14 }}>
              <div style={{ fontSize: 15, fontWeight: 650, marginBottom: 8 }}>Blockchains</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {D.chains.map((c) => (
                  <span key={c.id} style={{ fontSize: 13, padding: '4px 10px', borderRadius: 999, border: '1px solid var(--mm-line)', color: c.estimated ? 'var(--mm-faint)' : 'var(--mm-text)' }}>
                    {c.label}{c.estimated ? ' (estimated)' : ''}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        <footer style={{ fontSize: 13, color: 'var(--mm-faint)', borderTop: '1px solid var(--mm-line)', paddingTop: 16, lineHeight: 1.55 }}>
          <Link href="/" style={{ color: 'var(--mm-accent)', fontWeight: 600 }}>← Back to the cost comparison</Link>
          <p style={{ margin: '8px 0 0' }}>An educational tool from the MIT Digital Currency Initiative. Estimates only, not financial advice.</p>
        </footer>
      </main>
    </div>
  );
}
