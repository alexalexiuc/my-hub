import type { DealOffer } from '../../../deals/offer-rows';
import { buildFinanceReportBaseCss } from '../finance-report-shared';

/** One watched item in the email: its best new offers, cheapest first, and how many matched in all. */
export type DealsListAlertItem = {
  text: string;
  quantity: string | null;
  listName: string;
  offers: DealOffer[];
  matchCount: number;
};

export type BuildDealsListAlertsHtmlData = {
  items: DealsListAlertItem[];
  /** Offers shown per item; the rest are counted. */
  offersPerItem: number;
  urls?: { unsubscribeUrl: string; viewInAppUrl: string };
};

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const money = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
/** "2026-12-09" → "09.12". */
const day = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;

/** Only http(s) links from the export become anchors. */
const safeUrl = (url: string | null) => (url && /^https?:\/\//i.test(url) ? url : null);

function offerLine(o: DealOffer, today: string): string {
  const url = safeUrl(o.url);
  const name = url ? `<a href="${esc(url)}">${esc(o.product)}</a>` : esc(o.product);
  const price = [
    o.price !== null ? `${money(o.price)} MDL` : null,
    o.unitPrice ? `${money(o.unitPrice.value)}/${o.unitPrice.unit}` : null,
    o.discountPct ? `−${o.discountPct}%` : null,
    o.loyaltyCard ? 'card' : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const when =
    o.validFrom && o.validFrom > today
      ? `from ${day(o.validFrom)}${o.validTo ? ` to ${day(o.validTo)}` : ''}`
      : o.validTo
        ? `until ${day(o.validTo)}`
        : '';
  return `<div class="list-item"><span>${name}<br><span class="sub">${esc(o.shopName)}${when ? ` · ${when}` : ''}</span></span><span class="mono">${esc(price)}</span></div>`;
}

function itemBlock(item: DealsListAlertItem, perItem: number, today: string): string {
  const shown = item.offers.slice(0, perItem);
  const more = item.matchCount - shown.length;
  const title = `${esc(item.text)}${item.quantity ? ` <span class="sub">${esc(item.quantity)}</span>` : ''}`;
  return `<div class="block">
  <div class="item-title">${title} <span class="sub">· ${esc(item.listName)}</span></div>
  ${shown.map(o => offerLine(o, today)).join('')}
  ${more > 0 ? `<div class="empty">and ${more} more matching offer${more === 1 ? '' : 's'}</div>` : ''}
</div>`;
}

/**
 * Builds the HTML email of new deals for watched list items: one block per item with its cheapest new offers.
 * `today` (YYYY-MM-DD) tells current offers ("until 09.12") from upcoming ones ("from 11.12").
 */
export function buildDealsListAlertsHtml(data: BuildDealsListAlertsHtmlData, today: string): string {
  const footer = data.urls
    ? `<div class="footer">hub.alexiuc.dev &middot; lists<br>Catalogue promotions only; prices as printed in the catalogue.<br><a href="${esc(data.urls.unsubscribeUrl)}">Unsubscribe</a> &middot; <a href="${esc(data.urls.viewInAppUrl)}">Open Lists</a></div>`
    : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Deals for your list</title>
<style>
${buildFinanceReportBaseCss(560)}
.mono { font-family: 'IBM Plex Mono','Courier New',monospace; font-size: 12px; text-align: right; white-space: nowrap; padding-left: 12px; }
.item-title { font-size: 15px; color: #e4eaf2; margin-bottom: 6px; }
.sub { font-size: 11px; color: #4b5a6b; }
a { color: #6fa8d6; text-decoration: none; }
</style>
</head>
<body>
<div class="email-wrapper">
  <div class="header"><div><div class="header-brand">my-hub / lists</div><div class="header-title">Deals for your list</div></div></div>
  ${data.items.map(i => itemBlock(i, data.offersPerItem, today)).join('')}
  ${footer}
</div>
</body>
</html>`;
}
