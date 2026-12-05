/**
 * Orders placed on this device, with the secret tracking token the server
 * returned at checkout. Without the token the status API returns 404, so an
 * edited /order/<number> URL shows "Order not found" instead of a fake success.
 *
 * Kept in localStorage (not sessionStorage) so the customer can reopen the
 * status page after closing the tab. Capped and pruned to stay small.
 */

const KEY = 'flowup_tracked_orders';
const MAX_ORDERS = 20;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface TrackedOrderRef {
  orderNumber: string;
  token: string;
  restaurantId: string;
  savedAt: number;
}

function readAll(): TrackedOrderRef[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (!Array.isArray(list)) return [];
    const cutoff = Date.now() - MAX_AGE_MS;
    return list.filter(
      (o) => o && typeof o.orderNumber === 'string' && typeof o.token === 'string' && o.savedAt > cutoff
    );
  } catch {
    return [];
  }
}

export function saveTrackedOrder(ref: Omit<TrackedOrderRef, 'savedAt'>): void {
  if (!ref.orderNumber || !ref.token) return;
  try {
    const rest = readAll().filter((o) => o.orderNumber !== ref.orderNumber);
    const next = [{ ...ref, savedAt: Date.now() }, ...rest].slice(0, MAX_ORDERS);
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch { /* storage unavailable */ }
}

export function getTrackedOrder(orderNumber: string | undefined): TrackedOrderRef | null {
  if (!orderNumber) return null;
  return readAll().find((o) => o.orderNumber === orderNumber) || null;
}

/** All tracked orders for this device (up to MAX_ORDERS, within 7 days). */
export function getAllTrackedOrders(): TrackedOrderRef[] {
  return readAll();
}

/** Order number from /order/<n> or /order-success/<n>, if that's the current page. */
export function getOrderNumberFromPath(): string | null {
  const m = window.location.pathname.match(/^\/order(?:-success)?\/([^/]+)\/?$/);
  return m ? decodeURIComponent(m[1]) : null;
}
