import { test } from 'node:test';
import assert from 'node:assert/strict';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { registerTools } from '../src/tools.mjs';

async function listTools() {
  const server = new McpServer({ name: 'test', version: '0' });
  registerTools(server);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const { tools } = await client.listTools();
  await client.close();
  return { tools, client, server };
}

test('exposes the expected tools', async () => {
  const { tools } = await listTools();
  assert.deepEqual(
    tools.map((t) => t.name).sort(),
    ['click', 'close_browser', 'fill', 'get_dfm_feedback', 'get_order', 'get_quote', 'list_orders', 'list_quotes', 'login', 'open_page', 'read_page', 'screenshot', 'select_option', 'session_status', 'upload_file'],
  );
});

test('no tool places, submits or pays for an order', async () => {
  const { tools } = await listTools();
  for (const t of tools) {
    assert.doesNotMatch(t.name, /submit|place|purchase|pay|checkout|buy|confirm/i, `tool "${t.name}" looks like it commits an order`);
    if (/order/i.test(t.name)) assert.match(t.name, /^(get|list)_/, `order tool "${t.name}" must be read-only (get_/list_)`);
  }
});

test('open_page refuses non-Protolabs URLs without launching a browser', async () => {
  const server = new McpServer({ name: 'test', version: '0' });
  registerTools(server);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const res = await client.callTool({ name: 'open_page', arguments: { url: 'https://example.com/' } });
  await client.close();
  assert.equal(res.isError, true);
  assert.match(res.content[0].text, /Refused/);
});

test('quote lookups reject input that is not a quote number, id or URL', async () => {
  const { resolveQuoteId } = await import('../src/protolabs.mjs');
  await assert.rejects(resolveQuoteId(null, 'robot dog'), /not a quote number/);
  assert.equal(await resolveQuoteId(null, 'https://buildit.protolabs.com/quotes/1b41a206-d7db-4068-73b8-08df0ef18f2c/review'), '1b41a206-d7db-4068-73b8-08df0ef18f2c');
});
