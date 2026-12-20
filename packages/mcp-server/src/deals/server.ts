import { McpServer } from '@modelcontextprotocol/server';
import { DEALS_SERVER_INSTRUCTIONS } from './instructions';
import { registerDealsTools } from './tools';

export function createDealsServer(): McpServer {
  const server = new McpServer(
    {
      name: 'shopping-deals-md',
      title: 'Shopping & Deals MD',
      version: '1.2.0',
    },
    { instructions: DEALS_SERVER_INSTRUCTIONS },
  );

  registerDealsTools(server);

  return server;
}
