import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareReturn, incomeTax, earnedIncomeCredit } from '../src/return/calculate.mjs';

const person = year => ({ year, januaryFirst: false });
const child = (year, changes = {}) => ({ ...person(year), relationship: 'Son', months: 12, student: false, ...changes });
const w2 = (wages, withholding = 0) => ({ wages: wages * 100, withholding: withholding * 100, reporting: 'clear' });
const household = (changes = {}) => ({
  status: 'household', filer: person(1990), interest: 0, scopeConfirmed: true,
  w2s: [w2(38_400, 100)], children: [child(2015)], ...changes,
});

test('IRS Publication 1040 examples for tax and EIC table lookups', () => {
  // https://www.irs.gov/publications/p1040, sample tax table and EIC example.
  assert.equal(incomeTax('joint', 25_300), 2_562);
  assert.equal(incomeTax('surviving', 25_300), 2_562);
  assert.equal(earnedIncomeCredit({ status: 'single', wages: 2_455, agi: 2_455, eicChildren: 1 }), 842);
});

test('IRS Publication 596 chapter 6 second example reproduces both EIC worksheet lookups and line 27a', () => {
  // https://www.irs.gov/publications/p596. The IRS publishes the income and EIC figures.
  const result = prepareReturn(household({
    status: 'joint', spouse: person(1989),
    w2s: [w2(15_000), w2(18_030)], interest: 52_500, children: [child(2015), child(2017)],
  }));
  assert.deepEqual([result.wages, result.agi, result.lines['27a']], [33_030, 33_555, 6_498]);
  assert.equal(earnedIncomeCredit({ status: 'joint', wages: 33_030, agi: 33_030, eicChildren: 2 }), 6_614);
  assert.equal(result.credits.nonrefundable, 206);
  assert.equal(result.credits.refundable, 3_400);
  assert.equal(result.refund, 9_898);
});

test('Schedule 8812 examples and older-child credit', () => {
  // https://www.irs.gov/instructions/i1040s8, qualifying child example of a dependent already 17.
  const olderChild = prepareReturn(household({ children: [child(2008)] }));
  assert.equal(olderChild.credits.qualifying, 0);
  assert.equal(olderChild.credits.other, 1);
  assert.equal(olderChild.lines[19], 500);
  assert.equal(olderChild.lines[28], 0);
  assert.ok(olderChild.lines['27a'] > 0);

  // https://www.irs.gov/pub/irs-prior/f1040s8--2025.pdf, line 10 rounding examples.
  for (const [income, base] of [[200_425, 1_000], [201_025, 2_000]]) {
    const phased = prepareReturn(household({ status: 'single', w2s: [w2(income)] }));
    assert.equal(phased.credits.phaseoutBase, base);
    assert.equal(phased.credits.potential, 2_200 - base * .05);
  }
});

test('EIC table footnotes preserve the last eligible whole-dollar amounts', () => {
  const bands = [
    ['single', 0, 19_104, 0],
    ['joint', 0, 26_214, 1],
    ['household', 1, 50_434, 3],
    ['single', 2, 57_310, 1],
    ['joint', 1, 57_554, 0],
    ['surviving', 3, 61_555, 1],
    ['joint', 2, 64_430, 3],
    ['joint', 3, 68_675, 3],
  ];
  for (const [status, eicChildren, limit, last] of bands) {
    const lookup = income => earnedIncomeCredit({ status, wages: income, agi: income, eicChildren, ageTest: true });
    assert.equal(lookup(limit - 1), last);
    assert.equal(lookup(limit), 0);
  }
});

test('tax table early rows and worksheet threshold use IRS dollar amounts', () => {
  for (const [income, expected] of [[0,0],[4,0],[5,1],[14,1],[15,2],[24,2],[25,4],[2_999,299],[3_000,303],[99_999,16_909],[100_000,16_914]]) {
    assert.equal(incomeTax('single', income), expected, String(income));
  }
});

test('wages are aggregated before rounding and child credits respect wage and per-child limits', () => {
  const noCredit = prepareReturn(household({ w2s: [w2(2_500)], children: [child(2015)] }));
  assert.equal(noCredit.credits.refundable, 0);
  const result = prepareReturn(household({ w2s: [w2(3_000.49), w2(3_000.49)] }));
  assert.equal(result.wages, 6_001);
  assert.equal(result.credits.refundable, 525);
  assert.equal(result.payments, result.eic + 525);
});

