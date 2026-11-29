import { eicTable, taxTable } from './tables-2025.mjs';

export const RETURN_YEAR = 2025;
export const RETURN_STATUSES = {
  single: { label: 'Single', deduction: 15_750, column: 0, worksheet: [[103_350,22,508_600],[197_300,24,715_300],[250_525,32,2_293_700],[626_350,35,3_045_275],[Infinity,37,4_297_975]] },
  joint: { label: 'Married filing jointly', deduction: 31_500, column: 1, worksheet: [[206_700,22,1_017_200],[394_600,24,1_430_600],[501_050,32,4_587_400],[751_600,35,6_090_550],[Infinity,37,7_593_750]] },
  household: { label: 'Head of household', deduction: 23_625, column: 2, worksheet: [[103_350,22,682_500],[197_300,24,889_200],[250_500,32,2_467_600],[626_350,35,3_219_100],[Infinity,37,4_471_800]] },
};
RETURN_STATUSES.surviving = { ...RETURN_STATUSES.joint, label: 'Qualifying surviving spouse' };

export const RELATIONSHIPS = [
  'Son', 'Daughter', 'Stepson', 'Stepdaughter', 'Foster child', 'Grandchild',
  'Brother', 'Sister', 'Half brother', 'Half sister', 'Stepbrother', 'Stepsister', 'Niece', 'Nephew',
];
// 2025 Form 1040 instructions for Schedule 1-A, Part III. These are shares in twelfths
// so that totals can be rounded once, after adding every employer's eligible premium.
export const OVERTIME_METHODS = {
  reported: { label: 'Employer reported the qualified premium separately', twelfths: 12 },
  timeAndHalf: { label: 'Total pay for overtime hours at time and a half', twelfths: 4 },
  doublePremium: { label: 'Extra premium above regular wages for double-time hours', twelfths: 6 },
  doubleTotal: { label: 'Total pay for overtime hours at double time', twelfths: 3 },
};

export const W2_REPORTING_OPTIONS = {
  clear: { label: 'None of these entries apply' },
  allocatedTips: {
    label: 'Box 8 has allocated tips',
    reason: 'Allocated tips are separate from Box 1 wages and may require Form 4137.',
    source: 'https://www.irs.gov/forms-pubs/about-form-4137',
  },
  dependentCare: {
    label: 'Box 10 has dependent care benefits',
    reason: 'Dependent care benefits can change taxable wages. Check Form 2441 even if you aren’t claiming the childcare credit.',
    source: 'https://www.irs.gov/instructions/i2441',
  },
  combatPay: {
    label: 'Box 12 shows code Q for nontaxable combat pay',
    reason: 'Nontaxable combat pay can affect the Earned Income Tax Credit and Additional Child Tax Credit.',
    source: 'https://www.irs.gov/publications/p596',
  },
  adoption: {
    label: 'Box 12 shows code T for employer adoption benefits',
    reason: 'Employer adoption benefits require separate reporting on Form 8839.',
    source: 'https://www.irs.gov/instructions/i8839',
  },
  statutoryEmployee: {
    label: 'Box 13 has the Statutory employee checkbox checked',
    reason: 'Statutory employee wages are reported on Schedule C.',
    source: 'https://www.irs.gov/instructions/i1040sc',
  },
  unsure: {
    label: 'I’m not sure',
    reason: 'Review the W-2 with a tax helper before preparing a return.',
  },
};

export function checkW2Reporting(w2s) {
  for (const [index, w2] of w2s.entries()) {
    const answer = w2.reporting;
    if (answer === 'clear') continue;
    const option = Object.hasOwn(W2_REPORTING_OPTIONS, answer) ? W2_REPORTING_OPTIONS[answer] : null;
    return {
      error: `W-2 ${index + 1}: ${option?.reason ?? 'Check whether any of the listed W-2 entries apply.'}`,
      w2Index: index,
      source: option?.source,
    };
  }
  return null;
}

const EIC_LIMITS = [19_104, 50_434, 57_310, 61_555, 26_214, 57_554, 64_430, 68_675];

