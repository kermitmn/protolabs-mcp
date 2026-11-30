// Task-level tools: one call returns structured data instead of many clicks.
// All are read-only. None changes a quote, approves advisories, or places an order.
import { z } from 'zod';
import { getPage } from './browser.mjs';
import { isSignInUrl } from './guards.mjs';
import { listRecentActivity, resolveQuoteId, readQuote, readDfm, listOrders, readOrder } from './protolabs.mjs';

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
}
