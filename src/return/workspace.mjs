import { parseMoney } from '../tax.mjs';
import { checkW2Reporting, isChildCareAge, OVERTIME_METHODS, prepareReturn, RELATIONSHIPS, RETURN_STATUSES, W2_REPORTING_OPTIONS } from './calculate.mjs';
import { downloadTaxPdf } from './form-pdf.mjs';

const irs = 'https://www.irs.gov';
const instructions = irs + '/instructions/i1040gi';
const overtimeSource = instructions + '#en_US_2025_publink1000167525';
const volunteerHelp = irs + '/individuals/free-tax-return-preparation-for-qualifying-taxpayers';
const eicSource = irs + '/publications/p596';
const careSource = irs + '/publications/p503';
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const money = value => dollars.format(value);
const steps = ['Check scope', 'Income', 'Children', 'Childcare', 'Review'];
const scope = {
  home: ['U.S. residency and Social Security numbers', 'You and your spouse on a joint return were U.S. citizens or resident aliens all year, had your main home in the U.S. for more than half of 2025, and had work-valid SSNs by the due date, including extensions.'],
  deductions: ['Standard deduction', 'You (and your spouse, if filing jointly) were under 65, were not blind, and could not be claimed as a dependent or as another person’s qualifying child. You use the standard deduction. Qualified overtime is supported. Tips, car loan interest, and other special deductions need a different filing option.'],
  income: ['Ordinary employee wages', 'Your income was regular W-2 wages plus, optionally, up to $1,500 of simple U.S. bank interest. No special W-2 income such as statutory employee wages or combat pay, other income, digital asset activity requiring a Yes answer, or reasons to file Schedule B.'],
  other: ['No other credits, taxes, or payments to report', 'No Marketplace coverage, dependent-care benefits carried into 2025 from an earlier year, education or retirement savings credits, other adjustments, estimated or extension payments, prior credit disallowance, excess Social Security withholding, or other taxes such as Additional Medicare Tax. Supported childcare expenses are covered in a later step.'],
};
const w2Amounts = ['wages', 'withholding', 'socialSecurity', 'medicare', 'careBenefits'];
const w2Row = () => ({
  wages: '', withholding: '', socialSecurity: '', medicare: '', careBenefits: '',
  reporting: '', earner: '', overtimeMethod: '', overtimeAmount: '', overtimeConfirmed: false,
});
const childRow = () => ({ year: '', relationship: '', months: '', student: false, januaryFirst: false, eligible: false, careExpense: '', coveredExpense: '' });

let current;
let draft;
let result;
resetReturnWorkspace();

export function resetReturnWorkspace() {
  current = 0;
  draft = {
    status: '', filerYear: '', filerJan1: false, spouseYear: '', spouseJan1: false, scope: {},
    w2s: [w2Row()], interest: '', children: [],
    careChoice: '', careConfirmed: false, careProviders: [''],
    planConfirmed: false, planMaximum: '', unusedBenefits: '',
  };
  result = null;
}

const checkbox = (name, title, detail) =>
  `<label class="choice return-choice"><input name="${name}" type="checkbox"><span><strong>${title}</strong>${detail ? `<small>${detail}</small>` : ''}</span></label>`;
const select = (id, label, choices) =>
  `<div class="field"><label for="${id}">${label}</label><select name="${id}" id="${id}" required><option value="">Choose one</option>${choices.map(([value, title]) => `<option value="${value}">${title}</option>`).join('')}</select></div>`;
const year = (id, label) => `<div class="field"><label for="${id}">${label}</label><input class="return-input year-input" name="${id}" id="${id}" type="text" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" placeholder="YYYY" required></div>`;

function scopeForm() {
  return `<h2>Before you start</h2>
    <p class="field-help">Check every statement that applies. If any statement is unclear or doesn’t fit, use <a href="${volunteerHelp}">IRS volunteer tax help</a> or <a href="${irs}/filing/individuals/how-to-file">IRS filing options</a>.</p>
    <div class="return-choices">${Object.entries(scope).map(([key, [title, detail]]) => checkbox(key, title, detail)).join('')}</div>
    ${select('status', '2025 federal filing status', Object.entries(RETURN_STATUSES).map(([key, value]) => [key, value.label]))}
    <p class="field-help">Confirm your status, including the rules for head of household or surviving spouse. <a href="${instructions}">IRS Form 1040 instructions</a></p>
    <div class="return-inline">${year('filerYear', 'Your birth year')}${checkbox('filerJan1', 'Born January 1')}</div>
    <div class="return-inline" data-spouse hidden>${year('spouseYear', 'Spouse’s birth year')}${checkbox('spouseJan1', 'Spouse born January 1')}</div>`;
}

