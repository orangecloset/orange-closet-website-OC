import { useState, useEffect, useRef, useCallback } from "react";
import { useLocation, useNavigationType, useParams, Link } from "react-router-dom";
import { Check, ChevronDown, ChevronLeft, SlidersHorizontal } from "lucide-react";
import type { Product, ProductColor, ProductType } from "../../data/products";
import { productColorCss } from "../../data/products";
import { useCatalog, type CatalogProductPage } from "../context/CatalogContext";
import NotFoundPage from "./NotFoundPage";
import { usePageTitle } from "../hooks/usePageTitle";
import { useViewport } from "../hooks/useViewport";
import ProductCard from "../components/ProductCard";
import ImageWithFallback from "../components/ImageWithFallback";
import { ProductCardSkeleton } from "../components/ProductCardSkeleton";
import { getStoredListingPage, setStoredListingPage } from "../lib/listingPageStorage";

const SORT_OPTIONS = [
  { label: "Newest", value: "newest" },
  { label: "Price: Low to High", value: "price-asc" },
  { label: "Price: High to Low", value: "price-desc" },
  { label: "Name: A to Z", value: "name-asc" },
  { label: "Name: Z to A", value: "name-desc" },
];

const SORT_DISPLAY: Record<string, string> = {
  newest: "Newest",
  "price-asc": "Low to High",
  "price-desc": "High to Low",
  "name-asc": "A to Z",
  "name-desc": "Z to A",
};

const CATEGORY_CACHE_TTL_MS = 5 * 60 * 1000;
const CATEGORY_CACHE_STALE_MS = 30 * 1000;
const CATEGORY_CACHE_MAX_ENTRIES = 40;

type CachedCategoryPage = {
  result: CatalogProductPage;
  cachedAt: number;
};

type CachedCategory = {
  pages: Map<number, CachedCategoryPage>;
  lastAccessed: number;
};

const categoryCache = new Map<string, CachedCategory>();

type CategoryBrowseState = {
  sortBy: string;
  brand: string;
  selectedColor: string;
  availability: "all" | "available" | "sold";
  onSaleOnly: boolean;
};

const CATEGORY_BROWSE_STORAGE_KEY = "orange-category-browse-state";
const CATEGORY_BROWSE_MAX_ENTRIES = 40;

function isCategoryBrowseState(value: unknown): value is CategoryBrowseState {
  if (!value || typeof value !== "object") return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.sortBy === "string" &&
    typeof entry.brand === "string" &&
    typeof entry.selectedColor === "string" &&
    (entry.availability === "all" ||
      entry.availability === "available" ||
      entry.availability === "sold") &&
    typeof entry.onSaleOnly === "boolean"
  );
}

function loadCategoryBrowseState(): Map<string, CategoryBrowseState> {
  const states = new Map<string, CategoryBrowseState>();
  try {
    const raw = sessionStorage.getItem(CATEGORY_BROWSE_STORAGE_KEY);
    if (!raw) return states;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return states;
    for (const [pathname, state] of Object.entries(parsed)) {
      if (isCategoryBrowseState(state)) states.set(pathname, state);
    }
  } catch {
    /* ignore storage errors */
  }
  return states;
}

const categoryBrowseState = loadCategoryBrowseState();

function persistCategoryBrowseState(): void {
  try {
    sessionStorage.setItem(
      CATEGORY_BROWSE_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(categoryBrowseState))
    );
  } catch {
    /* ignore storage errors */
  }
}

function saveCategoryBrowseState(pathname: string, state: CategoryBrowseState): void {
  categoryBrowseState.delete(pathname);
  categoryBrowseState.set(pathname, state);
  while (categoryBrowseState.size > CATEGORY_BROWSE_MAX_ENTRIES) {
    const oldestKey = categoryBrowseState.keys().next().value;
    if (oldestKey === undefined) break;
    categoryBrowseState.delete(oldestKey);
  }
  persistCategoryBrowseState();
}

function getCachedCategory(key: string): CachedCategory | undefined {
  const cached = categoryCache.get(key);
  if (!cached) return undefined;
  const now = Date.now();
  for (const [page, entry] of cached.pages) {
    if (now - entry.cachedAt > CATEGORY_CACHE_TTL_MS) cached.pages.delete(page);
  }
  if (cached.pages.size === 0) {
    categoryCache.delete(key);
    return undefined;
  }
  cached.lastAccessed = now;
  return cached;
}

