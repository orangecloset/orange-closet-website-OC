import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronRight, Loader2 } from "lucide-react";
import { useCms } from "../store/cmsContext";
import type { CmsProduct } from "../../data/store-types";
import type { ProductStats, SalesStats } from "../lib/api";
import {
  useDashboardProductStats,
  useDashboardRecentProducts,
  useDashboardSalesStats,
} from "../lib/queries";
import { Badge, Container, Header, StatCard } from "../components/ui";
import { getCmsSession, isAdminOrAbove } from "../store/auth";
import SalesLineChart from "../components/SalesLineChart";
import { setPersistedState, usePersistentState } from "../lib/persistedState";
import { timeAgo } from "../lib/utils";

const EMPTY_STATS: ProductStats = {
  total: 0,
  active: 0,
  draft: 0,
  soldOut: 0,
  addedThisWeek: 0,
  soldOutProducts: [],
};

function isPartiallySoldOut(p: CmsProduct): boolean {
  const total = p.colors.reduce(
    (sum, c) => sum + (c.sizes ?? []).reduce((s, vs) => s + vs.stock, 0),
    0
  );
  if (total <= 0) return false;
  return p.colors.some(
    (c) => (c.sizes ?? []).reduce((sum, vs) => sum + vs.stock, 0) <= 0
  );
}

type DashboardRange = 7 | 30 | 90;
const RANGE_OPTIONS: readonly DashboardRange[] = [7, 30, 90];
// Enough history to show 90 days plus the previous 90 days for comparison.
const STATS_HISTORY_DAYS = 180;