const amountInput = (name, label, required = false) =>
  `<div class="field"><label for="${name}">${label}</label><div class="money"><span aria-hidden="true">$</span><input type="text" inputmode="decimal" maxlength="11" autocomplete="off" spellcheck="false" name="${name}" id="${name}" placeholder="0.00"${required ? ' required' : ''}></div></div>`;

function overtimeFields(row, index) {
  const method = `overtimeMethod-${index}`;
  return `<details${row.overtimeMethod ? ' open' : ''}>
    <summary>Qualified overtime deduction, if applicable</summary>
    <p class="field-help">Check W-2 box 14, an employer statement, or your full-year payroll records. Use the federally required overtime premium for this employer. State-only overtime and voluntary holiday premiums generally don’t qualify. <a href="${overtimeSource}">IRS overtime examples</a></p>
    <div class="field">
      <label for="${method}">How did this employer show overtime?</label>
      <select name="${method}" id="${method}" data-overtime-method="${index}">
        <option value="">No qualified overtime for this W-2</option>
        ${Object.entries(OVERTIME_METHODS).map(([key, item]) => `<option value="${key}">${item.label}</option>`).join('')}
      </select>
    </div>
    <div data-overtime-fields hidden>
      ${amountInput(`overtimeAmount-${index}`, 'Overtime amount from your records')}
      ${checkbox(`overtimeConfirmed-${index}`, 'I confirm this overtime qualifies', 'The selected amount comes from my 2025 records and identifies federally required overtime under the Fair Labor Standards Act. The qualified premium is included in Box 1. I’m filing jointly if considered married under federal tax rules.')}
    </div>
    <p class="field-help">If you’re unsure which amount to enter, ask your employer for the qualified premium or use the IRS examples. Keep your supporting payroll records.</p>
  </details>`;
}

function incomeForm() {
  return `<h2>Enter your W-2s</h2>
    <p class="field-help">Add one row per 2025 W-2, including your spouse’s forms for a joint return. Use 0 for a blank Box 2 or Box 10.</p>
    ${draft.w2s.map((row, i) => `<fieldset class="return-set">
      <legend>W-2 ${i + 1}</legend>
      <div class="choice-grid">${amountInput(`wages-${i}`, 'Box 1 · Wages', true)}
      ${amountInput(`withholding-${i}`, 'Box 2 · Federal income tax withheld', true)}</div>
      ${amountInput(`careBenefits-${i}`, 'Box 10 · Dependent care benefits', true)}
      ${select(`reporting-${i}`, 'Check for entries that need separate handling', Object.entries(W2_REPORTING_OPTIONS).filter(([key]) => key !== 'dependentCare').map(([key, item]) => [key, item.label]))}
      <p class="field-help">Check boxes 8, 12, and 13. For box 8, choose the entry only if it shows an amount above zero. If several entries apply, choose any one.</p>
      <p class="error" role="alert" data-reporting-error></p>
      <p class="field-help" data-reporting-help hidden><span data-reporting-reference hidden><a data-reporting-source>IRS guidance for this W-2 entry</a> · </span><a href="${volunteerHelp}">Find free tax help</a></p>
      <details ${row.socialSecurity || row.medicare ? 'open' : ''}>
        <summary>Boxes 4 and 6 · needed for some families with three or more children</summary>
        <div class="choice-grid">${amountInput(`socialSecurity-${i}`, 'Box 4 · Social Security tax withheld')}
        ${amountInput(`medicare-${i}`, 'Box 6 · Medicare tax withheld')}</div>
      </details>
      ${overtimeFields(row, i)}
      ${i ? `<button class="button plain return-remove" type="button" data-remove-w2="${i}">Remove W-2 ${i + 1}</button>` : ''}
    </fieldset>`).join('')}
    <button class="button plain" type="button" data-action="add-w2">Add another W-2</button>
    ${amountInput('interest', 'Taxable U.S. bank interest, if any')}
    <p class="field-help">Up to $1,500 from ordinary accounts. Use the taxable interest amount, often box 1 of Form 1099-INT.</p>`;
}

