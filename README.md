# Tax Commons

**Work in progress.** This toolkit supports filing preparation and a limited federal wage estimate.

Tax Commons is a free, browser-based toolkit for getting ready to file a 2026 U.S. federal individual return. It includes a document checklist, a wage-only federal income tax planning estimate, an initial Earned Income Tax Credit income check, and official free filing routes. It creates no tax return and cannot submit one. State returns, business bookkeeping, and production e-file are outside this release.

There are no fees, ads, upsells, or refund loans. The app has no backend. It keeps wage and withholding figures in tab memory, and can optionally remember profile choices and checklist marks on the device. It does not ask for tax IDs, documents, bank information, or an account. External filing services have their own privacy practices and eligibility rules.

## Run locally

Use Node.js 20+ for tests and Python 3 for the static build. No packages are required.

```sh
node --test
tax_commons_preview="$(mktemp -d)"
python3 build.py "$tax_commons_preview"
python3 -m http.server --bind 127.0.0.1 --directory "$tax_commons_preview" 8080
```

Open http://127.0.0.1:8080. The build generates the static app and a matching source ZIP in the output directory. Any static web server can host that directory.

## Tax rules

The planning estimate applies the base 2026 standard deduction and marginal rates from [IRS Revenue Procedure 2025-32](https://www.irs.gov/irb/2025-45_IRB). It excludes credits, additional deductions and taxes, and the IRS tax table used for filing. There is no refund or balance due estimate. The EITC screen compares wage income with the published income limits under its stated assumptions. Eligibility requires additional checks. [IRS EITC tables and limits](https://www.irs.gov/credits-deductions/individuals/earned-income-tax-credit/earned-income-and-earned-income-tax-credit-eitc-tables).

Tax year is explicit in the engine and UI. Review final IRS forms, instructions, and test cases before broadening tax coverage. The IRS publishes a separate [e-file provider application](https://www.irs.gov/e-file-providers/become-an-authorized-e-file-provider) and [1040 assurance testing scenarios](https://www.irs.gov/e-file-providers/tax-year-2026-form-1040-series-and-extensions-modernized-e-file-mef-assurance-testing-system-ats-information) for production filing.

## Contributing

Keep the latest intended source committed and pushed to this public GitHub repository. Keep Tax Commons separate from proprietary projects. Use synthetic examples and fixtures, and keep credentials, taxpayer or customer data, and generated output out of Git.

Review the committed changes and run `node --test` before pushing. Report what you verified and which filing capabilities are still in development.

## License

GNU Affero General Public License v3.0 only. See [LICENSE](LICENSE).
