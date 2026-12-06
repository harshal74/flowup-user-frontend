import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { ThemeProvider, CartProvider, RestaurantProvider } from './context';
import { HomePage } from './pages/HomePage';
import { CheckoutPage } from './pages/CheckoutPage';
import { OrderSuccessPage } from './pages/OrderSuccessPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { SlugResolver } from './components/SlugResolver';
import { LandingPage } from './pages/LandingPage';
import { QrResolver } from './components/QrResolver';
import { hasRestaurantId, hasSlugPath, getRestaurantSlug, setRestaurantId } from './utils/restaurantId';
import { getQrTokenFromUrl } from './utils/tableSession';
import { getOrderNumberFromPath, getTrackedOrder } from './utils/orderTracking';
import { OrderStatusPage } from './pages/OrderStatusPage';

/**
 * On app boot, extract ?restaurant= from the URL and persist it
 * in sessionStorage. This runs once before React renders.
 */
function initRestaurantFromUrl(): void {
  const params = new URLSearchParams(window.location.search);
  const id = params.get('restaurant');
  if (id && id.trim()) {
    setRestaurantId(id.trim());
  }
}

/**
 * Order status pages opened in a new tab/after a restart have no restaurant in
 * sessionStorage yet. Restore it from the order saved on this device so the
 * page doesn't fall through to "Restaurant not found".
 */
function initRestaurantFromTrackedOrder(): void {
  const tracked = getTrackedOrder(getOrderNumberFromPath() || undefined);
  if (tracked?.restaurantId && !hasRestaurantId()) setRestaurantId(tracked.restaurantId);
}

// Run immediately on module load
initRestaurantFromUrl();
initRestaurantFromTrackedOrder();

function App() {
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';

  // Table QR scan: /q/<qrToken> or ?q=<qrToken>. Handled before anything else
  // so a fresh scan always wins over a restaurant already stored in this tab.
  const qrToken = getQrTokenFromUrl();
  if (qrToken) {
    return (
      <ThemeProvider>
        <QrResolver qrToken={qrToken} />
      </ThemeProvider>
    );
  }

  // Root URL with no restaurant context → intentional FlowUp entry page.
  // (No slug, no ?restaurant= id, and not a resolvable slug path.)
  if (pathname === '/' && !hasRestaurantId() && !hasSlugPath()) {
    return (
      <ThemeProvider>
        <LandingPage />
      </ThemeProvider>
    );
  }

  // If we have a slug-based path (/:slug or /restaurant/:slug) but no
  // restaurantId resolved yet, render the resolver which converts the slug
  // to a restaurantId and reloads.
  const slug = getRestaurantSlug();
  if (slug && !hasRestaurantId()) {
    return <SlugResolver slug={slug} />;
  }

  // If no restaurantId is available and no slug path, show not-found.
  // Exception: /order/:orderNumber and /order-success/:orderNumber pages
  // don't need a restaurantId — they authenticate via tracking token only.
  const isOrderStatusPath = /^\/order(?:-success)?\/[^/]+\/?$/.test(pathname);
  if (!hasRestaurantId() && !hasSlugPath() && !isOrderStatusPath) {
    return (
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
    );
  }

  return (
    <ThemeProvider>
      <BrowserRouter>
        {/* CartProvider is outside RestaurantProvider so order status pages
            (which don't need restaurant data) can still use the cart for Reorder. */}
        <CartProvider>
          <Routes>
            {/* Order status and order success pages do NOT need RestaurantProvider.
                They authenticate via tracking token only and fetch their own data. */}
            <Route path="/order/:orderNumber" element={<OrderStatusPage />} />
            <Route path="/order-success/:orderNumber" element={<OrderSuccessPage />} />

            {/* All other routes need restaurant context */}
            <Route path="/*" element={
              <RestaurantProvider>
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/restaurant/:slug" element={<HomePage />} />
                  <Route path="/checkout" element={<CheckoutPage />} />
                  <Route path="/table/:tableNumber" element={<HomePage />} />
                  {/* Root-level slug: app.flowup.co.in/brew-cafe */}
                  <Route path="/:slug" element={<HomePage />} />
                  <Route path="*" element={<NotFoundPage />} />
                </Routes>
              </RestaurantProvider>
            } />
          </Routes>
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