function childrenForm() {
  return `<h2>Children you claim as dependents</h2>
    <p class="field-help">Add each qualifying child, including an eligible older child. This return supports up to four. Leave names and Social Security numbers out of the app.</p>
    ${draft.children.map((_, i) => `<fieldset class="return-set">
      <legend>Child ${i + 1}</legend>
      <div class="choice-grid">
        ${year(`year-${i}`, 'Birth year')}
        ${select(`relationship-${i}`, 'Relationship to you', RELATIONSHIPS.map(role => [role, role]))}
        ${select(`months-${i}`, 'Months living with you in the U.S. in 2025', [7, 8, 9, 10, 11, 12].map(n => [n, n]))}
      </div>
      <p class="field-help">Choose 7 for more than half the year but less than seven months. Follow the <a href="${irs}/pub/irs-prior/f1040sei--2025.pdf">Schedule EIC instructions</a> for a child born or who died that year.</p>
      <div class="return-choices">
        ${checkbox(`januaryFirst-${i}`, 'Born January 1')}
        ${checkbox(`student-${i}`, 'Full-time student', 'Full-time for at least five calendar months, as defined by the IRS.')}
        ${checkbox(`eligible-${i}`, 'This child meets the qualifying-child rules', 'This child is younger than you or your spouse, a U.S. citizen, national, or resident alien with a work-valid SSN by the filing due date including extensions, did not provide over half of their own support or file a joint return, and nobody else will claim the child or use the child for EIC. No special custody or disability rules are needed.')}
      </div>
      <button class="button plain return-remove" type="button" data-remove-child="${i}">Remove child ${i + 1}</button>
    </fieldset>`).join('')}
    ${draft.children.length < 4 ? '<button class="button plain" type="button" data-action="add-child">Add a child</button>' : ''}
    <p class="field-help">Families with a different child tax ID, shared custody, a permanent disability, or a fifth dependent can check <a href="${volunteerHelp}">IRS volunteer tax help</a>. <a href="${eicSource}">IRS qualifying child rules</a></p>`;
}

function careChildren() {
  return draft.children.flatMap((child, index) => isChildCareAge({ ...child, year: Number(child.year) }) ? [index] : []);
}

function hasCareBenefits() {
  return draft.w2s.some(row => parseMoney(row.careBenefits) > 0);
}

