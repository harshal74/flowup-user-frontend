import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { QrCode, CalendarCheck } from 'lucide-react';
import api from '../services/api';
import { setRestaurantId, setRestaurantSlug } from '../utils/restaurantId';
import { saveTableSession, clearTableSession, clearLegacyTableStorage } from '../utils/tableSession';

interface Props {
  qrToken: string;
}

interface ResolveResponse {
  guestToken: string;
  restaurantId: string;
  tableNumber: number;
  restaurantSlug: string | null;
  expiresAt: string;
}

/**
 * Handles /q/<qrToken> (and ?q=<qrToken>).
 * Exchanges the table's opaque QR token for a guest table session, then
 * opens the menu with a clean URL. Rendered outside the router (like
 * SlugResolver) because no restaurant is known yet.
 */
interface ReservedInfo {
  tableNumber: number;
  guestName: string;
  reservationStart: string | null;
  reservationEnd: string | null;
}

const fmtIST = (iso: string, withDate: boolean) =>
  new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    ...(withDate ? { day: 'numeric', month: 'short' } : {}),
    hour: 'numeric',
    minute: '2-digit',
  });

export function QrResolver({ qrToken }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [reserved, setReserved] = useState<ReservedInfo | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.post('/public/tables/resolve', { qrToken });
        if (cancelled) return;
        const data: ResolveResponse = res.data?.data;
        if (!data?.guestToken || !data?.restaurantId) throw new Error('Bad response');

        // Switch this tab to the scanned restaurant + table.
        sessionStorage.removeItem('flowup_restaurantSlug');
        setRestaurantId(data.restaurantId);
        if (data.restaurantSlug) setRestaurantSlug(data.restaurantSlug);
        clearLegacyTableStorage();
        saveTableSession({
          guestToken: data.guestToken,
          restaurantId: data.restaurantId,
          tableNumber: data.tableNumber,
          expiresAt: data.expiresAt,
        });

        // Clean URL: the token never stays in the address bar or history.
        window.location.replace('/');
      } catch (err: any) {
        if (cancelled) return;
        clearTableSession();
        const status = err?.response?.status;
        if (status === 409 && err?.response?.data?.code === 'TABLE_RESERVED') {
          setReserved(err.response.data.data);
          setError('reserved');
          return;
        }
        setError(
          status === 404 || status === 400
            ? 'Invalid or inactive table QR code.'
            : err?.response?.data?.message || 'Unable to reach the server. Please try again.'
        );
      }
    })();
    return () => { cancelled = true; };
  }, [qrToken]);

  if (!error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-950">
        <div className="text-center">
          <div className="w-10 h-10 mx-auto border-4 border-orange-500 border-t-transparent rounded-full animate-spin" />
          <p className="mt-4 text-sm text-gray-500 dark:text-gray-400">Opening your table…</p>
        </div>
      </div>
    );
  }

  if (reserved) {
    const start = reserved.reservationStart;
    const end = reserved.reservationEnd;
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-950 p-6">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-sm text-center">
          <div className="w-16 h-16 mx-auto mb-4 bg-blue-100 dark:bg-blue-900/30 rounded-2xl flex items-center justify-center">
            <CalendarCheck className="w-8 h-8 text-blue-500" />
          </div>
          <h1 className="text-lg font-bold text-gray-900 dark:text-white mb-2">
            Table {reserved.tableNumber} is reserved
          </h1>
          <p className="text-sm text-gray-600 dark:text-gray-300">
            This table is reserved for <strong>{reserved.guestName}</strong>
            {start && end ? (
              <> from <strong>{fmtIST(start, true)}</strong> to <strong>{fmtIST(end, false)}</strong>.</>
            ) : '.'}
          </p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-3">
            If this is your reservation, please let the staff know you have arrived, then scan the QR code again.
            Otherwise, please ask the staff for another table.
          </p>
          <button
            onClick={() => window.location.reload()}
            className="mt-6 px-5 py-2.5 rounded-xl bg-orange-500 text-white text-sm font-semibold hover:bg-orange-600"
          >
            Scan again
          </button>
          <p className="text-xs text-gray-400 dark:text-gray-600 mt-6">Powered by FlowUp</p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-950 p-6">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-sm text-center">
        <div className="w-16 h-16 mx-auto mb-4 bg-red-100 dark:bg-red-900/30 rounded-2xl flex items-center justify-center">
          <QrCode className="w-8 h-8 text-red-400" />
        </div>
        <h1 className="text-lg font-bold text-gray-900 dark:text-white mb-2">{error}</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          This QR code may be old or damaged. Please ask a staff member for help, or scan the QR code on your table again.
        </p>
        <button
          onClick={() => window.location.reload()}
          className="mt-6 px-5 py-2.5 rounded-xl bg-orange-500 text-white text-sm font-semibold hover:bg-orange-600"
        >
          Try again
        </button>
        <p className="text-xs text-gray-400 dark:text-gray-600 mt-6">Powered by FlowUp</p>
      </motion.div>
    </div>
  );
}