function tableIndex(income) {
  if (income < 25) return income < 5 ? 0 : income < 15 ? 1 : 2;
  if (income < 3_000) return 3 + Math.floor((income - 25) / 25);
  return 122 + Math.floor((income - 3_000) / 50);
}

/** Form 1040 line 16. The worksheet uses a percent and a subtraction in cents. */
export function incomeTax(status, taxableIncome) {
  const { column, worksheet } = RETURN_STATUSES[status];
  if (taxableIncome < 100_000) return taxTable[tableIndex(taxableIncome)][column];
  const [, rate, subtraction] = worksheet.find(([ceiling]) => taxableIncome <= ceiling);
  return Math.round((taxableIncome * rate - subtraction) / 100);
}

/** Form 1040 EIC Worksheet A for ordinary wages and simple taxable bank interest. */
export function earnedIncomeCredit({ status, wages, agi, eicChildren, ageTest }) {
  if (wages < 1 || (eicChildren === 0 && !ageTest)) return 0;
  const column = Math.min(eicChildren, 3) + (status === 'joint' ? 4 : 0);
  if (agi >= EIC_LIMITS[column] || wages >= EIC_LIMITS[column]) return 0;
  const lookup = income => eicTable[Math.floor(income / 50)][column];
  return Math.min(lookup(wages), lookup(agi));
}

function age(year, januaryFirst) {
  return RETURN_YEAR - year + Number(januaryFirst === true);
}

const validCents = amount => Number.isSafeInteger(amount) && amount >= 0 && amount <= 9_999_999_999;
const dollars = cents => Math.round(cents / 100);
const sum = (items, key) => items.reduce((total, item) => total + item[key], 0);

function overtimeDeduction(w2s, status, agi) {
  let premiums = 0;
  for (const [index, w2] of w2s.entries()) {
    if (w2.overtime == null) continue;
    const { method, amount, confirmed } = w2.overtime;
    if (!Object.hasOwn(OVERTIME_METHODS, method) || !validCents(amount) || amount <= 0 || confirmed !== true) {
      return { error: `W-2 ${index + 1}: select how your overtime was reported, enter a positive amount, and confirm the eligibility rules.` };
    }
    const premium = amount * OVERTIME_METHODS[method].twelfths;
    if (premium > w2.wages * 12) {
      return { error: `W-2 ${index + 1}: qualified overtime in this workflow cannot exceed that form’s Box 1 wages.` };
    }
    premiums += premium;
  }
  if (!premiums) return null;

  // Schedule 1-A, lines 14a–21. AGI equals MAGI within the supported return scope.
  const qualified = Math.round(premiums / 1_200);
  const joint = status === 'joint';
  const cap = joint ? 25_000 : 12_500;
  const limited = Math.min(qualified, cap);
  const threshold = joint ? 300_000 : 150_000;
  const aboveThreshold = agi - threshold;
  const phaseoutThousands = Math.floor(Math.max(aboveThreshold, 0) / 1_000);
  const phaseout = phaseoutThousands * 100;
  const deduction = Math.max(limited - phaseout, 0);
  return { qualified, cap, limited, threshold, aboveThreshold, phaseoutThousands, phaseout, deduction };
}

export function isChildCareAge({ year, januaryFirst }) {
  // Form 2441 counts a child who was under 13 at any time during the tax year.
  const ageCutoff = RETURN_YEAR - 13;
  return year <= RETURN_YEAR && (year > ageCutoff || (year === ageCutoff && januaryFirst !== true));
}

