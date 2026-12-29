import { authHeaders, logout } from "../store/auth";
import type { CatalogLink, CmsProduct, RecentSale } from "../../data/store-types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    if (res.status === 401) {
      logout();
      window.location.replace("/cms-admin");
      throw new Error("Your session has ended. Please sign in again.");
    }
    const body = await res.text().catch(() => "");
    throw new Error(`API ${res.status}: ${body || res.statusText}`);
  }
  return res.json() as Promise<T>;
}

export function apiErrorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const body = err.message.replace(/^API \d+:\s*/, "");
  let parsed: { error?: unknown } | null = null;
  try {
    parsed = JSON.parse(body) as { error?: unknown };
  } catch {
    parsed = null;
  }
  if (typeof parsed?.error === "string" && parsed.error.trim()) {
    return parsed.error;
  }
  return body.trim() || fallback;
}

export type SaleInput = {
  id: string;
  productId: string;
  productName: string;
  productImage?: string;
  colorName: string;
  size: string;
  quantity: number;
  price: string;
  soldAt?: string;
  soldBy?: string;
  paymentMethod?: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  itemCode?: string;
};

export type SettingsMap = Record<string, unknown>;

export type PagedProducts = {
  data: CmsProduct[];
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
};

export type CategoryProductCounts = {
  byType: Record<string, number>;
  bySubcategory: Record<string, Record<string, number>>;
};

export type ProductStats = {
  total: number;
  active: number;
  draft: number;
  soldOut: number;
  addedThisWeek: number;
  soldOutProducts: CmsProduct[];
};

export type SalesDailyPoint = {
  date: string;
  revenue: number;
  units: number;
  count: number;
};

export type SalesStats = {
  days: SalesDailyPoint[];
  totals: { revenue: number; units: number; count: number };
};

export type PagedSales = {
  data: RecentSale[];
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
};

export type InquiryItem = {
  productId: string;
  productName: string;
  colorName: string;
  size: string;
  quantity: number;
  price: string;
};

export type Inquiry = {
  ref: string;
  expiresAt: string;
  items: InquiryItem[];
};

export type StockMovement = {
  id: string;
  productId: string;
  productName: string;
  colorName: string;
  size: string;
  prevStock: number;
  newStock: number;
  kind: "sale" | "edit" | "create" | "return" | "delete" | "restore";
  reason: string | null;
  changedBy: string | null;
  ref: string | null;
  createdAt: string;
};

export type PagedStockMovements = {
  data: StockMovement[];
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
};

export type ProductActivityChange = {
  field: string;
  label: string;
  kind: "updated" | "image_added" | "image_replaced" | "image_removed";
  location?: string;
  oldValue: unknown;
  newValue: unknown;
};

export type ProductActivity = {
  id: string;
  productId: string;
  productName: string;
  action: "created" | "updated" | "deleted" | "restored";
  summary: string;
  changes: ProductActivityChange[];
  actorId: string;
  actorName: string;
  createdAt: string;
};

export type PagedProductActivities = {
  data: ProductActivity[];
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
};

export type StockAdjustmentChange = {
  colorName: string;
  size: string;
  newStock: number;
};

export type StockAdjustmentInput = {
  reason: string;
  changes: StockAdjustmentChange[];
};

export type InventoryStats = {
  totalUnits: number;
  productsWithStock: number;
  soldOut: number;
  totalValue: number;
};