function childcareForm() {
  const eligible = careChildren();
  const benefits = hasCareBenefits();
  return `<h2>Childcare you paid for in 2025</h2>
    <p class="field-help">The child and dependent care credit may lower your federal tax if you paid for care so you could work or look for work. For a joint return, this generally applies to both spouses. <a href="${careSource}">IRS childcare eligibility and expense examples</a></p>
    ${benefits
      ? '<p class="notice">You entered dependent care benefits in W-2 Box 10. Complete Form 2441 even if you receive no childcare credit.</p>'
      : select('careChoice', 'Did you pay for work-related care for a child?', [
        ['no', 'No'], ['yes', 'Yes'], ['unsure', 'I’m not sure whether my care qualifies'],
      ])}
    <fieldset class="return-set" data-care-fields${benefits ? '' : ' hidden disabled'}>
      <legend>Work-related childcare${benefits ? ' and employer benefits' : ' credit'}</legend>
      ${eligible.length < 1 || eligible.length > 3
        ? `<p class="notice">This workflow can claim the credit for one to three qualifying children who were under 13 during 2025. Use <a href="${volunteerHelp}">free IRS tax help</a> for other situations.</p>`
        : `<p class="field-help">Use care provided and paid for in 2025, while the child was under 13 and qualified. Count eligible preschool, daycare, or before- and after-school care. Exclude kindergarten or higher tuition, overnight camps, and expenses paid or reimbursed by a state agency.</p>
      ${checkbox('careConfirmed', 'My childcare fits these rules', 'The care allowed me, and my spouse on a joint return, to work or look for work. Neither of us needs special earnings rules for a student, disability, a spouse’s death, or living apart. We used at most three providers. No provider was a household employee, my spouse, the child’s parent, my dependent, or my child under 19 at year end. I can complete each provider’s required information on the PDF.')}
      ${benefits ? `<div class="return-set">
        ${checkbox('planConfirmed', 'My employer benefits fit these rules', 'Only one W-2 shows an amount in Box 10. None of that amount was included in Box 1. We used a qualified employer plan, with no amounts carried into 2025 or care furnished or arranged by our employer. The eligible costs were incurred and paid during 2025.')}
        <p class="field-help">Use your benefits statement or ask your employer to confirm the plan limit and any Box 10 amount already in taxable wages. If the plan’s limit was lower than $5,000, enter the lower amount.</p>
        ${amountInput('planMaximum', 'Maximum exclusion allowed by your 2025 employer plan', true)}
        ${amountInput('unusedBenefits', '2025 benefits forfeited or allowed to carry into 2026', true)}
        <p class="field-help">Enter 0 if none. Keep benefits you still expect to receive for 2025 expenses out of this field.</p>
      </div>` : ''}
      <p class="field-help">List each care provider. ${benefits ? 'Include amounts you paid and amounts your employer paid directly to an independent provider. Count each payment once.' : 'Enter the total you paid.'} Enter dollar amounts here and add the provider names, addresses, and required tax IDs in the downloaded form.</p>
      ${draft.careProviders.map((_, i) => `<div class="return-set">
        ${amountInput(`careProvider-${i}`, `Amount paid to provider ${i + 1}`, true)}
        ${i ? `<button class="button plain return-remove" type="button" data-remove-provider="${i}">Remove provider ${i + 1}</button>` : ''}
      </div>`).join('')}
      ${draft.careProviders.length < 3 ? '<button class="button plain" type="button" data-action="add-provider">Add another care provider</button>' : ''}
      <p class="field-help">If you have more than three providers, use <a href="${volunteerHelp}">free IRS tax help</a>. Enter each eligible child’s own expenses below${benefits ? ' before subtracting employer payments or FSA reimbursements' : ''}. Use 0 for a child with no expenses.</p>
      ${eligible.map(i => amountInput(`careExpense-${i}`, `Qualifying expenses for Child ${i + 1}`, true)).join('')}
      ${benefits && eligible.length > 1 ? `<p class="field-help">If there is an exclusion and a credit after the exclusion, match the excluded benefits to each child’s expenses using your provider records. You can leave these fields blank to see the total exclusion you need to allocate.</p>
        ${eligible.map(i => amountInput(`coveredExpense-${i}`, `Excluded benefits that paid for Child ${i + 1}`)).join('')}` : ''}
      ${draft.status === 'joint' ? `<p class="field-help">Choose whose name appears on each W-2. The IRS limits the expenses by the lower-earning spouse’s pay.</p>
        ${draft.w2s.map((_, i) => select(`earner-${i}`, `Who earned W-2 ${i + 1}?`, [['filer', 'You'], ['spouse', 'Your spouse']])).join('')}` : ''}`}
    </fieldset>
    <p class="field-help">Benefits already included in Box 1, prior-year expenses, household employees, and other special situations use additional IRS rules. <a href="${volunteerHelp}">Find free tax help</a>.</p>`;
}

function showCareFields(form) {
  const fields = form.querySelector('[data-care-fields]');
  fields.hidden = !hasCareBenefits() && form.elements.careChoice.value !== 'yes';
  fields.disabled = fields.hidden;
}

