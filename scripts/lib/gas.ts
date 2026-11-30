// Live on-chain gas pricing for a single stablecoin transfer, per chain, plus
// native-asset sends (ETH at 21k gas, BTC from mempool fee rates).
//
// Every source here is public and keyless except the CoinGecko native-token
// price lookup, which reuses the demo key the FX fetcher already loads.

import { loadEnvFiles } from './load-env';
import {
  ARBITRUM_NODE_INTERFACE,
  ARBITRUM_USDC,
  BTC_TRANSFER_VBYTES,
  CHAINS,
  ERC20_TRANSFER_CALLDATA,
  LAMPORTS_PER_SOL,
  MEMPOOL_FEES_URL,
  NATIVE_TRANSFER_GAS,
  OP_GAS_PRICE_ORACLE,
  SATS_PER_BTC,
  SOLANA_LAMPORTS_PER_SIGNATURE,
  SOLANA_TRANSFER_COMPUTE_UNITS,
  SUN_PER_TRX,
  TRON_TRANSFER_ENERGY,
  type ChainDef,
} from './gas-chains';

loadEnvFiles();

const RPC_TIMEOUT_MS = 12_000;

export interface ChainGasQuote {
  chainId: string;
  label: string;
  /** Cost in USD of one stablecoin transfer on this chain, right now. */
  transferFeeUSD: number;
  /** Native-token units burned (wei / lamports / sun), for auditing. */
  nativeUnits: number | null;
  nativeSymbol: string | null;
  nativePriceUSD: number | null;
  /** Gas price in gwei for EVM chains, null elsewhere. */
  gasPriceGwei: number | null;
  /** How the number was produced, so a surprising value can be traced. */
  method: string;
  /** True for documented constants (not measured) — never picked as cheapest. */
  estimated?: boolean;
  note?: string;
}

/** Cost of sending the asset itself (not a token) on its home chain. */
export interface NativeAssetQuote {
  asset: 'ETH' | 'BTC';
  chainId: string;
  transferFeeUSD: number;
  method: string;
}

export interface NetworkFeeSnapshot {
  generatedAt: string;
  chains: Record<string, ChainGasQuote>;
  nativeAssets: Partial<Record<NativeAssetQuote['asset'], NativeAssetQuote>>;
  errors: Array<{ chainId: string; error: string }>;
}

function coinGeckoHeaders(): Record<string, string> {
  const key =
    process.env.NEXT_PUBLIC_COINGECKO_DEMO_API_KEY ??
    process.env.COINGECKO_DEMO_API_KEY ??
    '';
  return key ? { 'x-cg-demo-api-key': key } : {};
}

