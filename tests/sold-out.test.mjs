// Unit tests for src/lib/sold-out.ts — run with `npm test` (node --test, no dependencies).
// Found 29/11/2026: the site showed "במלאי" and sold a piece WooCommerce had at a stock of 0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSoldOut, shownProducts, openingVariation, soldOutMessage } from '../src/lib/sold-out.ts';

test('only WooCommerce\'s own "outofstock" is sold out; a missing status never hides a product', () => {
  assert.equal(isSoldOut('outofstock'), true);
  for (const s of ['instock', 'onbackorder', '', undefined, null]) assert.equal(isSoldOut(s), false);
});

test('a customer\'s listing leaves sold-out pieces out; a rep\'s keeps every one, in order', () => {
  const list = [{ id: 1, stockStatus: 'instock' }, { id: 2, stockStatus: 'outofstock' }, { id: 3 }, { id: 4, stockStatus: 'onbackorder' }];
  assert.deepEqual(shownProducts(list, false).map((p) => p.id), [1, 3, 4]);
  assert.deepEqual(shownProducts(list, true).map((p) => p.id), [1, 2, 3, 4]);
});

test('the page opens on the first variation still in stock, else on the first one', () => {
  const v = (id, stock_status) => ({ id, stock_status });
  assert.equal(openingVariation([v(1, 'outofstock'), v(2, 'outofstock'), v(3, 'instock')]).id, 3);
  assert.equal(openingVariation([v(1, 'instock'), v(2, 'outofstock')]).id, 1);
  assert.equal(openingVariation([v(1, 'outofstock'), v(2, 'outofstock')]).id, 1);
  assert.equal(openingVariation([]), undefined);
});

test('the checkout names what to take out of the cart', () => {
  assert.equal(soldOutMessage(['קומודה STAR']), '"קומודה STAR" אזל מהמלאי. הסירו אותו מהסל ונסו שוב.');
  assert.equal(soldOutMessage(['א', 'ב']), 'אזלו מהמלאי: "א", "ב". הסירו אותם מהסל ונסו שוב.');
  assert.equal(soldOutMessage(['קומודה דגם "Star"']), 'קומודה דגם "Star" אזל מהמלאי. הסירו אותו מהסל ונסו שוב.');
});
