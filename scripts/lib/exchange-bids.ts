/** Sell-side stablecoin prices from the destination exchanges' public books. */

export type StablecoinAsset = 'USDC' | 'USDT';

// `mid` is retained for consumers of fx-current.json; it now contains a bid.
export interface StablecoinFxRate {
  mid: number;
  source: string;
  exchangeId: string;
  timestamp: string;
  priceType: 'bestBid';
  bidDepthBase?: number;
}

export interface StablecoinFxSnapshot {
  generatedAt: string;
  source: 'exchange-orderbooks';
  rates: Record<string, StablecoinFxRate>;
  errors: Array<{ key: string; error: string }>;
}

type BidLevel = { price: number; amount: number };
type Book = { bids: BidLevel[]; timestamp: string };
const ASSETS: StablecoinAsset[] = ['USDC', 'USDT'];
const REQUEST_TIMEOUT_MS = 10_000;

const CORRIDORS = [
  { exchangeId: 'bitso', currency: 'MXN' },
  { exchangeId: 'mercado_bitcoin', currency: 'BRL' },
  { exchangeId: 'coindcx', currency: 'INR' },
  { exchangeId: 'coinspro', currency: 'PHP' },
  { exchangeId: 'indodax', currency: 'IDR' },
  { exchangeId: 'btcturk', currency: 'TRY' },
  { exchangeId: 'bitso', currency: 'ARS' },
] as const;

async function getJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function positive(value: unknown): number {
  const number = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function timestamp(value: unknown, observedAt: string): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(value < 1e12 ? value * 1000 : value);
    if (Number.isFinite(date.getTime())) return date.toISOString();
  }
  if (typeof value === 'string') {
    const date = new Date(value);
    if (Number.isFinite(date.getTime())) return date.toISOString();
  }
  return observedAt;
}

/** Parse exchange bid ladders, rejecting missing or malformed prices/quantities. */
export function parseBidLevels(value: unknown, shape: 'tuple' | 'object' | 'map', amountField = 'amount'): BidLevel[] {
  let rows: BidLevel[] = [];
  if (shape === 'tuple' && Array.isArray(value)) {
    rows = value.map(row => Array.isArray(row)
      ? { price: positive(row[0]), amount: positive(row[1]) }
      : { price: 0, amount: 0 });
  } else if (shape === 'object' && Array.isArray(value)) {
    rows = value.map(row => {
      const item = record(row);
      return { price: positive(item.price), amount: positive(item[amountField]) };
    });
  } else if (shape === 'map') {
    rows = Object.entries(record(value)).map(([price, amount]) => ({ price: positive(price), amount: positive(amount) }));
  }
  return rows.filter(row => row.price > 0 && row.amount > 0).sort((a, b) => b.price - a.price);
}

/** Visible bid depth is a warning signal; a best bid alone does not promise a large fill. */
function book(bids: BidLevel[], exchangeTimestamp: unknown, observedAt: string): Book {
  if (!bids.length) throw new Error('No executable bids in the public book');
  return { bids, timestamp: timestamp(exchangeTimestamp, observedAt) };
}

