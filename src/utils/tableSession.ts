/**
 * Guest table session — created when a customer scans a table QR code
 * (/q/<qrToken> → POST /api/public/tables/resolve).
 *
 * Stored in sessionStorage (this tab only) so a table never leaks into another
 * tab or a later visit to a different restaurant. The backend is the source of
 * truth: dine-in orders are only accepted with a valid guestToken, and the
 * table number always comes from that token.
 */

import { getRestaurantId } from './restaurantId';

const KEY = 'flowup_table_session';

export interface TableSession {
  guestToken: string;
  restaurantId: string;
  tableNumber: number;
  expiresAt: string; // ISO
}

export function saveTableSession(session: TableSession): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(session));
  } catch { /* storage unavailable */ }
}

export function clearTableSession(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch { /* storage unavailable */ }
}

/** Current session for the active restaurant, or null if missing/expired. */
export function getTableSession(): TableSession | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as TableSession;
    const valid =
      s && typeof s.guestToken === 'string' && s.guestToken &&
      Number.isInteger(s.tableNumber) && s.tableNumber > 0 &&
      Date.parse(s.expiresAt) > Date.now() &&
      s.restaurantId === getRestaurantId();
    if (!valid) {
      clearTableSession();
      return null;
    }
    return s;
  } catch {
    clearTableSession();
    return null;
  }
}

/** Remove the pre-token table number that older builds kept in localStorage. */
export function clearLegacyTableStorage(): void {
  try {
    localStorage.removeItem('tableNumber');
    localStorage.removeItem('tableNumber_expiry');
  } catch { /* storage unavailable */ }
}

/** QR token from /q/<token> or the ?q=<token> fallback. */
export function getQrTokenFromUrl(): string | null {
  const m = window.location.pathname.match(/^\/q\/([^/]+)\/?$/);
  if (m) return decodeURIComponent(m[1]);
  const q = new URLSearchParams(window.location.search).get('q');
  return q && q.trim() ? q.trim() : null;
}
