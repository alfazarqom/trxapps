export type PageId =
  | 'home'
  | 'shop'
  | 'product-detail'
  | 'bag'
  | 'checkout'
  | 'shipping-address'
  | 'order-confirmed'
  | 'live-chat'
  | 'notifications'
  | 'profile'
  | 'customer-service'
  | 'about'
  | 'legal'
  | 'payment-security'
  | 'pnl-phone'
  | 'pnl-login'
  | 'pnl-register';

export type ProductCategory = string;

/** Strict API Contract: Variant */
export interface Variant {
  id: string;
  size: string;
  color: string;
  price: number;
  sale_price: number | null;
  image_link: string;
  additional_image_link: string[];
  quantity_to_sell_on_facebook: number;
}

/** Flat wire record returned by Products Catalog API v2.0 (one row per variant). */
export interface FlatProductCatalogItem {
  id: string;
  item_group_id: string;
  title: string;
  description: string;
  rich_text_description: string;
  brand: string;
  product_type: string;
  google_product_category: string;
  availability: string;
  condition: string;
  size: string;
  color: string;
  price: string;
  sale_price: string;
  sale_price_effective_date: string;
  link: string;
  image_link: string;
  additional_image_link: string[];
  quantity_to_sell_on_facebook: number;
  custom_label_0: string;
  custom_label_1: string;
  custom_label_2: string;
  created_at: string;
  updated_at: string;
  fb_product_category: string;
  gtin: string;
  mpn: string;
  custom_label_3: string;
  custom_label_4: string;
}

/** Internal grouped Product model used by UI and checkout. */
/** Strict API Contract: Product */
export interface Product {
  id: string;
  link: string | null;
  brand: string;
  title: string;
  variants: Variant[];
  condition: string;
  description: string;
  availability: string;
  product_type: string;
  rich_text_description: string | null;
  google_product_category: string | null;
}

/** Strict API Contract: Response wrapper */
export interface ProductsApiResponse {
  success: boolean;
  data: FlatProductCatalogItem[];
}

export interface BagItem {
  product_id: string;
  title: string;
  variant: Variant;
  quantity: number;
}

export interface ShippingAddress {
  label: 'Home' | 'Office' | 'Other';
  name: string;
  phone: string;
  street: string;
  postcode: string;
  city: string;
  state: string;
  notes: string;
  isDefault: boolean;
}

export type ShippingMethodId = 'dhl' | 'poslaju' | 'pickup';
export type PaymentMethodId = 'bank' | 'ewallet' | 'card' | 'cod';

export interface OrderRecord {
  orderNumber: string;
  pickupCode: string;
  pickupWindow: string;
  items: BagItem[];
  shippingMethod: ShippingMethodId;
  paymentMethod: PaymentMethodId;
  shippingCost: number;
  discount: number;
  totalPaid: number;
  status:
    | 'Pending Confirmation'
    | 'Confirmed'
    | 'Rejected'
    | 'Ready Today'
    | 'Processing'
    | 'In Transit';
  createdAt: string;
  addressSummary: string;
  expiresAt?: string;
  whatsappUrl?: string;
  savedToSupabase?: boolean;
}

export interface ChatMessage {
  id: string;
  sender: 'specialist' | 'customer';
  text: string;
  timestamp: string;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  time: string;
  kind: 'order' | 'promo' | 'tradein';
  targetPage: PageId;
  targetHash?: string;
  read: boolean;
}

export interface UserProfile {
  name: string;
  phone: string;
  email: string;
  memberLabel: string;
  tradeInCredit: number;
  avatar: string;
  isSignedIn: boolean;
}
