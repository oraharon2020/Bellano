'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Heart, Minus, Plus, Truck, ShieldCheck, CreditCard, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, HelpCircle, ZoomIn } from 'lucide-react';
import { ShareButtons } from '@/components/product/ShareButtons';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { useCartStore } from '@/lib/store/cart';
import { useWishlistStore } from '@/lib/store/wishlist';
import { useAdminStore } from '@/lib/store/admin';
import { AdminProductFields } from '@/components/product/AdminProductFields';
import { FormulaPricingPanel } from '@/components/product/FormulaPricingPanel';
import type { FormulaProductConfig, FormulaFieldsData } from '@/lib/formula-pricing';
import { ProductVideo } from '@/components/product/ProductVideo';
import { ProductHotspots } from '@/components/product/ProductHotspots';
import { ProductHomePhotos } from '@/components/product/ProductHomePhotos';
import { EditProductText } from '@/components/product/EditProductText';
import { ProductLightbox } from '@/components/product/ProductLightbox';
import { ColorSwatch, findSwatchByName } from '@/lib/woocommerce/api';
import { siteConfig, getWhatsAppLink } from '@/config/site';
import { isSoldOut, openingVariation } from '@/lib/sold-out';
import { useSignedInRep } from '@/components/products/useShownProducts';
import CompleteTheLook from '@/components/product/CompleteTheLook';
import { analytics } from '@/lib/analytics';

// Color mapping for visual display
const colorMap: Record<string, string> = {
  'לבן': '#FFFFFF',
  'לבן מט': '#FFFFFF',
  'שחור': '#000000',
  'שחור מט': '#1a1a1a',
  'אפור': '#808080',
  'אפור מט': '#6b6b6b',
  'אגוז': '#5D4037',
  'אגוז אמריקאי': '#6D4C41',
  'אלון': '#C4A35A',
  'אלון טבעי': '#D4B896',
  'אבן': '#B8B5A8',
  'עץ טבעי': '#DEB887',
  'טבעי': '#E8DCC4',
  'וונגה': '#3E2723',
  'אפור בטון': '#9E9E9E',
  'שמנת': '#FFFDD0',
  'בז\'': '#F5F5DC',
  'חום': '#8B4513',
  'זהב': '#FFD700',
  'כסף': '#C0C0C0',
  'ברונזה': '#CD7F32',
};

// Get color style
const getColorStyle = (colorName: string): React.CSSProperties => {
  const lowerName = colorName.toLowerCase();
  
  for (const [key, value] of Object.entries(colorMap)) {
    if (lowerName.includes(key.toLowerCase())) {
      return { backgroundColor: value };
    }
  }
  
  // Default gradient for unknown colors
  return { 
    background: 'linear-gradient(135deg, #DEB887 50%, #8B7355 50%)' 
  };
};

// Check if attribute is a color attribute
const isColorAttribute = (attrName: string): boolean => {
  const colorKeywords = ['צבע', 'color', 'colour', 'גוון'];
  return colorKeywords.some(keyword => attrName.toLowerCase().includes(keyword.toLowerCase()));
};

// Component for safely rendering HTML content (client-only)
function HtmlContent({ html, className }: { html: string; className?: string }) {
  const [mounted, setMounted] = useState(false);
  
  useEffect(() => {
    setMounted(true);
  }, []);
  
  if (!mounted) {
    // Return plain text version during SSR
    const plainText = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    return <p className={className}>{plainText}</p>;
  }
  
  return (
    <div 
      className={className}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

// Expandable short description — shows "קרא עוד" when content exceeds 4 lines
function ExpandableShortDescription({ html, className }: { html: string; className?: string }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [needsTruncation, setNeedsTruncation] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    // Compare rendered scrollHeight vs capped clientHeight to detect overflow
    setNeedsTruncation(el.scrollHeight > el.clientHeight + 2);
  }, [html]);

  return (
    <div className={className}>
      <div className="relative">
        <div
          ref={contentRef}
          className={`prose prose-sm max-w-none text-gray-600
            prose-p:my-2 prose-p:leading-relaxed prose-p:text-gray-600
            prose-li:my-0.5 prose-li:text-gray-600 prose-ul:my-2 prose-ol:my-2
            prose-strong:text-gray-900 prose-strong:font-semibold
            prose-a:text-primary prose-a:no-underline hover:prose-a:underline
            [&>*:first-child]:!mt-0 [&>*:last-child]:!mb-0
            [&_*]:!font-sans overflow-hidden transition-all duration-300 ${
            isExpanded ? 'max-h-[2000px]' : 'max-h-[6.5em]'
          }`}
          dangerouslySetInnerHTML={{ __html: html }}
        />
        {needsTruncation && !isExpanded && (
          <div className="absolute bottom-0 left-0 right-0 h-6 bg-gradient-to-t from-white to-transparent pointer-events-none" />
        )}
      </div>
      {needsTruncation && (
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          className="flex items-center gap-1 text-xs text-primary hover:text-primary/80 mt-1 transition-colors"
        >
          {isExpanded ? (
            <>
              <span>הצג פחות</span>
              <ChevronUp className="w-3 h-3" />
            </>
          ) : (
            <>
              <span>קרא עוד</span>
              <ChevronDown className="w-3 h-3" />
            </>
          )}
        </button>
      )}
    </div>
  );
}

interface WooVariation {
  id: number;
  price: string;
  regular_price: string;
  sale_price: string;
  on_sale: boolean;
  attributes: { name: string; option: string }[];
  image: { src: string; alt: string };
  stock_status?: string;
}

interface ProductAttribute {
  name: string;
  options: string[];
}

interface FAQItem {
  question: string;
  answer: string;
}

interface ProductVideoData {
  url: string;
  thumbnail: string | null;
  type: 'file' | 'youtube';
  youtubeId: string | null;
}

interface RelatedProductData {
  id: number;
  name: string;
  slug: string;
  price: string;
  regular_price?: string;
  image: string;
}

