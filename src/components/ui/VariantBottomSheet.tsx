import { useEffect, useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import {
  findVariantBySelection,
  formatVariantSummary,
  getColorOptions,
  getEffectivePrice,
  getSizeOptions,
  hasSalePrice,
  isProductAvailable,
} from '../../api/products';
import type { Product, Variant } from '../../types';
import { Price, SafeImage } from './Primitives';

export type VariantSheetMode = 'bag' | 'buy';

interface VariantBottomSheetProps {
  open: boolean;
  mode: VariantSheetMode;
  product: Product;
  selectedVariant: Variant;
  onSelectVariant: (variant: Variant) => void;
  onClose: () => void;
  onConfirm: (variant: Variant, quantity: number) => void;
}

export function VariantBottomSheet({
  open,
  mode,
  product,
  selectedVariant,
  onSelectVariant,
  onClose,
  onConfirm,
}: VariantBottomSheetProps) {
  const maxStock = Math.max(1, selectedVariant.quantity_to_sell_on_facebook);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    if (open) {
      setQuantity(1);
    }
  }, [open, product.id]);

  useEffect(() => {
    setQuantity((prev) => Math.min(prev, maxStock));
  }, [maxStock]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const colorOptions = getColorOptions(product.variants);
  const sizeOptions = getSizeOptions(product.variants);
  const effectivePrice = getEffectivePrice(selectedVariant);
  const onSale = hasSalePrice(selectedVariant);
  const available = isProductAvailable(product, selectedVariant);
  const stockCount = selectedVariant.quantity_to_sell_on_facebook;

  const handleSelectColor = (color: string) => {
    const next = findVariantBySelection(product.variants, color, selectedVariant.size);
    if (next) onSelectVariant(next);
  };

  const handleSelectSize = (size: string) => {
    const next = findVariantBySelection(product.variants, selectedVariant.color, size);
    if (next) onSelectVariant(next);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Select variant for ${product.title}`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full md:max-w-md bg-light-surface-container-lowest text-light-on-surface rounded-t-[24px] md:rounded-[24px] shadow-xl flex flex-col max-h-[85vh] overflow-hidden"
      >
        {/* Drag Handle (mobile) */}
        <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <span className="w-10 h-1 rounded-full bg-light-outline-variant" aria-hidden="true" />
        </div>

        {/* Product Summary Header */}
        <div className="flex items-start gap-3 px-4 pt-2 pb-4 border-b border-light-outline-variant shrink-0">
          <div className="w-20 h-20 rounded-[14px] overflow-hidden bg-light-surface-container-low shrink-0 border border-light-outline-variant/60">
            <SafeImage
              src={selectedVariant.image_link}
              alt={product.title}
              fallbackLabel={product.title}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0 flex-1 flex flex-col gap-1 pt-0.5">
            <div className="flex items-baseline gap-2 flex-wrap">
              <Price
                amount={effectivePrice}
                className="text-[20px] leading-[24px] font-bold text-light-on-surface"
              />
              {onSale && (
                <Price
                  amount={selectedVariant.price}
                  className="text-[13px] line-through text-light-on-surface-variant"
                />
              )}
            </div>
            <span className="text-[12px] font-medium text-light-on-surface-variant truncate">
              {formatVariantSummary(selectedVariant)}
            </span>
            <span className="inline-flex self-start px-2 py-0.5 rounded-full bg-light-tertiary-container text-light-on-tertiary-container text-[11px] font-medium">
              {available ? `${stockCount} in stock` : 'Out of stock'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close variant sheet"
            className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface shrink-0 transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Options Body */}
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-4 flex flex-col gap-4">
          {/* Color */}
          {colorOptions.length > 0 && (
            <>
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-light-on-surface">Color</span>
                  <span className="text-[12px] font-medium text-light-on-surface-variant">
                    {selectedVariant.color || colorOptions[0].color}
                  </span>
                </div>
                <div
                  className="flex flex-nowrap items-center gap-2.5 overflow-x-auto no-scrollbar -mx-4 px-4"
                  role="radiogroup"
                  aria-label="Color"
                >
                  {colorOptions.map(({ color, variant }) => {
                    const selected =
                      color.trim().toLowerCase() === selectedVariant.color.trim().toLowerCase();
                    return (
                      <button
                        key={color}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={color}
                        title={color}
                        onClick={() => handleSelectColor(color)}
                        className={`relative shrink-0 w-16 h-16 rounded-[12px] overflow-hidden bg-light-surface-container-low transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary ${
                          selected
                            ? 'border-2 border-light-primary'
                            : 'border border-light-outline-variant hover:border-light-primary'
                        }`}
                      >
                        <SafeImage
                          src={variant.image_link}
                          alt={color}
                          fallbackLabel={color}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="h-px bg-light-outline-variant" />
            </>
          )}

          {/* Size */}
          {sizeOptions.length > 0 && (
            <>
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-light-on-surface">Size</span>
                  <span className="text-[12px] font-medium text-light-on-surface-variant tabular-nums">
                    {selectedVariant.size || sizeOptions[0]}
                  </span>
                </div>
                <div
                  className="flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar -mx-4 px-4"
                  role="radiogroup"
                  aria-label="Size"
                >
                  {sizeOptions.map((size) => {
                    const selected =
                      size.trim().toLowerCase() === selectedVariant.size.trim().toLowerCase();
                    return (
                      <button
                        key={size}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => handleSelectSize(size)}
                        className={`shrink-0 inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-[12px] text-[13px] font-semibold whitespace-nowrap transition-colors ${
                          selected
                            ? 'border-2 border-light-primary bg-light-surface-container-low text-light-on-surface'
                            : 'border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:border-light-primary'
                        }`}
                      >
                        {size}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="h-px bg-light-outline-variant" />
            </>
          )}

          {/* Quantity */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-light-on-surface">Quantity</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Decrease quantity"
                disabled={quantity <= 1}
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="w-9 h-9 rounded-full bg-light-surface-container hover:bg-light-surface-container-high disabled:opacity-40 flex items-center justify-center text-light-on-surface transition-colors"
              >
                <Minus className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="w-7 text-center text-[14px] font-semibold tabular-nums">
                {quantity}
              </span>
              <button
                type="button"
                aria-label="Increase quantity"
                disabled={!available || quantity >= maxStock}
                onClick={() => setQuantity((q) => Math.min(maxStock, q + 1))}
                className="w-9 h-9 rounded-full bg-light-surface-container hover:bg-light-surface-container-high disabled:opacity-40 flex items-center justify-center text-light-on-surface transition-colors"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Action Button */}
        <div className="px-4 py-3 border-t border-light-outline-variant bg-light-surface-container-lowest shrink-0">
          <button
            type="button"
            disabled={!available}
            onClick={() => onConfirm(selectedVariant, quantity)}
            className="w-full inline-flex items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-50 text-[15px] font-semibold transition-colors"
          >
            {mode === 'bag' ? 'Add to Bag' : 'Buy Now'}
          </button>
        </div>
      </div>
    </div>
  );
}
