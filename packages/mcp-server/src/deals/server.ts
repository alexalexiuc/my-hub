import { McpServer } from '@modelcontextprotocol/server';
import { DEALS_SERVER_INSTRUCTIONS } from './instructions';
import { registerDealsTools } from './tools';

export function createDealsServer(): McpServer {
  const server = new McpServer(
    {
      name: 'grocery-deals-md',
      title: 'Grocery Deals MD',
      version: '1.1.0',
    },
    { instructions: DEALS_SERVER_INSTRUCTIONS },
  );

  registerDealsTools(server);

  return server;
}
