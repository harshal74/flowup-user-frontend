import { motion } from 'framer-motion';
import { SearchX, Home } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

/** Shown for unknown orders, edited URLs, or orders placed on another device. */
export function OrderNotFound({ error = false, onRetry }: { error?: boolean; onRetry?: () => void }) {
  const navigate = useNavigate();
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-950 p-6">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-sm text-center">
        <div className="w-16 h-16 mx-auto mb-4 bg-gray-200 dark:bg-gray-800 rounded-2xl flex items-center justify-center">
          <SearchX className="w-8 h-8 text-gray-500" />
        </div>
        <h1 className="text-lg font-bold text-gray-900 dark:text-white mb-2">
          {error ? "Couldn't load your order" : 'Order not found'}
        </h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {error
            ? 'Please check your internet connection and try again.'
            : 'We can only show orders that were placed from this device. Please check with the restaurant staff if you need help.'}
        </p>
        <div className="mt-6 flex flex-col gap-3">
          {error && onRetry && (
            <button onClick={onRetry} className="btn-primary">Try again</button>
          )}
          <button
            onClick={() => navigate('/')}
            className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gray-200 dark:bg-gray-800 text-gray-800 dark:text-gray-200 text-sm font-semibold"
          >
            <Home className="w-4 h-4" /> Back to Menu
          </button>
        </div>
      </motion.div>
    </div>
  );
}

export function OrderLoading({ label = 'Loading your order…' }: { label?: string }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-950">
      <div className="text-center">
        <div className="w-10 h-10 mx-auto border-4 border-primary-500 border-t-transparent rounded-full animate-spin" />
        <p className="mt-4 text-sm text-gray-500 dark:text-gray-400">{label}</p>
      </div>
    </div>
  );
}
