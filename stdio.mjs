// stdio entry point, for Claude Desktop: Desktop starts this process itself and talks to it
// over stdin/stdout, so nothing listens on the network. Same tools and guards as server.mjs.
// stdout carries the MCP protocol, so never console.log here (use console.error).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerTools } from './src/tools.mjs';
import { closeBrowser } from './src/browser.mjs';

const server = new McpServer({ name: 'protolabs-mcp', version: '0.1.0' });
registerTools(server);

async function shutdown() {
  await closeBrowser();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.stdin.on('close', shutdown); // Desktop quit or restarted the server

await server.connect(new StdioServerTransport());
console.error('protolabs-mcp running on stdio');
