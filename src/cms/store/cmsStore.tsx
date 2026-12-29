import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ProductColor, ProductColorSize } from "../../data/products";
import { randomString } from "../lib/utils";
import { api, type SaleInput, type StockAdjustmentInput } from "../lib/api";
import { invalidateInventory, invalidateProducts } from "../lib/queries";
import {
  ABOUT_KEY,
  HOMEPAGE_KEY,
  SETTINGS_KEY,
  TYPES_KEY,
  applyBranding,
  normalizeAbout,
  normalizeHomepage,
  seedAbout,
  seedHomepage,
  seedSettings,
} from "../../data/store-defaults";
import { LINK_KEY, createCatalogLinkValue, loadLinks } from "./links";
import type {
  AboutPageConfig,
  CmsColorInput,
  CmsProduct,
  CmsProductInput,
  CatalogLink,
  HomepageConfig,
  ProductStatus,
  ProductTypeInfo,
  RecentSale,
  SettingsConfig,
} from "../../data/store-types";
import { CmsContext } from "./cmsContext";
import { getCmsSession, isAdminOrAbove } from "./auth";

function cleanImages(images: unknown): string[] {
  return Array.isArray(images)
    ? images
        .filter((img): img is string => typeof img === "string")
        .map((img) => img.trim())
        .filter(Boolean)
    : [];
}

function cleanSizeList(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const out: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (
      trimmed &&
      !out.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())
    ) {
      out.push(trimmed);
    }
  }
  return out;
}

function addUniqueSize(target: string[], size: string) {
  if (!target.some((existing) => existing.toLowerCase() === size.toLowerCase())) {
    target.push(size);
  }
}

function buildVariantSizes(
  c: CmsColorInput,
  sizeList: string[],
  stocks: Record<string, number>
): ProductColorSize[] {
  const sizeImages = c.imagesBySize ?? {};
  const sizes = cleanSizeList(sizeList);
  if (sizes.length > 0) {
    return sizes.map((s) => {
      const images = cleanImages(sizeImages[s]);
      return {
        size: s,
        stock: Math.max(0, Math.floor(stocks[s] ?? 0)),
        ...(images.length > 0 ? { images } : {}),
      };
    });
  }
  const images = cleanImages(sizeImages["One Size"]);
  return [
    {
      size: "One Size",
      stock: Math.max(0, Math.floor(stocks["One Size"] ?? 0)),
      ...(images.length > 0 ? { images } : {}),
    },
  ];
}

function preserveVariantSizes(
  c: CmsColorInput,
  sizeList: string[],
  existingSizes: ProductColorSize[] | undefined
): ProductColorSize[] {
  const sizes = cleanSizeList(sizeList);
  const previous = new Map((existingSizes ?? []).map((vs) => [vs.size, vs]));
  const sizeImages = c.imagesBySize;
  if (sizes.length > 0) {
    return sizes.map((s) => {
      const prev = previous.get(s);
      const images =
        sizeImages && s in sizeImages
          ? cleanImages(sizeImages[s])
          : cleanImages(prev?.images);
      return {
        size: s,
        stock: Math.max(0, Math.floor(prev?.stock ?? 0)),
        ...(images.length > 0 ? { images } : {}),
      };
    });
  }
  const prev = previous.get("One Size");
  const images =
    sizeImages && "One Size" in sizeImages
      ? cleanImages(sizeImages["One Size"])
      : cleanImages(prev?.images);
  return [
    {
      size: "One Size",
      stock: Math.max(0, Math.floor(prev?.stock ?? 0)),
      ...(images.length > 0 ? { images } : {}),
    },
  ];
}

function colorBase(c: CmsColorInput) {
  return {
    name: c.name,
    hex: c.hex,
    ...(c.hexes?.length ? { hexes: c.hexes.slice(0, 3) } : {}),
    images: c.images,
  };
}

