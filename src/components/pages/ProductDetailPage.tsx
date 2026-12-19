import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  MessageCircle,
  RotateCcw,
  ShieldCheck,
  Store,
  Truck,
} from 'lucide-react';
import {
  formatProductType,
  getColorOptions,
  getDefaultVariant,
  getEffectivePrice,
  getSizeOptions,
  getVariantGallery,
  hasSalePrice,
  isProductAvailable,
  isSafeHttpUrl,
  parseSafeRichText,
} from '../../api/products';
import { ASSETS, formatRM } from '../../data';
import type { PageId, Product, ProductCategory, Variant } from '../../types';
import { StoreFooter } from '../layout/AppShell';
import { Price, SafeImage } from '../ui/Primitives';
import { BottomSheetSelectField } from '../ui/SelectBottomSheet';
import type { VariantSheetMode } from '../ui/VariantBottomSheet';

interface ProductDetailPageProps {
  product: Product;
  selectedVariant: Variant;
  relatedProducts: Product[];
  onOpenSheet: (mode: VariantSheetMode) => void;
  onOpenProduct: (productId: string) => void;
  onSelectCategory: (category: ProductCategory) => void;
  onNavigate: (page: PageId, hash?: string) => void;
}

type DetailTab = 'description' | 'specs' | 'shipping';

const PDP_FAQS = [
  {
    id: 'warranty',
    question: 'Does this product come with official warranty?',
    answer:
      'Every device purchased through Apple TRX is covered by a 1-year official manufacturer warranty and is eligible for AppleCare+ within 60 days of purchase.',
  },
  {
    id: 'pickup',
    question: 'How does same-day pickup at The Exchange TRX work?',
    answer:
      'Choose Store Pickup during checkout. Orders placed before 18:00 MYT are ready for collection within 1 hour at Level G, The Exchange TRX (open daily 10:00–22:00).',
  },
  {
    id: 'installment',
    question: 'What payment and installment options are supported?',
    answer:
      'We accept major credit and debit cards, FPX online banking, and supported e-wallets. Eligible bank cards qualify for 0% monthly installments up to 12 months.',
  },
  {
    id: 'tradein',
    question: 'Can I trade in my current device in store?',
    answer:
      'Yes. Bring your eligible device to Apple The Exchange TRX for an instant assessment and credit toward your new purchase.',
  },
];

