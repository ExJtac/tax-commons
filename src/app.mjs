import { TAX_YEAR, FILING_STATUSES, RATES_SOURCE, EITC_SOURCE, EITC_TABLE, parseMoney, estimateWages, screenEitc } from './tax.mjs';
import { RETURN_YEAR } from './return/calculate.mjs';
import { mountReturnWorkspace, resetReturnWorkspace } from './return/workspace.mjs';

const IRS = 'https://www.irs.gov';
const guide = {
  filingStatus: IRS + '/filing/filing-status',
  documents: IRS + '/filing/gather-your-documents',
  volunteer: IRS + '/individuals/free-tax-return-preparation-for-qualifying-taxpayers',
  freeFile: IRS + '/e-file-do-your-taxes-for-free',
  options: IRS + '/file-your-taxes-for-free',
  credits: IRS + '/credits-and-deductions',
  families: IRS + '/credits-deductions/family-dependents-and-students-credits',
  marketplace: IRS + '/affordable-care-act/individuals-and-families/health-insurance-marketplace-statements',
  forms: IRS + '/forms-pubs/about-form-1040',
};
const pages = [
  ['overview', 'Overview', '▦'],
  ['return', '2025 return', '▧'],
  ['profile', 'Filing profile', '◎'],
  ['documents', 'Documents', '▤'],
  ['estimate', 'Tax estimate', '≋'],
  ['credits', 'Tax credits', '◇'],
  ['filing', 'Free filing', '↗'],
];
const situations = {
  wages: ['I worked for an employer', 'Wages reported on a W-2'],
  gig: ['I did freelance or gig work', 'Business, contract, or self-employment income'],
  other: ['I had other income', 'For example, bank interest, unemployment, or retirement'],
  family: ['I may claim a dependent', 'A child or another person you support'],
  school: ['I paid for college', 'For yourself, your spouse, or a dependent'],
  health: ['I had Marketplace health insurance', 'Coverage reported on Form 1095-A'],
};
const documentList = [
  ['identity', 'Photo ID and tax ID records', 'Gather these for your filing provider or volunteer. Keep the numbers out of this app.'],
  ['prior', 'Last year’s tax return, if available', 'It can help you check details and may be used to verify your identity.'],
  ['income', 'Income and withholding records', 'Gather records for each source of income you had during 2026.'],
  ['wages', 'Form W-2 from each employer', 'Box 1 shows taxable wages. Box 2 shows federal income tax withheld.'],
  ['gig', 'Self-employment records', 'Gather 1099s, records of all business income, and eligible expense records.'],
  ['other', 'Other income statements', 'Look for forms such as 1099-INT, 1099-G, 1099-R, or SSA-1099 that apply to you.'],
  ['family', 'Dependent and care records', 'Gather proof of dependent details and any receipts for eligible childcare.'],
  ['school', 'Form 1098-T and education receipts', 'Gather tuition statements and records of qualified education expenses.'],
  ['health', 'Form 1095-A', 'Get a Marketplace statement for each policy that covered you or a household member.'],
];

const storageKey = `tax-commons-${TAX_YEAR}-v1`;
const defaults = () => ({ status: '', situations: [], children: '', checked: [], choice: '' });
let draft = defaults();
let localSave = false;
let storageMessage = '';
let estimateInput = { wages: '', withholding: '', scope: false };
let result = null;

try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved && typeof saved === 'object') {
    draft = {
      status: Object.hasOwn(FILING_STATUSES, saved.status) ? saved.status : '',
      situations: Object.keys(situations).filter(key => Array.isArray(saved.situations) && saved.situations.includes(key)),
      children: ['0', '1', '2', '3'].includes(saved.children) ? saved.children : '',
      checked: documentList.map(([key]) => key).filter(key => Array.isArray(saved.checked) && saved.checked.includes(key)),
      choice: ['freefile', 'volunteer', 'fillable'].includes(saved.choice) ? saved.choice : '',
    };
    localSave = true;
  }
} catch {
  storageMessage = 'Saved progress could not be opened. You can still use this tab.';
}

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
const dollars = cents => currency.format(cents / 100);
const main = document.querySelector('#main');
const nav = document.querySelector('#nav');
const mark = (value, current) => value === current ? ' selected' : '';
const tick = present => present ? ' checked' : '';
const href = (url, label) => `<a class="text-link" href="${url}">${label} <span aria-hidden="true">↗</span></a>`;
const symbol = value => `<span class="symbol" aria-hidden="true">${value}</span>`;
const buttonLink = (url, label, kind = 'primary') => `<a class="button ${kind}" href="${url}">${label} <span aria-hidden="true">→</span></a>`;
const heading = (title, intro) => `<header class="page-heading"><h1>${title}</h1><p>${intro}</p></header>`;
const activeDocuments = () => documentList.filter(([key], index) => index < 3 || draft.situations.includes(key));
const countChecked = () => activeDocuments().filter(([key]) => draft.checked.includes(key)).length;
const inScope = () => draft.situations.includes('wages') && !draft.situations.some(key => ['gig', 'other'].includes(key));

