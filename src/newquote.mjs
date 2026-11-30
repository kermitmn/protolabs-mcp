// Building a new quote: start it, upload CAD, read and set each part's configuration.
// Mapped from the app on 2026-11-30 (t-sel hooks):
//   New Quote dialog  createNewQuoteBtn → createNewQuoteDialog
//                     Project-<id> / Project-newProject, <svc>ServiceCardBtn, createNewQuoteDialog-actionBtn
//   Upload            input[t-sel=tasUploadHiddenFileInput] (accept list depends on service),
//                     continueWithXFilesBtn
//   Configure         quote-rail-card (one per part; click selects), selectAllBtn ("Select All"/"Unselect All"),
//                     fields t-sel="<SVC>PART_<FIELD>" e.g. 3DPPART_MATERIAL, CNCPART_COATINGAGGREGATE;
//                     each has a button that opens a popper of options [t-sel=CAT…] > .option[data-value];
//                     later fields stay disabled until earlier ones are set. Changes apply immediately.
//                     requestButton ("Request for Quote") sends the quote to Protolabs staff: never clicked here.
//                     reviewButton ("Review Quote").
import { extname } from 'node:path';
import { load, waitFor, resolveQuoteId } from './protolabs.mjs';
import { checkUploadFile } from './guards.mjs';

export const SERVICES = {
  '3dp': { btn: '3dpServiceCardBtn', name: '3D Printing' },
  cnc: { btn: 'cncServiceCardBtn', name: 'CNC Machining' },
  im: { btn: 'imServiceCardBtn', name: 'Injection Molding' },
  sm: { btn: 'smServiceCardBtn', name: 'Sheet Metal' },
};

const sel = (tsel) => `[t-sel="${tsel}"]`; // always quoted: some hooks start with a digit (3DPPART_…)
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

async function settle(page, ms = 1200) {
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(ms);
}

// Picks exactly one item whose text matches `wanted`: exact (case-insensitive) first,
// then a unique "contains" match. Ambiguity or no match is an error listing the choices.
export function pickOne(items, wanted, what) {
  const w = norm(wanted);
  const exact = items.filter((i) => norm(i.text) === w);
  if (exact.length === 1) return exact[0];
  const partial = items.filter((i) => norm(i.text).includes(w));
  if (exact.length === 0 && partial.length === 1) return partial[0];
  const list = (partial.length > 1 ? partial : items).map((i) => `"${i.text}"`).join(', ');
  throw new Error(
    partial.length > 1 || exact.length > 1
      ? `"${wanted}" matches more than one ${what}: ${list}. Use the full name.`
      : `No ${what} matches "${wanted}". Choices: ${list}`,
  );
}

// ---- start --------------------------------------------------------------------

export async function startNewQuote(page, { service, project, new_project, paths }) {
  const svc = SERVICES[service];
  if (!svc) throw new Error(`Unknown service "${service}". Use one of: ${Object.keys(SERVICES).join(', ')}.`);
  if (!project && !new_project) throw new Error('Give either `project` (an existing project name) or `new_project` (a name for a new one).');
  if (!paths?.length) throw new Error('Give the CAD file paths: Protolabs only creates the quote when files are uploaded.');
  for (const p of paths) {
    const problem = checkUploadFile(p);
    if (problem) throw new Error(problem);
  }

  await load(page, '/');
  await page.locator(sel('createNewQuoteBtn')).first().click();
  if (!(await waitFor(page, 'createNewQuoteDialog', 10000))) throw new Error('The "Start a new quote" dialog did not open.');

  // Project
  await page.locator(sel('selectProject-selectItemBtn')).first().click().catch(() => {});
  await page.waitForTimeout(400);
  if (new_project) {
    await page.locator(sel('Project-newProject')).first().click();
    await page.waitForTimeout(600);
    const input = page.locator(`${sel('createNewQuoteDialog')} input[type=text]:visible, ${sel('createNewQuoteDialog')} input:not([type]):visible`).first();
    if (!(await input.count())) throw new Error('Could not find the new project name field. Create the project in the browser, then call again with `project`.');
    await input.fill(new_project);
  } else {
    const projects = await page.evaluate(() =>
      [...document.querySelectorAll('[t-sel^="Project-"]')]
        .filter((b) => !/^Project-(newProject|selectCurrent)$/.test(b.getAttribute('t-sel')))
        .map((b) => ({ text: b.innerText.trim(), tsel: b.getAttribute('t-sel') })),
    );
    const hit = pickOne(projects, project, 'project');
    await page.locator(sel(hit.tsel)).first().click();
  }
  await page.waitForTimeout(400);

  // Service, then continue
  await page.locator(sel(svc.btn)).first().click();
  await page.waitForTimeout(400);
  await page.locator(sel('createNewQuoteDialog-actionBtn')).first().click();
  // The dialog leads to an upload page (/quotes/new/<projectId>/<SERVICE>); the quote itself
  // is created only when files are uploaded and continued.
  await page.waitForURL(/\/quotes\/new\/|\/quotes\/[0-9a-f-]{36}\/upload/i, { timeout: 30000 }).catch(() => {});
  await settle(page);
  if (!(await waitFor(page, 'tasUploadHiddenFileInput', 20000))) throw new Error(`The upload page did not appear (browser is on ${new URL(page.url()).pathname}). Check the Chrome window.`);
  const result = await uploadHere(page, paths);
  return { service: svc.name, ...result, next: 'get_part_options for each part' };
}

