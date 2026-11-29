'use client';

import { ProductCard } from './ProductCard';
import { useShownProducts } from './useShownProducts';
import type { Product } from '@/lib/types';

interface ProductGridProps {
  products: Product[];
  title?: string;
}

export function ProductGrid({ products: all, title }: ProductGridProps) {
  // Sold-out pieces only for a signed-in rep (lib/sold-out.ts).
  const products = useShownProducts(all);
  if (products.length === 0) {
    return (
      <div className="text-center py-12">
        <p className="text-muted-foreground">לא נמצאו מוצרים</p>
      </div>
    );
  }

  return (
    <section>
      {title && (
        <h2 className="text-2xl md:text-3xl font-bold text-center mb-8">{title}</h2>
      )}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-6">
        {products.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
    </section>
  );
}
