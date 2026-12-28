import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, Search } from "lucide-react";
import type { ProductActivity, ProductActivityChange } from "../lib/api";
import { useProductActivitiesPaged } from "../lib/queries";
import { Badge, Button, Input, MobileList, Select } from "./ui";

const PAGE_SIZE = 50;

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.map(formatValue).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function activityColor(action: ProductActivity["action"]): "green" | "blue" | "grey" | "red" {
  if (action === "created" || action === "restored") return "green";
  if (action === "deleted") return "red";
  if (action === "updated") return "blue";
  return "grey";
}

function changeLabel(change: ProductActivityChange): string {
  if (change.kind === "image_added") return `Image added · ${change.location}`;
  if (change.kind === "image_removed") return `Image removed · ${change.location}`;
  if (change.kind === "image_replaced") return `Image replaced · ${change.location}`;
  return change.label;
}

function ChangeDetails({ changes }: { changes: ProductActivityChange[] }) {
  if (changes.length === 0) return <span className="text-xs text-[var(--fg-muted)]">—</span>;
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-[var(--fg-subtle)] hover:text-[var(--fg-base)]">
        View {changes.length} change{changes.length === 1 ? "" : "s"}
      </summary>
      <div className="mt-2 flex flex-col gap-2">
        {changes.map((change, index) => (
          <div key={`${change.field}-${change.location ?? ""}-${index}`} className="min-w-0">
            <span className="font-medium text-[var(--fg-base)]">{changeLabel(change)}</span>
            <span className="mt-0.5 block break-words text-[var(--fg-muted)]">
              {formatValue(change.oldValue)} → {formatValue(change.newValue)}
            </span>
          </div>
        ))}
      </div>
    </details>
  );
}

function dateStart(value: string): string | undefined {
  return value ? new Date(`${value}T00:00:00.000Z`).toISOString() : undefined;
}

function dateEndExclusive(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString();
}

