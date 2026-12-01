import { track as vercelTrack } from '@vercel/analytics';

/**
 * Vercel's track(), with its queue made first.
 *
 * track() drops an event without a word when window.va is missing, and
 * <Analytics /> makes it only after the page's own effects have run. While the
 * product page still had a loading.tsx, it hydrated after that; once that file
 * went (16/11/2026, for real 404s), a product opened straight from an ad or
 * from Google sent its view_item first, and 97% of those views were lost. So the queue
 * is set up here, exactly as Vercel's own snippet does and useUtmTracking's
 * reportArrival already did: the script sends what waits in it once it loads.
 * A sales rep's page never loads that script, so nothing is sent from it.
 */
function track(name: string, properties?: Parameters<typeof vercelTrack>[1]) {
  try {
    if (typeof window !== 'undefined' && !window.va) {
      window.va = (event, props) => {
        (window.vaq = window.vaq || []).push([event, props]);
      };
    }
    vercelTrack(name, properties);
  } catch {
    /* the page never breaks over analytics */
  }
}

// Vercel Analytics Custom Events
export const analytics = {
  // E-commerce Events
  addToCart: (data: {
    productId: number;
    productName: string;
    price: number;
    quantity: number;
    category?: string;
  }) => {
    track('add_to_cart', {
      product_id: data.productId,
      product_name: data.productName,
      price: data.price,
      quantity: data.quantity,
      value: data.price * data.quantity,
      category: data.category || '',
    });
  },

  viewProduct: (data: {
    productId: number;
    productName: string;
    price: number;
    category?: string;
  }) => {
    track('view_item', {
      product_id: data.productId,
      product_name: data.productName,
      price: data.price,
      category: data.category || '',
    });
  },

  purchase: (data: {
    orderId: string;
    value: number;
    itemCount: number;
    isPhoneOrder?: boolean;
  }) => {
    track('purchase', {
      order_id: data.orderId,
      value: data.value,
      item_count: data.itemCount,
      is_phone_order: data.isPhoneOrder || false,
    });
  },

  // Contact Events
  clickWhatsapp: (source: string = 'floating_button') => {
    track('click_whatsapp', { source });
  },

  clickPhone: (source: string = 'floating_button') => {
    track('click_phone', { source });
  },

  // Search Events
  search: (query: string, resultsCount: number) => {
    track('search', {
      query,
      results_count: resultsCount,
    });
  },

  // Navigation Events
  viewCategory: (categoryName: string, categorySlug: string) => {
    track('view_category', {
      category_name: categoryName,
      category_slug: categorySlug,
    });
  },

  // Checkout Events
  beginCheckout: (value: number, itemCount: number) => {
    track('begin_checkout', {
      value,
      item_count: itemCount,
    });
  },

  // Design Board Events
  useDesignBoard: (productName: string) => {
    track('use_design_board', {
      product_name: productName,
    });
  },

  shareProduct: (productName: string, platform: string) => {
    track('share_product', {
      product_name: productName,
      platform,
    });
  },
};
