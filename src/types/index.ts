// Restaurant Settings — matches backend field names exactly
export interface RestaurantSettings {
  _id: string;
  restaurantId?: string;
  restaurantName: string;
  restaurantDescription: string;
  restaurantLogo: string;
  contactNumber: string;
  whatsappNumber: string;
  address: string;
  openingTime: string;
  closingTime: string;
  deliveryCharge: number;
  minimumOrderAmount: number;
  shopOpen: boolean;
  currency?: string;
  email?: string;
  averagePreparationTime?: number;
  feedbackEnabled?: boolean;
  whatsappNotificationsEnabled?: boolean;
  rating?: number;
  totalReviews?: number;
  /** Dynamic table configuration */
  totalTables?: number;
  /** When false, Delivery orders are disabled — only Take Away and Dine In are available */
  onlineDeliveryEnabled?: boolean;
}

// Category
export interface Category {
  _id: string;
  name: string;
  description?: string;
  image?: string;
  displayOrder: number;
  isActive: boolean;
}

// Menu Item — categoryId can be a populated object or a plain string ID
export interface MenuItemCategory {
  _id: string;
  name: string;
}

export interface MenuItem {
  _id: string;
  categoryId: string | MenuItemCategory;
  name: string;
  description?: string;
  image: string;
  price: number;
  discountedPrice?: number;
  isVeg: boolean;
  isAvailable: boolean;
  isRecommended: boolean;
  /** Structured add-ons returned by the public menu API */
  modifiers?: { _id: string; name: string; price: number; isAvailable: boolean }[];
}

/** One selected modifier on a cart line */
export interface SelectedModifier {
  id: string;    // the modifier's _id
  name: string;
  price: number;
}

// Cart Item
export interface CartItem {
  menuItem: MenuItem;
  quantity: number;
  /** Modifiers chosen by the customer for this cart line */
  selectedModifiers?: SelectedModifier[];
  /** Unique key within the cart — allows the same item with different modifiers */
  cartKey: string;
}

// Order Type
export type OrderType = 'DINE_IN' | 'DELIVERY' | 'TAKE_AWAY';

// Order item sent to backend
export interface OrderItem {
  menuId: string;
  quantity: number;
  itemNote?: string;
  /** Modifier IDs chosen by customer — price enforced server-side */
  modifiers?: { id: string }[];
}

// Order Payload — matches backend createOrder controller exactly
export interface OrderPayload {
  orderType: OrderType;
  tableNumber?: number;
  customer: {
    name: string;
    mobile: string;
    address?: string;
  };
  items: OrderItem[];
  note?: string;
  /** Optional GPS coordinates for delivery orders */
  deliveryLocation?: {
    latitude: number;
    longitude: number;
  };
  /** Idempotency key — prevents duplicate orders on retry/double-click */
  idempotencyKey?: string;
  /** Payment method for delivery orders */
  paymentMethod?: 'COD' | 'ONLINE';
}

// Public order status (GET /api/public/orders/:orderNumber)
export type OrderStatus =
  | 'PENDING' | 'ACCEPTED' | 'PREPARING' | 'READY'
  | 'OUT_FOR_DELIVERY' | 'COMPLETED' | 'REJECTED' | 'CANCELLED';

export interface TrackedOrder {
  orderNumber: string;
  restaurantId: string;
  restaurantName: string;
  contactNumber: string;
  orderType: OrderType;
  tableNumber: number | null;
  status: OrderStatus;
  paymentMethod: 'COD' | 'ONLINE';
  paymentStatus: 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED';
  refundStatus: string;
  items: { name: string; quantity: number; price: number; subtotal: number }[];
  totalItems: number;
  subtotalAmount: number;
  deliveryCharge: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  estimatedTime: number | null;
  createdAt: string;
  acceptedAt: string | null;
  completedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string;
  cancellationReason: string;
  feedbackEnabled?: boolean;
  feedbackSubmitted?: boolean;
}

// Order Response
export interface OrderResponse {
  /** Secret proof of ownership; required to open the order status page. */
  trackingToken?: string;
  _id: string;
  orderNumber: string;
  status: string;
  estimatedTime: number | null;
}

// Payment config from backend
export interface PaymentConfig {
  deliveryPaymentMode: 'COD' | 'PAYMENT_FIRST' | 'BOTH';
  razorpayKeyId: string;
}

// API Response
export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
}
