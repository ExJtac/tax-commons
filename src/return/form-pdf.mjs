const prefix = (page, field) => `topmostSubform[0].Page${page}[0].${field}`;
const pageOne = Object.freeze({ '1a': 47, '1e': 51, '1z': 57, '2b': 59, 9: 73, '11a': 75 });
const pageTwo = Object.freeze({
  '11b': 1, '12e': 2, '13b': 4, 14: 5, 15: 6, 16: 8, 18: 10, 19: 11, 20: 12, 21: 13, 22: 14, 24: 16,
  '25a': 17, '25d': 20, '27a': 23, 28: 24, 32: 28, 33: 29, 34: 30, '35a': 31, 37: 35,
});
const statuses = {
  single: 'Checkbox_ReadOrder[0].c1_8[0]',
  joint: 'Checkbox_ReadOrder[0].c1_8[1]',
  household: 'c1_8[0]',
  surviving: 'c1_8[1]',
};
const requiredZeros = new Set(['15', '16', '18', '22', '24', '33']);

function set(form, page, field, value) {
  form.getTextField(prefix(page, field)).setText(String(value));
}

function check(form, page, field) {
  form.getCheckBox(prefix(page, field)).check();
}

function fill1040(form, result) {
  for (const [page, fields] of [[1, pageOne], [2, pageTwo]]) {
    for (const [line, index] of Object.entries(fields)) {
      const value = result.lines[line];
      if (value || requiredZeros.has(line)) {
        set(form, page, `f${page}_${String(index).padStart(2, '0')}[0]`, value);
      }
    }
  }
  check(form, 1, statuses[result.status]);
  check(form, 1, 'c1_5[0]'); // Main home in the U.S. more than half the year.
  check(form, 1, 'c1_10[1]'); // No digital asset activity requiring a Yes answer.
  for (const [index, child] of result.children.entries()) {
    const table = 'Table_Dependents[0].';
    const row = n => `${table}Row${n}[0].Dependent${index + 1}[0].`;
    set(form, 1, `${table}Row4[0].f1_${43 + index}[0]`, child.relationship);
    check(form, 1, `${row(5)}c1_${12 + index * 2}[0]`);
    check(form, 1, `${row(5)}c1_${13 + index * 2}[0]`);
    if (child.student) check(form, 1, `${row(6)}c1_${20 + index * 2}[0]`);
    check(form, 1, `${row(7)}c1_${28 + index}[${child.ctc ? 0 : 1}]`);
  }
}

function fill1a(form, result) {
  const { overtime, agi } = result;
  const fields = {
    3: agi, 9: agi, 22: overtime.qualified, 24: overtime.qualified,
    25: overtime.limited, 26: agi, 27: overtime.threshold,
    28: overtime.aboveThreshold, 31: overtime.deduction,
  };
  if (overtime.aboveThreshold > 0) {
    fields[29] = overtime.phaseoutThousands;
    fields[30] = overtime.phaseout;
  }
  for (const [field, value] of Object.entries(fields)) {
    const name = `form1[0].Page1[0].f1_${field.padStart(2, '0')}[0]`;
    form.getTextField(name).setText(String(value));
  }
  form.getTextField('form1[0].Page2[0].f2_23[0]').setText(String(overtime.deduction));
}

function fill8812(form, result) {
  const c = result.credits;
  const entries = {
    3: result.agi, 8: result.agi, 9: c.qualifying, 10: c.qualifying * 2_200,
    12: c.other * 500, 13: c.maximum, 14: c.threshold, 15: c.phaseoutBase,
    16: c.phaseout, 17: c.potential, 18: c.taxLimit, 19: c.nonrefundable,
  };
  for (const [field, value] of Object.entries(entries)) set(form, 1, `f1_${field}[0]`, value);
  set(form, 1, 'Line6ReadOrder[0].f1_11[0]', c.other);
  check(form, 1, 'c1_1[1]'); // Line 12 Yes. The schedule is offered only when a credit is claimed.

  if (!c.unused) return;
  set(form, 2, 'f2_2[0]', c.unused);
  if (!c.refundableCap) return;
  const partTwo = {
    3: c.qualifying, 4: c.refundableCap, 5: c.smallerCap,
    6: result.lines['1z'], 9: c.wageMethod, 16: c.refundable,
  };
  if (c.wagesAboveMinimum) partTwo[8] = c.wagesAboveMinimum;
  if (c.payrollApplies) {
    Object.assign(partTwo, {
      10: c.payroll, 11: 0, 12: c.payroll, 13: result.eic, 14: c.payrollMethod,
      15: Math.max(c.wageMethod, c.payrollMethod),
    });
  }
  for (const [field, value] of Object.entries(partTwo)) set(form, 2, `f2_${field}[0]`, value);
  check(form, 2, `c2_1[${c.wagesAboveMinimum ? 1 : 0}]`);
  check(form, 2, `c2_2[${c.qualifying >= 3 ? 1 : 0}]`);
}

