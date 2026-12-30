import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronDown, ChevronLeft, ChevronRight, Plus, RotateCcw, Trash2, Search, Pencil, SwatchBook, ShoppingBag, Loader2, ListFilter, X } from "lucide-react";
import { useToast } from "../store/toastContext";
import { useCms } from "../store/cmsContext";
import { apiErrorMessage } from "../lib/api";
import { invalidateProducts, usePagedProducts, useProductSuggestions } from "../lib/queries";
import { usePersistentState } from "../lib/persistedState";
import { isNewProduct, UNCATEGORIZED_CATEGORY, type CmsProduct, type ProductStatus } from "../../data/store-types";
import { ActionMenu, Badge, Button, Checkbox, ConfirmDialog, Container, Header, Input, Label, MobileList, Modal, Select, Tabs } from "../components/ui";
import { StockAdjustModal } from "../components/StockAdjustModal";
import { formatDate } from "../lib/utils";
import { getCmsSession, isAdminOrAbove } from "../store/auth";

const PAGE_SIZE = 30;
const SEARCH_DEBOUNCE_MS = 350;
const TRASH_RETENTION_DAYS = 30;

const STATUS_FILTERS: { key: string; label: string }[] = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "draft", label: "Draft" },
  { key: "deleted", label: "Recently Deleted" },
];

const AVAILABILITY_LABELS: Record<string, string> = {
  available: "Available",
  soldout: "Sold Out",
};

function isSoldOut(p: CmsProduct): boolean {
  return totalStock(p) <= 0;
}

function hasSoldOutColor(p: CmsProduct): boolean {
  return p.colors.length === 0 || p.colors.some(
    (c) => (c.sizes ?? []).reduce((sum, vs) => sum + vs.stock, 0) <= 0
  );
}

function totalStock(p: CmsProduct): number {
  return p.colors.reduce(
    (sum, c) => sum + (c.sizes ?? []).reduce((s, vs) => s + vs.stock, 0),
    0
  );
}

function statusBadge(p: CmsProduct, isNew: boolean) {
  if (isSoldOut(p)) return <Badge color="red">Sold Out</Badge>;
  if (hasSoldOutColor(p)) return <Badge color="orange">Partially Sold Out</Badge>;
  if (isNew && p.status === "active") return <Badge color="blue">New</Badge>;
  switch (p.status) {
    case "draft": return <Badge color="grey">Draft</Badge>;
    default: return <Badge color="green">Active</Badge>;
  }
}

function daysUntilPurge(deletedAt?: string | null): number | null {
  if (!deletedAt) return null;
  const ms = new Date(deletedAt).getTime() + TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000 - Date.now();
  return Math.max(0, Math.ceil(ms / (24 * 60 * 60 * 1000)));
}

function DeleteImpactPreview({ products }: { products: CmsProduct[] }) {
  if (products.length === 0) return null;
  const visible = products.slice(0, 3);
  const remaining = products.length - visible.length;

  return (
    <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2.5">
      <p className="text-xs font-medium text-[var(--fg-muted)]">
        {products.length === 1 ? "Product" : `Selected (${products.length})`}
      </p>
      <ul className="mt-1.5 flex flex-col gap-1">
        {visible.map((p) => (
          <li key={p.id} className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate text-[var(--fg-base)]" title={p.name}>
              {p.name}
            </span>
            <span
              className="shrink-0 tabular-nums text-[var(--fg-muted)]"
              title={`${totalStock(p)} unit(s) in stock`}
            >
              {totalStock(p)}
            </span>
          </li>
        ))}
      </ul>
      {remaining > 0 && (
        <p className="mt-1 text-xs text-[var(--fg-muted)]">+{remaining} more</p>
      )}
    </div>
  );
}

function EmptyProducts({ filtered, isDeletedView, onClear }: { filtered: boolean; isDeletedView?: boolean; onClear: () => void }) {
  if (isDeletedView && !filtered) {
    return <p className="px-6 py-12 text-center text-sm text-[var(--fg-muted)]">No recently deleted products.</p>;
  }
  if (!filtered) {
    return <p className="px-6 py-12 text-center text-sm text-[var(--fg-muted)]">No products found.</p>;
  }
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <p className="text-sm text-[var(--fg-muted)]">No products match these filters.</p>
      <Button variant="secondary" size="small" onClick={onClear}>
        Clear filters
      </Button>
    </div>
  );
}

