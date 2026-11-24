import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle, Clock, UtensilsCrossed, ArrowRight, CreditCard } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import confetti from 'canvas-confetti';
import { useTrackedOrder } from '../hooks/useTrackedOrder';
import { OrderLoading, OrderNotFound } from '../components/order/OrderNotFound';
import { ORDER_TYPE_LABEL, paymentLabel } from '../utils/orderStatus';

const REDIRECT_SECONDS = 4;

/**
 * "Order placed" confirmation. The order is verified with the server using the
 * tracking token saved at checkout, so an edited URL shows "Order not found".
 * Then the customer is taken to the live status page.
 */
export function OrderSuccessPage() {
  const navigate = useNavigate();
  const { orderNumber } = useParams<{ orderNumber: string }>();
  const { order, phase, reload } = useTrackedOrder(orderNumber);
  const [secondsLeft, setSecondsLeft] = useState(REDIRECT_SECONDS);
  const celebrated = useRef(false);

  const goToStatus = () => navigate(`/order/${encodeURIComponent(orderNumber || '')}`, { replace: true });

  // Confetti once, only for a verified order
  useEffect(() => {
    if (phase !== 'ready' || celebrated.current) return;
    celebrated.current = true;
    const end = Date.now() + 2500;
    const defaults = { startVelocity: 30, spread: 360, ticks: 60, zIndex: 100 };
    const id = window.setInterval(() => {
      const left = end - Date.now();
      if (left <= 0) return window.clearInterval(id);
      const particleCount = 50 * (left / 2500);
      confetti({ ...defaults, particleCount, origin: { x: 0.1 + Math.random() * 0.2, y: Math.random() - 0.2 } });
      confetti({ ...defaults, particleCount, origin: { x: 0.7 + Math.random() * 0.2, y: Math.random() - 0.2 } });
    }, 250);
    return () => window.clearInterval(id);
  }, [phase]);

  // Countdown → status page
  useEffect(() => {
    if (phase !== 'ready') return;
    if (secondsLeft <= 0) { goToStatus(); return; }
    const t = window.setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, secondsLeft]);

  if (phase === 'loading') return <OrderLoading label="Confirming your order…" />;
  if (phase === 'notfound') return <OrderNotFound />;
  if (phase === 'error' || !order) return <OrderNotFound error onRetry={reload} />;

  const typeLabel = ORDER_TYPE_LABEL[order.orderType] +
    (order.orderType === 'DINE_IN' && order.tableNumber ? ` · Table ${order.tableNumber}` : '');
  const eta = order.estimatedTime ? `${order.estimatedTime} minutes` : '20-30 minutes';

  return (
    <div className="min-h-screen bg-gradient-to-b from-green-50 to-white dark:from-green-900/10 dark:to-gray-950 flex flex-col items-center justify-center p-6">
      <motion.div
        initial={{ scale: 0 }} animate={{ scale: 1 }}
        transition={{ type: 'spring', damping: 15, stiffness: 200, delay: 0.1 }}
        className="mb-8"
      >
        <div className="w-32 h-32 bg-gradient-to-br from-green-400 to-green-600 rounded-full flex items-center justify-center shadow-2xl shadow-green-500/30">
          <CheckCircle className="w-16 h-16 text-white" />
        </div>
      </motion.div>

      <h1 className="text-3xl sm:text-4xl font-bold text-gray-900 dark:text-white text-center mb-3">
        Order Placed Successfully!
      </h1>
      <p className="text-gray-600 dark:text-gray-400 text-center mb-8">
        Thank you for your order{order.restaurantName ? ` at ${order.restaurantName}` : ''}
      </p>

      <div className="w-full max-w-md bg-white dark:bg-gray-800 rounded-2xl shadow-xl overflow-hidden mb-6">
        <div className="bg-primary-600 text-white text-center py-4">
          <p className="text-sm opacity-80 mb-1">Order Number</p>
          <p className="text-2xl font-bold tracking-wider break-all px-4">#{order.orderNumber}</p>
        </div>
        <div className="p-6 space-y-4">
          <Row icon={<Clock className="w-6 h-6 text-green-600 dark:text-green-400" />} bg="bg-green-100 dark:bg-green-900/30" label="Estimated Time" value={eta} />
          <Row icon={<UtensilsCrossed className="w-6 h-6 text-primary-600 dark:text-primary-400" />} bg="bg-primary-100 dark:bg-primary-900/30" label="Order Type" value={typeLabel} />
          <Row icon={<CreditCard className="w-6 h-6 text-amber-600 dark:text-amber-400" />} bg="bg-amber-100 dark:bg-amber-900/30" label="Payment" value={paymentLabel(order)} />
        </div>
      </div>

      <div className="w-full max-w-md">
        <motion.button whileTap={{ scale: 0.98 }} onClick={goToStatus} className="w-full btn-primary flex items-center justify-center gap-2">
          Track your order <ArrowRight className="w-5 h-5" />
        </motion.button>
        <p className="text-xs text-gray-400 dark:text-gray-500 mt-3 text-center">
          Opening order status in {Math.max(secondsLeft, 0)}s…
        </p>
      </div>
    </div>
  );
}

function Row({ icon, bg, label, value }: { icon: ReactNode; bg: string; label: string; value: string }) {
  return (
    <div className="flex items-center gap-4 p-4 bg-gray-50 dark:bg-gray-700/50 rounded-xl">
      <div className={`w-12 h-12 rounded-full flex items-center justify-center ${bg}`}>{icon}</div>
      <div>
        <p className="text-sm text-gray-500 dark:text-gray-400">{label}</p>
        <p className="font-semibold text-gray-900 dark:text-white">{value}</p>
      </div>
    </div>
  );
}
