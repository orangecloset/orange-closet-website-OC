import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, ChevronRight, Copy, Inbox, Loader2, Search } from "lucide-react";
import { Badge, Button, Container, Header, Input, Tabs, type BadgeColor } from "../components/ui";
import { apiErrorMessage, type Inquiry, type InquiryStatus } from "../lib/api";
import { useInquiries } from "../lib/queries";
import { formatDateTime, timeAgo } from "../lib/utils";
import { parsePrice } from "../lib/receipt";

const SEARCH_DEBOUNCE_MS = 300;

const STATUS_TABS: { key: InquiryStatus; label: string }[] = [
  { key: "open", label: "Open" },
  { key: "handled", label: "Handled" },
  { key: "expired", label: "Expired" },
];

const STATUS_META: Record<InquiryStatus, { label: string; color: BadgeColor }> = {
  open: { label: "Open", color: "green" },
  handled: { label: "Handled", color: "blue" },
  expired: { label: "Expired", color: "orange" },
};

function formatMoney(value: number): string {
  return `₱${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function splitReceipts(receiptNo: string | null): string[] {
  if (!receiptNo) return [];
  return receiptNo
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function summaryTime(inquiry: Inquiry): string {
  if (inquiry.status === "handled" && inquiry.handledAt) {
    return `Handled ${timeAgo(inquiry.handledAt)}`;
  }
  if (inquiry.status === "expired") {
    return `Expired ${timeAgo(inquiry.expiresAt)}`;
  }
  return timeAgo(inquiry.createdAt);
}

export default function InquiriesPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<InquiryStatus>("open");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [expandedRef, setExpandedRef] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!copiedRef) return;
    const timer = window.setTimeout(() => setCopiedRef(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedRef]);

  const inquiriesQuery = useInquiries({ status: tab, search: debouncedSearch, limit: 200 });
  const inquiries = inquiriesQuery.data?.data ?? [];

  const copyRef = async (ref: string) => {
    try {
      await navigator.clipboard.writeText(ref);
      setCopiedRef(ref);
    } catch {
      setCopiedRef(null);
    }
  };

  const loadInSell = (ref: string) => {
    navigate(`/cms-admin/sell?ref=${encodeURIComponent(ref)}`);
  };

  return (
    <div className="flex flex-col gap-y-3">
      <Header title="Inquiries" />

      <Container>
        <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <Tabs
            items={STATUS_TABS}
            active={tab}
            onChange={(key) => {
              setTab(key as InquiryStatus);
              setExpandedRef(null);
            }}
          />
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fg-muted)]" />
            <Input
              value={search}
              onChange={(e) =>
                setSearch(
                  e.target.value
                    .toUpperCase()
                    .replace(/[^A-Z0-9]/g, "")
                    .slice(0, 20)
                )
              }
              placeholder="Search by ref..."
              className="pl-8 font-mono tracking-wide"
              aria-label="Search inquiries by reference"
            />
          </div>
        </div>

        {inquiriesQuery.isPending ? (
          <div className="flex justify-center px-6 py-16">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--fg-muted)]" />
          </div>
        ) : inquiriesQuery.isError ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <p className="text-sm text-[var(--fg-muted)]">
              {apiErrorMessage(inquiriesQuery.error, "Couldn't load inquiries.")}
            </p>
            <Button variant="secondary" size="small" onClick={() => void inquiriesQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : inquiries.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <Inbox className="h-8 w-8 text-[var(--fg-disabled)]" />
            <p className="text-sm text-[var(--fg-muted)]">
              {debouncedSearch
                ? `No inquiries match “${debouncedSearch}”.`
                : `No ${tab} inquiries.`}
            </p>
          </div>
        ) : (
          <div className="flex flex-col">
            {inquiries.map((inquiry) => (
              <InquiryRow
                key={inquiry.ref}
                inquiry={inquiry}
                expanded={expandedRef === inquiry.ref}
                copied={copiedRef === inquiry.ref}
                onToggle={() =>
                  setExpandedRef((current) => (current === inquiry.ref ? null : inquiry.ref))
                }
                onCopy={() => void copyRef(inquiry.ref)}
                onLoadInSell={() => loadInSell(inquiry.ref)}
              />
            ))}
          </div>
        )}
      </Container>
    </div>
  );
}

function InquiryRow({
  inquiry,
  expanded,
  copied,
  onToggle,
  onCopy,
  onLoadInSell,
}: {
  inquiry: Inquiry;
  expanded: boolean;
  copied: boolean;
  onToggle: () => void;
  onCopy: () => void;
  onLoadInSell: () => void;
}) {
  const meta = STATUS_META[inquiry.status];
  const receipts = splitReceipts(inquiry.receiptNo);

  return (
    <div className="border-b border-[var(--border-subtle)] last:border-b-0">
      <div className="flex items-center gap-2 px-4 py-3 sm:gap-3 sm:px-6">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          <ChevronRight
            className={`h-4 w-4 shrink-0 text-[var(--fg-subtle)] transition-transform ${expanded ? "rotate-90" : ""}`}
          />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-semibold tracking-[0.18em] text-[var(--fg-base)]">
                {inquiry.ref}
              </span>
              <Badge color={meta.color} size="2xsmall">
                {meta.label}
              </Badge>
            </span>
            <span className="mt-0.5 block truncate text-xs text-[var(--fg-muted)]">
              {inquiry.itemCount} item{inquiry.itemCount === 1 ? "" : "s"} · {formatMoney(inquiry.totalValue)} ·{" "}
              {summaryTime(inquiry)}
            </span>
          </span>
        </button>
        {inquiry.status === "open" && (
          <Button variant="primary" size="small" className="shrink-0" onClick={onLoadInSell}>
            Load in Sell
          </Button>
        )}
      </div>

      {expanded && (
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[var(--fg-muted)]">
              {inquiry.status === "handled" &&
                `Handled ${inquiry.handledAt ? formatDateTime(inquiry.handledAt) : ""}${inquiry.handledBy ? ` by ${inquiry.handledBy}` : ""}`}
              {inquiry.status === "expired" &&
                `Expired ${formatDateTime(inquiry.expiresAt)} · Created ${formatDateTime(inquiry.createdAt)}`}
              {inquiry.status === "open" &&
                `Created ${formatDateTime(inquiry.createdAt)} · Expires ${formatDateTime(inquiry.expiresAt)}`}
            </p>
            <button
              type="button"
              onClick={onCopy}
              className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-base)] hover:text-[var(--fg-base)]"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy ref"}
            </button>
          </div>

          {receipts.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-[var(--fg-muted)]">
                Receipt{receipts.length > 1 ? "s" : ""}:
              </span>
              {receipts.map((receipt) => (
                <Badge key={receipt} color="grey" size="xsmall" className="font-mono">
                  {receipt}
                </Badge>
              ))}
            </div>
          )}

          <div className="mt-3 divide-y divide-[var(--border-subtle)] rounded-md border border-[var(--border-subtle)] bg-[var(--bg-base)]">
            {inquiry.items.map((item, index) => (
              <div
                key={`${item.productId}-${item.colorName}-${item.size}-${index}`}
                className="flex items-center justify-between gap-3 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm text-[var(--fg-base)]">{item.productName}</p>
                  <p className="truncate text-xs text-[var(--fg-muted)]">
                    {item.colorName}
                    {item.size ? ` / ${item.size}` : ""} · ×{item.quantity}
                  </p>
                </div>
                <span className="shrink-0 text-sm tabular-nums text-[var(--fg-base)]">
                  {formatMoney(parsePrice(item.price) * item.quantity)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
