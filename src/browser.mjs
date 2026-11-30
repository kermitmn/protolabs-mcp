// One Chrome window shared by every MCP request. Its profile folder keeps the
// protolabs.com sign-in between runs, so the person logs in once, by hand.
import { chromium } from 'playwright-core';
import { resolve } from 'node:path';
import { redactUrl } from './guards.mjs';

const PROFILE_DIR = resolve(process.env.PROTOLABS_PROFILE_DIR ?? '.browser-profile');
const HEADLESS = process.env.PROTOLABS_HEADLESS === '1';
// The logged-in app; when signed out it redirects to identity.protolabs.com.
export const START_URL = process.env.PROTOLABS_START_URL ?? 'https://buildit.protolabs.com/';

let contextPromise = null;

async function getContext() {
  if (!contextPromise) {
    contextPromise = chromium
      .launchPersistentContext(PROFILE_DIR, {
        channel: 'chrome', // the installed Google Chrome, so no browser download is needed
        headless: HEADLESS,
        viewport: null,
        acceptDownloads: false,
      })
      .then((ctx) => {
        ctx.on('close', () => {
          contextPromise = null; // the person closed the window: relaunch on the next call
        });
        return ctx;
      })
      .catch((err) => {
        contextPromise = null;
        if (/ProcessSingleton|already in use|profile.*(lock|in use)|SingletonLock/i.test(err.message)) {
          throw new Error(
            'The Protolabs browser profile is already open in another protolabs-mcp process (e.g. `npm start` for Claude Code ' +
              'while Claude Desktop is also running it). Stop the other one, or close its Chrome window, and try again.',
          );
        }
        throw err;
      });
  }
  return contextPromise;
}

// The page tools act on: the most recently opened tab that is still open.
export async function getPage() {
  const ctx = await getContext();
  const pages = ctx.pages().filter((p) => !p.isClosed());
  const page = pages.at(-1) ?? (await ctx.newPage());
  await page.bringToFront().catch(() => {});
  return page;
}

export async function closeBrowser() {
  if (contextPromise) {
    const ctx = await contextPromise.catch(() => null);
    contextPromise = null;
    await ctx?.close().catch(() => {});
  }
}

// Tags visible interactive elements with data-mcp-ref and returns a compact list, so Claude
// can refer to them by number in click / fill / upload. Refs are reissued on every snapshot.
export async function snapshot(page, opts) {
  // A click can start a redirect; if the page is mid-navigation, wait and read once more.
  try {
    return await readSnapshot(page, opts);
  } catch {
    await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1000);
    return readSnapshot(page, opts);
  }
}

async function readSnapshot(page, { maxText = 6000 } = {}) {
  await page.waitForSelector('body', { state: 'attached', timeout: 10000 });
  const data = await page.evaluate((maxText) => {
    document.querySelectorAll('[data-mcp-ref]').forEach((el) => {
      el.removeAttribute('data-mcp-ref');
      el.removeAttribute('data-mcp-label');
    });
    const sel =
      'a[href], button, input, select, textarea, [role=button], [role=link], [role=tab], [role=checkbox], [role=radio], [role=option], [role=menuitem], [role=combobox], [contenteditable=true]';
    const visible = (el) => {
      if (el.type === 'file') return true; // file inputs are often hidden behind a styled button
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
    };
    const human = (k) => k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_.]+/g, ' ').toLowerCase().trim();
    const own = (el) =>
      (
        el.getAttribute('aria-label') ||
        (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.innerText) ||
        el.closest('label')?.innerText ||
        el.innerText ||
        el.value ||
        el.getAttribute('placeholder') ||
        el.getAttribute('title') ||
        el.querySelector('img[alt]')?.getAttribute('alt') ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim();
    // Icon-only buttons have no text; describe them from the app's t-sel hooks or icon class
    // so Claude can tell e.g. a quantity "+" from a delete icon. Truly unknown ones say so.
    const labelOf = (el) => {
      const base = own(el) || (el.getAttribute('t-sel') && `(${human(el.getAttribute('t-sel'))})`) || el.getAttribute('name') || '';
      if (base) return base.slice(0, 80);
      const icon = [...(el.querySelector('.icon')?.classList ?? [])].filter((c) => c !== 'icon' && !/^icon--/.test(c)).join(' ');
      const ctx = el.parentElement?.closest('[t-sel]')?.getAttribute('t-sel');
      if (icon || ctx) return `(icon${icon ? ` ${human(icon)}` : ''}${ctx ? ` in ${human(ctx)}` : ''})`.slice(0, 80);
      return '(unlabeled)';
    };
    const items = [];
    let n = 0;
    for (const el of document.querySelectorAll(sel)) {
      if (!visible(el) || el.disabled) continue;
      const ref = String(++n);
      el.setAttribute('data-mcp-ref', ref);
      const label = labelOf(el);
      el.setAttribute('data-mcp-label', label);
      const tag = el.tagName.toLowerCase();
      const kind = el.getAttribute('role') || (tag === 'input' ? `input:${el.type || 'text'}` : tag);
      const isPw = el.type === 'password';
      const value = isPw ? '' : tag === 'select' ? el.selectedOptions?.[0]?.text : el.value;
      items.push(`[${ref}] ${kind} "${label}"${value && tag !== 'button' ? ` = "${String(value).slice(0, 40)}"` : ''}`);
      if (n >= 250) break;
    }
    const text = (document.querySelector('main') || document.body).innerText.replace(/\n{3,}/g, '\n\n').trim();
    return {
      title: document.title,
      url: location.href,
      items,
      text: text.length > maxText ? `${text.slice(0, maxText)}\n…(truncated, ${text.length} chars total)` : text,
    };
  }, maxText);
  return `Page: ${data.title}\nURL: ${redactUrl(data.url)}\n\n## Page text\n${data.text}\n\n## Interactive elements (use the number as \`ref\`)\n${data.items.join('\n')}`;
}

export function byRef(page, ref) {
  return page.locator(`[data-mcp-ref="${String(ref).replace(/[^0-9]/g, '')}"]`).first();
}

// Facts about an element that the guards need, read before acting on it.
export async function describeRef(page, ref) {
  const loc = byRef(page, ref);
  if ((await loc.count()) === 0) return null;
  return loc.evaluate((el) => ({
    tag: el.tagName.toLowerCase(),
    type: el.getAttribute('type') || '',
    name: el.getAttribute('name') || '',
    id: el.id || '',
    autocomplete: el.getAttribute('autocomplete') || '',
    tsel: el.getAttribute('t-sel') || '',
    shown: el.getAttribute('data-mcp-label') || '', // the label read_page showed
    label: [el.getAttribute('aria-label'), el.innerText, el.value, el.getAttribute('title')]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200),
  }));
}
