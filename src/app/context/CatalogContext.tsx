/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Product, ProductColor, ProductType } from "../../data/products";
import { normalizeHomepage, seedSettings, seedAbout, normalizeAbout, TYPES_KEY } from "../../data/store-defaults";
import { getCatalogToken, clearCatalogToken } from "../lib/access";
import type {
  AboutPageConfig,
  CmsProduct,
  HomepageConfig,
  ProductTypeInfo,
  SettingsConfig,
} from "../../data/store-types";

type StorefrontProduct = Omit<CmsProduct, "type"> & { type: ProductType };

export type CatalogProductQuery = {
  page?: number;
  limit?: number;
  search?: string;
  type?: string;
  category?: string;
  brand?: string;
  color?: string;
  availability?: "available" | "soldout";
  onSale?: boolean;
  stockFirst?: boolean;
  sort?: "newest" | "price-asc" | "price-desc" | "name-asc" | "name-desc";
  newWithinDays?: number;
  ids?: string[];
  excludeId?: string;
  excludeCategory?: string;
  includeFacets?: boolean;
};

export type CatalogProductPage = {
  data: Product[];
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
  facets: {
    brands: string[];
    colors: Pick<ProductColor, "name" | "hex" | "hexes">[];
    hasSale: boolean;
  };
};

type CatalogContextValue = {
  settings: SettingsConfig;
  homepage: HomepageConfig;
  about: AboutPageConfig;
  types: ProductTypeInfo[];
  loading: boolean;
  locked: boolean;
  fetchProducts: (query?: CatalogProductQuery, signal?: AbortSignal) => Promise<CatalogProductPage>;
  fetchProductsByIds: (ids: string[]) => Promise<Product[]>;
  fetchProduct: (id: string, signal?: AbortSignal) => Promise<Product>;
};

const CatalogContext = createContext<CatalogContextValue | null>(null);

const CATALOG_CACHE_KEY = "orange-catalog-cache";

type CatalogCache = {
  settings?: SettingsConfig;
  homepage?: HomepageConfig;
  about?: AboutPageConfig;
  types?: ProductTypeInfo[];
};

function readCatalogCache(): CatalogCache {
  try {
    const raw = localStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as CatalogCache & { products?: unknown };
    delete parsed.products;
    return parsed;
  } catch {
    return {};
  }
}

function writeCatalogCache(patch: CatalogCache): void {
  try {
    const current = readCatalogCache();
    localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify({ ...current, ...patch }));
  } catch {
    /* ignore */
  }
}

function normalizeProduct(product: StorefrontProduct, newArrivalDays: number): Product {
  const stock = product.stock ?? product.colors.reduce(
    (sum, color) => sum + (color.sizes ?? []).reduce((sizeSum, size) => sizeSum + size.stock, 0),
    0
  );
  const cutoff = Date.now() - newArrivalDays * 24 * 60 * 60 * 1000;
  return {
    ...product,
    isNew: new Date(product.createdAt).getTime() > cutoff,
    inStock: product.inStock ?? stock > 0,
    stock,
  };
}