function showReview() {
  if (!result || result.error) {
    return `<h2>Review your inputs</h2><p class="notice">${result?.error ?? 'Complete the income, child, and childcare sections to calculate your return.'}</p>
      <div class="actions"><button class="button primary" type="button" data-action="edit-income">Review W-2 amounts</button><button type="button" class="button plain" data-action="edit-scope">Review filing details</button><button class="button plain" type="button" data-action="edit-children">Review children</button><button class="button plain" type="button" data-action="back">Review childcare</button></div>`;
  }
  const items = [
    ...(result.care?.benefits ? [['Taxable dependent care benefits', '1e', result.care.benefits.taxable]] : []),
    ['Adjusted gross income', '11b', result.agi],
    ['Standard deduction', '12e', result.deduction],
    ...(result.overtime ? [['Qualified overtime deduction', '13b', result.overtime.deduction]] : []),
    ['Taxable income', '15', result.taxable],
    ['Federal tax before credits', '16', result.tax],
    ['Child Tax Credit and Credit for Other Dependents', '19', result.credits.nonrefundable],
    ...(result.care ? [['Child and dependent care credit', '20', result.care.credit]] : []),
    ['Federal tax after credits', '24', result.totalTax],
    ['Federal income tax withheld', '25d', result.withholding],
    ['Earned Income Tax Credit', '27a', result.eic],
    ['Refundable Additional Child Tax Credit', '28', result.credits.refundable],
    ['Total payments and refundable credits', '33', result.payments],
  ];
  const title = result.refund ? 'Calculated federal refund' : result.due ? 'Calculated federal balance due' : 'Federal return balances at zero';
  const math = result.due
    ? `${money(result.totalTax)} in tax minus ${money(result.payments)} in payments and refundable credits.`
    : `${money(result.payments)} in payments and refundable credits minus ${money(result.totalTax)} in tax.`;
  return `<div class="return-hero-result">
      <h2 class="metric-label">${title}</h2><p class="metric">${money(result.refund || result.due)}</p><p>${math}</p>
    </div>
    <p class="field-help">Amounts are for 2025 federal income tax before any penalties, interest, or IRS adjustments.</p>
    <dl class="amounts">${items.map(([label, line, number]) => `<div><dt>${label} <small>Line ${line}</small></dt><dd>${money(number)}</dd></div>`).join('')}</dl>
    ${result.overtime ? `<details>
      <summary>How the overtime deduction was calculated</summary>
      <p>The W-2s you entered include ${money(result.overtime.qualified)} in qualified overtime premium. Schedule 1-A applies a ${money(result.overtime.cap)} cap and an income-based reduction of ${money(result.overtime.phaseout)}, leaving a deduction of ${money(result.overtime.deduction)}. Wages and adjusted gross income still include your overtime pay.</p>
      <p class="field-help"><a href="${overtimeSource}">IRS Schedule 1-A instructions</a></p>
    </details>` : ''}
    ${result.care ? `<details>
      <summary>How the childcare credit was calculated</summary>
      ${result.care.benefits ? `<p>Form 2441 excludes ${money(result.care.benefits.excluded)} of your employer benefits and adds ${money(result.care.benefits.taxable)} to federal wages. The excluded benefits reduce both your eligible expenses and the dollar limit for the credit.</p>` : ''}
      <p>Form 2441 allowed up to ${money(result.care.remainingLimit)} in expenses after its dollar limit, with an additional limit based on earned income. Your credit calculation used ${money(result.care.creditBase)} in expenses at ${result.care.percentage}%. The credit can reduce federal tax before the Child Tax Credit, up to ${money(result.care.taxLimit)} of available tax.</p>
      <p class="field-help"><a href="${irs}/instructions/i2441">IRS Form 2441 instructions</a></p>
    </details>` : ''}
    <details>
      <summary>How the family credits were calculated</summary>
      <p>We used the IRS EIC table for ${Math.min(result.eicChildren, 3)} qualifying children and your filing status. Schedule 8812 starts with ${money(result.credits.maximum)} for ${result.credits.qualifying} children under 17 and ${result.credits.other} older dependents, and subtracts ${money(result.credits.phaseout)} for the income phaseout. The nonrefundable credit can only reduce your federal tax. The refundable portion uses the Schedule 8812 earnings calculation${result.credits.payrollApplies ? ' and compares it with the payroll-tax method for three or more qualifying children' : ''}.</p>
      <p class="field-help"><a href="${irs}/publications/p1040">IRS tax and EIC tables</a> · <a href="${irs}/instructions/i1040s8">Schedule 8812 instructions</a></p>
    </details>
    <section class="return-downloads" aria-labelledby="return-download-heading">
      <h2 id="return-download-heading">Download your 2025 federal forms</h2>
      <p>Open the editable PDFs locally. Add your name, address, SSNs, and other required personal fields. Review the entries, sign the 1040, and attach W-2 copies and the schedules shown below. Joint returns require both signatures.</p>
      ${result.care?.credit || result.care?.benefits ? '<p>On Form 2441, add your providers’ names, addresses, and required tax IDs.</p>' : ''}
      ${result.care?.credit ? '<p>Add your eligible children’s names and SSNs on Form 2441 in the same order you entered their expenses.</p>' : ''}
      <div class="actions">
        <button type="button" class="button primary" data-pdf="1040">Download Form 1040 ↓</button>
        ${result.overtime?.deduction ? '<button type="button" class="button plain" data-pdf="1a">Download Schedule 1-A ↓</button>' : ''}
        ${result.credits.nonrefundable || result.credits.refundable ? '<button type="button" class="button plain" data-pdf="8812">Download Schedule 8812 ↓</button>' : ''}
        ${result.care?.credit || result.care?.benefits ? '<button type="button" class="button plain" data-pdf="2441">Download Form 2441 ↓</button>' : ''}
        ${result.care?.credit ? '<button type="button" class="button plain" data-pdf="s3">Download Schedule 3 ↓</button>' : ''}
        ${result.eic && result.eicChildren ? '<button type="button" class="button plain" data-pdf="eic">Download Schedule EIC ↓</button>' : ''}
      </div>
      <p class="field-help"><a href="${instructions}">Review IRS filing instructions</a> · <a href="${irs}/filing/where-to-file-paper-tax-returns-with-or-without-a-payment">Where to mail your return</a></p>
      <p class="error" role="status" data-pdf-status></p>
    </section>
    <div class="actions"><button class="button plain" type="button" data-action="edit-children">Edit children</button><button class="button plain" type="button" data-action="back">Edit childcare</button><button class="button plain" type="button" data-action="edit-income">Edit income</button></div>`;
}