function remember() {
  if (!localSave) return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(draft));
    storageMessage = '';
  } catch {
    storageMessage = 'Your browser could not save these changes. They are still available in this tab.';
  }
  showStorageMessage();
}

function showStorageMessage() {
  const notice = document.querySelector('#storage-message');
  if (notice) notice.textContent = storageMessage;
}

function overview() {
  const estimateApplies = !draft.status || inScope();
  const complete = [Boolean(draft.status), countChecked() === activeDocuments().length, Boolean(result && !result.example), Boolean(draft.choice)];
  const steps = [
    ['profile', 'Set up your filing profile', 'Choose a filing status and what applied to you this year.'],
    ['documents', 'Gather your documents', 'Work through a checklist based on your situation.'],
    ['estimate', 'Explore your tax estimate', estimateApplies
      ? 'See how federal income tax brackets apply to W-2 wages.'
      : 'Optional example for W-2 wages. Your profile includes other circumstances.'],
    ['filing', 'Find a free way to file', 'Compare IRS online options and volunteer help.'],
  ];
  const applicable = steps.filter(([key]) => key !== 'estimate' || estimateApplies);
  const next = steps.find(([key], index) => !complete[index] && (key !== 'estimate' || estimateApplies))?.[0] ?? 'filing';
  const count = complete.filter(Boolean).length;
  return `
    <section class="hero" aria-labelledby="hero-title">
      <div class="hero-grid" aria-hidden="true"></div>
      <div class="hero-content">
        <span class="hero-tag"><span class="status-dot"></span> 2026 U.S. FEDERAL TAXES</span>
        <h1 id="hero-title">Your taxes.<br><em>Your terms.</em></h1>
        <p>Get organized, understand the numbers, and find a free way to file.</p>
        ${buttonLink('#' + next, count ? 'Continue your prep' : 'Start your prep', 'hero-button')}
      </div>
      <div class="hero-art" aria-hidden="true">
        <div class="paper paper-back"></div><div class="paper paper-middle"></div>
        <div class="paper paper-front"><span>2026</span><b></b><b></b><b></b><div class="paper-check">✓</div></div>
      </div>
    </section>
    <div class="dashboard-grid">
      <section class="panel side-card return-entry">
        ${symbol('▧')}
        <div><h2>Prepare a 2025 federal return</h2><p>Enter W-2s and kids, calculate family credits, and download printable IRS forms.</p></div>
        ${buttonLink('#return', 'Start a 2025 return')}
      </section>
      <section class="panel checklist-panel" aria-labelledby="checklist-heading">
        <div class="panel-heading"><h2 id="checklist-heading">Your prep checklist</h2><span class="pill">${count} of ${applicable.length} done</span></div>
        <progress max="${applicable.length}" value="${count}" aria-label="Preparation progress"></progress>
        <ol class="steps">
          ${steps.map(([key, name, detail], index) => `
            <li><a class="step" href="#${key}"><span class="step-number ${complete[index] ? 'done' : ''}">${complete[index] ? '✓' : key === 'estimate' && !estimateApplies ? '–' : index + 1}<span class="sr-only">${complete[index] ? ' Complete' : ''}</span></span>
              <span class="step-copy"><strong>${name}</strong><small>${detail}</small></span><span class="step-arrow" aria-hidden="true">›</span></a></li>`).join('')}
        </ol>
      </section>
      <div class="aside-stack">
        <section class="panel side-card help-card">
          ${symbol('↗')}
          <h2>Free help from a person</h2>
          <p>IRS-certified volunteers prepare basic returns for eligible taxpayers. Many sites offer language support.</p>
          ${href(guide.volunteer, 'Find volunteer tax help')}
        </section>
        <section class="panel side-card">
          ${symbol('◇')}
          <h2>Your data stays with you</h2>
          <p>Use the tools without an account. Wage amounts stay in this tab.</p>
          ${buttonLink('#privacy', 'Privacy controls', 'plain')}
        </section>
      </div>
    </div>`;
}

