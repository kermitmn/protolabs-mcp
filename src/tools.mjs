// MCP tools that drive the logged-in protolabs.com site in a real Chrome window.
// Deliberately absent: any tool that places, submits or pays for an order.
import { z } from 'zod';
import { registerTaskTools } from './task-tools.mjs';
import { getPage, closeBrowser, snapshot, byRef, describeRef, START_URL } from './browser.mjs';

const APP_HOST = new URL(START_URL).hostname; // redirects to the sign-in page when signed out
import { redactUrl, isAllowedUrl, isSignInUrl, isOrderCommitLabel, isDestructiveLabel, isSensitiveField, checkUploadFile, ALLOWED_HOSTS } from './guards.mjs';

const SIGNING_IN = 'The browser is on the Protolabs sign-in page. The person signs in there themselves; wait for them, then call session_status.';

const text = (t) => ({ content: [{ type: 'text', text: t }] });
const fail = (t) => ({ content: [{ type: 'text', text: t }], isError: true });

const ref = z.number().int().min(1).describe('Element number from the latest read_page output');

async function settle(page) {
  await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(500); // let the single-page app re-render
}

// Wraps a tool so it only acts while the browser is on an allowed Protolabs page,
// and turns Playwright errors into readable tool errors.
function onProtolabs(fn) {
  return async (args) => {
    try {
      const page = await getPage();
      if (isSignInUrl(page.url())) return fail(SIGNING_IN);
      if (!isAllowedUrl(page.url())) {
        return fail(
          `The browser is on ${redactUrl(page.url()) || 'a blank page'}, which is outside ${ALLOWED_HOSTS.join(', ')}. ` +
            'Use open_page to go to a Protolabs page, or finish signing in by hand first.',
        );
      }
      return await fn(page, args);
    } catch (err) {
      return fail(`Browser error: ${err.message.split('\n')[0]}`);
    }
  };
}

async function requireRef(page, r) {
  const info = await describeRef(page, r);
  if (!info) throw new Error(`No element [${r}] on this page. Call read_page to get fresh numbers.`);
  return info;
}

