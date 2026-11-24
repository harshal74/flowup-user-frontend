import type { OrderStatus, OrderType, TrackedOrder } from '../types';

export const ORDER_TYPE_LABEL: Record<OrderType, string> = {
  DINE_IN: 'Dine In',
  TAKE_AWAY: 'Take Away',
  DELIVERY: 'Delivery',
};

export interface Step { key: OrderStatus; label: string; hint: string }

/** Progress steps for an order type (rejected/cancelled are shown separately). */
export function stepsFor(type: OrderType): Step[] {
  const ready =
    type === 'DELIVERY' ? 'Packed and ready to go out'
    : type === 'TAKE_AWAY' ? 'Ready for pickup at the counter'
    : 'Your food is ready and on its way to your table';
  const done =
    type === 'DELIVERY' ? 'Delivered' : type === 'TAKE_AWAY' ? 'Picked up' : 'Served';

  const steps: Step[] = [
    { key: 'PENDING',   label: 'Order placed', hint: 'Waiting for the restaurant to confirm' },
    { key: 'ACCEPTED',  label: 'Confirmed',    hint: 'The restaurant accepted your order' },
    { key: 'PREPARING', label: 'Preparing',    hint: 'The kitchen is cooking your food' },
    { key: 'READY',     label: 'Ready',        hint: ready },
  ];
  if (type === 'DELIVERY') {
    steps.push({ key: 'OUT_FOR_DELIVERY', label: 'Out for delivery', hint: 'Your order is on the way' });
  }
  steps.push({ key: 'COMPLETED', label: done, hint: 'Enjoy your meal!' });
  return steps;
}

export function paymentLabel(o: Pick<TrackedOrder, 'paymentMethod' | 'paymentStatus' | 'orderType' | 'refundStatus'>): string {
  if (o.paymentStatus === 'REFUNDED' || o.refundStatus === 'PROCESSED') return 'Refunded';
  if (o.paymentStatus === 'PAID') return o.paymentMethod === 'ONLINE' ? 'Paid online' : 'Paid';
  if (o.paymentMethod === 'ONLINE') return 'Online payment pending';
  if (o.orderType === 'DELIVERY') return 'Cash on delivery';
  return 'Pay at the counter';
}

export const formatMoney = (n: number) =>
  `₹${(Number.isFinite(n) ? n : 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