export default function DashboardPage() {
  const { types, recentSales } = useCms();
  const navigate = useNavigate();
  const canAccessAdmin = isAdminOrAbove(getCmsSession()?.role);

  const statsQuery = useDashboardProductStats();
  const recentQuery = useDashboardRecentProducts();
  const salesParams = useMemo(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const from = new Date(today);
    from.setDate(from.getDate() - (STATS_HISTORY_DAYS - 1));
    const to = new Date(today);
    to.setDate(to.getDate() + 1);
    return { from: from.toISOString(), to: to.toISOString(), tz };
  }, []);
  const salesQuery = useDashboardSalesStats(salesParams, canAccessAdmin);

  const stats = statsQuery.data ?? EMPTY_STATS;
  const recentlyAdded = recentQuery.data?.data ?? [];
  const loadingStats = statsQuery.isLoading;
  const loadingRecent = recentQuery.isLoading;
  const sales = salesQuery.data ?? null;
  const loadingSales = salesQuery.isLoading;
  const salesError = salesQuery.isError
    ? "Couldn't load sales data. Refresh to try again."
    : "";
  const salesUnavailable = loadingSales || Boolean(salesError);
  const [range, setRange] = usePersistentState<DashboardRange>("dashboard:range", 30);

  const salesDays = useMemo(() => sales?.days ?? [], [sales]);
  const todayPoint = salesDays[salesDays.length - 1];
  const sumBy = (rows: SalesStats["days"], key: "revenue" | "units" | "count") =>
    rows.reduce((total, row) => total + row[key], 0);

  const rangeRows = salesDays.slice(-range);
  const previousRows = salesDays.slice(-2 * range, -range);
  const rangeRevenue = sumBy(rangeRows, "revenue");
  const previousRevenue = sumBy(previousRows, "revenue");
  const rangeSales = sumBy(rangeRows, "count");
  const rangeUnits = sumBy(rangeRows, "units");
  const avgSale = rangeSales > 0 ? rangeRevenue / rangeSales : 0;
  const revenueDelta =
    previousRevenue > 0 ? ((rangeRevenue - previousRevenue) / previousRevenue) * 100 : null;
  const chartData = useMemo(() => salesDays.slice(-range), [salesDays, range]);
  const formatPeso = (value: number) =>
    `₱${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const recentlySold = recentSales.slice(0, 6);

  const typeLabel = (slug: string) => types.find((t) => t.slug === slug)?.label ?? slug;

  const openSalesHistory = () =>
    navigate("/cms-admin/sales-history", { state: { from: "dashboard" } });

  const openAllProducts = () => {
    setPersistedState("products:page", 1);
    setPersistedState("products:type", "all");
    setPersistedState("products:category", "all");
    setPersistedState("products:status", "all");
    setPersistedState("products:availability", "all");
    navigate("/cms-admin/products");
  };

  const openSoldOutProducts = () => {
    setPersistedState("products:page", 1);
    setPersistedState("products:type", "all");
    setPersistedState("products:category", "all");
    setPersistedState("products:status", "all");
    setPersistedState("products:availability", "soldout");
    navigate("/cms-admin/products");
  };

  return (
    <div className="flex flex-col gap-y-3">
      <Header
        title="Dashboard"
        subtitle="Overview of your store"
        actions={
          canAccessAdmin ? (
            <div
              role="group"
              aria-label="Sales date range"
              className="inline-flex w-full items-center gap-0.5 rounded-md border border-[var(--border-base)] bg-[var(--bg-subtle)] p-0.5 sm:w-auto"
            >
              {RANGE_OPTIONS.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={range === value}
                  onClick={() => setRange(value)}
                  className={`flex-1 rounded px-2.5 py-1 text-xs font-medium transition-colors sm:flex-none ${
                    range === value
                      ? "bg-[var(--bg-base)] text-[var(--fg-base)] shadow-[var(--borders-base)]"
                      : "text-[var(--fg-muted)] hover:text-[var(--fg-base)]"
                  }`}
                >
                  {value}D
                </button>
              ))}
            </div>
          ) : undefined
        }
      />

      {canAccessAdmin ? (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard
              label="Revenue Today"
              value={salesUnavailable ? "—" : formatPeso(todayPoint?.revenue ?? 0)}
              hint={
                salesUnavailable
                  ? undefined
                  : todayPoint && todayPoint.count > 0
                    ? `${todayPoint.count} sale${todayPoint.count === 1 ? "" : "s"} · ${todayPoint.units} unit${todayPoint.units === 1 ? "" : "s"}`
                    : "No sales yet today"
              }
            />
            <StatCard
              label={`Revenue · Last ${range} Days`}
              value={salesUnavailable ? "—" : formatPeso(rangeRevenue)}
              hint={
                salesUnavailable ? undefined : revenueDelta === null ? (
                  `No sales in previous ${range} days`
                ) : (
                  <>
                    <span
                      className={
                        revenueDelta >= 0
                          ? "font-medium text-green-600"
                          : "font-medium text-rose-600"
                      }
                    >
                      {revenueDelta >= 0 ? "▲" : "▼"} {Math.abs(revenueDelta).toFixed(1)}%
                    </span>{" "}
                    vs previous {range} days
                  </>
                )
              }
            />
            <StatCard
              label={`Sales · Last ${range} Days`}
              value={salesUnavailable ? "—" : rangeSales}
              hint={
                salesUnavailable
                  ? undefined
                  : `${rangeUnits} unit${rangeUnits === 1 ? "" : "s"} sold`
              }
            />
            <StatCard
              label={`Avg. Sale · Last ${range} Days`}
              value={salesUnavailable ? "—" : formatPeso(avgSale)}
              hint={
                salesUnavailable
                  ? undefined
                  : `across ${rangeSales} sale${rangeSales === 1 ? "" : "s"}`
              }
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-lg bg-[var(--bg-base)] px-4 py-3 text-[13px] text-[var(--fg-muted)] shadow-[var(--elevation-card-rest)] sm:px-6">
            <span><b className="font-medium text-[var(--fg-base)]">{stats.total}</b> products</span>
            <span><b className="font-medium text-[var(--fg-base)]">{stats.active}</b> active</span>
            <span><b className="font-medium text-[var(--fg-base)]">{stats.draft}</b> draft</span>
            <button
              type="button"
              onClick={openSoldOutProducts}
              className="underline decoration-dashed underline-offset-2 transition-colors hover:text-[var(--fg-base)]"
            >
              <b className="font-medium text-[var(--fg-base)]">{stats.soldOut}</b> sold out →
            </button>
            <span><b className="font-medium text-[var(--fg-base)]">{stats.addedThisWeek}</b> added this week</span>
          </div>

          <div className="w-full rounded-lg bg-[var(--bg-base)] shadow-[var(--elevation-card-rest)]">
            <Header
              title="Sales"
              subtitle={`Revenue · last ${range} days`}
              actions={
                <button
                  type="button"
                  onClick={openSalesHistory}
                  className="text-xs text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-base)]"
                >
                  View Sales History →
                </button>
              }
            />
            <div className="px-2 pb-3 sm:px-4">
              {loadingSales ? (
                <div className="flex h-[280px] items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-[var(--fg-muted)]" />
                </div>
              ) : salesError ? (
                <div className="flex h-[280px] items-center justify-center px-4 text-center text-sm text-[var(--fg-muted)]">
                  {salesError}
                </div>
              ) : (
                <SalesLineChart data={chartData} />
              )}
            </div>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard
            label="Total Products"
            value={loadingStats ? "—" : stats.total}
          />
          <StatCard
            label="Added This Week"
            value={loadingStats ? "—" : stats.addedThisWeek}
          />
          <StatCard
            label="Active"
            value={loadingStats ? "—" : stats.active}
          />
          <StatCard
            label="Draft"
            value={loadingStats ? "—" : stats.draft}
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2 xl:items-start">
        <Container className="w-full">
          <Header
            title="Recently Added"
            subtitle="Latest additions to the catalog"
            actions={
              <button
                type="button"
                onClick={openAllProducts}
                className="text-xs text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-base)]"
              >
                View all →
              </button>
            }
          />
          {loadingRecent ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--fg-muted)]" />
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--border-subtle)]">
              {recentlyAdded.length === 0 && (
                <p className="px-4 py-4 text-sm text-[var(--fg-muted)] sm:px-6">No products yet.</p>
              )}
              {recentlyAdded.map((p) =>
                canAccessAdmin ? (
                  <Link
                    key={p.id}
                    to={`/cms-admin/products/${p.id}/edit`}
                    className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--bg-subtle-hover)] sm:px-6"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full bg-green-400"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-[var(--fg-base)]">{p.name}</p>
                      <p className="text-xs text-[var(--fg-muted)]">{typeLabel(p.type)} · {timeAgo(p.createdAt)}</p>
                    </div>
                    <span className="text-sm text-[var(--fg-base)]">{p.price}</span>
                  </Link>
                ) : (
                  <button
                    key={p.id}
                    type="button"
                    onClick={openAllProducts}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-subtle-hover)] sm:px-6"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full bg-green-400"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-[var(--fg-base)]">{p.name}</p>
                      <p className="text-xs text-[var(--fg-muted)]">{typeLabel(p.type)} · {timeAgo(p.createdAt)}</p>
                    </div>
                    <span className="text-sm text-[var(--fg-base)]">{p.price}</span>
                  </button>
                )
              )}
            </div>
          )}
        </Container>

        <Container className="w-full">
          <Header
            title="Recently Sold"
            subtitle="Latest items sold via the Sell page"
            actions={
              <button
                type="button"
                onClick={openSalesHistory}
                className="text-xs text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-base)]"
              >
                View all →
              </button>
            }
          />
          {loadingStats ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--fg-muted)]" />
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--border-subtle)]">
              {recentSales.length === 0 && (
                <p className="px-4 py-4 text-sm text-[var(--fg-muted)] sm:px-6">No sales recorded yet.</p>
              )}
              {recentlySold.map((s) => {
                const saleStatus = s.status ?? "completed";
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={openSalesHistory}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-subtle-hover)] sm:px-6"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full bg-orange-400"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-[var(--fg-base)]">{s.productName}</p>
                      <p className="truncate text-xs text-[var(--fg-muted)]">
                        {s.colorName} · {s.size} · ×{s.quantity} · {timeAgo(s.createdAt)}
                      </p>
                    </div>
                    {saleStatus === "returned" ? (
                      <Badge color="blue">Returned</Badge>
                    ) : saleStatus === "voided" ? (
                      <Badge color="red">Voided</Badge>
                    ) : (
                      <Badge color="green">Sold</Badge>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </Container>

        <Container className="w-full xl:col-span-2">
          <Header
            title="Out of Stock"
            subtitle="Products with sold-out colors or no remaining stock"
            actions={
              <button
                type="button"
                onClick={openSoldOutProducts}
                className="text-xs text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-base)]"
              >
                View all sold out →
              </button>
            }
          />
          {loadingStats ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--fg-muted)]" />
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--border-subtle)]">
              {stats.soldOutProducts.length === 0 && (
                <p className="px-4 py-4 text-sm text-[var(--fg-muted)] sm:px-6">No out of stock products.</p>
              )}
              {stats.soldOutProducts.map((p) => {
                const partial = isPartiallySoldOut(p);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={openSoldOutProducts}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-subtle-hover)] sm:px-6"
                  >
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${partial ? "bg-orange-400" : "bg-red-400"}`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-[var(--fg-base)]">{p.name}</p>
                      <p className="text-xs text-[var(--fg-muted)]">{typeLabel(p.type)}</p>
                    </div>
                    <Badge color={partial ? "orange" : "red"}>
                      {partial ? "Partially Sold Out" : "Sold Out"}
                    </Badge>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[var(--fg-disabled)]" />
                  </button>
                );
              })}
            </div>
          )}
        </Container>
      </div>
    </div>
  );
}
