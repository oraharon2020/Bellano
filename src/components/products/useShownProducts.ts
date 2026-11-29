'use client';

import { useSyncExternalStore } from 'react';
import { useAdminStore } from '@/lib/store/admin';
import { shownProducts } from '@/lib/sold-out';

const noSubscription = () => () => {};

/**
 * Whether a signed-in rep is browsing, read so that the server's page and the browser's first render agree. The rep
 * flag lives in the browser's storage, so it is false on the server and during hydration, and true only after.
 */
export function useSignedInRep(): boolean {
  const isAdmin = useAdminStore((state) => state.isAdmin);
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);
  return hydrated && isAdmin;
}

/**
 * A listing's products as this visitor should see them (lib/sold-out.ts): sold-out pieces only for a signed-in rep.
 * The server and the first render in the browser both leave them out, so a customer's grid never flashes a sold-out
 * card; a rep's grid adds them back once mounted.
 */
export function useShownProducts<T extends { stockStatus?: string | null }>(products: T[]): T[] {
  return shownProducts(products, useSignedInRep());
}
