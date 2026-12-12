import { createContext, useContext, useReducer, useEffect, useState, type ReactNode } from 'react';
import type { CartItem, MenuItem, SelectedModifier } from '../types';

interface CartState {
  items: CartItem[];
  totalItems: number;
  subtotal: number;
}

/** Build a stable key: item._id + sorted selected modifier IDs */
function buildCartKey(itemId: string, mods: SelectedModifier[] = []): string {
  const sortedIds = [...mods].sort((a, b) => a.id.localeCompare(b.id)).map(m => m.id).join(',');
  return sortedIds ? `${itemId}:${sortedIds}` : itemId;
}

/** Unit price = base price + modifier extras */
function unitPrice(item: CartItem): number {
  const base = item.menuItem.discountedPrice || item.menuItem.price;
  const extra = (item.selectedModifiers || []).reduce((s, m) => s + m.price, 0);
  return base + extra;
}

type CartAction =
  | { type: 'ADD_ITEM'; payload: { item: MenuItem; selectedModifiers?: SelectedModifier[] } }
  | { type: 'REMOVE_ITEM'; payload: string }                              // cartKey
  | { type: 'UPDATE_QUANTITY'; payload: { cartKey: string; quantity: number } }
  | { type: 'CLEAR_CART' }
  | { type: 'LOAD_CART'; payload: CartItem[] };

interface CartContextType {
  items: CartItem[];
  totalItems: number;
  subtotal: number;
  /** Add one of this item (with optional modifiers) to cart */
  addItem: (item: MenuItem, selectedModifiers?: SelectedModifier[]) => void;
  /** Remove all quantity of a cartKey */
  removeItem: (cartKey: string) => void;
  /** Set quantity by cartKey */
  updateQuantity: (cartKey: string, quantity: number) => void;
  clearCart: () => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);
const CART_STORAGE_KEY = 'flowup_cart';

// Persisted carts older than this are discarded on read (stale-cart pruning).
const CART_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Shape written to localStorage under flowup_cart_{restaurantId}:
 *   { savedAt: number, items: CartItem[] }
 * Legacy entries written by older builds are plain item arrays — they are
 * adopted once (no timestamp → cannot be older than unknown, so we re-stamp
 * them with a fresh savedAt on the next write) and thereafter age-pruned.
 */
interface PersistedCart {
  savedAt: number;
  items: CartItem[];
}

/** Parse a stored cart. Returns null when the record is absent or corrupt. */
function readPersistedCart(raw: string | null): { savedAt: number | null; items: CartItem[] } | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      // Legacy array shape — adopt with unknown age.
      return { savedAt: null, items: parsed as CartItem[] };
    }
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt) &&
      Array.isArray(parsed.items)
    ) {
      return { savedAt: parsed.savedAt, items: parsed.items as CartItem[] };
    }
    return null;
  } catch {
    return null;
  }
}

function calculateTotals(items: CartItem[]): { totalItems: number; subtotal: number } {
  const totalItems = items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotal   = items.reduce((sum, i) => sum + unitPrice(i) * i.quantity, 0);
  return { totalItems, subtotal };
}

function cartReducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    case 'ADD_ITEM': {
      const { item, selectedModifiers = [] } = action.payload;
      const cartKey = buildCartKey(item._id, selectedModifiers);
      const existingIndex = state.items.findIndex(i => i.cartKey === cartKey);

      if (existingIndex > -1) {
        const newItems = [...state.items];
        newItems[existingIndex] = { ...newItems[existingIndex], quantity: newItems[existingIndex].quantity + 1 };
        return { items: newItems, ...calculateTotals(newItems) };
      }

      const newItems = [...state.items, { menuItem: item, quantity: 1, selectedModifiers, cartKey }];
      return { items: newItems, ...calculateTotals(newItems) };
    }

    case 'REMOVE_ITEM': {
      const newItems = state.items.filter(i => i.cartKey !== action.payload);
      return { items: newItems, ...calculateTotals(newItems) };
    }

    case 'UPDATE_QUANTITY': {
      if (action.payload.quantity <= 0) {
        const newItems = state.items.filter(i => i.cartKey !== action.payload.cartKey);
        return { items: newItems, ...calculateTotals(newItems) };
      }
      const newItems = state.items.map(i =>
        i.cartKey === action.payload.cartKey ? { ...i, quantity: action.payload.quantity } : i
      );
      return { items: newItems, ...calculateTotals(newItems) };
    }

    case 'CLEAR_CART':
      return { items: [], totalItems: 0, subtotal: 0 };

    case 'LOAD_CART': {
      // Ensure cartKey exists on loaded items (backward compat — older stored carts lack it)
      const items = action.payload.map(i => ({
        ...i,
        cartKey: i.cartKey || buildCartKey(i.menuItem._id, i.selectedModifiers || []),
      }));
      return { items, ...calculateTotals(items) };
    }

    default:
      return state;
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(cartReducer, { items: [], totalItems: 0, subtotal: 0 });
  const [hydrated, setHydrated] = useState(false);

  // Cart key is scoped to the active restaurant so visiting a different
  // restaurant never loads a stale cart from another restaurant.
  const cartKey = `flowup_cart_${
    sessionStorage.getItem('flowup_restaurantId') ||
    (import.meta.env.VITE_RESTAURANT_ID as string) ||
    'default'
  }`;

  useEffect(() => {
    const stored = localStorage.getItem(cartKey);
    const parsed = readPersistedCart(stored);
    if (parsed) {
      const expired =
        parsed.savedAt !== null && Date.now() - parsed.savedAt > CART_RETENTION_MS;
      if (expired) {
        // Older than 7 days — drop the persisted cart for THIS restaurant only.
        localStorage.removeItem(cartKey);
      } else if (Array.isArray(parsed.items) && parsed.items.length > 0) {
        dispatch({ type: 'LOAD_CART', payload: parsed.items });
      }
    } else if (stored !== null) {
      // Unreadable record — clear it so it cannot linger forever.
      localStorage.removeItem(cartKey);
    }
    setHydrated(true);
  }, [cartKey]);

  // Persist the cart under the active restaurant's key. savedAt is refreshed
  // on every content change, so an actively used cart never ages out.
  useEffect(() => {
    if (!hydrated) return;
    if (state.items.length === 0) localStorage.removeItem(cartKey);
    else localStorage.setItem(cartKey, JSON.stringify({ savedAt: Date.now(), items: state.items } as PersistedCart));
  }, [state.items, hydrated, cartKey]);

  return (
    <CartContext.Provider value={{
      items:        state.items,
      totalItems:   state.totalItems,
      subtotal:     state.subtotal,
      addItem:      (item, selectedModifiers) => dispatch({ type: 'ADD_ITEM', payload: { item, selectedModifiers } }),
      removeItem:   (cartKey) => dispatch({ type: 'REMOVE_ITEM', payload: cartKey }),
      updateQuantity: (cartKey, quantity) => dispatch({ type: 'UPDATE_QUANTITY', payload: { cartKey, quantity } }),
      clearCart:    () => { dispatch({ type: 'CLEAR_CART' }); localStorage.removeItem(cartKey); },
    }}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
}
