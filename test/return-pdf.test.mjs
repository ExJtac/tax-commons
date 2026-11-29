import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prepareReturn } from '../src/return/calculate.mjs';
import { fillTaxPdf } from '../src/return/form-pdf.mjs';

const assets = process.env.TAX_COMMONS_PDF_ASSETS;
const output = process.env.TAX_COMMONS_TEST_PDF_OUTPUT;

test('IRS forms retain editable identity fields and the calculated values and appearances', {
  skip: assets ? false : 'Build the app and set TAX_COMMONS_PDF_ASSETS to the generated return/assets directory.',
}, async () => {
  const { PDFDocument } = await import(pathToFileURL(resolve(assets, 'pdf-lib.mjs')));
  const child = (year, relationship, student = false) => ({ year, relationship, months: 12, student, januaryFirst: false });
  const result = prepareReturn({
    status: 'joint', filer: { year: 1989 }, spouse: { year: 1990 }, interest: 52_500, scopeConfirmed: true,
    w2s: [{ wages: 1_500_000, withholding: 0, reporting: 'clear' }, { wages: 1_803_000, withholding: 0, reporting: 'clear' }],
    children: [child(2015, 'Son'), child(2004, 'Daughter', true)],
  });
  assert.ok(!result.error, result.error);
  const specs = {
    '1040': {
      text: [[1, 'f1_47[0]', '33030'], [1, 'f1_59[0]', '525'], [2, 'f2_08[0]', '206'],
        [2, 'f2_11[0]', '206'], [2, 'f2_23[0]', '6498'], [2, 'f2_24[0]', '1700'],
        [2, 'f2_31[0]', '8198']],
      edit: [1, 'f1_16[0]'],
      checks: [[1, 'Checkbox_ReadOrder[0].c1_8[1]'], [1, 'c1_10[1]'],
        [1, 'Table_Dependents[0].Row7[0].Dependent1[0].c1_28[0]'],
        [1, 'Table_Dependents[0].Row7[0].Dependent2[0].c1_29[1]']],
    },
    '8812': {
      text: [[1, 'f1_9[0]', '1'], [1, 'Line6ReadOrder[0].f1_11[0]', '1'],
        [1, 'f1_19[0]', '206'], [2, 'f2_16[0]', '1700']],
      edit: [1, 'f1_2[0]'],
      checks: [[1, 'c1_1[1]'], [2, 'c2_1[1]'], [2, 'c2_2[0]']],
    },
    eic: {
      text: [[1, 'Year1_ReadOrder[0].f1_09[0]', '2'], [1, 'Year1_ReadOrder[0].f1_12[0]', '5'],
        [1, 'f1_22[0]', 'Daughter'], [1, 'Line6_Child2_ReadOrder[0].f1_25[0]', '12']],
      edit: [1, 'f1_07[0]'],
      checks: [[1, 'Line4a_Child2_ReadOrder[0].Yes_ReadOrder[0].c1_2[0]']],
    },
  };
  const full = (page, name) => `topmostSubform[0].Page${page}[0].${name}`;
  for (const [kind, spec] of Object.entries(specs)) {
    const bytes = await fillTaxPdf(PDFDocument, await readFile(resolve(assets, `${kind}.pdf`)), kind, result);
    if (output) await writeFile(resolve(output, `review-${kind}.pdf`), bytes);
    const reopened = await PDFDocument.load(bytes);
    assert.equal(reopened.getPageCount(), 2);
    const form = reopened.getForm();
    for (const [page, name, expected] of spec.text) {
      const field = form.getTextField(full(page, name));
      assert.equal(field.getText(), expected, name);
      assert.ok(field.acroField.getWidgets().every(widget => widget.getAppearances()?.normal), name);
    }
    for (const [page, name] of spec.checks) {
      const field = form.getCheckBox(full(page, name));
      assert.equal(field.isChecked(), true, name);
      assert.ok(field.acroField.getWidgets().every(widget => widget.getAppearances()?.normal), name);
    }
    const identity = form.getTextField(full(...spec.edit));
    assert.equal(identity.getText(), undefined);
    assert.equal(identity.isReadOnly(), false);
  }
});

