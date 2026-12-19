import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import {
  formatProductType,
  getDefaultVariant,
  getEffectivePrice,
  hasSalePrice,
} from '../../api/products';
import type { PageId, Product, ProductCategory } from '../../types';
import { StoreFooter } from '../layout/AppShell';
import { Price, SafeImage } from '../ui/Primitives';

interface ShopPageProps {
  products: Product[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  selectedCategory: ProductCategory;
  onSelectCategory: (cat: ProductCategory) => void;
  onOpenProduct: (productId: string) => void;
  onNavigate: (page: PageId, hash?: string) => void;
}

export function ShopPage({
  products,
  loading,
  error,
  onRetry,
  selectedCategory,
  onSelectCategory,
  onOpenProduct,
  onNavigate,
}: ShopPageProps) {
  const [query, setQuery] = useState('');

  const categories = useMemo(() => {
    const seen = new Set<string>();
    const list: ProductCategory[] = ['All'];
    for (const product of products) {
      const rawType = product.product_type.trim().toLowerCase();
      if (!rawType || seen.has(rawType)) continue;
      seen.add(rawType);
      list.push(rawType);
    }
    return list;
  }, [products]);

  const normalizedSelected = selectedCategory.trim().toLowerCase();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((product) => {
      const typeNorm = product.product_type.trim().toLowerCase();
      const catMatch =
        normalizedSelected === '' ||
        normalizedSelected === 'all' ||
        typeNorm === normalizedSelected;

      const queryMatch =
        !q ||
        product.title.toLowerCase().includes(q) ||
        product.brand.toLowerCase().includes(q) ||
        product.product_type.toLowerCase().includes(q) ||
        formatProductType(product.product_type).toLowerCase().includes(q) ||
        product.description.toLowerCase().includes(q) ||
        product.variants.some(
          (v) =>
            v.color.toLowerCase().includes(q) || v.size.toLowerCase().includes(q)
        );
      return catMatch && queryMatch;
    });
  }, [products, normalizedSelected, query]);

  return (
    <div className="flex flex-col gap-5 md:gap-8">
      <div className="max-w-6xl w-full mx-auto px-4 md:px-6 pt-4 md:pt-8 flex flex-col gap-5">
        <section className="flex flex-col gap-3">
          <h1 className="text-[22px] md:text-[32px] leading-[28px] md:leading-[38px] font-bold tracking-[-0.3px] text-light-on-surface">
            Shop Apple TRX
          </h1>

          <div className="relative flex items-center max-w-xl">
            <Search
              className="w-5 h-5 text-light-on-surface-variant absolute left-3.5 pointer-events-none"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search Apple products"
              placeholder="Search iPhone, Mac, AirPods..."
              className="w-full h-12 pl-11 pr-4 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest text-[15px] text-light-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:ring-2 focus:ring-light-primary focus:border-light-primary"
            />
          </div>

          <div
            className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
            role="tablist"
            aria-label="Product categories"
          >
            {categories.map((cat) => {
              const active =
                cat === 'All'
                  ? normalizedSelected === '' || normalizedSelected === 'all'
                  : cat.toLowerCase() === normalizedSelected;
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectCategory(cat)}
                  className={`shrink-0 min-h-[38px] px-4 rounded-full text-[12px] md:text-[13px] font-semibold whitespace-nowrap transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary ${
                    active
                      ? 'bg-accent text-on-accent'
                      : 'bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant hover:border-light-primary'
                  }`}
                >
                  {formatProductType(cat)}
                </button>
              );
            })}
          </div>
        </section>

        {error ? (
          <section className="py-12 px-4 rounded-[16px] bg-light-surface-container-lowest shadow-card text-center flex flex-col items-center gap-3">
            <p className="text-[16px] font-semibold text-light-on-surface">
              Unable to load products
            </p>
            <p className="text-[14px] text-light-on-surface-variant">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-1 px-5 min-h-[44px] rounded-full bg-light-primary text-light-on-primary text-[13px] font-semibold hover:bg-light-primary-container transition-colors"
            >
              Retry
            </button>
          </section>
        ) : loading ? (
          <section
            aria-label="Loading products"
            className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-6 items-stretch"
          >
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className="flex flex-col gap-2 animate-pulse">
                <div className="aspect-square w-full rounded-[16px] bg-light-surface-container" />
                <div className="h-4 w-3/4 rounded bg-light-surface-container" />
                <div className="h-3.5 w-1/3 rounded bg-light-surface-container" />
              </div>
            ))}
          </section>
        ) : filtered.length === 0 ? (
          <section className="py-16 text-center flex flex-col items-center gap-3">
            <p className="text-[16px] font-semibold text-light-on-surface">No products found</p>
            <p className="text-[14px] text-light-on-surface-variant">
              Try clearing your search or choosing another category.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                onSelectCategory('All');
              }}
              className="mt-1 px-5 min-h-[44px] rounded-full bg-light-primary text-light-on-primary text-[13px] font-semibold"
            >
              Show All Products
            </button>
          </section>
        ) : (
          <section aria-label="Product catalogue" className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-6 items-stretch">
            {filtered.map((product) => {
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
                  <div className="aspect-square w-full overflow-hidden bg-light-surface-container-low rounded-[16px]">
                    <SafeImage
                      src={defaultVariant.image_link}
                      alt={product.title}
                      fallbackLabel={product.title}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  </div>
                  <div className="min-w-0 flex-1 flex flex-col justify-between gap-1 pt-2.5">
                    <h2 className="truncate text-[15px] font-semibold text-light-on-surface">
                      {product.title}
                    </h2>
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
          </section>
        )}
      </div>

      <StoreFooter onNavigate={onNavigate} />
    </div>
  );
}