export const api = {
  getProduct: (id: string) => request<CmsProduct>(`/api/products/${id}`),

  renameCategory: (oldSlug: string, newSlug: string) =>
    request<{ ok: true; updatedCount: number }>("/api/products/rename-category", {
      method: "PATCH",
      body: JSON.stringify({ oldSlug, newSlug }),
    }),

  renameSubCategory: (
    type: string,
    oldSlug: string,
    newSlug: string,
    newLabel: string
  ) =>
    request<{ ok: true; updatedCount: number }>("/api/products/rename-sub-category", {
      method: "PATCH",
      body: JSON.stringify({ type, oldSlug, newSlug, newLabel }),
    }),

  getProductsByIds: (ids: string[]) =>
    request<PagedProducts>(
      `/api/products?ids=${encodeURIComponent(ids.join(","))}&limit=${Math.max(1, ids.length)}`
    ),

  getProductStats: () => request<ProductStats>("/api/products?stats=1"),

  getCategoryProductCounts: () =>
    request<CategoryProductCounts>("/api/products/category-counts"),

  patchProduct: (id: string, patch: Record<string, unknown>) =>
    request<{ ok: true }>(`/api/products/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  reassignProductsByCategory: (input: {
    sourceType: string;
    sourceCategory?: string;
    targetType: string;
    targetCategory: string;
    targetCategoryLabel: string;
  }) =>
    request<{ ok: true; updatedCount: number }>("/api/products/reassign-category", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  listProductsPaged: (params: {
    page: number;
    search?: string;
    type?: string;
    category?: string;
    status?: string;
    availability?: string;
    limit?: number;
  }) => {
    const q = new URLSearchParams({
      page: String(params.page),
      limit: String(params.limit ?? 30),
    });
    if (params.search?.trim()) q.set("search", params.search.trim());
    if (params.type && params.type !== "all") q.set("type", params.type);
    if (params.category && params.category !== "all") q.set("category", params.category);
    if (params.status && params.status !== "all") q.set("status", params.status);
    if (params.availability && params.availability !== "all") {
      q.set("availability", params.availability);
    }
    return request<PagedProducts>(`/api/products?${q}`);
  },

  createProduct: (product: CmsProduct) =>
    request<{ ok: true }>("/api/products", { method: "POST", body: JSON.stringify(product) }),

  updateProduct: (id: string, product: CmsProduct) =>
    request<{ ok: true }>(`/api/products/${id}`, {
      method: "PUT",
      body: JSON.stringify(product),
    }),

  adjustStock: (id: string, input: StockAdjustmentInput) =>
    request<{ ok: true; changed: number; product: CmsProduct | null }>(
      `/api/products/${id}/stock-adjustments`,
      {
        method: "POST",
        body: JSON.stringify(input),
      }
    ),

  deleteProduct: (id: string) =>
    request<{ ok: true }>(`/api/products/${id}`, { method: "DELETE" }),

  bulkDeleteProducts: (ids: string[]) =>
    request<{ ok: true; deletedCount: number; deletedIds: string[] }>(
      "/api/products/bulk-delete",
      {
        method: "POST",
        body: JSON.stringify({ ids }),
      }
    ),

  restoreProduct: (id: string) =>
    request<{ ok: true }>(`/api/products/${id}/restore`, { method: "POST" }),

  bulkRestoreProducts: (ids: string[]) =>
    request<{ ok: true; restoredCount: number; restoredIds: string[] }>(
      "/api/products/bulk-restore",
      {
        method: "POST",
        body: JSON.stringify({ ids }),
      }
    ),

  listSales: () => request<RecentSale[]>("/api/sales?limit=50"),
  getSalesStats: (params: { from: string; to: string; tz: string }) =>
    request<SalesStats>(
      `/api/sales/stats?from=${encodeURIComponent(params.from)}&to=${encodeURIComponent(params.to)}&tz=${encodeURIComponent(params.tz)}`
    ),

  listSalesPaged: (
    page: number,
    limit = 50,
    range?: { from?: string; to?: string; search?: string; status?: string; soldBy?: string }
  ) => {
    const q = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (range?.from) q.set("from", range.from);
    if (range?.to) q.set("to", range.to);
    if (range?.search?.trim()) q.set("search", range.search.trim());
    if (range?.status && range.status !== "all") q.set("status", range.status);
    if (range?.soldBy?.trim()) q.set("soldBy", range.soldBy.trim());
    return request<PagedSales>(`/api/sales?${q}`);
  },

  recordSale: (sale: SaleInput) =>
    request<RecentSale>("/api/sales", { method: "POST", body: JSON.stringify(sale) }),

  recordBulkSales: (items: SaleInput[]) =>
    request<{ data: RecentSale[]; count: number }>("/api/sales/bulk", {
      method: "POST",
      body: JSON.stringify({ items }),
    }),

  getInquiry: (ref: string) =>
    request<Inquiry>(`/api/inquiries/${encodeURIComponent(ref.trim().toUpperCase())}`),

  getSaleByReceipt: (receiptNo: string) =>
    request<RecentSale>(`/api/sales/by-receipt/${encodeURIComponent(receiptNo)}`),

  returnSale: (id: string, input: { reason?: string; restock?: boolean }) =>
    request<RecentSale>(`/api/sales/${encodeURIComponent(id)}/return`, {
      method: "POST",
      body: JSON.stringify(input),
    }),

  listStockMovementsPaged: (params: {
    page: number;
    search?: string;
    changedBy?: string;
    kind?: string;
    limit?: number;
    from?: string;
    to?: string;
  }) => {
    const q = new URLSearchParams({
      page: String(params.page),
      limit: String(params.limit ?? 50),
    });
    if (params.search?.trim()) q.set("search", params.search.trim());
    if (params.changedBy?.trim()) q.set("changedBy", params.changedBy.trim());
    if (params.kind && params.kind !== "all") q.set("kind", params.kind);
    if (params.from) q.set("from", params.from);
    if (params.to) q.set("to", params.to);
    return request<PagedStockMovements>(`/api/stock-movements?${q}`);
  },

  listProductActivitiesPaged: (params: {
    page: number;
    search?: string;
    actor?: string;
    action?: string;
    productId?: string;
    from?: string;
    to?: string;
    limit?: number;
  }) => {
    const q = new URLSearchParams({
      page: String(params.page),
      limit: String(params.limit ?? 50),
    });
    if (params.search?.trim()) q.set("search", params.search.trim());
    if (params.actor?.trim()) q.set("actor", params.actor.trim());
    if (params.action && params.action !== "all") q.set("action", params.action);
    if (params.productId) q.set("productId", params.productId);
    if (params.from) q.set("from", params.from);
    if (params.to) q.set("to", params.to);
    return request<PagedProductActivities>(`/api/product-activities?${q}`);
  },

  getInventoryStats: () => request<InventoryStats>("/api/stock-movements/stats"),

  loadSettings: () => request<SettingsMap>("/api/settings"),

  saveSetting: (key: string, value: unknown) =>
    request<{ ok: true }>("/api/settings", {
      method: "PUT",
      body: JSON.stringify({ key, value }),
    }),

  listLinks: () => request<CatalogLink[]>("/api/catalog-links"),

  createCatalogLink: (link: CatalogLink) =>
    request<{ ok: true }>("/api/catalog-links", {
      method: "POST",
      body: JSON.stringify(link),
    }),

  setCatalogLinkActive: (uid: string, active: boolean) =>
    request<{ ok: true }>(`/api/catalog-links/${uid}`, {
      method: "PATCH",
      body: JSON.stringify({ active }),
    }),

  deleteCatalogLink: (uid: string) =>
    request<{ ok: true }>(`/api/catalog-links/${uid}`, { method: "DELETE" }),

  listUsers: () =>
    request<CmsUser[]>("/api/users"),

  getMyAccount: () =>
    request<CmsUser>("/api/account/me"),

  updateOwnProfile: (input: { name?: string; email?: string }) =>
    request<{ ok: true }>("/api/account/profile", {
      method: "PATCH",
      body: JSON.stringify(input),
    }),

  createUser: (input: { name: string; email: string; password: string; role?: "admin" | "staff" }) =>
    request<{ ok: true }>("/api/users", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  setUserRole: (id: string, role: "admin" | "staff") =>
    request<{ ok: true }>(`/api/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    }),

  setUserBlocked: (id: string, blocked: boolean) =>
    request<{ ok: true }>(`/api/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ blocked }),
    }),

  updateAccount: (id: string, input: { name?: string; email?: string; role?: "admin" | "staff" }) =>
    request<{ ok: true }>(`/api/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),

  deleteUser: (id: string) =>
    request<{ ok: true }>(`/api/users/${id}`, { method: "DELETE" }),
};

export type CmsUser = {
  id: string;
  email: string;
  name: string;
  role: string;
  blocked?: boolean;
  createdAt: string;
};
