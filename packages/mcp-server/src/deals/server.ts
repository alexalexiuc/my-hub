import { McpServer } from '@modelcontextprotocol/server';
import { dealsServerInstructions } from './instructions';
import { currentDealsMarket } from './market';
import { registerDealsTools } from './tools';

export function createDealsServer(): McpServer {
  const market = currentDealsMarket();
  const server = new McpServer(
    {
      name: 'shopping-deals-md',
      title: 'Shopping & Deals MD',
      version: '1.2.0',
    },
    { instructions: dealsServerInstructions(market) },
  );

  registerDealsTools(server, market);

  return server;
}