function profile() {
  return heading('Filing profile', 'Tell us what applied to you in 2026. We’ll tailor your document checklist.') + `
    <form id="profile-form" class="panel form-panel">
      <div class="field">
        <label for="filing-status">Federal filing status</label>
        <select id="filing-status" name="status" required>
          <option value="">Choose a filing status</option>
          ${Object.entries(FILING_STATUSES).map(([key, item]) => `<option value="${key}"${mark(key, draft.status)}>${item.name}</option>`).join('')}
        </select>
        <div class="field-help">${href(guide.filingStatus, 'IRS filing status guide')}</div>
      </div>
      <fieldset>
        <legend>What was part of your year?</legend>
        <p class="field-help">Choose all that apply.</p>
        <div class="choice-grid">
          ${Object.entries(situations).map(([key, [title, copy]]) => `<label class="choice"><input type="checkbox" name="situation" value="${key}"${tick(draft.situations.includes(key))}><span><strong>${title}</strong><small>${copy}</small></span></label>`).join('')}
        </div>
      </fieldset>
      <div class="field">
        <label for="children">Qualifying children for the Earned Income Tax Credit</label>
        <select id="children" name="children">
          <option value="">Unsure or skip</option>
          ${['0', '1', '2', '3'].map(key => `<option value="${key}"${mark(key, draft.children)}>${key === '3' ? '3 or more' : key}</option>`).join('')}
        </select>
        <div class="field-help">${href(EITC_SOURCE, 'Who counts as a qualifying child?')}</div>
      </div>
      <div class="actions"><button class="button primary" type="submit">Save profile and continue <span aria-hidden="true">→</span></button></div>
    </form>`;
}

function documents() {
  return heading('Gather your documents', 'Mark what you’ve collected. Keep the actual documents somewhere safe.') + `
    <section class="panel form-panel">
      <div class="panel-heading"><h2>Your document checklist</h2><span class="pill" id="documents-count">${countChecked()} of ${activeDocuments().length} gathered</span></div>
      ${draft.status ? '' : '<p class="notice">Complete your <a href="#profile">filing profile</a> to add documents for your situation.</p>'}
      <div class="checklist">${activeDocuments().map(([key, label, copy]) => `
        <label class="choice"><input type="checkbox" data-document="${key}"${tick(draft.checked.includes(key))}><span><strong>${label}</strong><small>${copy}</small></span></label>`).join('')}
      </div>
      <div class="actions">${buttonLink('#estimate', 'Go to tax estimate')}${href(guide.documents, 'IRS document guide')}</div>
    </section>`;
}

function estimate() {
  const ready = draft.status && inScope();
  return heading('Federal tax estimate', 'See how the 2026 standard deduction and federal tax brackets apply to ordinary W-2 wages.') + `
    <div class="content-grid">
      <section class="panel form-panel">
        <h2>Wages and withholding</h2>
        ${ready ? `
          <p class="field-help">Filing status: ${FILING_STATUSES[draft.status].name}. <a href="#profile">Edit profile</a></p>
          <form id="estimate-form">
            <div class="field"><label for="wages">Total W-2 wages</label>
              <small id="wages-hint">Add Box 1 from each W-2, including your spouse’s on a joint return.</small>
              <div class="money"><span aria-hidden="true">$</span><input type="text" id="wages" name="wages" inputmode="decimal" maxlength="11" autocomplete="off" spellcheck="false" placeholder="0.00" aria-describedby="wages-hint" required></div>
            </div>
            <div class="field"><label for="withholding">Federal income tax withheld</label>
              <small id="withholding-hint">Add Box 2 from those same forms. Enter 0 if the total is zero.</small>
              <div class="money"><span aria-hidden="true">$</span><input type="text" id="withholding" name="withholding" inputmode="decimal" maxlength="11" autocomplete="off" spellcheck="false" placeholder="0.00" aria-describedby="withholding-hint" required></div>
            </div>
            <label class="choice"><input type="checkbox" name="scope" required${tick(estimateInput.scope)}><span>I’m using the base standard deduction, and W-2 wages were my only income.</span></label>
            <p class="field-help">Use free filing help if you or a spouse on a joint return can be claimed as a dependent, are 65 or older, or are blind. Get help if you itemize, file separately from a spouse who itemizes, or claim other deductions such as qualified tips or overtime.</p>
            <p id="estimate-error" class="error" role="alert"></p>
            <div class="actions"><button class="button primary" type="submit">Calculate estimate <span aria-hidden="true">→</span></button><button class="button plain" type="button" data-action="sample"${result && !result.example ? ' hidden' : ''}>View example</button></div>
          </form>` : `
          <p class="notice">To estimate your own wages, set a filing status and select employer wages as your only income on the filing profile. For other income, review the free filing options.</p>
          <div class="actions">${buttonLink('#profile', 'Review profile')}<button class="button plain" type="button" data-action="sample">View example</button></div>`}
      </section>
      <aside class="panel side-card estimate-scope">
        ${symbol('≋')}
        <h2>What this shows</h2>
        <p>Regular federal income tax before credits. Credits and your total payments help determine an actual refund or balance due.</p>
        <p>Filing uses IRS tax tables where required. This estimate uses brackets for planning and excludes state tax and additional federal taxes.</p>
        ${href(RATES_SOURCE, '2026 IRS rates and deductions')}
        ${buttonLink('#credits', 'Check tax credits', 'plain')}
      </aside>
    </div>
    <div id="estimate-output" aria-live="polite">${estimateOutput()}</div>`;
}

