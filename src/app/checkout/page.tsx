'use client';

import { useState, useEffect } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Loader2, ShoppingBag, CreditCard, Truck, ShieldCheck, CheckCircle, Phone, Smartphone, Wallet, Trash2, Pencil, Minus, Plus, Tag, Sparkles, FileText } from 'lucide-react';
import { useCartStore, cartLineKey, repPriceNotes, type CartItem } from '@/lib/store/cart';
import { splitLineAttributes } from '@/lib/line-sizes';
import { useAdminStore } from '@/lib/store/admin';
import { getStoredAttribution } from '@/hooks/useUtmTracking';
import RepSourcePicker, { REP_SOURCE_ANCHOR } from '@/components/checkout/RepSourcePicker';
import { REP_SOURCE_MISSING_MESSAGE, type RepSource } from '@/lib/rep-source';

interface ShippingMethod {
  id: string;
  title: string;
  cost: number;
}

interface CustomerData {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  postcode: string;
  notes: string;
}

interface AppliedCoupon {
  code: string;
  discount: number;
  discountDisplay: string;
  discount_type: string;
  individual_use?: boolean;
}

/** create-order's `prices`: the unit the order recorded for each cart line, in cart order (and its glass line's). */
interface RecordedLinePrice {
  unit: number;
  glass?: number;
}

/**
 * An order the shop priced above the cart (its own price for a line sent lower: a cart saved before a price change,
 * or a rep's price from a session that has ended). The cart now shows the shop's prices; payment goes on this order.
 */
interface RepricedOrder {
  orderId: number;
  total: number;
  lines: { name: string; was: number; now: number }[];
  /** What the order was placed with (lines, coupon, details): it is paid only while these are unchanged. */
  shape: string;
}

type PaymentMethod = 'credit_card' | 'bit' | 'apple_pay' | 'google_pay' | 'phone_order' | 'quote';

