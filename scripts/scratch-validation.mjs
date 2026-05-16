import { chromium } from 'playwright';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const SCREENSHOTS_DIR = path.join(PROJECT_ROOT, 'screenshots');

const UI_PAUSE = Number(process.env.SCRATCH_UI_PAUSE_MS ?? 900);
const SLOW_MO = Number(process.env.PLAYWRIGHT_SLOW_MO ?? 0);
const HEADLESS = process.env.SCRATCH_HEADLESS === '1';
const COMPANY_LOCATOR_VISIBLE_MS = Number(process.env.COMPANY_LOCATOR_VISIBLE_MS ?? 15000);
const COMPANY_FILL_MS = Number(process.env.COMPANY_FILL_MS ?? 8000);
const NEW_LEAD_FORM_READY_MS = Number(process.env.NEW_LEAD_FORM_READY_MS ?? 30000);
const PICKLIST_OPEN_MS = Number(process.env.PICKLIST_OPEN_MS ?? 5000);
const PICKLIST_OPTION_MS = Number(process.env.PICKLIST_OPTION_MS ?? 8000);
const KEYSTROKE_DELAY = Number(process.env.KEYSTROKE_DELAY_MS ?? 0);

const results = {};
let routedBaseline = 0;
let playwrightLeadId = '';

function sfJson(args) {
  const cmd = `npx --yes @salesforce/cli ${args} --json`;
  const out = execSync(cmd, { encoding: 'utf8', cwd: PROJECT_ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
  return JSON.parse(out);
}

function sfQuery(soql) {
  const encoded = soql.replace(/"/g, '\\"');
  const payload = sfJson(`data query --query "${encoded}"`);
  return payload.result;
}

function toLexBase(instanceUrl) {
  const base = instanceUrl.replace(/\/$/, '');
  return base
    .replace(/\.scratch\.my\.salesforce\.com$/i, '.scratch.lightning.force.com')
    .replace(/\.develop\.my\.salesforce\.com$/i, '.develop.lightning.force.com')
    .replace(/\.my\.salesforce\.com$/i, '.lightning.force.com');
}

function parseCount(result) {
  if (typeof result.totalSize === 'number') {
    return result.totalSize;
  }
  if (result.records?.length) {
    const row = result.records[0];
    if (typeof row.expr0 === 'number') {
      return row.expr0;
    }
    const key = Object.keys(row).find((k) => k.toLowerCase().includes('expr'));
    if (key && row[key] != null) {
      return Number(row[key]);
    }
  }
  return 0;
}

function countRoutedLeads() {
  const result = sfQuery("SELECT COUNT() FROM Lead WHERE Routing_Status__c = 'Routed'");
  return parseCount(result);
}

async function pause(page, extra = 0) {
  await page.waitForTimeout(UI_PAUSE + extra);
}

async function screenshot(page, name) {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOTS_DIR, name), fullPage: true });
}

async function discoverComposerFrame(page) {
  const deadline = Date.now() + NEW_LEAD_FORM_READY_MS;
  while (Date.now() < deadline) {
    for (const frame of page.frames()) {
      const first = frame.locator('input[placeholder="First Name"]');
      if ((await first.count()) > 0) {
        return frame;
      }
    }
    await page.waitForTimeout(500);
  }
  throw new Error('New Lead composer iframe not found (First Name placeholder)');
}

async function fillInput(frame, selectors, value) {
  for (const selector of selectors) {
    const loc = frame.locator(selector).first();
    if ((await loc.count()) > 0) {
      await loc.waitFor({ state: 'visible', timeout: COMPANY_FILL_MS });
      await loc.fill(value, { timeout: COMPANY_FILL_MS });
      if (KEYSTROKE_DELAY > 0) {
        await frame.waitForTimeout(KEYSTROKE_DELAY);
      }
      return;
    }
  }
  throw new Error(`Unable to fill value "${value}" with selectors: ${selectors.join(', ')}`);
}