async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RPC_TIMEOUT_MS);
  try {
    return await fn(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function rpcCall<T>(url: string, method: string, params: unknown[]): Promise<T> {
  return withTimeout(async (signal) => {
    const res = await fetch(url, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    const body = (await res.json()) as { result?: T; error?: { message?: string } };
    if (body.error) throw new Error(body.error.message ?? 'rpc error');
    if (body.result === undefined) throw new Error('rpc returned no result');
    return body.result;
  });
}

/** Fetch USD prices for every native gas token we need, in one call. */
export async function fetchNativePrices(): Promise<Record<string, number>> {
  const ids = Array.from(
    new Set([
      ...CHAINS.map((c) => c.nativeCoinGeckoId).filter((x): x is string => !!x),
      'bitcoin',
    ]),
  );
  const url =
    `https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(',')}&vs_currencies=usd`;
  const json = await withTimeout(async (signal) => {
    const res = await fetch(url, { signal, headers: coinGeckoHeaders() });
    if (!res.ok) throw new Error(`HTTP ${res.status} from CoinGecko simple/price`);
    return (await res.json()) as Record<string, { usd?: number }>;
  });
  const out: Record<string, number> = {};
  for (const id of ids) {
    const price = json[id]?.usd;
    if (typeof price === 'number' && price > 0) out[id] = price;
  }
  return out;
}

/**
 * Ask an OP-stack chain's GasPriceOracle what it would charge to post a
 * transfer-sized payload to Ethereum. ABI: `getL1Fee(bytes)` — selector, then a
 * head word holding the offset to the bytes argument, then that argument's
 * length, then its contents right-padded to a 32-byte boundary.
 */
async function fetchOpStackL1Fee(rpc: string): Promise<bigint> {
  const payload = ERC20_TRANSFER_CALLDATA.slice(2);
  const byteLength = payload.length / 2;
  const padded = payload.padEnd(Math.ceil(payload.length / 64) * 64, '0');

  const data =
    '0x49948e0e' +
    (32).toString(16).padStart(64, '0') +
    byteLength.toString(16).padStart(64, '0') +
    padded;

  const result = await rpcCall<string>(rpc, 'eth_call', [
    { to: OP_GAS_PRICE_ORACLE, data },
    'latest',
  ]);
  return BigInt(result);
}

/**
 * Arbitrum's NodeInterface reports how many extra L2 gas units a transaction
 * pays for its L1 calldata. ABI: `gasEstimateL1Component(address to, bool
 * contractCreation, bytes data)` returns (uint64 gasEstimateForL1, uint256
 * baseFee, uint256 l1BaseFeeEstimate); we only need the first word.
 */
async function fetchArbitrumL1Gas(rpc: string): Promise<bigint> {
  const payload = ERC20_TRANSFER_CALLDATA.slice(2);
  const byteLength = payload.length / 2;
  const padded = payload.padEnd(Math.ceil(payload.length / 64) * 64, '0');

  const data =
    '0x77d488a2' +
    ARBITRUM_USDC.slice(2).toLowerCase().padStart(64, '0') +
    '0'.repeat(64) +
    (96).toString(16).padStart(64, '0') +
    byteLength.toString(16).padStart(64, '0') +
    padded;

  const result = await rpcCall<string>(rpc, 'eth_call', [
    { to: ARBITRUM_NODE_INTERFACE, data },
    'latest',
  ]);
  return BigInt('0x' + result.slice(2, 66));
}

async function quoteEvmChain(chain: ChainDef, nativePriceUSD: number): Promise<ChainGasQuote> {
  const hex = await rpcCall<string>(chain.rpc!, 'eth_gasPrice', []);
  const gasPriceWei = BigInt(hex);
  let gasUnits = BigInt(chain.gasUnits ?? 65_000);
  let method = `eth_gasPrice x ${chain.gasUnits} gas units`;

  // Arbitrum: L1 calldata is billed as extra gas units at the L2 price.
  if (chain.arbitrumL1Gas) {
    try {
      const l1Gas = await fetchArbitrumL1Gas(chain.rpc!);
      gasUnits += l1Gas;
      method += ` + ${l1Gas} L1 gas (NodeInterface.gasEstimateL1Component)`;
    } catch {
      method += ' (L1 gas unavailable, execution only)';
    }
  }
  let totalWei = gasPriceWei * gasUnits;

  // OP-stack chains post calldata to L1; without this the fee reads ~10x low.
  if (chain.opStackL1Fee) {
    try {
      const l1Fee = await fetchOpStackL1Fee(chain.rpc!);
      totalWei += l1Fee;
      method += ' + GasPriceOracle.getL1Fee';
    } catch {
      method += ' (L1 data fee unavailable, execution only)';
    }
  }

  const nativeAmount = Number(totalWei) / 1e18;
  return {
    chainId: chain.id,
    label: chain.label,
    transferFeeUSD: nativeAmount * nativePriceUSD,
    nativeUnits: Number(totalWei),
    nativeSymbol: chain.nativeSymbol ?? null,
    nativePriceUSD,
    gasPriceGwei: Number(gasPriceWei) / 1e9,
    method,
    ...(chain.note ? { note: chain.note } : {}),
  };
}

async function quoteSolana(chain: ChainDef, nativePriceUSD: number): Promise<ChainGasQuote> {
  let priorityMicroLamportsPerCU = 0;
  try {
    const fees = await rpcCall<Array<{ prioritizationFee: number }>>(
      chain.rpc!,
      'getRecentPrioritizationFees',
      [[]],
    );
    const values = fees.map((f) => f.prioritizationFee).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
    if (values.length) priorityMicroLamportsPerCU = values[Math.floor(values.length / 2)];
  } catch {
    // Prioritisation fees are optional; base fee alone is still a valid floor.
  }

  const priorityLamports =
    (priorityMicroLamportsPerCU * SOLANA_TRANSFER_COMPUTE_UNITS) / 1_000_000;
  const lamports = SOLANA_LAMPORTS_PER_SIGNATURE + priorityLamports;

  return {
    chainId: chain.id,
    label: chain.label,
    transferFeeUSD: (lamports / LAMPORTS_PER_SOL) * nativePriceUSD,
    nativeUnits: lamports,
    nativeSymbol: chain.nativeSymbol ?? null,
    nativePriceUSD,
    gasPriceGwei: null,
    method: `${SOLANA_LAMPORTS_PER_SIGNATURE} lamports base + median prioritisation fee (${priorityMicroLamportsPerCU} microLamports/CU x ${SOLANA_TRANSFER_COMPUTE_UNITS} CU)`,
    ...(chain.note ? { note: chain.note } : {}),
  };
}

async function quoteTron(chain: ChainDef, nativePriceUSD: number): Promise<ChainGasQuote> {
  const params = await withTimeout(async (signal) => {
    const res = await fetch(`${chain.rpc}/wallet/getchainparameters`, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} from TronGrid`);
    return (await res.json()) as { chainParameter: Array<{ key: string; value?: number }> };
  });

  const energyFeeSun = params.chainParameter.find((p) => p.key === 'getEnergyFee')?.value;
  if (typeof energyFeeSun !== 'number') throw new Error('getEnergyFee missing from chain parameters');

  const sun = TRON_TRANSFER_ENERGY * energyFeeSun;
  return {
    chainId: chain.id,
    label: chain.label,
    transferFeeUSD: (sun / SUN_PER_TRX) * nativePriceUSD,
    nativeUnits: sun,
    nativeSymbol: chain.nativeSymbol ?? null,
    nativePriceUSD,
    gasPriceGwei: null,
    method: `${TRON_TRANSFER_ENERGY} energy x ${energyFeeSun} sun/energy (getChainParameters)`,
    ...(chain.note ? { note: chain.note } : {}),
  };
}

/** BTC send at mempool.space's "half hour" fee rate (a typical, not urgent, send). */
async function quoteBitcoin(btcPriceUSD: number): Promise<NativeAssetQuote> {
  const rates = await withTimeout(async (signal) => {
    const res = await fetch(MEMPOOL_FEES_URL, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} from mempool.space`);
    return (await res.json()) as { halfHourFee?: number };
  });
  const satPerVb = rates.halfHourFee;
  if (typeof satPerVb !== 'number' || satPerVb <= 0) throw new Error('mempool.space returned no halfHourFee');
  const sats = satPerVb * BTC_TRANSFER_VBYTES;
  return {
    asset: 'BTC',
    chainId: 'bitcoin',
    transferFeeUSD: (sats / SATS_PER_BTC) * btcPriceUSD,
    method: `${satPerVb} sat/vB (mempool.space halfHourFee) x ${BTC_TRANSFER_VBYTES} vB`,
  };
}

export async function fetchNetworkFeeSnapshot(): Promise<NetworkFeeSnapshot> {
  const generatedAt = new Date().toISOString();
  const prices = await fetchNativePrices();
  const chains: Record<string, ChainGasQuote> = {};
  const errors: Array<{ chainId: string; error: string }> = [];

  await Promise.all(
    CHAINS.map(async (chain) => {
      try {
        if (chain.kind === 'abstracted') {
          chains[chain.id] = {
            chainId: chain.id,
            label: chain.label,
            transferFeeUSD: chain.fixedUsd ?? 0,
            nativeUnits: null,
            nativeSymbol: null,
            nativePriceUSD: null,
            gasPriceGwei: null,
            method: 'documented constant (gas abstracted, paid in the stablecoin sent)',
            estimated: true,
            ...(chain.note ? { note: chain.note } : {}),
          };
          return;
        }

        const price = chain.nativeCoinGeckoId ? prices[chain.nativeCoinGeckoId] : undefined;
        if (price === undefined) throw new Error(`no USD price for ${chain.nativeCoinGeckoId}`);

        if (chain.kind === 'evm') chains[chain.id] = await quoteEvmChain(chain, price);
        else if (chain.kind === 'solana') chains[chain.id] = await quoteSolana(chain, price);
        else if (chain.kind === 'tron') chains[chain.id] = await quoteTron(chain, price);
      } catch (e) {
        errors.push({ chainId: chain.id, error: e instanceof Error ? e.message : String(e) });
      }
    }),
  );

  const nativeAssets: NetworkFeeSnapshot['nativeAssets'] = {};

  // ETH itself moves in a plain 21k-gas transfer, not a 65k ERC-20 call.
  const eth = chains.ethereum;
  if (eth?.gasPriceGwei != null && eth.nativePriceUSD != null) {
    nativeAssets.ETH = {
      asset: 'ETH',
      chainId: 'ethereum',
      transferFeeUSD: eth.gasPriceGwei * 1e-9 * NATIVE_TRANSFER_GAS * eth.nativePriceUSD,
      method: `eth_gasPrice x ${NATIVE_TRANSFER_GAS} gas units (native transfer)`,
    };
  }

  try {
    const btcPrice = prices.bitcoin;
    if (btcPrice === undefined) throw new Error('no USD price for bitcoin');
    nativeAssets.BTC = await quoteBitcoin(btcPrice);
  } catch (e) {
    errors.push({ chainId: 'bitcoin', error: e instanceof Error ? e.message : String(e) });
  }

  return { generatedAt, chains, nativeAssets, errors };
}