function prepareChildCare({ childCare, children, status, w2s, wages }) {
  const benefitForms = w2s.filter(w2 => w2.careBenefits > 0);
  if (!childCare && benefitForms.length === 0) return null;
  if (benefitForms.length > 1) {
    return { error: 'This worksheet supports Box 10 benefits from one W-2. Use free tax help to combine multiple plans or W-2s.' };
  }
  if (!childCare) return { error: 'Complete Form 2441 to report the dependent care benefits shown in Box 10.' };
  const { providers, expenses } = childCare;
  const qualifying = children.filter(isChildCareAge).length;
  if (qualifying < 1 || qualifying > 3) {
    return { error: 'This Form 2441 workflow supports one to three qualifying children who were under 13 during 2025.' };
  }
  if (childCare.confirmed !== true) {
    return { error: 'Confirm the work-related childcare rules before preparing Form 2441.' };
  }
  if (!Array.isArray(providers) || providers.length < 1 || providers.length > 3 ||
      providers.some(amount => !validCents(amount) || amount === 0)) {
    return { error: 'Enter the amount paid to each of one to three qualifying care providers.' };
  }
  if (!Array.isArray(expenses) || expenses.length !== qualifying || !expenses.every(validCents)) {
    return { error: 'Enter the qualifying expense for every eligible child. Enter 0 for a child with no qualifying expenses.' };
  }
  const expenseTotal = expenses.reduce((total, amount) => total + amount, 0);
  if (expenseTotal <= 0 || expenseTotal > providers.reduce((total, amount) => total + amount, 0)) {
    return { error: 'Qualifying childcare expenses must be greater than zero and cannot exceed the total paid to the providers.' };
  }

  let filerWages = wages;
  let spouseWages = wages;
  if (status === 'joint') {
    if (w2s.some(w2 => w2.earner !== 'filer' && w2.earner !== 'spouse')) {
      return { error: 'Identify which spouse earned each W-2 so Form 2441 can apply both spouses’ earned income limits.' };
    }
    filerWages = dollars(sum(w2s.filter(w2 => w2.earner === 'filer'), 'wages'));
    spouseWages = dollars(sum(w2s.filter(w2 => w2.earner === 'spouse'), 'wages'));
  }

  const expenseLimit = qualifying === 1 ? 3_000 : 6_000;
  let benefits = null;
  let creditExpenses = expenses.map(dollars);
  let remainingExpenses = dollars(expenseTotal);
  let filerIncome = filerWages;
  let spouseIncome = spouseWages;

  if (benefitForms.length) {
    const [form] = benefitForms;
    const { planMaximum, unusedBenefits, planConfirmed, coveredExpenses } = childCare;
    if (planConfirmed !== true) {
      return { error: 'Confirm the employer plan details before preparing a return with W-2 Box 10 benefits.' };
    }
    if (!validCents(planMaximum) || planMaximum === 0 || planMaximum > 500_000 ||
        !validCents(unusedBenefits) || unusedBenefits > form.careBenefits || form.careBenefits > 500_000) {
      return { error: 'Enter a plan maximum from $0.01 to $5,000 and a forfeited or carried-forward amount no greater than Box 10. This workflow supports up to $5,000 in Box 10.' };
    }
    const reported = dollars(form.careBenefits);
    const unused = dollars(unusedBenefits);
    const available = reported - unused;
    const qualifiedExpenses = dollars(expenseTotal);
    const availableExpenses = Math.min(available, qualifiedExpenses);
    const earnedLimit = Math.min(availableExpenses, filerWages, spouseWages);
    const maximum = dollars(planMaximum);
    const excluded = Math.min(earnedLimit, maximum);
    const taxable = available - excluded;
    remainingExpenses -= excluded;
    if (excluded > 0 && remainingExpenses > 0 && expenseLimit > excluded) {
      if (qualifying === 1) {
        creditExpenses = [remainingExpenses];
      } else {
        const allocated = Array.isArray(coveredExpenses) && coveredExpenses.length === qualifying &&
          coveredExpenses.every((amount, i) => validCents(amount) && amount <= expenses[i]) &&
          dollars(coveredExpenses.reduce((total, amount) => total + amount, 0)) === excluded;
        creditExpenses = allocated ? expenses.map((amount, i) => dollars(amount - coveredExpenses[i])) : null;
      }
    }
    benefits = { reported, unused, available, qualifiedExpenses, availableExpenses, filerWages, spouseWages, earnedLimit, maximum, excluded, taxable };
    // Lines 4–5 can include taxable benefits even though lines 18–19 cannot.
    if (status !== 'joint' || form.earner === 'filer') filerIncome += taxable;
    if (status !== 'joint' || form.earner === 'spouse') spouseIncome += taxable;
  }

  const remainingLimit = Math.max(expenseLimit - (benefits?.excluded ?? 0), 0);
  const cappedExpenses = Math.min(remainingExpenses, remainingLimit);
  return {
    providers: providers.map(dollars), expenses: creditExpenses, benefits, expenseLimit, remainingLimit, remainingExpenses,
    cappedExpenses, filerIncome, spouseIncome, creditBase: Math.min(cappedExpenses, filerIncome, spouseIncome),
  };
}