test('overtime deduction transfers from both pages of Schedule 1-A to Form 1040', {
  skip: assets ? false : 'Build the app and set TAX_COMMONS_PDF_ASSETS to the generated return/assets directory.',
}, async () => {
  const { PDFDocument } = await import(pathToFileURL(resolve(assets, 'pdf-lib.mjs')));
  const cases = [
    { wages: 165_000, method: 'reported', amount: 27_000, qualified: 27_000, capped: 12_500, deduction: 11_000,
      above: 15_000, thousands: '15', phaseout: '1500', taxable: 138_250 },
    { wages: 65_000, method: 'timeAndHalf', amount: 15_000, qualified: 5_000, capped: 5_000, deduction: 5_000,
      above: -85_000, thousands: undefined, phaseout: undefined, taxable: 44_250 },
  ];
  for (const data of cases) {
    const result = prepareReturn({
      status: 'single', filer: { year: 1990, januaryFirst: false }, interest: 0, scopeConfirmed: true,
      children: [], w2s: [{
        wages: data.wages * 100, withholding: 0, reporting: 'clear',
        overtime: { method: data.method, amount: data.amount * 100, confirmed: true },
      }],
    });
    assert.ok(!result.error, result.error);
    const s = (page, field) => `form1[0].Page${page}[0].f${page}_${field}[0]`;
    const form1a = {
      [s(1, '03')]: data.wages, [s(1, '09')]: data.wages, [s(1, '22')]: data.qualified,
      [s(1, '24')]: data.qualified, [s(1, '25')]: data.capped, [s(1, '26')]: data.wages,
      [s(1, '27')]: 150_000, [s(1, '28')]: data.above, [s(1, '29')]: data.thousands,
      [s(1, '30')]: data.phaseout, [s(1, '31')]: data.deduction, [s(2, '23')]: data.deduction,
    };
    const f = (page, field) => `topmostSubform[0].Page${page}[0].f${page}_${field}[0]`;
    const form1040 = {
      [f(1, '47')]: data.wages, [f(2, '01')]: data.wages, [f(2, '02')]: 15_750,
      [f(2, '04')]: data.deduction, [f(2, '05')]: 15_750 + data.deduction, [f(2, '06')]: data.taxable,
    };
    for (const [kind, expected, identity] of [['1a', form1a, s(1, '02')], ['1040', form1040, f(1, '16')]]) {
      const bytes = await fillTaxPdf(PDFDocument, await readFile(resolve(assets, `${kind}.pdf`)), kind, result);
      if (output) await writeFile(resolve(output, `overtime-${kind}-${data.wages}.pdf`), bytes);
      const reopened = await PDFDocument.load(bytes);
      assert.equal(reopened.getPageCount(), 2);
      const form = reopened.getForm();
      for (const [name, value] of Object.entries(expected)) {
        const field = form.getTextField(name);
        assert.equal(field.getText(), value === undefined ? undefined : String(value), name);
        if (value !== undefined) assert.ok(field.acroField.getWidgets().every(widget => widget.getAppearances()?.normal), name);
      }
      assert.equal(form.getTextField(identity).getText(), undefined);
      assert.equal(form.getTextField(identity).isReadOnly(), false);
    }
  }
});


