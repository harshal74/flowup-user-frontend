import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { ThemeProvider, CartProvider, RestaurantProvider } from './context';
import { HomePage } from './pages/HomePage';
import { CheckoutPage } from './pages/CheckoutPage';
import { OrderSuccessPage } from './pages/OrderSuccessPage';
import { OrderStatusPage } from './pages/OrderStatusPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { SlugResolver } from './components/SlugResolver';
import { LandingPage } from './pages/LandingPage';
import { QrResolver } from './components/QrResolver';
import { hasRestaurantId, hasSlugPath, getRestaurantSlug, setRestaurantId } from './utils/restaurantId';
import { getQrTokenFromUrl } from './utils/tableSession';
import { getOrderNumberFromPath, getTrackedOrder } from './utils/orderTracking';

// ── Boot-time initialization (runs before first render) ───────────
// 1. Restore restaurantId from ?restaurant= query param
const _urlParams = new URLSearchParams(window.location.search);
const _urlRestaurantId = _urlParams.get('restaurant');
if (_urlRestaurantId?.trim()) {
  setRestaurantId(_urlRestaurantId.trim());
}

// 2. For order status pages opened in a new tab (empty sessionStorage),
//    restore restaurantId from the tracked order in localStorage.
//    This runs before React renders so hasRestaurantId() is correct on first render.
const _orderNumFromPath = getOrderNumberFromPath();
if (_orderNumFromPath) {
  const _tracked = getTrackedOrder(_orderNumFromPath);
  if (_tracked?.restaurantId && !hasRestaurantId()) {
    setRestaurantId(_tracked.restaurantId);
  }
}

function App() {
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';

  // ── 1. Table QR scan ─────────────────────────────────────────
  const qrToken = getQrTokenFromUrl();
  if (qrToken) {
    return (
      <ThemeProvider>
        <QrResolver qrToken={qrToken} />
      </ThemeProvider>
    );
  }

  // ── 2. Order status / order success — ALWAYS render these ────
  // These pages only need a tracking token from localStorage.
  // They must NEVER be blocked by missing restaurantId.
  const isOrderPath = /^\/order(?:-success)?\/[^/]+\/?$/.test(pathname);
  if (isOrderPath) {
    return (
      <ThemeProvider>
        <BrowserRouter>
          <CartProvider>
            <Routes>
              <Route path="/order/:orderNumber" element={<OrderStatusPage />} />
              <Route path="/order-success/:orderNumber" element={<OrderSuccessPage />} />
              <Route path="*" element={<OrderStatusPage />} />
            </Routes>
            <Toaster position="top-center" toastOptions={{ duration: 3000 }} />
          </CartProvider>
        </BrowserRouter>
      </ThemeProvider>
    );
  }

  // ── 3. Root with no context → landing page ───────────────────
  if (pathname === '/' && !hasRestaurantId() && !hasSlugPath()) {
    return (
      <ThemeProvider>
        <LandingPage />
      </ThemeProvider>
    );
  }

  // ── 4. Slug path without resolved restaurantId ───────────────
  const slug = getRestaurantSlug();
  if (slug && !hasRestaurantId()) {
    return <SlugResolver slug={slug} />;
  }

  // ── 5. No restaurantId and no slug → restaurant not found ────
  if (!hasRestaurantId() && !hasSlugPath()) {
    return (
      <ThemeProvider>
        <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-950 p-6">
          <div className="text-center max-w-sm">
            <div className="w-20 h-20 mx-auto mb-6 bg-orange-100 dark:bg-orange-900/30 rounded-full flex items-center justify-center">
              <span className="text-4xl">🍽️</span>
            </div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
              Restaurant Not Found
            </h1>
            <p className="text-gray-600 dark:text-gray-400 text-sm">
              Please scan a valid QR code at the restaurant to access the menu.
            </p>
          </div>
        </div>
      </ThemeProvider>
    );
  }

  // ── 6. Normal restaurant app ─────────────────────────────────
  return (
    <ThemeProvider>
      <BrowserRouter>
        <CartProvider>
          <RestaurantProvider>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/restaurant/:slug" element={<HomePage />} />
              <Route path="/checkout" element={<CheckoutPage />} />
              <Route path="/order/:orderNumber" element={<OrderStatusPage />} />
              <Route path="/order-success/:orderNumber" element={<OrderSuccessPage />} />
              <Route path="/table/:tableNumber" element={<HomePage />} />
              <Route path="/:slug" element={<HomePage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </RestaurantProvider>
          <Toaster
            position="top-center"
            toastOptions={{
              duration: 3000,
              style: {
                background: 'var(--toast-bg)',
                color: 'var(--toast-color)',
                borderRadius: '12px',
                padding: '12px 16px',
                fontSize: '14px',
                fontWeight: '500',
              },
            }}
          />
        </CartProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
}

export default App;