function childCredits({ status, children, agi, tax, eic, w2s, wages }) {
  const qualifying = children.filter(child => child.ctc).length;
  const other = children.length - qualifying;
  const threshold = status === 'joint' ? 400_000 : 200_000;
  const phaseoutBase = Math.ceil(Math.max(agi - threshold, 0) / 1_000) * 1_000;
  const phaseout = phaseoutBase * .05;
  const maximum = qualifying * 2_200 + other * 500;
  const potential = Math.max(maximum - phaseout, 0);
  const nonrefundable = Math.min(potential, tax);
  const unused = potential - nonrefundable;
  const refundableCap = qualifying * 1_700;
  const smallerCap = Math.min(unused, refundableCap);
  const wagesAboveMinimum = Math.max(wages - 2_500, 0);
  const wageMethod = Math.round(wagesAboveMinimum * 15 / 100);
  const payrollApplies = qualifying >= 3 && wageMethod < smallerCap;
  if (payrollApplies && w2s.some(w2 => !validCents(w2.socialSecurity) || !validCents(w2.medicare))) {
    return { error: 'Enter W-2 boxes 4 and 6 for every W-2 so Schedule 8812 can compare the two refundable credit methods.' };
  }
  const payroll = payrollApplies ? dollars(sum(w2s, 'socialSecurity') + sum(w2s, 'medicare')) : 0;
  const payrollMethod = Math.max(payroll - eic, 0);
  const refundable = Math.min(smallerCap, Math.max(wageMethod, payrollMethod));
  return {
    qualifying, other, threshold, phaseoutBase, phaseout, maximum, potential, nonrefundable, taxLimit: tax,
    unused, refundableCap, smallerCap, wagesAboveMinimum, wageMethod, payrollApplies,
    payroll, payrollMethod, refundable,
  };
}

