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
    w2s: [{ wages: 1_500_000, withholding: 0 }, { wages: 1_803_000, withholding: 0 }],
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