async function exchangeBook(exchangeId: string, asset: StablecoinAsset, currency: string): Promise<Book> {
  const observedAt = new Date().toISOString();
  if (exchangeId === 'bitso') {
    // Bitso's USD Digital Dollars book is the USDC off-ramp.
    const base = asset === 'USDC' ? 'usd' : 'usdt';
    const payload = record(record(await getJson(`https://api.bitso.com/v3/order_book?book=${base}_${currency.toLowerCase()}&aggregate=true`)).payload);
    return book(parseBidLevels(payload.bids, 'object'), payload.updated_at, observedAt);
  }
  if (exchangeId === 'mercado_bitcoin') {
    const payload = record(await getJson(`https://api.mercadobitcoin.net/api/v4/${asset}-${currency}/orderbook?limit=100`));
    return book(parseBidLevels(payload.bids, 'tuple'), payload.timestamp, observedAt);
  }
  if (exchangeId === 'coindcx') {
    const payload = record(await getJson(`https://api.coindcx.com/market_data/orderbook?pair=I-${asset}_${currency}`));
    return book(parseBidLevels(payload.bids, 'map'), payload.timestamp, observedAt);
  }
  if (exchangeId === 'coinspro') {
    const payload = record(await getJson(`https://api.pro.coins.ph/openapi/quote/v1/depth?symbol=${asset}${currency}&limit=200`));
    return book(parseBidLevels(payload.bids, 'tuple'), undefined, observedAt);
  }
  if (exchangeId === 'indodax') {
    const payload = record(await getJson(`https://indodax.com/api/depth/${asset.toLowerCase()}${currency.toLowerCase()}`));
    return book(parseBidLevels(payload.buy, 'tuple'), undefined, observedAt);
  }
  if (exchangeId === 'btcturk') {
    const payload = record(record(await getJson(`https://api.btcturk.com/api/v2/orderbook?pairSymbol=${asset}${currency}&limit=100`)).data);
    return book(parseBidLevels(payload.bids, 'tuple'), payload.timestamp, observedAt);
  }
  if (exchangeId === 'luno') {
    const payload = record(await getJson(`https://api.luno.com/api/1/orderbook_top?pair=${asset}${currency}`));
    return book(parseBidLevels(payload.bids, 'object', 'volume'), payload.timestamp, observedAt);
  }
  throw new Error(`Unsupported exchange ${exchangeId}`);
}

function storeBook(
  rates: Record<string, StablecoinFxRate>,
  marketKey: string,
  instrument: string,
  exchangeId: string,
  result: Book,
) {
  rates[`${marketKey}:${instrument}`] = {
    mid: result.bids[0].price,
    source: exchangeId,
    exchangeId,
    timestamp: result.timestamp,
    priceType: 'bestBid',
    bidDepthBase: result.bids.reduce((sum, level) => sum + level.amount, 0),
  };
}

async function quidaxBids(): Promise<Record<StablecoinAsset, number>> {
  const payload = record(record(await getJson('https://app.quidax.io/api/v1/markets/tickers')).data);
  const usdcUsdt = positive(record(record(payload.usdcusdt).ticker).buy);
  const usdtNgn = positive(record(record(payload.usdtngn).ticker).buy);
  if (!usdcUsdt || !usdtNgn) throw new Error('Missing Quidax USDC/USDT or USDT/NGN bid');
  return { USDC: usdcUsdt * usdtNgn, USDT: usdtNgn };
}

export async function fetchStablecoinFxSnapshot(): Promise<StablecoinFxSnapshot> {
  const generatedAt = new Date().toISOString();
  const rates: Record<string, StablecoinFxRate> = {};
  const errors: StablecoinFxSnapshot['errors'] = [];

  for (const { exchangeId, currency } of CORRIDORS) {
    for (const asset of ASSETS) {
      const instrument = `${asset}-${currency}`;
      const key = `coingecko:${instrument}`; // Existing corridor keys remain compatible.
      try {
        const result = await exchangeBook(exchangeId, asset, currency);
        storeBook(rates, 'coingecko', instrument, exchangeId, result);
      } catch (error) {
        errors.push({ key, error: error instanceof Error ? error.message : String(error) });
      }
    }
  }

  for (const asset of ASSETS) {
    const instrument = `${asset}-NGN`;
    try {
      const result = await exchangeBook('luno', asset, 'NGN');
      storeBook(rates, 'luno', instrument, 'luno', result);
    } catch (error) {
      errors.push({ key: `luno:${instrument}`, error: error instanceof Error ? error.message : String(error) });
    }
  }
  try {
    const bids = await quidaxBids();
    for (const asset of ASSETS) {
      const instrument = `${asset}-NGN`;
      rates[`quidax:${instrument}`] = {
        mid: bids[asset], source: 'quidax', exchangeId: 'quidax',
        timestamp: new Date().toISOString(), priceType: 'bestBid',
      };
    }
  } catch (error) {
    for (const asset of ASSETS) errors.push({
      key: `quidax:${asset}-NGN`, error: error instanceof Error ? error.message : String(error),
    });
  }
  return { generatedAt, source: 'exchange-orderbooks', rates, errors };
}

export function cryptoMidsFromSnapshot(snapshot: StablecoinFxSnapshot): Record<string, number> {
  return Object.fromEntries(Object.entries(snapshot.rates).filter(([, rate]) => rate.mid > 0).map(([key, rate]) => [key, rate.mid]));
}
