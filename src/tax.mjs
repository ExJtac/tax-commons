/** 2026 planning figures from IRS Rev. Proc. 2025-32, sections 4.01, 4.06 and 4.14. */
export const TAX_YEAR = 2026;
export const RATES_SOURCE = 'https://www.irs.gov/irb/2025-45_IRB';
export const EITC_SOURCE = 'https://www.irs.gov/credits-deductions/individuals/earned-income-tax-credit/who-qualifies-for-the-earned-income-tax-credit-eitc';
export const EITC_TABLE = 'https://www.irs.gov/credits-deductions/individuals/earned-income-tax-credit/earned-income-and-earned-income-tax-credit-eitc-tables';

const jointBrackets = [24_800, 100_800, 211_400, 403_550, 512_450, 768_700];
export const FILING_STATUSES = {
  single: { name: 'Single', deduction: 16_100, brackets: [12_400, 50_400, 105_700, 201_775, 256_225, 640_600] },
  joint: { name: 'Married filing jointly', deduction: 32_200, brackets: jointBrackets },
  separate: { name: 'Married filing separately', deduction: 16_100, brackets: [12_400, 50_400, 105_700, 201_775, 256_225, 384_350] },
  household: { name: 'Head of household', deduction: 24_150, brackets: [17_700, 67_450, 105_700, 201_750, 256_200, 640_600] },
  surviving: { name: 'Qualifying surviving spouse', deduction: 32_200, brackets: jointBrackets },
};

const rates = [10, 12, 22, 24, 32, 35, 37];
const eitcLimits = {
  joint: [26_820, 58_863, 65_899, 70_244],
  other: [19_540, 51_593, 58_629, 62_974],
};

export function parseMoney(value) {
  const parts = /^([0-9]{1,8})(?:\.([0-9]{1,2}))?$/.exec(value.trim());
  if (!parts) return null;
  return Number(parts[1]) * 100 + Number((parts[2] ?? '').padEnd(2, '0'));
}

/** Dollar amounts enter and leave as integer cents. This is marginal-rate math for planning. */
export function estimateWages(status, wages, withholding) {
  if (!Object.hasOwn(FILING_STATUSES, status)) throw new RangeError('Unknown filing status');
  if (![wages, withholding].every(amount => Number.isSafeInteger(amount) && amount >= 0 && amount <= 9_999_999_999)) {
    throw new RangeError('Enter a nonnegative dollar amount with up to eight digits before the decimal.');
  }
  const { deduction, brackets } = FILING_STATUSES[status];
  const standardDeduction = deduction * 100;
  const taxableIncome = Math.max(wages - standardDeduction, 0);
  let lower = 0;
  const bands = rates.flatMap((rate, index) => {
    const upper = index < brackets.length ? brackets[index] * 100 : Infinity;
    const amount = Math.max(Math.min(taxableIncome, upper) - lower, 0);
    lower = upper;
    return amount > 0 ? [{ rate, amount, weightedTax: amount * rate }] : [];
  });
  const tax = Math.round(bands.reduce((sum, band) => sum + band.weightedTax, 0) / 100);
  return { wages, withholding, standardDeduction, taxableIncome, tax, bands };
}

/** Wage-only income screen. The result never determines eligibility. */
export function screenEitc(status, wages, children) {
  if (!Object.hasOwn(FILING_STATUSES, status) || status === 'separate' ||
      !Number.isSafeInteger(wages) || wages < 0 || ![0, 1, 2, 3].includes(children)) return null;
  const limit = eitcLimits[status === 'joint' ? 'joint' : 'other'][children] * 100;
  return { limit, withinRange: wages >= 100 && wages < limit };
}
