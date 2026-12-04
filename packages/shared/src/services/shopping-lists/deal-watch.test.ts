import { describe, expect, it } from 'vitest';
import type { DealOffer } from '../deals/offer-rows';
import { dealTermsMatcher, dealWords, isDealWatched, pickDealAlerts, type DealAlertHistory } from './deal-watch';

const offer = (over: Partial<DealOffer>): DealOffer => ({
  shop: 'metro',
  shopName: 'Metro',
  group: 'meat-fish',
  catalogue: 'Catalog A · 01.12–14.12',
  validFrom: '2026-12-01',
  validTo: '2026-12-14',
  type: 'Cârnați',
  product: 'Carmez Cârnăciori de găină Kg',
  url: 'https://example.test/a',
  price: 100,
  discountPct: null,
  unitPrice: null,
  loyaltyCard: false,
  ...over,
});

describe('isDealWatched', () => {
  const base = { dealTerms: ['bere'], dealWatch: true, checkedAt: null };

  it('watches open shopping items with words and the switch on', () => {
    expect(isDealWatched(base, 'shopping')).toBe(true);
  });

  it('does not watch switched-off, wordless, checked or task-list items', () => {
    expect(isDealWatched({ ...base, dealWatch: false }, 'shopping')).toBe(false);
    expect(isDealWatched({ ...base, dealTerms: [] }, 'shopping')).toBe(false);
    expect(isDealWatched({ ...base, checkedAt: new Date() }, 'shopping')).toBe(false);
    expect(isDealWatched(base, 'tasks')).toBe(false);
  });
});

describe('dealTermsMatcher', () => {
  const m = (terms: string[], product: string, type = '') =>
    dealTermsMatcher(terms)({ product: dealWords(product), type: dealWords(type) });

  it('ignores diacritics and case, and stems long words (cârnați finds Carnaciori)', () => {
    expect(m(['cârnați'], 'Rogob Carnaciori de gaina 1kg')).toBe(true);
    expect(m(['ulei de măsline'], 'Borges Ulei de masline EXTRA VIRGIN 1L')).toBe(true);
  });

  it('needs every significant word of a phrase', () => {
    expect(m(['ulei de măsline'], 'Hutesa Măsline 420g')).toBe(false);
    expect(m(['piept de pui'], 'Iutam Pulpă de găină 1kg')).toBe(false);
    expect(m(['piept de pui'], 'LIAX Carne tocată din piept de pui 700g')).toBe(true);
  });

  it('counts the type column only when it is the whole phrase, so broad categories never match', () => {
    expect(m(['bere'], 'Corona Extra 0.33l', 'Bere')).toBe(true);
    expect(m(['ouă'], 'Latti Cașcaval Golandschii kg', 'Lactate, ouă')).toBe(false);
    expect(m(['crenvurști'], 'Nivalli Parizer Lacta 1kg', 'crenvurști')).toBe(true);
    expect(m(['ouă'], 'Axedum Ouă de Găină 20buc', 'Ouă de găină')).toBe(true);
  });

  it('matches words at their start only', () => {
    expect(m(['bere'], 'Timișoreana Bere blondă 0.5 L')).toBe(true);
    expect(m(['ceapă'], 'Usturoi ceapa-verde')).toBe(true);
    expect(m(['vin'], 'Divina apă 1L')).toBe(false);
  });

  it('matches when any one of several words does, and never with no words', () => {
    expect(m(['salam', 'crenvurști'], 'Filletti Crenvursti pui 1kg')).toBe(true);
    expect(m([], 'Filletti Crenvursti pui 1kg')).toBe(false);
  });
});

describe('pickDealAlerts', () => {
  const a = offer({ shop: 'metro', catalogue: 'A', product: 'a1', unitPrice: { value: 120, unit: 'kg' } });
  const a2 = offer({ shop: 'metro', catalogue: 'A', product: 'a2', unitPrice: { value: 90, unit: 'kg' } });
  const b = offer({
    shop: 'nr1',
    shopName: 'Nr1',
    catalogue: 'B',
    product: 'b1',
    unitPrice: { value: 100, unit: 'kg' },
  });
  const h = (over: Partial<DealAlertHistory>): DealAlertHistory => ({
    shop: 'kaufland',
    catalogue: 'K',
    comparePrice: 95,
    compareUnit: 'kg',
    ...over,
  });

  it("first alert: each section's cheapest offer, cheapest first, with the total match count", () => {
    const r = pickDealAlerts([a, a2, b], []);
    expect(r.offers.map(o => o.product)).toEqual(['a2', 'b1']);
    expect(r.matchCount).toBe(3);
  });

  it('never alerts a section already alerted for the item', () => {
    expect(pickDealAlerts([a, a2], [h({ shop: 'metro', catalogue: 'A', comparePrice: 500 })]).offers).toEqual([]);
  });

  it('alerts a new section only when it beats the best price already sent in the same unit', () => {
    expect(pickDealAlerts([b], [h({ comparePrice: 95 })]).offers).toEqual([]);
    expect(pickDealAlerts([a, a2], [h({ comparePrice: 95 })]).offers.map(o => o.product)).toEqual(['a2']);
  });

  it('treats a unit not sent before as new, and an offer without any price as first-alert only', () => {
    const pack = offer({ shop: 'bonus', catalogue: 'P', price: 30, unitPrice: null });
    expect(pickDealAlerts([pack], [h({})]).offers).toHaveLength(1);
    const bare = offer({ shop: 'bonus', catalogue: 'Q', price: null, unitPrice: null });
    expect(pickDealAlerts([bare], []).offers).toHaveLength(1);
    expect(pickDealAlerts([bare], [h({})]).offers).toEqual([]);
  });
});
