import { describe, expect, it } from 'vitest';
import { mapsUrlFor } from './coordinates';

const search = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

describe('mapsUrlFor', () => {
  it('passes map links through', () => {
    expect(mapsUrlFor('https://maps.app.goo.gl/JRtactXLxVnJs1QH9')).toBe('https://maps.app.goo.gl/JRtactXLxVnJs1QH9');
    expect(mapsUrlFor('https://maps.apple.com/?ll=47.01,28.86')).toBe('https://maps.apple.com/?ll=47.01,28.86');
  });

  it('pins coordinate pairs and geo URIs', () => {
    expect(mapsUrlFor('47.0105, 28.8638')).toBe(search('47.0105,28.8638'));
    expect(mapsUrlFor('geo:47.0105,28.8638?q=shop')).toBe(search('47.0105,28.8638'));
  });

  it('searches Plus Codes and addresses, and ignores blanks', () => {
    expect(mapsUrlFor('8GR4+2X Chișinău')).toBe(search('8GR4+2X Chișinău'));
    expect(mapsUrlFor('  ')).toBeNull();
    expect(mapsUrlFor(null)).toBeNull();
  });
});
