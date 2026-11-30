import assert from 'node:assert/strict';
import test from 'node:test';
import { parseBidLevels } from './exchange-bids';

test('public book shapes yield the highest executable bid with positive quantity', () => {
  const bitso = parseBidLevels([
    { price: '18.01', amount: '120' },
    { price: '18.02', amount: '0' },
    { price: '18.00', amount: '300' },
  ], 'object');
  assert.deepEqual(bitso, [{ price: 18.01, amount: 120 }, { price: 18, amount: 300 }]);

  const btcturk = parseBidLevels([['49.10', '2'], ['49.15', '12000']], 'tuple');
  assert.deepEqual(btcturk[0], { price: 49.15, amount: 12000 });

  const coindcx = parseBidLevels({ '98.80': '160', '98.83': '2349' }, 'map');
  assert.deepEqual(coindcx[0], { price: 98.83, amount: 2349 });

  const luno = parseBidLevels([{ price: '1364', volume: '1218.54' }], 'object', 'volume');
  assert.deepEqual(luno[0], { price: 1364, amount: 1218.54 });
});

test('invalid or empty bid levels cannot become a sell price', () => {
  assert.deepEqual(parseBidLevels([['0', '100'], ['10', '-2'], ['bad', '3']], 'tuple'), []);
  assert.deepEqual(parseBidLevels(null, 'map'), []);
});