const eicStudentYes = [
  'Line4a_Child1_ReadOrder[0].Yes_ReadOrder[0].c1_1[0]',
  'Line4a_Child2_ReadOrder[0].Yes_ReadOrder[0].c1_2[0]',
  'Line4a_Child3_Yes_ReadOrder[0].c1_3[0]',
];

function fillEic(form, result) {
  const children = result.children.slice(0, 3);
  for (const [index, child] of children.entries()) {
    const group = index < 2 ? `Year${index + 1}_ReadOrder[0].` : '';
    for (const [digit, value] of [...String(child.year)].entries()) {
      const field = String(9 + index * 4 + digit).padStart(2, '0');
      set(form, 1, `${group}f1_${field}[0]`, value);
    }
    if (child.age >= 19) check(form, 1, eicStudentYes[index]);
    set(form, 1, `f1_${21 + index}[0]`, child.relationship);
    set(form, 1, `Line6_Child${index + 1}_ReadOrder[0].f1_${24 + index}[0]`, child.months);
  }
}

function fill2441(form, result) {
  const care = result.care;
  for (const [index, amount] of care.providers.entries()) {
    const row = `PartITable[0].BodyRow${index + 1}[0].`;
    set(form, 1, `${row}f1_${6 + index * 4}[0]`, amount);
    check(form, 1, `${row}ColD[0].c1_${4 + index}[1]`); // No household employee.
  }
  if (care.benefits) {
    const b = care.benefits;
    const fields = {
      1: b.reported, 2: 0, 3: b.unused, 4: b.available, 6: b.availableExpenses,
      7: b.filerWages, 8: b.spouseWages, 9: b.earnedLimit, 10: b.maximum, 11: 0,
      12: b.available, 13: 0, 14: b.excluded, 15: b.taxable,
    };
    if (care.credit) {
      Object.assign(fields, { 16: care.expenseLimit, 17: b.excluded, 18: care.remainingLimit,
        19: care.remainingExpenses, 20: care.cappedExpenses });
    }
    for (const [field, value] of Object.entries(fields)) set(form, 2, `f2_${field}[0]`, value);
    set(form, 2, 'Line16_ReadOrder[0].f2_5[0]', b.qualifiedExpenses);
    check(form, 2, 'c2_1[0]'); // Line 22 No. The benefits come from a W-2.
  }
  if (!care.credit) return;
  for (const [index, amount] of care.expenses.entries()) {
    set(form, 1, `Table_Line2[0].Row${index + 1}[0].f1_${18 + index * 4}[0]`, amount);
  }
  const fields = {
    27: care.cappedExpenses, 28: care.filerIncome, 29: care.spouseIncome,
    30: care.creditBase, 31: result.agi, 32: care.percentage, 33: care.beforeTaxLimit,
    34: 0, 35: care.beforeTaxLimit, 36: care.taxLimit, 37: care.credit,
  };
  for (const [field, value] of Object.entries(fields)) set(form, 1, `f1_${field}[0]`, value);
}

function fillSchedule3(form, result) {
  set(form, 1, 'f1_04[0]', result.care.credit); // Line 2 from Form 2441.
  set(form, 1, 'f1_25[0]', result.lines[20]); // Line 8 to Form 1040.
}

const forms = {
  '1040': { title: 'Form-1040', fill: fill1040 },
  '1a': { title: 'Schedule-1-A', fill: fill1a },
  '2441': { title: 'Form-2441', fill: fill2441 },
  s3: { title: 'Schedule-3', fill: fillSchedule3 },
  '8812': { title: 'Schedule-8812', fill: fill8812 },
  eic: { title: 'Schedule-EIC', fill: fillEic },
};

export async function fillTaxPdf(PDFDocument, template, kind, result) {
  const pdf = await PDFDocument.load(template);
  forms[kind].fill(pdf.getForm(), result);
  // Keep the official forms editable so names, SSNs, and other personal entries stay outside the app.
  return pdf.save();
}

export async function downloadTaxPdf(kind, result) {
  const templateUrl = new URL(`./assets/${kind}.pdf`, import.meta.url);
  const [{ PDFDocument }, response] = await Promise.all([
    import('./assets/pdf-lib.mjs'),
    fetch(templateUrl),
  ]);
  if (!response.ok) throw new Error('Could not load the IRS form template.');
  const bytes = await fillTaxPdf(PDFDocument, await response.arrayBuffer(), kind, result);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `Tax-Commons-2025-${forms[kind].title}.pdf`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
