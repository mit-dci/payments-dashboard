'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import ThemeToggle from './ThemeToggle';
import LiveBadge from './LiveBadge';
import { LAST_HOURLY_UPDATE } from '@/data/freshness';

export default function Header() {
  const [showDisclaimer, setShowDisclaimer] = useState(false);
  const pathname = usePathname();

  return (
    <header className="flex-shrink-0 z-50" style={{ background: 'var(--surface-09)', borderBottom: '1px solid var(--surface-02)' }}>
      {/* Phones: logo + MIT DCI + theme on one row, the three tabs on a second
          full-width row. md+ keeps the single 44px row. */}
      <div className="flex flex-wrap md:flex-nowrap items-center md:h-11 px-4 gap-x-4">
        {/* Logo */}
        <Link href="/" className="flex items-center gap-2 flex-shrink-0 h-11">
          <span className="text-teal-400 text-sm leading-none">●</span>
          <span className="font-semibold text-sm tracking-tight" style={{ color: 'var(--text-01)' }}>Money Map</span>
          <span className="hidden md:flex flex-col justify-center ml-3" style={{ borderLeft: '1px solid var(--border-30)', paddingLeft: '12px' }}>
            <span className="text-[11px] font-bold tracking-widest uppercase" style={{ color: 'var(--accent-blue-16)', lineHeight: 1.3, letterSpacing: '0.08em' }}>Transfer Cost Intelligence</span>
            <span className="text-[10px] font-medium" style={{ color: 'var(--text-26)', lineHeight: 1.3 }}>Compare real costs of sending money internationally · banks, apps, remittance &amp; stablecoins</span>
          </span>
        </Link>

        {/* URL */}
        <span className="hidden md:inline text-[11px] font-mono tracking-wide select-all ml-auto" style={{ color: 'var(--text-20)' }}>
          mit-dci.github.io/payments-dashboard
        </span>

        {/* Data freshness — links to the /data page (wide screens; phones get it in-page) */}
        <Link href="/data" className="hidden lg:inline-flex flex-shrink-0 items-center text-[11px] px-2.5 py-1 rounded border" style={{ borderColor: 'var(--border-30)', background: 'var(--surface-04)' }} title="What Money Map tracks and how fresh it is">
          <LiveBadge iso={LAST_HOURLY_UPDATE} good="var(--accent-green-08)" warn="var(--accent-amber-02)" text="var(--text-14)" />
        </Link>

        {/* Nav tabs */}
        <nav className="order-last md:order-none w-full md:w-auto grid grid-cols-4 md:flex items-center gap-1 pb-2 md:pb-0">
          <Link
            href="/"
            className="px-1 md:px-3 py-1.5 md:py-1 text-xs text-center whitespace-nowrap rounded border transition-colors"
            style={
              pathname === '/'
                ? { background: 'var(--surface-01)', borderColor: 'var(--border-05)', color: 'var(--text-01)' }
                : { borderColor: 'transparent', color: 'var(--text-14)' }
            }
          >
            Corridors
          </Link>
          <Link
            href="/gas-fees"
            className="px-1 md:px-3 py-1.5 md:py-1 text-xs text-center whitespace-nowrap rounded border transition-colors"
            style={
              pathname === '/gas-fees'
                ? { background: 'var(--surface-01)', borderColor: 'var(--border-05)', color: 'var(--text-01)' }
                : { borderColor: 'transparent', color: 'var(--text-14)' }
            }
          >
            Gas Fees
          </Link>
          <Link
            href="/data"
            className="px-1 md:px-3 py-1.5 md:py-1 text-xs text-center whitespace-nowrap rounded border transition-colors"
            style={
              pathname.startsWith('/data')
                ? { background: 'var(--surface-01)', borderColor: 'var(--border-05)', color: 'var(--text-01)' }
                : { borderColor: 'transparent', color: 'var(--text-14)' }
            }
          >
            Data
          </Link>
          <button
            onClick={() => setShowDisclaimer(!showDisclaimer)}
            className="px-1 md:px-3 py-1.5 md:py-1 text-xs text-center whitespace-nowrap border border-transparent rounded transition-colors"
            style={{ color: 'var(--text-14)' }}
          >
            <span className="md:hidden">Stablecoins</span>
            <span className="hidden md:inline">Stablecoin Use</span>
          </button>
        </nav>

        {/* MIT DCI pill */}
        <a
          href="https://dci.mit.edu"
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto md:ml-0 flex-shrink-0 px-3 py-1 border border-amber-600/50 text-amber-400 text-xs rounded hover:border-amber-500 hover:text-amber-300 transition-colors"
        >
          MIT DCI
        </a>

        <ThemeToggle />
      </div>

      {/* Disclaimer banner */}
      {showDisclaimer && (
        <div className="bg-amber-950/40 border-t border-amber-800/30">
          <div className="px-4 py-2.5 flex items-start gap-3">
            <svg className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <div className="flex-1">
              <p className="text-xs font-medium text-amber-300">Educational Cost Model</p>
              <p className="text-[11px] text-amber-400/70 mt-0.5">
                Estimated cost ranges for comparison only. Actual fees vary by provider, account type, and market conditions.
                Always verify current rates before transferring.
              </p>
            </div>
            <button
              onClick={() => setShowDisclaimer(false)}
              className="text-amber-500 hover:text-amber-300 transition-colors flex-shrink-0"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