function reflect(form, values) {
  for (const [name, value] of Object.entries(values)) {
    const control = form.elements.namedItem(name);
    if (control) {
      if (control.type === 'checkbox') control.checked = value;
      else control.value = value;
    }
  }
}

function setSpouseFields(form) {
  const spouseFields = form.querySelector('[data-spouse]');
  const show = form.elements.status.value === 'joint';
  spouseFields.hidden = !show;
  spouseFields.querySelectorAll('input').forEach(control => { control.disabled = !show; });
}

function showOvertimeFields(control) {
  const fields = control.closest('details').querySelector('[data-overtime-fields]');
  fields.hidden = !control.value;
  fields.querySelectorAll('input').forEach(input => {
    input.disabled = fields.hidden;
    input.required = !fields.hidden;
  });
}

function capture(form) {
  const data = new FormData(form);
  if (current === 0) {
    for (const key of Object.keys(scope)) draft.scope[key] = data.has(key);
    for (const key of ['status', 'filerYear', 'spouseYear']) draft[key] = data.get(key) ?? '';
    for (const key of ['filerJan1', 'spouseJan1']) draft[key] = data.has(key);
  } else if (current === 1) {
    draft.w2s.forEach((row, i) => {
      for (const key of [...w2Amounts, 'reporting', 'overtimeMethod', 'overtimeAmount']) row[key] = data.get(`${key}-${i}`) ?? '';
      row.overtimeConfirmed = data.has(`overtimeConfirmed-${i}`);
    });
    draft.interest = data.get('interest');
  } else if (current === 2) {
    draft.children.forEach((row, i) => {
      for (const key of ['year', 'relationship', 'months']) row[key] = data.get(`${key}-${i}`);
      for (const key of ['student', 'januaryFirst', 'eligible']) row[key] = data.has(`${key}-${i}`);
    });
  } else if (current === 3) {
    if (data.has('careChoice')) draft.careChoice = data.get('careChoice');
    if (form.querySelector('[data-care-fields]').disabled) return;
    draft.careConfirmed = data.has('careConfirmed');
    if (hasCareBenefits()) {
      draft.planConfirmed = data.has('planConfirmed');
      draft.planMaximum = data.get('planMaximum') ?? draft.planMaximum;
      draft.unusedBenefits = data.get('unusedBenefits') ?? draft.unusedBenefits;
    }
    draft.careProviders = draft.careProviders.map((value, i) => data.get(`careProvider-${i}`) ?? value);
    draft.children.forEach((row, i) => {
      row.careExpense = data.get(`careExpense-${i}`) ?? row.careExpense;
      row.coveredExpense = data.get(`coveredExpense-${i}`) ?? row.coveredExpense;
    });
    draft.w2s.forEach((row, i) => { row.earner = data.get(`earner-${i}`) ?? row.earner; });
  }
}

