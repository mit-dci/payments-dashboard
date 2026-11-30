// Resolves which chains a corridor's stablecoin route can actually run on.
//
// A route is viable on a chain only if the on-ramp can SEND the asset on it and
// the corridor's off-ramp can RECEIVE a deposit on it. Everything else is
// theoretical: a destination exchange accepting cheap TRC-20 USDT does not help
// if Coinbase cannot put USDT on Tron in the first place.

import fs from 'node:fs';
import path from 'node:path';

export type StablecoinAsset = 'USDC' | 'USDT';

interface LegSupport {
  label: string;
  corridors?: string[];
  source: string;
  sourceType: string;
  confidence: string;
  verifiedAt: string;
  sourceLastModified?: string;
  note?: string;
  /**
   * Assets this exchange is the modelled off-ramp for in its corridors.
   * Defaults to both. Lets one corridor split assets across exchanges
   * (US-NG: USDT via Luno, USDC via Quidax).
   */
  routeAssets?: StablecoinAsset[];
  assets: Record<string, string[]>;
  unverifiedAssets?: string[];
}

export interface ChainSupportDoc {
  verifiedAt: string;
  onRamp: Record<string, LegSupport>;
  offRamp: Record<string, LegSupport>;
}

const SUPPORT_PATH = path.resolve('public/data/chain-support.json');

let cached: ChainSupportDoc | null = null;

export function loadChainSupport(): ChainSupportDoc {
  if (!cached) cached = JSON.parse(fs.readFileSync(SUPPORT_PATH, 'utf8')) as ChainSupportDoc;
  return cached;
}

export interface CorridorRoute {
  corridorKey: string;
  offRampId: string;
  offRampLabel: string;
  onRampId: string;
  asset: StablecoinAsset;
  /** Chains both legs support, i.e. the route can genuinely be sent this way. */
  viableChains: string[];
  /** Chains the off-ramp accepts but the on-ramp cannot send on. */
  blockedByOnRamp: string[];
  /** True when either leg's support for this asset is not verified. */
  unverified: boolean;
  confidenceNote?: string;
}

/** Every corridor + asset pair the support matrix knows about. */
export function resolveRoutes(onRampId = 'coinbase'): CorridorRoute[] {
  const doc = loadChainSupport();
  const onRamp = doc.onRamp[onRampId];
  if (!onRamp) throw new Error(`unknown on-ramp "${onRampId}" in chain-support.json`);

  const routes: CorridorRoute[] = [];

  for (const [offRampId, offRamp] of Object.entries(doc.offRamp)) {
    for (const corridorKey of offRamp.corridors ?? []) {
      for (const asset of offRamp.routeAssets ?? (['USDC', 'USDT'] as StablecoinAsset[])) {
        const sendable = onRamp.assets[asset] ?? [];
        const receivable = offRamp.assets[asset] ?? [];
        const sendableSet = new Set(sendable);

        const viableChains = receivable.filter((c) => sendableSet.has(c));
        const blockedByOnRamp = receivable.filter((c) => !sendableSet.has(c));

        const unverified =
          (offRamp.unverifiedAssets ?? []).includes(asset) ||
          (onRamp.unverifiedAssets ?? []).includes(asset);

        routes.push({
          corridorKey,
          offRampId,
          offRampLabel: offRamp.label,
          onRampId,
          asset,
          viableChains,
          blockedByOnRamp,
          unverified,
          ...(unverified
            ? {
                confidenceNote: `${offRamp.label} ${asset} network support is ${offRamp.confidence} — see chain-support.json`,
              }
            : {}),
        });
      }
    }
  }

  return routes;
}
