import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getE2eEnv } from './helpers/env.js';
import { generateToken } from './helpers/token.js';
import { createMcpClient, type McpClient } from './helpers/mcp-client.js';

/**
 * E2e tests for the deals MCP sub-server (Grocery Deals MD). The deals export is mounted only on the home server, so a test
 * environment usually has none: then the tools must answer with a handled "not available" error, not crash.
 */
describe('deals — overview and offers', () => {
  let client: McpClient;

  beforeAll(async () => {
    const { baseUrl } = getE2eEnv();
    client = await createMcpClient(baseUrl, '/deals/mcp', await generateToken());
  });

  afterAll(async () => {
    await client?.close();
  });

  it('lists the two read-only grocery tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map(t => t.name).sort()).toEqual(['grocery_deals_get_offers', 'grocery_deals_get_overview']);
    expect(tools.every(t => t.annotations?.readOnlyHint)).toBe(true);
    const offers = tools.find(t => t.name === 'grocery_deals_get_offers');
    expect(offers?.description).toMatch(/^Supermarket grocery deals for a shopping list in Moldova/);
    expect(offers?.inputSchema.properties).toHaveProperty('neededBy');
  });

  it('sends server instructions so clients that defer tools still know when to use it', () => {
    expect(client.getInstructions()).toMatch(/Grocery Deals MD/);
    expect(client.getServerVersion()?.name).toBe('grocery-deals-md');
  });

  it('returns the overview, or a handled error when there is no export', async () => {
    const result = (await client.callTool({ name: 'grocery_deals_get_overview', arguments: {} })) as {
      isError?: boolean;
      content: { type: string; text: string }[];
    };
    const text = result.content[0]?.text ?? '';
    if (result.isError) expect(text).toMatch(/not available/);
    else expect(JSON.parse(text)).toHaveProperty('shops');
  });

  it('rejects an unknown product group', async () => {
    const result = await client.callTool({ name: 'grocery_deals_get_offers', arguments: { groups: ['cars'] } });
    expect(result.isError).toBe(true);
  });

  it('rejects a malformed neededBy date', async () => {
    const result = await client.callTool({
      name: 'grocery_deals_get_offers',
      arguments: { groups: ['alcohol'], neededBy: '12/06/2026' },
    });
    expect(result.isError).toBe(true);
  });
});
