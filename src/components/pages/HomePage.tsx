import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  Headphones,
  Laptop,
  Search,
  Smartphone,
  Tablet,
  Watch,
  X,
} from 'lucide-react';
import {
  getDefaultVariant,
  getEffectivePrice,
  hasSalePrice,
} from '../../api/products';
import { fetchTradeInCatalog, type TradeInDeviceOption } from '../../api/tradeIn';
import { HERO_SLIDES } from '../../data';
import type { PageId, Product, ProductCategory } from '../../types';
import { StoreFooter } from '../layout/AppShell';
import { Price, SafeImage } from '../ui/Primitives';
import { BottomSheetSelectField } from '../ui/SelectBottomSheet';

interface HomePageProps {
  products: Product[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onNavigate: (page: PageId, hash?: string) => void;
  onSelectCategory: (category: ProductCategory) => void;
  onOpenProduct: (productId: string) => void;
  onApplyTradeIn: (
    amount: number,
    deviceId: string,
    condition: 'flawless' | 'good' | 'worn'
  ) => void;
}

const DEFAULT_TRADE_IN_DEVICES: TradeInDeviceOption[] = [
  { id: 'ip15pm', label: 'iPhone 15 Pro Max', category: 'iPhone', credit: 3450 },
  { id: 'ip15p', label: 'iPhone 15 Pro', category: 'iPhone', credit: 2950 },
  { id: 'ip14p', label: 'iPhone 14 Pro', category: 'iPhone', credit: 2150 },
  { id: 'ip13', label: 'iPhone 13', category: 'iPhone', credit: 1250 },
  { id: 'mba-m2', label: 'MacBook Air M2', category: 'Mac', credit: 2600 },
];

function pickUniqueProducts(
  products: Product[],
  preferredTypes: string[],
  count: number,
  excludeIds: Set<string> = new Set()
): Product[] {
  const result: Product[] = [];
  const used = new Set(excludeIds);

  for (const type of preferredTypes) {
    if (result.length >= count) break;
    const match = products.find(
      (p) => !used.has(p.id) && p.product_type.trim().toLowerCase() === type
    );
    if (match) {
      result.push(match);
      used.add(match.id);
    }
  }

  for (const product of products) {
    if (result.length >= count) break;
    if (!used.has(product.id)) {
      result.push(product);
      used.add(product.id);
    }
  }

  return result;
}

export function HomePage({
  products,
  loading,
  error,
  onRetry,
  onNavigate,
  onSelectCategory,
  onOpenProduct,
  onApplyTradeIn,
}: HomePageProps) {
  const [slideIndex, setSlideIndex] = useState(0);
  const [tradeInOpen, setTradeInOpen] = useState(false);
  const [tradeDevices, setTradeDevices] = useState<TradeInDeviceOption[]>(DEFAULT_TRADE_IN_DEVICES);
  const [tradeDevice, setTradeDevice] = useState(DEFAULT_TRADE_IN_DEVICES[0].id);
  const [tradeCondition, setTradeCondition] = useState<'flawless' | 'good' | 'worn'>('flawless');

  useEffect(() => {
    const controller = new AbortController();
    fetchTradeInCatalog(controller.signal)
      .then((res) => {
        if (res.devices.length > 0) {
          setTradeDevices(res.devices);
          setTradeDevice((prev) =>
            res.devices.some((d) => d.id === prev) ? prev : res.devices[0].id
          );
        }
      })
      .catch(() => {
        // Retain default device estimates if backend catalog is not yet seeded
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;
    const timer = window.setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % HERO_SLIDES.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const { flashProducts, popularProducts, newArrivals, pickedProducts } = useMemo(() => {
    const saleProducts = products.filter((p) => {
      const v = getDefaultVariant(p);
      return v ? hasSalePrice(v) : false;
    });

    const flash =
      saleProducts.length >= 3
        ? saleProducts.slice(0, 3)
        : pickUniqueProducts(
            [...saleProducts, ...products],
            ['music', 'applewatch', 'ipad'],
            3
          );

    const flashIds = new Set(flash.map((p) => p.id));
    const popular = pickUniqueProducts(products, ['iphone', 'mac'], 2, flashIds);
    const popularIds = new Set([...flashIds, ...popular.map((p) => p.id)]);
    const arrivals = pickUniqueProducts(
      products,
      ['ipad', 'mac', 'iphone'],
      3,
      popularIds
    );
    const arrivalIds = new Set([...popularIds, ...arrivals.map((p) => p.id)]);
    const picked = pickUniqueProducts(products, ['music', 'applewatch'], 2, arrivalIds);

    return {
      flashProducts: flash,
      popularProducts: popular,
      newArrivals: arrivals,
      pickedProducts: picked,
    };
  }, [products]);

  const categories: Array<{ id: ProductCategory; label: string; icon: typeof Smartphone }> = [
    { id: 'iphone', label: 'iPhone', icon: Smartphone },
    { id: 'mac', label: 'Mac', icon: Laptop },
    { id: 'ipad', label: 'iPad', icon: Tablet },
    { id: 'music', label: 'Audio', icon: Headphones },
    { id: 'applewatch', label: 'Watch', icon: Watch },
  ];

  const activeSlide = HERO_SLIDES[slideIndex];
  const selectedDevice = tradeDevices.find((d) => d.id === tradeDevice) ?? tradeDevices[0];
  const conditionMultiplier = tradeCondition === 'flawless' ? 1 : tradeCondition === 'good' ? 0.85 : 0.65;
  const estimatedCredit = Math.round((selectedDevice.credit * conditionMultiplier) / 10) * 10;

  return (
    <div className="flex flex-col gap-6 md:gap-10">
      {/* 1. Hero Banner Carousel */}
      <div className="max-w-6xl w-full mx-auto md:px-6 md:pt-4">
        <section
          aria-label="Featured Apple TRX campaigns"
          aria-roledescription="carousel"
          className="relative w-full aspect-video md:aspect-[21/9] overflow-hidden rounded-b-[20px] md:rounded-[20px] bg-accent"
        >
          <button
            type="button"
            onClick={() => {
              if (activeSlide.product_type) {
                onSelectCategory(activeSlide.product_type);
                onNavigate('shop');
              } else {
                onNavigate('about');
              }
            }}
            className="w-full h-full block text-left relative focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
          >
            <SafeImage
              src={activeSlide.image}
              alt={activeSlide.alt}
              dark
              fallbackLabel={activeSlide.title}
              className="w-full h-full object-cover transition-opacity duration-300"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-accent/90 via-accent/40 to-transparent flex flex-col justify-end p-4 md:p-10 pr-20 md:pr-24">
              <span className="text-[12px] md:text-[13px] font-medium text-on-accent/85">
                {activeSlide.kicker}
              </span>
              <h1 className="text-[22px] md:text-[38px] leading-[28px] md:leading-[44px] font-bold tracking-[-0.3px] text-on-accent text-balance mt-0.5">
                {activeSlide.title}
              </h1>
              <p className="text-[12px] md:text-[16px] leading-[16px] md:leading-[22px] text-on-accent/90 text-pretty mt-1 max-w-xl">
                {activeSlide.subtitle}
              </p>
            </div>
          </button>

          <div className="absolute inset-x-2 md:inset-x-4 top-1/2 -translate-y-1/2 flex items-center justify-between pointer-events-none">
            <button
              type="button"
              aria-label="Previous slide"
              onClick={() => setSlideIndex((prev) => (prev - 1 + HERO_SLIDES.length) % HERO_SLIDES.length)}
              className="pointer-events-auto inline-flex items-center justify-center w-11 h-11 rounded-full bg-accent/55 text-on-accent hover:bg-accent/80 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
            >
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Next slide"
              onClick={() => setSlideIndex((prev) => (prev + 1) % HERO_SLIDES.length)}
              className="pointer-events-auto inline-flex items-center justify-center w-11 h-11 rounded-full bg-accent/55 text-on-accent hover:bg-accent/80 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
            >
              <ArrowRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <div
            role="group"
            aria-label="Slide controls"
            className="absolute bottom-3 md:bottom-5 right-4 md:right-6 flex items-center gap-1.5"
          >
            {HERO_SLIDES.map((s, idx) => {
              const active = idx === slideIndex;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`Slide ${idx + 1}`}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => setSlideIndex(idx)}
                  className={`h-1.5 rounded-full transition-all ${
                    active ? 'w-5 bg-on-accent' : 'w-1.5 bg-on-accent/45 hover:bg-on-accent/70'
                  }`}
                />
              );
            })}
          </div>
        </section>
      </div>

      {/* 2. Search Shortcut & Category Grid */}
      <section aria-label="Search and categories" className="max-w-6xl w-full mx-auto px-4 md:px-6 flex flex-col gap-3">
        <button
          type="button"
          onClick={() => {
            onSelectCategory('All');
            onNavigate('shop');
          }}
          className="w-full min-h-[44px] md:min-h-[48px] px-3.5 md:px-4 py-2.5 rounded-full bg-light-surface-container-lowest shadow-card-sm flex items-center gap-2.5 text-light-on-surface-variant hover:bg-light-surface-bright transition-colors text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
        >
          <Search className="w-5 h-5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
          <span className="text-[15px] leading-[20px]">Search iPhone, Mac, AirPods...</span>
        </button>

        <div className="grid grid-cols-5 gap-1.5 md:gap-4">
          {categories.map((cat) => {
            const Icon = cat.icon;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  onSelectCategory(cat.id);
                  onNavigate('shop');
                }}
                className="min-h-[72px] md:min-h-[88px] flex flex-col items-center justify-center gap-1.5 p-2 rounded-[12px] bg-light-surface-container-lowest shadow-card-sm hover:bg-light-surface-container-low transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
              >
                <Icon className="w-[22px] h-[22px] text-light-on-surface" strokeWidth={1.7} aria-hidden="true" />
                <span className="text-[11px] md:text-[13px] font-semibold text-light-on-surface truncate max-w-full">
                  {cat.label}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Error State */}
      {error && (
        <section className="max-w-6xl w-full mx-auto px-4 md:px-6">
          <div className="p-5 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <p className="text-[15px] font-semibold text-light-on-surface">
                Unable to load products
              </p>
              <p className="text-[13px] text-light-on-surface-variant">{error}</p>
            </div>
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center justify-center min-h-[40px] px-5 rounded-full bg-light-primary text-light-on-primary text-[13px] font-semibold hover:bg-light-primary-container transition-colors shrink-0"
            >
              Retry
            </button>
          </div>
        </section>
      )}

      {/* 3. Flash Sale (Dark Band) */}
      {(loading || flashProducts.length > 0) && (
        <section aria-labelledby="heading-flash-sale" className="py-6 md:py-10 bg-dark-background text-dark-on-surface">
          <div className="max-w-6xl mx-auto flex flex-col gap-4">
            <div className="px-4 md:px-6 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 id="heading-flash-sale" className="text-[17px] md:text-[22px] font-semibold tracking-[-0.2px] text-dark-on-surface">
                  Flash Sale
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-dark-error-container text-dark-on-error-container text-[12px] font-medium">
                  Limited
                </span>
              </div>
              <span className="text-[12px] font-medium text-dark-on-surface-variant tabular-nums">
                Ends 23:59
              </span>
            </div>

            <div className="flex md:grid md:grid-cols-3 gap-2.5 md:gap-5 overflow-x-auto no-scrollbar px-4 md:px-6 pb-1 snap-x">
              {loading
                ? [0, 1, 2].map((idx) => (
                    <div key={idx} className="w-28 md:w-auto shrink-0 flex flex-col gap-2 animate-pulse">
                      <div className="aspect-square w-full rounded-[14px] bg-dark-surface-container-high" />
                      <div className="h-4 w-3/4 rounded bg-dark-surface-container-high" />
                      <div className="h-3.5 w-1/2 rounded bg-dark-surface-container-high" />
                    </div>
                  ))
                : flashProducts.map((product) => {
                    const defaultVariant = getDefaultVariant(product);
                    if (!defaultVariant) return null;
                    const price = getEffectivePrice(defaultVariant);
                    const onSale = hasSalePrice(defaultVariant);
                    return (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => onOpenProduct(product.id)}
                        className="w-28 md:w-auto shrink-0 snap-start flex flex-col text-left overflow-hidden rounded-t-[16px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-dark-primary group"
                      >
                        <div className="aspect-square w-full overflow-hidden bg-light-surface-container-low rounded-[14px]">
                          <SafeImage
                            src={defaultVariant.image_link}
                            alt={product.title}
                            fallbackLabel={product.title}
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                          />
                        </div>
                        <div className="min-w-0 flex-1 flex flex-col justify-between gap-1 pt-2">
                          <h3 className="truncate text-[13px] md:text-[15px] font-semibold text-dark-on-surface">
                            {product.title}
                          </h3>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Price
                              amount={price}
                              className="text-[12px] md:text-[14px] font-semibold text-dark-on-surface"
                            />
                            {onSale && (
                              <Price
                                amount={defaultVariant.price}
                                className="text-[11px] md:text-[12px] line-through text-dark-on-surface-variant"
                              />
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
            </div>
          </div>
        </section>
      )}

      {/* 4. Trade-In Promotion */}
      <section aria-labelledby="heading-trade-in" className="max-w-6xl w-full mx-auto px-4 md:px-6">
        <article className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 md:gap-8 p-4 md:p-7 rounded-[16px] bg-light-surface-container-lowest shadow-card">
          <div className="flex flex-col gap-1.5 max-w-2xl">
            <span className="text-[12px] font-medium text-light-on-tertiary-container">
              Apple Trade In
            </span>
            <h2 id="heading-trade-in" className="text-[17px] md:text-[22px] font-semibold tracking-[-0.2px] text-light-on-surface">
              Upgrade at The Exchange TRX
            </h2>
            <p className="text-[15px] leading-[21px] text-light-on-surface-variant text-pretty">
              Get up to RM 3,450 in instant credit toward a new iPhone when you trade in an eligible device in store.
            </p>
          </div>
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setTradeInOpen(true)}
              className="inline-flex items-center justify-center min-h-[44px] px-5 py-2 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container text-[13px] font-semibold whitespace-nowrap transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
            >
              Estimate Trade-In
            </button>
          </div>
        </article>
      </section>

      {/* 5. Popular at TRX */}
      {(loading || popularProducts.length > 0) && (
        <section aria-labelledby="heading-popular" className="max-w-6xl w-full mx-auto px-4 md:px-6 flex flex-col gap-3 md:gap-4">
          <div className="flex items-center justify-between">
            <h2 id="heading-popular" className="text-[17px] md:text-[22px] font-semibold tracking-[-0.2px] text-light-on-surface">
              Popular at TRX
            </h2>
            <button
              type="button"
              onClick={() => {
                onSelectCategory('All');
                onNavigate('shop');
              }}
              className="text-[12px] md:text-[13px] font-semibold text-light-primary hover:underline"
            >
              See All
            </button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-2 gap-3 md:gap-6 items-stretch">
            {loading
              ? [0, 1].map((idx) => (
                  <div key={idx} className="flex flex-col gap-2 animate-pulse">
                    <div className="aspect-square md:aspect-[4/3] w-full rounded-[16px] bg-light-surface-container" />
                    <div className="h-4 w-3/4 rounded bg-light-surface-container" />
                    <div className="h-3.5 w-1/3 rounded bg-light-surface-container" />
                  </div>
                ))
              : popularProducts.map((product) => {
                  const defaultVariant = getDefaultVariant(product);
                  if (!defaultVariant) return null;
                  const price = getEffectivePrice(defaultVariant);
                  const onSale = hasSalePrice(defaultVariant);
                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => onOpenProduct(product.id)}
                      className="h-full flex flex-col text-left overflow-hidden rounded-t-[16px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary group"
                    >
                      <div className="aspect-square md:aspect-[4/3] w-full overflow-hidden bg-light-surface-container-low rounded-[16px]">
                        <SafeImage
                          src={defaultVariant.image_link}
                          alt={product.title}
                          fallbackLabel={product.title}
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                        />
                      </div>
                      <div className="min-w-0 flex-1 flex flex-col justify-between gap-1 pt-2.5">
                        <h3 className="truncate text-[15px] md:text-[16px] font-semibold text-light-on-surface">
                          {product.title}
                        </h3>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Price
                            amount={price}
                            className="text-[14px] md:text-[15px] font-semibold text-light-on-surface"
                          />
                          {onSale && (
                            <Price
                              amount={defaultVariant.price}
                              className="text-[12px] line-through text-light-on-surface-variant"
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

      {/* 6. New Arrivals */}
      {(loading || newArrivals.length > 0) && (
        <section aria-labelledby="heading-new-arrivals" className="max-w-6xl w-full mx-auto flex flex-col gap-3 md:gap-4">
          <div className="px-4 md:px-6 flex items-center justify-between">
            <h2 id="heading-new-arrivals" className="text-[17px] md:text-[22px] font-semibold tracking-[-0.2px] text-light-on-surface">
              New Arrivals
            </h2>
            <button
              type="button"
              onClick={() => {
                onSelectCategory('All');
                onNavigate('shop');
              }}
              className="text-[12px] md:text-[13px] font-semibold text-light-primary hover:underline"
            >
              See All
            </button>
          </div>

          <div className="flex md:grid md:grid-cols-3 gap-3 md:gap-5 overflow-x-auto no-scrollbar px-4 md:px-6 pb-1 snap-x">
            {loading
              ? [0, 1, 2].map((idx) => (
                  <div key={idx} className="w-40 md:w-auto shrink-0 flex flex-col gap-2 animate-pulse">
                    <div className="aspect-square w-full rounded-[16px] bg-light-surface-container" />
                    <div className="h-4 w-3/4 rounded bg-light-surface-container" />
                    <div className="h-3.5 w-1/2 rounded bg-light-surface-container" />
                  </div>
                ))
              : newArrivals.map((product) => {
                  const defaultVariant = getDefaultVariant(product);
                  if (!defaultVariant) return null;
                  const price = getEffectivePrice(defaultVariant);
                  const onSale = hasSalePrice(defaultVariant);
                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => onOpenProduct(product.id)}
                      className="w-40 md:w-auto shrink-0 snap-start flex flex-col text-left overflow-hidden rounded-t-[16px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary group"
                    >
                      <div className="aspect-square w-full overflow-hidden bg-light-surface-container-low rounded-[16px]">
                        <SafeImage
                          src={defaultVariant.image_link}
                          alt={product.title}
                          fallbackLabel={product.title}
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                        />
                      </div>
                      <div className="min-w-0 flex-1 flex flex-col justify-between gap-1 pt-2">
                        <h3 className="truncate text-[15px] font-semibold text-light-on-surface">
                          {product.title}
                        </h3>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Price
                            amount={price}
                            className="text-[14px] font-semibold text-light-on-surface"
                          />
                          {onSale && (
                            <Price
                              amount={defaultVariant.price}
                              className="text-[12px] line-through text-light-on-surface-variant"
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

      {/* 7. Picked for You */}
      {(loading || pickedProducts.length > 0) && (
        <section aria-labelledby="heading-picked" className="max-w-6xl w-full mx-auto px-4 md:px-6 flex flex-col gap-3 md:gap-4">
          <h2 id="heading-picked" className="text-[17px] md:text-[22px] font-semibold tracking-[-0.2px] text-light-on-surface">
            Picked for You
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-2 gap-3 md:gap-6 items-stretch">
            {loading
              ? [0, 1].map((idx) => (
                  <div key={idx} className="flex flex-col gap-2 animate-pulse">
                    <div className="aspect-square md:aspect-[4/3] w-full rounded-[16px] bg-light-surface-container" />
                    <div className="h-4 w-3/4 rounded bg-light-surface-container" />
                    <div className="h-3.5 w-1/3 rounded bg-light-surface-container" />
                  </div>
                ))
              : pickedProducts.map((product) => {
                  const defaultVariant = getDefaultVariant(product);
                  if (!defaultVariant) return null;
                  const price = getEffectivePrice(defaultVariant);
                  const onSale = hasSalePrice(defaultVariant);
                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => onOpenProduct(product.id)}
                      className="h-full flex flex-col text-left overflow-hidden rounded-t-[16px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary group"
                    >
                      <div className="aspect-square md:aspect-[4/3] w-full overflow-hidden bg-light-surface-container-low rounded-[16px]">
                        <SafeImage
                          src={defaultVariant.image_link}
                          alt={product.title}
                          fallbackLabel={product.title}
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                        />
                      </div>
                      <div className="min-w-0 flex-1 flex flex-col justify-between gap-1 pt-2.5">
                        <h3 className="truncate text-[15px] md:text-[16px] font-semibold text-light-on-surface">
                          {product.title}
                        </h3>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Price
                            amount={price}
                            className="text-[14px] md:text-[15px] font-semibold text-light-on-surface"
                          />
                          {onSale && (
                            <Price
                              amount={defaultVariant.price}
                              className="text-[12px] line-through text-light-on-surface-variant"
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

      {/* 8. Modern Store Footer */}
      <StoreFooter onNavigate={onNavigate} />

      {/* Trade-In Estimator Modal */}
      {tradeInOpen && (
        <div
          className="fixed inset-0 z-50 bg-accent/50 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="trade-modal-title"
          onClick={() => setTradeInOpen(false)}
        >
          <div
            className="w-full max-w-md bg-light-surface-container-lowest rounded-t-[20px] md:rounded-[20px] p-5 flex flex-col gap-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[12px] font-medium text-light-on-tertiary-container">Apple Trade In</span>
                <h2 id="trade-modal-title" className="text-[18px] font-semibold text-light-on-surface">
                  Estimate Your Device
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close trade-in estimator"
                onClick={() => setTradeInOpen(false)}
                className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-light-surface-container"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="trade-device" className="text-[12px] font-semibold text-light-on-surface">
                Current Device
              </label>
              <BottomSheetSelectField
                id="trade-device"
                title="Select Current Device"
                subtitle="Choose your eligible Apple device for trade-in estimate"
                value={tradeDevice}
                onChange={setTradeDevice}
                options={tradeDevices.map((d) => ({
                  value: d.id,
                  label: d.label,
                  meta: `Up to RM ${d.credit.toLocaleString('en-MY')}`,
                }))}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="trade-condition" className="text-[12px] font-semibold text-light-on-surface">
                Condition
              </label>
              <BottomSheetSelectField
                id="trade-condition"
                title="Select Device Condition"
                value={tradeCondition}
                onChange={setTradeCondition}
                options={[
                  { value: 'flawless', label: 'Flawless', description: 'No scratches, fully functional', meta: '100%' },
                  { value: 'good', label: 'Good', description: 'Light signs of wear, works perfectly', meta: '85%' },
                  { value: 'worn', label: 'Worn', description: 'Visible wear or minor cosmetic marks', meta: '65%' },
                ]}
              />
            </div>

            <div className="p-4 rounded-[12px] bg-light-tertiary-container text-light-on-tertiary-container flex items-center justify-between">
              <span className="text-[13px] font-medium">Estimated Credit</span>
              <Price amount={estimatedCredit} className="text-[20px] font-bold" />
            </div>

            <button
              type="button"
              onClick={() => {
                onApplyTradeIn(estimatedCredit, selectedDevice.id, tradeCondition);
                setTradeInOpen(false);
                onNavigate('shop');
              }}
              className="w-full min-h-[48px] px-5 py-3 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container text-[15px] font-semibold transition-colors"
            >
              Save Estimate &amp; Shop
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