interface RelatedData {
  enabled: boolean;
  discount: number;
  products: RelatedProductData[];
  variation_bundles?: Record<string, {
    products: number[];
    discount: number | null;
  }> | null;
}

interface ProductPageClientProps {
  product: {
    id: string;
    databaseId: number;
    name: string;
    slug: string;
    description: string;
    shortDescription?: string;
    price: string;
    regularPrice?: string;
    salePrice?: string;
    onSale: boolean;
    availabilityType?: 'in_stock' | 'custom_order';
    /** WooCommerce's stock, apart from the availability type (lib/sold-out.ts). */
    stockStatus?: string;
    assemblyIncluded?: boolean;
    tambourColor?: { enabled: boolean; price: number } | null;
    glassOption?: { enabled: boolean; price: number; label: string; product_id?: number } | null;
    image?: { sourceUrl: string; altText?: string };
    galleryImages?: { sourceUrl: string; altText?: string }[];
    attributes?: {
      nodes: ProductAttribute[];
    };
  };
  variations?: WooVariation[];
  faqs?: FAQItem[];
  video?: ProductVideoData | null;
  swatches?: Record<string, ColorSwatch>;
  category?: { name: string; slug: string };
  relatedData?: RelatedData | null;
  formulaConfig?: FormulaProductConfig | null;
}

