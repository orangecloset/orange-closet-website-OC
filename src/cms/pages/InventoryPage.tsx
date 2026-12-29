import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Download, History, Loader2, Search, Boxes } from "lucide-react";
import { api } from "../lib/api";
import type { StockMovement } from "../lib/api";
import { useInventoryStats, useStockMovementsPaged } from "../lib/queries";
import { usePersistentState } from "../lib/persistedState";
import { openReceiptTab, openReceiptPdfTab, type ReceiptData } from "../lib/receipt";
import { useCms } from "../store/cmsContext";
import { Badge, Button, Container, Header, Input, MobileList, Select, StatCard, Tabs } from "../components/ui";
import { ProductActivityPanel } from "../components/ProductActivityPanel";
import { DateRangeFilter } from "../components/DateRangeFilter";
import { ExportDialog, type ExportDialogOptions } from "../components/ExportDialog";
import {
  exportActivityReport,
  buildCurrentStockRows,
  fetchAllProducts,
  fetchAllStockMovements,
  fetchAllProductActivities,
} from "../lib/export";
import { useToast } from "../store/toastContext";
import { toDateRange } from "../lib/date-range";

const PAGE_SIZE = 50;
const SEARCH_DEBOUNCE_MS = 350;
const ACTIVITY_EXPORT_SCOPES = [
  { value: "inventory", label: "Inventory activity" },
  { value: "products", label: "Product activity" },
  { value: "all", label: "All activity" },
];

const KIND_BADGES: Record<StockMovement["kind"], { label: string; color: "green" | "blue" | "grey" | "red" }> = {
  sale: { label: "Sale", color: "green" },
  return: { label: "Return", color: "blue" },
  edit: { label: "Adjustment", color: "blue" },
  create: { label: "Created", color: "grey" },
  delete: { label: "Deleted", color: "red" },
  restore: { label: "Restored", color: "green" },
};

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDateParts(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: "—", time: "" };
  return {
    date: d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }),
    time: d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }),
  };
}