function cacheCategoryPage(key: string, page: number, result: CatalogProductPage): void {
  const now = Date.now();
  const cached = getCachedCategory(key) ?? { pages: new Map(), lastAccessed: now };
  if (page === 1) {
    for (const cachedPage of cached.pages.keys()) {
      if (cachedPage !== 1) cached.pages.delete(cachedPage);
    }
  }
  cached.pages.set(page, { result, cachedAt: now });
  cached.lastAccessed = now;
  categoryCache.set(key, cached);
  while (categoryCache.size > CATEGORY_CACHE_MAX_ENTRIES) {
    const oldestKey = Array.from(categoryCache.entries())
      .sort(([, a], [, b]) => a.lastAccessed - b.lastAccessed)[0]?.[0];
    if (!oldestKey) break;
    categoryCache.delete(oldestKey);
  }
}

function getCachedCategoryResults(cached: CachedCategory, upToPage = Number.POSITIVE_INFINITY) {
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
    totalItems: firstPage.totalItems,
    totalPages: firstPage.totalPages,
    facets: firstPage.facets,
    lastPage,
  };
}

export default function CategoryPage() {
  const { type, category } = useParams<{ type?: string; category?: string }>();
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  const { fetchProducts, types, loading } = useCatalog();
  const viewport = useViewport();
  const pageSize = viewport === "desktop" ? 32 : 30;
  const [initialBrowse] = useState<CategoryBrowseState | null>(() =>
    navigationType === "POP" ? (categoryBrowseState.get(pathname) ?? null) : null
  );
  const [sortBy, setSortBy] = useState(initialBrowse?.sortBy ?? "newest");
  const [sortOpen, setSortOpen] = useState(false);
  const [brand, setBrand] = useState(initialBrowse?.brand ?? "");
  const [brandOpen, setBrandOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [selectedColor, setSelectedColor] = useState<string>(initialBrowse?.selectedColor ?? "");
  const [availability, setAvailability] = useState<"all" | "available" | "sold">(
    initialBrowse?.availability ?? "all"
  );
  const [onSaleOnly, setOnSaleOnly] = useState(initialBrowse?.onSaleOnly ?? false);
  const queryKey = JSON.stringify([
    type,
    category,
    sortBy,
    brand,
    selectedColor,
    availability,
    onSaleOnly,
    pageSize,
  ]);
  const [initialSnapshot] = useState(() => {
    if (navigationType !== "POP") return null;
    const cached = getCachedCategory(queryKey);
    return cached ? getCachedCategoryResults(cached) : null;
  });
  const [initialStoredPage] = useState(() =>
    navigationType === "POP" ? getStoredListingPage(queryKey) : null
  );
  const [products, setProducts] = useState<Product[]>(() => initialSnapshot?.products ?? []);
  const [totalItems, setTotalItems] = useState(() => initialSnapshot?.totalItems ?? 0);
  const [totalPages, setTotalPages] = useState(() => initialSnapshot?.totalPages ?? 1);
  const [page, setPage] = useState(() =>
    Math.max(initialSnapshot?.lastPage ?? 1, initialStoredPage ?? 1)
  );
  const [listLoading, setListLoading] = useState(() => initialSnapshot === null);
  const [listError, setListError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [brandOptions, setBrandOptions] = useState<string[]>(
    () => initialSnapshot?.facets.brands ?? []
  );
  const [availableColors, setAvailableColors] = useState<Pick<ProductColor, "name" | "hex" | "hexes">[]>(
    () => initialSnapshot?.facets.colors ?? []
  );
  const [hasSaleItems, setHasSaleItems] = useState(() => initialSnapshot?.facets.hasSale ?? false);
  const brandRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLDivElement>(null);
  const sortRef = useRef<HTMLDivElement>(null);
  const catScrollRef = useRef<HTMLDivElement>(null);
  const [catHasMore, setCatHasMore] = useState(false);

  const checkCatScroll = useCallback(() => {
    const el = catScrollRef.current;
    if (!el) return;
    setCatHasMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    checkCatScroll();
    const el = catScrollRef.current;
    if (!el) return;
    el.addEventListener("scroll", checkCatScroll, { passive: true });
    window.addEventListener("resize", checkCatScroll);
    return () => {
      el.removeEventListener("scroll", checkCatScroll);
      window.removeEventListener("resize", checkCatScroll);
    };
  }, [checkCatScroll, type, category]);

  const cmsType = types.find((t) => t.slug === type);
  const productType = cmsType ? (type as ProductType) : undefined;

  const routeKeyRef = useRef(`${type ?? ""}\u0000${category ?? ""}`);
  const previousQueryKey = useRef(queryKey);
  const [routeVersion, setRouteVersion] = useState(0);
  const desiredRouteVersionRef = useRef(0);

  useEffect(() => {
    const nextRouteKey = `${type ?? ""}\u0000${category ?? ""}`;
    if (routeKeyRef.current === nextRouteKey) return;
    routeKeyRef.current = nextRouteKey;
    const nextRouteVersion = desiredRouteVersionRef.current + 1;
    desiredRouteVersionRef.current = nextRouteVersion;
    setRouteVersion(nextRouteVersion);

    const restored = navigationType === "POP" ? (categoryBrowseState.get(pathname) ?? null) : null;
    const nextSortBy = restored?.sortBy ?? (navigationType === "POP" ? "newest" : sortBy);
    const nextBrand = restored?.brand ?? "";
    const nextSelectedColor = restored?.selectedColor ?? "";
    const nextAvailability = restored?.availability ?? "all";
    const nextOnSaleOnly = restored?.onSaleOnly ?? false;
    const nextQueryKey = JSON.stringify([
      type,
      category,
      nextSortBy,
      nextBrand,
      nextSelectedColor,
      nextAvailability,
      nextOnSaleOnly,
      pageSize,
    ]);

    const cached = navigationType === "POP" ? getCachedCategory(nextQueryKey) : undefined;
    const snapshot = cached ? getCachedCategoryResults(cached) : null;
    const storedPage = navigationType === "POP" ? getStoredListingPage(nextQueryKey) : null;

    previousQueryKey.current = nextQueryKey;
    setSortBy(nextSortBy);
    setBrand(nextBrand);
    setSelectedColor(nextSelectedColor);
    setAvailability(nextAvailability);
    setOnSaleOnly(nextOnSaleOnly);
    setProducts(snapshot?.products ?? []);
    setTotalItems(snapshot?.totalItems ?? 0);
    setTotalPages(snapshot?.totalPages ?? 1);
    setBrandOptions(snapshot?.facets.brands ?? []);
    setAvailableColors(snapshot?.facets.colors ?? []);
    setHasSaleItems(snapshot?.facets.hasSale ?? false);
    setPage(Math.max(snapshot?.lastPage ?? 1, storedPage ?? 1));
    setListError(null);
    setListLoading(snapshot === null);
  }, [type, category, pathname, navigationType, pageSize, sortBy]);

  useEffect(() => {
    saveCategoryBrowseState(pathname, {
      sortBy,
      brand,
      selectedColor,
      availability,
      onSaleOnly,
    });
  }, [pathname, sortBy, brand, selectedColor, availability, onSaleOnly]);

  useEffect(() => {
    const close = (e: Event) => {
      const target = e.target as Node;
      if (
        filterRef.current?.contains(target) ||
        brandRef.current?.contains(target) ||
        sortRef.current?.contains(target)
      ) {
        return;
      }
      setSortOpen(false);
      setBrandOpen(false);
      setFilterOpen(false);
    };
    window.addEventListener("scroll", close, { passive: true, capture: true });
    return () => window.removeEventListener("scroll", close, { capture: true });
  }, []);

  useEffect(() => {
    if (!filterOpen && !brandOpen && !sortOpen) return;
    const getRoot = (target: Node): HTMLDivElement | undefined =>
      [filterRef.current, brandRef.current, sortRef.current].find(
        (el): el is HTMLDivElement => el !== null && el.contains(target)
      );
    const canScrollInside = (root: HTMLElement, target: Node, deltaY: number): boolean => {
      let el = target instanceof HTMLElement ? target : null;
      while (el && root.contains(el)) {
        const style = window.getComputedStyle(el);
        if (
          el.scrollHeight > el.clientHeight &&
          (style.overflowY === "auto" || style.overflowY === "scroll")
        ) {
          return deltaY < 0
            ? el.scrollTop > 0
            : el.scrollTop + el.clientHeight < el.scrollHeight - 1;
        }
        el = el.parentElement;
      }
      return false;
    };
    const handleWheel = (e: WheelEvent) => {
      const root = getRoot(e.target as Node);
      if (!root) return;
      if (canScrollInside(root, e.target as Node, e.deltaY)) return;
      e.preventDefault();
    };
    window.addEventListener("wheel", handleWheel, { passive: false });
    return () => window.removeEventListener("wheel", handleWheel);
  }, [filterOpen, brandOpen, sortOpen]);

  useEffect(() => {
    if (!brandOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (brandRef.current && !brandRef.current.contains(e.target as Node)) {
        setBrandOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setBrandOpen(false);
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [brandOpen]);

  useEffect(() => {
    if (!filterOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) {
        setFilterOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFilterOpen(false);
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [filterOpen]);

  useEffect(() => {
    if (routeVersion !== desiredRouteVersionRef.current) return;
    if (!productType || loading) return;
    if (previousQueryKey.current !== queryKey) {
      previousQueryKey.current = queryKey;
      const cached = getCachedCategory(queryKey);
      const cachedResults = cached ? getCachedCategoryResults(cached, 1) : null;
      setProducts(cachedResults?.products ?? []);
      setTotalItems(cachedResults?.totalItems ?? 0);
      setTotalPages(cachedResults?.totalPages ?? 1);
      setBrandOptions(cachedResults?.facets.brands ?? []);
      setAvailableColors(cachedResults?.facets.colors ?? []);
      setHasSaleItems(cachedResults?.facets.hasSale ?? false);
      setListError(null);
      if (page !== 1) {
        setPage(1);
        return;
      }
    }

    const cached = getCachedCategory(queryKey);
    const cachedPage = cached?.pages.get(page);
    const cachedResults = cached ? getCachedCategoryResults(cached, page) : null;
    if (cachedResults) {
      setProducts(cachedResults.products);
      setTotalItems(cachedResults.totalItems);
      setTotalPages(cachedResults.totalPages);
      setBrandOptions(cachedResults.facets.brands);
      setAvailableColors(cachedResults.facets.colors);
      setHasSaleItems(cachedResults.facets.hasSale);
    }

    const allPagesCached = cachedResults !== null && cachedResults.lastPage >= page;
    if (allPagesCached && cachedPage) {
      if (Date.now() - cachedPage.cachedAt < CATEGORY_CACHE_STALE_MS) {
        setStoredListingPage(queryKey, page);
        setListError(null);
        setListLoading(false);
        return;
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
    let cancelled = false;
    setListLoading(true);
    setListError(null);
    Promise.all(
      pagesToFetch.map((targetPage) =>
        fetchProducts(
          {
            page: targetPage,
            limit: pageSize,
            type: productType,
            category,
            brand,
            color: selectedColor,
            availability: availability === "all" ? undefined : availability === "sold" ? "soldout" : "available",
            onSale: onSaleOnly,
            stockFirst: availability !== "sold",
            sort: sortBy as "newest" | "price-asc" | "price-desc" | "name-asc" | "name-desc",
            includeFacets: targetPage === 1,
          },
          controller.signal
        )
      )
    )
      .then((results) => {
        if (cancelled || controller.signal.aborted) return;
        results.forEach((result, index) => {
          cacheCategoryPage(queryKey, pagesToFetch[index], result);
        });
        const updatedCache = getCachedCategory(queryKey);
        const snapshot = updatedCache ? getCachedCategoryResults(updatedCache, page) : null;
        if (snapshot) {
          setProducts(snapshot.products);
          setTotalItems(snapshot.totalItems);
          setTotalPages(snapshot.totalPages);
          setBrandOptions(snapshot.facets.brands);
          setAvailableColors(snapshot.facets.colors);
          setHasSaleItems(snapshot.facets.hasSale);
          const actualPage = Math.max(1, Math.min(page, snapshot.lastPage));
          if (actualPage !== page) setPage(actualPage);
          setStoredListingPage(queryKey, actualPage);
        } else {
          const lastResult = results[results.length - 1];
          if (lastResult) {
            setProducts(lastResult.data);
            setTotalItems(lastResult.totalItems);
            setTotalPages(lastResult.totalPages);
            setBrandOptions(lastResult.facets.brands);
            setAvailableColors(lastResult.facets.colors);
            setHasSaleItems(lastResult.facets.hasSale);
          }
        }
      })
      .catch((error: unknown) => {
        if (cancelled || controller.signal.aborted) return;
        console.error("[catalog] failed to load category products", error);
        setListError("Couldn't load products. Please try again.");
      })
      .finally(() => {
        if (!cancelled && !controller.signal.aborted) setListLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    fetchProducts, productType, category, brand, selectedColor, availability,
    onSaleOnly, sortBy, page, loading, retryKey, queryKey,
    pageSize, routeVersion,
  ]);

  const typeLabel = cmsType?.label ?? (productType as string);

  usePageTitle(
    productType
      ? category
        ? cmsType?.categories.find((c) => c.slug === category)?.label || typeLabel
        : `All ${typeLabel}`
      : "Page Not Found"
  );

  if (!productType) {
    if (loading) return null;
    return <NotFoundPage />;
  }

  const categories = [
    { label: `All ${typeLabel}`, slug: "" },
    ...(cmsType?.categories ?? []),
  ];
  const heroImage = category
    ? (cmsType?.categories.find((c) => c.slug === category)?.heroImage ?? cmsType?.heroImage ?? "")
    : (cmsType?.heroImage ?? "");
  const title = category
    ? cmsType?.categories.find((c) => c.slug === category)?.label || category
    : `All ${typeLabel}`;
  const tagline = category
    ? cmsType?.categories.find((c) => c.slug === category)?.tagline
    : cmsType?.tagline;

  return (
    <>
      <section className="relative w-full">
        <div className="block">
          <div className="relative w-full h-[350px] sm:h-auto sm:aspect-[16/9] lg:aspect-[1920/900] bg-gray-200 overflow-hidden">
            {heroImage && (
              <ImageWithFallback
                key={heroImage}
                src={heroImage}
                alt={`${typeLabel} Collection`}
                className="absolute inset-0 w-full h-full object-cover object-center"
                priority
              />
            )}
            <div className="absolute inset-0 bg-black/10" />
            <div className="absolute inset-0 flex items-center justify-center sm:justify-start sm:pl-16">
              <div className="text-white text-center sm:text-left">
                <Link
                  to="/"
                  className="hidden sm:flex items-center gap-1 text-xs uppercase tracking-widest text-white/80 hover:text-white transition-colors mb-4"
                
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Home
                </Link>
                <h1 className="text-2xl sm:text-3xl lg:text-[2.5rem] font-normal tracking-wide mb-2 hero-title-shadow">{title}</h1>
                {tagline && (
                  <p
                    className="text-white text-[10px] uppercase tracking-widest"
                  
                  >
                    {tagline}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="px-2.5 sm:px-3.5 lg:px-10 mt-8">
        <p className="text-[10px] uppercase tracking-widest text-gray-400 mb-2">Category</p>
        <div className="relative">
          <div ref={catScrollRef} className="flex items-center gap-4 overflow-x-auto no-scrollbar pb-2 pr-8">
            {categories.map((cat) => {
              const isActive = cat.slug === "" ? !category : category === cat.slug;
              return (
                <Link
                  key={cat.slug}
                  to={cat.slug ? `/${type}/${cat.slug}` : `/${type}`}
                  state={cat.slug ? { preserveCategoryScroll: true } : undefined}
                  className={`text-xs uppercase tracking-widest font-medium whitespace-nowrap px-4 py-2 border transition-colors ${
                    isActive
                      ? "bg-black text-white border-black"
                      : "bg-white border-gray-300 hover:bg-black hover:text-white hover:border-black"
                  }`}
                >
                  {cat.label}
                </Link>
              );
            })}
          </div>
          {catHasMore && (
            <div className="absolute right-0 top-0 bottom-2 w-12 bg-gradient-to-l from-white to-transparent pointer-events-none" />
          )}
        </div>
      </section>

      <section className="px-2.5 sm:px-3.5 lg:px-10 mt-4">
        <p className="text-[10px] uppercase tracking-widest text-gray-400 mb-2">Brand</p>
        <div className="flex items-center pb-2">
          <div className="relative" ref={brandRef}>
            <button
              onClick={() => setBrandOpen(!brandOpen)}
              className="w-[160px] sm:w-[180px] lg:w-[200px] bg-white border border-gray-300 px-3 py-2 text-xs uppercase tracking-widest font-medium text-gray-900 flex items-center justify-between gap-2 hover:border-black transition-colors"
            >
              <span className="truncate">{brand || "All Brands"}</span>
              <ChevronDown className={`w-3 h-3 shrink-0 transition-transform duration-200 ${brandOpen ? "rotate-180" : ""}`} />
            </button>
            {brandOpen && (
              <div className="absolute left-0 top-full mt-1 w-full bg-white border border-gray-200 shadow-md z-40 max-h-60 overflow-y-auto overscroll-contain thin-scrollbar">
                <button
                  onClick={() => { setBrand(""); setBrandOpen(false); }}
                  className={`block w-full text-left px-4 py-2.5 text-xs uppercase tracking-widest hover:bg-gray-50 transition-colors ${brand === "" ? "text-black" : "text-gray-500"}`}
                >
                  All Brands
                </button>
                {brandOptions.map((b) => (
                  <button
                    key={b}
                    onClick={() => { setBrand(b); setBrandOpen(false); }}
                    className={`block w-full text-left px-4 py-2.5 text-xs uppercase tracking-widest hover:bg-gray-50 transition-colors ${brand === b ? "text-black" : "text-gray-500"}`}
                  >
                    {b}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="px-2.5 sm:px-3.5 lg:px-10 mt-6 mb-6">
        <div className="flex items-center justify-between border-b border-gray-200 pb-3">
          <p className="text-xs text-gray-500">{totalItems} Products</p>
          <div className="flex items-center gap-3">
            <div className="relative" ref={sortRef}>
              <button
                onClick={() => { setSortOpen(!sortOpen); setFilterOpen(false); }}
                className="text-xs uppercase tracking-widest font-medium flex items-center gap-1"
              >
                Sort by: {SORT_DISPLAY[sortBy]}
                <ChevronDown className={`w-3 h-3 transition-transform duration-200 ${sortOpen ? "rotate-180" : ""}`} />
              </button>
              {sortOpen && (
                <div className="absolute right-0 top-full mt-1 bg-white border border-gray-200 shadow-md z-40 min-w-[180px]">
                  {SORT_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      onClick={() => { setSortBy(option.value); setSortOpen(false); }}
                      className={`block w-full text-left px-4 py-2.5 text-xs hover:bg-gray-50 transition-colors ${sortBy === option.value ? "text-black" : "text-gray-500"}`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="relative" ref={filterRef}>
              <button
                onClick={() => { setFilterOpen(!filterOpen); setSortOpen(false); }}
                className={`p-1 transition-colors ${
                  selectedColor || availability !== "all" || onSaleOnly
                    ? "text-black"
                    : "text-gray-900 hover:opacity-70"
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
                {(selectedColor || availability !== "all" || onSaleOnly) && (
                  <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-black" />
                )}
              </button>
              {filterOpen && (
                <div className="absolute right-0 top-full mt-1 bg-white border border-gray-200 shadow-md z-40 w-[265px] p-4">
                  {hasSaleItems && (
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={onSaleOnly}
                      onClick={() => setOnSaleOnly((v) => !v)}
                      className={`w-full flex items-center gap-3 border px-3 py-2.5 mb-5 text-left transition-colors ${
                        onSaleOnly ? "border-black" : "border-gray-300 hover:border-black"
                      }`}
                    >
                      <span
                        className={`w-4 h-4 shrink-0 flex items-center justify-center border transition-colors ${
                          onSaleOnly
                            ? "bg-black border-black text-white"
                            : "bg-white border-gray-400"
                        }`}
                      >
                        {onSaleOnly && <Check className="w-3 h-3" strokeWidth={3} />}
                      </span>
                      <span className="text-[10px] uppercase tracking-widest font-medium text-gray-900">
                        On Sale Only
                      </span>
                    </button>
                  )}
                  <p className="text-[10px] uppercase tracking-widest text-gray-400 mb-3">Availability</p>
                  <div className="flex gap-2 mb-5">
                    {(["all", "available", "sold"] as const).map((opt) => (
                      <button
                        key={opt}
                        onClick={() => setAvailability(opt)}
                        className={`text-[10px] uppercase tracking-widest px-3 py-1.5 border transition-colors ${
                          availability === opt
                            ? "bg-black text-white border-black"
                            : "bg-white border-gray-300 hover:border-black"
                        }`}
                      >
                        {opt === "all" ? "All" : opt === "available" ? "Available" : "Sold Out"}
                      </button>
                    ))}
                  </div>
                  {availableColors.length > 0 && (
                    <>
                      <p className="text-[10px] uppercase tracking-widest text-gray-400 mb-3">Color</p>
                      <div className="max-h-[200px] overflow-y-auto overscroll-contain thin-scrollbar px-1.5 py-1.5">
                        <div className="grid grid-cols-3 gap-x-2 gap-y-3">
                          {availableColors.map((c) => {
                            const isActive = selectedColor === c.name;
                            return (
                              <button
                                key={c.name}
                                onClick={() => setSelectedColor(isActive ? "" : c.name)}
                                className="flex flex-col items-center gap-1 min-w-0"
                              >
                                <span
                                  className={`w-8 h-8 rounded-full border-2 transition-all ${
                                    isActive
                                      ? "border-black scale-110"
                                      : "border-gray-200 hover:border-gray-400"
                                  }`}
                                  style={{ background: productColorCss(c) }}
                                />
                                <span
                                  className={`max-w-full truncate text-[9px] leading-none transition-colors ${
                                    isActive ? "text-black font-medium" : "text-gray-500"
                                  }`}
                                >
                                  {c.name}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  )}
                  {(selectedColor || availability !== "all" || onSaleOnly) && (
                    <button
                      onClick={() => { setSelectedColor(""); setAvailability("all"); setOnSaleOnly(false); }}
                      className="text-[10px] uppercase tracking-widest text-gray-400 hover:text-black transition-colors mt-1"
                    >
                      Clear
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {listError && products.length === 0 ? (
        <section className="mb-16 px-2.5 sm:px-3.5 lg:px-10">
          <div className="py-16 text-center text-sm text-gray-500">
            <p>{listError}</p>
            <button
              type="button"
              onClick={() => setRetryKey((current) => current + 1)}
              className="mt-3 underline underline-offset-2 hover:text-black"
            >
              Try again
            </button>
          </div>
        </section>
      ) : products.length > 0 ? (
        <section className="mb-16 px-2.5 sm:px-3.5 lg:px-10">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} variant="full" preferColor={selectedColor} />
            ))}
          </div>
          {listError && (
            <p className="mt-4 text-center text-sm text-gray-500">
              {listError}{" "}
              <button
                type="button"
                onClick={() => setRetryKey((current) => current + 1)}
                className="underline underline-offset-2 hover:text-black"
              >
                Try again
              </button>
            </p>
          )}
          {page < totalPages && !listError && (
            <div className="flex justify-center mt-8 px-2 sm:px-4 lg:px-6">
              <button
                type="button"
                disabled={listLoading}
                onClick={() => setPage((current) => current + 1)}
                className="border border-black bg-white px-8 py-2.5 text-xs uppercase tracking-widest font-medium text-gray-900 transition-colors hover:bg-black hover:text-white"
              >
                {listLoading ? "Loading..." : "View more"}
              </button>
            </div>
          )}
        </section>
      ) : listLoading ? (
        <section className="mb-16 px-2.5 sm:px-3.5 lg:px-10">
          <div
            className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4"
            aria-label="Loading products"
          >
            {Array.from({ length: pageSize }, (_, index) => (
              <ProductCardSkeleton key={index} />
            ))}
          </div>
        </section>
      ) : (
        <section className="mb-16 px-2.5 sm:px-3.5 lg:px-10">
          <div className="text-center py-16 text-gray-500 px-2 sm:px-4 lg:px-6">
            <p className="text-sm">No products found in this category.</p>
            <Link to={`/${type}`} className="text-xs underline underline-offset-2 mt-2 inline-block hover:opacity-60">
              View all {typeLabel.toLowerCase()}
            </Link>
          </div>
        </section>
      )}
    </>
  );
}
