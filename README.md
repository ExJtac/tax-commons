# Tax Commons

**Work in progress.** Tax Commons is free, open-source software for U.S. federal tax preparation. The **2025 return** workflow takes multiple W-2s, calculates federal income tax, qualified overtime deductions, and family credits, and generates editable IRS PDFs for paper filing. The **2026 planner** offers a document checklist, a wage estimate, and official free filing options.

## 2025 return coverage

The supported return uses the standard deduction and covers ordinary W-2 wages, qualified overtime included in Box 1, up to $1,500 of ordinary U.S. bank interest that requires no Schedule B, and up to four qualifying child dependents with work-valid SSNs. It supports single, married filing jointly, head of household, and qualifying surviving spouse. The app walks through additional scope checks before generating a return. Special W-2 treatment, other Schedule 1-A deductions, shared custody or disability exceptions, other credits and taxes, state returns, and electronic submission are outside this workflow.

Each W-2 is checked for allocated tips (Box 8), dependent care benefits (Box 10), nontaxable combat pay or employer adoption benefits (Box 12 codes Q and T), and statutory employee status (Box 13). When any apply or the filer is unsure, the return workflow stops and points to IRS guidance and free filing help. Employer-provided dependent care benefits can require Form 2441 even when the filer claims no childcare credit. [2025 IRS Form 2441 instructions](https://www.irs.gov/instructions/i2441)

The app calculates federal income tax from the IRS tax table or computation worksheet, the Earned Income Tax Credit, and the Child Tax Credit, Credit for Other Dependents, and refundable Additional Child Tax Credit from Schedule 8812. The review page shows how federal withholding and refundable credits affect the refund or balance due before penalties, interest, or IRS adjustments. The editable PDF downloads include Form 1040 and Schedules 1-A, 8812, and EIC when applicable. Childcare claims with a credit also include Form 2441 and Schedule 3. Enter identity details in the downloaded PDFs and review and sign the return before using it.

Enter the employer-reported qualified overtime premium, or use annual payroll records for regular time-and-a-half or double-time pay. The tool calculates the eligible premium and applies the cap and income phaseout. The deduction reduces taxable income after adjusted gross income. Keep the supporting payroll records and use employer-specific guidance for special federal overtime rules or mixed pay rates. [IRS overtime instructions](https://www.irs.gov/instructions/i1040gi#en_US_2025_publink1000167525)

The Child and Dependent Care Credit covers eligible work-related care provided and paid for during 2025 for one to three qualifying children who were under 13 while they received care. The workflow supports up to three care providers and applies each spouse’s earnings limit on joint returns. Employer benefits, household employees, prior-year payments or carryovers, and special custody, disability, spousal, or deemed earnings rules need a separate filing option. Complete the provider and child identity fields in the PDF on your device. [IRS Publication 503](https://www.irs.gov/publications/p503)

The public 2026 Form 1040 was marked draft at implementation. The 2026 planner is for planning, and the return workflow uses the finalized 2025 IRS forms and tables.

## Privacy

The app runs in the browser without an application backend. The return workflow keeps inputs in tab memory. Tax Commons does not ask for names, Social Security numbers, document uploads, or bank information. The 2026 planner can optionally remember checklist and profile choices on the device. Downloaded PDFs stay wherever you save them. The app has no fees, ads, upsells, or refund loans.

## Run locally and test

Clone or download the [public source](https://github.com/ExJtac/tax-commons), then run the commands below from the project directory. Use Node.js 20+ for tests and Python 3 for the static build. The build downloads and verifies the pinned IRS forms and the MIT-licensed PDF library. The app serves those assets locally and does not fetch them from third parties when preparing a return.

```sh
tax_commons_preview="$(mktemp -d)"
python3 build.py "$tax_commons_preview"
TAX_COMMONS_PDF_ASSETS="$tax_commons_preview/return/assets" node --test
python3 -m http.server --bind 127.0.0.1 --directory "$tax_commons_preview" 8080
```

Open http://127.0.0.1:8080. The output contains the static app and a corresponding source ZIP. Remove the temporary output directory when finished.

The test suite checks the published tax and EIC table examples in [IRS Publication 1040](https://www.irs.gov/publications/p1040), the joint-return EIC worksheet example in [Publication 596](https://www.irs.gov/publications/p596), and the published [Schedule 8812](https://www.irs.gov/pub/irs-prior/f1040s8--2025.pdf) and [instructions](https://www.irs.gov/instructions/i1040s8) examples for age and phaseout. Overtime tests use the Form 1040 instructions, [Notice 2025-69](https://www.irs.gov/irb/2025-50_IRB), and the [Internal Revenue Manual](https://www.irs.gov/irm/part21/irm_21-006-004r) examples for the premium, cap, and phaseout. Childcare tests cover [Publication 503](https://www.irs.gov/publications/p503) examples for age and expense limits, plus the Form 2441 earned income and tax limits and the effect of applying Schedule 3 before Schedule 8812. Synthetic cases exercise refunds, balances due, and credit limits. PDF tests reopen the official forms to verify calculations, visual appearances, and editable identity fields. These checks cover the documented scope. They do not establish IRS e-file approval or independent preparer review.

The 2026 planning estimate uses [IRS Revenue Procedure 2025-32](https://www.irs.gov/irb/2025-45_IRB). It calculates regular income tax before credits from W-2 wages and the base standard deduction.

## Contributing

Keep the latest intended source committed and pushed to this public GitHub repository. Keep Tax Commons separate from proprietary projects. Use synthetic examples and fixtures, and keep credentials, taxpayer or customer data, and generated output out of Git.

Review the committed changes and run the tests before pushing. Report what you verified and which filing capabilities are still in development.

## License

GNU Affero General Public License v3.0 only. See [LICENSE](LICENSE).
