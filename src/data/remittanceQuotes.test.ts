import assert from 'node:assert/strict';
import test from 'node:test';

import { getRemittanceBestFee, quoteToComputed, type RemittanceQuote } from './remittanceQuotes';

const baseQuote: RemittanceQuote = {
  provider: 'western_union', corridor: 'US-MX', sendAmount: 1000,
  sendCurrency: 'USD', receiveCurrency: 'MXN', payIn: 'BANK', payInLabel: 'Bank',
  payInCategory: 'bank_account', payOut: 'BANK', payOutLabel: 'Bank',
  payOutCategory: 'bank_deposit', fxRate: 18, receiveAmount: 18_000,
  feeUSD: 10, totalChargedUSD: 1010, speedLabel: 'Same day',
  speedMinutesMin: 0, speedMinutesMax: 1440, speedBucket: 'same_day',
  fetchedAt: '2026-10-07T00:00:00.000Z', interbankRate: 18,
};

test('on-top provider fees are normalized to the total-send budget', () => {
  const result = quoteToComputed(baseQuote, 18);
  assert.equal(result.receiveAmountLocal, 17_820);
  assert.equal(result.totalCost.typical, 10);
  assert.equal(getRemittanceBestFee([baseQuote], 'US-MX', 1000), 10);
});

test('payout side is named after the delivery method', () => {
  const pickup = { ...baseQuote, payOut: 'CASH_PICKUP', payOutCategory: 'cash_pickup' as const };
  assert.equal(quoteToComputed(pickup, 18).methodName, 'Western Union · ACH → Cash pickup');
  const wuHome = { ...baseQuote, provider: 'western_union' as const, payIn: 'AC', payOut: 'HD', payOutCategory: 'other' as const };
  assert.match(quoteToComputed(wuHome, 18).methodName, /→ Home delivery$/);
});
