import {
  Banknote,
  CreditCard,
  Edit2,
  Landmark,
  MapPin,
  Wallet,
} from 'lucide-react';
import { formatVariantSummary, getEffectivePrice } from '../../api/products';
import { formatAddress, formatRM } from '../../data';
import type {
  BagItem,
  PageId,
  PaymentMethodId,
  ShippingAddress,
  ShippingMethodId,
} from '../../types';
import { Price, SafeImage } from '../ui/Primitives';
import { BottomSheetSelectField } from '../ui/SelectBottomSheet';

interface CheckoutPageProps {
  items: BagItem[];
  address: ShippingAddress;
  shippingMethod: ShippingMethodId;
  paymentMethod: PaymentMethodId;
  termsAccepted: boolean;
  termsError: boolean;
  onChangeShipping: (method: ShippingMethodId) => void;
  onChangePayment: (method: PaymentMethodId) => void;
  onChangeTerms: (accepted: boolean) => void;
  onNavigate: (page: PageId, hash?: string) => void;
  onSubmitOrder: () => void;
  isSubmitting?: boolean;
  submitError?: string | null;
}

export const CHECKOUT_SHIPPING_OPTIONS: Array<{
  id: ShippingMethodId;
  title: string;
  tag: string;
  eta: string;
  cost: number;
}> = [
  { id: 'dhl', title: 'DHL Express', tag: '· Standard Delivery', eta: 'Est. Delivery: 2–3 Business Days', cost: 15 },
  { id: 'poslaju', title: 'PosLaju', tag: '· Next-Day Priority', eta: 'Est. Delivery: 1 Business Day', cost: 25 },
  { id: 'pickup', title: 'Apple TRX', tag: '· Store Pickup', eta: 'Est. Ready: Today · 15:00 – 15:30', cost: 0 },
];

const PAYMENT_OPTIONS: Array<{
  id: PaymentMethodId;
  label: string;
  icon: typeof CreditCard;
}> = [
  { id: 'bank', label: 'Bank Transfer', icon: Landmark },
  { id: 'ewallet', label: 'E-Wallet', icon: Wallet },
  { id: 'card', label: 'Credit Card', icon: CreditCard },
  { id: 'cod', label: 'Cash on Delivery', icon: Banknote },
];

