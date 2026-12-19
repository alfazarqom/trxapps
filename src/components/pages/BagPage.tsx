import { Minus, Plus, ShoppingBag } from 'lucide-react';
import {
  formatVariantSummary,
  getEffectivePrice,
  hasSalePrice,
} from '../../api/products';
import type { BagItem, PageId } from '../../types';
import { Price, SafeImage } from '../ui/Primitives';

interface BagPageProps {
  items: BagItem[];
  onUpdateQty: (productId: string, variantId: string, delta: number) => void;
  onNavigate: (page: PageId) => void;
}

export function BagPage({ items, onUpdateQty, onNavigate }: BagPageProps) {
  const subtotal = items.reduce(
    (sum, item) => sum + getEffectivePrice(item.variant) * item.quantity,
    0
  );

  return (
    <div className="flex-1 w-full max-w-5xl mx-auto px-4 md:px-6 pt-4 md:py-8 pb-4 md:pb-12 flex flex-col">
      {items.length === 0 ? (
        <section className="py-20 text-center flex flex-col items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-light-surface-container flex items-center justify-center text-light-on-surface-variant">
            <ShoppingBag className="w-7 h-7" strokeWidth={1.6} aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="text-[18px] font-semibold text-light-on-surface">Your bag is empty</h2>
            <p className="text-[14px] text-light-on-surface-variant">
              Explore iPhone, Mac, iPad, Watch, and AirPods at Apple TRX.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('shop')}
            className="min-h-[48px] px-6 rounded-full bg-light-primary text-light-on-primary text-[15px] font-semibold hover:bg-light-primary-container transition-colors"
          >
            Browse Shop
          </button>
        </section>
      ) : (
        <div className="flex-1 flex flex-col justify-between md:grid md:grid-cols-3 gap-4 md:gap-6 md:items-start">
          {/* Line Items */}
          <section aria-label="Items in your bag" className="md:col-span-2 flex flex-col gap-3">
            {items.map((item) => {
              const unitPrice = getEffectivePrice(item.variant);
              const onSale = hasSalePrice(item.variant);
              const maxStock = item.variant.quantity_to_sell_on_facebook;
              const atMax = maxStock > 0 && item.quantity >= maxStock;

              return (
                <article
                  key={`${item.product_id}-${item.variant.id}`}
                  className="flex gap-3 p-3 md:p-4 rounded-[16px] bg-light-surface-container-lowest shadow-card"
                >
                  <div className="w-20 h-20 md:w-24 md:h-24 rounded-[12px] overflow-hidden bg-light-surface-container-low shrink-0">
                    <SafeImage
                      src={item.variant.image_link}
                      alt={item.title}
                      fallbackLabel={item.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
                    <div className="flex flex-col gap-0.5">
                      <h2 className="truncate text-[15px] font-semibold text-light-on-surface">
                        {item.title}
                      </h2>
                      <p className="text-[12px] text-light-on-surface-variant">
                        {formatVariantSummary(item.variant)}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-baseline gap-1.5 flex-wrap">
                        <Price
                          amount={unitPrice * item.quantity}
                          className="text-[14px] font-semibold text-light-on-surface"
                        />
                        {onSale && (
                          <Price
                            amount={item.variant.price * item.quantity}
                            className="text-[11px] line-through text-light-on-surface-variant"
                          />
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Decrease quantity of ${item.title}`}
                          onClick={() => onUpdateQty(item.product_id, item.variant.id, -1)}
                          className="w-9 h-9 rounded-full bg-light-surface-container hover:bg-light-surface-container-high flex items-center justify-center text-light-on-surface transition-colors"
                        >
                          <Minus className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <span className="w-6 text-center text-[13px] font-semibold tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase quantity of ${item.title}`}
                          disabled={atMax}
                          onClick={() => onUpdateQty(item.product_id, item.variant.id, 1)}
                          className="w-9 h-9 rounded-full bg-light-surface-container hover:bg-light-surface-container-high disabled:opacity-40 flex items-center justify-center text-light-on-surface transition-colors"
                        >
                          <Plus className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>

          {/* Order Summary - sticky bottom in MainContent on mobile, sticky top on desktop */}
          <section
            aria-labelledby="heading-summary"
            className="sticky bottom-0 z-20 -mx-4 md:mx-0 p-3 md:p-4 rounded-t-[16px] md:rounded-[16px] bg-light-surface-container-lowest shadow-card border-t border-light-outline-variant/60 md:border-t-0 flex flex-col gap-1.5 md:top-8 md:bottom-auto"
          >
            <h2 id="heading-summary" className="text-[13px] leading-[18px] font-semibold text-light-on-surface">
              Order Summary
            </h2>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] leading-[16px] text-light-on-surface-variant">Subtotal</span>
              <Price amount={subtotal} className="text-[12px] leading-[16px] font-semibold text-light-on-surface" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] leading-[16px] text-light-on-surface-variant">Apple TRX Pickup</span>
              <span className="text-[12px] leading-[16px] font-semibold text-light-on-tertiary-container">Free</span>
            </div>
            <div className="h-px bg-light-outline-variant" />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] leading-[18px] font-semibold text-light-on-surface">Total</span>
              <Price amount={subtotal} className="text-[13px] leading-[18px] font-semibold text-light-on-surface" />
            </div>
            <button
              type="button"
              onClick={() => onNavigate('checkout')}
              className="hidden md:flex w-full mt-1.5 items-center justify-center min-h-[44px] px-4 py-2 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container text-[14px] font-semibold transition-colors"
            >
              Proceed to Checkout
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