function formatMoney(value: number): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function InventoryPage() {
  const { settings } = useCms();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activityTab = searchParams.get("tab") === "products" ? "products" : "inventory";
  const productId = searchParams.get("productId") || undefined;
  const { showToast } = useToast();
  const [page, setPage] = usePersistentState("inventory:page", 1);
  const [query, setQuery] = usePersistentState("inventory:query", "");
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const [changedBy, setChangedBy] = useState("");
  const [kindFilter, setKindFilter] = usePersistentState("inventory:kind", "all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [includeStock, setIncludeStock] = useState(true);

  const selectActivityTab = (tab: string) => {
    const next = new URLSearchParams(searchParams);
    if (tab === "products") {
      next.set("tab", "products");
    } else {
      next.delete("tab");
      next.delete("productId");
    }
    setSearchParams(next, { replace: true });
  };

  const clearProductActivityFilter = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("productId");
    setSearchParams(next, { replace: true });
  };

  const handleExport = async ({ format, range, scope = "inventory" }: ExportDialogOptions) => {
    try {
      const includesInventory = scope === "inventory" || scope === "all";
      const includesProducts = scope === "products" || scope === "all";
      const [movements, productActivities, products] = await Promise.all([
        includesInventory
          ? fetchAllStockMovements({
              ...range,
              search: debouncedQuery,
              changedBy,
              kind: kindFilter,
            })
          : Promise.resolve([]),
        includesProducts
          ? fetchAllProductActivities({ ...range, productId })
          : Promise.resolve([]),
        format === "xlsx" && includeStock && includesInventory
          ? fetchAllProducts()
          : Promise.resolve(null),
      ]);
      const currentStock = products ? buildCurrentStockRows(products) : undefined;
      const fileName = await exportActivityReport(
        {
          storeName: settings.storeName || "Store",
          range,
          scope: scope as "inventory" | "products" | "all",
          movements,
          productActivities,
          currentStock,
        },
        format
      );
      const recordCount = movements.length + productActivities.length;
      showToast(`Exported ${recordCount} activity record${recordCount === 1 ? "" : "s"} to ${fileName}`);
    } catch (err) {
      console.error("[cms] failed to export inventory", err);
      showToast("Couldn't export inventory. Please try again.", false, "error");
      throw err;
    }
  };

  const prevDebouncedQueryRef = useRef(debouncedQuery);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (prevDebouncedQueryRef.current === debouncedQuery) return;
    prevDebouncedQueryRef.current = debouncedQuery;
    setPage(1);
  }, [debouncedQuery, setPage]);

  const statsQuery = useInventoryStats();
  const stats = useMemo(() => statsQuery.data ?? null, [statsQuery.data]);

  const movementsQuery = useStockMovementsPaged({
    page,
    search: debouncedQuery,
    changedBy,
    kind: kindFilter,
    ...toDateRange(fromDate, toDate),
    limit: PAGE_SIZE,
  });
  const items = useMemo(() => movementsQuery.data?.data ?? [], [movementsQuery.data]);
  const totalItems = movementsQuery.data?.totalItems ?? 0;
  const totalPages = movementsQuery.data?.totalPages ?? 1;
  const loading = movementsQuery.isPending;

  useEffect(() => {
    if (statsQuery.isError) {
      console.error("[cms] failed to load inventory stats", statsQuery.error);
    }
    if (movementsQuery.isError) {
      console.error("[cms] failed to load stock history", movementsQuery.error);
    }
  }, [statsQuery.isError, statsQuery.error, movementsQuery.isError, movementsQuery.error]);

  const handleOpenReceipt = (movement: StockMovement) => {
    if (!movement.ref || (movement.kind !== "sale" && movement.kind !== "return")) return;
    const win = openReceiptTab();
    if (!win) return;
    (async () => {
      const sale = await api.getSaleByReceipt(movement.ref!);
      let sections = sale.productSections;
      if (sections == null && sale.productId) {
        try {
          sections = (await api.getProduct(sale.productId)).sections;
        } catch {
          sections = undefined;
        }
      }
      return {
        storeName: settings.storeName || "Store",
        logoUrl: settings.faviconUrl || undefined,
        sale,
        productContent: sections ? { sections } : undefined,
      } satisfies ReceiptData;
    })()
      .then((data) => openReceiptPdfTab(win, data))
      .catch((err) => {
        console.error("[cms] failed to open receipt from inventory", err);
        win.close();
      });
  };

  const statCards = useMemo(
    () => [
      { label: "Total units in stock", value: stats ? String(stats.totalUnits) : "—" },
      {
        label: "Inventory value",
        value: stats ? `₱${formatMoney(stats.totalValue)}` : "—",
      },
      { label: "Products with stock", value: stats ? String(stats.productsWithStock) : "—" },
      { label: "Out of stock", value: stats ? String(stats.soldOut) : "—" },
    ],
    [stats]
  );

  return (
    <div className="flex flex-col gap-y-3">
      <Header
        title="Inventory"
        subtitle={
          activityTab === "inventory"
            ? `${totalItems} stock change${totalItems === 1 ? "" : "s"} recorded`
            : "Product change history"
        }
        actions={
          <>
            <Button variant="secondary" size="header" onClick={() => setExportOpen(true)}>
              <Download className="h-4 w-4 shrink-0" />
              Export
            </Button>
            {activityTab === "inventory" && (
              <Button
                variant="secondary"
                size="header"
                onClick={() => navigate("/cms-admin/sales-history", { state: { from: "inventory" } })}
              >
                <History className="h-4 w-4 shrink-0" />
                Sales History
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {statCards.map((card) => (
          <StatCard key={card.label} label={card.label} value={card.value} />
        ))}
      </div>

      <Container>
        <div className="px-4 pt-2 sm:px-6">
          <Tabs
            items={[
              { key: "inventory", label: "Inventory Activity" },
              { key: "products", label: "Product Activity" },
            ]}
            active={activityTab}
            onChange={selectActivityTab}
          />
        </div>
        {activityTab === "products" ? (
          <ProductActivityPanel
            productId={productId}
            onClearProduct={productId ? clearProductActivityFilter : undefined}
          />
        ) : (
          <>
        <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] px-4 py-4 sm:px-6 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fg-muted)]" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setQuery("");
              }}
              placeholder="Search by product name..."
              className="pl-8"
            />
          </div>
          <div className="w-full shrink-0 lg:w-44">
            <Input
              value={changedBy}
              onChange={(e) => {
                setChangedBy(e.target.value);
                setPage(1);
              }}
              placeholder="Filter by..."
            />
          </div>
          <div className="w-full shrink-0 lg:w-44">
            <Select
              value={kindFilter}
              onChange={(e) => {
                setKindFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All types</option>
              <option value="sale">Sale</option>
              <option value="return">Return</option>
              <option value="edit">Adjustment</option>
              <option value="create">Created</option>
              <option value="delete">Deleted</option>
              <option value="restore">Restored</option>
            </Select>
          </div>
          <DateRangeFilter
            fromDate={fromDate}
            toDate={toDate}
            onChange={(nextFrom, nextTo) => {
              setFromDate(nextFrom);
              setToDate(nextTo);
              setPage(1);
            }}
          />
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[860px] table-fixed text-left">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--fg-muted)]">
                <th className="w-[13%] py-2.5 pl-6 pr-3 font-medium">Date</th>
                <th className="w-[21%] px-3 py-2.5 font-medium">Product</th>
                <th className="w-[12%] px-3 py-2.5 font-medium">Variant</th>
                <th className="w-[13%] px-3 py-2.5 font-medium">Change</th>
                <th className="w-[13%] px-3 py-2.5 font-medium">Type</th>
                <th className="w-[15%] px-3 py-2.5 font-medium">Reason / By</th>
                <th className="w-[13%] py-2.5 pl-3 pr-6 font-medium">Receipt #</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-[var(--fg-muted)]" />
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-sm text-[var(--fg-muted)]">
                    <Boxes className="mx-auto mb-2 h-6 w-6" />
                    No stock changes recorded yet.
                  </td>
                </tr>
              ) : (
                items.map((m) => {
                  const kind = KIND_BADGES[m.kind] ?? KIND_BADGES.edit;
                  const { date, time } = formatDateParts(m.createdAt);
                  return (
                    <tr
                      key={m.id}
                      className="border-b border-[var(--border-subtle)] transition-colors last:border-b-0 hover:bg-[var(--bg-subtle-hover)]"
                    >
                      <td className="py-3 pl-6 pr-3">
                        <span className="block whitespace-nowrap text-[13px] leading-5 text-[var(--fg-base)]">
                          {date}
                        </span>
                        <span className="block whitespace-nowrap text-[11px] leading-4 text-[var(--fg-muted)]">
                          {time}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <span className="block truncate text-sm text-[var(--fg-base)]" title={m.productName}>
                          {m.productName}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className="block truncate text-sm text-[var(--fg-base)]"
                          title={m.colorName}
                        >
                          {m.colorName}
                        </span>
                        <span
                          className="block truncate text-xs text-[var(--fg-muted)]"
                          title={m.size}
                        >
                          {m.size}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-sm tabular-nums text-[var(--fg-base)]">
                        {m.prevStock} → {m.newStock}
                      </td>
                      <td className="px-3 py-3">
                        <Badge color={kind.color}>{kind.label}</Badge>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className="block truncate text-sm text-[var(--fg-base)]"
                          title={m.reason || undefined}
                        >
                          {m.reason || "—"}
                        </span>
                        <span className="block truncate text-xs text-[var(--fg-muted)]">
                          {m.changedBy ? `by ${m.changedBy}` : "—"}
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-3 pl-3 pr-6 text-sm text-[var(--fg-muted)]">
                        {m.ref ? (
                          m.kind === "sale" || m.kind === "return" ? (
                            <button
                              type="button"
                              onClick={() => handleOpenReceipt(m)}
                              title="Open receipt"
                              className="rounded focus-visible:shadow-[var(--borders-focus)]"
                            >
                              <Badge color="grey">{m.ref}</Badge>
                            </button>
                          ) : (
                            <Badge color="grey">{m.ref}</Badge>
                          )
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <MobileList>
          {loading && (
            <div className="flex justify-center px-4 py-12">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--fg-muted)]" />
            </div>
          )}
          {!loading && items.length === 0 && (
            <div className="px-4 py-12 text-center text-sm text-[var(--fg-muted)]">
              <Boxes className="mx-auto mb-2 h-6 w-6" />
              No stock changes recorded yet.
            </div>
          )}
          {items.map((m) => {
            const kind = KIND_BADGES[m.kind] ?? KIND_BADGES.edit;
            return (
              <div key={m.id} className="flex flex-col gap-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[var(--fg-base)]">{m.productName}</p>
                    <p className="truncate text-xs text-[var(--fg-muted)]">{m.colorName} · {m.size}</p>
                  </div>
                  <Badge color={kind.color}>{kind.label}</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--fg-muted)]">
                  <span>{formatDateTime(m.createdAt)}</span>
                  <span className="font-medium text-[var(--fg-base)]">{m.prevStock} → {m.newStock}</span>
                  <span>{m.changedBy || "—"}</span>
                </div>
                <p className="text-xs text-[var(--fg-base)]">{m.reason || "—"}</p>
                <div>
                  {m.ref ? (
                    m.kind === "sale" || m.kind === "return" ? (
                      <button
                        type="button"
                        onClick={() => handleOpenReceipt(m)}
                        title="Open receipt"
                        className="rounded focus-visible:shadow-[var(--borders-focus)]"
                      >
                        <Badge color="grey">{m.ref}</Badge>
                      </button>
                    ) : (
                      <Badge color="grey">{m.ref}</Badge>
                    )
                  ) : null}
                </div>
              </div>
            );
          })}
        </MobileList>

        <div className="flex flex-col gap-2 px-4 py-4 sm:px-6 md:flex-row md:items-center md:justify-between">
          <span className="text-xs text-[var(--fg-muted)]">
            {loading ? "Loading…" : `Page ${page} of ${totalPages} · ${totalItems} record(s)`}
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
          </>
        )}
      </Container>

      <ExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title="Export Activity"
        description="Choose which activity records to download."
        note="Inventory exports keep the current search and type filters. Choose the export date range here; page date filters do not apply."
        includeStockOption
        includeStock={includeStock}
        onIncludeStockChange={setIncludeStock}
        scopeOptions={ACTIVITY_EXPORT_SCOPES}
        defaultScope={activityTab === "products" ? "products" : "inventory"}
        onExport={handleExport}
      />
    </div>
  );
}