export function CheckoutPage({
  items,
  address,
  shippingMethod,
  paymentMethod,
  termsAccepted,
  termsError,
  onChangeShipping,
  onChangePayment,
  onChangeTerms,
  onNavigate,
  onSubmitOrder,
  isSubmitting = false,
  submitError = null,
}: CheckoutPageProps) {
  const subtotal = items.reduce(
    (sum, item) => sum + getEffectivePrice(item.variant) * item.quantity,
    0
  );
  const discount = items.length > 0 ? 100 : 0;
  const activeShipping =
    CHECKOUT_SHIPPING_OPTIONS.find((s) => s.id === shippingMethod) ?? CHECKOUT_SHIPPING_OPTIONS[0];
  const total = Math.max(0, subtotal + activeShipping.cost - discount);

  return (
    <div className="w-full max-w-5xl mx-auto px-4 md:px-6 py-4 md:py-8 pb-8 md:pb-12">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6 items-start">
          <div className="md:col-span-2 flex flex-col gap-4">
            {/* 1. Shipping Address */}
            <section
              aria-labelledby="heading-address"
              className="p-4 md:p-5 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 id="heading-address" className="text-[15px] font-semibold text-light-on-surface">
                  Shipping Address
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('shipping-address')}
                  className="inline-flex items-center gap-1 text-[12px] font-semibold text-light-primary hover:underline"
                >
                  <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{address.street && address.name ? 'Edit Address' : 'Add Address'}</span>
                </button>
              </div>
              <div className="flex items-start gap-2.5">
                <MapPin className="w-5 h-5 text-light-primary shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0 flex-1 flex flex-col gap-1">
                  {address.name || address.street ? (
                    <>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-[13px] font-semibold text-light-on-surface">{address.name}</span>
                        <span className="text-[12px] font-medium text-light-on-surface-variant tabular-nums">
                          {address.phone}
                        </span>
                      </div>
                      <p className="text-[12px] leading-[18px] text-light-on-surface-variant text-pretty">
                        {formatAddress(address)}
                      </p>
                    </>
                  ) : (
                    <p className="text-[12px] leading-[18px] text-light-on-surface-variant">
                      No shipping address added yet. Tap &ldquo;Add Address&rdquo; to enter recipient details.
                    </p>
                  )}
                </div>
              </div>
            </section>

            {/* 2. Order Items */}
            <section
              aria-labelledby="heading-items"
              className="p-4 md:p-5 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <h2 id="heading-items" className="text-[15px] font-semibold text-light-on-surface">
                  Order Items
                </h2>
                <span className="text-[12px] font-medium text-light-on-surface-variant tabular-nums">
                  {items.reduce((s, i) => s + i.quantity, 0)} Items
                </span>
              </div>
              <div className="flex flex-col gap-3">
                {items.map((item, idx) => (
                  <div key={`${item.product_id}-${item.variant.id}`}>
                    {idx > 0 && <div className="h-px bg-light-outline-variant/60 mb-3" />}
                    <div className="flex items-center gap-3">
                      <SafeImage
                        src={item.variant.image_link}
                        alt={item.title}
                        fallbackLabel={item.title}
                        className="w-16 h-16 rounded-[12px] object-cover bg-light-surface-container-low shrink-0"
                      />
                      <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                        <span className="text-[13px] font-semibold text-light-on-surface truncate">
                          {item.title}
                        </span>
                        <span className="text-[12px] text-light-on-surface-variant truncate">
                          {formatVariantSummary(item.variant)}
                        </span>
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span className="text-[12px] font-medium text-light-on-surface-variant tabular-nums">
                            Qty: {item.quantity}
                          </span>
                          <Price
                            amount={getEffectivePrice(item.variant) * item.quantity}
                            className="text-[14px] font-semibold text-light-on-surface"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* 3. Shipping Method */}
            <section
              aria-labelledby="heading-shipping"
              className="p-4 md:p-5 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-3"
            >
              <h2 id="heading-shipping" className="text-[15px] font-semibold text-light-on-surface">
                Shipping Method
              </h2>
              <BottomSheetSelectField
                ariaLabel="Shipping Method"
                title="Select Shipping Method"
                subtitle="Choose store pickup or insured nationwide courier"
                value={shippingMethod}
                onChange={onChangeShipping}
                options={CHECKOUT_SHIPPING_OPTIONS.map((opt) => ({
                  value: opt.id,
                  label: `${opt.title} ${opt.tag}`,
                  description: opt.eta,
                  meta: opt.cost === 0 ? 'Free' : `RM ${formatRM(opt.cost)}`,
                }))}
              />
            </section>

            {/* 4. Payment Method */}
            <section
              aria-labelledby="heading-payment"
              className="p-4 md:p-5 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-3"
            >
              <h2 id="heading-payment" className="text-[15px] font-semibold text-light-on-surface">
                Payment Method
              </h2>
              <BottomSheetSelectField
                ariaLabel="Payment Method"
                title="Select Payment Method"
                subtitle="Encrypted checkout powered by Apple TRX Malaysia"
                value={paymentMethod}
                onChange={onChangePayment}
                options={PAYMENT_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  return {
                    value: opt.id,
                    label: opt.label,
                    icon: <Icon className="w-5 h-5" strokeWidth={1.8} aria-hidden="true" />,
                  };
                })}
              />
            </section>
          </div>

          {/* 5. Order Summary & Desktop Place Order */}
          <section
            aria-labelledby="heading-checkout-summary"
            className="p-4 md:p-5 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-2.5 md:sticky md:top-8"
          >
            <h2 id="heading-checkout-summary" className="text-[15px] font-semibold text-light-on-surface">
              Order Summary
            </h2>
            <div className="flex items-center justify-between">
              <span className="text-[15px] text-light-on-surface-variant">Subtotal</span>
              <Price amount={subtotal} className="text-[14px] font-semibold text-light-on-surface" />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[15px] text-light-on-surface-variant">Shipping Cost</span>
              {activeShipping.cost === 0 ? (
                <span className="text-[12px] font-semibold text-light-on-tertiary-container">Free</span>
              ) : (
                <Price amount={activeShipping.cost} className="text-[14px] font-semibold text-light-on-surface" />
              )}
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[15px] text-light-on-surface-variant">Discount</span>
              <span className="text-[14px] font-semibold text-light-on-tertiary-container tabular-nums">
                -<span className="text-[0.72em] font-medium mr-0.5">RM</span>
                {formatRM(discount)}
              </span>
            </div>
            <div className="h-px bg-light-outline-variant my-1" />
            <div className="flex items-center justify-between">
              <span className="text-[17px] font-semibold text-light-on-surface">Total Payment</span>
              <Price amount={total} className="text-[16px] font-semibold text-light-on-surface" />
            </div>

            <div className="hidden md:flex flex-col gap-3 pt-3">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => onChangeTerms(e.target.checked)}
                  className="w-4 h-4 rounded border-light-outline accent-light-primary"
                />
                <span className="text-[12px] text-light-on-surface-variant">
                  I agree to the{' '}
                  <button
                    type="button"
                    onClick={() => onNavigate('legal', 'terms-conditions')}
                    className="font-semibold text-light-primary hover:underline"
                  >
                    Terms and Conditions
                  </button>
                </span>
              </label>
              {termsError && (
                <p className="text-[12px] text-light-error">
                  Please accept the Terms and Conditions to place your order.
                </p>
              )}
              {submitError && (
                <p className="text-[12px] text-light-error" role="alert">
                  {submitError}
                </p>
              )}
              <button
                type="button"
                disabled={items.length === 0 || isSubmitting}
                onClick={onSubmitOrder}
                className="w-full inline-flex items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-50 text-[15px] font-semibold transition-colors tabular-nums"
              >
                {isSubmitting ? 'Saving Order...' : `Place Order · RM ${formatRM(total)}`}
              </button>
            </div>
          </section>
        </div>
    </div>
  );
}