function estimateOutput() {
  if (!result) return '';
  const { calculation, example, status } = result;
  return `<section class="panel form-panel result-panel" aria-labelledby="result-heading">
    <div class="panel-heading"><h2 id="result-heading">${example ? 'Example wage estimate' : 'Your wage estimate'}</h2><span class="pill">${FILING_STATUSES[status].name}</span></div>
    <p class="metric-label">Estimated federal income tax before credits</p>
    <p class="metric">${dollars(calculation.tax)}</p>
    <dl class="amounts">
      <div><dt>W-2 wages</dt><dd>${dollars(calculation.wages)}</dd></div>
      <div><dt>Base standard deduction</dt><dd>${dollars(calculation.standardDeduction)}</dd></div>
      <div><dt>Estimated taxable income</dt><dd>${dollars(calculation.taxableIncome)}</dd></div>
      <div><dt>Federal income tax withheld</dt><dd>${dollars(calculation.withholding)}</dd></div>
    </dl>
    <details><summary>Show the bracket calculation</summary>
      <ul class="bands">${calculation.bands.map(({ rate, amount }) => `<li>${rate}% of ${dollars(amount)} in this bracket</li>`).join('') || '<li>No wages remain taxable after the base standard deduction.</li>'}</ul>
    </details>
    <div class="actions">${buttonLink('#credits', 'Review tax credits')}${buttonLink('#filing', 'See free filing options', 'plain')}</div>
  </section>`;
}

function credits() {
  const realEstimate = result && !result.example;
  const screen = realEstimate && draft.children !== '' ? screenEitc(draft.status, result.calculation.wages, Number(draft.children)) : null;
  const screenCopy = screen ?
    (screen.withinRange
      ? `Your W-2 wages fall within the 2026 income range for the filing status and qualifying child count you entered. Check the IRS rules before claiming.`
      : `Your W-2 wages fall outside the wage-only screen for the filing status and qualifying child count you entered. The IRS rules cover other types of earned income and special cases.`) :
    'If you worked and earned a low or moderate income, check the IRS eligibility rules, even if you don’t have children.';
  return heading('Check tax credits', 'Credits can reduce your tax. Some can increase your refund even if you owe no income tax.') + `
    <div class="credit-grid">
      <section class="panel side-card help-card">${symbol('◇')}<h2>Earned Income Tax Credit</h2><p>${screenCopy}</p>
        ${screen ? `<p>Income must be at least $1 and below ${dollars(screen.limit)} for this selection. Other requirements apply.</p>` : ''}
        ${href(EITC_SOURCE, 'Check EITC eligibility')}${href(EITC_TABLE, 'See 2026 income limits')}
      </section>
      <section class="panel side-card">${symbol('◎')}<h2>Children and dependents</h2><p>Explore credits for qualifying children, other dependents, and care you paid for while working or looking for work.</p>${href(guide.families, 'Review family credits')}</section>
      <section class="panel side-card">${symbol('▤')}<h2>College expenses</h2><p>See which higher education costs may qualify for the American Opportunity or Lifetime Learning credits.</p>${href(guide.families, 'Review education credits')}</section>
      <section class="panel side-card">${symbol('＋')}<h2>Marketplace coverage</h2><p>If you bought coverage through a Marketplace, use your Form 1095-A to review the Premium Tax Credit rules.</p>${href(guide.marketplace, 'Find your Marketplace statement')}</section>
    </div>
    <div class="actions page-actions">${buttonLink('#filing', 'Find a free way to file')}${href(guide.credits, 'All IRS credits and deductions')}</div>`;
}