export function CatalogProvider({ children }: { children: ReactNode }) {
  const cached = readCatalogCache();
  const [settings, setSettings] = useState<SettingsConfig>(() => ({
    ...seedSettings(),
    ...(cached.settings ?? {}),
  }));
  const [homepage, setHomepage] = useState<HomepageConfig>(() =>
    normalizeHomepage(cached.homepage)
  );
  const [about, setAbout] = useState<AboutPageConfig>(() =>
    normalizeAbout({ ...seedAbout(), ...(cached.about ?? {}) })
  );
  const [types, setTypes] = useState<ProductTypeInfo[]>(() =>
    cached.types && cached.types.length > 0 ? cached.types : []
  );
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(() => !getCatalogToken());

  const handleUnauthorized = useCallback(() => {
    clearCatalogToken();
    setLocked(true);
    localStorage.removeItem(CATALOG_CACHE_KEY);
  }, []);

  const fetchProducts = useCallback(
    async (query: CatalogProductQuery = {}, signal?: AbortSignal): Promise<CatalogProductPage> => {
      const token = getCatalogToken();
      const params = new URLSearchParams({
        page: String(query.page ?? 1),
        limit: String(query.limit ?? 30),
        status: "active",
      });
      if (query.search?.trim()) params.set("search", query.search.trim());
      if (query.type) params.set("type", query.type);
      if (query.category) params.set("category", query.category);
      if (query.brand) params.set("brand", query.brand);
      if (query.color) params.set("color", query.color);
      if (query.availability) params.set("availability", query.availability);
      if (query.onSale) params.set("onSale", "1");
      if (query.stockFirst) params.set("stockFirst", "1");
      if (query.sort) params.set("sort", query.sort);
      if (query.newWithinDays) params.set("newWithinDays", String(query.newWithinDays));
      if (query.ids?.length) params.set("ids", query.ids.join(","));
      if (query.excludeId) params.set("excludeId", query.excludeId);
      if (query.excludeCategory) params.set("excludeCategory", query.excludeCategory);
      if (query.includeFacets) params.set("includeFacets", "1");
      const response = await fetch(`/api/products?${params}`, {
        headers: token ? { "X-Catalog-Token": token } : {},
        signal,
      });
      if (response.status === 401) {
        handleUnauthorized();
        throw new Error("Catalog access has expired. Please reopen your catalog link.");
      }
      if (!response.ok) throw new Error(`Catalog request failed (${response.status}).`);
      const result = await response.json() as Omit<CatalogProductPage, "data"> & {
        data: StorefrontProduct[];
        facets?: {
          brands?: string[];
          colors?: Pick<ProductColor, "name" | "hex" | "hexes">[];
          hasSale?: boolean;
        };
      };
      return {
        ...result,
        data: result.data.map((product) => normalizeProduct(product, settings.newArrivalDays ?? 30)),
        facets: {
          brands: result.facets?.brands ?? [],
          colors: result.facets?.colors ?? [],
          hasSale: result.facets?.hasSale ?? false,
        },
      };
    },
    [handleUnauthorized, settings.newArrivalDays]
  );

  const fetchProductsByIds = useCallback(
    async (ids: string[]): Promise<Product[]> => {
      const products: Product[] = [];
      for (let index = 0; index < ids.length; index += 30) {
        const page = await fetchProducts({
          ids: ids.slice(index, index + 30),
          limit: 30,
        });
        const byId = new Map(page.data.map((product) => [product.id, product]));
        products.push(
          ...ids.slice(index, index + 30)
            .map((id) => byId.get(id))
            .filter((product): product is Product => Boolean(product))
        );
      }
      return products;
    },
    [fetchProducts]
  );

  const fetchProduct = useCallback(
    async (id: string, signal?: AbortSignal): Promise<Product> => {
      const token = getCatalogToken();
      const response = await fetch(`/api/products/${encodeURIComponent(id)}`, {
        headers: token ? { "X-Catalog-Token": token } : {},
        signal,
      });
      if (response.status === 401) {
        handleUnauthorized();
        throw new Error("Catalog access has expired. Please reopen your catalog link.");
      }
      if (!response.ok) throw new Error(`Product request failed (${response.status}).`);
      return normalizeProduct(
        await response.json() as StorefrontProduct,
        settings.newArrivalDays ?? 30
      );
    },
    [handleUnauthorized, settings.newArrivalDays]
  );

  useEffect(() => {
    if (locked) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const token = getCatalogToken();
    const accessHeaders: Record<string, string> = token ? { "X-Catalog-Token": token } : {};
    fetch("/api/settings", { headers: accessHeaders })
      .then((response) => {
        if (response.status === 401) throw new Error("unauthorized");
        if (!response.ok) throw new Error(`settings ${response.status}`);
        return response.json();
      })
      .then((all: Record<string, unknown>) => {
        if (cancelled) return;
        const s = all["orange-cms-settings"];
        const h = all["orange-cms-homepage"];
        const a = all["orange-cms-about"];
        const t = all[TYPES_KEY];
        if (s && typeof s === "object") setSettings({ ...seedSettings(), ...(s as SettingsConfig) });
        if (h && typeof h === "object") setHomepage(normalizeHomepage(h));
        if (a && typeof a === "object") setAbout(normalizeAbout(a));
        if (Array.isArray(t) && t.length > 0) setTypes(t as ProductTypeInfo[]);
        writeCatalogCache({
          ...(s && typeof s === "object" ? { settings: s as SettingsConfig } : {}),
          ...(h && typeof h === "object" ? { homepage: h as HomepageConfig } : {}),
          ...(a && typeof a === "object" ? { about: normalizeAbout(a) } : {}),
          ...(Array.isArray(t) && t.length > 0 ? { types: t as ProductTypeInfo[] } : {}),
        });
      })
      .catch((error) => {
        if (cancelled) return;
        if ((error as Error).message === "unauthorized") handleUnauthorized();
        else console.error("[catalog] failed to load settings", error);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [locked, handleUnauthorized]);

  const value = useMemo<CatalogContextValue>(
    () => ({
      settings,
      homepage,
      about,
      types,
      loading,
      locked,
      fetchProducts,
      fetchProductsByIds,
      fetchProduct,
    }),
    [settings, homepage, about, types, loading, locked, fetchProducts, fetchProductsByIds, fetchProduct]
  );

  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}

export function useCatalog(): CatalogContextValue {
  const ctx = useContext(CatalogContext);
  if (!ctx) throw new Error("useCatalog must be used within CatalogProvider");
  return ctx;
}
