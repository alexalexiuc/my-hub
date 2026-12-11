import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getE2eEnv } from './helpers/env.js';
import { generateToken } from './helpers/token.js';
import { createMcpClient, type McpClient } from './helpers/mcp-client.js';

/**
 * E2e tests for the deals MCP sub-server (Shopping & Deals MD). The deals export is mounted only on the home server, so a test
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

  it('lists the read-only grocery tools and the shopping list tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map(t => t.name).sort()).toEqual([
      'grocery_deals_get_offers',
      'grocery_deals_get_overview',
      'perks_get_discounts',
      'perks_manage_programs',
      'shopping_list_add',
      'shopping_list_get',
      'shopping_list_manage',
      'shopping_list_update_items',
    ]);
    expect(tools.filter(t => t.name.startsWith('grocery_deals_')).every(t => t.annotations?.readOnlyHint)).toBe(true);
    const offers = tools.find(t => t.name === 'grocery_deals_get_offers');
    expect(offers?.description).toMatch(/^Supermarket grocery deals for a shopping list in Moldova/);
    expect(offers?.inputSchema.properties).toHaveProperty('neededBy');
  });

  it('sends server instructions so clients that defer tools still know when to use it', () => {
    expect(client.getInstructions()).toMatch(/Shopping & Deals MD/);
    expect(client.getServerVersion()?.name).toBe('shopping-deals-md');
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

type ToolResult = { isError?: boolean; content: { type: string; text: string }[] };

/**
 * Perks (card / membership discounts). Like the deals export, perks.json is only mounted on the home server: without
 * it the tools answer with a handled "not available" error. With it, a user who follows nothing gets no offers.
 */
describe('deals — perks', () => {
  let client: McpClient;
  const call = async (name: string, args: Record<string, unknown>) =>
    (await client.callTool({ name, arguments: args })) as ToolResult;

  beforeAll(async () => {
    const { baseUrl } = getE2eEnv();
    client = await createMcpClient(baseUrl, '/deals/mcp', await generateToken());
  });

  afterAll(async () => {
    await client?.close();
  });

  it('marks the discounts tool read-only and the programs tool idempotent', async () => {
    const { tools } = await client.listTools();
    expect(tools.find(t => t.name === 'perks_get_discounts')?.annotations?.readOnlyHint).toBe(true);
    expect(tools.find(t => t.name === 'perks_manage_programs')?.annotations?.idempotentHint).toBe(true);
  });

  it('lists the programs, or a handled error when there is no export', async () => {
    const result = await call('perks_manage_programs', {});
    const text = result.content[0]?.text ?? '';
    if (result.isError) expect(text).toMatch(/not available/);
    else expect(JSON.parse(text)).toHaveProperty('programs');
  });

  it('refuses to follow an unknown program', async () => {
    const result = await call('perks_manage_programs', { follow: ['no-such-program-e2e'] });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/Unknown discount program|not available/);
  });

  it('follow → discounts of that program → unfollow (only with an export)', async () => {
    const listed = await call('perks_manage_programs', {});
    if (listed.isError) return;
    const { programs } = JSON.parse(listed.content[0]?.text ?? '{}') as {
      programs: { id: string; offers: number; following: boolean }[];
    };
    const program = programs.find(p => p.offers > 0 && !p.following);
    if (!program) return;
    try {
      const followed = await call('perks_manage_programs', { follow: [program.id] });
      expect(followed.isError).toBeFalsy();
      const view = JSON.parse(followed.content[0]?.text ?? '{}') as { following: { id: string }[] };
      expect(view.following.map(f => f.id)).toContain(program.id);

      const got = await call('perks_get_discounts', {});
      const body = JSON.parse(got.content[0]?.text ?? '{}') as { total: number; offers: { url: string }[] };
      expect(body.total).toBeGreaterThan(0);
      expect(body.offers[0]?.url).toMatch(/^https?:\/\//);
    } finally {
      await call('perks_manage_programs', { unfollow: [program.id] });
    }
  });

  it('returns discounts only for followed programs, or a handled error when there is no export', async () => {
    const result = await call('perks_get_discounts', { query: 'sushi' });
    const text = result.content[0]?.text ?? '';
    if (result.isError) return expect(text).toMatch(/not available/);
    const body = JSON.parse(text) as { following: unknown[]; offers: unknown[]; availablePrograms?: unknown[] };
    if (!body.following.length) {
      expect(body.offers).toEqual([]);
      expect(body.availablePrograms?.length).toBeGreaterThan(0);
    }
  });
});

