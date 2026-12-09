import { useState, useRef, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Check, Clock, Phone, Home, RefreshCw, XCircle, ChefHat, UtensilsCrossed, Star, Ban, RotateCcw } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { orderService } from '../services';
import { getTrackedOrder } from '../utils/orderTracking';
import api from '../services/api';
import { getRestaurantId } from '../utils/restaurantId';
import { useCart } from '../context';
import { useTrackedOrder, FINAL_STATUSES } from '../hooks/useTrackedOrder';
import { OrderLoading, OrderNotFound } from '../components/order/OrderNotFound';
import { CallWaiterButton } from '../components/common/CallWaiterButton';
import { ORDER_TYPE_LABEL, paymentLabel, stepsFor, formatMoney } from '../utils/orderStatus';

/** Star rating + optional comment for a completed order. */
function RateMeal({ orderNumber, onDone }: { orderNumber: string; onDone: () => void }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [thanks, setThanks] = useState(false);

  const submit = async () => {
    const ref = getTrackedOrder(orderNumber);
    if (!ref || rating < 1) { setError('Please choose a star rating.'); return; }
    setBusy(true); setError('');
    try {
      await orderService.submitFeedback(orderNumber, ref.token, rating, comment);
      setThanks(true);
      onDone();
    } catch (err: any) {
      if (err?.response?.status === 409) { setThanks(true); onDone(); }
      else setError(err?.response?.data?.message || 'Could not send your rating. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (thanks) {
    return (
      <section className="bg-white dark:bg-gray-800 rounded-2xl p-5 shadow-sm text-center">
        <p className="font-semibold text-gray-900 dark:text-white">Thank you for your feedback!</p>
      </section>
    );
  }

  return (
    <section className="bg-white dark:bg-gray-800 rounded-2xl p-5 shadow-sm space-y-3">
      <p className="font-semibold text-gray-900 dark:text-white">How was your meal?</p>
      <div className="flex gap-1" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" onClick={() => setRating(n)} aria-label={`${n} star${n > 1 ? 's' : ''}`}
            className="p-1">
            <Star className={`w-8 h-8 ${n <= rating ? 'fill-yellow-400 text-yellow-400' : 'text-gray-300 dark:text-gray-600'}`} />
          </button>
        ))}
      </div>
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value.slice(0, 500))}
        rows={3}
        placeholder="Tell us more (optional)"
        className="w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-transparent p-3 text-sm text-gray-900 dark:text-white"
      />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button onClick={submit} disabled={busy} className="w-full btn-primary disabled:opacity-60">
        {busy ? 'Sending…' : 'Submit rating'}
      </button>
    </section>
  );
}

/**
 * Live order status for an order placed on this device.
 * Refreshes every 10 s while the order is in progress (customers have no
 * socket connection; that channel is staff-only).
 */
