import { describe, expect, it } from 'vitest';
import { mergeItemMetadata } from './item-metadata';

describe('mergeItemMetadata', () => {
  it('sets, trims and keeps untouched keys', () => {
    expect(mergeItemMetadata({ shop: 'Kaufland' }, { url: ' https://x.md/p ' })).toEqual({
      shop: 'Kaufland',
      url: 'https://x.md/p',
    });
  });

  it('clears a key with null or a blank string', () => {
    expect(mergeItemMetadata({ shop: 'Kaufland', url: 'https://x.md' }, { shop: null, url: '  ' })).toEqual({});
  });

  it('drops unknown keys and handles missing input', () => {
    expect(mergeItemMetadata(null, { shop: 'Emag', other: 'x' } as never)).toEqual({ shop: 'Emag' });
    expect(mergeItemMetadata(undefined, undefined)).toEqual({});
  });
});
