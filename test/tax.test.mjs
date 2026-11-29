import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMoney, estimateWages, screenEitc } from '../src/tax.mjs';

test('money input preserves cents and rejects blank, exponent, signed, and over-precision input', () => {
  for (const [input, expected] of [['0', 0], ['1.2', 120], [' 158.09 ', 15_809], ['99999999.99', 9_999_999_999]]) {
    assert.equal(parseMoney(input), expected, input);
  }
  for (const input of ['', ' ', '1.1.1', '-1', '+1', '1e3', '1.001', '100000000', '1,500']) {
    assert.equal(parseMoney(input), null, input);
  }
});

test('base deduction floors taxable income at zero and never subtracts withholding from tax', () => {
  assert.deepEqual(estimateWages('single', 1_609_999, 100_000), {
    wages: 1_609_999, withholding: 100_000, standardDeduction: 1_610_000,
    taxableIncome: 0, tax: 0, bands: [],
  });
  assert.equal(estimateWages('single', 3_840_000, 290_000).tax, 242_800);
  assert.equal(estimateWages('single', 1_610_005, 0).tax, 1);
});

test('all filing statuses agree with published tax at each bracket boundary', () => {
  const cases = [
    ['single', 16_100, [12_400, 50_400, 105_700, 201_775, 256_225, 640_600], [1_240, 5_800, 17_966, 41_024, 58_448, 192_979.25]],
    ['joint', 32_200, [24_800, 100_800, 211_400, 403_550, 512_450, 768_700], [2_480, 11_600, 35_932, 82_048, 116_896, 206_583.50]],
    ['surviving', 32_200, [24_800, 100_800, 211_400, 403_550, 512_450, 768_700], [2_480, 11_600, 35_932, 82_048, 116_896, 206_583.50]],
    ['separate', 16_100, [12_400, 50_400, 105_700, 201_775, 256_225, 384_350], [1_240, 5_800, 17_966, 41_024, 58_448, 103_291.75]],
    ['household', 24_150, [17_700, 67_450, 105_700, 201_750, 256_200, 640_600], [1_770, 7_740, 16_155, 39_207, 56_631, 191_171]],
  ];
  const nextRates = [12, 22, 24, 32, 35, 37];
  for (const [status, deduction, boundaries, taxes] of cases) {
    for (const [index, boundary] of boundaries.entries()) {
      const dollars = deduction + boundary;
      assert.equal(estimateWages(status, dollars * 100, 0).tax, Math.round(taxes[index] * 100), `${status} at ${boundary}`);
      assert.equal(estimateWages(status, (dollars + 1) * 100, 0).tax, Math.round(taxes[index] * 100) + nextRates[index], `${status} above ${boundary}`);
    }
  }
});

test('EITC income check respects exclusive upper limits, filing status, and child count', () => {
  assert.deepEqual(screenEitc('single', 1_953_999, 0), { limit: 1_954_000, withinRange: true });
  assert.deepEqual(screenEitc('single', 1_954_000, 0), { limit: 1_954_000, withinRange: false });
  assert.deepEqual(screenEitc('joint', 7_024_300, 3), { limit: 7_024_400, withinRange: true });
  assert.deepEqual(screenEitc('household', 0, 1), { limit: 5_159_300, withinRange: false });
  assert.equal(screenEitc('separate', 1_000_000, 1), null);
  assert.equal(screenEitc('single', 1_000_000, ''), null);
});