export default function ProductsPage() {
  const { types, settings, deleteProduct, restoreProduct, bulkDeleteProducts, bulkRestoreProducts, bulkUpdateStatus } = useCms();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const canEditProducts = isAdminOrAbove(getCmsSession()?.role);
  const [viewTarget, setViewTarget] = useState<CmsProduct | null>(null);

  const [page, setPage] = usePersistentState("products:page", 1);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [typeFilter, setTypeFilter] = usePersistentState<string>("products:type", "all");
  const [categoryFilter, setCategoryFilter] = usePersistentState<string>("products:category", "all");
  const [statusFilter, setStatusFilter] = usePersistentState("products:status", "all");
  const [availabilityFilter, setAvailabilityFilter] = usePersistentState("products:availability", "all");
  const [filtersOpen, setFiltersOpen] = usePersistentState("products:filters-open", false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query]);

  const suggestionsQuery = useProductSuggestions(debouncedQuery);
  const suggestions = suggestionsQuery.data?.data ?? [];

  useEffect(() => {
    if (!filtersOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFiltersOpen(false);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [filtersOpen, setFiltersOpen]);

  const categoryOptions = useMemo(
    () => {
      if (typeFilter === "all") return [];
      const categories = types.find((t) => t.slug === typeFilter)?.categories ?? [];
      return categories.some((category) => category.slug === UNCATEGORIZED_CATEGORY.slug)
        ? categories
        : [...categories, UNCATEGORIZED_CATEGORY];
    },
    [types, typeFilter]
  );

  const productsQuery = usePagedProducts({
    page,
    type: typeFilter,
    category: categoryFilter,
    status: statusFilter,
    availability: availabilityFilter,
    limit: PAGE_SIZE,
  });
  
  const items = useMemo(() => productsQuery.data?.data ?? [], [productsQuery.data]);
  const totalItems = productsQuery.data?.totalItems ?? 0;
  const totalPages = productsQuery.data?.totalPages ?? 1;
  const loading = productsQuery.isPending;
  // Selection is kept as a map so products chosen from search across pages
  // stay selected even when the visible list or search query changes.
  const [selectedProducts, setSelectedProducts] = useState<Map<string, CmsProduct>>(() => new Map());
  const selectedIds = useMemo(() => new Set(selectedProducts.keys()), [selectedProducts]);

  const clearSelection = () => setSelectedProducts(new Map());

  const deselectIds = (ids: Iterable<string>) => {
    setSelectedProducts((prev) => {
      const next = new Map(prev);
      for (const id of ids) next.delete(id);
      return next;
    });
  };

  const reload = invalidateProducts;

  const pageItems = items;

  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [stocksTarget, setStocksTarget] = useState<CmsProduct | null>(null);

  const [bulkAction, setBulkAction] = useState<string | null>(null);
  const [bulkStatusTarget, setBulkStatusTarget] = useState<ProductStatus>("active");
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const typeLabel = (slug: string) => types.find((t) => t.slug === slug)?.label ?? slug;

  const clearAllFilters = () => {
    setStatusFilter("all");
    setAvailabilityFilter("all");
    setTypeFilter("all");
    setCategoryFilter("all");
    setPage(1);
  };

  const activeChips: { key: string; label: string; onClear: () => void }[] = [];
  if (typeFilter !== "all") {
    activeChips.push({
      key: "category",
      label: `Category: ${typeLabel(typeFilter)}`,
      onClear: () => { setTypeFilter("all"); setCategoryFilter("all"); setPage(1); },
    });
  }
  if (categoryFilter !== "all") {
    const label = categoryOptions.find((c) => c.slug === categoryFilter)?.label ?? categoryFilter;
    activeChips.push({
      key: "subcategory",
      label: `Subcategory: ${label}`,
      onClear: () => { setCategoryFilter("all"); setPage(1); },
    });
  }
  if (availabilityFilter !== "all") {
    activeChips.push({
      key: "availability",
      label: `Availability: ${AVAILABILITY_LABELS[availabilityFilter] ?? availabilityFilter}`,
      onClear: () => { setAvailabilityFilter("all"); setPage(1); },
    });
  }
  const activeFilterCount = activeChips.length;
  // Tabs are views, not filters; only the filter controls count here so an
  // empty Draft/Recently Deleted tab doesn't show a "Clear filters" action.
  const hasActiveFilters = activeFilterCount > 0;

  const allPageSelected = pageItems.length > 0 && pageItems.every((p) => selectedIds.has(p.id));

  const toggleSelectAll = () => {
    setSelectedProducts((prev) => {
      const next = new Map(prev);
      if (allPageSelected) {
        pageItems.forEach((p) => next.delete(p.id));
      } else {
        pageItems.forEach((p) => next.set(p.id, p));
      }
      return next;
    });
  };

  const toggleSelect = (product: CmsProduct) => {
    setSelectedProducts((prev) => {
      const next = new Map(prev);
      if (next.has(product.id)) next.delete(product.id);
      else next.set(product.id, product);
      return next;
    });
  };

  const openStocks = (product: CmsProduct) => {
    setStocksTarget(product);
  };

  const isDeletedView = canEditProducts && statusFilter === "deleted";

  const handleBulkAction = async () => {
    if (!bulkAction) return;
    const ids = Array.from(selectedProducts.keys());
    if (bulkAction === "delete") {
      setConfirmBulkDelete(true);
    } else if (bulkAction === "restore") {
      try {
        await bulkRestoreProducts(ids);
        showToast(`Restored ${ids.length} product(s).`);
        clearSelection();
        setBulkAction(null);
        reload();
      } catch (err) {
        showToast(apiErrorMessage(err, "Couldn't restore the selected products. Please try again."), false, "error");
      }
    } else if (bulkAction === "status") {
      await bulkUpdateStatus(ids, bulkStatusTarget);
      showToast(`Status updated for ${ids.length} product(s).`);
      clearSelection();
      setBulkAction(null);
      reload();
    }
  };

  const singleDeleteProduct = useMemo(
    () => (deleteTarget ? selectedProducts.get(deleteTarget) ?? pageItems.find((p) => p.id === deleteTarget) ?? null : null),
    [deleteTarget, pageItems, selectedProducts]
  );

  const bulkDeleteProductsList = useMemo(
    () => Array.from(selectedProducts.values()),
    [selectedProducts]
  );

  return (
    <div className="flex flex-col gap-y-3">
      <Header
        title="Products"
        subtitle={loading ? "Loading products…" : `${totalItems} product(s)`}
        actions={
          canEditProducts ? (
            <Link to="/cms-admin/products/new" className="w-full sm:w-auto">
              <Button variant="primary" size="header" className="w-full sm:w-36">
                <Plus className="h-4 w-4 shrink-0" />
                Add Product
              </Button>
            </Link>
          ) : undefined
        }
      />

      <Container>
        <div className="flex flex-col">
          <div className="flex flex-col gap-3 px-4 pt-2 pb-4 sm:px-6">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1 overflow-x-auto sm:overflow-visible">
                <Tabs
                  items={canEditProducts ? STATUS_FILTERS : STATUS_FILTERS.filter((f) => f.key !== "deleted")}
                  active={canEditProducts ? statusFilter : statusFilter === "deleted" ? "all" : statusFilter}
                  onChange={(key) => { setStatusFilter(key); setBulkAction(null); clearSelection(); setPage(1); }}
                />
              </div>
              <Button
                variant="secondary"
                size="header"
                onClick={() => setFiltersOpen((open) => !open)}
                aria-expanded={filtersOpen}
                aria-controls="products-filters"
                className="shrink-0"
              >
                <ListFilter className="h-4 w-4 shrink-0" />
                Filters
                {activeFilterCount > 0 && (
                  <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--bg-interactive)] px-1 text-[10px] font-medium leading-none text-[var(--fg-on-color)]">
                    {activeFilterCount}
                  </span>
                )}
                <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform ${filtersOpen ? "rotate-180" : ""}`} />
              </Button>
            </div>

            <div className="relative z-20">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fg-muted)]" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setQuery("");
                }}
                placeholder="Search products..."
                className="pl-8"
              />
              {query.trim() && (
                <div className="absolute left-0 right-0 top-full mt-1 overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-base)] shadow-[var(--elevation-flyout)]">
                  {suggestions.length > 0 ? (
                    suggestions.map((p) => {
                      const thumb = p.colors[0]?.images[0];
                      return (
                        <div
                          key={p.id}
                          className="flex items-center border-b border-[var(--border-subtle)] transition-colors last:border-b-0 hover:bg-[var(--bg-subtle-hover)]"
                        >
                          {canEditProducts && !isDeletedView && (
                            <Checkbox
                              checked={selectedIds.has(p.id)}
                              onChange={() => toggleSelect(p)}
                              ariaLabel={`Select ${p.name}`}
                              className="shrink-0 py-2 pl-3"
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setQuery("");
                              if (canEditProducts) {
                                navigate(`/cms-admin/products/${p.id}/edit`);
                              } else {
                                setViewTarget(p);
                              }
                            }}
                            className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left"
                          >
                            {thumb ? (
                              <img
                                src={thumb}
                                alt=""
                                className="h-9 w-9 shrink-0 rounded object-cover bg-[var(--bg-subtle)]"
                              />
                            ) : (
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-[var(--bg-subtle)]">
                                <ShoppingBag className="h-4 w-4 text-[var(--fg-disabled)]" />
                              </div>
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-[var(--fg-base)]">{p.name}</span>
                              <span className="block truncate text-xs text-[var(--fg-muted)]">{typeLabel(p.type)} · {p.price}</span>
                            </span>
                          </button>
                        </div>
                      );
                    })
                  ) : (
                    <p className="px-3 py-2.5 text-sm text-[var(--fg-muted)]">No products found</p>
                  )}
                </div>
              )}
            </div>
          </div>

          {filtersOpen ? (
            <div
              id="products-filters"
              className="grid gap-3 border-t border-[var(--border-subtle)] px-4 py-4 sm:px-6 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto] lg:items-end"
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="products-availability">Availability</Label>
                <Select
                  id="products-availability"
                  value={availabilityFilter}
                  onChange={(e) => { setAvailabilityFilter(e.target.value); setPage(1); }}
                >
                  <option value="all">All</option>
                  <option value="available">Available</option>
                  <option value="soldout">Sold Out</option>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="products-category">Category</Label>
                <Select
                  id="products-category"
                  value={typeFilter}
                  onChange={(e) => { setTypeFilter(e.target.value); setCategoryFilter("all"); setPage(1); }}
                >
                  <option value="all">All categories</option>
                  {types.map((t) => (<option key={t.slug} value={t.slug}>{t.label}</option>))}
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="products-subcategory">Subcategory</Label>
                <Select
                  id="products-subcategory"
                  value={categoryFilter}
                  onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
                  disabled={categoryOptions.length === 0}
                >
                  <option value="all">
                    {typeFilter === "all"
                      ? "Select a category first"
                      : categoryOptions.length === 0
                        ? "No subcategories"
                        : "All subcategories"}
                  </option>
                  {categoryOptions.map((c) => (
                    <option key={c.slug} value={c.slug}>{c.label}</option>
                  ))}
                </Select>
              </div>
              <Button
                variant="ghost"
                size="small"
                onClick={clearAllFilters}
                disabled={!hasActiveFilters}
                className="justify-self-start"
              >
                Clear all
              </Button>
            </div>
          ) : activeChips.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] px-4 py-3 sm:px-6">
              {activeChips.map((chip) => (
                <span
                  key={chip.key}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] py-1 pl-2.5 pr-1 text-xs text-[var(--fg-base)]"
                >
                  {chip.label}
                  <button
                    type="button"
                    onClick={chip.onClear}
                    aria-label={`Remove ${chip.label} filter`}
                    className="flex h-5 w-5 items-center justify-center rounded-full text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={clearAllFilters}
                className="ml-auto text-xs text-[var(--fg-muted)] underline underline-offset-2 transition-colors hover:text-[var(--fg-base)]"
              >
                Clear all
              </button>
            </div>
          ) : null}
        </div>

        {isDeletedView && (
          <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-2.5 text-xs text-[var(--fg-muted)] sm:px-6">
            Products in Recently Deleted are hidden from your store and permanently removed after {TRASH_RETENTION_DAYS} days.
          </div>
        )}

        {canEditProducts && selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-3 sm:px-6">
            <span className="text-sm text-[var(--fg-muted)]">{selectedIds.size} selected</span>
            <Select value={bulkAction ?? ""} onChange={(e) => setBulkAction(e.target.value || null)} className="w-36">
              <option value="">Bulk action...</option>
              {isDeletedView ? (
                <option value="restore">Restore</option>
              ) : (
                <>
                  <option value="status">Change status</option>
                  <option value="delete">Delete selected</option>
                </>
              )}
            </Select>
            {!isDeletedView && bulkAction === "status" && (
              <Select value={bulkStatusTarget} onChange={(e) => setBulkStatusTarget(e.target.value as ProductStatus)} className="w-32">
                <option value="active">Active</option>
                <option value="draft">Draft</option>
              </Select>
            )}
            <Button variant="secondary" size="small" disabled={!bulkAction} onClick={handleBulkAction}>Apply</Button>
            <Button variant="ghost" size="small" onClick={() => { clearSelection(); setBulkAction(null); }}>Clear</Button>
          </div>
        )}

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[860px] text-left">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--fg-muted)]">
                {canEditProducts && (
                  <th className="w-10 px-3 py-2.5"><Checkbox checked={allPageSelected} onChange={toggleSelectAll} disabled={pageItems.length === 0} /></th>
                )}
                <th className="px-3 py-2.5 font-medium">Product</th>
                <th className="w-28 px-3 py-2.5 font-medium">Type</th>
                <th className="w-28 px-3 py-2.5 font-medium">Price</th>
                <th className="w-28 px-3 py-2.5 font-medium">Availability</th>
                <th className="w-28 px-3 py-2.5 font-medium">Stocks</th>
                <th className="w-28 px-3 py-2.5 font-medium">{isDeletedView ? "Deleted" : "Updated"}</th>
                {canEditProducts && (
                  <th className="w-16 px-3 py-2.5 text-right font-medium">Actions</th>
                )}
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-[var(--fg-muted)]" />
                  </td>
                </tr>
              )}
              {!loading && pageItems.length === 0 && (
                <tr>
                  <td colSpan={8}>
                    <EmptyProducts filtered={hasActiveFilters} isDeletedView={isDeletedView} onClear={clearAllFilters} />
                  </td>
                </tr>
              )}
              {pageItems.map((p) => {
                const daysLeft = daysUntilPurge(p.deletedAt);
                const handleRestore = async () => {
                  try {
                    await restoreProduct(p.id);
                    deselectIds([p.id]);
                    showToast("Product restored.");
                    reload();
                  } catch (err) {
                    showToast(apiErrorMessage(err, "Couldn't restore the product. Please try again."), false, "error");
                  }
                };
                return (
                  <tr key={p.id} className={`border-b border-[var(--border-subtle)] transition-colors last:border-b-0 hover:bg-[var(--bg-subtle-hover)] ${selectedIds.has(p.id) ? "bg-[var(--bg-subtle)]" : ""}`}>
                    {canEditProducts && (
                      <td className="w-10 px-3 py-3"><Checkbox checked={selectedIds.has(p.id)} onChange={() => toggleSelect(p)} /></td>
                    )}
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-3">
                        <img src={p.colors[0]?.images[0]} alt="" className="h-10 w-10 shrink-0 rounded object-cover bg-[var(--bg-subtle)]" />
                        <div className="min-w-0 flex-1">
                          {isDeletedView ? (
                            <span className="block truncate text-sm text-[var(--fg-base)]" title={p.name}>{p.name}</span>
                          ) : canEditProducts ? (
                            <Link to={`/cms-admin/products/${p.id}/edit`} className="block truncate text-sm text-[var(--fg-base)] hover:underline" title={p.name}>{p.name}</Link>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setViewTarget(p)}
                              className="block w-full truncate text-left text-sm text-[var(--fg-base)] hover:underline"
                              title={p.name}
                            >
                              {p.name}
                            </button>
                          )}
                          <p className="truncate text-xs text-[var(--fg-muted)]" title={p.brand ?? "Store"}>{p.brand ?? "Store"}</p>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-sm text-[var(--fg-muted)]">
                      <span className="block truncate" title={typeLabel(p.type)}>{typeLabel(p.type)}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-sm text-[var(--fg-base)]">
                      {p.compareAtPrice && (<span className="mr-1 text-xs text-[var(--fg-muted)] line-through">{p.compareAtPrice}</span>)}
                      {p.price}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {isDeletedView ? (
                        <Badge color="red">{daysLeft !== null ? `${daysLeft}d left` : "Deleted"}</Badge>
                      ) : (
                        statusBadge(p, isNewProduct(p, settings.newArrivalDays))
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {isDeletedView || !canEditProducts ? (
                        <span className="text-[13px] text-[var(--fg-muted)]">{totalStock(p)}</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openStocks(p)}
                          aria-label={`Adjust stock for ${p.name}`}
                          className="relative inline-flex h-[30px] w-20 shrink-0 items-center justify-center rounded-md bg-[var(--button-neutral)] text-[13px] font-medium text-[var(--fg-base)] shadow-[var(--buttons-neutral)] outline-none transition-colors hover:bg-[var(--button-neutral-hover)] active:bg-[var(--button-neutral-pressed)]"
                        >
                          <SwatchBook className="absolute left-2 h-4 w-4 shrink-0" />
                          {totalStock(p)}
                        </button>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-[13px] text-[var(--fg-muted)]">
                      {formatDate(isDeletedView && p.deletedAt ? p.deletedAt : p.updatedAt)}
                    </td>
                    {canEditProducts && (
                      <td className="px-3 py-3 text-right">
                        {isDeletedView ? (
                          <Button variant="secondary" size="small" onClick={handleRestore}>
                            <RotateCcw className="h-3.5 w-3.5" />
                            Restore
                          </Button>
                        ) : (
                          <ActionMenu items={[
                            { label: "Edit", icon: <Pencil className="h-4 w-4" />, to: `/cms-admin/products/${p.id}/edit` },
                            { label: "Adjust Stock", icon: <SwatchBook className="h-4 w-4" />, onClick: () => openStocks(p) },
                            { label: "Delete", icon: <Trash2 className="h-4 w-4" />, danger: true, onClick: () => setDeleteTarget(p.id) },
                          ]} />
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <MobileList>
          {loading && (
            <div className="flex justify-center px-4 py-12">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--fg-muted)]" />
            </div>
          )}
          {!loading && pageItems.length === 0 && (
            <EmptyProducts filtered={hasActiveFilters} isDeletedView={isDeletedView} onClear={clearAllFilters} />
          )}
          {canEditProducts && !loading && pageItems.length > 0 && (
            <div className="flex items-center justify-between px-4 py-2.5">
              <Checkbox checked={allPageSelected} onChange={toggleSelectAll} label="Select all" />
              <span className="text-xs text-[var(--fg-muted)]">{pageItems.length} on this page</span>
            </div>
          )}
          {pageItems.map((p) => {
            const thumb = p.colors[0]?.images[0];
            const daysLeft = daysUntilPurge(p.deletedAt);
            const handleRestore = async () => {
              try {
                await restoreProduct(p.id);
                deselectIds([p.id]);
                showToast("Product restored.");
                reload();
              } catch (err) {
                showToast(apiErrorMessage(err, "Couldn't restore the product. Please try again."), false, "error");
              }
            };
            return (
              <div
                key={p.id}
                className={`flex flex-col gap-2.5 p-4 transition-colors ${selectedIds.has(p.id) ? "bg-[var(--bg-subtle)]" : ""}`}
              >
                <div className="flex items-start gap-3">
                  {canEditProducts && (
                    <Checkbox checked={selectedIds.has(p.id)} onChange={() => toggleSelect(p)} className="mt-0.5" />
                  )}
                  {thumb ? (
                    <img src={thumb} alt="" className="h-14 w-14 shrink-0 rounded-md object-cover bg-[var(--bg-subtle)]" />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-[var(--bg-subtle)]">
                      <ShoppingBag className="h-5 w-5 text-[var(--fg-disabled)]" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    {isDeletedView ? (
                      <span className="block truncate text-sm font-medium text-[var(--fg-base)]">
                        {p.name}
                      </span>
                    ) : canEditProducts ? (
                      <Link to={`/cms-admin/products/${p.id}/edit`} className="block truncate text-sm font-medium text-[var(--fg-base)]">
                        {p.name}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setViewTarget(p)}
                        className="block w-full truncate text-left text-sm font-medium text-[var(--fg-base)]"
                      >
                        {p.name}
                      </button>
                    )}
                    <p className="truncate text-xs text-[var(--fg-muted)]">
                      {p.brand ?? "Store"} · {typeLabel(p.type)}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <span className="text-sm text-[var(--fg-base)]">
                        {p.compareAtPrice && (<span className="mr-1 text-xs text-[var(--fg-muted)] line-through">{p.compareAtPrice}</span>)}
                        {p.price}
                      </span>
                      {isDeletedView ? (
                        <Badge color="red">{daysLeft !== null ? `${daysLeft}d left` : "Deleted"}</Badge>
                      ) : (
                        statusBadge(p, isNewProduct(p, settings.newArrivalDays))
                      )}
                    </div>
                  </div>
                  {canEditProducts && !isDeletedView && (
                    <ActionMenu items={[
                      { label: "Edit", icon: <Pencil className="h-4 w-4" />, to: `/cms-admin/products/${p.id}/edit` },
                      { label: "Adjust Stock", icon: <SwatchBook className="h-4 w-4" />, onClick: () => openStocks(p) },
                      { label: "Delete", icon: <Trash2 className="h-4 w-4" />, danger: true, onClick: () => setDeleteTarget(p.id) },
                    ]} />
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {isDeletedView ? (
                    <Button variant="secondary" size="small" onClick={handleRestore}>
                      <RotateCcw className="h-3.5 w-3.5" />
                      Restore
                    </Button>
                  ) : canEditProducts ? (
                    <button
                      type="button"
                      onClick={() => openStocks(p)}
                      className="relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-[var(--button-neutral)] px-3 text-[13px] font-medium text-[var(--fg-base)] shadow-[var(--buttons-neutral)] outline-none transition-colors hover:bg-[var(--button-neutral-hover)] active:bg-[var(--button-neutral-pressed)]"
                    >
                      <SwatchBook className="h-4 w-4 shrink-0" />
                      {totalStock(p)} in stock
                    </button>
                  ) : (
                    <span className="text-xs text-[var(--fg-muted)]">
                      {totalStock(p)} in stock
                    </span>
                  )}
                  <span className="text-xs text-[var(--fg-muted)]">
                    {isDeletedView && p.deletedAt
                      ? `Deleted ${formatDate(p.deletedAt)}`
                      : `Updated ${formatDate(p.updatedAt)}`}
                  </span>
                </div>
              </div>
            );
          })}
        </MobileList>

        <div className="flex flex-col gap-2 px-4 py-4 sm:px-6 md:flex-row md:items-center md:justify-between">
          <span className="text-xs text-[var(--fg-muted)]">
            {loading
              ? "Loading…"
              : `Page ${page} of ${totalPages} · ${totalItems} product(s)`}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="small"
              disabled={loading || page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
              Prev
            </Button>
            <Button
              variant="secondary"
              size="small"
              disabled={loading || page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              aria-label="Next page"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </Container>

      <Modal
        open={viewTarget !== null}
        onClose={() => setViewTarget(null)}
        title={viewTarget?.name ?? "Product Details"}
        description={
          viewTarget
            ? `${viewTarget.brand ?? "Store"} · ${typeLabel(viewTarget.type)}${viewTarget.categoryLabel ? ` / ${viewTarget.categoryLabel}` : ""}`
            : undefined
        }
        footer={
          <Button variant="secondary" size="small" type="button" onClick={() => setViewTarget(null)}>
            Close
          </Button>
        }
      >
        {viewTarget && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
              {viewTarget.colors[0]?.images[0] ? (
                <img
                  src={viewTarget.colors[0].images[0]}
                  alt=""
                  className="h-16 w-16 shrink-0 rounded-md object-cover bg-[var(--bg-subtle)]"
                />
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md bg-[var(--bg-subtle)]">
                  <ShoppingBag className="h-6 w-6 text-[var(--fg-disabled)]" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-base font-medium text-[var(--fg-base)]">{viewTarget.price}</span>
                  {viewTarget.compareAtPrice && (
                    <span className="text-xs text-[var(--fg-muted)] line-through">
                      {viewTarget.compareAtPrice}
                    </span>
                  )}
                  {statusBadge(viewTarget, isNewProduct(viewTarget, settings.newArrivalDays))}
                </div>
                {viewTarget.itemCode && (
                  <p className="mt-1 text-xs text-[var(--fg-muted)]">Code: {viewTarget.itemCode}</p>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-xs font-medium text-[var(--fg-muted)]">Variants & Stock</p>
              <div className="flex flex-col divide-y divide-[var(--border-subtle)] rounded-md border border-[var(--border-subtle)]">
                {viewTarget.colors.map((c) => (
                  <div key={c.name} className="flex flex-col gap-1 px-3 py-2 text-xs">
                    <span className="font-medium text-[var(--fg-base)]">{c.name}</span>
                    <div className="flex flex-wrap gap-2 text-[var(--fg-muted)]">
                      {(c.sizes ?? []).map((s) => (
                        <span key={s.size}>
                          {s.size}: <b className="font-medium text-[var(--fg-base)]">{s.stock}</b>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          const id = deleteTarget;
          if (!id) return;
          setDeleteTarget(null);
          try {
            await deleteProduct(id);
            deselectIds([id]);
            showToast("Product moved to Recently Deleted.");
            reload();
          } catch (err) {
            showToast(apiErrorMessage(err, "Couldn't delete the product. Please try again."), false, "error");
          }
        }}
        title="Delete product"
        description={`This moves the product to Recently Deleted. It will be permanently removed after ${TRASH_RETENTION_DAYS} days.`}
        confirmLabel="Delete"
        confirmKeyword="DELETE"
      >
        {singleDeleteProduct && <DeleteImpactPreview products={[singleDeleteProduct]} />}
      </ConfirmDialog>

      <StockAdjustModal
        product={stocksTarget}
        open={stocksTarget !== null}
        onClose={() => setStocksTarget(null)}
        onSaved={() => reload()}
      />

      <Modal
        open={viewTarget !== null}
        onClose={() => setViewTarget(null)}
        title={viewTarget?.name ?? "Product Details"}
        description={
          viewTarget
            ? `${viewTarget.brand ?? "Store"} · ${typeLabel(viewTarget.type)}${viewTarget.categoryLabel ? ` / ${viewTarget.categoryLabel}` : ""}`
            : undefined
        }
        footer={
          <Button variant="secondary" size="small" type="button" onClick={() => setViewTarget(null)}>
            Close
          </Button>
        }
      >
        {viewTarget && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
              {viewTarget.colors[0]?.images[0] ? (
                <img
                  src={viewTarget.colors[0].images[0]}
                  alt=""
                  className="h-16 w-16 shrink-0 rounded-md object-cover bg-[var(--bg-subtle)]"
                />
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md bg-[var(--bg-subtle)]">
                  <ShoppingBag className="h-6 w-6 text-[var(--fg-disabled)]" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-base font-medium text-[var(--fg-base)]">{viewTarget.price}</span>
                  {viewTarget.compareAtPrice && (
                    <span className="text-xs text-[var(--fg-muted)] line-through">
                      {viewTarget.compareAtPrice}
                    </span>
                  )}
                  {statusBadge(viewTarget, isNewProduct(viewTarget, settings.newArrivalDays))}
                </div>
                {viewTarget.itemCode && (
                  <p className="mt-1 text-xs text-[var(--fg-muted)]">Code: {viewTarget.itemCode}</p>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-xs font-medium text-[var(--fg-muted)]">Variants & Stock</p>
              <div className="flex flex-col divide-y divide-[var(--border-subtle)] rounded-md border border-[var(--border-subtle)]">
                {viewTarget.colors.map((c) => (
                  <div key={c.name} className="flex flex-col gap-1 px-3 py-2 text-xs">
                    <span className="font-medium text-[var(--fg-base)]">{c.name}</span>
                    <div className="flex flex-wrap gap-2 text-[var(--fg-muted)]">
                      {(c.sizes ?? []).map((s) => (
                        <span key={s.size}>
                          {s.size}: <b className="font-medium text-[var(--fg-base)]">{s.stock}</b>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmBulkDelete}
        onClose={() => setConfirmBulkDelete(false)}
        onConfirm={async () => {
          const ids = Array.from(selectedProducts.keys());
          setConfirmBulkDelete(false);
          try {
            await bulkDeleteProducts(ids);
            clearSelection();
            setBulkAction(null);
            showToast(`${ids.length} product(s) moved to Recently Deleted.`);
            reload();
          } catch (err) {
            showToast(apiErrorMessage(err, "Couldn't delete the selected products. Please try again."), false, "error");
          }
        }}
        title={`Delete ${selectedIds.size} product(s)`}
        description={`This moves the selected products to Recently Deleted. They will be permanently removed after ${TRASH_RETENTION_DAYS} days.`}
        confirmLabel="Delete All"
        confirmKeyword="DELETE"
      >
        <DeleteImpactPreview products={bulkDeleteProductsList} />
      </ConfirmDialog>
    </div>
  );
}