test('childcare transfers through Form 2441 and Schedule 3 to Form 1040 and Schedule 8812', {
  skip: assets ? false : 'Build the app and set TAX_COMMONS_PDF_ASSETS to the generated return/assets directory.',
}, async () => {
  const { PDFDocument } = await import(pathToFileURL(resolve(assets, 'pdf-lib.mjs')));
  const result = prepareReturn({
    status: 'joint', filer: { year: 1990 }, spouse: { year: 1990 }, interest: 0, scopeConfirmed: true,
    w2s: [
      { wages: 4_500_000, withholding: 0, reporting: 'clear', earner: 'filer' },
      { wages: 1_500_000, withholding: 0, reporting: 'clear', earner: 'spouse' },
    ],
    children: [
      { year: 2022, relationship: 'Daughter', months: 12 },
      { year: 2014, relationship: 'Son', months: 12 },
    ],
    childCare: { confirmed: true, providers: [500_000, 50_000, 50_000], expenses: [600_000, 0] },
  });
  assert.ok(!result.error, result.error);
  const fieldName = (page, name) => `topmostSubform[0].Page${page}[0].${name}`;
  const provider = i => `PartITable[0].BodyRow${i}[0].`;
  const specs = {
    2441: {
      text: [[1, provider(1) + 'f1_6[0]', 5_000], [1, provider(3) + 'f1_14[0]', 500],
        [1, 'Table_Line2[0].Row1[0].f1_18[0]', 6_000], [1, 'Table_Line2[0].Row2[0].f1_22[0]', 0],
        [1, 'f1_27[0]', 6_000], [1, 'f1_28[0]', 45_000], [1, 'f1_29[0]', 15_000], [1, 'f1_30[0]', 6_000],
        [1, 'f1_31[0]', 60_000], [1, 'f1_32[0]', 20], [1, 'f1_33[0]', 1_200],
        [1, 'f1_34[0]', 0], [1, 'f1_35[0]', 1_200], [1, 'f1_36[0]', 2_946], [1, 'f1_37[0]', 1_200]],
      blank: [[1, 'f1_2[0]'], [1, provider(1) + 'f1_3[0]'], [1, provider(1) + 'f1_5[0]'],
        [1, 'Table_Line2[0].Row1[0].f1_17[0]']],
      checked: [[1, provider(1) + 'ColD[0].c1_4[1]'], [1, provider(3) + 'ColD[0].c1_6[1]']],
    },
    s3: { text: [[1, 'f1_04[0]', 1_200], [1, 'f1_25[0]', 1_200]], blank: [[1, 'f1_02[0]']] },
    1040: { text: [[2, 'f2_11[0]', 1_746], [2, 'f2_12[0]', 1_200], [2, 'f2_13[0]', 2_946]] },
    8812: { text: [[1, 'f1_18[0]', 1_746], [1, 'f1_19[0]', 1_746], [2, 'f2_16[0]', 2_654]] },
  };
  for (const [kind, spec] of Object.entries(specs)) {
    const bytes = await fillTaxPdf(PDFDocument, await readFile(resolve(assets, `${kind}.pdf`)), kind, result);
    if (output) await writeFile(resolve(output, `childcare-${kind}.pdf`), bytes);
    const form = (await PDFDocument.load(bytes)).getForm();
    for (const [page, name, value] of spec.text) {
      const field = form.getTextField(fieldName(page, name));
      assert.equal(field.getText(), String(value), name);
      assert.ok(field.acroField.getWidgets().every(widget => widget.getAppearances()?.normal), name);
    }
    for (const [page, name] of spec.blank ?? []) {
      const field = form.getTextField(fieldName(page, name));
      assert.equal(field.getText(), undefined, name);
      assert.equal(field.isReadOnly(), false, name);
    }
    for (const [page, name] of spec.checked ?? []) {
      assert.equal(form.getCheckBox(fieldName(page, name)).isChecked(), true, name);
    }
  }
});