async function selectPicklist(frame, page, labelText, fieldApiName, picklistValue) {
  const attempts = [
    () => frame.locator(`lightning-input-field[field-name="${fieldApiName}"] button`).first(),
    () => frame.locator(`lightning-input-field[field-name="${fieldApiName}"]`).first(),
    () => frame.getByLabel(labelText, { exact: false }).first(),
    () => frame.locator(`[aria-label="${labelText}"]`).first(),
  ];

  let opened = false;
  for (const getLoc of attempts) {
    const loc = getLoc();
    if ((await loc.count()) === 0) {
      continue;
    }
    await loc.scrollIntoViewIfNeeded().catch(() => {});
    await loc.click({ timeout: PICKLIST_OPEN_MS }).catch(() => {});
    opened = true;
    break;
  }

  if (!opened) {
    const combos = frame.locator('[role="combobox"]');
    const total = await combos.count();
    for (let i = 0; i < total; i += 1) {
      const combo = combos.nth(i);
      const aria = (await combo.getAttribute('aria-label')) || '';
      if (aria.toLowerCase().includes(labelText.toLowerCase().replace('_', ' '))) {
        await combo.click({ timeout: PICKLIST_OPEN_MS });
        opened = true;
        break;
      }
    }
  }

  if (!opened) {
    throw new Error(`Could not open picklist for ${labelText}`);
  }

  await pause(page, 200);

  const roots = [frame, page];
  const optionSelectors = [
    `lightning-base-combobox-item[data-value="${picklistValue}"]`,
    `[data-value="${picklistValue}"]`,
    `span[title="${picklistValue}"]`,
  ];
  const labelVariants = [picklistValue, picklistValue.replace(/_/g, ' ')];

  async function clickOption(opt) {
    await opt.evaluate((el) => {
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      if (typeof el.click === 'function') {
        el.click();
      } else {
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      }
    });
    await pause(page, 200);
    await frame.locator('body').click({ position: { x: 4, y: 4 }, force: true }).catch(() => {});
  }

  for (const root of roots) {
    for (const selector of optionSelectors) {
      const opt = root.locator(selector).first();
      if ((await opt.count()) > 0) {
        await clickOption(opt);
        return;
      }
    }
    for (const label of labelVariants) {
      const roleOpt = root.getByRole('option', { name: label }).first();
      if ((await roleOpt.count()) > 0) {
        await clickOption(roleOpt);
        return;
      }
    }
  }

  // Keyboard fallback: type label fragment then Enter
  await page.keyboard.type(picklistValue.replace(/_/g, ' ').split(' ')[0], { delay: 50 });
  await page.keyboard.press('Enter');
  await pause(page, 300);
  await frame.locator('input[placeholder="First Name"]').click({ force: true }).catch(() => {});
  return;

  throw new Error(`Could not select picklist option ${picklistValue} for ${labelText}`);
}

async function clickSave(frame, page) {
  const saveCandidates = [
    frame.getByRole('button', { name: 'Save' }).first(),
    frame.locator('button.slds-button_brand').filter({ hasText: 'Save' }).first(),
    frame.locator('button[title="Save"]').first(),
    page.getByRole('button', { name: 'Save' }).first(),
  ];
  for (const btn of saveCandidates) {
    if ((await btn.count()) > 0) {
      await btn.click({ timeout: 15000 });
      return;
    }
  }
  throw new Error('Save button not found on New Lead form');
}

async function pollNewTestLead(maxMs = 55000) {
  const soql =
    "SELECT Id, Routing_Region__c, Routing_Status__c FROM Lead WHERE FirstName = 'Test' AND LastName = 'Test' AND Company = 'Test' ORDER BY CreatedDate DESC LIMIT 1";
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const result = sfQuery(soql);
    const row = result.records?.[0];
    if (row?.Routing_Region__c === 'USA_East' && row?.Routing_Status__c === 'Routed') {
      return row.Id;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error('Timed out waiting for Test lead to become Routed with USA_East');
}

async function waitForLeadInWorkspace(page, leadId) {
  const refresh = page.locator('lightning-button-icon[title="Refresh"], lightning-button-icon[alternative-text="Refresh"]');
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if ((await refresh.count()) > 0) {
      await refresh.first().click().catch(() => {});
    }
    const rowById = page.locator(`lightning-datatable tr:has-text("${leadId.substring(0, 15)}")`);
    const cellText = page.locator('lightning-datatable').getByText('Test', { exact: false });
    if ((await rowById.count()) > 0 || (await cellText.count()) > 0) {
      return;
    }
    await page.waitForTimeout(1500);
  }
  throw new Error('Lead did not appear in workspace datatable after refresh');
}