export function ProductDetailPage({
  product,
  selectedVariant,
  relatedProducts,
  onOpenSheet,
  onOpenProduct,
  onSelectCategory,
  onNavigate,
}: ProductDetailPageProps) {
  const gallery = useMemo(() => {
    const list = getVariantGallery(selectedVariant);
    if (list.length > 0) return list;
    return selectedVariant.image_link ? [selectedVariant.image_link] : [];
  }, [selectedVariant]);

  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [fulfillment, setFulfillment] = useState<'pickup' | 'delivery'>('pickup');
  const [activeTab, setActiveTab] = useState<DetailTab>('description');
  const [openFaqId, setOpenFaqId] = useState<string | null>(PDP_FAQS[0].id);
  const carouselRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setActiveImageIdx(0);
    carouselRef.current?.scrollTo({ left: 0, behavior: 'auto' });
  }, [product.id, selectedVariant.id]);

  const safeImageIdx = gallery.length > 0 ? Math.min(activeImageIdx, gallery.length - 1) : 0;

  const colorOptions = getColorOptions(product.variants);
  const sizeOptions = getSizeOptions(product.variants);
  const effectivePrice = getEffectivePrice(selectedVariant);
  const onSale = hasSalePrice(selectedVariant);
  const discountPercent =
    onSale && selectedVariant.price > 0
      ? Math.round(((selectedVariant.price - effectivePrice) / selectedVariant.price) * 100)
      : 0;
  const monthlyEstimate = Math.ceil(effectivePrice / 12);
  const available = isProductAvailable(product, selectedVariant);
  const stockCount = selectedVariant.quantity_to_sell_on_facebook;
  const isLowStock = available && stockCount > 0 && stockCount <= 5;
  const richParagraphs = parseSafeRichText(product.rich_text_description);
  const safeExternalLink = isSafeHttpUrl(product.link) ? product.link : null;
  const categoryLabel = formatProductType(product.product_type);

  const specs: Array<{ label: string; value: string; rawCase?: boolean }> = [
    { label: 'Brand', value: product.brand || 'Apple' },
    { label: 'Category', value: categoryLabel },
    { label: 'Condition', value: product.condition || 'New' },
    { label: 'Availability', value: product.availability || 'In Stock' },
    { label: 'Stock Available', value: `${stockCount} units`, rawCase: true },
    { label: 'Variant Options', value: `${product.variants.length} options`, rawCase: true },
    { label: 'Product ID', value: product.id, rawCase: true },
    { label: 'Variant ID', value: selectedVariant.id, rawCase: true },
  ];

  if (selectedVariant.color.trim()) {
    specs.push({ label: 'Selected Color', value: selectedVariant.color });
  }
  if (selectedVariant.size.trim()) {
    specs.push({ label: 'Selected Size', value: selectedVariant.size, rawCase: true });
  }
  if (product.google_product_category !== null) {
    specs.push({ label: 'Google Category', value: product.google_product_category });
  }

  const handleCarouselScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (!el.clientWidth) return;
    const nextIdx = Math.round(el.scrollLeft / el.clientWidth);
    if (nextIdx !== activeImageIdx) {
      setActiveImageIdx(Math.max(0, Math.min(gallery.length - 1, nextIdx)));
    }
  };

  const hasVariantSelectors = colorOptions.length > 0 || sizeOptions.length > 0;

  return (
    <div className="flex flex-col gap-6 md:gap-10">
      <div className="w-full max-w-6xl mx-auto md:px-6 md:pt-5 flex flex-col gap-4 md:gap-6">
        {/* Desktop Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="hidden md:flex items-center gap-1.5 text-[12px] text-light-on-surface-variant"
        >
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="hover:text-light-primary transition-colors"
          >
            Home
          </button>
          <span aria-hidden="true">/</span>
          <button
            type="button"
            onClick={() => {
              onSelectCategory('All');
              onNavigate('shop');
            }}
            className="hover:text-light-primary transition-colors"
          >
            Shop
          </button>
          <span aria-hidden="true">/</span>
          <button
            type="button"
            onClick={() => {
              onSelectCategory(product.product_type);
              onNavigate('shop');
            }}
            className="hover:text-light-primary transition-colors"
          >
            {categoryLabel}
          </button>
          <span aria-hidden="true">/</span>
          <span className="text-light-on-surface font-medium truncate max-w-md">
            {product.title}
          </span>
        </nav>

        {/* Main 2-Column Hero Area */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-8 items-start">
          {/* Swipeable / Scrollable Main Images */}
          <div className="flex flex-col md:sticky md:top-6">
            <div className="relative w-full aspect-square bg-light-surface-container-low overflow-hidden md:rounded-[20px]">
              <div
                ref={carouselRef}
                onScroll={handleCarouselScroll}
                className="flex w-full h-full overflow-x-auto snap-x snap-mandatory no-scrollbar"
                aria-label={`${product.title} images`}
              >
                {gallery.length > 0 ? (
                  gallery.map((imgUrl, idx) => (
                    <div
                      key={`${imgUrl}-${idx}`}
                      className="w-full h-full shrink-0 snap-center"
                    >
                      <SafeImage
                        src={imgUrl}
                        alt={`${product.title} image ${idx + 1}`}
                        fallbackLabel={product.title}
                        className="w-full h-full object-cover select-none"
                      />
                    </div>
                  ))
                ) : (
                  <div className="w-full h-full shrink-0 snap-center">
                    <SafeImage
                      src={selectedVariant.image_link}
                      alt={product.title}
                      fallbackLabel={product.title}
                      className="w-full h-full object-cover select-none"
                    />
                  </div>
                )}
              </div>

              {discountPercent > 0 && (
                <span className="pointer-events-none absolute top-3 left-3 px-2.5 py-0.5 rounded-full bg-light-error text-light-on-error text-[12px] font-semibold tabular-nums">
                  -{discountPercent}%
                </span>
              )}

              {gallery.length > 1 && (
                <span className="pointer-events-none absolute bottom-3 right-3 px-2.5 py-0.5 rounded-full bg-accent/75 text-on-accent text-[12px] font-medium tabular-nums">
                  {safeImageIdx + 1}/{gallery.length}
                </span>
              )}
            </div>
          </div>

          {/* Right Column */}
          <div className="flex flex-col gap-2 md:gap-4 min-w-0">
            {/* Price, Title, Savings & Installment */}
            <section className="px-4 py-4 md:p-6 bg-light-surface-container-lowest md:rounded-[16px] md:shadow-card flex flex-col gap-2.5">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="flex flex-col gap-1">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <Price
                      amount={effectivePrice}
                      className="text-[24px] md:text-[30px] leading-[28px] md:leading-[36px] font-bold text-light-on-surface"
                    />
                    {onSale && (
                      <Price
                        amount={selectedVariant.price}
                        className="text-[14px] md:text-[16px] line-through text-light-on-surface-variant"
                      />
                    )}
                    {onSale && discountPercent > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-light-error-container text-light-on-error-container text-[11px] font-semibold tabular-nums">
                        Save {discountPercent}%
                      </span>
                    )}
                  </div>
                  <p className="text-[12px] text-light-on-surface-variant tabular-nums">
                    or <span className="font-semibold text-light-on-surface">RM {formatRM(monthlyEstimate)}/mo</span> for 12 mos at 0% installment
                  </p>
                </div>

                <span
                  className={`px-2.5 py-0.5 rounded-full text-[12px] font-medium capitalize shrink-0 ${
                    !available
                      ? 'bg-light-error-container text-light-on-error-container'
                      : isLowStock
                        ? 'bg-light-secondary-container text-light-on-secondary-container'
                        : 'bg-light-tertiary-container text-light-on-tertiary-container'
                  }`}
                >
                  {!available
                    ? 'Out of Stock'
                    : isLowStock
                      ? `Low stock · ${stockCount} left`
                      : `${product.availability || 'In Stock'} · ${stockCount}`}
                </span>
              </div>

              <h1 className="text-[18px] md:text-[22px] leading-[24px] md:leading-[28px] font-semibold text-light-on-surface text-balance">
                {product.title}
              </h1>

              <div className="flex items-center flex-wrap gap-2 text-[12px] text-light-on-surface-variant">
                <span className="font-semibold text-light-on-surface">{product.brand || 'Apple'}</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => {
                    onSelectCategory(product.product_type);
                    onNavigate('shop');
                  }}
                  className="hover:text-light-primary transition-colors"
                >
                  {categoryLabel}
                </button>
                {product.condition && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{product.condition}</span>
                  </>
                )}
              </div>
            </section>

            {/* Color & Size Variant Selectors (open VariantBottomSheet) */}
            {hasVariantSelectors && (
              <section
                aria-labelledby="heading-variants"
                className="px-4 py-4 md:p-5 bg-light-surface-container-lowest md:rounded-[16px] md:shadow-card flex flex-col gap-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 id="heading-variants" className="text-[13px] font-semibold text-light-on-surface">
                    Variant
                  </h2>
                  <span className="text-[12px] text-light-on-surface-variant">
                    Tap to choose in Bottom Sheet
                  </span>
                </div>

                <div className="flex flex-col divide-y divide-light-outline-variant/60 rounded-[12px] border border-light-outline-variant overflow-hidden">
                  {colorOptions.length > 0 && (
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={() => onOpenSheet('bag')}
                      className="w-full px-3.5 py-3 flex items-center justify-between gap-3 bg-light-surface-container-lowest hover:bg-light-surface-container-low text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-[10px] overflow-hidden bg-light-surface-container-low border border-light-outline-variant/60 shrink-0">
                          <SafeImage
                            src={selectedVariant.image_link}
                            alt={selectedVariant.color || product.title}
                            fallbackLabel={selectedVariant.color || product.title}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex flex-col">
                          <span className="text-[12px] text-light-on-surface-variant">Color</span>
                          <span className="text-[14px] font-semibold text-light-on-surface truncate">
                            {selectedVariant.color || colorOptions[0].color}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[12px] text-light-on-surface-variant">
                          {colorOptions.length} options
                        </span>
                        <ChevronRight className="w-4 h-4 text-light-on-surface-variant" aria-hidden="true" />
                      </div>
                    </button>
                  )}

                  {sizeOptions.length > 0 && (
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={() => onOpenSheet('bag')}
                      className="w-full px-3.5 py-3 flex items-center justify-between gap-3 bg-light-surface-container-lowest hover:bg-light-surface-container-low text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
                    >
                      <div className="min-w-0 flex flex-col">
                        <span className="text-[12px] text-light-on-surface-variant">Size</span>
                        <span className="text-[14px] font-semibold text-light-on-surface truncate">
                          {selectedVariant.size || sizeOptions[0]}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[12px] text-light-on-surface-variant">
                          {sizeOptions.length} options
                        </span>
                        <ChevronRight className="w-4 h-4 text-light-on-surface-variant" aria-hidden="true" />
                      </div>
                    </button>
                  )}
                </div>
              </section>
            )}

            {/* Desktop Inline Actions */}
            <div className="hidden md:flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('live-chat')}
                aria-label="Chat Specialist"
                className="inline-flex flex-col items-center justify-center w-14 h-12 rounded-[12px] bg-light-surface-container-lowest shadow-card-sm text-light-on-surface hover:bg-light-surface-container shrink-0"
              >
                <MessageCircle className="w-5 h-5" strokeWidth={1.8} aria-hidden="true" />
                <span className="text-[11px] font-medium">Chat</span>
              </button>
              <button
                type="button"
                disabled={!available}
                onClick={() => onOpenSheet('bag')}
                className="flex-1 inline-flex items-center justify-center min-h-[48px] px-4 py-2.5 rounded-full border border-light-primary text-light-primary bg-light-surface-container-lowest hover:bg-light-surface-container-low disabled:opacity-50 text-[14px] font-semibold transition-colors"
              >
                + Bag
              </button>
              <button
                type="button"
                disabled={!available}
                onClick={() => onOpenSheet('buy')}
                className="flex-1 inline-flex items-center justify-center min-h-[48px] px-4 py-2.5 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-50 text-[14px] font-semibold transition-colors"
              >
                Buy Now
              </button>
            </div>

            {/* Fulfillment Options & Store Card */}
            <section
              aria-labelledby="heading-pickup"
              className="px-4 py-4 md:p-6 bg-light-surface-container-lowest md:rounded-[16px] md:shadow-card flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('about')}
                  className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-85 transition-opacity"
                >
                  <div className="w-10 h-10 rounded-full bg-accent text-on-accent flex items-center justify-center shrink-0">
                    <SafeImage
                      src={ASSETS.logo}
                      alt="Apple TRX logo"
                      dark
                      className="w-5 h-5 object-contain brightness-0 invert"
                    />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <h2 id="heading-pickup" className="text-[13px] font-semibold text-light-on-surface truncate">
                      Apple The Exchange TRX
                    </h2>
                    <span className="text-[12px] text-light-on-surface-variant truncate">
                      Level G · Open daily 10:00 – 22:00
                    </span>
                  </div>
                </button>
                <span className="px-2.5 py-0.5 rounded-full bg-light-surface-container text-light-on-surface text-[12px] font-medium shrink-0">
                  Verified
                </span>
              </div>

              <BottomSheetSelectField
                ariaLabel="Fulfillment options"
                title="Select Fulfillment Option"
                value={fulfillment}
                onChange={setFulfillment}
                options={[
                  {
                    value: 'pickup',
                    label: 'Store Pickup',
                    description: 'Ready in 1 hr at Level G, The Exchange TRX',
                    meta: 'Free',
                  },
                  {
                    value: 'delivery',
                    label: 'Courier Delivery',
                    description: 'Insured delivery via DHL Express & PosLaju',
                    meta: 'From RM 15',
                  },
                ]}
              />

              <div className="flex items-center justify-between gap-2 pt-1 text-[12px]">
                <div className="flex items-center gap-2 text-light-on-surface-variant">
                  <Truck className="w-4 h-4 text-light-primary shrink-0" strokeWidth={1.8} aria-hidden="true" />
                  <span>
                    {fulfillment === 'pickup'
                      ? 'Reserve online & collect at Level G counter today'
                      : 'Insured delivery via DHL Express & PosLaju Malaysia'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('customer-service', 'shipping-policy')}
                  className="font-semibold text-light-primary hover:underline shrink-0"
                >
                  Details
                </button>
              </div>
            </section>

            {/* Quick Guarantees / Trust Strip */}
            <section
              aria-label="Purchase guarantees"
              className="px-4 py-4 md:p-5 bg-light-surface-container-lowest md:rounded-[16px] md:shadow-card grid grid-cols-2 gap-3"
            >
              <div className="flex items-start gap-2.5">
                <BadgeCheck className="w-4 h-4 text-light-primary shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex flex-col">
                  <span className="text-[12px] font-semibold text-light-on-surface">100% Authentic</span>
                  <span className="text-[11px] text-light-on-surface-variant">Official Malaysia set</span>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-light-primary shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex flex-col">
                  <span className="text-[12px] font-semibold text-light-on-surface">1-Year Warranty</span>
                  <span className="text-[11px] text-light-on-surface-variant">AppleCare eligible</span>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <RotateCcw className="w-4 h-4 text-light-primary shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex flex-col">
                  <span className="text-[12px] font-semibold text-light-on-surface">14-Day Returns</span>
                  <span className="text-[11px] text-light-on-surface-variant">Easy in-store exchange</span>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Store className="w-4 h-4 text-light-primary shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex flex-col">
                  <span className="text-[12px] font-semibold text-light-on-surface">TRX Support</span>
                  <span className="text-[11px] text-light-on-surface-variant">In-store setup help</span>
                </div>
              </div>
            </section>
          </div>
        </div>

        {/* Full-Width Tabbed Description, Specifications & Shipping */}
        <section
          aria-label="Product information"
          className="px-4 py-4 md:p-6 bg-light-surface-container-lowest md:rounded-[16px] md:shadow-card flex flex-col gap-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-light-outline-variant overflow-x-auto no-scrollbar">
            <div className="flex items-center gap-5" role="tablist" aria-label="Product details tabs">
              {(
                [
                  { id: 'description', label: 'Description' },
                  { id: 'specs', label: 'Specifications' },
                  { id: 'shipping', label: 'Shipping & Returns' },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`pb-3 text-[13px] md:text-[14px] font-semibold whitespace-nowrap border-b-2 transition-colors ${
                      active
                        ? 'text-light-primary border-light-primary'
                        : 'text-light-on-surface-variant border-transparent hover:text-light-on-surface'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {safeExternalLink && (
              <a
                href={safeExternalLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 pb-3 text-[12px] font-semibold text-light-primary hover:underline whitespace-nowrap shrink-0"
              >
                <span>Product Link</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}
          </div>

          {activeTab === 'description' && (
            <div className="flex flex-col gap-3 max-w-3xl">
              {product.description ? (
                <p className="text-[15px] leading-[24px] text-light-on-surface-variant text-pretty whitespace-pre-line">
                  {product.description}
                </p>
              ) : (
                <p className="text-[15px] leading-[24px] text-light-on-surface-variant">
                  {product.title} by {product.brand || 'Apple'}, available at Apple The Exchange TRX.
                </p>
              )}
              {richParagraphs.map((paragraph, idx) => (
                <p
                  key={idx}
                  className="text-[15px] leading-[24px] text-light-on-surface-variant text-pretty"
                >
                  {paragraph}
                </p>
              ))}
            </div>
          )}

          {activeTab === 'specs' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-1">
              {specs.map((spec) => (
                <div
                  key={spec.label}
                  className="flex items-center justify-between gap-4 py-2.5 border-b border-light-outline-variant/60"
                >
                  <span className="text-[13px] text-light-on-surface-variant shrink-0">
                    {spec.label}
                  </span>
                  <span
                    className={`text-[13px] font-medium text-light-on-surface text-right break-all ${
                      spec.rawCase ? '' : 'capitalize'
                    }`}
                  >
                    {spec.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'shipping' && (
            <div className="flex flex-col gap-4 max-w-3xl">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-[12px] bg-light-surface-container-low flex flex-col gap-1">
                  <span className="text-[13px] font-semibold text-light-on-surface">
                    Apple TRX Pickup
                  </span>
                  <span className="text-[12px] font-medium text-light-on-tertiary-container">Free</span>
                  <p className="text-[12px] text-light-on-surface-variant">
                    Ready in 1 hour for orders placed before 18:00 MYT at Level G counter.
                  </p>
                </div>
                <div className="p-3.5 rounded-[12px] bg-light-surface-container-low flex flex-col gap-1">
                  <span className="text-[13px] font-semibold text-light-on-surface">
                    DHL Express
                  </span>
                  <span className="text-[12px] font-medium text-light-on-surface tabular-nums">RM 15</span>
                  <p className="text-[12px] text-light-on-surface-variant">
                    Tracked &amp; insured nationwide delivery within 2–3 business days.
                  </p>
                </div>
                <div className="p-3.5 rounded-[12px] bg-light-surface-container-low flex flex-col gap-1">
                  <span className="text-[13px] font-semibold text-light-on-surface">
                    PosLaju Priority
                  </span>
                  <span className="text-[12px] font-medium text-light-on-surface tabular-nums">RM 25</span>
                  <p className="text-[12px] text-light-on-surface-variant">
                    Next-business-day delivery for Klang Valley &amp; major cities.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-[12px] font-semibold text-light-primary">
                <button
                  type="button"
                  onClick={() => onNavigate('customer-service', 'shipping-policy')}
                  className="hover:underline"
                >
                  Shipping Policy
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('customer-service', 'returns-refunds')}
                  className="hover:underline"
                >
                  Returns &amp; Refunds
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('customer-service', 'warranty-policy')}
                  className="hover:underline"
                >
                  Warranty Policy
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Frequently Asked Questions */}
        <section
          aria-labelledby="heading-pdp-faq"
          className="px-4 py-4 md:p-6 bg-light-surface-container-lowest md:rounded-[16px] md:shadow-card flex flex-col gap-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="heading-pdp-faq" className="text-[16px] md:text-[18px] font-semibold text-light-on-surface">
              Frequently Asked Questions
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('customer-service', 'faq')}
              className="text-[12px] font-semibold text-light-primary hover:underline shrink-0"
            >
              All FAQs
            </button>
          </div>
          <div className="divide-y divide-light-outline-variant">
            {PDP_FAQS.map((item) => {
              const expanded = openFaqId === item.id;
              return (
                <div key={item.id} className="py-3">
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setOpenFaqId(expanded ? null : item.id)}
                    className="w-full flex items-center justify-between gap-3 text-left"
                  >
                    <span className="text-[14px] font-semibold text-light-on-surface">
                      {item.question}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-light-on-surface-variant shrink-0 transition-transform ${
                        expanded ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {expanded && (
                    <p className="pt-2 text-[13px] leading-[20px] text-light-on-surface-variant text-pretty max-w-3xl">
                      {item.answer}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Related Products */}
        {relatedProducts.length > 0 && (
          <section
            aria-labelledby="heading-related"
            className="flex flex-col gap-3 md:gap-4 pt-2"
          >
            <div className="px-4 md:px-0 flex items-center justify-between gap-2">
              <h2 id="heading-related" className="text-[17px] md:text-[22px] font-semibold tracking-[-0.2px] text-light-on-surface">
                You May Also Like
              </h2>
              <button
                type="button"
                onClick={() => {
                  onSelectCategory(product.product_type);
                  onNavigate('shop');
                }}
                className="text-[12px] md:text-[13px] font-semibold text-light-primary hover:underline"
              >
                See All {categoryLabel}
              </button>
            </div>

            <div className="flex md:grid md:grid-cols-4 gap-3 md:gap-5 overflow-x-auto no-scrollbar px-4 md:px-0 pb-1 snap-x">
              {relatedProducts.map((rel) => {
                const relVariant = getDefaultVariant(rel);
                if (!relVariant) return null;
                const relPrice = getEffectivePrice(relVariant);
                const relSale = hasSalePrice(relVariant);
                return (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => onOpenProduct(rel.id)}
                    className="w-40 md:w-auto shrink-0 snap-start flex flex-col text-left overflow-hidden rounded-t-[16px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary group"
                  >
                    <div className="aspect-square w-full overflow-hidden bg-light-surface-container-low rounded-[16px]">
                      <SafeImage
                        src={relVariant.image_link}
                        alt={rel.title}
                        fallbackLabel={rel.title}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                      />
                    </div>
                    <div className="min-w-0 flex-1 flex flex-col justify-between gap-1 pt-2">
                      <h3 className="truncate text-[14px] md:text-[15px] font-semibold text-light-on-surface">
                        {rel.title}
                      </h3>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Price
                          amount={relPrice}
                          className="text-[13px] md:text-[14px] font-semibold text-light-on-surface"
                        />
                        {relSale && (
                          <Price
                            amount={relVariant.price}
                            className="text-[11px] line-through text-light-on-surface-variant"
                          />
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* Store Footer */}
      <StoreFooter onNavigate={onNavigate} />
    </div>
  );
}
