import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, History, Loader2, Search } from "lucide-react";
import type { ProductActivity, ProductActivityChange } from "../lib/api";
import { useProductActivitiesPaged } from "../lib/queries";
import { toDateRange } from "../lib/date-range";
import {
  descriptionSections,
  formatDescriptionSections,
  htmlToPlainText,
  type DescriptionSection,
} from "../lib/activity-format";
import { DateRangeFilter } from "./DateRangeFilter";
import { Button, Input, MobileList, Modal, Select } from "./ui";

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

function formatDateParts(iso: string): { date: string; time: string } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { date: "—", time: "" };
  return {
    date: date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }),
    time: date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }),
  };
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  return typeof value === "string" && value ? [value] : [];
}

function looksLikeColorSnapshot(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.name === "string" &&
    ("hex" in record || "hexes" in record || "sizes" in record)
  );
}

function formatColorSnapshot(record: Record<string, unknown>): string {
  const name = typeof record.name === "string" && record.name.trim() ? record.name.trim() : "Unnamed";
  const hexes = toStringArray(record.hexes);
  const palette = hexes.length > 0 ? hexes : toStringArray(record.hex);
  const sizes = Array.isArray(record.sizes)
    ? record.sizes
        .map((rawSize) => {
          if (!rawSize || typeof rawSize !== "object") return "";
          const size = (rawSize as Record<string, unknown>).size;
          return typeof size === "string" ? size : "";
        })
        .filter(Boolean)
    : [];
  const parts: string[] = [];
  if (palette.length > 0) parts.push(palette.join(", "));
  if (sizes.length > 0) parts.push(sizes.join(", "));
  return parts.length > 0 ? `${name} (${parts.join(" · ")})` : name;
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  const sections = descriptionSections(value);
  if (sections && sections.length > 0) return formatDescriptionSections(sections);
  if (Array.isArray(value)) {
    if (value.length > 0 && value.every(looksLikeColorSnapshot)) {
      return value.map(formatColorSnapshot).join("; ");
    }
    return value.map(formatValue).join(", ");
  }
  if (looksLikeColorSnapshot(value)) return formatColorSnapshot(value);
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function changeLabel(change: ProductActivityChange): string {
  if (change.kind === "image_added") return `Image added · ${change.location}`;
  if (change.kind === "image_removed") return `Image removed · ${change.location}`;
  if (change.kind === "image_replaced") return `Image replaced · ${change.location}`;
  return change.label;
}

function ImageChangeValue({ change }: { change: ProductActivityChange }) {
  const oldUrls = toStringArray(change.oldValue);
  const newUrls = toStringArray(change.newValue);
  const removed = oldUrls.filter((url) => !newUrls.includes(url));
  const added = newUrls.filter((url) => !oldUrls.includes(url));
  const showLabels = removed.length > 0 && added.length > 0;

  const list = (urls: string[], label: string) => (
    <div className="min-w-0">
      {showLabels && (
        <span className="mb-0.5 block text-[11px] font-medium uppercase tracking-wide text-[var(--fg-muted)]">
          {label}
        </span>
      )}
      <ul className="list-disc space-y-0.5 pl-4">
        {urls.map((url, index) => (
          <li key={`${url}-${index}`} className="break-all text-xs text-[var(--fg-muted)]">
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="hover:text-[var(--fg-base)] hover:underline"
            >
              {url}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <div className="mt-1 flex flex-col gap-2">
      {removed.length > 0 && list(removed, "Removed")}
      {added.length > 0 && list(added, "Added")}
    </div>
  );
}

function DescriptionSectionList({
  label,
  tone,
  sections,
}: {
  label: string;
  tone: "removed" | "added";
  sections: DescriptionSection[];
}) {
  return (
    <div
      className={`border-l-2 pl-2.5 ${
        tone === "removed"
          ? "border-[var(--tag-red-border)]"
          : "border-[var(--tag-green-border)]"
      }`}
    >
      <span
        className={`mb-1 block text-[11px] font-medium uppercase tracking-wide ${
          tone === "removed"
            ? "text-[var(--tag-red-text)]"
            : "text-[var(--tag-green-text)]"
        }`}
      >
        {label}
      </span>
      <div className="flex flex-col gap-2">
        {sections.map((section, index) => {
          const body = htmlToPlainText(section.body);
          return (
            <div key={`${section.title}-${index}`} className="min-w-0">
              <p className="text-xs font-medium text-[var(--fg-base)]">
                {section.title || `Section ${index + 1}`}
              </p>
              {body ? (
                <p className="mt-0.5 max-h-48 overflow-y-auto whitespace-pre-line break-words text-xs leading-5 text-[var(--fg-muted)]">
                  {body}
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-[var(--fg-muted)]">(No text)</p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DescriptionChangeValue({ change }: { change: ProductActivityChange }) {
  const oldSections = descriptionSections(change.oldValue) ?? [];
  const newSections = descriptionSections(change.newValue) ?? [];
  if (oldSections.length === 0 && newSections.length === 0) {
    return (
      <span className="mt-1 block text-xs text-[var(--fg-muted)]">—</span>
    );
  }
  return (
    <div className="mt-1.5 flex flex-col gap-2.5">
      {oldSections.length > 0 && (
        <DescriptionSectionList
          label={newSections.length > 0 ? "Before" : "Removed"}
          tone="removed"
          sections={oldSections}
        />
      )}
      {newSections.length > 0 && (
        <DescriptionSectionList
          label={oldSections.length > 0 ? "After" : "Added"}
          tone="added"
          sections={newSections}
        />
      )}
    </div>
  );
}

function snapshotColorNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    if (!item || typeof item !== "object") return "";
    const name = (item as Record<string, unknown>).name;
    return typeof name === "string" ? name.trim() : "";
  });
}

function visibleActivityChanges(changes: ProductActivityChange[]): ProductActivityChange[] {
  const renames = new Map<string, string>();
  for (const change of changes) {
    if (
      change.field === "colors" &&
      change.label === "color name" &&
      typeof change.oldValue === "string" &&
      typeof change.newValue === "string"
    ) {
      renames.set(change.oldValue.trim(), change.newValue.trim());
    }
    if (change.field === "variants") {
      const oldNames = snapshotColorNames(change.oldValue);
      const newNames = snapshotColorNames(change.newValue);
      const count = Math.min(oldNames.length, newNames.length);
      for (let index = 0; index < count; index += 1) {
        if (oldNames[index] && newNames[index] && oldNames[index] !== newNames[index]) {
          renames.set(oldNames[index], newNames[index]);
        }
      }
    }
  }
  if (renames.size === 0) return changes;

  const skipped = new Set<number>();
  const imageIndexes = changes
    .map((change, index) => ({ change, index }))
    .filter(({ change }) => change.field === "images" || change.kind.startsWith("image_"));

  for (const removed of imageIndexes) {
    if (removed.change.kind !== "image_removed") continue;
    const target = renames.get((removed.change.location ?? "").trim());
    if (!target) continue;
    const removedUrls = toStringArray(removed.change.oldValue);
    const newUrls = toStringArray(removed.change.newValue);
    const removedOnly = removedUrls.filter((url) => !newUrls.includes(url));
    if (removedOnly.length === 0) continue;
    for (const added of imageIndexes) {
      if (added.change.kind !== "image_added") continue;
      if ((added.change.location ?? "").trim() !== target) continue;
      const addedOldUrls = toStringArray(added.change.oldValue);
      const addedUrls = toStringArray(added.change.newValue);
      const addedOnly = addedUrls.filter((url) => !addedOldUrls.includes(url));
      if (
        addedOnly.length === removedOnly.length &&
        addedOnly.every((url) => removedOnly.includes(url))
      ) {
        skipped.add(removed.index);
        skipped.add(added.index);
        break;
      }
    }
  }

  if (skipped.size === 0) return changes;
  return changes.filter((_, index) => !skipped.has(index));
}

function ChangeDetailsButton({
  changes,
  onView,
}: {
  changes: ProductActivityChange[];
  onView: () => void;
}) {
  if (changes.length === 0) return <span className="text-xs text-[var(--fg-muted)]">—</span>;
  return (
    <button
      type="button"
      onClick={onView}
      className="text-left text-xs text-[var(--fg-subtle)] underline-offset-2 hover:text-[var(--fg-base)] hover:underline"
    >
      View {changes.length} change{changes.length === 1 ? "" : "s"}
    </button>
  );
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
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selectedActivity, setSelectedActivity] = useState<ProductActivity | null>(null);
  const params = useMemo(
    () => ({
      page,
      limit: PAGE_SIZE,
      search,
      actor,
      action,
      productId,
      ...toDateRange(fromDate, toDate),
    }),
    [page, search, actor, action, productId, fromDate, toDate]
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
    setFromDate("");
    setToDate("");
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
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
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
          <div className="w-full shrink-0 lg:w-44">
            <Input
              value={actor}
              onChange={(event) => {
                setActor(event.target.value);
                setPage(1);
              }}
              placeholder="Filter by admin..."
            />
          </div>
          <div className="w-full shrink-0 lg:w-44">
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
        {(search || actor || action !== "all" || fromDate || toDate) && (
          <div className="flex justify-end">
            <Button variant="ghost" size="small" onClick={resetFilters}>
              Clear filters
            </Button>
          </div>
        )}
      </div>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[860px] table-fixed text-left">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--fg-muted)]">
              <th className="w-[13%] py-2.5 pl-6 pr-3 font-medium">Date</th>
              <th className="w-[20%] px-3 py-2.5 font-medium">Product</th>
              <th className="w-[34%] px-3 py-2.5 font-medium">Activity</th>
              <th className="w-[18%] px-3 py-2.5 font-medium">Changes</th>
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
                  <History className="mx-auto mb-2 h-6 w-6" />
                  No product activity recorded yet.
                </td>
              </tr>
            ) : (
              activities.map((activity) => {
                const visibleChanges = visibleActivityChanges(activity.changes);
                return (
                <tr
                  key={activity.id}
                  className="border-b border-[var(--border-subtle)] transition-colors last:border-b-0 hover:bg-[var(--bg-subtle-hover)]"
                >
                  <td className="py-3 pl-6 pr-3">
                    <span className="block whitespace-nowrap text-[13px] leading-5 text-[var(--fg-base)]">
                      {formatDateParts(activity.createdAt).date}
                    </span>
                    <span className="block whitespace-nowrap text-[11px] leading-4 text-[var(--fg-muted)]">
                      {formatDateParts(activity.createdAt).time}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <span className="block truncate text-sm text-[var(--fg-base)]" title={activity.productName}>
                      {activity.productName}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <span className="block truncate text-sm text-[var(--fg-base)]" title={activity.summary}>
                      {activity.summary}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <ChangeDetailsButton
                      changes={visibleChanges}
                      onView={() => setSelectedActivity(activity)}
                    />
                  </td>
                  <td className="truncate py-3 pl-3 pr-6 text-sm text-[var(--fg-subtle)]" title={activity.actorName}>
                    {activity.actorName}
                  </td>
                </tr>
                );
              })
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
            <History className="mx-auto mb-2 h-6 w-6" />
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
              <span className="shrink-0 text-xs text-[var(--fg-muted)]">{activity.summary}</span>
            </div>
            <p className="text-sm text-[var(--fg-base)]">{activity.summary}</p>
            <ChangeDetailsButton
              changes={visibleActivityChanges(activity.changes)}
              onView={() => setSelectedActivity(activity)}
            />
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
            aria-label="Previous page"
          >
            <ChevronLeft className="h-4 w-4" />
            Prev
          </Button>
          <Button
            variant="secondary"
            size="small"
            disabled={query.isPending || page >= totalPages}
            onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
            aria-label="Next page"
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <Modal
        open={selectedActivity !== null}
        onClose={() => setSelectedActivity(null)}
        title="Changes"
        description={
          selectedActivity
            ? `${selectedActivity.productName} · ${formatDateTime(selectedActivity.createdAt)}`
            : undefined
        }
        footer={
          <Button variant="secondary" size="small" onClick={() => setSelectedActivity(null)}>
            Close
          </Button>
        }
      >
        {selectedActivity && (
          <div className="flex flex-col gap-4">
            <p className="text-xs text-[var(--fg-muted)]">
              {selectedActivity.summary} · by {selectedActivity.actorName}
            </p>
            <div className="flex flex-col gap-3">
              {visibleActivityChanges(selectedActivity.changes).map((change, index) => (
                <div
                  key={`${change.field}-${change.location ?? ""}-${index}`}
                  className="min-w-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3"
                >
                  <span className="text-sm font-medium text-[var(--fg-base)]">
                    {changeLabel(change)}
                  </span>
                  {change.field === "images" || change.kind.startsWith("image_") ? (
                    <ImageChangeValue change={change} />
                  ) : change.field === "sections" ? (
                    <DescriptionChangeValue change={change} />
                  ) : (
                    <span className="mt-1 block break-words text-xs text-[var(--fg-muted)]">
                      {formatValue(change.oldValue)} → {formatValue(change.newValue)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
