// Task-level readers for the signed-in Protolabs app (buildit.protolabs.com).
// They target the app's own `t-sel` test attributes (e.g. t-sel="material"), which are
// far more stable than CSS classes. If Protolabs renames one, fix it here.
//
// Privacy: these readers deliberately skip shipping/billing addresses, phone numbers and
// payment details, even though those are on the same pages.
import { START_URL } from './browser.mjs';

export const APP = new URL(START_URL).origin;

export async function load(page, path) {
  await page.goto(new URL(path, APP).toString(), { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
}

// Waits until an element with this t-sel appears; false if it never does.
export async function waitFor(page, tsel, timeout = 15000) {
  return page
    .locator(`[t-sel="${tsel}"]`)
    .first()
    .waitFor({ state: 'attached', timeout })
    .then(() => true)
    .catch(() => false);
}

export const QUOTE_NUMBER = /^\d{4}-\d{3}$/;
export const QUOTE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---- quotes ---------------------------------------------------------------

// Recent quotes and orders from the home page's "Recent Activity" table.
export async function listRecentActivity(page) {
  await load(page, '/');
  await page.locator('.recentActivity__dataCell--number').first().waitFor({ state: 'attached', timeout: 15000 }).catch(() => {});
  return page.evaluate(() =>
    [...document.querySelectorAll('tr')]
      .filter((tr) => tr.querySelector('.recentActivity__dataCell--number'))
      .map((tr) => {
        const cells = [...tr.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim());
        const link = tr.querySelector('.recentActivity__dataCell--number a');
        return {
          last_active: cells[0],
          number: cells[1],
          project: cells[2],
          service: cells[3],
          parts: cells[4],
          status: cells[5],
          id: link?.getAttribute('href')?.match(/\/quotes\/([^/?#]+)/)?.[1] ?? null,
        };
      }),
  );
}

// Turns a quote number (5560-937), id (uuid) or URL into the quote's id.
export async function resolveQuoteId(page, quote) {
  const q = String(quote).trim();
  const fromUrl = q.match(/\/quotes\/([0-9a-f-]{36})/i)?.[1];
  if (fromUrl) return fromUrl;
  if (QUOTE_ID.test(q)) return q;
  if (!QUOTE_NUMBER.test(q)) throw new Error(`"${q}" is not a quote number like 5560-937, a quote id, or a quote URL.`);
  const recent = await listRecentActivity(page);
  const hit = recent.find((r) => r.number === q && r.id);
  if (hit) return hit.id;
  // Older quotes: look through every project's quote list.
  await load(page, '/projects');
  const projects = await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href*="/projects/"][href$="/quotes"]')].map((a) => a.getAttribute('href')))]);
  for (const p of projects) {
    await load(page, p);
    const id = await page.evaluate((num) => {
      const a = [...document.querySelectorAll('a[href*="/quotes/"]')].find((x) => x.innerText.includes(num));
      return a?.getAttribute('href')?.match(/\/quotes\/([0-9a-f-]{36})/i)?.[1] ?? null;
    }, q);
    if (id) return id;
  }
  throw new Error(`Quote ${q} was not found in recent activity or in any project.`);
}

export async function readQuote(page, id) {
  await load(page, `/quotes/${id}/review`);
  if (!(await waitFor(page, 'quote-number'))) {
    return { id, url: page.url(), error: 'The quote review page did not load. The quote may still need configuring; use open_page on the URL to look.' };
  }
  await waitFor(page, 'line-item-card', 10000);
  return page.evaluate((id) => {
    const t = (root, sel) => root.querySelector(`[t-sel="${sel}"]`)?.innerText.replace(/\s+/g, ' ').trim() || null;
    const all = (root, sel) => [...root.querySelectorAll(`[t-sel="${sel}"]`)];
    const panels = all(document, 'quote-line-items-panel');
    const parts = all(document, 'line-item-card').map((card) => {
      const panel = panels.find((p) => p.contains(card));
      return {
        name: card.querySelector('.partInfo__partName')?.getAttribute('title') || card.querySelector('[t-sel="partImage-img"]')?.getAttribute('alt') || null,
        part_number: t(card, 'partNumber'),
        service: panel ? t(panel, 'service-name') : null,
        cad_revision: t(card, 'revisionNumber')?.replace(/^CAD Revision:\s*/, '') ?? null,
        process: t(card, 'process'),
        material: t(card, 'material'),
        resolution: t(card, 'resolution'),
        finish: t(card, 'finish'),
        dimensions: t(card, 'dimensions'),
        status: t(card, 'quote-line-item-status-text'),
        quantity: Number(card.querySelector('[t-sel="quote-line-item-quantity-section"] input')?.value) || null,
        unit_price: t(card, 'PARTUNITPRICE'),
        parts_price: t(card, 'PARTEXTENDEDPRICE'),
        line_total: t(card, 'TOTAL'),
        order_by_and_delivery: t(card, 'quote-line-item-order-by'),
        shipment: t(card, 'groupedShipment'),
        // CNC (and some other) cards show the configuration as plain lines rather than labelled fields.
        specs: (() => {
          const sec = all(card, 'quote-line-item-part-section').find((x) => !x.querySelector('[t-sel="viewAdvisoriesOption"]'));
          return sec ? sec.innerText.split('\n').map((l) => l.trim()).filter((l) => l && !/^(View Analysis|Configure Part|Upload Revision|Part Options)$/.test(l)) : [];
        })(),
        action_required: [...new Set(all(card, 'checklistItemAction').map((a) => a.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean))],
        delivery_options: all(card, 'delivery-option').map((d) => d.innerText.replace(/\s+/g, ' ').trim()),
      };
    });
    const summary = document.querySelector('[t-sel="quote-order-summary-panel"]') || document;
    return {
      id,
      number: t(document, 'quote-number')?.replace(/^Quote\s*/, '') ?? null,
      url: location.origin + location.pathname,
      export_controlled: t(document, 'changeExportControlButton'),
      parts,
      notes: all(document, 'custom-requirement-note').map((n) => n.innerText.trim()),
      summary: {
        subtotal: t(summary, 'parts-price'),
        // Outermost "shipping" elements only (a price span sits inside each labelled row).
        shipping: all(summary, 'shipping').filter((s) => !s.parentElement?.closest('[t-sel="shipping"]')).map((s) => s.innerText.replace(/\s+/g, ' ').trim()),
        estimated_tax: t(summary, 'tax'),
        total: t(summary, 'total'),
      },
    };
  }, id);
}

// ---- DFM / manufacturing analysis ------------------------------------------

// Opens "View Analysis" for each part on the quote (or only those whose name contains `part`)
// and returns the analysis verdict and text. Read-only: it never approves advisories.
export async function readDfm(page, id, part) {
  await load(page, `/quotes/${id}/review`);
  if (!(await waitFor(page, 'line-item-card'))) throw new Error('The quote has no parts on its review page yet.');
  const names = await page.evaluate(() =>
    [...document.querySelectorAll('[t-sel="line-item-card"]')].map(
      (c) => c.querySelector('.partInfo__partName')?.getAttribute('title') || c.querySelector('[t-sel="partImage-img"]')?.getAttribute('alt') || '',
    ),
  );
  const wanted = names.map((n, i) => ({ n, i })).filter(({ n }) => !part || n.toLowerCase().includes(String(part).toLowerCase()));
  if (!wanted.length) throw new Error(`No part matching "${part}". Parts on this quote: ${names.join(', ')}`);

  const results = [];
  for (const { n, i } of wanted) {
    if (!page.url().includes(`/quotes/${id}/review`)) await load(page, `/quotes/${id}/review`);
    await waitFor(page, 'viewAdvisoriesOption');
    await page.locator('[t-sel="viewAdvisoriesOption"]').nth(i).click();
    if (!(await waitFor(page, 'summary-card', 30000))) {
      results.push({ part: n, error: 'The analysis page did not load.' });
      continue;
    }
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(800);
    results.push(
      await page.evaluate((n) => {
        const t = (sel) => document.querySelector(`[t-sel="${sel}"]`)?.innerText.replace(/\s+/g, ' ').trim() || null;
        // The analysis panel: the largest ancestor of the summary card that is still the analysis view.
        let root = document.querySelector('[t-sel="summary-card"]');
        while (root?.parentElement && !root.parentElement.matches('body') && root.parentElement.innerText.length < 20000) root = root.parentElement;
        const detail = (root?.innerText || '')
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l && !/^(‹ Previous Part|Next Part ›|Return to Quote.*|Configure Part|Need Help\?|Design Guides|Manufacturing Analysis)$/.test(l))
          .join('\n');
        return { part: t('part-name') || n, verdict: t('headline'), analysis: detail.slice(0, 4000) };
      }, n),
    );
  }
  return results;
}

// ---- orders -----------------------------------------------------------------

export async function listOrders(page) {
  await load(page, '/orders');
  await waitFor(page, 'orderStatusText', 10000);
  return page.evaluate(() => {
    const seen = new Set();
    const out = [];
    for (const a of document.querySelectorAll('a[href*="/orders/"][href$="/details"]')) {
      const number = a.getAttribute('href').match(/\/orders\/([^/]+)\/details/)?.[1];
      if (!number || seen.has(number)) continue;
      seen.add(number);
      // The order card: the nearest ancestor holding both the status and the price line
      // (each card has two links to the same order: the title and the details row).
      let card = a;
      for (let i = 0; card && i < 12; i++, card = card.parentElement) {
        if (card.querySelector('[t-sel="orderStatusText"]') && /Total Order Price/i.test(card.innerText)) break;
      }
      const text = (card || a).innerText.replace(/\s+/g, ' ').trim();
      const grab = (re) => text.match(re)?.[1]?.trim() ?? null;
      out.push({
        number,
        status: card?.querySelector('[t-sel="orderStatusText"]')?.innerText.trim() ?? null,
        title: a.innerText.replace(/\s+/g, ' ').trim(),
        items: grab(/(\d+)\s+Items?/i),
        ordered: grab(/Ordered:\s*([A-Z][a-z]{2} \d{1,2}, \d{4})/),
        shipped: grab(/Shipped:\s*([A-Z][a-z]{2} \d{1,2}, \d{4})/),
        total: grab(/Total Order Price:\s*(\$[\d,]+\.\d{2})/),
      });
    }
    return out;
  });
}

export async function readOrder(page, number) {
  const n = String(number).trim();
  if (!/^[\w-]{3,20}$/.test(n)) throw new Error(`"${n}" is not an order number like 6311-532.`);
  await load(page, `/orders/${encodeURIComponent(n)}/details`);
  if (!(await waitFor(page, 'order-number'))) throw new Error(`Order ${n} did not load. Check the number with list_orders.`);
  return page.evaluate(() => {
    const t = (root, sel) => root.querySelector(`[t-sel="${sel}"]`)?.innerText.replace(/\s+/g, ' ').trim() || null;
    const items = [...document.querySelectorAll('[t-sel="partNumber"]')].map((pn) => {
      // The line item: nearest ancestor holding this part's total.
      let li = pn;
      while (li && !li.querySelector('[t-sel="lineItemTotal"]')) li = li.parentElement;
      li = li || document;
      return {
        name:
          li.querySelector('.partInfo__partName')?.getAttribute('title') ||
          li.querySelector('[t-sel="partImage-img"]')?.getAttribute('alt') ||
          li.innerText.match(/[\w.-]+\.(stp|step|stl|igs|iges|sldprt|x_t|x_b|ipt|prt|catpart|3dm|sat|par|dxf|dwg)\b/i)?.[0] ||
          null,
        part_number: pn.innerText.trim(),
        cad_revision: t(li, 'revisionNumber')?.replace(/^CAD Revision:\s*/, '') ?? null,
        process: t(li, 'process'),
        material: t(li, 'material'),
        resolution: t(li, 'resolution'),
        finish: t(li, 'finish'),
        dimensions: t(li, 'dimensions'),
        quantity: t(li, 'quantity'),
        price: t(li, 'perPartAtQuantity'),
        line_total: t(li, 'lineItemTotal'),
      };
    });
    // Shipment rows sit outside the line-item block, so collect them for the whole order.
    // Parsed into fields so the delivery address in the same row is left out.
    const shipments = [...document.querySelectorAll('[t-sel^="lineItemShipmentsRowTemplate"]')].map((r) => {
      const row = r.innerText.replace(/\s+/g, ' ').replace(/^Ship By PO Quantity Shipped Tracking Address\s*/i, '');
      const dates = row.match(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g) || [];
      const track = row.match(/\b(FedEx|UPS|USPS|DHL|OnTrac)\s+([A-Z0-9]{8,})/i);
      return {
        ship_by: dates[0] ?? null,
        shipped: dates[1] ?? null,
        quantity: row.match(/\b(\d+ of \d+)\b/)?.[1] ?? null,
        carrier: track?.[1] ?? null,
        tracking: track?.[2] ?? null,
      };
    });
    return {
      number: t(document, 'order-number')?.replace(/^Order\s*/, '') ?? null,
      url: location.origin + location.pathname,
      status: t(document, 'orderStatusText'),
      ordered_on: t(document, 'orderedOn')?.replace(/^Ordered On\s*/, '') ?? null,
      services: [...document.querySelectorAll('[t-sel^="service-"]')].map((s) => s.innerText.replace(/\s+/g, ' ').trim()),
      items,
      shipments,
      summary: {
        parts: t(document, 'parts-price'),
        shipping: t(document, 'shipping'),
        tax: t(document, 'tax'),
        total: t(document, 'total'),
      },
    };
  });
}