test('Schedule 8812 compares both methods for three qualifying children', () => {
  const children = [child(2015), child(2017), child(2018)];
  const data = household({ children, w2s: [w2(2_000)] });
  assert.match(prepareReturn(data).error, /boxes 4 and 6/);
  const result = prepareReturn({ ...data, w2s: [{ ...w2(2_000), socialSecurity: 175_000, medicare: 35_000 }] });
  assert.equal(result.credits.payrollApplies, true);
  assert.equal(result.credits.payrollMethod, result.credits.payroll - result.eic);
  assert.ok(result.credits.refundable > result.credits.wageMethod);
  const capped = prepareReturn(household({ status: 'joint', spouse: person(1989), children, w2s: [w2(43_000)] }));
  assert.equal(capped.credits.payrollApplies, false);
  assert.equal(capped.credits.refundable, 5_100);
});

test('computes a balance due and rejects unsupported or unconfirmed input', () => {
  const result = prepareReturn(household({ status: 'single', w2s: [w2(60_000)], children: [child(2015)] }));
  assert.equal(result.lines[37], result.totalTax);
  assert.ok(result.due > 0);
  assert.equal(result.lines['35a'], 0);
  assert.match(prepareReturn(household({ status: 'separate' })).error, /supported filing status/);
  assert.match(prepareReturn(household({ scopeConfirmed: false })).error, /scope item/);
  assert.match(prepareReturn(household({ interest: 150_001 })).error, /Schedule B/);
  assert.match(prepareReturn(household({ children: [child(2001, { student: true })] })).error, /child’s age/);
  assert.match(prepareReturn(household({ filer: { year: 1961, januaryFirst: true } })).error, /under age 65/);
});

const withOvertime = (wages, method, amount, confirmed = true) => ({
  ...w2(wages), overtime: { method, amount: Math.round(amount * 100), confirmed },
});

test('2025 Form 1040 instructions and Notice 2025-69 isolate the federally required premium', () => {
  // IRS 1040 instructions, Schedule 1-A Part III Examples 1–3 use three ways to identify the same $5,000.
  // Notice 2025-69, Examples 1 and 2 show separately reported premium and combined time-and-a-half pay.
  for (const [wages, method, recordAmount] of [
    [65_000, 'reported', 5_000], [65_000, 'timeAndHalf', 15_000],
    [70_000, 'doublePremium', 10_000], [70_000, 'doubleTotal', 20_000],
  ]) {
    const result = prepareReturn(household({
      status: 'single', children: [], w2s: [withOvertime(wages, method, recordAmount)],
    }));
    assert.equal(result.overtime.qualified, 5_000, method);
    assert.equal(result.lines['13b'], 5_000, method);
    assert.equal(result.lines['1a'], wages, method);
    assert.equal(result.lines['11b'], wages, method);
    assert.equal(result.lines[14], 20_750, method);
    assert.equal(result.lines[15], wages - 20_750, method);
  }
});

test('IRS Internal Revenue Manual examples reproduce the cap and income phaseout', () => {
  // IRM 21.6.4.4.3.2, examples below paragraph 3.
  const single = prepareReturn(household({
    status: 'single', children: [], w2s: [withOvertime(165_000, 'reported', 27_000)],
  }));
  assert.equal(single.overtime.qualified, 27_000);
  assert.equal(single.overtime.limited, 12_500);
  assert.equal(single.overtime.phaseout, 1_500);
  assert.equal(single.lines['13b'], 11_000);
  const joint = prepareReturn(household({
    status: 'joint', spouse: person(1989), children: [],
    w2s: [withOvertime(110_000, 'reported', 25_000), withOvertime(90_000, 'reported', 10_000)],
  }));
  assert.equal(joint.overtime.qualified, 35_000);
  assert.equal(joint.overtime.phaseout, 0);
  assert.equal(joint.lines['13b'], 25_000);
});

test('Schedule 1-A rounds down phaseout thousands and rounds pooled premiums once', () => {
  for (const [wages, reduction, deduction] of [[150_050, 0, 600], [151_500, 100, 500], [156_000, 600, 0]]) {
    const result = prepareReturn(household({
      status: 'surviving', w2s: [withOvertime(wages, 'reported', 600)],
    }));
    assert.equal(result.overtime.phaseout, reduction);
    assert.equal(result.lines['13b'], deduction);
  }
  const result = prepareReturn(household({
    w2s: [withOvertime(15_000, 'timeAndHalf', .99), withOvertime(10_000, 'reported', .17)],
  }));
  assert.equal(result.lines['13b'], 1);
});