function calculate() {
  const optional = value => value.trim() === '' ? null : parseMoney(value);
  const w2s = draft.w2s.map(row => ({
    ...Object.fromEntries(w2Amounts.map(key => [key, optional(row[key])])),
    reporting: row.reporting, earner: row.earner,
    careBenefits: row.careBenefits.trim() === '' ? 0 : parseMoney(row.careBenefits),
    overtime: row.overtimeMethod ? {
      method: row.overtimeMethod, amount: optional(row.overtimeAmount), confirmed: row.overtimeConfirmed,
    } : null,
  }));
  const interest = draft.interest.trim() === '' ? 0 : parseMoney(draft.interest);
  return prepareReturn({
    status: draft.status, w2s, interest,
    childCare: hasCareBenefits() || draft.careChoice === 'yes' ? {
      confirmed: draft.careConfirmed,
      providers: draft.careProviders.map(parseMoney),
      expenses: careChildren().map(i => parseMoney(draft.children[i].careExpense)),
      planConfirmed: draft.planConfirmed,
      planMaximum: parseMoney(draft.planMaximum),
      unusedBenefits: parseMoney(draft.unusedBenefits),
      coveredExpenses: careChildren().map(i => parseMoney(draft.children[i].coveredExpense)),
    } : null,
    filer: { year: Number(draft.filerYear), januaryFirst: draft.filerJan1 },
    spouse: { year: Number(draft.spouseYear), januaryFirst: draft.spouseJan1 },
    scopeConfirmed: Object.keys(scope).every(key => draft.scope[key]) && draft.children.every(child => child.eligible),
    children: draft.children.map(child => ({ ...child, year: Number(child.year), months: Number(child.months) })),
  });
}

