/**
 * What the site does with a piece WooCommerce says is out of stock.
 *
 * Until 29/11/2026 nothing on the storefront read WooCommerce's stock: the green "במלאי" badge is the product's
 * availability TYPE (`_bellano_availability_type`: a ready piece vs. one made to order), and the buy button and the
 * checkout never asked. So a sold-out last piece kept selling. The STAR commode (one in stock, sold 24/11) still showed
 * "במלאי" with a working button, and the Harmony tables were sold at a stock of 0 in August.
 *
 * The owner's rule, as on Nalla:
 * - a customer cannot buy a sold-out piece, and the listings do not show it;
 * - the product page still opens and says "אזל מהמלאי";
 * - a signed-in rep still sees it everywhere and may order it, for a piece that is due back.
 */

export type StockStatus = 'instock' | 'outofstock' | 'onbackorder';

/** Only WooCommerce's own word. A missing status is never "sold out": an endpoint that leaves it out must not hide a product. */
export function isSoldOut(stockStatus: string | null | undefined): boolean {
  return stockStatus === 'outofstock';
}

/** The products a listing shows: everything for a signed-in rep, the ones still for sale for everyone else. */
export function shownProducts<T extends { stockStatus?: string | null }>(products: T[], showSoldOut: boolean): T[] {
  return showSoldOut ? products : products.filter((p) => !isSoldOut(p.stockStatus));
}

/**
 * The variation a product page opens on: the shop's first one still in stock, else its first one. Opening on a sold-out
 * colour or size would greet the customer with "אזל מהמלאי" for a product that sells.
 */
export function openingVariation<T extends { stock_status?: string | null }>(variations: T[]): T | undefined {
  return variations.find((v) => !isSoldOut(v.stock_status)) ?? variations[0];
}

/** The checkout's refusal, naming what to take out of the cart. */
export function soldOutMessage(names: string[]): string {
  // A name that carries its own quotes (קומודה דגם "Star") is not wrapped in more.
  const quoted = names.map((name) => (/["״]/.test(name) ? name : `"${name}"`)).join(', ');
  return names.length === 1
    ? `${quoted} אזל מהמלאי. הסירו אותו מהסל ונסו שוב.`
    : `אזלו מהמלאי: ${quoted}. הסירו אותם מהסל ונסו שוב.`;
}