test('the overtime deduction retains EITC earnings and recalculates the child credit split and refund', () => {
  const before = prepareReturn(household({ w2s: [w2(41_000, 100)] }));
  const after = prepareReturn(household({ w2s: [{ ...withOvertime(41_000, 'timeAndHalf', 15_000), withholding: 10_000 }] }));
  assert.equal(after.lines['11b'], before.lines['11b']);
  assert.equal(after.lines['27a'], before.lines['27a']);
  assert.deepEqual([before.lines[16], after.lines[16]], [1_745, 1_238]);
  assert.deepEqual([before.lines[28], after.lines[28]], [455, 962]);
  assert.equal(after.refund - before.refund, 507);
});

test('unsupported or unconfirmed overtime fails closed', () => {
  for (const [form, error] of [
    [withOvertime(20_000, 'reported', 2_000, false), /confirm the eligibility rules/],
    [withOvertime(20_000, 'doubleTotal', 0), /enter a positive amount/],
    [withOvertime(20_000, 'unspecified', 5_000), /select how your overtime was reported/],
    [withOvertime(20_000, 'reported', 21_000), /cannot exceed that form’s Box 1 wages/],
  ]) {
    assert.match(prepareReturn(household({ w2s: [form] })).error, error);
  }
});

test('Box 10 benefits stop a return when Form 2441 details are missing', () => {
  // IRS 2025 Instructions for Form 2441, line 16 example: $2,000 paid by the employer
  // and $900 of qualifying expenses. The return cannot be prepared from Box 1 alone.
  const data = household({
    children: [child(2020)],
    w2s: [withOvertime(24_000, 'timeAndHalf', 3_000), { ...w2(10_000), reporting: 'dependentCare' }],
  });
  const result = prepareReturn(data);
  assert.match(result.error, /W-2 2: Dependent care benefits.*Form 2441/);
  const incomplete = prepareReturn({ ...data, w2s: [data.w2s[0], { ...w2(10_000), careBenefits: 200_000 }] });
  assert.match(incomplete.error, /Complete Form 2441/);
  assert.equal(incomplete.lines, undefined);
  assert.equal(result.w2Index, 1);
  assert.match(result.source, /irs\.gov\/instructions\/i2441/);
  assert.equal(result.lines, undefined);
  assert.equal(result.refund, undefined);
  const ordinaryForm = prepareReturn({ ...data, w2s: [data.w2s[0], w2(10_000)] });
  assert.equal(ordinaryForm.lines['13b'], 1_000);
  assert.ok(ordinaryForm.lines['27a'] > 0);
});

test('every W-2 needs an explicit answer and unsupported entries suppress Form 1040 values', () => {
  for (const [reporting, reason] of [
    [undefined, /Check whether/],
    ['', /Check whether/],
    ['unknown-option', /Check whether/],
    ['unsure', /tax helper/],
    ['allocatedTips', /Form 4137/],
    ['combatPay', /Earned Income Tax Credit and Additional Child Tax Credit/],
    ['adoption', /Form 8839/],
    ['statutoryEmployee', /Schedule C/],
  ]) {
    const result = prepareReturn(household({ w2s: [{ ...w2(38_400), reporting }] }));
    assert.match(result.error, reason, String(reporting));
    assert.equal(result.lines, undefined, String(reporting));
  }
});


test('IRS Publication 503 allows the two-child expense limit when only one has paid care', () => {
  // https://www.irs.gov/publications/p503, Amount of Credit, Dollar Limit.
  const result = prepareReturn(household({
    status: 'joint', spouse: person(1989),
    w2s: [{ ...w2(30_000), earner: 'filer' }, { ...w2(30_000), earner: 'spouse' }],
    children: [child(2022), child(2014)],
    childCare: { confirmed: true, providers: [600_000], expenses: [600_000, 0] },
  }));
  assert.ok(!result.error, result.error);
  assert.equal(result.care.expenseLimit, 6_000);
  assert.equal(result.care.creditBase, 6_000);
  assert.equal(result.care.percentage, 20);
  assert.equal(result.lines[20], 1_200);
});

test('IRS Publication 503 uses only qualifying months for a child who turns 13', () => {
  // $500 monthly through April for a May 1 birthday (Dollar Limit, Example 1).
  const data = household({
    w2s: [w2(41_000)], children: [child(2012)],
    childCare: { confirmed: true, providers: [600_000], expenses: [200_000] },
  });
  const result = prepareReturn(data);
  assert.ok(!result.error, result.error);
  assert.equal(result.care.creditBase, 2_000);
  assert.equal(result.care.credit, 440);
  assert.match(prepareReturn({ ...data, children: [child(2012, { januaryFirst: true })] }).error, /under 13/);
});

