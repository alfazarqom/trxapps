import { useState } from 'react';
import { ChevronRight, CreditCard, Home, MapPin, Package, X } from 'lucide-react';
import { formatAddress } from '../../data';
import type { OrderRecord, PageId, ShippingAddress, UserProfile } from '../../types';
import { Price, SafeImage } from '../ui/Primitives';

interface ProfilePageProps {
  user: UserProfile;
  address: ShippingAddress;
  orders: OrderRecord[];
  onNavigate: (page: PageId) => void;
  onEditAddress: () => void;
  onSignOut: () => void;
  onOpenOrder: (order: OrderRecord) => void;
}

export function ProfilePage({
  user,
  address,
  orders,
  onNavigate,
  onEditAddress,
  onSignOut,
  onOpenOrder,
}: ProfilePageProps) {
  const [sheet, setSheet] = useState<'orders' | 'payment' | null>(null);

  return (
    <div className="max-w-3xl w-full mx-auto px-4 md:px-6 py-4 md:py-8 pb-10 flex flex-col gap-6">
      {/* Customer Identity Card */}
      <section className="flex items-center gap-3 md:gap-4 p-4 md:p-6 rounded-[16px] bg-light-surface-container-lowest shadow-card">
        <SafeImage
          src={user.avatar}
          alt={`${user.name || 'Customer'} profile photo`}
          fallbackLabel={(user.name || 'AC').slice(0, 2).toUpperCase()}
          className="w-16 h-16 md:w-20 md:h-20 rounded-full object-cover shrink-0 bg-light-surface-container-low"
        />
        <div className="min-w-0 flex-1 flex flex-col gap-0.5">
          <h1 className="truncate text-[20px] md:text-[24px] leading-[25px] md:leading-[30px] font-semibold tracking-[-0.2px] text-light-on-surface">
            {user.name || 'Guest Customer'}
          </h1>
          {user.email && (
            <p className="truncate text-[12px] md:text-[13px] text-light-on-surface-variant">
              {user.email}
            </p>
          )}
          <span className="text-[12px] font-medium text-light-primary">
            {user.memberLabel || 'Apple TRX Customer'}
          </span>
        </div>
      </section>

      {/* Account Quick Stats */}
      <section aria-label="Account summary" className="grid grid-cols-2 gap-3 md:gap-4">
        <div className="flex flex-col gap-1 p-3.5 md:p-5 rounded-[16px] bg-light-surface-container-lowest shadow-card">
          <span className="text-[12px] font-medium text-light-on-surface-variant">Trade-In Credit</span>
          <Price amount={user.tradeInCredit} className="text-[16px] md:text-[20px] font-semibold text-light-on-surface" />
        </div>
        <div className="flex flex-col gap-1 p-3.5 md:p-5 rounded-[16px] bg-light-surface-container-lowest shadow-card">
          <span className="text-[12px] font-medium text-light-on-surface-variant">Orders</span>
          <span className="text-[16px] md:text-[20px] font-semibold text-light-on-surface tabular-nums">
            {orders.length} {orders.length === 1 ? 'Order' : 'Orders'}
          </span>
        </div>
      </section>

      {/* Orders & Store Preferences */}
      <section aria-labelledby="heading-account-links" className="flex flex-col gap-2.5">
        <h2 id="heading-account-links" className="text-[15px] font-semibold text-light-on-surface">
          Your Account
        </h2>
        <div className="flex flex-col divide-y divide-light-outline-variant rounded-[16px] bg-light-surface-container-lowest shadow-card overflow-hidden">
          <button
            type="button"
            onClick={() => setSheet('orders')}
            className="min-h-[56px] px-4 py-3 flex items-center justify-between text-left hover:bg-light-surface-container-low transition-colors"
          >
            <div className="flex items-center gap-3">
              <Package className="w-5 h-5 text-light-primary" strokeWidth={1.8} aria-hidden="true" />
              <span className="text-[15px] text-light-on-surface">My Orders &amp; Pickups</span>
            </div>
            <ChevronRight className="w-5 h-5 text-light-on-surface-variant" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onEditAddress}
            className="min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-light-surface-container-low transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Home className="w-5 h-5 text-light-primary shrink-0" strokeWidth={1.8} aria-hidden="true" />
              <div className="flex flex-col min-w-0">
                <span className="text-[15px] text-light-on-surface">Shipping Address</span>
                <span className="text-[12px] text-light-on-surface-variant truncate">
                  {address.street ? `${address.label} · ${formatAddress(address)}` : 'Add your shipping address'}
                </span>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-light-on-surface-variant shrink-0" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('about')}
            className="min-h-[56px] px-4 py-3 flex items-center justify-between text-left hover:bg-light-surface-container-low transition-colors"
          >
            <div className="flex items-center gap-3">
              <MapPin className="w-5 h-5 text-light-primary" strokeWidth={1.8} aria-hidden="true" />
              <div className="flex flex-col">
                <span className="text-[15px] text-light-on-surface">Preferred Store</span>
                <span className="text-[12px] text-light-on-surface-variant">Apple The Exchange TRX</span>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-light-on-surface-variant" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setSheet('payment')}
            className="min-h-[56px] px-4 py-3 flex items-center justify-between text-left hover:bg-light-surface-container-low transition-colors"
          >
            <div className="flex items-center gap-3">
              <CreditCard className="w-5 h-5 text-light-primary" strokeWidth={1.8} aria-hidden="true" />
              <span className="text-[15px] text-light-on-surface">Payment Methods</span>
            </div>
            <ChevronRight className="w-5 h-5 text-light-on-surface-variant" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Sign Out / Phone Lookup */}
      <section className="pt-2">
        <button
          type="button"
          onClick={onSignOut}
          className="w-full inline-flex items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-error-container text-light-on-error-container hover:opacity-90 text-[15px] font-semibold transition-opacity focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-error"
        >
          Sign Out
        </button>
      </section>

      {/* Modal / Sheet */}
      {sheet && (
        <div
          className="fixed inset-0 z-50 bg-accent/50 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setSheet(null)}
        >
          <div
            className="w-full max-w-md bg-light-surface-container-lowest rounded-t-[20px] md:rounded-[20px] p-5 flex flex-col gap-4 max-h-[80vh] overflow-y-auto shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[17px] font-semibold text-light-on-surface">
                {sheet === 'orders' ? 'My Orders & Pickups' : 'Saved Payment Methods'}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setSheet(null)}
                className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-light-surface-container"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {sheet === 'orders' ? (
              orders.length === 0 ? (
                <p className="text-[13px] text-light-on-surface-variant py-6 text-center">
                  No orders yet. Orders you place will appear here.
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  {orders.map((ord) => (
                    <button
                      key={ord.orderNumber}
                      type="button"
                      onClick={() => {
                        setSheet(null);
                        onOpenOrder(ord);
                      }}
                      className="p-3.5 rounded-[12px] bg-light-surface-container-low hover:bg-light-surface-container text-left flex flex-col gap-1.5 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-light-on-surface tabular-nums">
                          {ord.orderNumber}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-light-tertiary-container text-light-on-tertiary-container text-[11px] font-medium">
                          {ord.status}
                        </span>
                      </div>
                      <span className="text-[12px] text-light-on-surface-variant truncate">
                        {ord.items.map((i) => i.title).join(', ') || 'Apple TRX Order'}
                      </span>
                      <div className="flex items-center justify-between">
                        <span className="text-[12px] text-light-on-surface-variant tabular-nums">
                          Ref: {ord.pickupCode}
                        </span>
                        <Price amount={ord.totalPaid} className="text-[13px] font-semibold text-light-on-surface" />
                      </div>
                    </button>
                  ))}
                </div>
              )
            ) : (
              <p className="text-[13px] text-light-on-surface-variant py-6 text-center">
                No saved payment methods yet. Payment methods are selected during checkout.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