test('Form 2441 Part III reaches federal wages, Schedule 8812, and any remaining childcare credit', {
  skip: assets ? false : 'Build the app and set TAX_COMMONS_PDF_ASSETS to the generated return/assets directory.',
}, async () => {
  const { PDFDocument } = await import(pathToFileURL(resolve(assets, 'pdf-lib.mjs')));
  const fieldName = (page, name) => `topmostSubform[0].Page${page}[0].${name}`;
  const base = {
    status: 'household', filer: { year: 1990 }, interest: 0, scopeConfirmed: true,
    children: [{ year: 2020, months: 12, relationship: 'Son' }],
  };
  const benefits = { confirmed: true, planConfirmed: true, planMaximum: 500_000, unusedBenefits: 0 };
  const cases = [
    {
      name: 'taxable',
      result: prepareReturn({
        ...base,
        w2s: [{ wages: 3_840_000, withholding: 0, reporting: 'clear', careBenefits: 200_000 }],
        childCare: { ...benefits, providers: [90_000], expenses: [90_000] },
      }),
      forms: {
        2441: [[1, 'f1_37[0]', undefined], [2, 'f2_1[0]', 2_000], [2, 'f2_2[0]', 0], [2, 'f2_3[0]', 0],
          [2, 'f2_4[0]', 2_000], [2, 'Line16_ReadOrder[0].f2_5[0]', 900], [2, 'f2_6[0]', 900], [2, 'f2_7[0]', 38_400],
          [2, 'f2_8[0]', 38_400], [2, 'f2_9[0]', 900], [2, 'f2_10[0]', 5_000], [2, 'f2_11[0]', 0],
          [2, 'f2_12[0]', 2_000], [2, 'f2_13[0]', 0], [2, 'f2_14[0]', 900], [2, 'f2_15[0]', 1_100],
          [2, 'f2_16[0]', undefined]],
        1040: [[1, 'f1_47[0]', 38_400], [1, 'f1_51[0]', 1_100], [1, 'f1_57[0]', 39_500],
          [2, 'f2_12[0]', undefined], [2, 'f2_23[0]', 1_743], [2, 'f2_24[0]', 612], [2, 'f2_31[0]', 2_355]],
        8812: [[2, 'f2_6[0]', 39_500], [2, 'f2_16[0]', 612]],
      },
    },
    {
      name: 'remaining-credit',
      result: prepareReturn({
        ...base,
        w2s: [{ wages: 4_100_000, withholding: 0, reporting: 'clear', careBenefits: 105_000 }],
        childCare: { ...benefits, unusedBenefits: 5_000, providers: [390_000], expenses: [390_000] },
      }),
      forms: {
        2441: [[1, 'Table_Line2[0].Row1[0].f1_18[0]', 2_900], [1, 'f1_27[0]', 2_000], [1, 'f1_37[0]', 440],
          [2, 'f2_3[0]', 50], [2, 'f2_14[0]', 1_000], [2, 'f2_15[0]', 0], [2, 'f2_16[0]', 3_000],
          [2, 'f2_17[0]', 1_000], [2, 'f2_18[0]', 2_000], [2, 'f2_19[0]', 2_900], [2, 'f2_20[0]', 2_000]],
        1040: [[1, 'f1_51[0]', undefined], [1, 'f1_57[0]', 41_000], [2, 'f2_12[0]', 440]],
        s3: [[1, 'f1_04[0]', 440], [1, 'f1_25[0]', 440]],
      },
    },
  ];
  for (const { name, result, forms } of cases) {
    assert.ok(!result.error, result.error);
    for (const [kind, fields] of Object.entries(forms)) {
      const bytes = await fillTaxPdf(PDFDocument, await readFile(resolve(assets, `${kind}.pdf`)), kind, result);
      if (output) await writeFile(resolve(output, `box10-${name}-${kind}.pdf`), bytes);
      const form = (await PDFDocument.load(bytes)).getForm();
      for (const [page, field, value] of fields) {
        const input = form.getTextField(fieldName(page, field));
        assert.equal(input.getText(), value === undefined ? undefined : String(value), `${name} ${kind} ${field}`);
        if (value !== undefined) assert.ok(input.acroField.getWidgets().every(widget => widget.getAppearances()?.normal));
      }
      if (kind === '2441') {
        const noBusiness = form.getCheckBox(fieldName(2, 'c2_1[0]'));
        assert.equal(noBusiness.isChecked(), true);
        assert.ok(noBusiness.acroField.getWidgets().every(widget => widget.getAppearances()?.normal));
        const providerName = form.getTextField(fieldName(1, 'PartITable[0].BodyRow1[0].f1_3[0]'));
        assert.equal(providerName.getText(), undefined);
        assert.equal(providerName.isReadOnly(), false);
      }
    }
  }
});
