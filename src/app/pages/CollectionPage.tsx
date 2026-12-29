import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import type { Product } from "../../data/products";
import ProductCard from "../components/ProductCard";
import { ProductCardSkeleton } from "../components/ProductCardSkeleton";
import type { CatalogProductQuery } from "../context/CatalogContext";
import { useCatalog } from "../context/CatalogContext";
import { usePageTitle } from "../hooks/usePageTitle";
import { useViewport } from "../hooks/useViewport";

import type { ProductCardVariant } from "../components/ProductCard";

type CollectionPageProps = {
  title: string;
  query?: CatalogProductQuery;
  productIds?: string[];
  variant?: ProductCardVariant;
};

export default function CollectionPage({
  title,
  query,
  productIds,
  variant = "full",
}: CollectionPageProps) {
  usePageTitle(title);
  const navigate = useNavigate();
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
    : `${sort ?? ""}:${onSale ?? ""}:${newWithinDays ?? ""}:${pageSize}`;
  const previousCollectionKey = useRef(collectionKey);
  const [products, setProducts] = useState<Product[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (previousCollectionKey.current === collectionKey) return;
    previousCollectionKey.current = collectionKey;
    setPage(1);
    setProducts([]);
  }, [collectionKey]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    if (isCurated) {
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

    const controller = new AbortController();
    fetchProducts({ sort, onSale, newWithinDays, page, limit: pageSize }, controller.signal)
      .then((result) => {
        if (cancelled) return;
        setProducts((current) => page === 1 ? result.data : [...current, ...result.data]);
        setTotalPages(result.totalPages);
      })
      .catch((cause: unknown) => {
        if (cancelled || controller.signal.aborted) return;
        console.error("[catalog] failed to load collection", cause);
        setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [fetchProducts, fetchProductsByIds, page, isCurated, idsKey, sort, onSale, newWithinDays, pageSize, retryKey]);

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
            {page < totalPages && !isCurated && (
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
