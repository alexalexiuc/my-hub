import { McpServer } from '@modelcontextprotocol/server';
import { registerDealsTools } from './tools';

export function createDealsServer(): McpServer {
  const server = new McpServer({
    name: 'deals-mcp-server',
    version: '1.0.0',
  });

  registerDealsTools(server);

  return server;
}