// ---- upload -------------------------------------------------------------------

export async function uploadCad(page, quoteId, paths) {
  for (const p of paths) {
    const problem = checkUploadFile(p);
    if (problem) throw new Error(problem);
  }
  await load(page, `/quotes/${quoteId}/upload`);
  if (!(await waitFor(page, 'tasUploadHiddenFileInput', 20000))) throw new Error('The upload page did not load.');
  return { ...(await uploadHere(page, paths)), next: 'get_part_options for each new part' };
}

// Uploads on the upload page the browser is on, continues to Configure, and returns the quote and its parts.
async function uploadHere(page, paths) {
  const input = page.locator(sel('tasUploadHiddenFileInput')).first();
  const accept = ((await input.getAttribute('accept')) || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  const bad = paths.filter((p) => accept.length && !accept.includes(extname(p).toLowerCase()));
  if (bad.length) throw new Error(`This service doesn't accept ${bad.map((p) => extname(p)).join(', ')}. Accepted: ${accept.join(' ')}`);

  await input.setInputFiles(paths);
  // The page lists the files, then "Continue with N files" moves to Configure.
  const cont = page.locator(sel('continueWithXFilesBtn')).first();
  await cont.waitFor({ state: 'visible', timeout: 30000 });
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline && !(await cont.isEnabled().catch(() => false))) await page.waitForTimeout(1000);
  await cont.click();
  await page.waitForURL(/\/quotes\/[0-9a-f-]{36}\/configure/i, { timeout: 180000 }).catch(() => {});
  await settle(page, 2000);
  const id = page.url().match(/\/quotes\/([0-9a-f-]{36})/i)?.[1] ?? null;
  if (!id) throw new Error(`Upload did not reach the Configure page (browser is on ${new URL(page.url()).pathname}). Check the Chrome window.`);
  const parts = await readRail(page);
  return {
    quote_id: id,
    number: (await page.locator(sel('quote-number')).first().innerText().catch(() => '')).replace(/^Quote\s*/, '') || null,
    uploaded: paths.length,
    parts,
  };
}

// ---- configure ------------------------------------------------------------------

async function readRail(page) {
  await waitFor(page, 'quote-rail-card', 60000);
  return page.evaluate(() =>
    [...document.querySelectorAll('[t-sel="quote-rail-card"]')].map((c) => {
      const t = (s) => c.querySelector(`[t-sel="${s}"]`)?.innerText.replace(/\s+/g, ' ').trim() || null;
      const name = t('partName');
      const rest = c.innerText.replace(/\s+/g, ' ');
      const unit = t('PARTUNITPRICE');
      return {
        name,
        part_number: t('partNumber') || t('partNumberPrefix'),
        status: /Configuration Required/i.test(rest) ? 'Configuration Required' : unit ? 'Priced' : 'Processing',
        quantity: t('quantity')?.replace(/^Quantity\s*/, '') ?? null,
        unit_price: unit,
        total: t('TOTAL'),
        dimensions: t('dimensions') || rest.match(/X: [\d.]+\s*\w+ Y: [\d.]+\s*\w+ Z: [\d.]+\s*\w+/)?.[0] || null,
      };
    }),
  );
}

