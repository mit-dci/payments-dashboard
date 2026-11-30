'use client';

import { useEffect, useState } from 'react';

export type Theme = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'money-map-theme';

/**
 * Inlined into <head> so the theme is applied before first paint. Without this
 * the document renders dark, then swaps — a visible flash on every load for
 * anyone who picked light. Kept as a string because it has to run before React
 * hydrates; `resolveInitialTheme` below must stay in step with it.
 */
export const THEME_INIT_SCRIPT = `
(function () {
  try {
    var stored = localStorage.getItem('${THEME_STORAGE_KEY}');
    var theme = stored === 'light' || stored === 'dark'
      ? stored
      : (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    document.documentElement.dataset.theme = theme;
  } catch (e) {
    document.documentElement.dataset.theme = 'dark';
  }
})();
`;

function resolveInitialTheme(): Theme {
  if (typeof document === 'undefined') return 'dark';
  const applied = document.documentElement.dataset.theme;
  return applied === 'light' ? 'light' : 'dark';
}

export default function ThemeToggle() {
  // Starts as 'dark' on both server and client so hydration matches, then
  // syncs to whatever the init script already put on <html>.
  const [theme, setTheme] = useState<Theme>('dark');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setTheme(resolveInitialTheme());
    setMounted(true);
  }, []);

  function toggle() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Private browsing or storage disabled — the choice just won't persist.
    }
  }

  const goingLight = theme === 'dark';
  const label = goingLight ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button
      type="button"
      onClick={toggle}
      title={label}
      aria-label={label}
      className="flex-shrink-0 flex items-center justify-center w-7 h-7 rounded border transition-colors"
      style={{
        background: 'var(--surface-04)',
        borderColor: 'var(--border-30)',
        color: 'var(--text-10)',
        // Until the effect runs we don't know the real theme, so don't draw an
        // icon that might contradict what the user is looking at.
        visibility: mounted ? 'visible' : 'hidden',
      }}
    >
      {goingLight ? (
        // Sun — clicking moves you to light
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
        </svg>
      ) : (
        // Moon — clicking moves you back to dark
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
      )}
    </button>
  );
}
