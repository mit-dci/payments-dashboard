// When the hourly pipeline last wrote the snapshots baked into this build.
// Kept apart from dataCoverage.ts so the header's "Live" badge only pulls in
// these two small files.

import fxCurrent from '../../public/data/quotes/fx-current.json';
import networkFees from '../../public/data/quotes/network-fees-current.json';

export const latestIso = (...isos: (string | undefined | null)[]): string | null =>
  isos.filter((x): x is string => !!x).sort().at(-1) ?? null;

/** Newest hourly snapshot (stablecoin prices or gas) — what the "Live" badge reports. */
export const LAST_HOURLY_UPDATE = latestIso(
  (fxCurrent as { generatedAt?: string }).generatedAt,
  (networkFees as { generatedAt?: string }).generatedAt,
);