export function OrderStatusPage() {
  const navigate = useNavigate();
  const { orderNumber } = useParams<{ orderNumber: string }>();
  const { order, phase, lastUpdated, refreshing, reload } = useTrackedOrder(orderNumber, { poll: true });

  // ── All hooks MUST be called before any early return (Rules of Hooks) ──
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const { addItem } = useCart();
  const [reordering, setReordering] = useState(false);

  // ── Refresh cooldown (5 seconds) ─────────────────────────────
  // useRef lock prevents duplicate requests on rapid clicks (async state is too slow).
  const [refreshCooling, setRefreshCooling] = useState(false);
  const refreshLockRef  = useRef(false);   // synchronous guard
  const cooldownTimer   = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef      = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  useEffect(() => () => { if (cooldownTimer.current) clearTimeout(cooldownTimer.current); }, []);

  const handleRefresh = useCallback(async () => {
    // Synchronous lock — rejects concurrent clicks before React re-renders
    if (refreshLockRef.current) return;
    refreshLockRef.current = true;
    if (mountedRef.current) setRefreshCooling(true);

    const COOLDOWN_MS = 5000;
    const start = Date.now();

    try {
      await reload();
    } catch { /* reload handles its own errors */ }

    // Keep spinning until BOTH the request finished AND 5s have elapsed
    const elapsed = Date.now() - start;
    const remaining = Math.max(0, COOLDOWN_MS - elapsed);

    cooldownTimer.current = setTimeout(() => {
      if (mountedRef.current) setRefreshCooling(false);
      refreshLockRef.current = false;
    }, remaining);
  }, [reload]);

  if (phase === 'loading') return <OrderLoading />;
  if (phase === 'notfound') return <OrderNotFound />;
  if (phase === 'error' || !order) return <OrderNotFound error onRetry={reload} />;

  const failed = order.status === 'REJECTED' || order.status === 'CANCELLED';
  const finished = FINAL_STATUSES.includes(order.status);
  const steps = stepsFor(order.orderType);
  const currentIdx = Math.max(0, steps.findIndex((s) => s.key === order.status));
  const current = steps[currentIdx];
  const placedAt = new Date(order.createdAt).toLocaleString('en-IN', {
    day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  });
  const reason = order.rejectionReason || order.cancellationReason;

  // ── Cancel order (PENDING only) ─────────────────────────────
  const handleCancel = async () => {
    const ref = getTrackedOrder(order.orderNumber);
    if (!ref) return;
    setCancelling(true); setCancelError('');
    try {
      await api.patch(
        `/orders/public/${order.orderNumber}/cancel`,
        { reason: 'Changed my mind' },
        { headers: { 'x-order-token': ref.token }, params: { restaurantId: getRestaurantId() } }
      );
      reload();
    } catch (err: any) {
      setCancelError(err?.response?.data?.message || 'Could not cancel. Please contact the restaurant.');
    } finally { setCancelling(false); }
  };

  // ── Reorder (COMPLETED) — pre-fill cart with same items ────
  const handleReorder = async () => {
    setReordering(true);
    try {
      // Fetch current menu with restaurantId so the endpoint resolves correctly
      const res = await api.get('/menu', { params: { restaurantId: getRestaurantId() } });
      const menuItems: any[] = res.data?.data || [];
      let added = 0;
      order.items.forEach(it => {
        const live = menuItems.find((m: any) => m.name === it.name && m.isAvailable);
        if (live) { addItem(live); added++; }
      });
      if (added > 0) navigate('/checkout');
      else navigate('/');
    } catch { navigate('/'); }
    finally { setReordering(false); }
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <header className="sticky top-0 z-10 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-gray-900 dark:text-white">Order Status</h1>
            <p className="text-xs text-gray-500 dark:text-gray-400 truncate">#{order.orderNumber} · {placedAt}</p>
          </div>
          <button
            onClick={handleRefresh}
            disabled={refreshCooling}
            className="p-2 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 disabled:cursor-not-allowed"
            aria-label={refreshCooling ? 'Please wait before refreshing again' : 'Refresh status'}
            title={refreshCooling ? 'Please wait before refreshing again' : 'Refresh status'}
          >
            <RefreshCw className={`w-5 h-5 text-gray-600 dark:text-gray-400 ${refreshCooling || refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-5 pb-28">
        {/* Current status */}
        {failed ? (
          <section className="rounded-2xl p-5 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800">
            <div className="flex items-start gap-3">
              <XCircle className="w-7 h-7 text-red-600 dark:text-red-400 shrink-0" />
              <div>
                <p className="font-bold text-red-700 dark:text-red-300">
                  {order.status === 'REJECTED' ? 'The restaurant could not accept this order' : 'This order was cancelled'}
                </p>
                {reason && <p className="text-sm text-red-700/80 dark:text-red-300/80 mt-1">Reason: {reason}</p>}
                {order.paymentMethod === 'ONLINE' && (
                  <p className="text-sm text-red-700/80 dark:text-red-300/80 mt-1">
                    {order.refundStatus === 'PROCESSED' || order.paymentStatus === 'REFUNDED'
                      ? 'Your payment has been refunded.'
                      : order.refundStatus === 'FAILED'
                        ? 'Your refund needs attention. Please contact the restaurant.'
                        : 'Your refund is being processed.'}
                  </p>
                )}
              </div>
            </div>
          </section>
        ) : (
          <motion.section
            key={order.status}
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
            className="rounded-2xl p-5 bg-primary-600 text-white shadow-lg"
          >
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-white/20 flex items-center justify-center">
                {order.status === 'COMPLETED' ? <Check className="w-7 h-7" />
                  : order.status === 'PREPARING' ? <ChefHat className="w-7 h-7" />
                  : <Clock className="w-7 h-7" />}
              </div>
              <div>
                <p className="text-xl font-bold">{current.label}</p>
                <p className="text-sm opacity-90">{current.hint}</p>
              </div>
            </div>
            {!finished && order.estimatedTime && order.status !== 'READY' && (
              <p className="mt-3 text-sm opacity-90">Estimated time: about {order.estimatedTime} minutes</p>
            )}
          </motion.section>
        )}

        {/* Progress steps */}
        {!failed && (
          <section className="bg-white dark:bg-gray-800 rounded-2xl p-5 shadow-sm">
            <ol className="space-y-0">
              {steps.map((s, i) => {
                const done = i < currentIdx || order.status === 'COMPLETED';
                const active = i === currentIdx && order.status !== 'COMPLETED';
                return (
                  <li key={s.key} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center border-2 text-xs font-bold
                        ${done ? 'bg-green-500 border-green-500 text-white'
                          : active ? 'border-primary-600 text-primary-600 dark:text-primary-400 animate-pulse'
                          : 'border-gray-300 dark:border-gray-600 text-gray-400'}`}>
                        {done ? <Check className="w-4 h-4" /> : i + 1}
                      </div>
                      {i < steps.length - 1 && (
                        <div className={`w-0.5 flex-1 min-h-[20px] ${done ? 'bg-green-500' : 'bg-gray-200 dark:bg-gray-700'}`} />
                      )}
                    </div>
                    <div className="pb-4">
                      <p className={`text-sm font-semibold ${done || active ? 'text-gray-900 dark:text-white' : 'text-gray-400'}`}>{s.label}</p>
                      {active && <p className="text-xs text-gray-500 dark:text-gray-400">{s.hint}</p>}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {/* Order details */}
        <section className="bg-white dark:bg-gray-800 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-gray-500 dark:text-gray-400">Order type</p>
              <p className="font-semibold text-gray-900 dark:text-white flex items-center gap-1">
                <UtensilsCrossed className="w-4 h-4" />
                {ORDER_TYPE_LABEL[order.orderType]}{order.orderType === 'DINE_IN' && order.tableNumber ? ` · Table ${order.tableNumber}` : ''}
              </p>
            </div>
            <div>
              <p className="text-gray-500 dark:text-gray-400">Payment</p>
              <p className="font-semibold text-gray-900 dark:text-white">{paymentLabel(order)}</p>
            </div>
          </div>

          <div className="border-t border-gray-100 dark:border-gray-700 pt-3 space-y-2">
            {order.items.map((it, i) => (
              <div key={i} className="flex justify-between text-sm">
                <span className="text-gray-700 dark:text-gray-300">{it.quantity} × {it.name}</span>
                <span className="text-gray-900 dark:text-white">{formatMoney(it.subtotal)}</span>
              </div>
            ))}
          </div>

          <div className="border-t border-gray-100 dark:border-gray-700 pt-3 space-y-1 text-sm">
            {order.deliveryCharge > 0 && (
              <div className="flex justify-between text-gray-500 dark:text-gray-400">
                <span>Delivery charge</span><span>{formatMoney(order.deliveryCharge)}</span>
              </div>
            )}
            {order.taxAmount > 0 && (
              <div className="flex justify-between text-gray-500 dark:text-gray-400">
                <span>Tax</span><span>{formatMoney(order.taxAmount)}</span>
              </div>
            )}
            {order.discountAmount > 0 && (
              <div className="flex justify-between text-gray-500 dark:text-gray-400">
                <span>Discount</span><span>− {formatMoney(order.discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between font-bold text-gray-900 dark:text-white text-base">
              <span>Total</span><span>{formatMoney(order.totalAmount)}</span>
            </div>
          </div>
        </section>

        {order.status === 'COMPLETED' && order.feedbackEnabled !== false && !order.feedbackSubmitted && (
          <RateMeal orderNumber={order.orderNumber} onDone={reload} />
        )}

        {/* Actions */}
        <div className="space-y-3">
          {/* Cancel — only while PENDING */}
          {order.status === 'PENDING' && (
            <div className="space-y-1">
              <button
                onClick={handleCancel}
                disabled={cancelling}
                className="w-full flex items-center justify-center gap-2 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl text-red-600 dark:text-red-400 font-medium disabled:opacity-60"
              >
                <Ban className="w-4 h-4" />
                {cancelling ? 'Cancelling…' : 'Cancel Order'}
              </button>
              {cancelError && <p className="text-xs text-red-500 text-center">{cancelError}</p>}
            </div>
          )}

          {/* Reorder — once completed */}
          {order.status === 'COMPLETED' && (
            <button
              onClick={handleReorder}
              disabled={reordering}
              className="w-full flex items-center justify-center gap-2 p-4 bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800 rounded-xl text-primary-600 dark:text-primary-400 font-medium disabled:opacity-60"
            >
              <RotateCcw className="w-4 h-4" />
              {reordering ? 'Loading menu…' : 'Order Again'}
            </button>
          )}
          {order.contactNumber && (
            <a
              href={`tel:${order.contactNumber}`}
              className="w-full flex items-center justify-center gap-2 p-4 bg-white dark:bg-gray-800 rounded-xl shadow-sm"
            >
              <Phone className="w-5 h-5 text-gray-600 dark:text-gray-300" />
              <span className="font-medium text-gray-900 dark:text-white">Call Restaurant</span>
              <span className="text-gray-500 dark:text-gray-400">{order.contactNumber}</span>
            </a>
          )}
          <button onClick={() => navigate('/')} className="w-full btn-primary flex items-center justify-center gap-2">
            <Home className="w-5 h-5" /> Back to Menu
          </button>
        </div>

        <p className="text-xs text-center text-gray-400 dark:text-gray-500">
          {finished
            ? 'This order is closed.'
            : `Updates automatically${lastUpdated ? ` · last checked ${lastUpdated.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', second: '2-digit' })}` : ''}`}
        </p>
      </div>

      {order.orderType === 'DINE_IN' && order.tableNumber && !finished && (
        <>
          <CallWaiterButton tableNumber={order.tableNumber} orderNumber={order.orderNumber} />
          {order.paymentStatus !== 'PAID' && (
            <CallWaiterButton tableNumber={order.tableNumber} orderNumber={order.orderNumber} requestType="BILL" />
          )}
        </>
      )}
    </div>
  );
}
