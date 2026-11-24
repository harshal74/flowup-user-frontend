import { useCallback, useEffect, useRef, useState } from 'react';
import { orderService } from '../services';
import { getTrackedOrder } from '../utils/orderTracking';
import type { TrackedOrder } from '../types';

export const FINAL_STATUSES = ['COMPLETED', 'REJECTED', 'CANCELLED'];
const POLL_MS = 10000;

type Phase = 'loading' | 'ready' | 'notfound' | 'error';

/**
 * Loads an order placed on this device from the server, verifying ownership
 * with its tracking token. With `poll`, refreshes every 10 s while the tab is
 * visible and the order is still in progress.
 */
export function useTrackedOrder(orderNumber: string | undefined, { poll = false } = {}) {
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const orderRef = useRef<TrackedOrder | null>(null);

  const load = useCallback(async () => {
    const ref = getTrackedOrder(orderNumber);
    if (!orderNumber || !ref) {
      setPhase('notfound');
      return;
    }
    setRefreshing(true);
    try {
      const data = await orderService.getOrderStatus(orderNumber, ref.token);
      orderRef.current = data;
      setOrder(data);
      setPhase('ready');
      setLastUpdated(new Date());
    } catch (err: any) {
      if (err?.response?.status === 404) {
        orderRef.current = null;
        setOrder(null);
        setPhase('notfound');
      } else if (!orderRef.current) {
        setPhase('error'); // keep showing the last good data on a transient failure
      }
    } finally {
      setRefreshing(false);
    }
  }, [orderNumber]);

  useEffect(() => {
    setPhase('loading');
    orderRef.current = null;
    load();
  }, [load]);

  useEffect(() => {
    if (!poll) return;
    const tick = () => {
      const s = orderRef.current?.status;
      if (document.visibilityState === 'visible' && s && !FINAL_STATUSES.includes(s)) load();
    };
    const id = window.setInterval(tick, POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [poll, load]);

  return { order, phase, lastUpdated, refreshing, reload: load };
}