export default function CheckoutPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { items, getTotal, clearCart, isHydrated, updateQuantity, removeItem, repriceLines } = useCartStore();
  const { isAdmin, adminToken } = useAdminStore();
  const [step, setStep] = useState<'details' | 'payment' | 'success'>('details');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paymentUrl, setPaymentUrl] = useState<string | null>(null);
  const [orderId, setOrderId] = useState<number | null>(null);
  const [selectedPayments, setSelectedPayments] = useState(1);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('credit_card');
  
  // Coupon state
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const [couponError, setCouponError] = useState('');
  const [isValidatingCoupon, setIsValidatingCoupon] = useState(false);
  
  // Terms agreement
  const [agreedToTerms, setAgreedToTerms] = useState(false);

  // Sales-rep mode only: "איך הלקוח הגיע אלינו?" — required before the order
  // can be placed (create-order refuses a verified rep's order without it).
  const [repSource, setRepSource] = useState<RepSource | ''>('');
  const [repSourceNote, setRepSourceNote] = useState('');
  const repSourceMissing = isAdmin && repSource === '';
  /*
   * "הצעת מחיר" — reps only (his word 29/10): the cart is saved as an order in the quote status, and the rep lands on
   * the quote page with its PDF, WhatsApp and e-mail. A quote is not a purchase, so the site's terms are not asked.
   */
  const isQuote = paymentMethod === 'quote';
  const termsOk = agreedToTerms || isQuote;
  const [quoteUrl, setQuoteUrl] = useState<string | null>(null);
  /*
   * What the quote page sends by itself once it opens (his word 07/12: "בדיפולט כבר במייל, עם קובץ pdf ... ושיהיה
   * אופציה לוואטסאפ"): e-mail with the PDF attached, on; WhatsApp, off. Until then the customer got the quote only if
   * the rep pressed a button on that page, and not every rep did. The theme sends it (order-quote.js, ?send=).
   */
  const [quoteByMail, setQuoteByMail] = useState(true);
  const [quoteByWhatsApp, setQuoteByWhatsApp] = useState(false);
  useEffect(() => {
    if (!isAdmin && paymentMethod === 'quote') setPaymentMethod('credit_card');
  }, [isAdmin, paymentMethod]);
  
  const [customerData, setCustomerData] = useState<CustomerData>({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    address: '',
    city: '',
    postcode: '',
    notes: '',
  });

  // Load saved customer data from localStorage
  useEffect(() => {
    const saved = localStorage.getItem('bellano_checkout_customer');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setCustomerData(prev => ({ ...prev, ...parsed }));
      } catch (e) {
        console.error('Failed to parse saved customer data');
      }
    }
  }, []);

  // Save customer data to localStorage whenever it changes
  useEffect(() => {
    // Only save if at least one field has a value
    const hasData = Object.values(customerData).some(v => v.trim() !== '');
    if (hasData) {
      localStorage.setItem('bellano_checkout_customer', JSON.stringify(customerData));
    }
  }, [customerData]);

  const [shippingMethods] = useState<ShippingMethod[]>([
    { id: 'free_shipping', title: 'משלוח חינם', cost: 0 },
  ]);
  const [selectedShipping, setSelectedShipping] = useState('free_shipping');

  // Auto-apply coupon from URL
  useEffect(() => {
    const couponFromUrl = searchParams.get('coupon');
    if (couponFromUrl && !appliedCoupon && items.length > 0) {
      setCouponCode(couponFromUrl);
      validateCoupon(couponFromUrl);
    }
  }, [searchParams, items.length]);

  // Re-validate an applied coupon whenever the cart changes, so a coupon whose
  // eligible items were removed is dropped (and the discount recomputed on what
  // remains) instead of lingering with a stale discount. Debounced to avoid
  // hammering the endpoint on rapid quantity changes.
  // The line's price is in it too, so a line the shop repriced (see `repriced`) re-validates the coupon as well.
  const cartSignature = items.map(i => `${i.databaseId}-${i.variation?.id || 0}-${i.quantity}-${i.price}`).join(',');
  useEffect(() => {
    if (!appliedCoupon) return;
    if (items.length === 0) { removeCoupon(); return; }
    const t = setTimeout(() => validateCoupon(appliedCoupon.code), 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartSignature]);

  // An order already placed at the shop's prices, waiting for the customer to go on to payment. It holds only while
  // nothing that would make it a different order has changed (the lines, the coupon, the details) and the payment is
  // still taken here (not a phone order or a quote); otherwise the next submit places a new order, as before.
  const [repricedOrder, setRepricedOrder] = useState<RepricedOrder | null>(null);
  const orderShape = JSON.stringify([
    items.map(i => `${i.databaseId}-${i.variation?.id || 0}-${i.quantity}`),
    appliedCoupon?.code || '',
    customerData,
  ]);
  const notPaidHere = paymentMethod === 'phone_order' || paymentMethod === 'quote';
  const repriced = repricedOrder && !notPaidHere && repricedOrder.shape === orderShape ? repricedOrder : null;

  const subtotal = getTotal();
  const discount = appliedCoupon?.discount || 0;
  const finalTotal = Math.max(0, subtotal - discount);
  
  // Calculate bundle savings
  const bundleSavings = items.reduce((total, item) => {
    if (item.bundleDiscount && item.originalPrice) {
      const originalNum = parseInt(item.originalPrice.replace(/[^\d]/g, '')) || 0;
      const currentNum = parseInt(item.price.replace(/[^\d]/g, '')) || 0;
      return total + (originalNum - currentNum) * item.quantity;
    }
    return total;
  }, 0);

  const validateCoupon = async (code?: string) => {
    const codeToValidate = code || couponCode.trim();
    if (!codeToValidate) {
      setCouponError('נא להזין קוד קופון');
      return;
    }

    setIsValidatingCoupon(true);
    setCouponError('');

    try {
      const response = await fetch('/api/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: codeToValidate,
          cart_total: subtotal,
          product_ids: items.map(item => item.databaseId),
          line_items: items.map(item => ({
            product_id: item.databaseId,
            price: parseInt(String(item.price).replace(/[^\d]/g, '')) || 0,
            quantity: item.quantity,
          })),
          has_bundle_items: items.some(item => item.bundleDiscount && item.bundleDiscount > 0),
        }),
      });

      const data = await response.json();

      if (data.success) {
        setAppliedCoupon({
          code: data.coupon.code,
          discount: data.discount,
          discountDisplay: data.discountDisplay,
          discount_type: data.coupon.discount_type,
          individual_use: data.coupon.individual_use,
        });
        setCouponCode('');
        setCouponError('');
      } else {
        setAppliedCoupon(null);
        setCouponError(data.message);
      }
    } catch {
      setCouponError('שגיאה באימות הקופון');
    } finally {
      setIsValidatingCoupon(false);
    }
  };

  const removeCoupon = () => {
    setAppliedCoupon(null);
    setCouponError('');
  };

  const formatPrice = (price: number) => {
    return new Intl.NumberFormat('he-IL', {
      style: 'currency',
      currency: 'ILS',
      minimumFractionDigits: 0,
    }).format(price);
  };

  const validateForm = (): boolean => {
    if (!customerData.firstName.trim()) {
      setError('נא להזין שם פרטי');
      return false;
    }
    if (!customerData.lastName.trim()) {
      setError('נא להזין שם משפחה');
      return false;
    }
    // A quote needs a name and a phone; an e-mail only when one is given, and no address yet.
    const quote = paymentMethod === 'quote';
    if ((!quote || customerData.email.trim()) && (!customerData.email.trim() || !customerData.email.includes('@'))) {
      setError('נא להזין כתובת אימייל תקינה');
      return false;
    }
    if (quote && quoteByMail && !customerData.email.trim()) {
      setError('כדי לשלוח את ההצעה במייל צריך את המייל של הלקוח. אפשר גם לבטל את הסימון „לשלוח במייל”.');
      return false;
    }
    if (!customerData.phone.trim() || customerData.phone.length < 9) {
      setError('נא להזין מספר טלפון תקין');
      return false;
    }
    if (!quote && !customerData.address.trim()) {
      setError('נא להזין כתובת');
      return false;
    }
    if (!quote && !customerData.city.trim()) {
      setError('נא להזין עיר');
      return false;
    }
    return true;
  };

  /*
   * A line's admin fields as the order gets them. A rep's own fields (sizes, fees, discounts, notes, files, upgrades)
   * go only with a signed-in rep's order. A cart line can still carry them from a rep session that has ended (see
   * ProductPageClient's isRep effect); on a customer's order they would print a rep's sizes and notes, and its price
   * is the shop's anyway (order-price-guard.php). The options any customer picks (tambour, glass) and the line's price
   * always go.
   */
  const adminFieldsForOrder = (item: CartItem) => {
    const af = item.adminFields;
    if (!af) return undefined;
    const options = {
      original_price: af.originalPrice,
      final_price: af.finalPrice,
      tambour_color: af.tambourColor,
      tambour_price: af.tambourPrice,
      glass_option: af.glassOption,
      glass_label: af.glassLabel,
      glass_price: af.glassPrice,
      glass_product_id: af.glassProductId,
      glass_for: item.name,
    };
    if (!isAdmin) return options;
    return {
      width: af.width,
      depth: af.depth,
      height: af.height,
      additional_fee: af.additionalFee,
      additional_fee_reason: af.additionalFeeReason,
      discount_type: af.discountType,
      discount_value: af.discountValue,
      free_comments: af.freeComments,
      uploaded_file: af.uploadedFile,
      uploaded_file_name: af.uploadedFileName,
      ...options,
      upgrades: af.upgrades,
    };
  };

  /**
   * The shop's prices for the lines it priced differently, put on the cart (create-order's `prices`, in the order the
   * lines were sent). What changed, for the customer to see; null when the answer cannot be matched to the cart.
   */
  const repriceFromOrder = (sent: CartItem[], prices: unknown): RepricedOrder['lines'] | null => {
    if (!Array.isArray(prices) || prices.length !== sent.length) return null;
    const num = (v: string) => parseFloat(String(v || '').replace(/[^\d.]/g, '')) || 0;
    const updates: { lineKey: string; unit: number; glass?: number }[] = [];
    const lines: RepricedOrder['lines'] = [];
    for (const [i, item] of sent.entries()) {
      const p = prices[i] as RecordedLinePrice | null;
      if (!p || typeof p.unit !== 'number' || !Number.isFinite(p.unit)) return null;
      const was = num(item.price);
      const glassWas = item.adminFields?.glassOption ? Number(item.adminFields.glassPrice || 0) : null;
      const glassNow = glassWas !== null && typeof p.glass === 'number' && Number.isFinite(p.glass) ? p.glass : null;
      const lineMoved = Math.abs(p.unit - was) >= 1;
      const glassMoved = glassWas !== null && glassNow !== null && Math.abs(glassNow - glassWas) >= 1;
      if (!lineMoved && !glassMoved) continue;
      updates.push({ lineKey: cartLineKey(item), unit: lineMoved ? p.unit : was, ...(glassMoved ? { glass: glassNow! } : {}) });
      if (lineMoved) lines.push({ name: item.name, was, now: p.unit });
      if (glassMoved) lines.push({ name: `${item.adminFields?.glassLabel || 'תוספת זכוכית'} · ${item.name}`, was: glassWas!, now: glassNow! });
    }
    repriceLines(updates);
    return lines;
  };

  /** Step 2: the payment page for an order already placed, for its server-validated total. */
  const startPayment = async (forOrderId: number, amountToCharge: number) => {
    setOrderId(forOrderId);

    // Build order description with all products
    const productNames = items.map(item => {
      let name = item.name;
      if (item.variation?.attributes && item.variation.attributes.length > 0) {
        const attrs = item.variation.attributes
          .map(attr => `${attr.name}: ${attr.value}`)
          .join(', ');
        name += ` (${attrs})`;
      }
      if (item.quantity > 1) {
        name += ` x${item.quantity}`;
      }
      return name;
    }).join(', ');

    // Send single item with total amount to avoid Meshulam sum mismatch issues
    const finalPaymentItems = [{
      name: productNames.length > 100 ? productNames.substring(0, 97) + '...' : productNames,
      price: amountToCharge,
      quantity: 1,
      sku: `order-${forOrderId}`,
    }];

    // For Bit, don't send installments
    const paymentsToSend = paymentMethod === 'bit' ? 1 : selectedPayments;

    console.log('Creating payment...', { amount: amountToCharge, payments: paymentsToSend });

    const paymentResponse = await fetch('/api/checkout/create-payment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: forOrderId,
        amount: amountToCharge, // Use amount with discount applied
        customer: customerData,
        payments: paymentsToSend,
        items: finalPaymentItems, // Use adjusted items if coupon applied
        payment_type: paymentMethod, // Send payment type to API
      }),
    });

    const paymentData = await paymentResponse.json();
    console.log('Payment response:', paymentData);

    if (!paymentData.success) {
      throw new Error(paymentData.message || 'שגיאה ביצירת התשלום');
    }

    setPaymentUrl(paymentData.payment_url);
    setStep('payment');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!validateForm()) return;
    if (items.length === 0) {
      setError('הסל ריק');
      return;
    }
    if (repSourceMissing) {
      setError(REP_SOURCE_MISSING_MESSAGE);
      return;
    }

    // Debug: log cart data
    console.log('Cart items:', items);
    console.log('Subtotal:', subtotal);
    console.log('Final total:', finalTotal);

    if (subtotal <= 0) {
      setError('סכום ההזמנה אינו תקין. נסו לרענן את הדף.');
      return;
    }

    setIsLoading(true);

    try {
      // The order is already placed at the shop's prices (see `repriced`): pay it, rather than place another.
      if (repriced) {
        await startPayment(repriced.orderId, repriced.total);
        return;
      }
      const sentItems = items;

      // Step 1: Create order in WooCommerce
      const orderResponse = await fetch('/api/checkout/create-order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // Marks the order as entered by a sales rep (see order_entry below).
          ...(isAdmin && adminToken ? { 'x-admin-token': adminToken } : {}),
        },
        body: JSON.stringify({
          customer: customerData,
          items: items.map(item => ({
            product_id: item.databaseId,
            variation_id: item.variation?.id || 0,
            quantity: item.quantity,
            // Include variation attributes
            variation_attributes: item.variation?.attributes || [],
            // Formula pricing (custom dimensions) - price is re-validated server-side
            formula: item.formulaFields ? {
              dimensions: item.formulaFields.dimensions,
              price: item.formulaFields.price,
              labels: item.formulaFields.labels,
            } : undefined,
            // Include bundle discount info for price override
            bundle_discount: item.bundleDiscount,
            price: item.price, // Send the actual price (already discounted if bundle)
            original_price: item.originalPrice, // Original price before bundle discount
            // Include admin fields if present (a rep's own fields only from a signed-in rep, see adminFieldsForOrder)
            admin_fields: adminFieldsForOrder(item),
          })),
          shipping_method: selectedShipping,
          payment_method: paymentMethod,
          // Include coupon if applied
          coupon_code: appliedCoupon?.code || null,
          // Where the CUSTOMER came from. In sales-rep mode the browser is the
          // rep's, and whatever brought the rep to the site months ago says
          // nothing about the customer in front of them — so a rep's order
          // sends no touches, and the server drops any that arrive with one.
          order_entry: isAdmin ? 'rep' : 'site',
          attribution: isAdmin ? null : getStoredAttribution(),
          // What the customer told the rep. Never sent from a customer's session.
          ...(isAdmin ? {
            rep_source: repSource,
            ...(repSource === 'other' && repSourceNote.trim() ? { rep_source_note: repSourceNote.trim() } : {}),
          } : {}),
        }),
      });

      const orderData = await orderResponse.json();
      console.log('Order response:', orderData);

      if (!orderData.success) {
        throw new Error(orderData.message || 'שגיאה ביצירת ההזמנה');
      }

      setOrderId(orderData.order_id);
      console.log('Order created:', orderData.order_id);

      // A quote: straight to its page (no payment, no purchase measured). Without the link the order still stands,
      // and the success step says where to open it.
      if (paymentMethod === 'quote') {
        clearCart();
        const send = [quoteByMail && 'mail', quoteByWhatsApp && 'wa'].filter(Boolean).join(',');
        const target: string | null = orderData.quote_url ? orderData.quote_url + (send ? `&send=${send}` : '') : null;
        setQuoteUrl(target);
        setStep('success');
        setIsLoading(false);
        if (target) window.location.href = target;
        return;
      }

      // If phone order - redirect to success page with phone_order flag
      if (paymentMethod === 'phone_order') {
        clearCart();
        router.push(`/checkout/success?order_id=${orderData.order_id}&type=phone_order`);
        return;
      }

      // Amount to charge — ALWAYS the server-validated order total (formula
      // re-validated, coupon + shipping applied server-side), never the client
      // cart total, so the charge always equals the recorded order.
      const clientAmount = appliedCoupon ? finalTotal : subtotal;
      const serverTotal = Number(orderData.total);
      // If the shop priced the order HIGHER than the cart showed (a cart saved before a price change, a changed
      // formula, a rep's price from a session that has ended), nothing is charged yet: the cart takes the shop's
      // prices, the customer sees what changed, and the next press pays this same order. "Refresh the page" used to be
      // the answer, and it never fixed a cart saved in the browser: one customer placed 13 orders over 11 days.
      if (Number.isFinite(serverTotal) && serverTotal > clientAmount + 1) {
        const lines = repriceFromOrder(sentItems, orderData.prices);
        if (lines) {
          console.warn('The shop priced the order above the cart — showing its prices', { serverTotal, clientAmount, lines });
          setRepricedOrder({ orderId: orderData.order_id, total: serverTotal, lines, shape: orderShape });
          return;
        }
        console.warn('Server total exceeds displayed price — aborting payment', { serverTotal, clientAmount });
        setError('המחיר עודכן מאז שהוספתם את המוצר לעגלה. רעננו את העמוד כדי לראות את המחיר המעודכן ולבצע את ההזמנה מחדש.');
        return;
      }
      const amountToCharge = (Number.isFinite(serverTotal) && serverTotal > 0) ? serverTotal : clientAmount;

      console.log('Amount to charge (server-validated):', amountToCharge, { serverTotal, clientAmount });

      await startPayment(orderData.order_id, amountToCharge);

    } catch (err) {
      setError(err instanceof Error ? err.message : 'שגיאה לא צפויה');
    } finally {
      setIsLoading(false);
    }
  };

  // Poll for order status when in payment step
  useEffect(() => {
    if (step !== 'payment' || !orderId) return;

    const checkOrderStatus = async () => {
      try {
        const response = await fetch(`/api/checkout/order-status?order_id=${orderId}`);
        const data = await response.json();
        
        if (data.status === 'processing' || data.status === 'completed') {
          // Paid: go to the thank-you page, never the in-page success step. That
          // page is where the purchase is reported (Pixel, GA4, Ads, Vercel).
          // The iframe normally gets there first via meshulam-callback; this
          // poll only stopped winning the race because the edge cached
          // order-status for 5 minutes, and order-status is no-store now.
          clearCart();
          router.push(`/checkout/success?order_id=${orderId}`);
        } else if (data.status === 'failed' || data.status === 'cancelled') {
          setError('התשלום נכשל. נא לנסות שוב.');
          setStep('details');
        }
      } catch (err) {
        console.error('Error checking order status:', err);
      }
    };

    const interval = setInterval(checkOrderStatus, 3000);
    return () => clearInterval(interval);
  }, [step, orderId, clearCart, router]);

  if (!isHydrated) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin" />
      </div>
    );
  }

  // Success Step
  if (step === 'success' && isQuote) {
    return (
      <div className="min-h-screen bg-gray-50">
        <div className="container mx-auto px-4 py-16">
          <div className="max-w-md mx-auto text-center">
            <div className="w-20 h-20 bg-teal-50 rounded-full flex items-center justify-center mx-auto mb-6">
              <FileText className="w-10 h-10 text-teal-700" />
            </div>
            <h2 className="text-2xl font-bold mb-2">הצעת המחיר נשמרה</h2>
            {orderId && (
              <p className="text-gray-600 mb-6">הזמנה <strong>{orderId}</strong> · בסטטוס הצעת מחיר</p>
            )}
            {quoteUrl ? (
              <>
                <p className="text-sm text-gray-500 mb-4">פותח את ההצעה להורדה ולשליחה…</p>
                <a
                  href={quoteUrl}
                  className="inline-flex items-center gap-2 px-6 py-3 bg-black text-white rounded-lg hover:bg-gray-800 transition-colors"
                >
                  <FileText className="w-4 h-4" />
                  פתיחת הצעת המחיר
                </a>
              </>
            ) : (
              <p className="bg-amber-50 text-amber-800 p-4 rounded-lg mb-6 text-sm">
                דף ההצעה לא נפתח מכאן. אפשר לפתוח אותה ממסך ההזמנה במערכת — כפתור „הצעת מחיר”.
              </p>
            )}
            <div className="mt-6">
              <Link href="/" className="text-sm text-gray-600 underline hover:no-underline">חזרה לחנות</Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'success') {
    const isPhoneOrder = paymentMethod === 'phone_order';
    
    return (
      <div className="min-h-screen bg-gray-50">
        <div className="container mx-auto px-4 py-16">
          <div className="max-w-md mx-auto text-center">
            <div className={`w-20 h-20 ${isPhoneOrder ? 'bg-blue-100' : 'bg-green-100'} rounded-full flex items-center justify-center mx-auto mb-6`}>
              {isPhoneOrder ? (
                <Phone className="w-10 h-10 text-blue-600" />
              ) : (
                <CheckCircle className="w-10 h-10 text-green-600" />
              )}
            </div>
            <h1 className="text-2xl font-bold mb-4">
              {isPhoneOrder ? 'ההזמנה נשלחה בהצלחה!' : 'ההזמנה התקבלה בהצלחה!'}
            </h1>
            <p className="text-gray-600 mb-2">תודה על הרכישה שלך</p>
            {orderId && (
              <p className="text-gray-600 mb-4">מספר הזמנה: <strong>{orderId}</strong></p>
            )}
            {isPhoneOrder ? (
              <div className="bg-blue-50 text-blue-700 p-4 rounded-lg mb-8 text-sm">
                <p className="font-medium mb-2">📞 נציג יצור איתך קשר בהקדם</p>
                <p>ההזמנה שלך בהמתנה לתשלום. נציג שלנו יתקשר אליך להשלמת התשלום בטלפון.</p>
              </div>
            ) : (
              <p className="text-sm text-gray-500 mb-8">
                שלחנו לך אימייל עם פרטי ההזמנה. ניצור קשר בקרוב לתיאום המשלוח.
              </p>
            )}
            <Link 
              href="/"
              className="inline-flex items-center gap-2 px-6 py-3 bg-black text-white rounded-lg hover:bg-gray-800 transition-colors"
            >
              חזרה לחנות
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Payment Step (iframe)
  if (step === 'payment' && paymentUrl) {
    return (
      <div className="min-h-screen bg-gray-50">
        <div className="container mx-auto px-4 py-8">
          <div className="max-w-2xl mx-auto">
            <div className="flex items-center justify-between mb-6">
              <h1 className="text-2xl font-bold">תשלום מאובטח</h1>
              <div className="flex items-center gap-2 text-green-600">
                <ShieldCheck className="w-5 h-5" />
                <span className="text-sm">חיבור מאובטח SSL</span>
              </div>
            </div>
            
            <div className="bg-white rounded-lg shadow-sm overflow-hidden">
              <iframe
                src={paymentUrl}
                className="w-full h-[600px] border-0"
                allow="payment"
                title="תשלום"
              />
            </div>

            <div className="mt-4 text-center">
              <button
                onClick={() => setStep('details')}
                className="text-gray-500 hover:text-gray-700 text-sm"
              >
                ← חזרה לפרטי ההזמנה
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Empty Cart
  if (items.length === 0) {
    return (
      <div className="min-h-screen bg-gray-50">
        <div className="container mx-auto px-4 py-16">
          <div className="max-w-md mx-auto text-center">
            <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-6">
              <ShoppingBag className="w-10 h-10 text-gray-400" />
            </div>
            <h1 className="text-2xl font-bold mb-4">הסל שלך ריק</h1>
            <p className="text-gray-600 mb-8">הוסף מוצרים לסל כדי להמשיך לתשלום</p>
            <Link 
              href="/"
              className="inline-flex items-center gap-2 px-6 py-3 bg-black text-white rounded-lg hover:bg-gray-800 transition-colors"
            >
              <ArrowRight className="w-4 h-4" />
              חזרה לחנות
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Details Step (Form)
  return (
    <div className="min-h-screen bg-gray-50">
      <div className="container mx-auto px-4 py-8">
        <h1 className="text-2xl font-bold mb-8">השלמת הזמנה</h1>
        
        {error && (
          <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* Customer Details */}
            <div className="lg:col-span-2 space-y-6">
              {isAdmin && (
                <RepSourcePicker
                  value={repSource}
                  note={repSourceNote}
                  onChange={(value) => {
                    setRepSource(value);
                    if (error === REP_SOURCE_MISSING_MESSAGE) setError(null);
                  }}
                  onNoteChange={setRepSourceNote}
                />
              )}

              {/* Contact Info */}
              <div className="bg-white rounded-lg shadow-sm p-6">
                <h2 className="text-lg font-bold mb-4">פרטי התקשרות</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">שם פרטי *</label>
                    <input
                      type="text"
                      value={customerData.firstName}
                      onChange={(e) => setCustomerData({ ...customerData, firstName: e.target.value })}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-black focus:border-transparent"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">שם משפחה *</label>
                    <input
                      type="text"
                      value={customerData.lastName}
                      onChange={(e) => setCustomerData({ ...customerData, lastName: e.target.value })}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-black focus:border-transparent"
                      required
                    />
                  </div>
                  <div className="md:col-span-2">
                    <p className="text-xs text-gray-500">* לקבלת חשבונית על שם העסק, יש למלא את שם העסק בשדות שם פרטי ושם משפחה</p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">אימייל *</label>
                    <input
                      type="email"
                      value={customerData.email}
                      onChange={(e) => setCustomerData({ ...customerData, email: e.target.value })}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-black focus:border-transparent"
                      required={!isQuote}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">טלפון *</label>
                    <input
                      type="tel"
                      value={customerData.phone}
                      onChange={(e) => setCustomerData({ ...customerData, phone: e.target.value })}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-black focus:border-transparent"
                      dir="ltr"
                      required
                    />
                  </div>
                </div>
              </div>

              {/* Shipping Address */}
              <div className="bg-white rounded-lg shadow-sm p-6">
                <h2 className="text-lg font-bold mb-4">כתובת למשלוח</h2>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">כתובת (רחוב ומספר) *</label>
                    <input
                      type="text"
                      value={customerData.address}
                      onChange={(e) => setCustomerData({ ...customerData, address: e.target.value })}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-black focus:border-transparent"
                      required={!isQuote}
                    />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium mb-1">עיר *</label>
                      <input
                        type="text"
                        value={customerData.city}
                        onChange={(e) => setCustomerData({ ...customerData, city: e.target.value })}
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-black focus:border-transparent"
                        required={!isQuote}
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1">מיקוד</label>
                      <input
                        type="text"
                        value={customerData.postcode}
                        onChange={(e) => setCustomerData({ ...customerData, postcode: e.target.value })}
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-black focus:border-transparent"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">הערות להזמנה</label>
                    <textarea
                      value={customerData.notes}
                      onChange={(e) => setCustomerData({ ...customerData, notes: e.target.value })}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-black focus:border-transparent"
                      rows={3}
                      placeholder="הוראות מיוחדות למשלוח, קומה, קוד כניסה..."
                    />
                  </div>
                </div>
              </div>

              {/* Shipping Method */}
              <div className="bg-white rounded-lg shadow-sm p-6">
                <h2 className="text-lg font-bold mb-4">אופן משלוח</h2>
                <div className="space-y-3">
                  {shippingMethods.map((method) => (
                    <label
                      key={method.id}
                      className={`flex items-center justify-between p-4 border rounded-lg cursor-pointer transition-colors ${
                        selectedShipping === method.id
                          ? 'border-black bg-gray-50'
                          : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="radio"
                          name="shipping"
                          value={method.id}
                          checked={selectedShipping === method.id}
                          onChange={(e) => setSelectedShipping(e.target.value)}
                          className="w-4 h-4"
                        />
                        <Truck className="w-5 h-5 text-gray-500" />
                        <span>{method.title}</span>
                      </div>
                      <span className={method.cost === 0 ? 'text-green-600 font-medium' : ''}>
                        {method.cost === 0 ? 'חינם!' : formatPrice(method.cost)}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Payment Method Selection */}
              <div className="bg-white rounded-lg shadow-sm p-6">
                <h2 className="text-lg font-bold mb-4">אמצעי תשלום</h2>
                <div className="space-y-3">
                  {/* Credit Card */}
                  <label
                    className={`flex items-center justify-between p-4 border rounded-lg cursor-pointer transition-colors ${
                      paymentMethod === 'credit_card'
                        ? 'border-black bg-gray-50'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="payment_method"
                        value="credit_card"
                        checked={paymentMethod === 'credit_card'}
                        onChange={() => setPaymentMethod('credit_card')}
                        className="w-4 h-4"
                      />
                      <CreditCard className="w-5 h-5 text-gray-500" />
                      <span>כרטיס אשראי</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <ShieldCheck className="w-4 h-4 text-green-600" />
                      <span className="text-xs text-green-600">מאובטח</span>
                    </div>
                  </label>

                  {/* Bit */}
                  <label
                    className={`flex items-center justify-between p-4 border rounded-lg cursor-pointer transition-colors ${
                      paymentMethod === 'bit'
                        ? 'border-black bg-gray-50'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="payment_method"
                        value="bit"
                        checked={paymentMethod === 'bit'}
                        onChange={() => setPaymentMethod('bit')}
                        className="w-4 h-4"
                      />
                      <div className="w-5 h-5 flex items-center justify-center">
                        <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none">
                          <rect width="24" height="24" rx="4" fill="#3BA0FF"/>
                          <text x="50%" y="50%" dominantBaseline="middle" textAnchor="middle" fill="white" fontSize="10" fontWeight="bold">bit</text>
                        </svg>
                      </div>
                      <span>Bit</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <ShieldCheck className="w-4 h-4 text-green-600" />
                      <span className="text-xs text-green-600">מאובטח</span>
                    </div>
                  </label>

                  {/* Apple Pay - hidden until domain verification is complete
                  <label
                    className={`flex items-center justify-between p-4 border rounded-lg cursor-pointer transition-colors ${
                      paymentMethod === 'apple_pay'
                        ? 'border-black bg-gray-50'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="payment_method"
                        value="apple_pay"
                        checked={paymentMethod === 'apple_pay'}
                        onChange={() => setPaymentMethod('apple_pay')}
                        className="w-4 h-4"
                      />
                      <div className="w-5 h-5 flex items-center justify-center">
                        <svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor">
                          <path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"/>
                        </svg>
                      </div>
                      <span>Apple Pay</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <ShieldCheck className="w-4 h-4 text-green-600" />
                      <span className="text-xs text-green-600">מאובטח</span>
                    </div>
                  </label>
                  */}

                  {/* Google Pay */}
                  <label
                    className={`flex items-center justify-between p-4 border rounded-lg cursor-pointer transition-colors ${
                      paymentMethod === 'google_pay'
                        ? 'border-black bg-gray-50'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="payment_method"
                        value="google_pay"
                        checked={paymentMethod === 'google_pay'}
                        onChange={() => setPaymentMethod('google_pay')}
                        className="w-4 h-4"
                      />
                      <div className="w-5 h-5 flex items-center justify-center">
                        <svg viewBox="0 0 24 24" className="w-5 h-5">
                          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                        </svg>
                      </div>
                      <span>Google Pay</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <ShieldCheck className="w-4 h-4 text-green-600" />
                      <span className="text-xs text-green-600">מאובטח</span>
                    </div>
                  </label>
                  
                  {/* Phone Order */}
                  <label
                    className={`flex items-center justify-between p-4 border rounded-lg cursor-pointer transition-colors ${
                      paymentMethod === 'phone_order'
                        ? 'border-black bg-gray-50'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="payment_method"
                        value="phone_order"
                        checked={paymentMethod === 'phone_order'}
                        onChange={() => setPaymentMethod('phone_order')}
                        className="w-4 h-4"
                      />
                      <Phone className="w-5 h-5 text-gray-500" />
                      <span>תשלום דרך נציג</span>
                    </div>
                  </label>
                  
                  {paymentMethod === 'phone_order' && (
                    <div className="bg-blue-50 text-blue-700 text-sm p-3 rounded-lg">
                      📞 נציג שלנו יצור איתך קשר בהקדם להשלמת התשלום
                    </div>
                  )}

                  {/* Quote — reps only: saved as an order in the quote status, with its PDF to send */}
                  {isAdmin && (
                    <label
                      className={`flex items-center justify-between p-4 border rounded-lg cursor-pointer transition-colors ${
                        paymentMethod === 'quote'
                          ? 'border-black bg-gray-50'
                          : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="radio"
                          name="payment_method"
                          value="quote"
                          checked={paymentMethod === 'quote'}
                          onChange={() => setPaymentMethod('quote')}
                          className="w-4 h-4"
                        />
                        <FileText className="w-5 h-5 text-gray-500" />
                        <span>הצעת מחיר</span>
                      </div>
                      <span className="text-xs text-gray-500">נציגים בלבד</span>
                    </label>
                  )}

                  {isAdmin && paymentMethod === 'quote' && (
                    <div className="bg-teal-50 text-teal-800 text-sm p-3 rounded-lg space-y-2">
                      <p>ההזמנה תישמר בסטטוס „הצעת מחיר”, בלי תשלום. מיד אחר כך תיפתח ההצעה כ־PDF — עם כל מה שבסל, ההערות והשרטוטים.</p>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={quoteByMail}
                          onChange={(e) => setQuoteByMail(e.target.checked)}
                          className="w-4 h-4"
                        />
                        <span>לשלוח ללקוח במייל, עם ההצעה כקובץ PDF מצורף</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={quoteByWhatsApp}
                          onChange={(e) => setQuoteByWhatsApp(e.target.checked)}
                          className="w-4 h-4"
                        />
                        <span>לשלוח גם בוואטסאפ</span>
                      </label>
                    </div>
                  )}
                </div>
              </div>

              {/* Payment Options - Only show for credit card and Apple Pay */}
              {(paymentMethod === 'credit_card' || paymentMethod === 'apple_pay') && (
                <div className="bg-white rounded-lg shadow-sm p-6">
                  <h2 className="text-lg font-bold mb-1">מספר תשלומים</h2>
                  <p className="text-sm text-green-600 mb-4">✓ ללא ריבית על כל התשלומים</p>
                  
                  {/* Quick Options */}
                  <div className="grid grid-cols-3 gap-3 mb-4">
                    {[
                      { num: 1, label: 'תשלום אחד', sublabel: formatPrice(finalTotal) },
                      { num: 3, label: '3 תשלומים', sublabel: formatPrice(finalTotal / 3) + ' לחודש' },
                      { num: 6, label: '6 תשלומים', sublabel: formatPrice(finalTotal / 6) + ' לחודש' },
                    ].map(({ num, label, sublabel }) => (
                      <button
                        key={num}
                        type="button"
                        onClick={() => setSelectedPayments(num)}
                        className={`p-4 border-2 rounded-xl transition-all text-center ${
                          selectedPayments === num
                            ? 'border-primary bg-primary/5 shadow-sm'
                            : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                        }`}
                      >
                        <div className={`font-bold text-lg ${selectedPayments === num ? 'text-primary' : 'text-gray-900'}`}>
                          {label}
                        </div>
                        <div className="text-xs text-gray-500 mt-1">{sublabel}</div>
                      </button>
                    ))}
                  </div>
                  
                  {/* Custom Selection Dropdown */}
                  <div className="relative">
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      או בחר מספר תשלומים אחר:
                    </label>
                    <select
                      value={selectedPayments}
                      onChange={(e) => setSelectedPayments(Number(e.target.value))}
                      className="w-full p-3 border border-gray-200 rounded-lg bg-white appearance-none cursor-pointer hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                    >
                      {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((num) => (
                        <option key={num} value={num}>
                          {num === 1 
                            ? 'תשלום אחד' 
                            : `${num} תשלומים ללא ריבית - ${formatPrice(finalTotal / num)} לחודש`
                          }
                        </option>
                      ))}
                    </select>
                    <div className="absolute left-3 top-[calc(50%+10px)] -translate-y-1/2 pointer-events-none">
                      <svg className="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </div>
                  </div>
                  
                  {/* Selected Summary */}
                  {selectedPayments > 1 && (
                    <div className="mt-4 p-3 bg-gray-50 rounded-lg flex items-center justify-between">
                      <span className="text-gray-600">סה״כ לחודש:</span>
                      <span className="text-lg font-bold text-primary">{formatPrice(finalTotal / selectedPayments)}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Order Summary */}
            <div className="lg:col-span-1">
              <div className="bg-white rounded-lg shadow-sm p-6 sticky top-24">
                <h2 className="text-lg font-bold mb-4">סיכום הזמנה</h2>
                
                {/* Cart Items */}
                <div className="space-y-4 mb-4 max-h-96 overflow-auto">
                  {items.map((item) => (
                    <div key={cartLineKey(item)} className="border rounded-lg p-3">
                      <div className="flex gap-3">
                        <div className="relative w-16 h-16 bg-gray-100 rounded overflow-hidden flex-shrink-0">
                          {item.image?.sourceUrl ? (
                            <Image
                              src={item.image.sourceUrl}
                              alt={item.name}
                              fill
                              className="object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <ShoppingBag className="w-6 h-6 text-gray-300" />
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="text-sm font-medium line-clamp-2">{item.name}</h4>
                            <button
                              type="button"
                              onClick={() => removeItem(cartLineKey(item))}
                              className="text-gray-400 hover:text-red-500 transition-colors p-1"
                              title="הסר מוצר"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          {item.variation && (
                            <p className="text-xs text-gray-500">
                              {splitLineAttributes(item.variation.attributes, { width: item.adminFields?.width || String(item.formulaFields?.dimensions?.width ?? ''), depth: item.adminFields?.depth || String(item.formulaFields?.dimensions?.depth ?? ''), height: item.adminFields?.height || String(item.formulaFields?.dimensions?.height ?? '') }).keep.map((attr) => attr.value).join(' • ')}
                            </p>
                          )}

                          {/* Formula Pricing - custom dimensions */}
                          {item.formulaFields && (
                            <p className="text-xs text-gray-600 mt-1">
                              {[
                                item.formulaFields.dimensions.width != null && `${item.formulaFields.labels?.width || 'רוחב'}: ${item.formulaFields.dimensions.width}`,
                                item.formulaFields.dimensions.depth != null && `${item.formulaFields.labels?.depth || 'עומק'}: ${item.formulaFields.dimensions.depth}`,
                                item.formulaFields.dimensions.height != null && `${item.formulaFields.labels?.height || 'גובה'}: ${item.formulaFields.dimensions.height}`,
                              ].filter(Boolean).join(' / ')} ס״מ
                            </p>
                          )}

                          {/* Tambour Color */}
                          {item.adminFields?.tambourColor && (
                            <p className="text-xs text-gray-600 mt-1">
                              צבע טמבור: {item.adminFields.tambourColor}
                              {item.adminFields.tambourPrice && (
                                <span className="text-gray-400"> (+{item.adminFields.tambourPrice}₪)</span>
                              )}
                            </p>
                          )}
                          
                          {/* Glass Option */}
                          {item.adminFields?.glassOption && (
                            <p className="text-xs text-gray-600 mt-1">
                              {item.adminFields.glassLabel || 'תוספת זכוכית'}
                              {item.adminFields.glassPrice && (
                                <span className="text-gray-400"> (+{item.adminFields.glassPrice}₪)</span>
                              )}
                            </p>
                          )}
                          
                          {/* Bundle Discount Badge */}
                          {item.bundleDiscount && item.bundleDiscount > 0 && (
                            <div className="flex items-center gap-1.5 mt-1">
                              <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-700 text-[10px] font-semibold px-1.5 py-0.5 rounded">
                                <Sparkles className="w-3 h-3" />
                                {item.bundleDiscount}% הנחת באנדל
                              </span>
                              {item.originalPrice && (
                                <span className="text-[10px] text-gray-400 line-through">{item.originalPrice}</span>
                              )}
                            </div>
                          )}
                          
                          {item.adminFields && (
                            item.adminFields.width || 
                            item.adminFields.depth || 
                            item.adminFields.height || 
                            item.adminFields.freeComments || 
                            item.adminFields.uploadedFile ||
                            repPriceNotes(item.adminFields).length > 0
                          ) && (
                            <div className="text-xs text-blue-600 mt-1 space-y-0.5 bg-blue-50 p-2 rounded">
                              {/* Dimensions */}
                              {(item.adminFields.width || item.adminFields.depth || item.adminFields.height) && (
                                <p className="text-blue-700">
                                  📐 {[
                                    item.adminFields.width && `ר: ${item.adminFields.width}`,
                                    item.adminFields.depth && `ע: ${item.adminFields.depth}`,
                                    item.adminFields.height && `ג: ${item.adminFields.height}`
                                  ].filter(Boolean).join(' / ')}
                                </p>
                              )}
                              {repPriceNotes(item.adminFields).map((note) => (
                                <p key={note} className="text-blue-700">{note}</p>
                              ))}
                              {item.adminFields.freeComments && <p>📝 {item.adminFields.freeComments}</p>}
                              {item.adminFields.uploadedFileName && (
                                <a 
                                  href={item.adminFields.uploadedFile} 
                                  target="_blank" 
                                  rel="noopener noreferrer"
                                  className="text-blue-600 hover:underline block"
                                >
                                  📎 {item.adminFields.uploadedFileName}
                                </a>
                              )}
                            </div>
                          )}
                          
                          {/* Quantity Control */}
                          <div className="flex items-center justify-between mt-2">
                            <div className="flex items-center gap-2 border rounded">
                              <button
                                type="button"
                                onClick={() => updateQuantity(cartLineKey(item), item.quantity - 1)}
                                className="p-1 hover:bg-gray-100 transition-colors"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="text-sm w-6 text-center">{item.quantity}</span>
                              <button
                                type="button"
                                onClick={() => updateQuantity(cartLineKey(item), item.quantity + 1)}
                                className="p-1 hover:bg-gray-100 transition-colors"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                            <p className="text-sm font-bold">{item.price}</p>
                          </div>
                          
                          {/* Edit Link */}
                          <Link
                            href={`/product/${item.slug}`}
                            className="text-xs text-primary hover:underline inline-flex items-center gap-1 mt-2"
                          >
                            <Pencil className="w-3 h-3" />
                            ערוך מוצר
                          </Link>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Coupon Section */}
                <div className="border-t pt-4 mb-4">
                  {!appliedCoupon ? (
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Tag className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                        <input
                          type="text"
                          value={couponCode}
                          onChange={(e) => setCouponCode(e.target.value)}
                          placeholder="קוד קופון"
                          className="w-full pr-10 pl-3 py-2 text-base md:text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-black"
                          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), validateCoupon())}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => validateCoupon()}
                        disabled={isValidatingCoupon}
                        className="px-4 py-2 bg-gray-100 text-sm font-medium rounded-lg hover:bg-gray-200 transition-colors disabled:opacity-50"
                      >
                        {isValidatingCoupon ? <Loader2 className="w-4 h-4 animate-spin" /> : 'החל'}
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between bg-green-50 p-3 rounded-lg">
                      <div className="flex items-center gap-2">
                        <Tag className="w-4 h-4 text-green-600" />
                        <span className="text-sm text-green-700 font-medium">
                          {appliedCoupon.code} ({appliedCoupon.discountDisplay})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={removeCoupon}
                        className="text-red-500 hover:text-red-600 text-sm"
                      >
                        הסר
                      </button>
                    </div>
                  )}
                  {couponError && (
                    <p className="text-red-500 text-xs mt-2">{couponError}</p>
                  )}
                </div>

                <div className="border-t pt-4 space-y-2">
                  {/* Bundle Savings Info */}
                  {bundleSavings > 0 && (
                    <>
                      <div className="flex justify-between text-gray-500 text-sm">
                        <span>מחיר מלא</span>
                        <span className="line-through">{formatPrice(subtotal + bundleSavings)}</span>
                      </div>
                      <div className="flex justify-between text-amber-600 text-sm">
                        <span className="flex items-center gap-1">
                          <Sparkles className="w-3.5 h-3.5" />
                          הנחת באנדל
                        </span>
                        <span className="font-medium">-{formatPrice(bundleSavings)}</span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between text-gray-600">
                    <span>{bundleSavings > 0 ? 'סה״כ אחרי הנחה' : 'סה״כ מוצרים'}</span>
                    <span>{formatPrice(subtotal)}</span>
                  </div>
                  {appliedCoupon && (
                    <div className="flex justify-between text-green-600">
                      <span>הנחת קופון ({appliedCoupon.code})</span>
                      <span>-{formatPrice(discount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-gray-600">
                    <span>משלוח</span>
                    <span className="text-green-600">חינם</span>
                  </div>
                  <div className="border-t pt-2 flex justify-between font-bold text-lg">
                    <span>סה״כ לתשלום</span>
                    <span>{formatPrice(repriced ? repriced.total : finalTotal)}</span>
                  </div>
                </div>

                {/* Terms Agreement Checkbox */}
                <div className="mt-4 pt-4 border-t">
                  <label className="flex items-start gap-3 cursor-pointer group">
                    <input
                      type="checkbox"
                      checked={agreedToTerms}
                      onChange={(e) => setAgreedToTerms(e.target.checked)}
                      className="mt-1 w-4 h-4 rounded border-gray-300 text-black focus:ring-black cursor-pointer"
                      required={!isQuote}
                    />
                    <span className="text-sm text-gray-600 group-hover:text-gray-800">
                      קראתי ואני מסכים/ה ל
                      <Link 
                        href="/page/privacy-policy" 
                        target="_blank"
                        className="text-black underline hover:no-underline mx-1"
                      >
                        תקנון האתר ומדיניות הפרטיות
                      </Link>
                    </span>
                  </label>
                </div>

                {repriced && (
                  <div
                    role="status"
                    data-testid="checkout-repriced"
                    className="mt-4 p-4 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-sm space-y-2"
                  >
                    <p className="font-bold">המחיר עודכן לפי המחיר באתר</p>
                    {repriced.lines.length > 0 && (
                      <ul className="space-y-1">
                        {repriced.lines.map((l, i) => (
                          <li key={i}>
                            {l.name}: <strong>{formatPrice(l.now)}</strong>{' '}
                            <span className="text-amber-800/80">(בעגלה היה {formatPrice(l.was)})</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p>
                      הסכום לתשלום: <strong>{formatPrice(repriced.total)}</strong>. ההזמנה נשמרה, ואפשר להמשיך לתשלום.
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isLoading || !termsOk || repSourceMissing}
                  aria-describedby={repSourceMissing ? 'rep-source-hint' : undefined}
                  className="w-full mt-4 py-4 bg-black text-white rounded-lg font-medium hover:bg-gray-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      מעבד...
                    </>
                  ) : isQuote ? (
                    <>
                      <FileText className="w-5 h-5" />
                      יצירת הצעת מחיר
                    </>
                  ) : paymentMethod === 'phone_order' ? (
                    <>
                      <Phone className="w-5 h-5" />
                      שליחת הזמנה
                    </>
                  ) : repriced ? (
                    <>
                      <CreditCard className="w-5 h-5" />
                      המשך לתשלום · {formatPrice(repriced.total)}
                    </>
                  ) : (
                    <>
                      <CreditCard className="w-5 h-5" />
                      המשך לתשלום מאובטח
                    </>
                  )}
                </button>

                {repSourceMissing && (
                  <p id="rep-source-hint" className="mt-2 text-sm text-center text-amber-700">
                    כדי להמשיך,{' '}
                    <a href={`#${REP_SOURCE_ANCHOR}`} className="font-medium underline hover:no-underline">
                      סמנו איך הלקוח הגיע אלינו
                    </a>
                  </p>
                )}

                <div className="mt-4 flex items-center justify-center gap-2 text-xs text-gray-500">
                  {isQuote ? (
                    <span>
                      ללא תשלום · נשמר בסטטוס הצעת מחיר
                      {quoteByMail || quoteByWhatsApp ? ' · נשלח ללקוח מיד' : ''}
                    </span>
                  ) : paymentMethod === 'phone_order' ? (
                    <span>נציג יצור קשר להשלמת התשלום</span>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>תשלום מאובטח SSL</span>
                    </>
                  )}
                </div>

                {/*
                  The last thing seen before paying. Centred under the security
                  line so the two read as one block of reassurance, and capped
                  narrower than on the product page because this column is
                  narrow — a full-width strip here would dominate the summary.
                */}
                <div className="mt-4 pt-4 border-t border-gray-100">
                  <Image
                    src="/images/miluimnik-badge.webp"
                    alt="עסק של מילואימניק לפניך — אם קונים, אז מעסק במילואים"
                    width={728}
                    height={90}
                    sizes="(max-width: 768px) 90vw, 300px"
                    className="w-full max-w-[300px] h-auto rounded mx-auto"
                  />
                </div>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