export function ProductActivityPanel({
  productId,
  onClearProduct,
}: {
  productId?: string;
  onClearProduct?: () => void;
}) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [actor, setActor] = useState("");
  const [action, setAction] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const params = useMemo(
    () => ({
      page,
      limit: PAGE_SIZE,
      search,
      actor,
      action,
      productId,
      from: dateStart(from),
      to: dateEndExclusive(to),
    }),
    [page, search, actor, action, productId, from, to]
  );
  const query = useProductActivitiesPaged(params);
  const activities = query.data?.data ?? [];
  const totalItems = query.data?.totalItems ?? 0;
  const totalPages = query.data?.totalPages ?? 1;

  useEffect(() => {
    if (query.isError) {
      console.error("[cms] failed to load product activity", query.error);
    }
  }, [query.isError, query.error]);

  const resetFilters = () => {
    setSearch("");
    setActor("");
    setAction("all");
    setFrom("");
    setTo("");
    setPage(1);
  };

  return (
    <div>
      <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] px-4 py-4 sm:px-6">
        {productId && (
          <div className="flex items-center justify-between gap-3 rounded-md bg-[var(--bg-subtle)] px-3 py-2">
            <span className="truncate text-xs text-[var(--fg-subtle)]">
              Showing history for product <span className="font-medium text-[var(--fg-base)]">{productId}</span>
            </span>
            {onClearProduct && (
              <Button variant="ghost" size="small" onClick={onClearProduct}>
                Show all
              </Button>
            )}
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <div className="relative min-w-0 xl:col-span-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fg-muted)]" />
            <Input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Search product..."
              className="pl-8"
            />
          </div>
          <Input
            value={actor}
            onChange={(event) => {
              setActor(event.target.value);
              setPage(1);
            }}
            placeholder="Filter by admin..."
          />
          <Select
            value={action}
            onChange={(event) => {
              setAction(event.target.value);
              setPage(1);
            }}
          >
            <option value="all">All activity types</option>
            <option value="created">Created</option>
            <option value="updated">Updated</option>
            <option value="deleted">Deleted</option>
            <option value="restored">Restored</option>
          </Select>
          <div className="flex gap-2">
            <Input
              type="date"
              aria-label="Activity from date"
              max={to || undefined}
              value={from}
              onChange={(event) => {
                setFrom(event.target.value);
                setPage(1);
              }}
            />
            <Input
              type="date"
              aria-label="Activity through date"
              min={from || undefined}
              value={to}
              onChange={(event) => {
                setTo(event.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>
        {(search || actor || action !== "all" || from || to) && (
          <div className="flex justify-end">
            <Button variant="ghost" size="small" onClick={resetFilters}>
              Clear filters
            </Button>
          </div>
        )}
      </div>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[900px] table-fixed text-left">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--fg-muted)]">
              <th className="w-[15%] py-2.5 pl-6 pr-3 font-medium">Date</th>
              <th className="w-[20%] px-3 py-2.5 font-medium">Product</th>
              <th className="w-[20%] px-3 py-2.5 font-medium">Activity</th>
              <th className="w-[30%] px-3 py-2.5 font-medium">Changes</th>
              <th className="w-[15%] py-2.5 pl-3 pr-6 font-medium">Performed by</th>
            </tr>
          </thead>
          <tbody>
            {query.isPending ? (
              <tr>
                <td colSpan={5} className="px-6 py-12 text-center">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin text-[var(--fg-muted)]" />
                </td>
              </tr>
            ) : query.isError ? (
              <tr>
                <td colSpan={5} className="px-6 py-12 text-center text-sm text-[var(--tag-red-text)]">
                  Couldn’t load product activity. Please try again.
                </td>
              </tr>
            ) : activities.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-6 py-12 text-center text-sm text-[var(--fg-muted)]">
                  No product activity recorded yet.
                </td>
              </tr>
            ) : (
              activities.map((activity) => (
                <tr
                  key={activity.id}
                  className="border-b border-[var(--border-subtle)] transition-colors last:border-b-0 hover:bg-[var(--bg-subtle-hover)]"
                >
                  <td className="whitespace-nowrap py-3 pl-6 pr-3 text-xs text-[var(--fg-muted)]">
                    {formatDateTime(activity.createdAt)}
                  </td>
                  <td className="px-3 py-3">
                    <span className="block truncate text-sm text-[var(--fg-base)]" title={activity.productName}>
                      {activity.productName}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <Badge color={activityColor(activity.action)}>{activity.summary}</Badge>
                  </td>
                  <td className="px-3 py-3">
                    <ChangeDetails changes={activity.changes} />
                  </td>
                  <td className="truncate py-3 pl-3 pr-6 text-sm text-[var(--fg-subtle)]" title={activity.actorName}>
                    {activity.actorName}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <MobileList>
        {query.isPending && (
          <div className="flex justify-center px-4 py-12">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--fg-muted)]" />
          </div>
        )}
        {query.isError && (
          <div className="px-4 py-12 text-center text-sm text-[var(--tag-red-text)]">
            Couldn’t load product activity. Please try again.
          </div>
        )}
        {!query.isPending && !query.isError && activities.length === 0 && (
          <div className="px-4 py-12 text-center text-sm text-[var(--fg-muted)]">
            No product activity recorded yet.
          </div>
        )}
        {activities.map((activity) => (
          <div key={activity.id} className="flex flex-col gap-2 border-b border-[var(--border-subtle)] p-4 last:border-b-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-[var(--fg-base)]">{activity.productName}</p>
                <p className="text-xs text-[var(--fg-muted)]">{formatDateTime(activity.createdAt)}</p>
              </div>
              <Badge color={activityColor(activity.action)}>{activity.action}</Badge>
            </div>
            <p className="text-sm text-[var(--fg-base)]">{activity.summary}</p>
            <ChangeDetails changes={activity.changes} />
            <p className="text-xs text-[var(--fg-muted)]">by {activity.actorName}</p>
          </div>
        ))}
      </MobileList>

      <div className="flex flex-col gap-2 px-4 py-4 sm:px-6 md:flex-row md:items-center md:justify-between">
        <span className="text-xs text-[var(--fg-muted)]">
          {query.isPending ? "Loading…" : `Page ${page} of ${totalPages} · ${totalItems} record(s)`}
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="small"
            disabled={query.isPending || page <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            aria-label="Previous product activity page"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="secondary"
            size="small"
            disabled={query.isPending || page >= totalPages}
            onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
            aria-label="Next product activity page"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
