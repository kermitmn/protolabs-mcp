// Task-level tools: one call returns structured data instead of many clicks.
// The readers are read-only. The new-quote tools (start_new_quote, upload_cad, configure_part)
// change only a draft quote. None checks out, places an order, or sends a Request for Quote.
import { z } from 'zod';
import { getPage } from './browser.mjs';
import { isSignInUrl } from './guards.mjs';
import { listRecentActivity, resolveQuoteId, readQuote, readDfm, listOrders, readOrder } from './protolabs.mjs';
import { SERVICES, startNewQuote, uploadCad, getPartOptions, configurePart } from './newquote.mjs';

const json = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] });
const fail = (t) => ({ content: [{ type: 'text', text: t }], isError: true });

const quoteArg = z
  .string()
  .min(3)
  .describe('Quote number like 5560-937, or the quote id/URL from list_quotes');

function signedInTool(fn) {
  return async (args) => {
    try {
      const page = await getPage();
      const result = await fn(page, args);
      if (isSignInUrl(page.url())) return fail('Not signed in to Protolabs. Call login and let the person sign in, then try again.');
      return json(result);
    } catch (err) {
      return fail(err.message.split('\n')[0]);
    }
  };
}

export function registerTaskTools(server) {
  server.registerTool(
    'list_quotes',
    {
      title: 'List recent quotes',
      description: 'Recent quotes from the Protolabs home page: number, project, service, part count, status (e.g. "Quote - Ready to Order") and last activity.',
      inputSchema: {},
    },
    signedInTool(async (page) => listRecentActivity(page)),
  );

  server.registerTool(
    'get_quote',
    {
      title: 'Get a quote',
      description:
        'Reads a quote review page: every part with process, material, finish, dimensions, status, quantity, unit and line prices, ' +
        'order-by and delivery dates, plus subtotal, shipping, estimated tax and total. Addresses and payment details are left out.',
      inputSchema: { quote: quoteArg },
    },
    signedInTool(async (page, { quote }) => readQuote(page, await resolveQuoteId(page, quote))),
  );

  server.registerTool(
    'get_dfm_feedback',
    {
      title: 'Get manufacturability (DFM) analysis',
      description:
        "Opens each part's manufacturing analysis on a quote and returns the verdict (e.g. \"Ready for Manufacturing\") and analysis text. " +
        'Optionally limit to parts whose file name contains `part`. Read-only: it never approves advisories.',
      inputSchema: {
        quote: quoteArg,
        part: z.string().optional().describe('Only parts whose file name contains this text, e.g. "Foot"'),
      },
    },
    signedInTool(async (page, { quote, part }) => readDfm(page, await resolveQuoteId(page, quote), part)),
  );

  server.registerTool(
    'list_orders',
    {
      title: 'List orders',
      description: 'Order history: order number, status, title, item count, ordered and shipped dates, and total.',
      inputSchema: {},
    },
    signedInTool(async (page) => listOrders(page)),
  );

  server.registerTool(
    'get_order',
    {
      title: 'Get an order',
      description:
        'Reads one order: status, order date, each part (process, material, finish, quantity, price) with shipment and tracking rows, ' +
        'and the price summary. Addresses and payment details are left out.',
      inputSchema: { order: z.string().min(3).describe('Order number like 6311-532') },
    },
    signedInTool(async (page, { order }) => readOrder(page, order)),
  );

  // ---- building a new quote (changes the person's draft quote; never orders or requests) ----

  server.registerTool(
    'start_new_quote',
    {
      title: 'Start a new quote',
      description:
        'Creates a new Protolabs quote: picks the project and service, uploads the CAD files (Protolabs creates the quote only on upload), ' +
        'waits for processing, and returns the quote id, number and its parts. Next: get_part_options per part. ' +
        'Ask the person for the file, service and project first if they did not say.',
      inputSchema: {
        service: z.enum(Object.keys(SERVICES)).describe('3dp = 3D Printing, cnc = CNC Machining, im = Injection Molding, sm = Sheet Metal'),
        project: z.string().optional().describe('Name of an existing project (folder) to put the quote in'),
        new_project: z.string().optional().describe('Name for a new project, instead of `project`'),
        paths: z.array(z.string()).min(1).max(10).describe('Absolute paths to the CAD files on this Mac (up to 125 MB each)'),
      },
    },
    signedInTool(async (page, args) => startNewQuote(page, args)),
  );

  server.registerTool(
    'upload_cad',
    {
      title: 'Upload CAD to a quote',
      description:
        'Adds local CAD files (absolute paths, up to 125 MB each) to an existing quote, waits for processing, and returns the parts. ' +
        'For a brand-new quote use start_new_quote, which uploads too. ' +
        'Accepted types depend on the service (e.g. CNC takes STEP/IGES/SLDPRT/Parasolid but not STL).',
      inputSchema: {
        quote: quoteArg,
        paths: z.array(z.string()).min(1).max(10).describe('Absolute paths to CAD files on this Mac'),
      },
    },
    signedInTool(async (page, { quote, paths }) => uploadCad(page, await resolveQuoteId(page, quote), paths)),
  );

  server.registerTool(
    'get_part_options',
    {
      title: 'Get a part\'s configuration options',
      description:
        "Selects one part on a quote's Configure page and returns its quantity and every configuration field (e.g. Material, Resolution, Finish, " +
        'Orientation, Coating) with the current value, whether it is enabled yet, and the available options.',
      inputSchema: {
        quote: quoteArg,
        part: z.string().optional().describe('Part file name (or a unique part of it); optional when the quote has one part'),
      },
    },
    signedInTool(async (page, { quote, part }) => getPartOptions(page, await resolveQuoteId(page, quote), part)),
  );

  server.registerTool(
    'configure_part',
    {
      title: 'Configure a part',
      description:
        'Sets a part\'s configuration on the Configure page: `settings` maps field names to option text, applied in order ' +
        '(put Material first; it unlocks the other fields), plus an optional quantity. Use option names exactly as get_part_options lists them. ' +
        'Changes apply immediately to the draft quote. Never orders, checks out or requests a manual quote.',
      inputSchema: {
        quote: quoteArg,
        part: z.string().optional().describe('Part file name; optional when the quote has one part'),
        settings: z.record(z.string(), z.string()).default({}).describe('e.g. {"Material": "PA 12 Black", "Resolution": "Normal Res", "Finish": "Standard"}'),
        quantity: z.number().int().min(1).max(100000).optional(),
      },
    },
    signedInTool(async (page, { quote, part, settings, quantity }) => configurePart(page, await resolveQuoteId(page, quote), part, settings, quantity)),
  );
}
