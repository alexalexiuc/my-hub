import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getE2eEnv } from './helpers/env.js';
import { generateToken } from './helpers/token.js';
import { createMcpClient, type McpClient } from './helpers/mcp-client.js';

/**
 * E2e tests for the deals MCP sub-server. The deals export is mounted only on the home server, so a test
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

  it('lists both read-only tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map(t => t.name).sort()).toEqual(['deals_get_offers', 'deals_get_overview']);
    expect(tools.every(t => t.annotations?.readOnlyHint)).toBe(true);
  });

  it('returns the overview, or a handled error when there is no export', async () => {
    const result = (await client.callTool({ name: 'deals_get_overview', arguments: {} })) as {
      isError?: boolean;
      content: { type: string; text: string }[];
    };
    const text = result.content[0]?.text ?? '';
    if (result.isError) expect(text).toMatch(/not available/);
    else expect(JSON.parse(text)).toHaveProperty('shops');
  });

  it('rejects an unknown product group', async () => {
    const result = await client.callTool({ name: 'deals_get_offers', arguments: { groups: ['cars'] } });
    expect(result.isError).toBe(true);
  });
});