test('Form 2441 applies the income table, expense cap, lower-earning spouse and available tax', () => {
  const data = household({
    w2s: [w2(41_000)], childCare: { confirmed: true, providers: [400_000], expenses: [400_000] },
  });
  for (const [income, percent] of [[15_000, 35], [15_001, 34], [41_000, 22], [41_001, 21], [43_000, 21], [43_001, 20]]) {
    const result = prepareReturn({ ...data, w2s: [w2(income)] });
    assert.equal(result.care.percentage, percent, String(income));
  }
  const joint = prepareReturn({
    ...data, status: 'joint', spouse: person(1989),
    w2s: [{ ...w2(2_400), earner: 'filer' }, { ...w2(47_600), earner: 'spouse' }],
  });
  assert.deepEqual([joint.care.cappedExpenses, joint.care.creditBase, joint.care.credit], [3_000, 2_400, 480]);

  const lowTax = prepareReturn({ ...data, w2s: [w2(25_000)] });
  assert.deepEqual([lowTax.care.beforeTaxLimit, lowTax.care.taxLimit, lowTax.lines[20]], [900, 139, 139]);
});

test('Form 2441 before Schedule 8812 can raise the refundable Child Tax Credit', () => {
  const data = household({ w2s: [w2(41_000)] });
  const withoutCare = prepareReturn(data);
  const withCare = prepareReturn({
    ...data, childCare: { confirmed: true, providers: [300_000], expenses: [300_000] },
  });
  // HOH, $17,375 taxable, IRS tax table $1,745, $3,000 care x 22% = $660.
  assert.equal(withCare.tax, 1_745);
  assert.deepEqual([withCare.lines[19], withCare.lines[20], withCare.lines[21]], [1_085, 660, 1_745]);
  assert.deepEqual([withoutCare.lines[28], withCare.lines[28]], [455, 1_115]);
  assert.equal(withCare.lines['27a'], withoutCare.lines['27a']);
  assert.equal(withCare.refund - withoutCare.refund, 660);
});

test('incomplete or unsupported care claims return a filing error instead of form lines', () => {
  const care = { confirmed: true, providers: [300_000], expenses: [300_000] };
  const cases = [
    [{ childCare: { ...care, confirmed: false } }, /Confirm the work-related/],
    [{ childCare: { ...care, providers: [null] } }, /one to three qualifying care providers/],
    [{ childCare: { ...care, expenses: [null] } }, /expense for every eligible child/],
    [{ childCare: { ...care, providers: [299_999] } }, /cannot exceed/],
    [{ children: [child(2015), child(2016), child(2017), child(2018)] }, /one to three qualifying children/],
    [{ status: 'joint', spouse: person(1989) }, /Identify which spouse/],
    [{ w2s: [{ ...w2(38_400), reporting: 'dependentCare' }] }, /Dependent care benefits/],
  ];
  for (const [override, message] of cases) {
    const result = prepareReturn(household({ childCare: care, ...override }));
    assert.match(result.error, message);
    assert.equal(result.lines, undefined);
  }
});


test('IRS Form 2441 line 16 example adds unused cash benefits to federal wages and family credit income', () => {
  // The IRS provides the $2,000 payment and $900 qualifying expenses. For the
  // remaining return use a synthetic HOH W-2 and the published tax and EIC tables.
  const result = prepareReturn(household({
    w2s: [{ ...w2(38_400), careBenefits: 200_000 }],
    childCare: { confirmed: true, planConfirmed: true, planMaximum: 500_000, unusedBenefits: 0,
      providers: [90_000], expenses: [90_000] },
  }));
  assert.equal(result.care.benefits.excluded, 900);
  assert.equal(result.care.benefits.taxable, 1_100);
  assert.deepEqual([result.lines['1a'], result.lines['1e'], result.lines['1z'], result.lines['11a']], [38_400, 1_100, 39_500, 39_500]);
  assert.deepEqual([result.lines[16], result.lines[20], result.lines['27a'], result.lines[28], result.refund],
    [1_588, 0, 1_743, 612, 2_355]);
  assert.equal(result.credits.wagesAboveMinimum, 37_000);
});

