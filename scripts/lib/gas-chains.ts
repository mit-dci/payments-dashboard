// Per-chain definitions for pricing a *single stablecoin transfer*.
//
// Scope: on-chain gas ONLY. Exchange withdrawal fees are maintained by hand in
// corridor-overrides.json and are deliberately not modelled here.
//
// Only chains that can actually carry a corridor's route are listed. A chain
// earns its place by appearing in an intersection of
// `onRamp.coinbase.assets[asset]` and `offRamp.<exchange>.assets[asset]` in
// public/data/chain-support.json — plus Tron, which is priced purely so the
// dashboard can show what the cheap rail *would* have cost if Coinbase could
// reach it (it can't: Coinbase does not support USDT on Tron).

export type ChainKind = 'evm' | 'solana' | 'tron' | 'abstracted';

export interface ChainDef {
  id: string;
  label: string;
  kind: ChainKind;
  /** JSON-RPC / API endpoint. Public, keyless, no rate-limit auth. */
  rpc?: string;
  /** CoinGecko id of the token gas is denominated in. */
  nativeCoinGeckoId?: string;
  nativeSymbol?: string;
  /**
   * Gas units for one ERC-20 `transfer`. Real transfers vary with the token
   * contract and whether the recipient already holds a balance (a zero->nonzero
   * storage write costs more). These are mid-range figures, held constant so
   * hour-over-hour movement in the output reflects gas *price*, not estimator
   * noise.
   */
  gasUnits?: number;
  /**
   * OP-stack chains post calldata to Ethereum and charge an L1 data fee on top
   * of L2 execution. Where true we add it via the GasPriceOracle predeploy.
   */
  opStackL1Fee?: boolean;
  /**
   * Arbitrum bills the L1 calldata cost as extra gas *units* at the L2 gas
   * price. Where true we add NodeInterface.gasEstimateL1Component's estimate.
   */
  arbitrumL1Gas?: boolean;
  /**
   * Documented flat cost in USD, for chains with no queryable gas market.
   * Such quotes are estimates, not measurements, and never win "cheapest chain".
   */
  fixedUsd?: number;
  note?: string;
}

/** Standard ERC-20 transfer to an address that already holds the token. */
export const ERC20_TRANSFER_GAS = 65_000;

/** A plain native-token transfer (ETH on Ethereum) — fixed by the protocol. */
export const NATIVE_TRANSFER_GAS = 21_000;

/** OP-stack GasPriceOracle predeploy (same address on Base / Optimism). */
export const OP_GAS_PRICE_ORACLE = '0x420000000000000000000000000000000000000F';

/** Arbitrum NodeInterface precompile (virtual; only answers eth_call). */
export const ARBITRUM_NODE_INTERFACE = '0x00000000000000000000000000000000000000C8';

/** Native USDC on Arbitrum One — the `to` of the transfer being estimated. */
export const ARBITRUM_USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831';

/**
 * Representative calldata for `transfer(address,uint256)` — used only to ask the
 * OP-stack oracle what the L1 data fee would be for a transfer-sized payload.
 */
export const ERC20_TRANSFER_CALLDATA =
  '0xa9059cbb' +
  '000000000000000000000000' + 'dead'.repeat(10) +
  '0000000000000000000000000000000000000000000000000000000005f5e100';

export const CHAINS: ChainDef[] = [
  {
    id: 'ethereum',
    label: 'Ethereum',
    kind: 'evm',
    rpc: 'https://ethereum-rpc.publicnode.com',
    nativeCoinGeckoId: 'ethereum',
    nativeSymbol: 'ETH',
    gasUnits: ERC20_TRANSFER_GAS,
  },
  {
    id: 'base',
    label: 'Base',
    kind: 'evm',
    rpc: 'https://base-rpc.publicnode.com',
    nativeCoinGeckoId: 'ethereum',
    nativeSymbol: 'ETH',
    gasUnits: 55_000,
    opStackL1Fee: true,
    note: 'L2 execution + L1 data fee via GasPriceOracle.',
  },
  {
    id: 'polygon',
    label: 'Polygon PoS',
    kind: 'evm',
    rpc: 'https://polygon-bor-rpc.publicnode.com',
    nativeCoinGeckoId: 'polygon-ecosystem-token',
    nativeSymbol: 'POL',
    gasUnits: ERC20_TRANSFER_GAS,
  },
  {
    id: 'arbitrum',
    label: 'Arbitrum One',
    kind: 'evm',
    rpc: 'https://arbitrum-one-rpc.publicnode.com',
    nativeCoinGeckoId: 'ethereum',
    nativeSymbol: 'ETH',
    // L2 execution is a normal ERC-20 transfer; the L1 calldata cost comes on
    // top as extra gas units, queried live. (A flat 400k used to stand in for
    // both; since EIP-4844 the L1 part is ~5k units, so that read ~5.7x high.)
    gasUnits: ERC20_TRANSFER_GAS,
    arbitrumL1Gas: true,
    note: 'L2 execution + L1 calldata gas via NodeInterface.gasEstimateL1Component.',
  },
  {
    id: 'solana',
    label: 'Solana',
    kind: 'solana',
    rpc: 'https://api.mainnet-beta.solana.com',
    nativeCoinGeckoId: 'solana',
    nativeSymbol: 'SOL',
    note: '5,000 lamports base per signature + median recent prioritisation fee.',
  },
  {
    id: 'tron',
    label: 'Tron',
    kind: 'tron',
    rpc: 'https://api.trongrid.io',
    nativeCoinGeckoId: 'tron',
    nativeSymbol: 'TRX',
    note: 'Priced for reference only — Coinbase cannot send USDC or USDT on Tron, so no corridor can actually use it from this on-ramp.',
  },
  {
    id: 'tempo',
    label: 'Tempo',
    kind: 'abstracted',
    fixedUsd: 0.001,
    note: 'Native gas abstraction: the transfer pays its own fee in the stablecoin being sent, so there is no native-token gas market to query. Held as a documented near-zero constant pending a public fee endpoint.',
  },
];

export const CHAIN_BY_ID = new Map(CHAINS.map((c) => [c.id, c]));

/** Base fee in lamports charged per signature on Solana. */
export const SOLANA_LAMPORTS_PER_SIGNATURE = 5_000;
export const LAMPORTS_PER_SOL = 1_000_000_000;
/** Compute units a token transfer consumes, for pricing prioritisation fees. */
export const SOLANA_TRANSFER_COMPUTE_UNITS = 40_000;

/** Energy burned by a TRC-20 transfer to an address that already holds USDT. */
export const TRON_TRANSFER_ENERGY = 32_000;
export const SUN_PER_TRX = 1_000_000;

/**
 * Bitcoin is priced as a native-asset send, not a stablecoin route. A typical
 * single-input, two-output (payment + change) native-SegWit spend is ~141 vB.
 */
export const BTC_TRANSFER_VBYTES = 141;
export const SATS_PER_BTC = 100_000_000;
/** Public, keyless fee-rate estimates in sat/vB. */
export const MEMPOOL_FEES_URL = 'https://mempool.space/api/v1/fees/recommended';
