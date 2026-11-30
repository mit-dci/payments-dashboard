// Range value type for min/max/value patterns
export interface RangeValue {
  min?: number;
  max?: number;
  value?: number;
  approx?: number;
  note?: string;
}

// Amount-based fee tier (used when fees differ significantly by transfer amount)
export interface FeeAmountTier {
  maxAmount: number;  // use this tier when transfer amount <= maxAmount
  min: number;
  max: number;
  value: number;
}

// Fee structures for different method types
export interface BaseFee {
  min?: number;
  max?: number;
  value?: number;
  description?: string;
  minFeeUSD?: number;
  maxFeeUSD?: number;
  tiers?: FeeAmountTier[];  // if present, select tier based on transfer amount
}

export interface TraditionalFees {
  sendFeeUSD?: BaseFee;
  receiveFeeUSD?: BaseFee;
  fxSpreadPercent?: BaseFee;
  swiftFeeUSD?: BaseFee;
  additionalFeesUSD?: BaseFee;
}

export interface DigitalWalletFees {
  sendFeeUSD?: BaseFee;
  sendFeePercent?: BaseFee;
  receiveFeeUSD?: BaseFee;
  fxSpreadPercent?: BaseFee;
}

export interface RemittanceFees {
  sendFeeUSD?: BaseFee;
  sendFeePercent?: BaseFee;
  receiveFeeUSD?: BaseFee;
  fxSpreadPercent?: BaseFee;
}

export interface CryptoFees {
  onRampFeeUSD?: BaseFee;
  onRampFeePercent?: BaseFee;
  onRampSpreadPercent?: BaseFee;
  networkFeeUSD?: BaseFee;
  offRampFeeUSD?: BaseFee;
  offRampFeePercent?: BaseFee;
  fxLossPercent?: BaseFee;
  additionalFeesPercent?: BaseFee & { spreadPercent?: number };
}

// Union type for all fee structures
export type FeeStructure = TraditionalFees | DigitalWalletFees | RemittanceFees | CryptoFees;

// Per-stage speed breakdown for multi-step methods (e.g. crypto routes)
export interface SpeedBreakdown {
  onRamp?: string;
  network?: string;
  offRamp?: string;
}

// Provider flow for multi-step methods — shows who handles each leg
export interface ProviderFlow {
  onRamp?: string;      // e.g. "Coinbase ACH"
  network?: string;     // e.g. "ETH Mainnet" or "Base L2"
  offRamp?: string;     // e.g. "Bitso"
  settlement?: string;  // e.g. "SPEI"
}

// Estimated FX price source for the stablecoin → local-currency off-ramp leg.
export interface FxRateSource {
  market: string;       // source namespace, e.g. "coingecko" or "luno"
  instrument: string;   // source pair, e.g. "USDC-MXN"
}

// Transfer method interface
export interface TransferMethod {
  id: string;
  name: string;
  availability: string;
  fees: FeeStructure;
  speed: string;
  speedBreakdown?: SpeedBreakdown;
  providerFlow?: ProviderFlow;
  totalCostOn1000USD: RangeValue;
  maxLimitUSD?: RangeValue;
  // Hard per-transfer limits: outside them the route is shown as not available.
  minAmountUSD?: number;
  maxAmountUSD?: number;
  fxConversionPoint?: string;
  receiveCurrency?: string;
  corridors?: string[];
  replaces?: string;
  source?: string;
  receiveNote?: string;
  fxRateSource?: FxRateSource;
  /**
   * Set when the off-ramp exists on paper but can't actually convert this
   * asset to local currency (e.g. a stablecoin/local book with no buyers).
   * The route is shown greyed out with this reason whenever the recipient
   * receives fiat.
   */
  offRampUnavailableReason?: string;
  /**
   * Chain whose Coinbase send fee (hourly gas snapshot × Coinbase's billing
   * model in chain-support.json) replaces the static `networkFeeUSD` — only
   * for routes where Coinbase charges one (USDT anywhere, USDC on Ethereum).
   * Static values stay as the fallback when the snapshot has no price.
   */
  networkFeeSource?: { chain: string };
}

// Category data structure from JSON
export interface CategoryData {
  category: string;
  baseCurrency: string;
  methods: TransferMethod[];
}

export type FeeCategory = 'flat' | 'fx' | 'onramp' | 'offramp' | 'network';

export interface FeeToggles {
  sendingInUSD: boolean;    // sender pays USD → crypto on-ramp fee applies
  receivingInUSD: boolean;  // recipient receives fiat → crypto off-ramp fee applies
}

export const DEFAULT_FEE_TOGGLES: FeeToggles = {
  sendingInUSD: true,
  receivingInUSD: true,
};

// Speed filter tiers — index is the tier value passed to calculateCategoryResults
export const SPEED_TIERS = [
  { tier: 0, label: 'Instant',    sublabel: 'secs / mins',    icon: '⚡' },
  { tier: 1, label: 'Same Day',   sublabel: '< 24 hours',     icon: '🌅' },
  { tier: 2, label: '< 3 Days',   sublabel: 'ACH / rails',    icon: '📅' },
  { tier: 3, label: 'Any Speed',  sublabel: 'no filter',      icon: '∞'  },
] as const;

// Computed cost result
export interface FeeBreakdownItem {
  label: string;
  minCost: number;
  typicalCost: number;
  maxCost: number;
  feeCategory: FeeCategory;
}

export interface ComputedCost {
  methodId: string;
  methodName: string;
  availability: string;
  speed: string;
  speedBreakdown?: SpeedBreakdown;
  providerFlow?: ProviderFlow;
  maxLimit: RangeValue | undefined;
  totalCost: {
    min: number;
    typical: number;
    max: number;
  };
  netReceived: {
    min: number;
    typical: number;
    max: number;
  };
  /** Local payout derived from the same exchange snapshot or provider quote as the cost. */
  receiveAmountLocal?: number;
  feeBreakdown: FeeBreakdownItem[];
  fxConversionPoint?: string;
  receiveCurrency?: string;
  source?: string;
  receiveNote?: string;
  isAvailable?: boolean;
  unavailableReason?: string;
  /** Headline for an unavailable route; UI defaults to "Estimated rate unavailable". */
  unavailableTitle?: string;
  estimatedOffRampRate?: {
    rate: number;
    base: string;
    quote: string;
    source: string;
    timestamp: string | null;
    isAnomaly?: boolean;
  };
  // Payment method granularity — populated for remittance quotes (exact) and
  // crypto routes (derived from providerFlow.onRamp). Absent for traditional /
  // digital wallets, which pass through all method filters.
  payInCategory?: string;
  payOutCategory?: string;
}

// Transfer input state
export interface TransferInput {
  fromCountry: string;
  toCountry: string;
  amount: number;
}

// Country option for dropdowns
export interface CountryOption {
  code: string;
  name: string;
}

// Category display info
export interface CategoryInfo {
  id: string;
  name: string;
  description: string;
  icon: string;
}