export function registerTools(server) {
  registerTaskTools(server);

  server.registerTool(
    'login',
    {
      title: 'Open Protolabs sign-in',
      description:
        'Opens protolabs.com in a visible Chrome window so the person can sign in themselves. ' +
        'Never ask the person for their password; they type it into the browser window. ' +
        'Call session_status afterwards to confirm they are signed in.',
      inputSchema: {},
    },
    async () => {
      if (process.env.PROTOLABS_HEADLESS === '1') return fail('The server is running headless (PROTOLABS_HEADLESS=1), so there is no window to sign in with. Restart it without that setting.');
      try {
        const page = await getPage();
        await page.goto(START_URL, { waitUntil: 'domcontentloaded' });
        return text(
          `Opened ${redactUrl(page.url())} in the Chrome window. Ask the person to sign in there (their password stays in the browser), ` +
            'then call session_status. The sign-in is remembered for future runs.',
        );
      } catch (err) {
        return fail(`Could not open Chrome: ${err.message.split('\n')[0]}`);
      }
    },
  );

  server.registerTool(
    'session_status',
    {
      title: 'Session status',
      description: 'Reports which page the browser is on and whether it looks signed in to Protolabs.',
      inputSchema: {},
    },
    async () => {
      try {
        const page = await getPage();
        const url = page.url();
        if (isSignInUrl(url)) return text('Signed in: no. The browser is on the Protolabs sign-in page, waiting for the person to sign in.');
        if (!isAllowedUrl(url)) return text(`Browser is on ${redactUrl(url) || 'a blank page'} (not a Protolabs page; possibly still signing in).`);
        const body = await page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
        const signedIn = new URL(url).hostname === APP_HOST || /\b(sign|log)\s?out\b|my account|my orders|my quotes/i.test(body);
        const signedOut = /\b(sign|log)\s?in\b/i.test(body) && !signedIn;
        return text(
          `URL: ${redactUrl(url)}\nTitle: ${await page.title()}\nSigned in: ${signedIn ? 'looks yes' : signedOut ? 'looks no' : 'unclear'} ` +
            `(the app at ${APP_HOST} only loads when signed in; elsewhere this is a guess from the page links).`,
        );
      } catch (err) {
        return fail(`Browser error: ${err.message.split('\n')[0]}`);
      }
    },
  );

  server.registerTool(
    'open_page',
    {
      title: 'Open a Protolabs page',
      description: `Navigates the browser to a URL on ${ALLOWED_HOSTS.join(', ')} (https only) and returns the page snapshot.`,
      inputSchema: { url: z.string().url().describe('Full https URL on protolabs.com') },
    },
    async ({ url }) => {
      if (!isAllowedUrl(url)) return fail(`Refused: ${url} is not an https URL on ${ALLOWED_HOSTS.join(', ')}.`);
      if (isSignInUrl(url)) return fail('Refused: that is the sign-in page. Call login instead and let the person sign in.');
      try {
        const page = await getPage();
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        await settle(page);
        if (isSignInUrl(page.url()) || !isAllowedUrl(page.url())) return text('Redirected to the sign-in page: the person is not signed in. Call login and let them sign in.');
        return text(await snapshot(page));
      } catch (err) {
        return fail(`Browser error: ${err.message.split('\n')[0]}`);
      }
    },
  );

  server.registerTool(
    'read_page',
    {
      title: 'Read the current page',
      description: 'Returns the current page text plus a numbered list of buttons, links and fields. Numbers change after every read.',
      inputSchema: {},
    },
    onProtolabs(async (page) => text(await snapshot(page))),
  );

  server.registerTool(
    'click',
    {
      title: 'Click an element',
      description:
        'Clicks a numbered element from read_page and returns the updated page. ' +
        'Refuses controls that would place, submit or pay for an order: a person does that step. ' +
        'Refuses unlabeled controls. Remove/delete/archive/cancel controls need confirm: true, ' +
        'which you may set only when the person explicitly asked for that specific removal.',
      inputSchema: {
        ref,
        confirm: z.boolean().default(false).describe('Set true only when the person explicitly asked to remove/delete/archive/cancel this item'),
      },
    },
    onProtolabs(async (page, { ref: r, confirm }) => {
      const info = await requireRef(page, r);
      const all = `${info.label} ${info.shown} ${info.tsel}`;
      if (isOrderCommitLabel(all)) {
        return fail(`Refused: [${r}] "${info.label}" would place or pay for an order. Tell the person it is ready for them to review and submit in the browser.`);
      }
      if (!info.label && (!info.shown || info.shown === '(unlabeled)')) {
        return fail(`Refused: [${r}] has no label, so its effect is unknown. Use a labelled control, or take a screenshot and ask the person.`);
      }
      if (isDestructiveLabel(all) && !confirm) {
        return fail(`Refused: [${r}] "${info.shown || info.label}" removes or deletes something. Ask the person to confirm, then call click again with confirm: true.`);
      }
      await byRef(page, r).click({ timeout: 10000 });
      await settle(page);
      if (isSignInUrl(page.url())) return text(`Clicked [${r}]. ${SIGNING_IN}`);
      return text(await snapshot(page));
    }),
  );

  server.registerTool(
    'fill',
    {
      title: 'Type into a field',
      description: 'Replaces the value of a numbered text field. Refuses password, card and one-time-code fields.',
      inputSchema: { ref, value: z.string().max(2000).describe('Text to enter') },
    },
    onProtolabs(async (page, { ref: r, value }) => {
      const info = await requireRef(page, r);
      if (isSensitiveField(info)) return fail(`Refused: [${r}] is a password, payment or verification field. The person types that themselves.`);
      await byRef(page, r).fill(value, { timeout: 10000 });
      await settle(page);
      return text(await snapshot(page));
    }),
  );

  server.registerTool(
    'select_option',
    {
      title: 'Choose a dropdown option',
      description: 'Selects an option, by its visible label, in a numbered <select> element.',
      inputSchema: { ref, option: z.string().describe('Visible label of the option') },
    },
    onProtolabs(async (page, { ref: r, option }) => {
      const info = await requireRef(page, r);
      if (info.tag !== 'select') return fail(`[${r}] is a ${info.tag}, not a <select>. For custom dropdowns, click it, then click the option.`);
      await byRef(page, r).selectOption({ label: option }, { timeout: 10000 });
      await settle(page);
      return text(await snapshot(page));
    }),
  );

  server.registerTool(
    'upload_file',
    {
      title: 'Upload a CAD file',
      description:
        'Uploads a local CAD file (STEP, IGES, SLDPRT, STL, Parasolid, etc., up to 150 MB) through a numbered file input or upload button.',
      inputSchema: { ref, path: z.string().describe('Absolute path to the CAD file on this Mac') },
    },
    onProtolabs(async (page, { ref: r, path }) => {
      const problem = checkUploadFile(path);
      if (problem) return fail(problem);
      const info = await requireRef(page, r);
      if (info.tag === 'input' && info.type === 'file') {
        await byRef(page, r).setInputFiles(path, { timeout: 10000 });
      } else {
        const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 10000 }), byRef(page, r).click()]);
        await chooser.setFiles(path);
      }
      await settle(page);
      return text(`Uploaded ${path}. Processing can take a while; call read_page to check progress.\n\n${await snapshot(page)}`);
    }),
  );

  server.registerTool(
    'screenshot',
    {
      title: 'Screenshot',
      description: 'Returns a screenshot of the visible part of the current Protolabs page.',
      inputSchema: {},
    },
    onProtolabs(async (page) => ({
      content: [{ type: 'image', data: (await page.screenshot({ type: 'png' })).toString('base64'), mimeType: 'image/png' }],
    })),
  );

  server.registerTool(
    'close_browser',
    {
      title: 'Close browser',
      description: 'Closes the Chrome window. The sign-in is kept for next time.',
      inputSchema: {},
    },
    async () => {
      await closeBrowser();
      return text('Browser closed. The sign-in is saved in the profile folder.');
    },
  );
}
