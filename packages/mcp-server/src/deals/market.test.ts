import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDealsMarket } from '@my-hub/shared/services';
import { dealsServerInstructions } from './instructions';
import { currentDealsMarket, refreshDealsMarket } from './market';
import { registerDealsTools } from './tools/tools';

vi.mock('@my-hub/shared/services', () => ({ getDealsMarket: vi.fn() }));

const MARKET = { region: 'Austria', currency: 'EUR', language: 'German', shops: ['Billa', 'Hofer'] };
const COVERS = 'Shops: Billa, Hofer. Region: Austria. Prices in EUR. Product names in German.';
const NOTHING = { region: null, currency: null, language: null, shops: [] };

const descriptions = (market?: typeof MARKET) => {
  const byName: Record<string, string> = {};
  const server = {
    registerTool: (name: string, config: { description: string }) => (byName[name] = config.description),
  };
  registerDealsTools(server as never, market);
  return byName;
};

describe('deals market texts', () => {
  beforeEach(() => vi.mocked(getDealsMarket).mockReset());

  it("names the export's shops and region in the instructions and the deals tools", () => {
    expect(dealsServerInstructions(MARKET)).toContain(COVERS);
    const tools = descriptions(MARKET);
    expect(tools.grocery_deals_get_offers).toContain(COVERS);
    expect(tools.shopping_list_manage).not.toContain(COVERS);
  });

  it('stays general without an export', () => {
    expect(dealsServerInstructions(NOTHING)).toMatch(/memberships\.\n\nLists:/);
    expect(descriptions().grocery_deals_get_offers).not.toContain('Shops:');
  });

  it('keeps the last answer when the export cannot be read', async () => {
    vi.mocked(getDealsMarket).mockResolvedValueOnce(MARKET);
    await refreshDealsMarket();
    vi.mocked(getDealsMarket).mockRejectedValueOnce(new Error('mid-write'));
    await refreshDealsMarket();
    expect(currentDealsMarket()).toEqual(MARKET);
  });
});