export function mountReturnWorkspace(root) {
  function render(moveFocus = false, focusId = '') {
    const body = [scopeForm, incomeForm, childrenForm, childcareForm, showReview][current]();
    const nav = current === 4 ? '' : `
      <p class="error" role="alert" data-return-error></p>
      <div class="actions">
        ${current ? '<button type="button" class="button plain" data-action="back">Back</button>' : ''}
        <button class="button primary" type="submit">${current === 3 ? 'Calculate federal return' : 'Continue'} →</button>
      </div>`;
    root.innerHTML = `<ol class="return-progress" aria-label="Return steps">
      ${steps.map((step, i) => `<li ${i === current ? 'aria-current="step"' : ''}>${step}</li>`).join('')}
      </ol><form class="panel form-panel return-panel" autocomplete="off">${body}${nav}</form>`;
    const form = root.querySelector('form');
    if (current === 0) {
      reflect(form, { ...draft, ...draft.scope });
      setSpouseFields(form);
    }
    if (current === 1) {
      reflect(form, { interest: draft.interest });
      draft.w2s.forEach((row, i) => {
        reflect(form, Object.fromEntries(Object.entries(row).map(([key, value]) => [`${key}-${i}`, value])));
        showOvertimeFields(form.elements.namedItem(`overtimeMethod-${i}`));
      });
    }
    if (current === 2) {
      draft.children.forEach((row, i) => reflect(form, Object.fromEntries(Object.entries(row).map(([key, value]) => [`${key}-${i}`, value]))));
    }
    if (current === 3) {
      reflect(form, {
        careChoice: draft.careChoice, careConfirmed: draft.careConfirmed, planConfirmed: draft.planConfirmed,
        planMaximum: draft.planMaximum, unusedBenefits: draft.unusedBenefits,
      });
      draft.careProviders.forEach((amount, i) => reflect(form, { [`careProvider-${i}`]: amount }));
      draft.children.forEach((row, i) => reflect(form, {
        [`careExpense-${i}`]: row.careExpense, [`coveredExpense-${i}`]: row.coveredExpense,
      }));
      draft.w2s.forEach((row, i) => reflect(form, { [`earner-${i}`]: row.earner }));
      showCareFields(form);
    }
    if (focusId) form.elements.namedItem(focusId)?.focus();
    else if (moveFocus) {
      const heading = form.querySelector('h2');
      if (heading) {
        heading.tabIndex = -1;
        heading.focus();
      }
    }
  }

  root.addEventListener('input', ({ target }) => {
    if (target.name.startsWith('careBenefits-')) draft.planConfirmed = false;
    if (target.form) capture(target.form);
  });

  root.addEventListener('change', ({ target }) => {
    if (target.name === 'status') setSpouseFields(target.form);
    if (target.name === 'careChoice') showCareFields(target.form);
    if (target.name.startsWith('reporting-')) {
      const row = target.closest('fieldset');
      row.querySelector('[data-reporting-help]').hidden = true;
      row.querySelector('[data-reporting-error]').textContent = '';
    }
    if (target.dataset.overtimeMethod !== undefined) {
      const index = target.dataset.overtimeMethod;
      reflect(target.form, { [`overtimeAmount-${index}`]: '', [`overtimeConfirmed-${index}`]: false });
      showOvertimeFields(target);
      capture(target.form);
    }
  });

  root.addEventListener('submit', event => {
    event.preventDefault();
    capture(event.target);
    const error = event.target.querySelector('[data-return-error]');
    if (current === 0 && !Object.keys(scope).every(key => draft.scope[key])) {
      error.textContent = 'Check each statement before continuing. If one does not apply, use the free filing options.';
      return;
    }
    if (current === 1) {
      const issue = checkW2Reporting(draft.w2s);
      if (issue) {
        const control = event.target.elements.namedItem(`reporting-${issue.w2Index}`);
        const row = control.closest('fieldset');
        const help = row.querySelector('[data-reporting-help]');
        help.hidden = false;
        help.querySelector('[data-reporting-reference]').hidden = !issue.source;
        if (issue.source) help.querySelector('[data-reporting-source]').href = issue.source;
        control.focus();
        row.querySelector('[data-reporting-error]').textContent = issue.error;
        return;
      }
    }
    if (current === 1 && (
      draft.w2s.some(row => w2Amounts.some(key => row[key].trim() && parseMoney(row[key]) === null) ||
        (row.overtimeMethod && !(parseMoney(row.overtimeAmount) > 0))) ||
      (draft.interest.trim() && (parseMoney(draft.interest) === null || parseMoney(draft.interest) > 150_000))
    )) {
      error.textContent = 'Enter amounts as dollars with up to two decimal places. Overtime entries must be greater than zero. Bank interest can be up to $1,500.';
      return;
    }
    if (current === 2 && draft.children.some(child => !child.eligible)) {
      error.textContent = 'Confirm the qualifying-child rules for each child before continuing.';
      return;
    }
    if (current === 3) {
      if (!hasCareBenefits() && draft.careChoice === 'unsure') {
        error.textContent = 'Use the linked IRS childcare guidance or free tax help to check your situation before preparing a return.';
        return;
      }
      result = calculate();
    }
    current++;
    render(true);
  });

  root.addEventListener('click', async ({ target }) => {
    const control = target.closest('button');
    if (!control) return;
    const { action, pdf, removeW2, removeChild, removeProvider } = control.dataset;
    if (pdf) {
      const status = root.querySelector('[data-pdf-status]');
      control.disabled = true;
      status.textContent = '';
      try {
        await downloadTaxPdf(pdf, result);
        status.textContent = 'Your PDF is ready. Check your downloads.';
      } catch (error) {
        status.textContent = 'The form could not be prepared. Try again or use the linked IRS instructions.';
        console.error(error);
      } finally {
        control.disabled = false;
      }
      return;
    }
    const editStep = { 'edit-scope': 0, 'edit-income': 1, 'edit-children': 2 }[action];
    if (action === 'back' || editStep !== undefined) {
      capture(control.form);
      current = editStep ?? current - 1;
      result = null;
      render(true);
    } else if (action === 'add-provider' || removeProvider !== undefined) {
      capture(control.form);
      if (action === 'add-provider') {
        draft.careProviders.push('');
        render(false, `careProvider-${draft.careProviders.length - 1}`);
      } else {
        draft.careProviders.splice(Number(removeProvider), 1);
        render(false, 'careProvider-0');
      }
    } else if (action === 'add-w2' || action === 'add-child' || removeW2 !== undefined || removeChild !== undefined) {
      capture(control.form);
      if (action === 'add-w2') {
        draft.w2s.push(w2Row());
        render(false, `wages-${draft.w2s.length - 1}`);
      } else if (action === 'add-child') {
        draft.children.push(childRow());
        render(false, `year-${draft.children.length - 1}`);
      } else {
        if (removeW2 !== undefined) draft.w2s.splice(Number(removeW2), 1);
        else draft.children.splice(Number(removeChild), 1);
        render(true);
      }
    }
  });

  render();
}