test('Publication 503 examples apply the exclusion to the expenses and the childcare credit limit', () => {
  // George paid $2,900, the employer paid the provider another $1,000.
  const george = prepareReturn(household({
    w2s: [{ ...w2(24_000), careBenefits: 100_000 }], children: [child(2021)],
    childCare: { confirmed: true, planConfirmed: true, planMaximum: 500_000, unusedBenefits: 0,
      providers: [390_000], expenses: [390_000] },
  }));
  assert.deepEqual([george.care.benefits.excluded, george.care.remainingLimit, george.care.creditBase], [1_000, 2_000, 2_000]);
  assert.deepEqual(george.care.expenses, [2_900]);
  assert.equal(george.care.beforeTaxLimit, 600);

  // Randall and his wife have $6,000 in expenses with $5,000 of benefits.
  const joint = household({
    status: 'joint', spouse: person(1989), children: [child(2023), child(2021)],
    w2s: [{ ...w2(45_000), careBenefits: 500_000, earner: 'filer' }, { ...w2(15_000), earner: 'spouse' }],
    childCare: { confirmed: true, planConfirmed: true, planMaximum: 500_000, unusedBenefits: 0,
      providers: [600_000], expenses: [350_000, 250_000], coveredExpenses: [350_000, 150_000] },
  });
  const randall = prepareReturn(joint);
  assert.deepEqual([randall.care.benefits.excluded, randall.care.remainingLimit, randall.care.creditBase], [5_000, 1_000, 1_000]);
  assert.deepEqual(randall.care.expenses, [0, 1_000]);
  assert.equal(randall.lines[20], 200);
  assert.match(prepareReturn({ ...joint, childCare: { ...joint.childCare, coveredExpenses: [null, null] } }).error,
    /excluded \$5,000 of benefits/);
  const noTax = prepareReturn({
    ...joint, w2s: [{ ...joint.w2s[0], wages: 1_000_000 }, { ...joint.w2s[1], wages: 1_000_000 }],
    childCare: { ...joint.childCare, coveredExpenses: [] },
  });
  assert.equal(noTax.care.benefits.excluded, 5_000);
  assert.equal(noTax.lines[20], 0);
});

test('Form 2441 line 14 prevents forfeited benefits from being taxed or excluded', () => {
  // $5,000 from Box 10 minus the $50 forfeiture or approved carryforward.
  const result = prepareReturn(household({
    w2s: [{ ...w2(41_000), careBenefits: 500_000 }],
    childCare: { confirmed: true, planConfirmed: true, planMaximum: 500_000, unusedBenefits: 5_000,
      providers: [495_000], expenses: [495_000] },
  }));
  assert.deepEqual([result.care.benefits.reported, result.care.benefits.unused, result.care.benefits.available,
    result.care.benefits.excluded, result.lines['1e']], [5_000, 50, 4_950, 4_950, 0]);
  assert.equal(result.lines[20], 0);
});

test('Form 2441 applies a lower plan limit and each spouse’s earned income', () => {
  const data = household({
    status: 'joint', spouse: person(1989),
    w2s: [{ ...w2(36_000), careBenefits: 400_000, earner: 'filer' }, { ...w2(2_400), earner: 'spouse' }],
    childCare: { confirmed: true, planConfirmed: true, planMaximum: 350_000, unusedBenefits: 0,
      providers: [500_000], expenses: [500_000] },
  });
  const lowEarner = prepareReturn(data);
  assert.equal(lowEarner.care.benefits.excluded, 2_400);
  assert.deepEqual([lowEarner.care.filerIncome, lowEarner.care.spouseIncome, lowEarner.lines['1e']], [37_600, 2_400, 1_600]);
  const lowerPlan = prepareReturn({
    ...data, w2s: [data.w2s[0], { ...w2(5_000), earner: 'spouse' }],
  });
  assert.equal(lowerPlan.care.benefits.excluded, 3_500);
  assert.equal(lowerPlan.lines['1e'], 500);
});

test('unsupported Box 10 cases stop without generating a return', () => {
  const form = { ...w2(41_000), careBenefits: 200_000 };
  const childCare = { confirmed: true, planConfirmed: true, planMaximum: 500_000, unusedBenefits: 0,
    providers: [900_000], expenses: [900_000] };
  const data = household({ w2s: [form], childCare });
  for (const [input, reason] of [
    [{ ...data, w2s: [{ ...form, careBenefits: null }] }, /valid dependent care benefits/],
    [{ ...data, childCare: { ...childCare, planConfirmed: false } }, /Confirm the employer plan/],
    [{ ...data, w2s: [form, form] }, /Box 10 benefits from one W-2/],
    [{ ...data, childCare: { ...childCare, unusedBenefits: 200_001 } }, /no greater than Box 10/],
    [{ ...data, childCare: { ...childCare, planMaximum: 500_001 } }, /plan maximum/],
    [{ ...data, children: [child(2010)] }, /under 13/],
  ]) {
    const result = prepareReturn(input);
    assert.match(result.error, reason);
    assert.equal(result.lines, undefined);
  }
});