/**
 * Shopping lists: create → add (with de-duplication) → get grouped → check → move → clear → delete. Every list the
 * test makes has a unique name and is deleted again, so the e2e user's own lists are left alone.
 */
describe('deals — shopping lists', () => {
  let client: McpClient;
  const stamp = Date.now();
  const listA = `e2e groceries ${stamp}`;
  const listB = `e2e chores ${stamp}`;

  async function call(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    return (await client.callTool({ name, arguments: args })) as ToolResult;
  }
  async function ok<T = Record<string, unknown>>(name: string, args: Record<string, unknown>): Promise<T> {
    const r = await call(name, args);
    if (r.isError) throw new Error(`${name} failed: ${r.content[0]?.text}`);
    return JSON.parse(r.content[0]?.text ?? '{}') as T;
  }
  async function cleanup() {
    for (const list of [listA, listB]) await call('shopping_list_manage', { action: 'delete', list });
  }

  beforeAll(async () => {
    const { baseUrl } = getE2eEnv();
    client = await createMcpClient(baseUrl, '/deals/mcp', await generateToken());
    await cleanup();
  });

  afterAll(async () => {
    if (client) {
      await cleanup();
      await client.close();
    }
  });

  it('creates lists, adds items without duplicates and returns them grouped', async () => {
    await ok('shopping_list_manage', { action: 'create', name: listA, description: 'Food and drinks' });
    await ok('shopping_list_manage', { action: 'create', name: listB, description: 'Home jobs', kind: 'tasks' });

    const added = await ok<{ added: unknown[]; updated: unknown[] }>('shopping_list_add', {
      list: listA,
      items: [
        { text: 'Milk', quantity: '2 L', productGroup: 'dairy' },
        { text: 'Beer', productGroup: 'alcohol' },
        { text: 'Fix the tap', list: listB, productGroup: 'dairy' },
      ],
    });
    expect(added.added).toHaveLength(3);

    const again = await ok<{ added: unknown[]; updated: unknown[] }>('shopping_list_add', {
      list: listA,
      items: [{ text: 'milk', quantity: '3 L' }],
    });
    expect(again.added).toHaveLength(0);
    expect(again.updated).toHaveLength(1);

    const got = await ok<{
      items: { list: string; items: { text: string; quantity: string; productGroup: string }[] }[];
    }>('shopping_list_get', { list: listA });
    const items = got.items[0]?.items ?? [];
    expect(items.map(i => i.text).sort()).toEqual(['Beer', 'Milk']);
    expect(items.find(i => i.text === 'Milk')?.quantity).toBe('3 L');

    const chores = await ok<{ items: { items: { productGroup: string | null }[] }[] }>('shopping_list_get', {
      list: listB,
    });
    // tasks lists carry no product group
    expect(chores.items[0]?.items[0]?.productGroup).toBeNull();
  });

  it('watches items for deals: words on add, watch / unwatch, words required to watch', async () => {
    type Item = { id: number; text: string; dealTerms: string[]; dealWatched: boolean };
    const items = async () =>
      (await ok<{ items: { items: Item[] }[] }>('shopping_list_get', { list: listA })).items[0]?.items ?? [];

    await ok('shopping_list_add', {
      list: listA,
      items: [{ text: 'Sausages', productGroup: 'meat-fish', dealTerms: [' cârnați', 'crenvurști', 'Cârnați'] }],
    });
    const sausages = (await items()).find(i => i.text === 'Sausages')!;
    expect(sausages.dealTerms).toEqual(['cârnați', 'crenvurști']);
    expect(sausages.dealWatched).toBe(true);

    const beer = (await items()).find(i => i.text === 'Beer')!;
    expect(beer.dealWatched).toBe(false);
    const noWords = await call('shopping_list_update_items', { itemIds: [beer.id], action: 'watch' });
    expect(noWords.isError).toBe(true);
    expect(noWords.content[0]?.text).toMatch(/needs dealTerms/);

    await ok('shopping_list_update_items', { itemIds: [beer.id], action: 'watch', dealTerms: ['bere'] });
    await ok('shopping_list_update_items', { itemIds: [sausages.id], action: 'unwatch' });
    const after = await items();
    expect(after.find(i => i.id === beer.id)).toMatchObject({ dealTerms: ['bere'], dealWatched: true });
    // unwatch keeps the words
    expect(after.find(i => i.id === sausages.id)).toMatchObject({
      dealTerms: ['cârnați', 'crenvurști'],
      dealWatched: false,
    });

    await ok('shopping_list_update_items', { itemIds: [sausages.id], action: 'remove' });
  });

  it('keeps where to buy an item: metadata on add, merged by details, cleared by null', async () => {
    type Item = { id: number; text: string; metadata: Record<string, string> };
    const item = async (text: string) =>
      ((await ok<{ items: { items: Item[] }[] }>('shopping_list_get', { list: listA })).items[0]?.items ?? []).find(
        i => i.text === text,
      )!;

    await ok('shopping_list_add', {
      list: listA,
      items: [{ text: 'Drill', metadata: { shop: ' Emag ', url: 'https://www.emag.md/drill' } }],
    });
    const drill = await item('Drill');
    expect(drill.metadata).toEqual({ shop: 'Emag', url: 'https://www.emag.md/drill' });

    await ok('shopping_list_update_items', {
      itemIds: [drill.id],
      action: 'details',
      metadata: { url: null, location: '47.0105, 28.8638' },
    });
    expect((await item('Drill')).metadata).toEqual({ shop: 'Emag', location: '47.0105, 28.8638' });

    // same open text again merges, keeping the rest
    await ok('shopping_list_add', { list: listA, items: [{ text: 'drill', metadata: { shop: 'Bricostore' } }] });
    expect((await item('Drill')).metadata).toEqual({ shop: 'Bricostore', location: '47.0105, 28.8638' });

    const badUrl = await call('shopping_list_update_items', {
      itemIds: [drill.id],
      action: 'details',
      metadata: { url: 'ftp://x' },
    });
    expect(badUrl.isError).toBe(true);
    const empty = await call('shopping_list_update_items', { itemIds: [drill.id], action: 'details' });
    expect(empty.isError).toBe(true);

    await ok('shopping_list_update_items', { itemIds: [drill.id], action: 'remove' });
  });

  it('checks off, moves and clears items', async () => {
    const got = await ok<{ items: { items: { id: number; text: string }[] }[] }>('shopping_list_get', { list: listA });
    const milk = got.items[0]?.items.find(i => i.text === 'Milk');
    const beer = got.items[0]?.items.find(i => i.text === 'Beer');
    expect(milk && beer).toBeTruthy();

    const checked = await ok<{ notFound: number[] }>('shopping_list_update_items', {
      itemIds: [milk!.id, 999_999_999],
      action: 'check',
    });
    expect(checked.notFound).toEqual([999_999_999]);

    const open = await ok<{ items: { items: { text: string }[] }[] }>('shopping_list_get', { list: listA });
    expect(open.items[0]?.items.map(i => i.text)).toEqual(['Beer']);

    await ok('shopping_list_update_items', { itemIds: [beer!.id], action: 'move', toList: listB });
    const cleared = await ok<{ removed: number }>('shopping_list_manage', { action: 'clearChecked', list: listA });
    expect(cleared.removed).toBe(1);

    const all = await ok<{ items: { items: unknown[] }[] }>('shopping_list_get', { list: listA, includeChecked: true });
    expect(all.items[0]?.items).toHaveLength(0);
  });

  it('answers mistakes with a handled error', async () => {
    const unknown = await call('shopping_list_add', { list: `no such list ${stamp}`, items: [{ text: 'x' }] });
    expect(unknown.isError).toBe(true);
    expect(unknown.content[0]?.text).toMatch(/No list/);

    const share = await call('shopping_list_manage', {
      action: 'share',
      list: listA,
      email: `nobody-${stamp}@example.invalid`,
    });
    expect(share.isError).toBe(true);
    expect(share.content[0]?.text).toMatch(/no my-hub account/);

    const dup = await call('shopping_list_manage', { action: 'create', name: listA.toUpperCase() });
    expect(dup.isError).toBe(true);
  });
});