// Selects exactly one part on the configure page (unselecting the rest).
async function selectPart(page, quoteId, part) {
  if (!page.url().includes(`/quotes/${quoteId}/configure`)) await load(page, `/quotes/${quoteId}/configure`);
  const parts = await readRail(page);
  if (!parts.length) throw new Error('This quote has no parts yet. Upload a CAD file first.');
  const target = part ? pickOne(parts.map((p, i) => ({ text: p.name, i })), part, 'part') : parts.length === 1 ? { text: parts[0].name, i: 0 } : null;
  if (!target) throw new Error(`This quote has ${parts.length} parts; say which one. Parts: ${parts.map((p) => p.name).join(', ')}`);

  const all = page.locator(sel('selectAllBtn')).first();
  if (/unselect/i.test((await all.innerText().catch(() => '')) || '')) {
    await all.click();
    await page.waitForTimeout(600);
  }
  await page.locator(sel('quote-rail-card')).nth(target.i).click();
  await settle(page);
  if (!(await page.locator('[t-sel$="PART_MATERIAL"]').first().count())) throw new Error(`Selected ${target.text}, but its configuration fields did not appear.`);
  return target.text;
}

// Reads the configuration fields for the selected part: label, current value,
// whether it is enabled yet, and the options it offers.
async function readFields(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('[t-sel]')]
      .filter((f) => /^[A-Z0-9]+PART_[A-Z0-9_]+$/.test(f.getAttribute('t-sel')))
      .map((f) => {
        const btn = f.querySelector('.overflow__button button');
        const current = btn?.innerText.replace(/\s+/g, ' ').trim() || null;
        return {
          field: f.querySelector('label')?.innerText.replace(/\s+/g, ' ').trim() || f.getAttribute('t-sel').split('_').slice(1).join(' '),
          key: f.getAttribute('t-sel'),
          current: current && current !== '—' && !/^make a selection$/i.test(current) ? current : null,
          enabled: !!btn && !btn.disabled,
          options: [...f.querySelectorAll('.option[data-value]')].map((o) => o.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean),
        };
      }),
  );
}

async function readQuantity(page) {
  const q = page.locator('input[type=number]:visible').first();
  return (await q.count()) ? Number(await q.inputValue()) : null;
}

export async function getPartOptions(page, quoteId, part) {
  const name = await selectPart(page, quoteId, part);
  return { part: name, quantity: await readQuantity(page), fields: await readFields(page) };
}

// Applies settings in the order given (Material first: it unlocks the rest).
// `settings` maps a field label (e.g. "Material", "Finish", "Coating") to an option's text.
export async function configurePart(page, quoteId, part, settings = {}, quantity) {
  const name = await selectPart(page, quoteId, part);
  const applied = [];
  for (const [fieldName, value] of Object.entries(settings)) {
    const fields = await readFields(page);
    const field = pickOne(fields.map((f) => ({ ...f, text: f.field })), fieldName, 'field');
    if (!field.enabled) throw new Error(`"${field.field}" is not available yet${applied.length ? '' : '. Set Material first'}. Applied so far: ${JSON.stringify(applied)}`);
    const option = pickOne(field.options.map((o) => ({ text: o })), value, `${field.field} option`);
    const root = page.locator(sel(field.key)).first();
    await root.locator('.overflow__button button').first().click();
    const opt = root.locator('.option[data-value]').filter({ hasText: option.text }).first();
    await opt.waitFor({ state: 'visible', timeout: 5000 });
    // Several options can share a prefix ("Black Dye" / "Black Dye (max…)"): click the exact one.
    const exact = root.locator('.option[data-value]');
    const n = await exact.count();
    let clicked = false;
    for (let i = 0; i < n; i++) {
      if (norm(await exact.nth(i).innerText()) === norm(option.text)) {
        await exact.nth(i).click();
        clicked = true;
        break;
      }
    }
    if (!clicked) await opt.click();
    await settle(page);
    applied.push({ field: field.field, value: option.text });
  }
  if (quantity != null) {
    const q = page.locator('input[type=number]:visible').first();
    if (!(await q.count())) throw new Error('Could not find the quantity field.');
    await q.fill(String(quantity));
    await q.press('Tab');
    await settle(page, 2000);
    applied.push({ field: 'Quantity', value: quantity });
  }
  const parts = await readRail(page);
  return {
    part: name,
    applied,
    now: { quantity: await readQuantity(page), fields: (await readFields(page)).map(({ field, current, enabled }) => ({ field, current, enabled })) },
    status: parts.find((p) => p.name === name)?.status ?? null,
    next: 'Configure any other parts, then get_quote for pricing and get_dfm_feedback for manufacturability.',
  };
}

export { resolveQuoteId };
