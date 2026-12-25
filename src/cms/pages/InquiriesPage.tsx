import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  RefreshCw,
  Search,
  ShoppingBag,
} from "lucide-react";
import {
  Badge,
  Button,
  Container,
  Header,
  Input,
  Tabs,
  type BadgeColor,
} from "../components/ui";
import { apiErrorMessage, type Inquiry, type InquiryStatus } from "../lib/api";
import { invalidateInquiries, useInquiries } from "../lib/queries";
import { formatDateTime, timeAgo } from "../lib/utils";
import { parsePrice } from "../lib/receipt";

const SEARCH_DEBOUNCE_MS = 300;

const STATUS_TABS: { key: InquiryStatus | "all"; label: string }[] = [
  { key: "all", label: "All" },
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

export default function InquiriesPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<InquiryStatus | "all">("all");
  const [refInput, setRefInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [copiedRef, setCopiedRef] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedSearch(refInput.trim()),
      SEARCH_DEBOUNCE_MS
    );
    return () => window.clearTimeout(timer);
  }, [refInput]);

  useEffect(() => {
    if (!copiedRef) return;
    const timer = window.setTimeout(() => setCopiedRef(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedRef]);

  const params = { status: tab, search: debouncedSearch, limit: 200 };
  const inquiriesQuery = useInquiries(params);
  const inquiries = inquiriesQuery.data?.data ?? [];

  const refresh = () => {
    void invalidateInquiries();
  };

  const copyRef = async (ref: string) => {
    try {
      await navigator.clipboard.writeText(ref);
      setCopiedRef(ref);
    } catch {
      /* ignore clipboard errors */
    }
  };

  const loadInSell = (ref: string) => {
    navigate(`/cms-admin/sell?ref=${encodeURIComponent(ref)}`);
  };

  return (
    <div className="flex flex-col gap-y-3">
      <Header
        title="Inquiries"
        subtitle="Customer bag inquiries. Open inquiries can be loaded into Sell."
        actions={
          <Button
            variant="secondary"
            size="header"
            onClick={refresh}
            disabled={inquiriesQuery.isFetching}
          >
            <RefreshCw
              className={`h-4 w-4 ${inquiriesQuery.isFetching ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
        }
      />

      <Container>
        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <Tabs
            items={STATUS_TABS}
            active={tab}
            onChange={(key) => setTab(key as InquiryStatus | "all")}
          />
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fg-muted)]" />
            <Input
              value={refInput}
              onChange={(e) =>
                setRefInput(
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
            <Button variant="secondary" size="small" onClick={refresh}>
              Try again
            </Button>
          </div>
        ) : inquiries.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <ShoppingBag className="h-8 w-8 text-[var(--fg-disabled)]" />
            <p className="text-sm text-[var(--fg-muted)]">
              {debouncedSearch
                ? `No inquiries match “${debouncedSearch}”.`
                : tab === "all"
                  ? "No inquiries yet."
                  : `No ${tab} inquiries.`}
            </p>
          </div>
        ) : (
          <div className="flex flex-col">
            {inquiries.map((inquiry) => (
              <InquiryCard
                key={inquiry.ref}
                inquiry={inquiry}
                copied={copiedRef === inquiry.ref}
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

function InquiryCard({
  inquiry,
  copied,
  onCopy,
  onLoadInSell,
}: {
  inquiry: Inquiry;
  copied: boolean;
  onCopy: () => void;
  onLoadInSell: () => void;
}) {
  const meta = STATUS_META[inquiry.status];
  const receipts = splitReceipts(inquiry.receiptNo);

  return (
    <div className="border-b border-[var(--border-subtle)] p-4 last:border-b-0 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge color={meta.color} size="xsmall">
            {meta.label}
          </Badge>
          <span className="font-mono text-sm font-semibold tracking-[0.18em] text-[var(--fg-base)]">
            {inquiry.ref}
          </span>
          <button
            type="button"
            onClick={onCopy}
            aria-label={`Copy inquiry ref ${inquiry.ref}`}
            title="Copy ref"
            className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--fg-subtle)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-green-600" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </button>
          <StatusDetail inquiry={inquiry} receipts={receipts} />
        </div>

        <div className="flex items-center gap-2">
          {inquiry.status === "open" ? (
            <Button variant="primary" size="small" onClick={onLoadInSell}>
              Load in Sell
            </Button>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs text-[var(--fg-muted)]">
              {inquiry.status === "handled" ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Read-only
                </>
              ) : (
                <>
                  <Ban className="h-3.5 w-3.5" />
                  No longer valid
                </>
              )}
            </span>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-col divide-y divide-[var(--border-subtle)] rounded-md border border-[var(--border-subtle)]">
        {inquiry.items.map((item, index) => (
          <div
            key={`${item.productId}::${item.colorName}::${item.size}::${index}`}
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

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fg-muted)]">
        <span>
          {inquiry.itemCount} item{inquiry.itemCount === 1 ? "" : "s"} ·{" "}
          {inquiry.totalUnits} unit{inquiry.totalUnits === 1 ? "" : "s"}
        </span>
        <span className="text-sm font-medium tabular-nums text-[var(--fg-base)]">
          Total: {formatMoney(inquiry.totalValue)}
        </span>
      </div>
    </div>
  );
}

function StatusDetail({
  inquiry,
  receipts,
}: {
  inquiry: Inquiry;
  receipts: string[];
}) {
  if (inquiry.status === "handled") {
    return (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--fg-muted)]">
        <span className="inline-flex items-center gap-1">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Handled {inquiry.handledAt ? formatDateTime(inquiry.handledAt) : ""}
          {inquiry.handledBy ? ` by ${inquiry.handledBy}` : ""}
        </span>
        {receipts.length > 0 && (
          <span className="flex flex-wrap items-center gap-1">
            Receipt{receipts.length > 1 ? "s" : ""}:
            {receipts.map((receipt) => (
              <Badge key={receipt} color="grey" size="xsmall" className="font-mono">
                {receipt}
              </Badge>
            ))}
          </span>
        )}
        <span>· Created {formatDateTime(inquiry.createdAt)}</span>
      </span>
    );
  }

  if (inquiry.status === "expired") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-[var(--fg-muted)]">
        <Clock className="h-3.5 w-3.5" />
        Expired {formatDateTime(inquiry.expiresAt)} · Created{" "}
        {formatDateTime(inquiry.createdAt)}
      </span>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 text-xs text-[var(--fg-muted)]">
      <span>Created {formatDateTime(inquiry.createdAt)} ({timeAgo(inquiry.createdAt)})</span>
      <span>· Expires {formatDateTime(inquiry.expiresAt)}</span>
    </span>
  );
}
