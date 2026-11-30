import traditionalData from '../../public/data/traditional.json';
import digitalWalletsData from '../../public/data/digital_wallets.json';
import remittanceData from '../../public/data/remittance.json';
import cryptoData from '../../public/data/crypto.json';
import { CategoryData, CategoryInfo, CountryOption } from '@/types';

// Type assertions for JSON imports
export const traditional = traditionalData as CategoryData;
export const digitalWallets = digitalWalletsData as CategoryData;
export const remittance = remittanceData as CategoryData;
export const crypto = cryptoData as CategoryData;

// All categories combined
export const allCategories: CategoryData[] = [
  traditional,
  digitalWallets,
  remittance,
  crypto,
];

// Category display information
export const categoryInfo: CategoryInfo[] = [
  {
    id: 'traditional_methods',
    name: 'Traditional Banking',
    description: 'Bank wires, ACH transfers, and established banking services',
    icon: '🏦',
  },
  {
    id: 'digital_wallets',
    name: 'Digital Wallets',
    description: 'Peer-to-peer payment apps and digital payment platforms',
    icon: '📱',
  },
  {
    id: 'remittance_services',
    name: 'Remittance Services',
    description: 'Specialized international money transfer services',
    icon: '🌍',
  },
  {
    id: 'crypto_routes',
    name: 'Stablecoins',
    description: 'USDC and USDT transfer routes with modeled local off-ramps',
    icon: '$',
  },
];

// Available countries for selection
export const countries: CountryOption[] = [
  { code: 'US', name: 'United States' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'EU', name: 'European Union' },
  { code: 'CA', name: 'Canada' },
  { code: 'MX', name: 'Mexico' },
  { code: 'IN', name: 'India' },
  { code: 'PH', name: 'Philippines' },
  { code: 'CN', name: 'China' },
  { code: 'JP', name: 'Japan' },
  { code: 'AU', name: 'Australia' },
  { code: 'BR', name: 'Brazil' },
  { code: 'NG', name: 'Nigeria' },
  { code: 'OTHER', name: 'Other International' },
];

// Helper to get category info by id
export function getCategoryInfo(categoryId: string): CategoryInfo | undefined {
  return categoryInfo.find((c) => c.id === categoryId);
}
