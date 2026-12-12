import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  MapPin,
  Phone,
  User,
  MessageSquare,
  Loader2,
  CheckCircle,
  Navigation,
  AlertCircle,
  CreditCard,
  Banknote,
  ShoppingBag,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useCart, useRestaurant } from '../context';
import { orderService, paymentService, api } from '../services';
import { MenuImage } from '../components/common/MenuImage';
import type { OrderType, PaymentConfig } from '../types';
import toast from 'react-hot-toast';
import { isValidMobile, MOBILE_ERROR_MESSAGE } from '../utils/validateMobile';
import { getTableSession, clearTableSession } from '../utils/tableSession';
import { saveTrackedOrder } from '../utils/orderTracking';
import { getRestaurantId } from '../utils/restaurantId';

const CUSTOMER_STORAGE_KEY = 'flowup_customer';

// Customer name + mobile are reused across visits (same person).
// Address is scoped to restaurant because a customer in Mumbai ordering
// from a Chennai restaurant would get the wrong address pre-filled.
function getCustomerStorageKey(): string {
  const rid = sessionStorage.getItem('flowup_restaurantId') || 'default';
  return `flowup_customer_${rid}`;
}

interface SavedCustomer {
  name: string;
  mobile: string;
  address: string;
  /** Epoch ms when the record was saved — records without it are treated as expired. */
  savedAt?: number;
}

// Retention period for saved checkout details (name / mobile / address).
// Older records are removed when the checkout page next reads them.
const CUSTOMER_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

interface DeliveryLocation {
  latitude: number;
  longitude: number;
}

// Location detection state machine
type LocationStatus =
  | 'idle'          // button not yet clicked
  | 'detecting'     // getting GPS coords
  | 'geocoding'     // converting coords → address
  | 'detected'      // success — address populated
  | 'error';        // any failure

/** Table number from the guest table session created by a QR scan (/q/<token>). */
function readSavedQrTable(): number | null {
  return getTableSession()?.tableNumber ?? null;
}

const RESCAN_MESSAGE = 'Your table session has expired. Please scan the QR code on your table again.';

/** Save the order's tracking token so this device can open its status page. */
function rememberOrder(order: { orderNumber?: string; trackingToken?: string } | null | undefined): void {
  if (order?.orderNumber && order.trackingToken) {
    saveTrackedOrder({ orderNumber: order.orderNumber, token: order.trackingToken, restaurantId: getRestaurantId() });
  }
}