export function CmsProvider({ children }: { children: ReactNode }) {
  const [links, setLinks] = useState<CatalogLink[]>(() => loadLinks());
  const [homepage, setHomepage] = useState<HomepageConfig>(() => seedHomepage());
  const [types, setTypes] = useState<ProductTypeInfo[]>([]);
  const [settings, setSettings] = useState<SettingsConfig>(() => seedSettings());
  const [about, setAbout] = useState<AboutPageConfig>(() => seedAbout());
  const [recentSales, setRecentSales] = useState<RecentSale[]>([]);

  useEffect(() => {
    let cancelled = false;
    api
      .listSales()
      .then((sales) => {
        if (!cancelled) setRecentSales(sales);
      })
      .catch((err) => console.error("[cms] failed to load sales", err));
    if (isAdminOrAbove(getCmsSession()?.role)) {
      api
        .listLinks()
        .then((ls) => {
          if (!cancelled) {
            setLinks((prev) =>
              ls.map((server) => {
                const local = prev.find((l) => l.uid === server.uid);
                return { ...server, pin: server.pin ?? local?.pin };
              })
            );
          }
        })
        .catch((err) => console.error("[cms] failed to load catalog links", err));
    }
    api
      .loadSettings()
      .then((all) => {
        if (cancelled) return;
        const storedSettings = all[SETTINGS_KEY];
        if (storedSettings && typeof storedSettings === "object") {
          setSettings({ ...seedSettings(), ...(storedSettings as SettingsConfig) });
        }
        const storedHomepage = all[HOMEPAGE_KEY];
        if (storedHomepage && typeof storedHomepage === "object") {
          setHomepage(normalizeHomepage(storedHomepage));
        }
        const storedTypes = all[TYPES_KEY];
        if (Array.isArray(storedTypes)) {
          setTypes(storedTypes as ProductTypeInfo[]);
        }
        const storedAbout = all[ABOUT_KEY];
        if (storedAbout && typeof storedAbout === "object") {
          setAbout(normalizeAbout(storedAbout));
        }
        savedSnapshotRef.current = {
          [SETTINGS_KEY]: storedSettings && typeof storedSettings === "object" ? { ...seedSettings(), ...(storedSettings as SettingsConfig) } : undefined,
          [HOMEPAGE_KEY]: storedHomepage && typeof storedHomepage === "object" ? normalizeHomepage(storedHomepage) : undefined,
          [TYPES_KEY]: Array.isArray(storedTypes) ? storedTypes : undefined,
          [ABOUT_KEY]: storedAbout && typeof storedAbout === "object" ? normalizeAbout(storedAbout) : undefined,
        };
      })
      .catch((err) => console.error("[cms] failed to load settings", err));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(LINK_KEY, JSON.stringify(links));
    } catch {
      /* ignore storage errors */
    }
  }, [links]);

  const latestValuesRef = useRef<Record<string, unknown>>({});
  const dirtyKeysRef = useRef<Set<string>>(new Set());
  const [configDirty, setConfigDirty] = useState<string[]>([]);
  const savedSnapshotRef = useRef<Record<string, unknown>>({});

  const markDirty = useCallback((key: string) => {
    if (dirtyKeysRef.current.has(key)) return;
    dirtyKeysRef.current.add(key);
    setConfigDirty([...dirtyKeysRef.current]);
  }, []);

  const clearDirty = useCallback((key: string) => {
    if (!dirtyKeysRef.current.has(key)) return;
    dirtyKeysRef.current.delete(key);
    setConfigDirty([...dirtyKeysRef.current]);
  }, []);

  useEffect(() => {
    latestValuesRef.current[SETTINGS_KEY] = settings;
  }, [settings]);
  useEffect(() => {
    latestValuesRef.current[HOMEPAGE_KEY] = homepage;
  }, [homepage]);
  useEffect(() => {
    latestValuesRef.current[TYPES_KEY] = types;
  }, [types]);
  useEffect(() => {
    latestValuesRef.current[ABOUT_KEY] = about;
  }, [about]);

  useEffect(() => {
    const keys: [string, unknown][] = [
      [SETTINGS_KEY, settings],
      [HOMEPAGE_KEY, homepage],
      [TYPES_KEY, types],
      [ABOUT_KEY, about],
    ];
    for (const [key, current] of keys) {
      const saved = savedSnapshotRef.current[key];
      if (saved !== undefined && JSON.stringify(current) === JSON.stringify(saved)) {
        clearDirty(key);
      }
    }
  }, [settings, homepage, types, about, clearDirty]);

  const flushSaves = useCallback(async () => {
    const targets = [...dirtyKeysRef.current];
    await Promise.all(
      targets.map(async (key) => {
        const value = latestValuesRef.current[key];
        if (value === undefined) {
          clearDirty(key);
          return;
        }
        try {
          await api.saveSetting(key, value);
          savedSnapshotRef.current[key] = value;
          clearDirty(key);
        } catch (err) {
          console.error(`[cms] failed to save ${key}`, err);
          throw err;
        }
      })
    );
  }, [clearDirty]);

  useEffect(() => {
    applyBranding(settings);
  }, [settings]);

  const addProduct = useCallback((input: CmsProductInput) => {
    const now = new Date().toISOString();
    const colorInputs =
      input.colors && input.colors.length > 0
        ? input.colors
        : [
            {
              name: "Default",
              hex: "#e5e7eb",
              images: [],
            },
          ];
    const fallbackSizes = cleanSizeList(input.sizes ?? []);
    const colorSizeLists = colorInputs.map((c) =>
      c.sizes !== undefined ? cleanSizeList(c.sizes) : fallbackSizes
    );
    const colors: ProductColor[] = colorInputs.map((c, index) => {
      const stocks = c.stockBySize ?? {};
      return {
        ...colorBase(c),
        sizes: buildVariantSizes(c, colorSizeLists[index], stocks),
      };
    });
    const productSizes: string[] = [];
    colorSizeLists.forEach((list) =>
      list.forEach((size) => addUniqueSize(productSizes, size))
    );
    const totalStock = colors.reduce(
      (sum, c) => sum + c.sizes.reduce((s, vs) => s + vs.stock, 0),
      0
    );
    const status: ProductStatus = input.status ?? (totalStock > 0 ? "active" : "draft");
    const product: CmsProduct = {
      id: randomString(8),
      name: input.name,
      brand: input.brand ?? "Store",
      itemCode: input.itemCode?.trim() || undefined,
      type: input.type,
      category: input.category,
      categoryLabel: input.categoryLabel,
      price: input.price,
      compareAtPrice: input.compareAtPrice ?? undefined,
      colors,
      sizes: productSizes,
      sections: input.sections ?? [],
      sectionsOpen: input.sectionsOpen ?? false,
      status,
      createdAt: now,
      updatedAt: now,
    };
    return api
      .createProduct(product)
      .then(() => {
        invalidateProducts();
        invalidateInventory();
        return product;
      })
      .catch((err) => {
        console.error("[cms] failed to create product", err);
        throw err;
      });
  }, []);

  const updateProduct = useCallback(
    async (id: string, input: Partial<CmsProductInput>) => {
      const current = await api.getProduct(id);
      const now = new Date().toISOString();
      const patch: Record<string, unknown> = { updatedAt: now };
      if (input.name !== undefined) patch.name = input.name;
      if (input.brand !== undefined) patch.brand = input.brand;
      if (input.itemCode !== undefined) patch.itemCode = input.itemCode.trim();
      if (input.type !== undefined) patch.type = input.type;
      if (input.category !== undefined) patch.category = input.category;
      if (input.categoryLabel !== undefined) patch.categoryLabel = input.categoryLabel;
      if (input.price !== undefined) patch.price = input.price;
      if (input.compareAtPrice !== undefined) patch.compareAtPrice = input.compareAtPrice ?? null;
      if (input.sections !== undefined) patch.sections = input.sections;
      if (input.sectionsOpen !== undefined) patch.sectionsOpen = input.sectionsOpen;
      const sizeList = cleanSizeList(input.sizes ?? current.sizes);
      const hasSizes = sizeList.length > 0;
      if (input.sizes !== undefined) patch.sizes = sizeList;
      if (input.colors !== undefined) {
        const derivedSizes: string[] = [];
        const nextColors: ProductColor[] = input.colors.map((c) => {
          const existing = current.colors.find((pc) => pc.name === c.name);
          const stocks = c.stockBySize;
          if (stocks) {
            const targetSizes =
              c.sizes !== undefined ? cleanSizeList(c.sizes) : sizeList;
            targetSizes.forEach((size) => addUniqueSize(derivedSizes, size));
            return {
              ...colorBase(c),
              sizes: buildVariantSizes(c, targetSizes, stocks),
            };
          }
          if (c.sizes !== undefined) {
            const targetSizes = cleanSizeList(c.sizes);
            targetSizes.forEach((size) => addUniqueSize(derivedSizes, size));
            return {
              ...colorBase(c),
              sizes: preserveVariantSizes(c, targetSizes, existing?.sizes),
            };
          }
          if (existing) {
            const existingSizes = existing.sizes ?? [];
            const implicitOneSize =
              existingSizes.length === 1 && existingSizes[0].size === "One Size";
            if (!implicitOneSize) {
              existingSizes.forEach((vs) => addUniqueSize(derivedSizes, vs.size));
            }
            return {
              ...colorBase(c),
              sizes: existingSizes,
            };
          }
          sizeList.forEach((size) => addUniqueSize(derivedSizes, size));
          return {
            ...colorBase(c),
            sizes: buildVariantSizes(c, sizeList, {}),
          };
        });
        patch.colors = nextColors;
        if (input.sizes === undefined) patch.sizes = derivedSizes;
      } else if (input.sizes !== undefined) {
        patch.colors = current.colors.map((c) => {
          const existingSizes = new Map((c.sizes ?? []).map((vs) => [vs.size, vs]));
          if (hasSizes) {
            return {
              ...c,
              sizes: sizeList.map((s) => {
                const prev = existingSizes.get(s);
                const images = cleanImages(prev?.images);
                return {
                  size: s,
                  stock: Math.max(0, Math.floor(prev?.stock ?? 0)),
                  ...(images.length > 0 ? { images } : {}),
                };
              }),
            };
          }
          const total = (c.sizes ?? []).reduce((sum, vs) => sum + vs.stock, 0);
          const images = cleanImages(existingSizes.get("One Size")?.images);
          return {
            ...c,
            sizes: [{ size: "One Size", stock: total, ...(images.length > 0 ? { images } : {}) }],
          };
        });
      }
      if (input.status !== undefined) patch.status = input.status;
      const updated = { ...current, ...patch } as CmsProduct;
      await api.updateProduct(id, updated);
      invalidateProducts();
      invalidateInventory();
    },
    []
  );

  const adjustStock = useCallback(
    async (id: string, input: StockAdjustmentInput) => {
      const result = await api.adjustStock(id, input);
      invalidateProducts();
      invalidateInventory();
      return result.product;
    },
    []
  );

  const deleteProduct = useCallback((id: string) => {
    return api.deleteProduct(id).then(
      () => {
        invalidateProducts();
        invalidateInventory();
      },
      (err) => {
        console.error("[cms] failed to delete product", err);
        throw err;
      }
    );
  }, []);

  const bulkDeleteProducts = useCallback(async (ids: string[]) => {
    try {
      await api.bulkDeleteProducts(ids);
      invalidateProducts();
      invalidateInventory();
    } catch (err) {
      console.error("[cms] failed to bulk delete products", err);
      throw err;
    }
  }, []);

  const restoreProduct = useCallback(async (id: string) => {
    try {
      await api.restoreProduct(id);
      invalidateProducts();
      invalidateInventory();
    } catch (err) {
      console.error("[cms] failed to restore product", err);
      throw err;
    }
  }, []);

  const bulkRestoreProducts = useCallback(async (ids: string[]) => {
    try {
      await api.bulkRestoreProducts(ids);
      invalidateProducts();
      invalidateInventory();
    } catch (err) {
      console.error("[cms] failed to bulk restore products", err);
      throw err;
    }
  }, []);

  const recordSale = useCallback(async (sale: SaleInput): Promise<RecentSale> => {
    const created = await api.recordSale(sale);
    setRecentSales((prev) => [created, ...prev]);
    invalidateProducts();
    invalidateInventory();
    return created;
  }, []);

  const recordBulkSale = useCallback(async (sales: SaleInput[]): Promise<RecentSale[]> => {
    const result = await api.recordBulkSales(sales);
    setRecentSales((prev) => [...result.data, ...prev]);
    invalidateProducts();
    invalidateInventory();
    return result.data;
  }, []);

  const bulkUpdateStatus = useCallback(
    async (ids: string[], status: ProductStatus) => {
      await Promise.all(
        ids.map((id) =>
          api.patchProduct(id, { status }).then(
            () => invalidateProducts(),
            (err) => {
              console.error("[cms] failed to update product", err);
              throw err;
            }
          )
        )
      );
    },
    []
  );

  const createCatalogLink = useCallback(() => {
    const link = createCatalogLinkValue();
    setLinks((prev) => [link, ...prev]);
    api
      .createCatalogLink(link)
      .catch((err) => console.error("[cms] failed to create catalog link", err));
  }, []);

  const revokeCatalogLink = useCallback((uid: string) => {
    setLinks((prev) =>
      prev.map((l) => (l.uid === uid ? { ...l, active: false } : l))
    );
    api
      .setCatalogLinkActive(uid, false)
      .catch((err) => console.error("[cms] failed to revoke catalog link", err));
  }, []);

  const deleteCatalogLink = useCallback((uid: string) => {
    setLinks((prev) => prev.filter((l) => l.uid !== uid));
    api
      .deleteCatalogLink(uid)
      .catch((err) => console.error("[cms] failed to delete catalog link", err));
  }, []);

  const updateHomepage = useCallback((patch: Partial<HomepageConfig>) => {
    setHomepage((prev) => {
      const next = { ...prev, ...patch };
      latestValuesRef.current[HOMEPAGE_KEY] = next;
      return next;
    });
    markDirty(HOMEPAGE_KEY);
  }, [markDirty]);

  const addType = useCallback((input: Omit<ProductTypeInfo, "builtin">) => {
    const next = [
      ...types,
      { ...input, builtin: false, categories: [...input.categories] },
    ];
    latestValuesRef.current[TYPES_KEY] = next;
    setTypes(next);
    markDirty(TYPES_KEY);
  }, [markDirty, types]);

  const updateType = useCallback((slug: string, patch: Partial<ProductTypeInfo>) => {
    const next = types.map((t) =>
      t.slug === slug
        ? {
            ...t,
            ...patch,
            categories: patch.categories ? [...patch.categories] : t.categories,
          }
        : t
    );
    latestValuesRef.current[TYPES_KEY] = next;
    setTypes(next);
    markDirty(TYPES_KEY);
  }, [markDirty, types]);

  const reorderTypes = useCallback((next: ProductTypeInfo[]) => {
    latestValuesRef.current[TYPES_KEY] = next;
    setTypes(next);
    markDirty(TYPES_KEY);
  }, [markDirty]);

  const deleteType = useCallback(
    async (slug: string) => {
      const next = types.filter((t) => t.slug !== slug);
      await api.saveSetting(TYPES_KEY, next);
      latestValuesRef.current[TYPES_KEY] = next;
      setTypes(next);
      invalidateProducts();
      invalidateInventory();
    },
    [types]
  );

  const updateSettings = useCallback((patch: Partial<SettingsConfig>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      latestValuesRef.current[SETTINGS_KEY] = next;
      return next;
    });
    markDirty(SETTINGS_KEY);
  }, [markDirty]);

  const updateAbout = useCallback((patch: Partial<AboutPageConfig>) => {
    setAbout((prev) => {
      const next = { ...prev, ...patch };
      latestValuesRef.current[ABOUT_KEY] = next;
      return next;
    });
    markDirty(ABOUT_KEY);
  }, [markDirty]);

  const value = useMemo(
    () => ({
      recentSales,
      links,
      homepage,
      types,
      settings,
      about,
      configDirty,
      updateHomepage,
      updateAbout,
      addType,
      updateType,
      reorderTypes,
      deleteType,
      updateSettings,
      flushSaves,
      addProduct,
      updateProduct,
      adjustStock,
      deleteProduct,
      restoreProduct,
      recordSale,
      recordBulkSale,
      bulkDeleteProducts,
      bulkRestoreProducts,
      bulkUpdateStatus,
      createCatalogLink,
      revokeCatalogLink,
      deleteCatalogLink,
    }),
    [
      recentSales,
      links,
      homepage,
      types,
      settings,
      about,
      configDirty,
      updateHomepage,
      updateAbout,
      addType,
      updateType,
      reorderTypes,
      deleteType,
      updateSettings,
      flushSaves,
      addProduct,
      updateProduct,
      adjustStock,
      deleteProduct,
      restoreProduct,
      recordSale,
      recordBulkSale,
      bulkDeleteProducts,
      bulkRestoreProducts,
      bulkUpdateStatus,
      createCatalogLink,
      revokeCatalogLink,
      deleteCatalogLink,
    ]
  );

  return <CmsContext.Provider value={value}>{children}</CmsContext.Provider>;
}
