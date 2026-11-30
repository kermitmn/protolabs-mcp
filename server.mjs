// Protolabs MCP server.
// Transport and structure follow https://claude.com/docs/connectors/building/quickstart:
// a stateless Streamable HTTP endpoint at /mcp, with a fresh McpServer for each request.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import { registerTools } from './src/tools.mjs';
import { closeBrowser } from './src/browser.mjs';

function buildServer() {
  const server = new McpServer({ name: 'protolabs-mcp', version: '0.1.0' });
  registerTools(server);
  return server;
}

const app = createMcpExpressApp();

app.post('/mcp', async (req, res) => {
  const server = buildServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => {
    transport.close();
    server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

const methodNotAllowed = (_req, res) =>
  res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
app.get('/mcp', methodNotAllowed);
app.delete('/mcp', methodNotAllowed);

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    await closeBrowser();
    process.exit(0);
  });
}

const PORT = Number(process.env.PORT ?? 3000);
app
  .listen(PORT, '127.0.0.1', () => console.log(`protolabs-mcp listening on http://localhost:${PORT}/mcp`))
  .on('error', () => {
    console.error(`failed to listen on ${PORT}`);
    process.exit(1);
  });