const filingPaths = [
  ['volunteer', 'Volunteer tax help', 'Work with a person', 'IRS-certified volunteers help eligible people prepare basic returns. Check appointment availability and what your location covers.', guide.volunteer, 'Find VITA or TCE help'],
  ['freefile', 'IRS Free File', 'Guided online software', 'IRS partners offer free guided federal filing for eligible taxpayers with adjusted gross income of $95,000 or less. Check each offer’s eligibility and state filing fees.', guide.freeFile, 'View IRS offers'],
  ['fillable', 'Free File Fillable Forms', 'Fill out federal forms yourself', 'Use IRS online federal forms at any income level if you’re comfortable preparing your own return. Check availability and supported forms.', guide.freeFile, 'Open the IRS Free File page'],
];

function filing() {
  return heading('Find a free way to file', 'Choose a filing option. You’ll complete and submit your return outside Tax Commons.') + `
    <div class="notice filing-notice"><strong>2026 federal filing deadline</strong><span>April 15, 2027 for most filers.</span>${href(IRS + '/filing/individuals/how-to-file', 'Check IRS deadlines')}</div>
    <div class="filing-grid">
      ${filingPaths.map(([key, name, type, details, url, label]) => `
        <section class="panel side-card filing-card ${draft.choice === key ? 'chosen' : ''}">
          <p class="kicker">${type}</p><h2>${name}</h2><p>${details}</p>
          ${href(url, label)}
          <label class="choice"><input type="radio" name="filing-choice" value="${key}"${tick(draft.choice === key)}><span>Choose this option</span></label>
        </section>`).join('')}
    </div>
    <p class="page-actions">${href(guide.forms, 'Get federal forms for paper filing')} · ${href(guide.options, 'See all IRS free filing options')}</p>`;
}

function taxReturn() {
  return heading('Prepare your 2025 federal return', 'For W-2 households using the standard deduction. Calculate family credits and download editable IRS forms.') +
    '<div id="return-workspace"></div>';
}

function privacy() {
  return heading('Privacy &amp; data', 'Tax Commons runs its tools inside your browser.') + `
    <section class="panel form-panel privacy-panel">
      <h2>What the app keeps</h2>
      <p>Wages, withholding, child details, and tax calculations live in this tab until you reload, close it, or clear your workspace. Downloaded forms stay wherever you save them. Tax Commons does not collect tax IDs, names, bank details, or files.</p>
      <label class="choice"><input type="checkbox" id="local-save"${tick(localSave)}><span><strong>Remember my checklist and profile on this device</strong><small>Saves your filing status, situation choices, checklist marks, and preferred filing option. Leave off on shared devices.</small></span></label>
      <p>IRS and filing-provider links open sites with their own privacy practices. You enter any personal information with your chosen filing provider.</p>
      <div class="actions"><button class="button danger" type="button" data-action="clear">Clear workspace</button><a class="button plain" href="tax-commons-source.zip" download>Download source code ↓</a></div>
    </section>`;
}

const views = { overview, return: taxReturn, profile, documents, estimate, credits, filing, privacy };

function render(focus = false) {
  const hash = location.hash.slice(1);
  const page = Object.hasOwn(views, hash) ? hash : 'overview';
  const title = pages.find(([key]) => key === page)?.[1] ?? 'Privacy & data';
  document.title = `${title} · Tax Commons`;
  document.querySelector('#location').textContent = title;
  const yearPill = document.querySelector('.year-pill');
  yearPill.href = page === 'return' ? guide.forms : IRS + '/individual-tax-filing';
  yearPill.lastChild.textContent = ` Tax year ${page === 'return' ? RETURN_YEAR : TAX_YEAR}`;
  nav.innerHTML = pages.map(([key, label, icon]) => `<a class="nav-item" href="#${key}"${key === page ? ' aria-current="page"' : ''}><span class="nav-icon" aria-hidden="true">${icon}</span>${label}</a>`).join('');
  main.innerHTML = views[page]() + '<p id="storage-message" class="error status-message" role="status"></p>';
  if (page === 'return') mountReturnWorkspace(document.querySelector('#return-workspace'));
  if (page === 'estimate' && document.querySelector('#wages')) {
    document.querySelector('#wages').value = estimateInput.wages;
    document.querySelector('#withholding').value = estimateInput.withholding;
  }
  showStorageMessage();
  if (focus) {
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  }
}