export function CheckoutPage() {
  const navigate = useNavigate();
  const { items, subtotal, clearCart } = useCart();
  const { settings } = useRestaurant();

  // QR table is read synchronously so the first render already knows this is a
  // dine-in order. (Setting it later in an effect raced with the
  // "delivery disabled → TAKE_AWAY" effect and QR orders became TAKE_AWAY.)
  const [orderType, setOrderType] = useState<OrderType>(() =>
    readSavedQrTable() !== null ? 'DINE_IN' : 'DELIVERY'  // DELIVERY = default when no table
  );
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [address, setAddress] = useState('');
  const [tableNumber, setTableNumber] = useState<number | null>(() => readSavedQrTable());
  const [notes, setNotes] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Idempotency key — generated ONCE when user clicks "Place Order".
  // Persists across network retries for the same submission.
  // Reset to null after a successful order so the next submission gets a fresh key.
  const idempotencyKeyRef = React.useRef<string | null>(null);

  // ── Payment state ──────────────────────────────────────────────
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfig | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'COD' | 'ONLINE'>('COD');
  const [payingOnline, setPayingOnline]   = useState(false);

  // ── Location state ─────────────────────────────────────────────
  const [locationStatus, setLocationStatus] = useState<LocationStatus>('idle');
  const [locationError,  setLocationError]  = useState('');
  const [deliveryLocation, setDeliveryLocation] = useState<DeliveryLocation | null>(null);

  // Prevents the "cart empty → go home" redirect from firing during order submission
  const orderSubmittedRef = React.useRef(false);

  // Load saved customer details from localStorage (30-day retention).
  // Records without a valid savedAt timestamp are treated as expired.
  useEffect(() => {
    try {
      const storageKey = getCustomerStorageKey();
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const customer = JSON.parse(saved) as SavedCustomer;
        const hasValidTimestamp =
          typeof customer.savedAt === 'number' && Number.isFinite(customer.savedAt);

        if (!hasValidTimestamp || Date.now() - customer.savedAt! > CUSTOMER_RETENTION_MS) {
          // Expired or legacy record — remove the stored details only.
          // Cart and tracked orders are intentionally untouched.
          localStorage.removeItem(storageKey);
        } else {
          if (customer.name)    setName(customer.name);
          if (customer.mobile)  setMobile(customer.mobile);
          if (customer.address) setAddress(customer.address);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  // Set when the server rejects the table session (expired / QR regenerated).
  const [tableSessionError, setTableSessionError] = useState<string | null>(null);

  // Reset location state when switching away from Delivery
  useEffect(() => {
    if (orderType !== 'DELIVERY') {
      setLocationStatus('idle');
      setLocationError('');
      setDeliveryLocation(null);
    }
  }, [orderType]);

  // Auto-switch away from Delivery if online delivery gets disabled
  useEffect(() => {
    // Never override a QR table (dine-in) order.
    if (settings?.onlineDeliveryEnabled === false && orderType === 'DELIVERY' && tableNumber === null) {
      setOrderType('TAKE_AWAY');
    }
  }, [settings?.onlineDeliveryEnabled, orderType, tableNumber]);

  // Fetch payment configuration when delivery is selected
  useEffect(() => {
    if (orderType === 'DELIVERY') {
      paymentService.getConfig().then(config => {
        setPaymentConfig(config);
        // Auto-select the appropriate method
        if (config.deliveryPaymentMode === 'PAYMENT_FIRST') {
          setPaymentMethod('ONLINE');
        } else if (config.deliveryPaymentMode === 'COD') {
          setPaymentMethod('COD');
        }
        // For BOTH, default to COD — user can switch
      }).catch(() => {
        // Fallback: allow COD if config fails to load
        setPaymentConfig({ deliveryPaymentMode: 'COD', razorpayKeyId: '' });
      });
    }
  }, [orderType]);

  const isQrTableOrder = tableNumber !== null;
  const isTableOrder   = !!tableNumber;
  const deliveryEnabled = settings?.onlineDeliveryEnabled !== false;

  // Redirect to home if cart is empty — but NOT if we just placed an order
  useEffect(() => {
    if (items.length === 0 && !orderSubmittedRef.current) {
      navigate('/');
    }
  }, [items.length, navigate]);

  if (items.length === 0 && !orderSubmittedRef.current) {
    return null;
  }

  const deliveryCharge = orderType === 'DELIVERY' ? (settings?.deliveryCharge || 0) : 0;  // TAKE_AWAY has no delivery charge
  const totalAmount    = subtotal + deliveryCharge;

  // ── Location handler ───────────────────────────────────────────
  const handleGetLocation = async () => {
    if (locationStatus === 'detecting' || locationStatus === 'geocoding') return;

    setLocationError('');

    // Step 1 — Check browser support
    if (!navigator.geolocation) {
      setLocationStatus('error');
      setLocationError('Geolocation is not supported by your browser. Please enter your address manually.');
      return;
    }

    setLocationStatus('detecting');

    let coords: GeolocationCoordinates;
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 0,
        });
      });
      coords = position.coords;
    } catch (err: any) {
      setLocationStatus('error');
      // Convert GeolocationPositionError codes to friendly messages
      if (err?.code === 1) {
        // PERMISSION_DENIED
        setLocationError('Location permission was denied. Please enter your delivery address manually.');
      } else if (err?.code === 2) {
        // POSITION_UNAVAILABLE
        setLocationError('Unable to detect your location. Please enter your address manually.');
      } else if (err?.code === 3) {
        // TIMEOUT
        setLocationError('Location request timed out. Please try again or enter your address manually.');
      } else {
        setLocationError('Unable to detect your location. Please enter your address manually.');
      }
      return;
    }

    // Step 2 — Reverse geocode via backend proxy (no API key in frontend)
    setLocationStatus('geocoding');
    setDeliveryLocation({ latitude: coords.latitude, longitude: coords.longitude });

    try {
      const res = await api.get('/orders/geocode/reverse', {
        params: { lat: coords.latitude, lng: coords.longitude },
      });

      const readable = res.data?.address;
      if (readable) {
        setAddress(readable);
        setLocationStatus('detected');
      } else {
        setLocationStatus('error');
        setLocationError('Unable to find an address for this location. Please enter your address manually.');
      }
    } catch {
      // Geocoding failed — still keep coords, let user type address
      setLocationStatus('error');
      setLocationError('Unable to find an address for this location. Please enter your address manually.');
    }
  };

  // ── Online Payment (Razorpay) ───────────────────────────────────
  const handleOnlinePayment = async () => {
    setPayingOnline(true);
    try {
      const orderItems = items.map(item => ({
        menuId:    item.menuItem._id,
        quantity:  item.quantity,
        modifiers: item.selectedModifiers?.map(m => ({ id: m.id })) || [],
      }));

      // Step 1: Create PaymentIntent + Razorpay order on backend (validates prices server-side)
      const result = await paymentService.createRazorpayOrder({
        orderType: 'DELIVERY',
        customer: { name: name.trim(), mobile: mobile.trim(), address: address.trim() },
        items: orderItems,
        note: notes.trim() || undefined,
        address: address.trim(),
        ...(deliveryLocation ? { deliveryLocation } : {}),
        idempotencyKey: idempotencyKeyRef.current || undefined,
      });

      // If order was already placed (idempotency), navigate to success
      if (result.alreadyPaid && (result as any).data) {
        orderSubmittedRef.current = true;
        idempotencyKeyRef.current = null;
        clearCart();
        toast.success('Order already placed!');
        rememberOrder((result as any).data);
        navigate(`/order-success/${(result as any).data.orderNumber}`, {
          state: { orderType: 'DELIVERY', tableNumber: null, paymentMethod: 'ONLINE' },
        });
        return;
      }

      const { razorpayOrderId, keyId } = result;

      // Step 2: Load Razorpay script if not already loaded
      if (!window.Razorpay) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://checkout.razorpay.com/v1/checkout.js';
          script.onload = () => resolve();
          script.onerror = () => reject(new Error('Failed to load Razorpay'));
          document.body.appendChild(script);
        });
      }

      // Step 3: Open Razorpay Checkout
      const razorpay = new window.Razorpay!({
        key: keyId || import.meta.env.VITE_RAZORPAY_KEY_ID || '',
        // FIX M8: Use the server-validated amount from the API response rather than
        // the locally calculated totalAmount. The backend is the authoritative source
        // for prices. Using result.amount prevents a discrepancy if the delivery charge
        // changed between page load and checkout initiation.
        amount: result.amount,
        currency: 'INR',
        name: settings?.restaurantName || 'FlowUp Restaurant',
        description: 'Delivery Order',
        order_id: razorpayOrderId,
        handler: async (response: RazorpayResponse) => {
          // Step 4: Verify payment + create order on backend
          try {
            const verifyResult = await paymentService.verifyAndCreateOrder({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              orderPayload: {
                orderType: 'DELIVERY',
                customer: { name: name.trim(), mobile: mobile.trim(), address: address.trim() },
                items: orderItems,
                note: notes.trim() || undefined,
                idempotencyKey: idempotencyKeyRef.current || undefined,
                paymentMethod: 'ONLINE',
                ...(deliveryLocation ? { deliveryLocation } : {}),
              },
            });

            localStorage.setItem(getCustomerStorageKey(), JSON.stringify({
              name: name.trim(), mobile: mobile.trim(), address: address.trim(),
              savedAt: Date.now(),
            }));
            orderSubmittedRef.current = true;
            idempotencyKeyRef.current = null;
            clearCart();
            toast.success('Payment successful! Order placed.');
            rememberOrder(verifyResult);
            navigate(`/order-success/${verifyResult.orderNumber}`, {
              state: { estimatedTime: verifyResult.estimatedTime, orderType: 'DELIVERY', tableNumber: null, paymentMethod: 'ONLINE' },
            });
          } catch (err: any) {
            toast.error(err?.response?.data?.message || 'Payment verified but order creation failed. Please contact the restaurant.');
          } finally {
            setPayingOnline(false);
            setIsLoading(false);
          }
        },
        prefill: { name: name.trim(), contact: mobile.trim() },
        theme: { color: '#f97316' },
        modal: {
          ondismiss: () => {
            setPayingOnline(false);
            setIsLoading(false);
            toast('Payment cancelled', { icon: '❌' });
          },
        },
      });

      razorpay.open();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to initiate payment');
      setPayingOnline(false);
      setIsLoading(false);
    }
  };

  // ── Order submission ───────────────────────────────────────────
  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    if (isLoading) return;

    if (!settings?.shopOpen) {
      toast.error("Restaurant is currently closed");
      return;
    }

    if (orderType === "DELIVERY" && subtotal < (settings?.minimumOrderAmount || 0)) {
      toast.error(`Minimum order amount is ₹${settings.minimumOrderAmount}`);
      return;
    }

    if (!name.trim()) {
      toast.error("Please enter your name");
      return;
    }

    if (!mobile.trim() || !isValidMobile(mobile)) {
      toast.error(MOBILE_ERROR_MESSAGE);
      return;
    }

    if (orderType === "DELIVERY" && !address.trim()) {
      toast.error("Please enter your delivery address");
      return;
    }

    if (orderType === "DELIVERY" && !deliveryLocation) {
      toast.error("Please share your live location to continue with delivery");
      return;
    }

    if (orderType === "DELIVERY" && deliveryLocation) {
      if (deliveryLocation.latitude < -90 || deliveryLocation.latitude > 90 ||
          deliveryLocation.longitude < -180 || deliveryLocation.longitude > 180) {
        toast.error("Invalid location detected. Please share your location again.");
        setDeliveryLocation(null);
        setLocationStatus('idle');
        return;
      }
    }

    // Dine-in needs a live guest table session from the QR scan.
    const tableSession = orderType === "DINE_IN" ? getTableSession() : null;
    if (orderType === "DINE_IN" && !tableSession) {
      setTableSessionError(RESCAN_MESSAGE);
      toast.error(RESCAN_MESSAGE, { duration: 6000 });
      return;
    }

    setIsLoading(true);

    // Generate idempotency key ONCE per submission intent.
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    }

    // ── Route: DELIVERY + ONLINE → Razorpay flow ─────────────────
    if (orderType === 'DELIVERY' && paymentMethod === 'ONLINE') {
      await handleOnlinePayment();
      return;
    }

    // ── Route: DINE-IN or COD → normal order creation ────────────
    try {
      const orderItems = items.map((item) => ({
        menuId:    item.menuItem._id,
        quantity:  item.quantity,
        modifiers: item.selectedModifiers?.map(m => ({ id: m.id })) || [],
      }));

      const orderPayload = {
        orderType,
        tableNumber:
          orderType === "DINE_IN" && tableNumber ? Number(tableNumber) : undefined,
        customer: {
          name:    name.trim(),
          mobile:  mobile.trim(),
          address: orderType === "DELIVERY" ? address.trim() : undefined,
        },
        items: orderItems,
        note:  notes.trim() || undefined,
        idempotencyKey: idempotencyKeyRef.current,
        // Include GPS coords if we got them — backend stores but does not require them
        ...(orderType === "DELIVERY" && deliveryLocation
          ? { deliveryLocation }
          : {}),
      };

      const response = await orderService.placeOrder(orderPayload, tableSession?.guestToken);

      // Save customer details for next visit
      localStorage.setItem(getCustomerStorageKey(), JSON.stringify({
        name:    name.trim(),
        mobile:  mobile.trim(),
        address: address.trim(),
        savedAt: Date.now(),
      }));

      // Set flag BEFORE clearCart so the "empty cart → go home" redirect is suppressed
      orderSubmittedRef.current = true;
      // Clear idempotency key — next order will get a fresh one
      idempotencyKeyRef.current = null;
      clearCart();

      toast.success("Order placed successfully!");
      rememberOrder(response);

      navigate(`/order-success/${response.orderNumber}`, {
        state: {
          estimatedTime: response.estimatedTime,
          orderType,
          tableNumber: orderType === 'DINE_IN' ? tableNumber : null,
          paymentMethod: orderType === 'DELIVERY' ? paymentMethod : 'COD',
        },
      });
    } catch (error: any) {
      const status = error?.response?.status;
      const serverMsg = error?.response?.data?.message;
      if (orderType === "DINE_IN" && (status === 401 || status === 403)) {
        // Table session expired, revoked (QR regenerated) or invalid → re-scan.
        clearTableSession();
        const msg = serverMsg || RESCAN_MESSAGE;
        setTableSessionError(msg);
        toast.error(msg, { duration: 6000 });
      } else {
        toast.error(serverMsg || "Failed to place order. Please try again.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  // isQrTableOrder already covers this

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      {/* Header */}
      <header className="sticky top-0 z-10 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={() => navigate(-1)}
            className="p-2 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          >
            <ArrowLeft className="w-5 h-5 text-gray-600 dark:text-gray-400" />
          </motion.button>
          <h1 className="text-lg font-bold text-gray-900 dark:text-white">Checkout</h1>
        </div>
      </header>

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-6 pb-32">
        {/* Table session rejected — ask the guest to re-scan */}
        {tableSessionError && (
          <div className="flex items-start gap-2 p-4 rounded-2xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800">
            <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-red-700 dark:text-red-300">{tableSessionError}</p>
              <p className="text-xs text-red-600/80 dark:text-red-300/80 mt-1">
                Your cart is saved. Scan the QR code on your table, then come back to checkout.
              </p>
            </div>
          </div>
        )}

        {/* Order Type Selection */}
        {!isQrTableOrder && (
          <motion.section
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white dark:bg-gray-800 rounded-2xl p-4 shadow-sm"
          >
            <h2 className="font-semibold text-gray-900 dark:text-white mb-3">
              Order Type
            </h2>
           {!isTableOrder ? (
  // No table number — show available order types
  <div className="space-y-3">
    {/* Delivery unavailable banner */}
    {!deliveryEnabled && (
      <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700">
        <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <p className="text-xs text-amber-700 dark:text-amber-300">
          Delivery is currently unavailable. You can still place a Take Away order.
        </p>
      </div>
    )}
    <div className="grid grid-cols-2 gap-3">
    {/* Delivery */}
    {deliveryEnabled && (
    <motion.button
      whileTap={{ scale: 0.98 }}
      type="button"
      onClick={() => setOrderType("DELIVERY")}
      className={`p-4 rounded-xl border-2 transition-all ${
        orderType === "DELIVERY"
          ? "border-primary-600 bg-primary-50 dark:bg-primary-900/20"
          : "border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600"
      }`}
    >
      <div className="text-center">
        <div
          className={`w-12 h-12 mx-auto mb-2 rounded-full flex items-center justify-center ${
            orderType === "DELIVERY"
              ? "bg-primary-600 text-white"
              : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400"
          }`}
        >
          <MapPin className="w-6 h-6" />
        </div>
        <p
          className={`font-semibold ${
            orderType === "DELIVERY"
              ? "text-primary-600 dark:text-primary-400"
              : "text-gray-900 dark:text-white"
          }`}
        >
          Delivery
        </p>
        <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
          We deliver to you
        </p>
      </div>
    </motion.button>
    )}

    {/* Take Away */}
    <motion.button
      whileTap={{ scale: 0.98 }}
      type="button"
      onClick={() => setOrderType("TAKE_AWAY")}
      className={`p-4 rounded-xl border-2 transition-all ${
        !deliveryEnabled ? "col-span-2" : ""
      } ${
        orderType === "TAKE_AWAY"
          ? "border-primary-600 bg-primary-50 dark:bg-primary-900/20"
          : "border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600"
      }`}
    >
      <div className="text-center">
        <div
          className={`w-12 h-12 mx-auto mb-2 rounded-full flex items-center justify-center ${
            orderType === "TAKE_AWAY"
              ? "bg-primary-600 text-white"
              : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400"
          }`}
        >
          <ShoppingBag className="w-6 h-6" />
        </div>
        <p
          className={`font-semibold ${
            orderType === "TAKE_AWAY"
              ? "text-primary-600 dark:text-primary-400"
              : "text-gray-900 dark:text-white"
          }`}
        >
          Take Away
        </p>
        <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
          Pick up yourself
        </p>
      </div>
    </motion.button>
    </div>
  </div>
) : (
  <div className="p-4 rounded-xl border-2 border-primary-600 bg-primary-50 dark:bg-primary-900/20">
    <div className="flex items-center gap-3">
      <div className="w-12 h-12 rounded-full bg-primary-600 text-white flex items-center justify-center">
        <User className="w-6 h-6" />
      </div>

      <div>
        <p className="font-bold text-primary-600 dark:text-primary-400">
          Dine In Order
        </p>

        <p className="text-sm text-gray-600 dark:text-gray-300">
          Table {tableNumber} detected from QR Code
        </p>
      </div>
    </div>
  </div>
)}
          </motion.section>
        )}

        {/* Order Summary */}
        <motion.section
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="bg-white dark:bg-gray-800 rounded-2xl p-4 shadow-sm"
        >
          <h2 className="font-semibold text-gray-900 dark:text-white mb-3">
            Order Summary
          </h2>
          <div className="space-y-3">
            {items.map((item, index) => (
              <motion.div
                key={item.cartKey}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.05 }}
                className="flex items-center gap-3"
              >
                <MenuImage
                  src={item.menuItem.image}
                  alt={item.menuItem.name}
                  className="w-14 h-14 rounded-lg"
                />
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-gray-900 dark:text-white line-clamp-1">
                    {item.menuItem.name}
                  </p>
                  {item.selectedModifiers && item.selectedModifiers.length > 0 && (
                    <p className="text-xs text-primary-600 dark:text-primary-400 mt-0.5">
                      {item.selectedModifiers.map(m => m.name).join(', ')}
                    </p>
                  )}
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    x{item.quantity}
                  </p>
                </div>
                <p className="font-semibold text-gray-900 dark:text-white">
                  ₹{((item.menuItem.discountedPrice || item.menuItem.price) + (item.selectedModifiers?.reduce((s, m) => s + m.price, 0) || 0)) * item.quantity}
                </p>
              </motion.div>
            ))}
          </div>
        </motion.section>

        {/* Customer Details Form */}
        <motion.form
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          onSubmit={handleSubmit}
          className="bg-white dark:bg-gray-800 rounded-2xl p-4 shadow-sm space-y-4"
        >
          <h2 className="font-semibold text-gray-900 dark:text-white mb-2">
            Customer Details
          </h2>

          {/* Name */}
          <div>
            <label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1 block">
              Name <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your full name"
                className="input-field pl-10"
              />
            </div>
          </div>

          {/* Mobile */}
          <div>
            <label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1 block">
              Mobile Number <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
              <input
                type="tel"
                value={mobile}
                onChange={(e) => {
                  // BUG 30 FIX: strip +91 prefix when pasting international numbers
                  const digits = e.target.value.replace(/\D/g, '');
                  const cleaned = digits.startsWith('91') && digits.length === 12
                    ? digits.slice(2)
                    : digits;
                  setMobile(cleaned.slice(0, 10));
                }}
                placeholder="10-digit mobile number"
                className="input-field pl-10"
                maxLength={10}
              />
            </div>
          </div>

          {/* Table Number (Dine In) */}
          <AnimatePresence>
            {orderType === "DINE_IN" && (
  <div>
    <label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1 block">
      Table Number
    </label>

    <input
      type="number"
      value={tableNumber || ""}
      disabled={isQrTableOrder}
      onChange={(e) =>
        setTableNumber(
          Number(e.target.value)
        )
      }
      className={`input-field ${
        isQrTableOrder
          ? "bg-gray-100 cursor-not-allowed"
          : ""
      }`}
      placeholder="Enter table number"
    />

    {isQrTableOrder && (
      <p className="mt-1 text-xs text-green-600">
        Table detected from QR Code
      </p>
    )}
  </div>
)}
          </AnimatePresence>

          {/* Address (Delivery) */}
          <AnimatePresence>
            {orderType === 'DELIVERY' && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
              >
                <label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1 block">
                  Delivery Address <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={address}
                  onChange={(e) => {
                    setAddress(e.target.value);
                    // If user manually edits, drop detected state but keep coords
                    if (locationStatus === 'detected') setLocationStatus('idle');
                  }}
                  placeholder="Enter your full delivery address..."
                  rows={3}
                  className="input-field resize-none"
                />

                {/* ── Use current location button ── */}
                <motion.button
                  type="button"
                  whileTap={locationStatus !== 'detecting' && locationStatus !== 'geocoding' ? { scale: 0.97 } : {}}
                  onClick={handleGetLocation}
                  disabled={locationStatus === 'detecting' || locationStatus === 'geocoding'}
                  className={`mt-2 flex items-center gap-2 text-sm font-medium transition-colors ${
                    locationStatus === 'detecting' || locationStatus === 'geocoding'
                      ? 'text-gray-400 dark:text-gray-500 cursor-not-allowed'
                      : locationStatus === 'detected'
                      ? 'text-green-600 dark:text-green-400'
                      : 'text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300'
                  }`}
                >
                  {locationStatus === 'detecting' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Detecting your location…
                    </>
                  ) : locationStatus === 'geocoding' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Finding your address…
                    </>
                  ) : locationStatus === 'detected' ? (
                    <>
                      <CheckCircle className="w-4 h-4" />
                      Address detected — tap to refresh
                    </>
                  ) : (
                    <>
                      <Navigation className="w-4 h-4" />
                      Share my live location (required)
                    </>
                  )}
                </motion.button>

                {/* ── Location error message ── */}
                {locationStatus === 'error' && locationError && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mt-2 flex items-start gap-2 p-3 rounded-xl
                               bg-amber-50 dark:bg-amber-900/20
                               border border-amber-200 dark:border-amber-700"
                  >
                    <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <p className="text-xs text-amber-700 dark:text-amber-300">{locationError}</p>
                  </motion.div>
                )}

                {/* ── Address verified nudge (shown after auto-detect) ── */}
                {locationStatus === 'detected' && (
                  <motion.p
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="mt-1.5 text-xs text-gray-500 dark:text-gray-400"
                  >
                    📍 Current location detected. Please verify your address before placing the order.
                  </motion.p>
                )}

                {/* HTTPS note — geolocation requires secure context in production */}
                {/* Note: browsers block geolocation over plain HTTP in production */}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Payment Method (delivery only) */}
          <AnimatePresence>
            {orderType === 'DELIVERY' && paymentConfig && paymentConfig.deliveryPaymentMode !== 'COD' && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
              >
                <label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 block">
                  Payment Method <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-2 gap-3">
                  {/* Online Payment option */}
                  {(paymentConfig.deliveryPaymentMode === 'PAYMENT_FIRST' || paymentConfig.deliveryPaymentMode === 'BOTH') && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.98 }}
                      onClick={() => setPaymentMethod('ONLINE')}
                      className={`p-3 rounded-xl border-2 transition-all flex items-center gap-2 ${
                        paymentMethod === 'ONLINE'
                          ? 'border-primary-600 bg-primary-50 dark:bg-primary-900/20'
                          : 'border-gray-200 dark:border-gray-700 hover:border-gray-300'
                      }`}
                    >
                      <CreditCard className={`w-5 h-5 ${paymentMethod === 'ONLINE' ? 'text-primary-600' : 'text-gray-400'}`} />
                      <span className={`text-sm font-medium ${paymentMethod === 'ONLINE' ? 'text-primary-600 dark:text-primary-400' : 'text-gray-700 dark:text-gray-300'}`}>
                        Pay Online
                      </span>
                    </motion.button>
                  )}

                  {/* COD option (only for BOTH mode) */}
                  {paymentConfig.deliveryPaymentMode === 'BOTH' && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.98 }}
                      onClick={() => setPaymentMethod('COD')}
                      className={`p-3 rounded-xl border-2 transition-all flex items-center gap-2 ${
                        paymentMethod === 'COD'
                          ? 'border-primary-600 bg-primary-50 dark:bg-primary-900/20'
                          : 'border-gray-200 dark:border-gray-700 hover:border-gray-300'
                      }`}
                    >
                      <Banknote className={`w-5 h-5 ${paymentMethod === 'COD' ? 'text-primary-600' : 'text-gray-400'}`} />
                      <span className={`text-sm font-medium ${paymentMethod === 'COD' ? 'text-primary-600 dark:text-primary-400' : 'text-gray-700 dark:text-gray-300'}`}>
                        Cash on Delivery
                      </span>
                    </motion.button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Order Notes */}
          <div>
            <label className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1 block">
              Order Notes (Optional)
            </label>
            <div className="relative">
              <MessageSquare className="absolute left-3 top-3 w-5 h-5 text-gray-400" />
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any special instructions..."
                rows={2}
                className="input-field pl-10 resize-none"
              />
            </div>
          </div>
        </motion.form>

        {/* Bill Details */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="bg-white dark:bg-gray-800 rounded-2xl p-4 shadow-sm"
        >
          <h2 className="font-semibold text-gray-900 dark:text-white mb-3">
            Bill Details
          </h2>
          <div className="space-y-2">
            <div className="flex justify-between text-gray-600 dark:text-gray-400">
              <span>Item Total</span>
              <span>₹{subtotal}</span>
            </div>
            {orderType === 'DELIVERY' && (
              <div className="flex justify-between text-gray-600 dark:text-gray-400">
                <span>Delivery Charge</span>
                <span>{deliveryCharge > 0 ? `₹${deliveryCharge}` : 'FREE'}</span>
              </div>
            )}
            <div className="border-t border-gray-200 dark:border-gray-700 pt-2 flex justify-between font-bold text-gray-900 dark:text-white">
              <span>To Pay</span>
              <span>₹{totalAmount}</span>
            </div>
          </div>
        </motion.div>
      </div>

      {/* Sticky Place Order Button */}
      <div className="fixed bottom-0 left-0 right-0 bg-white dark:bg-gray-900 border-t border-gray-100 dark:border-gray-800 p-4 safe-bottom">
        <div className="max-w-2xl mx-auto">
          <motion.button
  whileTap={{ scale: 0.98 }}
  onClick={() => handleSubmit()}
  disabled={
    isLoading ||
    !settings?.shopOpen ||
    (orderType === 'DELIVERY' && !deliveryLocation)
  }
  className={`w-full flex items-center justify-center gap-2 ${
    !settings?.shopOpen || (orderType === 'DELIVERY' && !deliveryLocation)
      ? "bg-gray-400 cursor-not-allowed text-white py-4 rounded-xl"
      : "btn-primary"
  }`}
>
  {isLoading ? (
    <>
      <Loader2 className="w-5 h-5 animate-spin" />
      {payingOnline ? 'Processing Payment...' : 'Placing Order...'}
    </>
  ) : !settings?.shopOpen ? (
    <>
      <CheckCircle className="w-5 h-5" />
      Restaurant Closed
    </>
  ) : orderType === 'DELIVERY' && !deliveryLocation ? (
    <>
      <Navigation className="w-5 h-5" />
      Share Location to Continue
    </>
  ) : (
    <>
      <CheckCircle className="w-5 h-5" />
      {orderType === 'DELIVERY' && paymentMethod === 'ONLINE'
        ? `Pay ₹${totalAmount}`
        : `Place Order − ₹${totalAmount}`
      }
    </>
  )}
</motion.button>
        </div>
      </div>
    </div>
  );
}
