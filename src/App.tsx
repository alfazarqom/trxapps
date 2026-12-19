import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, Share, ShoppingBag } from 'lucide-react';
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useMatch,
  useNavigate,
} from 'react-router-dom';
import {
  fetchSessionProfile,
  logoutSession,
  saveCustomerAddress,
} from './api/auth';
import { fetchChatMessages, sendChatMessage } from './api/chat';
import { hasActiveSession } from './api/client';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './api/notifications';
import {
  createTrxOrder,
  fetchOrderHistory,
  fetchOrderStatus,
  formatOrderStatusLabel,
} from './api/orders';
import {
  fetchTrxProducts,
  getDefaultVariant,
  getEffectivePrice,
  isProductAvailable,
  isValidStoredBagItem,
} from './api/products';
import { calculateTradeInQuote } from './api/tradeIn';
import { AppHeader, BottomNav, SubHeader } from './components/layout/AppShell';
import { BagPage } from './components/pages/BagPage';
import { CHECKOUT_SHIPPING_OPTIONS, CheckoutPage } from './components/pages/CheckoutPage';
import { HomePage } from './components/pages/HomePage';
import {
  AboutPage,
  CustomerServicePage,
  LegalPage,
  PaymentSecurityPage,
} from './components/pages/InfoPages';
import {
  LiveChatComposer,
  LiveChatHeader,
  LiveChatPage,
} from './components/pages/LiveChatPage';
import { NotificationsPage } from './components/pages/NotificationsPage';
import { OrderConfirmedPage } from './components/pages/OrderConfirmedPage';
import {
  LoginPage,
  PhoneLookupPage,
  RegisterPage,
} from './components/pages/PhoneLookupPages';
import { ProductDetailPage } from './components/pages/ProductDetailPage';
import { ProfilePage } from './components/pages/ProfilePage';
import { ShippingAddressPage } from './components/pages/ShippingAddressPage';
import { ShopPage } from './components/pages/ShopPage';
import {
  VariantBottomSheet,
  type VariantSheetMode,
} from './components/ui/VariantBottomSheet';
import {
  formatAddress,
  formatRM,
  INITIAL_ADDRESS,
  INITIAL_CHAT,
  INITIAL_NOTIFICATIONS,
  INITIAL_USER,
} from './data';
import type {
  AppNotification,
  BagItem,
  ChatMessage,
  OrderRecord,
  PageId,
  PaymentMethodId,
  Product,
  ProductCategory,
  ShippingAddress,
  ShippingMethodId,
  UserProfile,
  Variant,
} from './types';

const PAGE_ROUTES: Record<PageId, string> = {
  home: '/',
  shop: '/shop',
  'product-detail': '/product',
  bag: '/bag',
  checkout: '/checkout',
  'shipping-address': '/checkout/shipping-address',
  'order-confirmed': '/order-confirmed',
  'live-chat': '/live-chat',
  notifications: '/notifications',
  profile: '/profile',
  'customer-service': '/customer-service',
  about: '/about',
  legal: '/legal',
  'payment-security': '/payment-security',
  'pnl-phone': '/auth/phone',
  'pnl-login': '/auth/login',
  'pnl-register': '/auth/register',
};

function getPageFromPath(pathname: string): PageId {
  if (pathname === '/' || pathname === '') return 'home';
  if (pathname.startsWith('/product/') || pathname === '/product') return 'product-detail';
  if (pathname === '/checkout/shipping-address') return 'shipping-address';
  const entry = Object.entries(PAGE_ROUTES).find(
    ([, path]) => path !== '/' && pathname === path
  );
  return (entry?.[0] as PageId | undefined) ?? 'home';
}