export function ProductPageClient({ product, variations = [], faqs = [], video = null, swatches = {}, category, relatedData, formulaConfig = null }: ProductPageClientProps) {
  const [selectedImage, setSelectedImage] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [selectedAttributes, setSelectedAttributes] = useState<Record<string, string>>({});
  const thumbnailsRef = useRef<HTMLDivElement>(null);
  
  // Admin fields state
  const [adminPrice, setAdminPrice] = useState<number | null>(null);
  const [adminFieldsData, setAdminFieldsData] = useState<any>(null);
  
  // Tambour color state
  const [tambourColor, setTambourColor] = useState<string>('');
  
  // Glass option state
  const [glassSelected, setGlassSelected] = useState<boolean>(false);

  // Formula pricing state (custom-dimension products)
  const [formulaData, setFormulaData] = useState<FormulaFieldsData | null>(null);

  const { addItem } = useCartStore();
  const { toggleItem, isInWishlist, isHydrated: wishlistHydrated } = useWishlistStore();
  const { setCurrentProductId } = useAdminStore();
  const isWishlisted = wishlistHydrated && isInWishlist(product.id);

  // Register product ID in admin store so AdminBar can link directly to WP edit page
  useEffect(() => {
    setCurrentProductId(product.databaseId);
    return () => setCurrentProductId(null);
  }, [product.databaseId, setCurrentProductId]);

  const wishlistItem = {
    id: product.id,
    databaseId: product.databaseId,
    name: product.name,
    slug: product.slug,
    price: product.price,
    regularPrice: product.regularPrice,
    salePrice: product.salePrice,
    onSale: product.onSale,
    image: product.image,
  };

  // Extract unique attributes - merge from product attributes AND variations
  const attributes = useMemo(() => {
    const attrMap = new Map<string, Set<string>>();
    
    // First, add attributes from product definition (this includes ALL attribute options)
    if (product.attributes?.nodes) {
      product.attributes.nodes.forEach(attr => {
        if (!attrMap.has(attr.name)) {
          attrMap.set(attr.name, new Set());
        }
        attr.options.forEach(opt => attrMap.get(attr.name)!.add(opt));
      });
    }
    
    // Then supplement/override with attributes from actual variations
    if (variations.length > 0) {
      variations.forEach(variation => {
        variation.attributes.forEach(attr => {
          // Normalize attribute name (remove "pa_" prefix if exists)
          const normalizedName = attr.name.replace(/^pa_/, '');
          
          // Find matching attribute in our map (case-insensitive)
          let matchedKey = Array.from(attrMap.keys()).find(
            key => key.toLowerCase() === normalizedName.toLowerCase() || 
                   key.toLowerCase() === attr.name.toLowerCase()
          );
          
          if (!matchedKey) {
            matchedKey = attr.name;
            attrMap.set(matchedKey, new Set());
          }
          
          attrMap.get(matchedKey)!.add(attr.option);
        });
      });
    }
    
    return Array.from(attrMap.entries()).map(([name, options]) => ({
      name,
      options: Array.from(options),
    }));
  }, [variations, product.attributes]);

  // Initialize selected attributes: those of the first variation still in stock (lib/sold-out.ts), else the first of
  // each list — opening on a sold-out size would greet the customer with "אזל מהמלאי" for a product that sells.
  useEffect(() => {
    if (attributes.length > 0 && Object.keys(selectedAttributes).length === 0) {
      const opening = openingVariation(variations);
      const initial: Record<string, string> = {};
      attributes.forEach(attr => {
        if (attr.options.length > 0) {
          // The variation's value under this list's name, matched as selectedVariation matches it.
          const value = opening?.attributes.find(a =>
            a.name.toLowerCase() === attr.name.toLowerCase() ||
            a.name.replace(/^pa_/, '').toLowerCase() === attr.name.toLowerCase()
          )?.option;
          initial[attr.name] = value && attr.options.includes(value) ? value : attr.options[0];
        }
      });
      setSelectedAttributes(initial);
    }
  }, [attributes, selectedAttributes, variations]);

  // Find matching variation based on selected attributes
  const selectedVariation = useMemo(() => {
    if (!variations.length) return null;
    
    return variations.find(variation => {
      // Filter out empty attributes (any option allowed)
      const relevantAttrs = variation.attributes.filter(attr => attr.option && attr.option.trim() !== '');
      
      return relevantAttrs.every(attr => {
        // Try to match with normalized names
        const normalizedName = attr.name.replace(/^pa_/, '');
        const matchedValue = selectedAttributes[attr.name] || 
                            selectedAttributes[normalizedName] ||
                            Object.entries(selectedAttributes).find(
                              ([key]) => key.toLowerCase() === normalizedName.toLowerCase() ||
                                         key.toLowerCase() === attr.name.toLowerCase()
                            )?.[1];
        return matchedValue === attr.option;
      });
    });
  }, [variations, selectedAttributes]);

  // Sold out (lib/sold-out.ts): the product, or the colour/size chosen — one can run out while the others still sell.
  // A customer cannot add it; a signed-in rep still can (for a piece that is due back), as the checkout lets a rep order it.
  const isRep = useSignedInRep();
  const productSoldOut = isSoldOut(product.stockStatus);
  const soldOut = productSoldOut || isSoldOut(selectedVariation?.stock_status);
  const buyLocked = soldOut && !isRep;

  // Formula config of the selected variation (null = regular pricing)
  const activeFormula = useMemo(() => {
    if (!formulaConfig?.enabled || !formulaConfig.variations?.length || !selectedVariation) {
      return null;
    }
    return formulaConfig.variations.find(v => v.variation_id === selectedVariation.id) || null;
  }, [formulaConfig, selectedVariation]);

  // Clear stale formula price when switching to a variation without a formula
  useEffect(() => {
    if (!activeFormula) setFormulaData(null);
  }, [activeFormula]);

  // Get current price (formula > variation > product)
  const currentPrice = activeFormula && formulaData
    ? `${formulaData.price} ₪`
    : selectedVariation
    ? `${selectedVariation.price} ₪`
    : product.price;

  const currentRegularPrice = selectedVariation?.regular_price
    ? `${selectedVariation.regular_price} ₪`
    : product.regularPrice;

  // Build gallery images including variation images - memoize to prevent recreation
  // Deduplicate images by URL to avoid showing same image multiple times
  const allImages = useMemo(() => {
    const galleryImages = product.galleryImages || [];
    const variationImages = variations
      .filter(v => v.image?.src)
      .map(v => ({ sourceUrl: v.image.src, altText: v.image.alt }));
    
    const images = product.image 
      ? [product.image, ...galleryImages, ...variationImages.filter(vi => 
          !galleryImages.some(gi => gi.sourceUrl === vi.sourceUrl) && 
          vi.sourceUrl !== product.image?.sourceUrl
        )]
      : [...galleryImages, ...variationImages];
    
    // Deduplicate by extracting base URL (remove query params and resize variations)
    const getBaseUrl = (url: string) => {
      // Remove query params and common image processing suffixes
      return url.split('?')[0].replace(/-\d+x\d+\./, '.');
    };
    
    const seen = new Set<string>();
    const uniqueImages = images.filter(img => {
      if (!img.sourceUrl) return false;
      const baseUrl = getBaseUrl(img.sourceUrl);
      if (seen.has(baseUrl)) return false;
      seen.add(baseUrl);
      return true;
    });
    
    return uniqueImages;
  }, [product.image, product.galleryImages, variations]);

  // Update main image when variation changes - only if user hasn't manually selected
  const [manualImageSelect, setManualImageSelect] = useState(false);
  
  // Helper to get base URL for comparison
  const getBaseUrl = (url: string) => {
    return url.split('?')[0].replace(/-\d+x\d+\./, '.');
  };
  
  useEffect(() => {
    if (selectedVariation?.image?.src && !manualImageSelect) {
      const variationBaseUrl = getBaseUrl(selectedVariation.image.src);
      const variationImageIndex = allImages.findIndex(
        img => img.sourceUrl && getBaseUrl(img.sourceUrl) === variationBaseUrl
      );
      if (variationImageIndex !== -1) {
        setSelectedImage(variationImageIndex);
      }
    }
  }, [selectedVariation, allImages, manualImageSelect]);

  // Reset manual select when attributes change
  useEffect(() => {
    setManualImageSelect(false);
  }, [selectedAttributes]);

  // Track view_item - Vercel Analytics + Meta Pixel ViewContent + GA4
  useEffect(() => {
    const priceValue = parseFloat(product.price.replace(/[^\d.]/g, '')) || 0;
    analytics.viewProduct({
      productId: product.databaseId,
      productName: product.name,
      price: priceValue,
      category: category?.name,
    });

    // Meta Pixel ViewContent (catalog-compatible product id)
    if (typeof window !== 'undefined' && (window as any).fbq) {
      (window as any).fbq('track', 'ViewContent', {
        content_name: product.name,
        content_ids: [product.databaseId.toString()],
        content_type: 'product',
        value: priceValue,
        currency: 'ILS',
      });
    }

    // GA4 view_item
    if (typeof window !== 'undefined' && (window as any).gtag) {
      (window as any).gtag('event', 'view_item', {
        currency: 'ILS',
        value: priceValue,
        items: [{
          item_id: product.databaseId.toString(),
          item_name: product.name,
          price: priceValue,
        }],
      });
    }
  }, [product.databaseId, product.name, product.price, category?.name]);

  // Handle thumbnail click
  const handleThumbnailClick = (index: number) => {
    setSelectedImage(index);
    setManualImageSelect(true);
  };

  const handleAddToCart = () => {
    if (buyLocked) return;
    const variationName = Object.entries(selectedAttributes)
      .map(([key, value]) => `${key}: ${value}`)
      .join(' / ');
    
    // Calculate tambour price addition
    const tambourPriceAdd = tambourColor.trim() && product.tambourColor?.enabled 
      ? product.tambourColor.price 
      : 0;
    
    // Calculate glass price addition
    const glassPriceAdd = glassSelected && product.glassOption?.enabled 
      ? product.glassOption.price 
      : 0;
    
    // Price priority: admin override (now formula-aware, see variationPrice
    // passed to AdminProductFields) → formula custom-dimension price → regular.
    /*
     * The admin override, and the rep's fields, count only for a rep signed in at the moment of adding. In a browser
     * left in rep mode the rep panel reports its price as the page loads, before AdminSessionGuard finds the session
     * over and signs out. That price stayed in this page's state and went into the cart of whoever was using the
     * browser, below the shop's price. The order then raised it (the theme's order-price-guard.php) and the checkout
     * refused payment, every time, even after the line was removed and added again from the same page. Found
     * 23/11/2026 while chasing a Bellano customer whose orders kept coming in below the shop's price. A rep who
     * signs in again gets a fresh price: the panel reports one whenever isAdmin turns on.
     */
    const formulaBase = activeFormula && formulaData ? formulaData.price : null;
    const signedInRep = useAdminStore.getState().isAdmin;
    const repPrice = signedInRep ? adminPrice : null;
    const repFields = signedInRep ? adminFieldsData : null;
    const basePrice = repPrice !== null
      ? repPrice
      : formulaBase !== null
      ? formulaBase
      : parseFloat(currentPrice.replace(/[^\d.]/g, '')) || 0;
    // Glass is charged as a SEPARATE cart/order line (see adminFields below),
    // so it is NOT folded into the product line price here.
    const finalPriceValue = basePrice + tambourPriceAdd;
    const finalPrice = `${finalPriceValue} ₪`;
    const priceValue = finalPriceValue;
    
    // Track Add to Cart - Facebook Pixel
    if (typeof window !== 'undefined' && (window as any).fbq) {
      (window as any).fbq('track', 'AddToCart', {
        content_name: product.name,
        content_ids: selectedVariation?.id
          ? [selectedVariation.id.toString(), product.databaseId.toString()]
          : [product.databaseId.toString()],
        content_type: 'product',
        value: priceValue * quantity,
        currency: 'ILS',
      });
    }
    
    // Track Add to Cart - Google Analytics 4 + Google Ads
    if (typeof window !== 'undefined' && (window as any).gtag) {
      // GA4 event
      (window as any).gtag('event', 'add_to_cart', {
        currency: 'ILS',
        value: priceValue * quantity,
        items: [{
          item_id: (selectedVariation?.id || product.databaseId).toString(),
          item_group_id: selectedVariation?.id ? product.databaseId.toString() : undefined,
          item_name: product.name,
          price: priceValue,
          quantity: quantity,
        }],
      });
      
      // Google Ads Conversion
      (window as any).gtag('event', 'conversion', {
        send_to: `${siteConfig.analytics.googleAds}/${siteConfig.analytics.googleAdsAddToCartLabel}`,
        value: priceValue * quantity,
        currency: 'ILS',
      });
    }

    // Track Add to Cart - Vercel Analytics
    analytics.addToCart({
      productId: product.databaseId,
      productName: product.name,
      price: priceValue,
      quantity: quantity,
      category: category?.name,
    });
    
    const adminFieldsToSave = {
      ...(repFields ? {
        width: repFields.width,
        depth: repFields.depth,
        height: repFields.height,
        additionalFee: repFields.additionalFee,
        additionalFeeReason: repFields.additionalFeeReason,
        discountType: repFields.discountType,
        discountValue: repFields.discountValue,
        freeComments: repFields.freeComments,
        uploadedFile: repFields.uploadedFile,
        uploadedFileName: repFields.uploadedFileName,
        ...(repFields.upgrades?.length ? { upgrades: repFields.upgrades } : {}),
      } : {}),
      originalPrice: currentPrice,
      finalPrice: finalPrice,
      // Tambour color data
      ...(tambourColor.trim() ? {
        tambourColor: tambourColor.trim(),
        tambourPrice: tambourPriceAdd,
      } : {}),
      // Glass option data — becomes a separate line item at checkout
      ...(glassSelected && product.glassOption?.enabled ? {
        glassOption: true,
        glassLabel: product.glassOption.label,
        glassPrice: glassPriceAdd,
        glassProductId: product.glassOption.product_id,
      } : {}),
    };
    
    // Always use addItem - it handles duplicates by increasing quantity
    addItem({
      id: product.id,
      databaseId: product.databaseId,
      name: product.name,
      slug: product.slug,
      price: finalPrice,
      image: selectedVariation?.image 
        ? { sourceUrl: selectedVariation.image.src, altText: selectedVariation.image.alt }
        : product.image,
      variation: selectedVariation ? {
        id: selectedVariation.id,
        name: variationName || 'ללא וריאציה',
        attributes: Object.entries(selectedAttributes).map(([name, value]) => ({ name, value })),
      } : undefined,
      adminFields: Object.keys(adminFieldsToSave).length > 2 ? adminFieldsToSave : undefined,
      formulaFields: activeFormula && formulaData ? formulaData : undefined,
    }, quantity);
  };

  // Discount display. For formula products the base price is the variation's
  // active (sale) price, so the "before" price is the same formula total with
  // the regular base — current formula price + (regular − sale) of the variation
  // (extras are identical; only the base term differs).
  const varRegular = selectedVariation ? parseFloat((selectedVariation.regular_price || '0').replace(/[^\d.]/g, '')) : 0;
  const varSale = selectedVariation ? parseFloat((selectedVariation.sale_price || selectedVariation.price || '0').replace(/[^\d.]/g, '')) : 0;
  const variationOnSale = !!selectedVariation?.on_sale && varRegular > varSale && varSale > 0;

  const formulaBeforePrice = (formulaData && variationOnSale)
    ? formulaData.price + (varRegular - varSale)
    : null;

  const hasDiscount = formulaData
    ? formulaBeforePrice !== null
    : ((selectedVariation?.on_sale || product.onSale) && !!currentRegularPrice);

  const beforePriceDisplay = formulaData
    ? (formulaBeforePrice !== null ? `${formulaBeforePrice} ₪` : '')
    : currentRegularPrice;

  const discountPercentage = hasDiscount && beforePriceDisplay
    ? Math.round(
        ((parseFloat(beforePriceDisplay.replace(/[^\d.]/g, '')) -
          parseFloat(currentPrice.replace(/[^\d.]/g, ''))) /
          parseFloat(beforePriceDisplay.replace(/[^\d.]/g, ''))) *
          100
      )
    : 0;

  const [activeTab, setActiveTab] = useState<'description' | 'specs'>('description');

  return (
    <div className="bg-white">
      {/* Breadcrumb */}
      <div className="border-b">
        <div className="container mx-auto px-4 py-3">
          <nav className="text-xs text-gray-500 flex items-center gap-1.5">
            <Link href="/" className="hover:text-black">דף הבית</Link>
            <span>/</span>
            {category?.slug ? (
              <Link href={`/category/${category.slug}`} className="hover:text-black">{category.name}</Link>
            ) : (
              <Link href="/categories" className="hover:text-black">מוצרים</Link>
            )}
            <span>/</span>
            <span className="text-gray-900">{product.name}</span>
          </nav>
        </div>
      </div>

      {/* Main Product Section */}
      <div className="container mx-auto px-4 py-4 md:py-6 lg:py-10">
        <div className="flex flex-col lg:grid lg:grid-cols-2 gap-6 md:gap-8 lg:gap-16">
          
          {/* Image Gallery */}
          <div>
            {/* Main Image - Square, no background, rounded corners */}
            <div
              className="relative aspect-square rounded-2xl overflow-hidden mb-3 md:mb-4 cursor-zoom-in"
              onClick={() => {
                setLightboxIndex(selectedImage);
                setLightboxOpen(true);
              }}
            >
              {allImages[selectedImage]?.sourceUrl && (
                <Image
                  src={allImages[selectedImage].sourceUrl}
                  alt={allImages[selectedImage].altText || product.name}
                  fill
                  className="object-contain"
                  priority
                  fetchPriority="high"
                  sizes="(max-width: 768px) 100vw, 50vw"
                  quality={75}
                />
              )}
              {hasDiscount && discountPercentage > 0 && (
                <span className="absolute top-3 right-3 bg-red-500 text-white text-xs px-2 py-1 rounded">
                  -{discountPercentage}%
                </span>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex(selectedImage);
                  setLightboxOpen(true);
                }}
                aria-label="הגדלת תמונה"
                className="absolute bottom-3 left-3 z-10 w-9 h-9 rounded-full bg-white/85 hover:bg-white text-gray-800 shadow-md flex items-center justify-center"
              >
                <ZoomIn className="w-5 h-5" />
              </button>
              {allImages[selectedImage]?.sourceUrl && (
                <ProductHotspots
                  productId={product.databaseId}
                  imageUrl={allImages[selectedImage].sourceUrl}
                  imageIndex={selectedImage}
                />
              )}
            </div>

            {/* Thumbnails Slider */}
            {allImages.length > 1 && (
              <div className="relative group">
                {/* Right Arrow - scrolls right (shows more from right side) */}
                <button
                  onClick={() => {
                    if (thumbnailsRef.current) {
                      thumbnailsRef.current.scrollBy({ left: 200, behavior: 'smooth' });
                    }
                  }}
                  className="absolute -right-2 top-1/2 -translate-y-1/2 z-10 w-8 h-8 bg-white hover:bg-gray-100 rounded-full shadow-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                
                {/* Left Arrow - scrolls left (shows more from left side) */}
                <button
                  onClick={() => {
                    if (thumbnailsRef.current) {
                      thumbnailsRef.current.scrollBy({ left: -200, behavior: 'smooth' });
                    }
                  }}
                  className="absolute -left-2 top-1/2 -translate-y-1/2 z-10 w-8 h-8 bg-white hover:bg-gray-100 rounded-full shadow-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                {/* Thumbnails Container - touch friendly */}
                <div 
                  ref={thumbnailsRef}
                  className="flex flex-row-reverse gap-2 overflow-x-auto scrollbar-hide px-2 py-2 scroll-smooth touch-pan-x"
                  style={{ 
                    scrollbarWidth: 'none', 
                    msOverflowStyle: 'none',
                    WebkitOverflowScrolling: 'touch'
                  }}
                >
                  {allImages.map((img, index) => (
                    <button
                      key={`thumb-${index}-${img.sourceUrl}`}
                      type="button"
                      onClick={() => handleThumbnailClick(index)}
                      className={`relative aspect-square w-16 md:w-20 flex-shrink-0 rounded-xl overflow-hidden transition-all cursor-pointer ${
                        selectedImage === index 
                          ? 'ring-2 ring-black ring-offset-1' 
                          : 'hover:ring-2 hover:ring-gray-300 hover:ring-offset-1'
                      }`}
                    >
                      {img.sourceUrl && (
                        <Image
                          src={img.sourceUrl}
                          alt={img.altText || `תמונה ${index + 1}`}
                          fill
                          className="object-contain pointer-events-none"
                          sizes="80px"
                          loading="lazy"
                          quality={70}
                          draggable={false}
                        />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Product Info */}
          <div>
            {/* Title */}
            <div className="flex items-start justify-between gap-2 mb-1 md:mb-2">
              <h1 className="text-lg md:text-xl lg:text-2xl font-medium text-gray-900">
                {product.name}
              </h1>
              {/* Badges */}
              <div className="flex flex-col md:flex-row gap-1 shrink-0">
                {/* Availability Badge: the availability type (ready / made to order), unless WooCommerce says the piece
                    or the chosen colour/size is sold out — "במלאי" beside a sold-out piece is what started 29/11/2026. */}
                <span 
                  className={`text-xs font-medium px-2 py-1 rounded-full text-center ${
                    soldOut
                      ? 'bg-gray-200 text-gray-700'
                      : product.availabilityType === 'custom_order' 
                      ? 'bg-amber-100 text-amber-700' 
                      : 'bg-green-100 text-green-700'
                  }`}
                >
                  {soldOut ? 'אזל מהמלאי' : product.availabilityType === 'custom_order' ? 'בהזמנה אישית' : 'במלאי'}
                </span>
                {/* Assembly Badge */}
                <span 
                  className={`text-xs font-medium px-2 py-1 rounded-full text-center ${
                    product.assemblyIncluded !== false 
                      ? 'bg-blue-100 text-blue-700' 
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {product.assemblyIncluded !== false ? 'מגיע מורכב' : 'נדרש הרכבה'}
                </span>
              </div>
            </div>
            
            <p className="text-xs text-gray-400 mb-3 md:mb-4">מק״ט: {product.databaseId}</p>

            <div className="mb-3 md:mb-4">
              <ProductHomePhotos productId={product.databaseId} />
            </div>

            {/* Price */}
            <div className="mb-3 md:mb-4">
              <div className="flex items-baseline gap-2">
                <span className="text-xl md:text-2xl font-semibold">{currentPrice}</span>
                {hasDiscount && beforePriceDisplay && (
                  <span className="text-sm text-gray-400 line-through">{beforePriceDisplay}</span>
                )}
              </div>
              
              {/* Installments info */}
              {(() => {
                const priceNum = parseFloat(currentPrice.replace(/[^\d.]/g, ''));
                if (priceNum >= 300) {
                  const installments = 12;
                  const monthlyPayment = Math.ceil(priceNum / installments);
                  return (
                    <div className="flex items-center gap-2 mt-2 text-sm text-gray-600">
                      <span className="bg-black text-white text-xs font-medium px-1.5 py-0.5 rounded">
                        x{installments}
                      </span>
                      <span>תשלומים ללא ריבית.</span>
                      <span className="text-gray-400">|</span>
                      <span>כ-₪{monthlyPayment.toLocaleString()} לחודש</span>
                    </div>
                  );
                }
                return null;
              })()}
            </div>

            {/* Short Description */}
            {product.shortDescription && (
              <>
                <ExpandableShortDescription
                  html={product.shortDescription}
                  className="mb-4 md:mb-6 [&_*]:!font-sans"
                />
              </>
            )}
            <EditProductText productId={product.databaseId} field="short_description" />

            {/* Variations */}
            <div className="space-y-4 md:space-y-5 mb-4 md:mb-6">
              {attributes.map((attr) => {
                const isColor = isColorAttribute(attr.name);
                
                return (
                  <div key={attr.name}>
                    <label className="block text-xs font-medium text-gray-700 mb-2">
                      {attr.name}: {selectedAttributes[attr.name] || ''}
                    </label>
                    
                    {isColor ? (
                      <div className="flex flex-wrap gap-2">
                        {attr.options.map((option) => {
                          const swatch = findSwatchByName(swatches, option);
                          const hasSwatchImage = swatch?.image;
                          
                          return (
                            <button
                              key={option}
                              onClick={() => setSelectedAttributes(prev => ({ ...prev, [attr.name]: option }))}
                              className={`w-8 h-8 rounded-full transition overflow-hidden border border-gray-200 shadow-sm ${
                                selectedAttributes[attr.name] === option
                                  ? 'ring-2 ring-offset-1 ring-black'
                                  : 'ring-1 ring-gray-300 hover:ring-gray-400'
                              }`}
                              style={hasSwatchImage ? undefined : getColorStyle(option)}
                              title={option}
                            >
                              {hasSwatchImage && (
                                <Image
                                  src={swatch.image!}
                                  alt={option}
                                  width={32}
                                  height={32}
                                  className="w-full h-full object-cover"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <select
                        value={selectedAttributes[attr.name] || ''}
                        onChange={(e) => setSelectedAttributes(prev => ({ ...prev, [attr.name]: e.target.value }))}
                        className="w-full max-w-xs text-sm border border-gray-300 rounded px-3 py-2 focus:outline-none focus:border-black"
                      >
                        {attr.options.map((option) => (
                          <option key={option} value={option}>{option}</option>
                        ))}
                      </select>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Formula Pricing - dimension sliders (only for enabled products) */}
            {activeFormula && (
              <FormulaPricingPanel
                config={activeFormula.config}
                showDepth={!!formulaConfig?.show_depth}
                showHeight={!!formulaConfig?.show_height}
                roundTo={formulaConfig?.round_to ?? 0}
                labels={formulaConfig?.labels}
                displayStyle={formulaConfig?.display_style}
                onChange={setFormulaData}
              />
            )}

            {/* Admin Fields - Only visible to admins/sales reps */}
            <AdminProductFields
              basePrice={parseFloat(product.price?.replace(/[^\d.]/g, '') || '0')}
              variationPrice={
                activeFormula && formulaData
                  ? formulaData.price
                  : selectedVariation
                  ? parseFloat(selectedVariation.price || '0')
                  : undefined
              }
              productImage={product.image?.sourceUrl || product.galleryImages?.[0]?.sourceUrl}
              productName={product.name}
              onPriceChange={(newPrice, data) => {
                setAdminPrice(newPrice);
                setAdminFieldsData(data);
              }}
            />

            {/* Tambour Color Option */}
            {product.tambourColor?.enabled && (
              <div className="mb-4 md:mb-6">
                <div className="flex items-center gap-2 mb-2">
                  <label className="text-xs font-medium text-gray-700">
                    צבע טמבור מיוחד
                    <span className="text-gray-400 font-normal mr-2">
                      (+{product.tambourColor.price.toLocaleString()}₪)
                    </span>
                  </label>
                  <div className="group relative">
                    <HelpCircle className="w-4 h-4 text-gray-400 cursor-help" />
                    <div className="absolute bottom-full right-0 mb-2 w-64 p-3 bg-gray-900 text-white text-xs rounded-lg opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 z-50 shadow-lg">
                      <p className="mb-2">ניתן לצבוע את המוצר בכל צבע מפלטת טמבור.</p>
                      <p className="mb-2">בחרו צבע מהמניפה והקלידו את מספר הצבע.</p>
                      <a 
                        href="https://tambour.co.il/color-fan/color-chart/" 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="text-blue-300 hover:text-blue-200 underline"
                      >
                        למניפת הצבעים של טמבור ←
                      </a>
                      <div className="absolute bottom-0 right-4 transform translate-y-full">
                        <div className="border-8 border-transparent border-t-gray-900"></div>
                      </div>
                    </div>
                  </div>
                </div>
                <input
                  type="text"
                  value={tambourColor}
                  onChange={(e) => setTambourColor(e.target.value)}
                  placeholder="הקלד מספר צבע (לדוגמה: 2534)"
                  className="w-full max-w-xs text-sm border border-gray-300 rounded px-3 py-2 focus:outline-none focus:border-black"
                  dir="rtl"
                />
                <p className="mt-1.5 text-xs text-gray-400">
                  אופציונלי - השאר ריק אם לא צריך צבע מיוחד | 
                  <a 
                    href="https://tambour.co.il/color-fan/color-chart/" 
                    target="_blank" 
                    rel="noopener noreferrer"
                    className="text-gray-500 hover:text-black underline mr-1"
                  >
                    צפה במניפת הצבעים
                  </a>
                </p>
              </div>
            )}

            {/* Glass Option */}
            {product.glassOption?.enabled && (
              <div className="mb-4 md:mb-6">
                <label className="flex items-center gap-3 cursor-pointer p-3 border border-gray-200 rounded-lg hover:border-gray-300 transition-colors">
                  <input
                    type="checkbox"
                    checked={glassSelected}
                    onChange={(e) => setGlassSelected(e.target.checked)}
                    className="w-5 h-5 accent-black cursor-pointer"
                  />
                  <span className="text-sm text-gray-700">
                    {product.glassOption.label}
                    <span className="text-gray-400 font-normal mr-2">
                      (+{product.glassOption.price.toLocaleString()}₪)
                    </span>
                  </span>
                </label>
              </div>
            )}

            {/* Add to Cart */}
            <div className="flex items-center gap-2 md:gap-3 mb-4 md:mb-6">
              {/* Quantity */}
              <div className="flex items-center border border-gray-300 rounded" role="group" aria-label="כמות">
                <button
                  className="w-11 h-11 flex items-center justify-center text-gray-500 hover:text-black"
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  aria-label="הפחת כמות"
                >
                  <Minus className="w-3 h-3 md:w-3.5 md:h-3.5" />
                </button>
                <span className="w-8 md:w-10 text-center text-sm" aria-live="polite">{quantity}</span>
                <button
                  className="w-11 h-11 flex items-center justify-center text-gray-500 hover:text-black"
                  onClick={() => setQuantity(quantity + 1)}
                  aria-label="הוסף כמות"
                >
                  <Plus className="w-3 h-3 md:w-3.5 md:h-3.5" />
                </button>
              </div>

              {/* Add to Cart Button — locked for a customer when sold out; a rep sees it open, and the note below says why */}
              <Button 
                className={`flex-1 h-10 md:h-9 text-sm ${buyLocked ? 'bg-gray-400 hover:bg-gray-400 cursor-not-allowed' : 'bg-black hover:bg-gray-800'}`}
                onClick={handleAddToCart}
                disabled={buyLocked}
              >
                {buyLocked ? 'אזל מהמלאי' : 'הוספה לסל'}
              </Button>

              {/* Wishlist */}
              <button 
                className={`w-11 h-11 flex items-center justify-center border rounded transition-colors ${
                  isWishlisted 
                    ? 'border-red-500 bg-red-50' 
                    : 'border-gray-300 hover:border-gray-400'
                }`}
                onClick={() => toggleItem(wishlistItem)}
                aria-label={isWishlisted ? 'הסר מהמועדפים' : 'הוסף למועדפים'}
                aria-pressed={isWishlisted}
              >
                <Heart className={`w-4 h-4 transition-colors ${
                  isWishlisted 
                    ? 'fill-red-500 text-red-500' 
                    : 'text-gray-500'
                }`} />
              </button>

              {/* Share */}
              <ShareButtons 
                url={`${siteConfig.url}/product/${product.slug}`}
                title={product.name}
                image={product.image?.sourceUrl}
              />
            </div>

            {/* Why the button is locked, and the way on: another colour/size, or a word with us about a similar piece */}
            {soldOut && (
              <div className="-mt-2 mb-4 md:mb-6 text-sm text-gray-600">
                {isRep ? (
                  <p>אזל מהמלאי באתר. כנציג אפשר עדיין להזמין, למשל לפריט שחוזר למלאי.</p>
                ) : productSoldOut ? (
                  <p>
                    הפריט הזה נמכר.{' '}
                    <a
                      href={getWhatsAppLink(`היי, ראיתי באתר את ${product.name} שאזל מהמלאי. יש משהו דומה?`)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => analytics.clickWhatsapp('product_sold_out')}
                      className="underline hover:text-black"
                    >
                      כתבו לנו ונמצא לכם משהו דומה
                    </a>
                  </p>
                ) : (
                  <p>הבחירה הזו אזלה מהמלאי. בחרו צבע או מידה אחרים.</p>
                )}
              </div>
            )}

            {/* Info badges — centred on mobile so they sit with the reservist
                badge below them; aligned to the column start on desktop. */}
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-4 md:gap-6 text-xs text-gray-500 py-3 md:py-4 border-t border-gray-100">
              <div className="flex items-center gap-1.5">
                <Truck className="w-4 h-4" />
                <span>משלוח חינם</span>
              </div>
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                <span>אחריות שנה</span>
              </div>
              <div className="flex items-center gap-1.5">
                <CreditCard className="w-4 h-4" />
                <span>עד 12 תשלומים</span>
              </div>
            </div>

            {/*
              Reservist-business badge. Deliberately NOT in the header or footer
              the way Nalla carries it — here it sits at the decision point,
              directly under the buy button and the practical trust row, where a
              "who am I buying from" signal can still change the answer.
              Priority is left off on purpose: it is below the fold on most
              screens and must not compete with the product image for bandwidth.
            */}
            <div className="pb-4 md:pb-5">
              <Image
                src="/images/miluimnik-badge.webp"
                alt="עסק של מילואימניק לפניך — אם קונים, אז מעסק במילואים"
                width={728}
                height={90}
                sizes="(max-width: 768px) 100vw, 420px"
                /* Centred on mobile, where it is the only thing on its line;
                   aligned to the column start on desktop so it lines up with
                   the trust row above it rather than floating. */
                className="w-full max-w-[420px] h-auto rounded mx-auto md:mx-0"
              />
            </div>

            {/* Complete The Look - Bundle Section. Not beside a sold-out piece: the bundle adds this piece with the others. */}
            {!buyLocked && <CompleteTheLook
              currentProduct={{
                id: product.id,
                databaseId: product.databaseId,
                name: product.name,
                slug: product.slug,
                price: currentPrice,
                image: product.image,
              }}
              selectedVariation={selectedVariation}
              selectedAttributes={selectedAttributes}
              relatedData={relatedData}
            />}

            {/* Return policy notice */}
            <div className="bg-blue-50 border border-blue-100 rounded-lg px-3 py-2.5 text-xs text-blue-700">
              <span className="font-medium">📦 </span>
              במידה והפריט אינו מגיע כפי שמתואר, ניתן להחזירו במעמד האספקה.
            </div>

            {/* FAQ Section - Below info badges */}
            {faqs && faqs.length > 0 && (
              <div className="pt-4 border-t border-gray-100">
                <div className="space-y-2">
                  {faqs.map((faq, index) => (
                    <div 
                      key={index}
                      className="border border-gray-200 rounded-lg overflow-hidden"
                    >
                      <button
                        className="w-full flex items-center justify-between p-3 text-right hover:bg-gray-50 transition-colors"
                        onClick={() => setOpenFaq(openFaq === index ? null : index)}
                      >
                        <span className="font-medium text-sm">{faq.question}</span>
                        <ChevronDown 
                          className={`w-4 h-4 text-gray-400 transition-transform flex-shrink-0 ${
                            openFaq === index ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      
                      {openFaq === index && (
                        <div className="px-3 pb-3 text-sm text-gray-600 leading-relaxed border-t border-gray-100 pt-3">
                          {faq.answer}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Tabs */}
        <div className="mt-8 md:mt-12 border-t pt-6 md:pt-8">
          <div className={`flex flex-col-reverse ${video ? 'lg:flex-row lg:gap-8' : ''}`}>
            {/* Video Section - Left side on desktop */}
            {video && (
              <div className="lg:w-1/3 mt-6 lg:mt-0">
                <h3 className="text-sm font-medium text-gray-900 mb-3">סרטון המוצר</h3>
                <ProductVideo video={video} productName={product.name} />
              </div>
            )}

            {/* Description/Specs Section */}
            <div className={`${video ? 'lg:w-2/3' : 'w-full'}`}>
              <div className="flex gap-4 md:gap-6 border-b mb-4 md:mb-6">
                <button 
                  onClick={() => setActiveTab('description')}
                  className={`pb-3 text-sm transition ${
                    activeTab === 'description' 
                      ? 'text-black border-b-2 border-black font-medium' 
                      : 'text-gray-400 hover:text-gray-600'
                  }`}
                >
                  תיאור המוצר
                </button>
                <button 
                  onClick={() => setActiveTab('specs')}
                  className={`pb-3 text-sm transition ${
                    activeTab === 'specs' 
                      ? 'text-black border-b-2 border-black font-medium' 
                      : 'text-gray-400 hover:text-gray-600'
                  }`}
                >
                  מפרט טכני
                </button>
              </div>
              
              <div className="max-w-3xl">
                {activeTab === 'description' ? (
                  <>
                    <EditProductText productId={product.databaseId} field="description" />
                    <HtmlContent
                      html={product.description || ''}
                      className="prose prose-sm max-w-none
                        prose-headings:font-bold prose-headings:text-gray-900
                        prose-h2:text-lg prose-h2:mt-6 prose-h2:mb-3
                        prose-h3:text-base prose-h3:mt-5 prose-h3:mb-2
                        prose-p:text-gray-600 prose-p:leading-[1.9] prose-p:my-3
                        prose-li:text-gray-600 prose-li:my-1 prose-li:leading-relaxed
                        prose-strong:text-gray-900 prose-strong:font-semibold
                        prose-a:text-primary prose-a:font-medium prose-a:no-underline hover:prose-a:underline
                        prose-ul:my-3 prose-ol:my-3
                        [&>*:first-child]:!mt-0 [&>*:last-child]:!mb-0
                        [&_*]:!font-sans"
                    />
                  </>
                ) : (
                  <div className="text-sm">
                    <table className="w-full">
                      <tbody>
                        {attributes.map(attr => (
                          <tr key={attr.name} className="border-b border-gray-100">
                            <td className="py-2.5 text-gray-500 w-1/3">{attr.name}</td>
                            <td className="py-2.5">{selectedAttributes[attr.name] || attr.options[0]}</td>
                          </tr>
                        ))}
                        <tr className="border-b border-gray-100">
                          <td className="py-2.5 text-gray-500">ייצור</td>
                          <td className="py-2.5">ישראל</td>
                        </tr>
                        <tr className="border-b border-gray-100">
                          <td className="py-2.5 text-gray-500">אחריות</td>
                          <td className="py-2.5">שנה</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

      </div>

      <ProductLightbox
        images={allImages}
        video={video}
        index={lightboxIndex}
        onIndexChange={setLightboxIndex}
        open={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
        productName={product.name}
      />
    </div>
  );
}
// Force deploy