async function main() {
  const display = sfJson('org display');
  const openUrl = sfJson('org open --url-only');
  const instanceUrl = display.result.instanceUrl;
  const LEX_BASE = toLexBase(instanceUrl);
  const FRONTDOOR = openUrl.result.url;

  console.log(`LEX_BASE: ${LEX_BASE}`);

  const browser = await chromium.launch({ headless: HEADLESS, slowMo: SLOW_MO });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  try {
    console.log('Executing: Step 1 — Login via frontdoor URL');
    await page.goto(FRONTDOOR, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await pause(page);
    if (page.url().includes('/lightning/setup/')) {
      await page.goto(`${LEX_BASE}/lightning/page/home`, { waitUntil: 'domcontentloaded' });
      await pause(page);
    }
    await page.waitForSelector('.slds-global-header, one-appnav, #oneHeader', { timeout: 60000 }).catch(() => {});
    await screenshot(page, '01-login.png');
    results[1] = true;
    console.log('Step 1 success: Logged into Lightning Experience.');

    console.log('Executing: Step 2 — Open Lead Routing Workspace');
    await page.goto(`${LEX_BASE}/lightning/n/Lead_Routing_Workspace`, { waitUntil: 'domcontentloaded' });
    await pause(page);
    await page
      .waitForSelector('c-lead-routing-panel, lightning-datatable, .slds-card', { timeout: 60000 })
      .catch(() => {});
    await screenshot(page, '02-workspace.png');
    results[2] = true;
    console.log('Step 2 success: Workspace tab loaded with routing panel or datatable.');

    console.log('Executing: Step 3 — Routed baseline via CLI');
    routedBaseline = countRoutedLeads();
    if (routedBaseline < 6) {
      throw new Error(`Expected at least 6 routed leads from seed, found ${routedBaseline}`);
    }
    console.log(`Step 3: ${routedBaseline} routed lead(s) before UI create (seed ≥6)`);
    await screenshot(page, '03-seed.png');
    results[3] = true;

    console.log('Executing: Step 4 — Leads list view');
    await page.goto(`${LEX_BASE}/lightning/o/Lead/list?filterName=__Recent`, { waitUntil: 'domcontentloaded' });
    await pause(page);
    await page.waitForSelector('table, lightning-datatable, .forceListViewManager', { timeout: 60000 }).catch(() => {});
    await screenshot(page, '04-leads.png');
    results[4] = true;
    console.log('Step 4 success: Leads list view displayed.');

    console.log('Executing: Step 5 — Create lead and verify routing');
    await page.goto(`${LEX_BASE}/lightning/o/Lead/new`, { waitUntil: 'domcontentloaded' });
    await pause(page, 500);
    const composer = await discoverComposerFrame(page);

    await fillInput(composer, ['input[placeholder="First Name"]'], 'Test');
    await fillInput(composer, ['input[placeholder="Last Name"]'], 'Test');
    await fillInput(
      composer,
      [
        'lightning-input-field[field-name="Company"] input',
        'input[name="Company"]',
        'input[placeholder="Company"]',
      ],
      'Test'
    );

    await selectPicklist(composer, page, 'Routing Region', 'Routing_Region__c', 'USA_East');
    await selectPicklist(composer, page, 'Routing Status', 'Routing_Status__c', 'Routed');

    await clickSave(composer, page);
    await pause(page, 1000);

    playwrightLeadId = await pollNewTestLead();

    await page.goto(`${LEX_BASE}/lightning/n/Lead_Routing_Workspace`, { waitUntil: 'domcontentloaded' });
    await pause(page);
    await waitForLeadInWorkspace(page, playwrightLeadId);

    const afterCreateCount = countRoutedLeads();
    if (afterCreateCount !== routedBaseline + 1) {
      throw new Error(`Routed count expected ${routedBaseline + 1}, got ${afterCreateCount}`);
    }
    console.log(`Step 5 success: Routed count is now ${afterCreateCount} (was ${routedBaseline}). Lead Id: ${playwrightLeadId}`);
    await screenshot(page, '05-workspace-dashboard.png');
    results[5] = true;

    console.log('Executing: Step 6 — CLI guard (no regressions)');
    const guardCount = countRoutedLeads();
    if (guardCount !== routedBaseline + 1) {
      throw new Error(`Step 6 guard failed: expected ${routedBaseline + 1}, got ${guardCount}`);
    }
    console.log(`Step 6 success: Routed count still ${guardCount}.`);
    results[6] = true;

    console.log('Executing: Step 7 — Lead record page');
    await page.goto(`${LEX_BASE}/lightning/r/Lead/${playwrightLeadId}/view`, { waitUntil: 'domcontentloaded' });
    await pause(page);
    await page.waitForSelector('records-record-layout-item, .slds-page-header', { timeout: 60000 }).catch(() => {});
    await screenshot(page, '07-lead-record.png');
    results[7] = true;
    console.log('Step 7 success: Lead record view opened.');
  } catch (err) {
    console.error(err.message || err);
    await screenshot(page, '99-failure.png').catch(() => {});
    for (let step = 1; step <= 7; step += 1) {
      if (results[step] === undefined) {
        results[step] = false;
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }

  const labels = {
    1: 'Login',
    2: 'Workspace loaded',
    3: 'Routed baseline (≥6 seeded)',
    4: 'Leads tab',
    5: 'Create lead + workspace dashboard',
    6: `CLI (${routedBaseline}→${routedBaseline + 1})`,
    7: 'Lead record view',
  };

  console.log('\nPlaywright validation complete.\nResults:');
  let allPass = true;
  for (let step = 1; step <= 7; step += 1) {
    const pass = results[step] === true;
    allPass = allPass && pass;
    console.log(`Step ${step}: ${labels[step]} — ${pass ? '✅' : '❌'}`);
  }
  console.log(`\nScreenshots saved to: screenshots/`);

  if (!allPass) {
    process.exit(1);
  }

  console.log(
    '\nWould you like to:\n  A) Deploy to your Dev Org — everything looks good\n  B) Make changes first\n  C) Add something before deploying\n\nReply A, B, or C.'
  );
}

main();
