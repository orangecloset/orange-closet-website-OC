import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import type { Product } from "../../data/products";
import ProductCard from "../components/ProductCard";
import { ProductCardSkeleton } from "../components/ProductCardSkeleton";
import type { CatalogProductPage, CatalogProductQuery } from "../context/CatalogContext";
import { useCatalog } from "../context/CatalogContext";
import { usePageTitle } from "../hooks/usePageTitle";
import { useViewport } from "../hooks/useViewport";
import { getStoredListingPage, setStoredListingPage } from "../lib/listingPageStorage";

import type { ProductCardVariant } from "../components/ProductCard";

type CollectionPageProps = {
  title: string;
  query?: CatalogProductQuery;
  productIds?: string[];
  variant?: ProductCardVariant;
};

const COLLECTION_CACHE_TTL_MS = 5 * 60 * 1000;
const COLLECTION_CACHE_STALE_MS = 30 * 1000;
const COLLECTION_CACHE_MAX_ENTRIES = 40;

type CachedCollectionPage = {
  result: CatalogProductPage;
  cachedAt: number;
};

type CachedCollection = {
  pages: Map<number, CachedCollectionPage>;
  lastAccessed: number;
};

const collectionCache = new Map<string, CachedCollection>();

function getCachedCollection(key: string): CachedCollection | undefined {
  const cached = collectionCache.get(key);
  if (!cached) return undefined;
  const now = Date.now();
  for (const [page, entry] of cached.pages) {
    if (now - entry.cachedAt > COLLECTION_CACHE_TTL_MS) cached.pages.delete(page);
  }
  if (cached.pages.size === 0) {
    collectionCache.delete(key);
    return undefined;
  }
  cached.lastAccessed = now;
  return cached;
}

function cacheCollectionPage(key: string, page: number, result: CatalogProductPage): void {
  const now = Date.now();
  const cached = getCachedCollection(key) ?? { pages: new Map(), lastAccessed: now };
  if (page === 1) {
    for (const cachedPage of cached.pages.keys()) {
      if (cachedPage !== 1) cached.pages.delete(cachedPage);
    }
  }
  cached.pages.set(page, { result, cachedAt: now });
  cached.lastAccessed = now;
  collectionCache.set(key, cached);
  while (collectionCache.size > COLLECTION_CACHE_MAX_ENTRIES) {
    const oldestKey = Array.from(collectionCache.entries())
      .sort(([, a], [, b]) => a.lastAccessed - b.lastAccessed)[0]?.[0];
    if (!oldestKey) break;
    collectionCache.delete(oldestKey);
  }
}

function getCachedCollectionResults(cached: CachedCollection, upToPage = Number.POSITIVE_INFINITY) {
  const firstPage = cached.pages.get(1)?.result;
  if (!firstPage) return null;
  const products: Product[] = [];
  let lastPage = 0;
  const maxPage = Math.min(firstPage.totalPages, upToPage);
  for (let page = 1; page <= maxPage; page += 1) {
    const result = cached.pages.get(page)?.result;
    if (!result) break;
    products.push(...result.data);
    lastPage = page;
  }
  if (lastPage === 0) return null;
  return {
    products,
    totalPages: firstPage.totalPages,
    lastPage,
  };
}

