// Per-corridor stablecoin assets for the blog report and dashboard comparisons.
// Always evaluate both USDC and USDT; the cheaper asset wins per amount tier.

export type StablecoinAsset = 'USDC' | 'USDT';

export const DEFAULT_STABLECOIN_ASSETS: StablecoinAsset[] = ['USDC', 'USDT'];

export function stablecoinAssetsForCorridor(_corridorKey: string): StablecoinAsset[] {
  return DEFAULT_STABLECOIN_ASSETS;
}

export function methodMatchesStablecoinAsset(methodId: string, assets: StablecoinAsset[]): boolean {
  if (methodId.startsWith('usdc_')) return assets.includes('USDC');
  if (methodId.startsWith('usdt_')) return assets.includes('USDT');
  return false;
}