document.querySelector('.skip').addEventListener('click', event => {
  event.preventDefault();
  main.focus();
});
window.addEventListener('hashchange', () => render(true));

main.addEventListener('submit', event => {
  event.preventDefault();
  const values = new FormData(event.target);
  if (event.target.id === 'profile-form') {
    const status = values.get('status');
    const selected = values.getAll('situation');
    if (status !== draft.status || selected.join() !== draft.situations.join()) {
      estimateInput.scope = false;
      result = null;
    }
    draft.status = status;
    draft.situations = selected;
    draft.children = values.get('children');
    remember();
    location.hash = 'documents';
    return;
  }
  if (event.target.id !== 'estimate-form') return;
  const wages = parseMoney(values.get('wages'));
  const withholding = parseMoney(values.get('withholding'));
  if (wages === null || withholding === null) {
    document.querySelector('#estimate-error').textContent = 'Enter each amount in dollars, with up to two decimal places. Example: 38500.75.';
    document.querySelector(wages === null ? '#wages' : '#withholding').focus();
    return;
  }
  document.querySelector('#estimate-error').textContent = '';
  result = { calculation: estimateWages(draft.status, wages, withholding), status: draft.status, example: false };
  document.querySelector('[data-action="sample"]').hidden = true;
  showEstimate();
});

function showEstimate() {
  const output = document.querySelector('#estimate-output');
  output.innerHTML = estimateOutput();
  const title = output.querySelector('h2');
  title.tabIndex = -1;
  title.focus();
}

main.addEventListener('input', ({ target }) => {
  if (target.form?.id !== 'estimate-form') return;
  estimateInput[target.name] = target.type === 'checkbox' ? target.checked : target.value;
  document.querySelector('#estimate-error').textContent = '';
  if (result) {
    result = null;
    document.querySelector('#estimate-output').replaceChildren();
    document.querySelector('[data-action="sample"]').hidden = false;
  }
});

main.addEventListener('change', ({ target }) => {
  if (target.dataset.document) {
    const key = target.dataset.document;
    draft.checked = target.checked ? [...new Set([...draft.checked, key])] : draft.checked.filter(id => id !== key);
    document.querySelector('#documents-count').textContent = `${countChecked()} of ${activeDocuments().length} gathered`;
    remember();
  }
  if (target.name === 'filing-choice') {
    draft.choice = target.value;
    main.querySelectorAll('.filing-card').forEach(card => card.classList.toggle('chosen', card.contains(target)));
    remember();
  }
  if (target.id === 'local-save') {
    if (target.checked) {
      localSave = true;
      remember();
      if (storageMessage) {
        localSave = false;
        target.checked = false;
      }
    } else {
      try {
        localStorage.removeItem(storageKey);
        localSave = false;
        storageMessage = '';
      } catch {
        target.checked = true;
        storageMessage = 'Your browser could not remove saved progress. You can clear this site’s data in browser settings.';
      }
      showStorageMessage();
    }
  }
});

main.addEventListener('click', ({ target }) => {
  const action = target.closest('[data-action]')?.dataset.action;
  if (action === 'sample') {
    result = { calculation: estimateWages('single', 3_840_000, 290_000), status: 'single', example: true };
    showEstimate();
  }
  if (action === 'clear' && window.confirm('Clear this workspace, including any progress saved on this device?')) {
    try {
      localStorage.removeItem(storageKey);
      storageMessage = 'Workspace cleared.';
    } catch {
      storageMessage = 'This tab was cleared. To remove any saved progress, clear this site’s data in browser settings.';
    }
    localSave = false;
    draft = defaults();
    resetReturnWorkspace();
    estimateInput = { wages: '', withholding: '', scope: false };
    result = null;
    render();
    document.querySelector('[data-action="clear"]').focus();
  }
});

render();