export function prepareReturn(input) {
  const { status, w2s, interest, children: dependents, childCare, scopeConfirmed, filer, spouse } = input;
  if (scopeConfirmed !== true) return { error: 'Review every scope item to confirm this return fits the supported cases.' };
  if (!Object.hasOwn(RETURN_STATUSES, status)) return { error: 'Choose a supported filing status.' };
  const taxpayers = status === 'joint' ? [filer, spouse] : [filer];
  if (taxpayers.some(person => !person || !Number.isInteger(person.year) ||
      person.year < 1961 || person.year > RETURN_YEAR || age(person.year, person.januaryFirst) >= 65)) {
    return { error: 'Enter each filer’s birth year. The base-deduction workflow supports filers under age 65.' };
  }
  if (!Array.isArray(w2s) || !w2s.length || w2s.some(w2 => !validCents(w2.wages) || !validCents(w2.withholding))) {
    return { error: 'Enter boxes 1 and 2 from each W-2. Use 0 for a zero or blank amount.' };
  }
  const reportingError = checkW2Reporting(w2s);
  if (reportingError) return reportingError;
  if (w2s.some(w2 => w2.careBenefits !== undefined && !validCents(w2.careBenefits))) {
    return { error: 'Enter a valid dependent care benefits amount from W-2 Box 10.' };
  }
  if (!validCents(interest) || interest > 150_000) {
    return { error: 'This return supports up to $1,500 of ordinary taxable U.S. bank interest without Schedule B.' };
  }
  if (!Array.isArray(dependents) || dependents.length > 4 || dependents.some(child =>
    !Number.isInteger(child.year) || child.year > RETURN_YEAR ||
    !Number.isInteger(child.months) || child.months < 7 || child.months > 12 ||
    !RELATIONSHIPS.includes(child.relationship) ||
    age(child.year, child.januaryFirst) < 0 || age(child.year, child.januaryFirst) >= (child.student ? 24 : 19)
  )) return { error: 'Check each child’s age, relationship, residency, and tax ID status. This tool supports up to four qualifying child dependents.' };

  const children = dependents.map(child => {
    const childAge = age(child.year, child.januaryFirst);
    return { ...child, age: childAge, ctc: childAge < 17 };
  });
  if (children.some(child => child.age >= Math.max(...taxpayers.map(person => age(person.year, person.januaryFirst))))) {
    return { error: 'Each child must be younger than you or your spouse on a joint return. Disability exceptions need separate review.' };
  }

  const wages = dollars(sum(w2s, 'wages'));
  const withholding = dollars(sum(w2s, 'withholding'));
  const taxableInterest = dollars(interest);
  if (wages <= 0) return { error: 'This workflow requires at least $1 of total W-2 wages after rounding.' };

  const care = prepareChildCare({ childCare, children, status, w2s, wages });
  if (care?.error) return care;
  const taxableBenefits = care?.benefits?.taxable ?? 0;
  const earnedWages = wages + taxableBenefits;
  const agi = earnedWages + taxableInterest;

  const deduction = RETURN_STATUSES[status].deduction;
  const overtime = overtimeDeduction(w2s, status, agi);
  if (overtime?.error) return overtime;
  const additionalDeduction = overtime?.deduction ?? 0;
  const totalDeductions = deduction + additionalDeduction;
  const taxable = Math.max(agi - totalDeductions, 0);
  const tax = incomeTax(status, taxable);
  const eicChildren = children.length;
  const ageTest = taxpayers.some(person => age(person.year, person.januaryFirst) >= 25);
  const eic = earnedIncomeCredit({ status, wages: earnedWages, agi, eicChildren, ageTest });
  if (care) {
    care.percentage = Math.max(20, 35 - Math.ceil(Math.max(agi - 15_000, 0) / 2_000));
    care.beforeTaxLimit = Math.round(care.creditBase * care.percentage / 100);
    care.taxLimit = tax;
    care.credit = Math.min(care.beforeTaxLimit, care.taxLimit);
    if (care.credit && care.expenses === null) {
      return { error: `Form 2441 excluded $${care.benefits.excluded.toLocaleString('en-US')} of benefits. Enter how much of that amount paid for each child’s care. Use free tax help if you cannot match the amounts to your plan records.` };
    }
  }
  const careCredit = care?.credit ?? 0;
  // Schedule 8812 Credit Limit Worksheet A subtracts Schedule 3, line 2 first.
  const credits = childCredits({ status, children, agi, tax: tax - careCredit, eic, w2s, wages: earnedWages });
  if (credits.error) return credits;

  const nonrefundableCredits = credits.nonrefundable + careCredit;
  const totalTax = tax - nonrefundableCredits;
  const refundableCredits = eic + credits.refundable;
  const payments = withholding + refundableCredits;
  const refund = Math.max(payments - totalTax, 0);
  const due = Math.max(totalTax - payments, 0);
  return {
    status, children, credits, care, wages, taxableInterest, agi, deduction, overtime, taxable, tax, eic, eicChildren,
    withholding, totalTax, refundableCredits, payments, refund, due,
    lines: {
      '1a': wages, '1e': taxableBenefits, '1z': earnedWages, '2b': taxableInterest, 9: agi, '11a': agi, '11b': agi,
      '12e': deduction, '13b': additionalDeduction, 14: totalDeductions, 15: taxable, 16: tax, 18: tax, 19: credits.nonrefundable,
      20: careCredit, 21: nonrefundableCredits, 22: totalTax, 24: totalTax, '25a': withholding, '25d': withholding,
      '27a': eic, 28: credits.refundable, 32: refundableCredits, 33: payments, 34: refund, '35a': refund, 37: due,
    },
  };
}