function loadStored<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function loadStoredBag(): BagItem[] {
  const raw = loadStored<unknown>('trx_bag', []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(isValidStoredBagItem);
}

function loadStoredOrders(): OrderRecord[] {
  const raw = loadStored<unknown>('trx_orders', []);
  if (!Array.isArray(raw) || raw.length === 0) return [];
  return raw
    .filter(
      (entry): entry is OrderRecord =>
        !!entry &&
        typeof entry === 'object' &&
        'orderNumber' in entry &&
        (entry as OrderRecord).orderNumber !== '#TRX-2026-8419'
    )
    .map((order) => ({
      ...order,
      items: Array.isArray(order.items) ? order.items.filter(isValidStoredBagItem) : [],
    }));
}

function loadStoredAddress(): ShippingAddress {
  const stored = loadStored<ShippingAddress>('trx_address', INITIAL_ADDRESS);
  if (stored.name === 'Aiman Hakim' && stored.street.includes('Residensi TRX')) {
    return INITIAL_ADDRESS;
  }
  return stored;
}

function loadStoredChat(): ChatMessage[] {
  const stored = loadStored<ChatMessage[]>('trx_chat', INITIAL_CHAT);
  if (!Array.isArray(stored)) return [];
  return stored.filter((m) => !['m1', 'm2', 'm3'].includes(m.id));
}

function loadStoredNotifications(): AppNotification[] {
  const stored = loadStored<AppNotification[]>('trx_notifications', INITIAL_NOTIFICATIONS);
  if (!Array.isArray(stored)) return [];
  return stored.filter((n) => !['n1', 'n2', 'n3'].includes(n.id));
}

function loadStoredUser(): UserProfile {
  const stored = loadStored<UserProfile>('trx_user', INITIAL_USER);
  if (stored.email === 'aiman.hakim@icloud.com') {
    return INITIAL_USER;
  }
  // Session tokens live strictly in memory, so require an active session for signed-in status
  return { ...stored, isSignedIn: hasActiveSession() };
}

function saveStored<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

function formatNowHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export default function App() {
  const mainRef = useRef<HTMLElement | null>(null);
  const routerNavigate = useNavigate();
  const location = useLocation();
  const productMatch = useMatch('/product/:productId');

  const page = getPageFromPath(location.pathname);
  const activeHash = location.hash ? location.hash.slice(1) : undefined;
  const routeProductId = productMatch?.params.productId;

  // Live API product state (single source of truth)
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState<boolean>(true);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingProducts(true);
    setProductsError(null);

    fetchTrxProducts(controller.signal)
      .then((data) => {
        setProducts(data);
        setLoadingProducts(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const message =
          err instanceof Error ? err.message : 'Unable to reach product catalogue';
        setProductsError(message);
        setLoadingProducts(false);
      });

    return () => controller.abort();
  }, [reloadNonce]);

  const reloadProducts = useCallback(() => {
    setReloadNonce((n) => n + 1);
  }, []);

  const [selectedCategory, setSelectedCategory] = useState<ProductCategory>('All');
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [lookupPhone, setLookupPhone] = useState<string>('');
  const [lookupCountryCode, setLookupCountryCode] = useState<string>('+60');
  const [pnlBusy, setPnlBusy] = useState(false);
  const [sheetMode, setSheetMode] = useState<VariantSheetMode | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Lifted checkout state so global footer Place Order stays synced
  const [checkoutShipping, setCheckoutShipping] = useState<ShippingMethodId>('dhl');
  const [checkoutPayment, setCheckoutPayment] = useState<PaymentMethodId>('card');
  const [checkoutTerms, setCheckoutTerms] = useState(true);
  const [checkoutTermsError, setCheckoutTermsError] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const [bag, setBag] = useState<BagItem[]>(() => loadStoredBag());
  const [address, setAddress] = useState<ShippingAddress>(() => loadStoredAddress());
  const [shippingReturnPage, setShippingReturnPage] = useState<'checkout' | 'profile'>('checkout');
  const [orders, setOrders] = useState<OrderRecord[]>(() => loadStoredOrders());
  const [activeOrder, setActiveOrder] = useState<OrderRecord | null>(
    () => loadStoredOrders()[0] ?? null
  );
  const [chat, setChat] = useState<ChatMessage[]>(() => loadStoredChat());
  const [notifications, setNotifications] = useState<AppNotification[]>(() =>
    loadStoredNotifications()
  );
  const [user, setUser] = useState<UserProfile>(() => loadStoredUser());

  useEffect(() => saveStored('trx_bag', bag), [bag]);
  useEffect(() => saveStored('trx_address', address), [address]);
  useEffect(() => saveStored('trx_orders', orders), [orders]);
  useEffect(() => saveStored('trx_chat', chat), [chat]);
  useEffect(() => saveStored('trx_notifications', notifications), [notifications]);
  useEffect(() => saveStored('trx_user', { ...user, isSignedIn: false }), [user]);

  const syncCustomerData = useCallback(async () => {
    if (!hasActiveSession()) return;
    try {
      const [sessionRes, ordersRes, notifRes, chatRes] = await Promise.allSettled([
        fetchSessionProfile(),
        fetchOrderHistory(20),
        fetchNotifications(),
        fetchChatMessages(),
      ]);

      if (sessionRes.status === 'fulfilled') {
        setUser(sessionRes.value.profile);
        const defaultAddr =
          sessionRes.value.addresses.find((a) => a.isDefault) ?? sessionRes.value.addresses[0];
        if (defaultAddr) {
          setAddress(defaultAddr);
        }
      }
      if (ordersRes.status === 'fulfilled') {
        setOrders(ordersRes.value);
        if (ordersRes.value.length > 0) {
          setActiveOrder((prev) =>
            prev
              ? ordersRes.value.find((o) => o.orderNumber === prev.orderNumber) ?? ordersRes.value[0]
              : ordersRes.value[0]
          );
        }
      }
      if (notifRes.status === 'fulfilled') {
        setNotifications(notifRes.value);
      }
      if (chatRes.status === 'fulfilled' && chatRes.value.length > 0) {
        setChat(chatRes.value);
      }
    } catch {
      // Keep current local state if backend sync fails temporarily
    }
  }, []);

  // Automatically sync active order status from Supabase when viewing Order Confirmed page
  useEffect(() => {
    if (page !== 'order-confirmed' || !activeOrder?.orderNumber) return;
    let cancelled = false;
    fetchOrderStatus(activeOrder.orderNumber)
      .then((fresh) => {
        if (cancelled || !fresh) return;
        setActiveOrder((prev) =>
          prev && prev.orderNumber === fresh.orderNumber
            ? {
                ...prev,
                status: fresh.status,
                pickupCode: fresh.pickupCode,
                pickupWindow: fresh.pickupWindow,
                expiresAt: fresh.expiresAt ?? prev.expiresAt,
              }
            : prev
        );
        setOrders((prev) =>
          prev.map((o) =>
            o.orderNumber === fresh.orderNumber
              ? { ...o, status: fresh.status, pickupCode: fresh.pickupCode }
              : o
          )
        );
      })
      .catch(() => {
        // Ignore unauthorized or offline status check errors
      });
    return () => {
      cancelled = true;
    };
  }, [page, activeOrder?.orderNumber]);

  useEffect(() => {
    if (routeProductId && routeProductId !== selectedProductId) {
      setSelectedProductId(routeProductId);
    }
  }, [routeProductId, selectedProductId]);

  const activeProduct = useMemo(() => {
    if (products.length === 0) return undefined;
    if (routeProductId) {
      return products.find((p) => p.id === routeProductId);
    }
    if (selectedProductId) {
      return products.find((p) => p.id === selectedProductId) ?? products[0];
    }
    return products[0];
  }, [products, routeProductId, selectedProductId]);

  const activeVariant = useMemo(() => {
    if (!activeProduct) return undefined;
    return (
      activeProduct.variants.find((v) => v.id === selectedVariantId) ??
      getDefaultVariant(activeProduct)
    );
  }, [activeProduct, selectedVariantId]);

  const relatedProducts = useMemo(() => {
    if (!activeProduct) return [];
    const currentType = activeProduct.product_type.trim().toLowerCase();
    const sameCategory = products.filter(
      (p) =>
        p.id !== activeProduct.id &&
        p.product_type.trim().toLowerCase() === currentType
    );
    const others = products.filter(
      (p) =>
        p.id !== activeProduct.id &&
        p.product_type.trim().toLowerCase() !== currentType
    );
    return [...sameCategory, ...others].slice(0, 4);
  }, [products, activeProduct]);

  useEffect(() => {
    if (!activeProduct) return;
    setSelectedVariantId((prev) =>
      activeProduct.variants.some((v) => v.id === prev)
        ? prev
        : activeProduct.variants[0]?.id ?? ''
    );
  }, [activeProduct]);

  useEffect(() => {
    setPnlBusy(false);
    setSheetMode(null);
    mainRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [location.pathname, location.hash]);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const navigate = useCallback(
    (target: PageId, hash?: string) => {
      const targetId = selectedProductId || activeProduct?.id || '';
      const base =
        target === 'product-detail' && targetId
          ? `/product/${targetId}`
          : PAGE_ROUTES[target];
      routerNavigate(hash ? `${base}#${hash}` : base);
    },
    [routerNavigate, selectedProductId, activeProduct?.id]
  );

  const goBack = useCallback(() => {
    if (window.history.length > 1) {
      routerNavigate(-1);
    } else {
      routerNavigate('/');
    }
  }, [routerNavigate]);

  const openProduct = useCallback(
    (productId: string) => {
      setSelectedProductId(productId);
      const nextProduct = products.find((p) => p.id === productId);
      if (nextProduct?.variants[0]) {
        setSelectedVariantId(nextProduct.variants[0].id);
      }
      routerNavigate(`/product/${productId}`);
    },
    [products, routerNavigate]
  );

  const addItemToBag = useCallback(
    (product: Product, variant: Variant, quantity = 1) => {
      const maxStock = variant.quantity_to_sell_on_facebook;
      if (maxStock <= 0) {
        showToast('This variant is out of stock');
        return;
      }

      setBag((prev) => {
        const existingIdx = prev.findIndex(
          (i) => i.product_id === product.id && i.variant.id === variant.id
        );
        if (existingIdx >= 0) {
          const updated = [...prev];
          const nextQty = Math.min(maxStock, updated[existingIdx].quantity + quantity);
          updated[existingIdx] = {
            ...updated[existingIdx],
            title: product.title,
            variant,
            quantity: nextQty,
          };
          return updated;
        }
        return [
          ...prev,
          {
            product_id: product.id,
            title: product.title,
            variant,
            quantity: Math.min(maxStock, Math.max(1, quantity)),
          },
        ];
      });
      showToast(
        quantity > 1
          ? `Added ${quantity}× ${product.title} to bag`
          : `Added ${product.title} to bag`
      );
    },
    [showToast]
  );

  const handleBuyNow = useCallback(
    (product: Product, variant: Variant, quantity = 1) => {
      addItemToBag(product, variant, quantity);
      navigate('checkout');
    },
    [addItemToBag, navigate]
  );

  const handleUpdateQty = useCallback((productId: string, variantId: string, delta: number) => {
    setBag((prev) =>
      prev
        .map((item) => {
          if (item.product_id !== productId || item.variant.id !== variantId) return item;
          const maxStock = item.variant.quantity_to_sell_on_facebook;
          const nextQty = item.quantity + delta;
          return {
            ...item,
            quantity: maxStock > 0 ? Math.min(maxStock, nextQty) : nextQty,
          };
        })
        .filter((item) => item.quantity > 0)
    );
  }, []);

  const handlePlaceOrder = useCallback(
    async (payload: {
      shippingMethod: ShippingMethodId;
      paymentMethod: PaymentMethodId;
      shippingCost: number;
      discount: number;
      totalPaid: number;
    }) => {
      if (placingOrder || bag.length === 0) return;
      setPlacingOrder(true);
      setCheckoutError(null);

      const addressSummary =
        payload.shippingMethod === 'pickup'
          ? 'Apple The Exchange TRX · Level G Pickup Counter'
          : formatAddress(address);

      try {
        const created = await createTrxOrder(
          {
            items: bag,
            address,
            shippingMethod: payload.shippingMethod,
            paymentMethod: payload.paymentMethod,
            customerEmail: user.email,
          },
          {
            shippingCost: payload.shippingCost,
            discount: payload.discount,
            totalAmount: payload.totalPaid,
            addressSummary,
          }
        );

        const newOrder: OrderRecord = {
          orderNumber: created.orderId,
          pickupCode: created.pickupCode,
          pickupWindow: created.pickupWindow,
          items: bag,
          shippingMethod: payload.shippingMethod,
          paymentMethod: payload.paymentMethod,
          shippingCost: created.shippingCost,
          discount: created.discount,
          totalPaid: created.totalAmount,
          status: formatOrderStatusLabel(created.status),
          createdAt: `Today · ${formatNowHHMM()}`,
          addressSummary: created.addressSummary,
          expiresAt: created.expiresAt,
          whatsappUrl: created.whatsappUrl,
          savedToSupabase: created.savedToSupabase,
        };

        setOrders((prev) => [newOrder, ...prev]);
        setActiveOrder(newOrder);
        setBag([]);
        setNotifications((prev) => [
          {
            id: `ord-${Date.now()}`,
            title: `Order ${newOrder.orderNumber} Pending Confirmation`,
            body: 'Send your Order ID on WhatsApp within 6 hours to confirm your order.',
            time: 'Now',
            kind: 'order',
            targetPage: 'order-confirmed',
            read: false,
          },
          ...prev,
        ]);
        showToast(
          created.savedToSupabase
            ? `Order ${created.orderId} saved. Confirm via WhatsApp.`
            : `Order ${created.orderId} created. Confirm via WhatsApp.`
        );
        navigate('order-confirmed');
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : 'Unable to save order. Please try again.';
        setCheckoutError(msg);
      } finally {
        setPlacingOrder(false);
      }
    },
    [address, bag, navigate, placingOrder, showToast, user.email]
  );

  const checkoutSubtotal = bag.reduce(
    (sum, item) => sum + getEffectivePrice(item.variant) * item.quantity,
    0
  );
  const checkoutDiscount = bag.length > 0 ? 100 : 0;
  const activeShippingOption =
    CHECKOUT_SHIPPING_OPTIONS.find((s) => s.id === checkoutShipping) ??
    CHECKOUT_SHIPPING_OPTIONS[0];
  const checkoutTotal = Math.max(0, checkoutSubtotal + activeShippingOption.cost - checkoutDiscount);

  const handleSubmitCheckout = useCallback(() => {
    if (!checkoutTerms) {
      setCheckoutTermsError(true);
      return;
    }
    setCheckoutTermsError(false);
    void handlePlaceOrder({
      shippingMethod: checkoutShipping,
      paymentMethod: checkoutPayment,
      shippingCost: activeShippingOption.cost,
      discount: checkoutDiscount,
      totalPaid: checkoutTotal,
    });
  }, [
    activeShippingOption.cost,
    checkoutDiscount,
    checkoutPayment,
    checkoutShipping,
    checkoutTerms,
    checkoutTotal,
    handlePlaceOrder,
  ]);

  const handleSendChat = useCallback((text: string) => {
    const tempId = `u-${Date.now()}`;
    const optimisticMsg: ChatMessage = {
      id: tempId,
      sender: 'customer',
      text,
      timestamp: formatNowHHMM(),
    };
    setChat((prev) => [...prev, optimisticMsg]);

    void sendChatMessage(text)
      .then(({ customerMessage, specialistReply }) => {
        setChat((prev) => {
          const updated = prev.map((m) => (m.id === tempId ? customerMessage : m));
          return specialistReply ? [...updated, specialistReply] : updated;
        });
      })
      .catch((err: unknown) => {
        const message =
          err instanceof Error ? err.message : 'Unable to reach Live Chat specialist right now.';
        setChat((prev) => [
          ...prev,
          {
            id: `s-err-${Date.now()}`,
            sender: 'specialist',
            text: message,
            timestamp: formatNowHHMM(),
          },
        ]);
      });
  }, []);

  const handleOpenNotification = useCallback(
    (n: AppNotification) => {
      setNotifications((prev) => prev.map((item) => (item.id === n.id ? { ...item, read: true } : item)));
      if (hasActiveSession()) {
        void markNotificationRead(n.id).catch(() => {});
      }
      navigate(n.targetPage, n.targetHash);
    },
    [navigate]
  );

  const handleApplyTradeIn = useCallback(
    (amount: number, deviceId: string, condition: 'flawless' | 'good' | 'worn') => {
      setUser((prev) => ({ ...prev, tradeInCredit: amount }));
      showToast(`Trade-in estimate RM ${amount.toLocaleString('en-MY')} saved`);

      void calculateTradeInQuote(deviceId, condition)
        .then((quote) => {
          setUser((prev) => ({ ...prev, tradeInCredit: quote.estimatedCredit }));
          if (quote.appliedToAccount) {
            void fetchNotifications()
              .then((items) => setNotifications(items))
              .catch(() => {});
          }
        })
        .catch(() => {
          // Keep local estimate visible if backend trade-in catalog is unavailable
        });
    },
    [showToast]
  );

  const handleShareProduct = useCallback(() => {
    if (!activeProduct || !activeVariant) return;
    const shareText = `${activeProduct.title} — RM ${getEffectivePrice(activeVariant).toLocaleString('en-MY')} at Apple TRX`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(shareText).catch(() => {});
    }
    showToast('Product link copied');
  }, [activeProduct, activeVariant, showToast]);

  const bagCount = bag.reduce((sum, i) => sum + i.quantity, 0);
  const unreadCount = notifications.filter((n) => !n.read).length;
  const activeProductAvailable =
    !!activeProduct && !!activeVariant && isProductAvailable(activeProduct, activeVariant);

  const renderProductDetailRoute = () => {
    if (loadingProducts) {
      return (
        <div className="w-full max-w-5xl mx-auto px-4 md:px-6 py-4 md:py-8">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-8 animate-pulse">
            <div className="aspect-square w-full rounded-[20px] bg-light-surface-container" />
            <div className="flex flex-col gap-4">
              <div className="h-28 rounded-[16px] bg-light-surface-container" />
              <div className="h-44 rounded-[16px] bg-light-surface-container" />
              <div className="h-24 rounded-[16px] bg-light-surface-container" />
            </div>
          </div>
        </div>
      );
    }

    if (productsError) {
      return (
        <div className="w-full max-w-lg mx-auto px-4 py-16 text-center flex flex-col items-center gap-3">
          <h2 className="text-[18px] font-semibold text-light-on-surface">
            Unable to load product
          </h2>
          <p className="text-[14px] text-light-on-surface-variant">{productsError}</p>
          <button
            type="button"
            onClick={reloadProducts}
            className="min-h-[44px] px-6 rounded-full bg-light-primary text-light-on-primary text-[14px] font-semibold"
          >
            Retry
          </button>
        </div>
      );
    }

    if (!activeProduct || !activeVariant) {
      return (
        <div className="w-full max-w-lg mx-auto px-4 py-16 text-center flex flex-col items-center gap-3">
          <h2 className="text-[18px] font-semibold text-light-on-surface">
            Product not found
          </h2>
          <p className="text-[14px] text-light-on-surface-variant">
            This item is no longer available in the catalogue.
          </p>
          <button
            type="button"
            onClick={() => navigate('shop')}
            className="min-h-[44px] px-6 rounded-full bg-light-primary text-light-on-primary text-[14px] font-semibold"
          >
            Browse Shop
          </button>
        </div>
      );
    }

    return (
      <ProductDetailPage
        product={activeProduct}
        selectedVariant={activeVariant}
        relatedProducts={relatedProducts}
        onOpenSheet={setSheetMode}
        onOpenProduct={openProduct}
        onSelectCategory={setSelectedCategory}
        onNavigate={navigate}
      />
    );
  };

  const renderHeader = () => {
    switch (page) {
      case 'home':
      case 'shop':
      case 'profile':
        return (
          <AppHeader
            currentPage={page}
            onNavigate={navigate}
            bagCount={bagCount}
            unreadCount={unreadCount}
          />
        );
      case 'product-detail':
        return (
          <SubHeader
            title={activeProduct?.title ?? 'Product'}
            onBack={goBack}
            backLabel="Back to previous page"
            rightSlot={
              <div className="flex items-center">
                <button
                  type="button"
                  disabled={!activeProduct || !activeVariant}
                  onClick={handleShareProduct}
                  aria-label="Share product"
                  className="inline-flex items-center justify-center w-11 h-11 rounded-full text-light-on-surface hover:bg-light-surface-container disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
                >
                  <Share className="w-5 h-5" strokeWidth={1.8} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('bag')}
                  aria-label={`Shopping bag (${bagCount} items)`}
                  className="relative inline-flex items-center justify-center w-11 h-11 rounded-full text-light-on-surface hover:bg-light-surface-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
                >
                  <ShoppingBag className="w-5 h-5" strokeWidth={1.8} aria-hidden="true" />
                  {bagCount > 0 && (
                    <span className="absolute top-1.5 right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-light-primary text-light-on-primary text-[11px] font-semibold leading-[18px] text-center tabular-nums">
                      {bagCount}
                    </span>
                  )}
                </button>
              </div>
            }
          />
        );
      case 'bag':
        return <SubHeader title={`Bag (${bagCount})`} onBack={() => navigate('home')} backLabel="Back to Home" />;
      case 'checkout':
        return <SubHeader title="Checkout" onBack={() => navigate('bag')} backLabel="Back to Shopping Bag" />;
      case 'shipping-address':
        return (
          <SubHeader
            title="Shipping Address"
            onBack={() => {
              const target = shippingReturnPage;
              setShippingReturnPage('checkout');
              navigate(target);
            }}
            backLabel={shippingReturnPage === 'profile' ? 'Back to Profile' : 'Back to Checkout'}
          />
        );
      case 'live-chat':
        return <LiveChatHeader onClose={() => navigate('home')} />;
      case 'notifications':
        return (
          <SubHeader
            title="Notifications"
            onBack={() => navigate('home')}
            backLabel="Back to Home"
            rightSlot={
              unreadCount > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
                    if (hasActiveSession()) {
                      void markAllNotificationsRead().catch(() => {});
                    }
                  }}
                  className="text-[12px] font-semibold text-light-primary hover:underline whitespace-nowrap px-1"
                >
                  Mark read
                </button>
              ) : null
            }
          />
        );
      case 'customer-service':
        return (
          <SubHeader
            title="Customer Service"
            onBack={() => navigate('home')}
            backLabel="Back to Home"
            rightSlot={
              <button
                type="button"
                onClick={() => navigate('live-chat')}
                aria-label="Live Chat"
                className="inline-flex items-center justify-center w-11 h-11 rounded-full text-light-on-surface hover:bg-light-surface-container"
              >
                <MessageCircle className="w-5 h-5" strokeWidth={1.8} aria-hidden="true" />
              </button>
            }
          />
        );
      case 'about':
        return <SubHeader title="Apple Store Malaysia" onBack={() => navigate('home')} backLabel="Back to Home" />;
      case 'legal':
        return <SubHeader title="Legal & Policies" onBack={() => navigate('home')} backLabel="Back to Home" />;
      case 'payment-security':
        return <SubHeader title="Payment & Security" onBack={() => navigate('home')} backLabel="Back to Home" />;
      case 'pnl-phone':
        return <SubHeader title="Phone Lookup" onBack={() => navigate('home')} backLabel="Back to Home" />;
      case 'pnl-login':
        return <SubHeader title="Sign In" onBack={() => navigate('pnl-phone')} backLabel="Back to Phone Number" />;
      case 'pnl-register':
        return <SubHeader title="Create Account" onBack={() => navigate('pnl-phone')} backLabel="Back to Phone Number" />;
      case 'order-confirmed':
        return null;
    }
  };

  const renderFooter = () => {
    switch (page) {
      case 'home':
      case 'shop':
      case 'profile':
        return <BottomNav currentPage={page} onNavigate={navigate} />;
      case 'product-detail':
        return (
          <footer className="md:hidden shrink-0 relative z-30 px-4 py-2.5 bg-light-surface-container-lowest border-t border-light-outline-variant flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('live-chat')}
              aria-label="Chat Specialist"
              className="inline-flex flex-col items-center justify-center w-12 h-12 rounded-[12px] text-light-on-surface hover:bg-light-surface-container shrink-0"
            >
              <MessageCircle className="w-5 h-5" strokeWidth={1.8} aria-hidden="true" />
              <span className="text-[11px] font-medium">Chat</span>
            </button>
            <button
              type="button"
              disabled={!activeProductAvailable}
              onClick={() => setSheetMode('bag')}
              className="flex-1 inline-flex items-center justify-center min-h-[44px] px-3 py-2 rounded-full border border-light-primary text-light-primary bg-light-surface-container-lowest hover:bg-light-surface-container-low disabled:opacity-50 text-[13px] font-semibold transition-colors"
            >
              + Bag
            </button>
            <button
              type="button"
              disabled={!activeProductAvailable}
              onClick={() => setSheetMode('buy')}
              className="flex-1 inline-flex items-center justify-center min-h-[44px] px-3 py-2 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-50 text-[13px] font-semibold transition-colors"
            >
              Buy Now
            </button>
          </footer>
        );
      case 'bag':
        return bag.length > 0 ? (
          <footer className="md:hidden shrink-0 relative z-30 px-4 py-3 bg-light-surface/95 backdrop-blur-md border-t border-light-outline-variant">
            <button
              type="button"
              onClick={() => navigate('checkout')}
              className="w-full inline-flex items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container text-[15px] font-semibold transition-colors"
            >
              Proceed to Checkout
            </button>
          </footer>
        ) : null;
      case 'checkout':
        return (
          <footer className="md:hidden shrink-0 relative z-30 px-4 py-3 bg-light-surface/95 backdrop-blur-md border-t border-light-outline-variant flex flex-col gap-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={checkoutTerms}
                onChange={(e) => {
                  setCheckoutTerms(e.target.checked);
                  if (e.target.checked) setCheckoutTermsError(false);
                }}
                className="w-4 h-4 rounded border-light-outline accent-light-primary"
              />
              <span className="text-[12px] text-light-on-surface-variant">
                I agree to the{' '}
                <button
                  type="button"
                  onClick={() => navigate('legal', 'terms-conditions')}
                  className="font-semibold text-light-primary hover:underline"
                >
                  Terms and Conditions
                </button>
              </span>
            </label>
            {checkoutTermsError && (
              <p className="text-[12px] text-light-error">
                Please accept the Terms and Conditions to place your order.
              </p>
            )}
            {checkoutError && (
              <p className="text-[12px] text-light-error" role="alert">
                {checkoutError}
              </p>
            )}
            <button
              type="button"
              disabled={bag.length === 0 || placingOrder}
              onClick={handleSubmitCheckout}
              className="w-full inline-flex items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-50 text-[15px] font-semibold transition-colors tabular-nums"
            >
              {placingOrder ? 'Saving Order...' : `Place Order · RM ${formatRM(checkoutTotal)}`}
            </button>
          </footer>
        );
      case 'shipping-address':
        return (
          <footer className="md:hidden shrink-0 relative z-30 px-4 py-3 bg-light-surface/95 backdrop-blur-md border-t border-light-outline-variant">
            <button
              type="submit"
              form="shipping-address-form"
              className="w-full inline-flex items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container text-[15px] font-semibold transition-colors"
            >
              Save &amp; Use Address
            </button>
          </footer>
        );
      case 'order-confirmed':
        return (
          <footer className="md:hidden shrink-0 relative z-30 px-4 py-3 bg-light-surface border-t border-light-outline-variant flex flex-col gap-2">
            <button
              type="button"
              onClick={() => navigate('profile')}
              className="w-full inline-flex items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container text-[15px] font-semibold transition-colors"
            >
              Track Order
            </button>
            <button
              type="button"
              onClick={() => navigate('home')}
              className="w-full inline-flex items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-surface-container text-light-on-surface hover:bg-light-surface-container-high text-[15px] font-semibold transition-colors"
            >
              Back to Home
            </button>
          </footer>
        );
      case 'live-chat':
        return <LiveChatComposer onSendMessage={handleSendChat} />;
      case 'customer-service':
        return (
          <footer className="md:hidden shrink-0 relative z-30 px-4 py-3 bg-light-surface border-t border-light-outline-variant">
            <button
              type="button"
              onClick={() => navigate('live-chat')}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container text-[15px] font-semibold transition-colors"
            >
              <MessageCircle className="w-5 h-5" />
              <span>Contact Us via Live Chat</span>
            </button>
          </footer>
        );
      case 'about':
        return (
          <footer className="md:hidden shrink-0 relative z-30 px-4 py-3 bg-light-surface border-t border-light-outline-variant">
            <button
              type="button"
              onClick={() => navigate('live-chat')}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container text-[15px] font-semibold transition-colors"
            >
              <MessageCircle className="w-5 h-5" />
              <span>Chat with Apple TRX</span>
            </button>
          </footer>
        );
      case 'pnl-phone':
        return (
          <footer className="md:hidden shrink-0 relative z-30 px-4 py-3 bg-light-surface/95 backdrop-blur-md border-t border-light-outline-variant">
            <button
              type="submit"
              form="pnl-phone-form"
              disabled={pnlBusy}
              className="w-full inline-flex items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-70 text-[15px] font-semibold transition-colors"
            >
              {pnlBusy ? 'Checking...' : 'Continue'}
            </button>
          </footer>
        );
      case 'pnl-login':
        return (
          <footer className="md:hidden shrink-0 relative z-30 px-4 py-3 bg-light-surface/95 backdrop-blur-md border-t border-light-outline-variant">
            <button
              type="submit"
              form="pnl-login-form"
              disabled={pnlBusy}
              className="w-full inline-flex items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-70 text-[15px] font-semibold transition-colors"
            >
              {pnlBusy ? 'Signing in...' : 'Login'}
            </button>
          </footer>
        );
      case 'pnl-register':
        return (
          <footer className="md:hidden shrink-0 relative z-30 px-4 py-3 bg-light-surface/95 backdrop-blur-md border-t border-light-outline-variant">
            <button
              type="submit"
              form="pnl-register-form"
              disabled={pnlBusy}
              className="w-full inline-flex items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-70 text-[15px] font-semibold transition-colors"
            >
              {pnlBusy ? 'Creating Account...' : 'Create Account'}
            </button>
          </footer>
        );
      case 'notifications':
      case 'legal':
      case 'payment-security':
        return null;
    }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden bg-light-background text-light-on-surface">
      {renderHeader()}
      <main ref={mainRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
        <div className="min-h-full flex flex-col">
          <Routes>
            <Route
              path="/"
              element={
                <HomePage
                  products={products}
                  loading={loadingProducts}
                  error={productsError}
                  onRetry={reloadProducts}
                  onNavigate={navigate}
                  onSelectCategory={setSelectedCategory}
                  onOpenProduct={openProduct}
                  onApplyTradeIn={handleApplyTradeIn}
                />
              }
            />
            <Route
              path="/shop"
              element={
                <ShopPage
                  products={products}
                  loading={loadingProducts}
                  error={productsError}
                  onRetry={reloadProducts}
                  selectedCategory={selectedCategory}
                  onSelectCategory={setSelectedCategory}
                  onOpenProduct={openProduct}
                  onNavigate={navigate}
                />
              }
            />
            <Route
              path="/profile"
              element={
                <ProfilePage
                  user={user}
                  address={address}
                  orders={orders}
                  onNavigate={navigate}
                  onEditAddress={() => {
                    setShippingReturnPage('profile');
                    navigate('shipping-address');
                  }}
                  onSignOut={() => {
                    void logoutSession();
                    setUser(INITIAL_USER);
                    setNotifications([]);
                    setOrders([]);
                    setActiveOrder(null);
                    setChat([]);
                    navigate('pnl-phone');
                  }}
                  onOpenOrder={(ord) => {
                    setActiveOrder(ord);
                    navigate('order-confirmed');
                  }}
                />
              }
            />
            <Route path="/product/:productId" element={renderProductDetailRoute()} />
            <Route path="/product" element={renderProductDetailRoute()} />
            <Route
              path="/bag"
              element={
                <BagPage
                  items={bag}
                  onUpdateQty={handleUpdateQty}
                  onNavigate={navigate}
                />
              }
            />
            <Route
              path="/checkout"
              element={
                <CheckoutPage
                  items={bag}
                  address={address}
                  shippingMethod={checkoutShipping}
                  paymentMethod={checkoutPayment}
                  termsAccepted={checkoutTerms}
                  termsError={checkoutTermsError}
                  onChangeShipping={setCheckoutShipping}
                  onChangePayment={setCheckoutPayment}
                  onChangeTerms={(accepted) => {
                    setCheckoutTerms(accepted);
                    if (accepted) setCheckoutTermsError(false);
                  }}
                  onNavigate={navigate}
                  onSubmitOrder={handleSubmitCheckout}
                  isSubmitting={placingOrder}
                  submitError={checkoutError}
                />
              }
            />
            <Route
              path="/checkout/shipping-address"
              element={
                <ShippingAddressPage
                  address={address}
                  onSave={(addr) => {
                    setAddress(addr);
                    if (hasActiveSession()) {
                      void saveCustomerAddress(addr).catch(() => {
                        showToast('Saved locally; unable to sync address right now');
                      });
                    }
                    showToast('Shipping address updated');
                    const target = shippingReturnPage;
                    setShippingReturnPage('checkout');
                    navigate(target);
                  }}
                />
              }
            />
            <Route
              path="/order-confirmed"
              element={<OrderConfirmedPage order={activeOrder} onNavigate={navigate} />}
            />
            <Route path="/live-chat" element={<LiveChatPage messages={chat} />} />
            <Route
              path="/notifications"
              element={
                <NotificationsPage
                  notifications={notifications}
                  onOpenNotification={handleOpenNotification}
                />
              }
            />
            <Route
              path="/customer-service"
              element={<CustomerServicePage initialTab={activeHash} onNavigate={navigate} />}
            />
            <Route path="/about" element={<AboutPage onNavigate={navigate} />} />
            <Route path="/legal" element={<LegalPage initialTab={activeHash} />} />
            <Route
              path="/payment-security"
              element={<PaymentSecurityPage initialTab={activeHash} />}
            />
            <Route
              path="/auth/phone"
              element={
                <PhoneLookupPage
                  onBusyChange={setPnlBusy}
                  onRouteLogin={(phone, countryCode) => {
                    setLookupPhone(phone);
                    setLookupCountryCode(countryCode);
                    navigate('pnl-login');
                  }}
                  onRouteRegister={(phone, countryCode) => {
                    setLookupPhone(phone);
                    setLookupCountryCode(countryCode);
                    navigate('pnl-register');
                  }}
                />
              }
            />
            <Route
              path="/auth/login"
              element={
                <LoginPage
                  phone={lookupPhone}
                  countryCode={lookupCountryCode}
                  onBusyChange={setPnlBusy}
                  onBack={() => navigate('pnl-phone')}
                  onSuccess={(profile) => {
                    setUser(profile);
                    void syncCustomerData();
                    showToast('Signed in to Apple TRX');
                    navigate('profile');
                  }}
                />
              }
            />
            <Route
              path="/auth/register"
              element={
                <RegisterPage
                  phone={lookupPhone}
                  countryCode={lookupCountryCode}
                  onBusyChange={setPnlBusy}
                  onBack={() => navigate('pnl-phone')}
                  onSuccess={(profile) => {
                    setUser(profile);
                    void syncCustomerData();
                    showToast('Account created');
                    navigate('profile');
                  }}
                />
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </main>
      {renderFooter()}

      {/* Product Variant Bottom Sheet */}
      {page === 'product-detail' && sheetMode && activeProduct && activeVariant && (
        <VariantBottomSheet
          open={true}
          mode={sheetMode}
          product={activeProduct}
          selectedVariant={activeVariant}
          onSelectVariant={(variant) => setSelectedVariantId(variant.id)}
          onClose={() => setSheetMode(null)}
          onConfirm={(variant, quantity) => {
            const currentMode = sheetMode;
            setSheetMode(null);
            if (currentMode === 'buy') {
              handleBuyNow(activeProduct, variant, quantity);
            } else {
              addItemToBag(activeProduct, variant, quantity);
            }
          }}
        />
      )}

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-16 md:top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-accent text-on-accent text-[13px] font-medium shadow-lg whitespace-nowrap"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