export default function CollectionPage({
  title,
  query,
  productIds,
  variant = "full",
}: CollectionPageProps) {
  usePageTitle(title);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  const viewport = useViewport();
  const { fetchProducts, fetchProductsByIds } = useCatalog();
  const pageSize = viewport === "desktop" ? 32 : 30;
  const isCurated = productIds !== undefined;
  const idsKey = (productIds ?? []).join("\u0000");
  const sort = query?.sort;
  const onSale = query?.onSale;
  const newWithinDays = query?.newWithinDays;
  const collectionKey = isCurated
    ? `ids:${idsKey}`
    : `${pathname}:${sort ?? ""}:${onSale ?? ""}:${newWithinDays ?? ""}:${pageSize}`;
  const previousCollectionKey = useRef(collectionKey);
  const [initialSnapshot] = useState(() => {
    if (isCurated || navigationType !== "POP") return null;
    const cached = getCachedCollection(collectionKey);
    return cached ? getCachedCollectionResults(cached) : null;
  });
  const [initialStoredPage] = useState(() =>
    !isCurated && navigationType === "POP" ? getStoredListingPage(collectionKey) : null
  );
  const [products, setProducts] = useState<Product[]>(() => initialSnapshot?.products ?? []);
  const [page, setPage] = useState(() =>
    Math.max(initialSnapshot?.lastPage ?? 1, initialStoredPage ?? 1)
  );
  const [totalPages, setTotalPages] = useState(() => initialSnapshot?.totalPages ?? 1);
  const [loading, setLoading] = useState(() => initialSnapshot === null);
  const [error, setError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [collectionVersion, setCollectionVersion] = useState(0);
  const desiredCollectionVersionRef = useRef(0);

  useEffect(() => {
    if (previousCollectionKey.current === collectionKey) return;
    previousCollectionKey.current = collectionKey;
    const nextCollectionVersion = desiredCollectionVersionRef.current + 1;
    desiredCollectionVersionRef.current = nextCollectionVersion;
    setCollectionVersion(nextCollectionVersion);
    setPage(1);
    setProducts([]);
    setTotalPages(1);
    setError(false);
    setLoading(true);
  }, [collectionKey]);

  useEffect(() => {
    if (collectionVersion !== desiredCollectionVersionRef.current) return;
    let cancelled = false;
    setError(false);
    if (isCurated) {
      setLoading(true);
      if (!idsKey) {
        setProducts([]);
        setLoading(false);
        return () => {
          cancelled = true;
        };
      }
      fetchProductsByIds(idsKey.split("\u0000"))
        .then((result) => {
          if (!cancelled) setProducts(result);
        })
        .catch((cause: unknown) => {
          if (cancelled) return;
          console.error("[catalog] failed to load curated collection", cause);
          setError(true);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }

    const cached = getCachedCollection(collectionKey);
    const cachedPage = cached?.pages.get(page);
    const cachedResults = cached ? getCachedCollectionResults(cached, page) : null;
    if (cachedResults) {
      setProducts(cachedResults.products);
      setTotalPages(cachedResults.totalPages);
    }

    const allPagesCached = cachedResults !== null && cachedResults.lastPage >= page;
    if (allPagesCached && cachedPage) {
      if (Date.now() - cachedPage.cachedAt < COLLECTION_CACHE_STALE_MS) {
        setStoredListingPage(collectionKey, page);
        setError(false);
        setLoading(false);
        return () => {
          cancelled = true;
        };
      }
    }

    const pagesToFetchSet = new Set<number>();
    if (cachedPage) {
      if (!allPagesCached) {
        for (let p = 1; p <= page; p += 1) {
          if (!cached?.pages.get(p)) pagesToFetchSet.add(p);
        }
      }
      pagesToFetchSet.add(page);
    } else {
      for (let p = 1; p <= page; p += 1) {
        if (!cached?.pages.get(p)) pagesToFetchSet.add(p);
      }
      if (pagesToFetchSet.size === 0) pagesToFetchSet.add(page);
    }
    const pagesToFetch = Array.from(pagesToFetchSet).sort((a, b) => a - b);

    const controller = new AbortController();
    setLoading(true);
    Promise.all(
      pagesToFetch.map((targetPage) =>
        fetchProducts(
          { sort, onSale, newWithinDays, page: targetPage, limit: pageSize },
          controller.signal
        )
      )
    )
      .then((results) => {
        if (cancelled || controller.signal.aborted) return;
        results.forEach((result, index) => {
          cacheCollectionPage(collectionKey, pagesToFetch[index], result);
        });
        const updatedCache = getCachedCollection(collectionKey);
        const snapshot = updatedCache ? getCachedCollectionResults(updatedCache, page) : null;
        if (snapshot) {
          setProducts(snapshot.products);
          setTotalPages(snapshot.totalPages);
          const actualPage = Math.max(1, Math.min(page, snapshot.lastPage));
          if (actualPage !== page) setPage(actualPage);
          setStoredListingPage(collectionKey, actualPage);
        } else {
          const lastResult = results[results.length - 1];
          if (lastResult) {
            setProducts(lastResult.data);
            setTotalPages(lastResult.totalPages);
          }
        }
      })
      .catch((cause: unknown) => {
        if (cancelled || controller.signal.aborted) return;
        console.error("[catalog] failed to load collection", cause);
        setError(true);
      })
      .finally(() => {
        if (!cancelled && !controller.signal.aborted) setLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [fetchProducts, fetchProductsByIds, page, isCurated, idsKey, sort, onSale, newWithinDays, pageSize, retryKey, collectionKey, collectionVersion]);

  return (
    <>
      <section className="border-b border-gray-100">
        <div className="px-2.5 py-5 sm:px-3.5 sm:py-6 lg:py-6 lg:pl-16 lg:pr-10">
          <button
            onClick={() => window.history.length > 1 ? navigate(-1) : navigate("/")}
            className="mb-2 flex items-center gap-1 text-xs uppercase tracking-widest text-gray-500 transition-colors hover:text-black"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Back
          </button>
          <h1 className="text-xl font-semibold tracking-wide sm:text-2xl lg:text-3xl">{title}</h1>
        </div>
      </section>

      <section className="mt-4 mb-16 px-2.5 sm:px-3.5 lg:px-10">
        {error && products.length === 0 ? (
          <div className="py-16 text-center text-sm text-gray-500">
            Couldn't load products. Please try again.
            <button
              type="button"
              onClick={() => setRetryKey((current) => current + 1)}
              className="ml-1 underline underline-offset-2 hover:text-black"
            >
              Retry
            </button>
          </div>
        ) : products.length > 0 ? (
          <>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} variant={variant} />
              ))}
            </div>
            {error && (
              <p className="mt-4 text-center text-sm text-gray-500">
                Couldn't load more products.{" "}
                <button
                  type="button"
                  onClick={() => setRetryKey((current) => current + 1)}
                  className="underline underline-offset-2 hover:text-black"
                >
                  Retry
                </button>
              </p>
            )}
            {page < totalPages && !isCurated && !error && (
              <div className="mt-8 flex justify-center">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => setPage((current) => current + 1)}
                  className="border border-black bg-white px-8 py-2.5 text-xs font-medium uppercase tracking-widest text-gray-900 transition-colors hover:bg-black hover:text-white"
                >
                  {loading ? "Loading..." : "View more"}
                </button>
              </div>
            )}
          </>
        ) : loading ? (
          <div
            className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4"
            aria-label="Loading products"
          >
            {Array.from({ length: isCurated ? productIds.length : pageSize }, (_, index) => (
              <ProductCardSkeleton key={index} />
            ))}
          </div>
        ) : (
          <div className="py-16 text-center text-sm text-gray-500">No products found.</div>
        )}
      </section>
    </>
  );
}
