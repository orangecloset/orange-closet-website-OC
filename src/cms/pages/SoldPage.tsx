import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronDown, ChevronLeft, ChevronRight, Inbox, Loader2, Search, ShoppingBag, X } from "lucide-react";
import { useToast } from "../store/toastContext";
import { useCms } from "../store/cmsContext";
import type { CmsProduct } from "../../data/store-types";
import { formatDateTime, randomString } from "../lib/utils";
import { api, apiErrorMessage, type Inquiry, type SaleInput } from "../lib/api";
import { invalidateInquiries, invalidateProducts, usePagedProducts, useProductSuggestions } from "../lib/queries";
import { parsePrice } from "../lib/receipt";
import { getCmsSession } from "../store/auth";
import { productColorCss } from "../../data/products";
import { Badge, Button, Container, Header, Input, Label, MobileList, Modal, Select, SlideToConfirm } from "../components/ui";

const PAGE_SIZE = 30;
const SEARCH_DEBOUNCE_MS = 350;

const AVAILABILITY_FILTERS = [
  { key: "all", label: "All stock" },
  { key: "available", label: "Available", apiValue: "available" },
  { key: "soldout", label: "Sold out", apiValue: "soldout" },
];

type TicketLine = {
  key: string;
  product: CmsProduct;
  colorIndex: number;
  size: string;
  quantity: number | "";
  itemCode: string;
};

type PendingInquiry = {
  inquiry: Inquiry;
  lines: TicketLine[];
  warnings: string[];
};

function todayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function normalizeRef(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
}

function totalStock(p: CmsProduct): number {
  return p.colors.reduce(
    (sum, c) => sum + (c.sizes ?? []).reduce((s, vs) => s + vs.stock, 0),
    0
  );
}

function stockBadge(stock: number) {
  if (stock <= 0) return <Badge color="red">Sold out</Badge>;
  return <Badge color={stock <= 3 ? "orange" : "grey"}>{stock} in stock</Badge>;
}

function formatPeso(value: number): string {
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

function lineQuantity(line: TicketLine): number {
  return Math.max(1, line.quantity || 1);
}

function lineVariant(line: TicketLine) {
  const color = line.product.colors[line.colorIndex];
  const variant = color?.sizes?.find((vs) => vs.size === line.size);
  return { color, variant };
}

async function buildInquiryTicket(inquiry: Inquiry): Promise<{ lines: TicketLine[]; warnings: string[] }> {
  const productIds = Array.from(new Set(inquiry.items.map((item) => item.productId)));
  const productMap = new Map<string, CmsProduct>();
  for (let i = 0; i < productIds.length; i += 30) {
    const res = await api.getProductsByIds(productIds.slice(i, i + 30));
    for (const p of res.data) productMap.set(p.id, p);
  }

  const warnings: string[] = [];
  const lines: TicketLine[] = [];
  for (const item of inquiry.items) {
    const product = productMap.get(item.productId);
    if (!product) {
      warnings.push(
        `${item.productName} (${item.colorName}${item.size ? ` / ${item.size}` : ""}) is no longer available and was skipped.`
      );
      continue;
    }
    const colorIndex = product.colors.findIndex((c) => c.name === item.colorName);
    const color = colorIndex >= 0 ? product.colors[colorIndex] : undefined;
    let variant = color?.sizes?.find((vs) => vs.size === item.size);
    if (!variant && color && (color.sizes?.length ?? 0) === 1 && !item.size) {
      variant = color.sizes[0];
    }
    if (!color || !variant) {
      warnings.push(
        `${product.name} — ${item.colorName}${item.size ? ` / ${item.size}` : ""} is no longer available and was skipped.`
      );
      continue;
    }
    if (variant.stock <= 0) {
      warnings.push(
        `${product.name} — ${color.name} / ${variant.size} is out of stock (inquiry requested ${item.quantity}).`
      );
    } else if (variant.stock < item.quantity) {
      warnings.push(
        `${product.name} — ${color.name} / ${variant.size}: only ${variant.stock} in stock (inquiry requested ${item.quantity}).`
      );
    }
    const snapshotPrice = parsePrice(item.price);
    const currentPrice = parsePrice(product.price);
    if (Math.abs(snapshotPrice - currentPrice) > 0.004) {
      warnings.push(
        `${product.name}: price changed from ${formatPeso(snapshotPrice)} to ${formatPeso(currentPrice)}.`
      );
    }
    lines.push({
      key: `inq-${inquiry.ref}-${item.productId}-${colorIndex}-${variant.size}-${lines.length}`,
      product,
      colorIndex,
      size: variant.size,
      quantity: item.quantity,
      itemCode: product.itemCode ?? "",
    });
  }
  return { lines, warnings };
}

function InquiryNoticeCard({
  inquiry,
  onDismiss,
}: {
  inquiry: Inquiry;
  onDismiss: () => void;
}) {
  const handled = inquiry.status === "handled";
  const receipts = splitReceipts(inquiry.receiptNo);

  return (
    <div className="rounded-lg bg-[var(--bg-base)] px-4 py-3 shadow-[var(--elevation-card-rest)] sm:px-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge color={handled ? "blue" : "orange"} size="xsmall">
              {handled ? "Handled" : "Expired"}
            </Badge>
            <span className="font-mono text-sm font-semibold tracking-[0.18em] text-[var(--fg-base)]">
              {inquiry.ref}
            </span>
            <span className="text-xs text-[var(--fg-muted)]">
              {handled
                ? `Handled ${inquiry.handledAt ? formatDateTime(inquiry.handledAt) : ""}${inquiry.handledBy ? ` by ${inquiry.handledBy}` : ""}`
                : `Expired ${formatDateTime(inquiry.expiresAt)}`}
            </span>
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
          <p className="mt-1.5 text-xs text-[var(--fg-muted)]">
            {handled
              ? "This inquiry is already handled and read-only."
              : "This inquiry has expired and can no longer be loaded."}
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss inquiry notice"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-subtle)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function SaleTicket({
  idPrefix,
  lines,
  inquiry,
  warnings,
  soldDate,
  paymentMethod,
  customerName,
  customerPhone,
  customerEmail,
  customerOpen,
  total,
  totalUnits,
  recording,
  onSoldDateChange,
  onPaymentMethodChange,
  onCustomerNameChange,
  onCustomerPhoneChange,
  onCustomerEmailChange,
  onToggleCustomer,
  onQuantityChange,
  onRemoveLine,
  onClear,
  onSubmit,
}: {
  idPrefix: string;
  lines: TicketLine[];
  inquiry: Inquiry | null;
  warnings: string[];
  soldDate: string;
  paymentMethod: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  customerOpen: boolean;
  total: number;
  totalUnits: number;
  recording: boolean;
  onSoldDateChange: (value: string) => void;
  onPaymentMethodChange: (value: string) => void;
  onCustomerNameChange: (value: string) => void;
  onCustomerPhoneChange: (value: string) => void;
  onCustomerEmailChange: (value: string) => void;
  onToggleCustomer: () => void;
  onQuantityChange: (key: string, value: number | "") => void;
  onRemoveLine: (key: string) => void;
  onClear: () => void;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
}) {
  if (lines.length === 0) {
    return (
      <div className="flex flex-col">
        <div className="px-4 py-3">
          <h3 className="text-sm font-medium text-[var(--fg-base)]">Current sale</h3>
        </div>
        <div className="flex flex-col items-center gap-2 border-t border-[var(--border-subtle)] px-4 py-10 text-center">
          <ShoppingBag className="h-6 w-6 text-[var(--fg-disabled)]" />
          <p className="text-sm text-[var(--fg-muted)]">No items yet</p>
          <p className="text-xs text-[var(--fg-muted)]">Tap a product to add it to this sale.</p>
        </div>
      </div>
    );
  }

  return (
    <form id={`${idPrefix}-form`} onSubmit={onSubmit} className="flex flex-col">
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <div className="min-w-0">
          {inquiry ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge color="green" size="xsmall">Inquiry</Badge>
              <span
                className="font-mono text-sm font-semibold tracking-[0.18em] text-[var(--fg-base)]"
                title={`Expires ${formatDateTime(inquiry.expiresAt)}`}
              >
                {inquiry.ref}
              </span>
            </div>
          ) : (
            <h3 className="text-sm font-medium text-[var(--fg-base)]">Current sale</h3>
          )}
        </div>
        <button
          type="button"
          onClick={onClear}
          className="shrink-0 rounded-md px-1.5 py-1 text-xs text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]"
        >
          Clear
        </button>
      </div>

      {inquiry && warnings.length > 0 && (
        <div className="mx-4 mb-3 rounded-md border border-orange-300 bg-orange-50 px-3 py-2 text-xs text-[var(--tag-orange-text)]">
          <ul className="list-disc space-y-1 pl-4">
            {warnings.map((warning, index) => (
              <li key={index}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="max-h-[320px] overflow-y-auto border-t border-[var(--border-subtle)]">
        {lines.map((line) => {
          const { color, variant } = lineVariant(line);
          const stock = variant?.stock ?? 0;
          const qty = lineQuantity(line);
          const over = qty > stock;
          return (
            <div key={line.key} className="border-b border-[var(--border-subtle)] px-4 py-3 last:border-b-0">
              <div className="flex items-start gap-3">
                {color?.images[0] ? (
                  <img
                    src={color.images[0]}
                    alt=""
                    className="h-10 w-10 shrink-0 rounded-md object-cover bg-[var(--bg-subtle)]"
                  />
                ) : (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-[var(--bg-subtle)]">
                    <ShoppingBag className="h-4 w-4 text-[var(--fg-disabled)]" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-[var(--fg-base)]">{line.product.name}</p>
                  <p className="truncate text-xs text-[var(--fg-muted)]">
                    {color?.name}
                    {line.size ? ` / ${line.size}` : ""} · {line.product.price}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveLine(line.key)}
                  aria-label={`Remove ${line.product.name}`}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--fg-subtle)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor={`${idPrefix}-qty-${line.key}`}>Qty</Label>
                  <Input
                    id={`${idPrefix}-qty-${line.key}`}
                    type="number"
                    min={1}
                    max={Math.max(1, stock)}
                    value={line.quantity}
                    onChange={(e) => {
                      const value = e.target.value;
                      onQuantityChange(line.key, value === "" ? "" : Number(value));
                    }}
                    className="h-8 w-16 px-1 text-center"
                  />
                </div>
                <span className={`text-xs ${over ? "text-[var(--fg-error)]" : "text-[var(--fg-muted)]"}`}>
                  {over ? `Only ${stock} in stock` : `Stock ${stock}`}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] px-4 py-3">
        <span className="text-xs text-[var(--fg-muted)]">
          {lines.length} item{lines.length === 1 ? "" : "s"} · {totalUnits} unit{totalUnits === 1 ? "" : "s"}
        </span>
        <span className="text-sm font-medium text-[var(--fg-base)]">{formatPeso(total)}</span>
      </div>

      <div className="border-t border-[var(--border-subtle)] px-4 py-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor={`${idPrefix}-date`}>Date sold</Label>
            <Input
              id={`${idPrefix}-date`}
              type="date"
              value={soldDate}
              max={todayIso()}
              onChange={(e) => onSoldDateChange(e.target.value)}
              required
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor={`${idPrefix}-payment`}>Payment</Label>
            <Select
              id={`${idPrefix}-payment`}
              value={paymentMethod}
              onChange={(e) => onPaymentMethodChange(e.target.value)}
              className="mt-1.5"
            >
              <option value="Cash">Cash</option>
              <option value="GCash">GCash</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Other">Other</option>
            </Select>
          </div>
        </div>

        <div className="mt-3">
          <button
            type="button"
            onClick={onToggleCustomer}
            aria-expanded={customerOpen}
            className="flex w-full items-center justify-between rounded-md py-1 text-left text-sm font-medium text-[var(--fg-base)]"
          >
            <span>
              Customer <span className="font-normal text-[var(--fg-muted)]">(optional)</span>
            </span>
            <ChevronDown
              className={`h-4 w-4 text-[var(--fg-muted)] transition-transform ${customerOpen ? "rotate-180" : ""}`}
            />
          </button>
          {customerOpen && (
            <div className="mt-2 flex flex-col gap-3">
              <div>
                <Label htmlFor={`${idPrefix}-customer-name`}>Name</Label>
                <Input
                  id={`${idPrefix}-customer-name`}
                  value={customerName}
                  onChange={(e) => onCustomerNameChange(e.target.value)}
                  placeholder="Walk-in customer"
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label htmlFor={`${idPrefix}-customer-phone`}>Contact number</Label>
                <Input
                  id={`${idPrefix}-customer-phone`}
                  value={customerPhone}
                  onChange={(e) => onCustomerPhoneChange(e.target.value)}
                  placeholder="09XX XXX XXXX"
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label htmlFor={`${idPrefix}-customer-email`}>Email</Label>
                <Input
                  id={`${idPrefix}-customer-email`}
                  type="email"
                  value={customerEmail}
                  onChange={(e) => onCustomerEmailChange(e.target.value)}
                  placeholder="customer@example.com"
                  className="mt-1.5"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-[var(--border-subtle)] px-4 py-3">
        <Button type="submit" variant="primary" size="base" className="w-full" disabled={recording}>
          Record Sale
        </Button>
      </div>
    </form>
  );
}

export default function SoldPage() {
  const { recordBulkSale, types } = useCms();
  const { showToast } = useToast();

  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [availabilityFilter, setAvailabilityFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");

  const [ticketLines, setTicketLines] = useState<TicketLine[]>([]);
  const [activeInquiry, setActiveInquiry] = useState<Inquiry | null>(null);
  const [inquiryWarnings, setInquiryWarnings] = useState<string[]>([]);
  const [inquiryNotice, setInquiryNotice] = useState<Inquiry | null>(null);

  const [addProduct, setAddProduct] = useState<CmsProduct | null>(null);
  const [addColorIndex, setAddColorIndex] = useState(0);
  const [addSize, setAddSize] = useState("");
  const [addQuantity, setAddQuantity] = useState<number | "">(1);
  const [addItemCode, setAddItemCode] = useState("");

  const [soldDate, setSoldDate] = useState(todayIso());
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerOpen, setCustomerOpen] = useState(false);

  const [showConfirm, setShowConfirm] = useState(false);
  const [recording, setRecording] = useState(false);
  const [sliderKey, setSliderKey] = useState(0);
  const [mobileTicketOpen, setMobileTicketOpen] = useState(false);

  const [loadRefOpen, setLoadRefOpen] = useState(false);
  const [loadRefInput, setLoadRefInput] = useState("");
  const [loadingInquiry, setLoadingInquiry] = useState(false);
  const [pendingInquiry, setPendingInquiry] = useState<PendingInquiry | null>(null);
  const loadingInquiryRef = useRef(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const autoLoadedRefRef = useRef<string | null>(null);
  const loadInquiryRef = useRef<(ref: string) => void>(() => undefined);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  const suggestionsQuery = useProductSuggestions(debouncedQuery);
  const suggestions = suggestionsQuery.data?.data ?? [];

  const availabilityApi =
    AVAILABILITY_FILTERS.find((f) => f.key === availabilityFilter)?.apiValue ?? "";

  const productsQuery = usePagedProducts({
    page,
    availability: availabilityApi,
    type: typeFilter,
    limit: PAGE_SIZE,
  });
  const items = useMemo(() => productsQuery.data?.data ?? [], [productsQuery.data]);
  const totalItems = productsQuery.data?.totalItems ?? 0;
  const totalPages = productsQuery.data?.totalPages ?? 1;
  const loading = productsQuery.isPending;

  useEffect(() => {
    setPage(1);
  }, [availabilityFilter, typeFilter]);

  const resetSaleFields = () => {
    setSoldDate(todayIso());
    setPaymentMethod("Cash");
    setCustomerName("");
    setCustomerPhone("");
    setCustomerEmail("");
    setCustomerOpen(false);
  };

  const ticketTotals = useMemo(() => {
    let total = 0;
    let units = 0;
    for (const line of ticketLines) {
      const qty = lineQuantity(line);
      total += parsePrice(line.product.price) * qty;
      units += qty;
    }
    return { total, units };
  }, [ticketLines]);

  const addColor = addProduct?.colors[addColorIndex];
  const addSizes = addColor?.sizes ?? [];
  const addVariant = addSizes.find((vs) => vs.size === addSize);
  const addExistingQty =
    addProduct && addColor && addSize
      ? ticketLines.reduce((sum, line) => {
          if (line.product.id !== addProduct.id || line.size !== addSize) return sum;
          const lineColor = line.product.colors[line.colorIndex];
          return lineColor?.name === addColor.name ? sum + lineQuantity(line) : sum;
        }, 0)
      : 0;
  const addAvailable = Math.max(0, (addVariant?.stock ?? 0) - addExistingQty);

  const openAddProduct = (product: CmsProduct) => {
    if (totalStock(product) <= 0) {
      showToast(`${product.name} is out of stock.`, false, "error");
      return;
    }
    const colorIndex = Math.max(
      0,
      product.colors.findIndex((c) => (c.sizes ?? []).some((vs) => vs.stock > 0))
    );
    const sizes = product.colors[colorIndex]?.sizes ?? [];
    setAddProduct(product);
    setAddColorIndex(colorIndex);
    setAddSize(sizes.length === 1 ? sizes[0].size : "");
    setAddQuantity(1);
    setAddItemCode(product.itemCode ?? "");
  };

  const handleAddSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!addProduct || !addColor || !addVariant) {
      if (addProduct) showToast("Select a size.", false, "error");
      return;
    }
    const quantity = Number(addQuantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      showToast("Enter a valid quantity.", false, "error");
      return;
    }
    if (quantity > addAvailable) {
      showToast(
        addAvailable <= 0
          ? `Only ${addVariant.stock} in stock for ${addColor.name} / ${addVariant.size}.`
          : `Only ${addAvailable} more in stock for ${addColor.name} / ${addVariant.size}.`,
        false,
        "error"
      );
      return;
    }
    const existing = ticketLines.find(
      (line) =>
        line.product.id === addProduct.id &&
        line.size === addVariant.size &&
        line.product.colors[line.colorIndex]?.name === addColor.name
    );
    if (existing) {
      setTicketLines((prev) =>
        prev.map((line) =>
          line.key === existing.key
            ? {
                ...line,
                quantity: lineQuantity(line) + quantity,
                itemCode: addItemCode.trim() || line.itemCode,
              }
            : line
        )
      );
    } else {
      setTicketLines((prev) => [
        ...prev,
        {
          key: `line-${randomString(10)}`,
          product: addProduct,
          colorIndex: addColorIndex,
          size: addVariant.size,
          quantity,
          itemCode: addItemCode.trim(),
        },
      ]);
    }
    setInquiryNotice(null);
    setAddProduct(null);
    setQuery("");
  };

  const updateLineQuantity = (key: string, value: number | "") => {
    setTicketLines((prev) =>
      prev.map((line) => (line.key === key ? { ...line, quantity: value } : line))
    );
  };

  const removeLine = (key: string) => {
    const next = ticketLines.filter((line) => line.key !== key);
    setTicketLines(next);
    if (next.length === 0) {
      setActiveInquiry(null);
      setInquiryWarnings([]);
    }
  };

  const clearTicket = () => {
    setTicketLines([]);
    setActiveInquiry(null);
    setInquiryWarnings([]);
    setShowConfirm(false);
    setMobileTicketOpen(false);
    resetSaleFields();
  };

  const applyInquiry = (inquiry: Inquiry, lines: TicketLine[], warnings: string[]) => {
    resetSaleFields();
    setTicketLines(lines);
    setActiveInquiry(inquiry);
    setInquiryWarnings(warnings);
    setInquiryNotice(null);
    setPendingInquiry(null);
    setLoadRefOpen(false);
    setLoadRefInput("");
    setMobileTicketOpen(false);
  };

  const loadInquiry = async (rawRef: string) => {
    const ref = normalizeRef(rawRef);
    if (!ref) {
      showToast("Enter an inquiry ref.", false, "error");
      return;
    }
    if (loadingInquiryRef.current) return;
    loadingInquiryRef.current = true;
    setLoadingInquiry(true);
    try {
      const inquiry = await api.getInquiry(ref);
      if (inquiry.status === "handled") {
        setInquiryNotice(inquiry);
        setLoadRefOpen(false);
        setLoadRefInput("");
        showToast(`Inquiry ${inquiry.ref} was already handled — it is read-only.`);
        return;
      }
      if (inquiry.status === "expired") {
        setInquiryNotice(inquiry);
        setLoadRefOpen(false);
        setLoadRefInput("");
        showToast(`Inquiry ${inquiry.ref} has expired.`, false, "error");
        return;
      }
      if (activeInquiry?.ref === inquiry.ref && ticketLines.length > 0) {
        setLoadRefOpen(false);
        setLoadRefInput("");
        showToast(`Inquiry ${inquiry.ref} is already loaded.`);
        return;
      }

      const { lines, warnings } = await buildInquiryTicket(inquiry);
      if (lines.length === 0) {
        showToast(
          warnings[0] ?? "None of the items in this inquiry are available anymore.",
          false,
          "error"
        );
        return;
      }
      if (ticketLines.length > 0) {
        setPendingInquiry({ inquiry, lines, warnings });
        setLoadRefOpen(false);
        setLoadRefInput("");
        return;
      }
      applyInquiry(inquiry, lines, warnings);
      showToast(
        `Inquiry ${inquiry.ref} loaded${warnings.length > 0 ? " — review warnings" : ""}.`
      );
    } catch (err) {
      console.error("[cms] failed to load inquiry", err);
      showToast(
        apiErrorMessage(err, "Couldn't load that inquiry. Check the ref and try again."),
        false,
        "error"
      );
    } finally {
      loadingInquiryRef.current = false;
      setLoadingInquiry(false);
    }
  };

  loadInquiryRef.current = (ref: string) => {
    void loadInquiry(ref);
  };

  const refParam = searchParams.get("ref");
  useEffect(() => {
    if (!refParam) {
      autoLoadedRefRef.current = null;
      return;
    }
    const normalized = normalizeRef(refParam);
    if (!normalized || autoLoadedRefRef.current === normalized) return;
    autoLoadedRefRef.current = normalized;
    loadInquiryRef.current(normalized);
    setSearchParams(
      (prev) => {
        if (!prev.has("ref")) return prev;
        const next = new URLSearchParams(prev);
        next.delete("ref");
        return next;
      },
      { replace: true }
    );
  }, [refParam, setSearchParams]);

  const handleRecordSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (ticketLines.length === 0) return;
    const totals = new Map<string, number>();
    for (const line of ticketLines) {
      const { color, variant } = lineVariant(line);
      if (!color || !variant) {
        showToast(`Select a size for ${line.product.name}.`, false, "error");
        return;
      }
      if (variant.stock <= 0) {
        showToast(
          `${line.product.name} — ${color.name} / ${variant.size} is out of stock.`,
          false,
          "error"
        );
        return;
      }
      const key = `${line.product.id}::${color.name}::${variant.size}`;
      const total = (totals.get(key) ?? 0) + lineQuantity(line);
      totals.set(key, total);
      if (total > variant.stock) {
        showToast(
          `Only ${variant.stock} in stock for ${color.name} / ${variant.size}.`,
          false,
          "error"
        );
        return;
      }
    }
    setMobileTicketOpen(false);
    setShowConfirm(true);
  };

  const finalizeSale = async () => {
    if (ticketLines.length === 0) return;
    setRecording(true);
    try {
      const soldAt = new Date(`${soldDate}T12:00:00`).toISOString();
      const soldBy = getCmsSession()?.user?.name;
      const inputs: SaleInput[] = ticketLines.map((line) => {
        const { color, variant } = lineVariant(line);
        return {
          id: `rs-${randomString(8)}`,
          productId: line.product.id,
          productName: line.product.name,
          productImage: color?.images[0] || undefined,
          colorName: color?.name ?? "",
          size: variant?.size ?? line.size,
          quantity: lineQuantity(line),
          price: line.product.price,
          soldAt,
          soldBy,
          paymentMethod,
          customerName: customerName.trim() || undefined,
          customerPhone: customerPhone.trim() || undefined,
          customerEmail: customerEmail.trim() || undefined,
          itemCode: line.itemCode.trim() || undefined,
        };
      });
      const inquiry = activeInquiry;
      const inquiryRef = inquiry?.ref;
      const created = await recordBulkSale(inputs, inquiryRef);
      if (inquiry && inquiryRef) {
        const receiptNo =
          created
            .map((sale) => sale.receiptNo)
            .filter((value): value is string => Boolean(value))
            .join(", ") || null;
        setInquiryNotice({
          ...inquiry,
          status: "handled",
          handledAt: new Date().toISOString(),
          handledBy: soldBy ?? null,
          receiptNo,
        });
        invalidateInquiries();
      } else {
        setInquiryNotice(null);
      }
      showToast(
        inquiryRef
          ? `Inquiry ${inquiryRef} handled — ${created.length} sale${created.length === 1 ? "" : "s"} recorded.`
          : `${created.length} sale${created.length === 1 ? "" : "s"} recorded — stock updated.`
      );
      setShowConfirm(false);
      setTicketLines([]);
      setActiveInquiry(null);
      setInquiryWarnings([]);
      setMobileTicketOpen(false);
      resetSaleFields();
      invalidateProducts();
    } catch (err) {
      console.error("[cms] failed to record sales", err);
      showToast(
        apiErrorMessage(err, "Couldn't record the sale. Please try again."),
        false,
        "error"
      );
      setSliderKey((key) => key + 1);
    } finally {
      setRecording(false);
    }
  };

  const renderTicket = (idPrefix: string) => (
    <SaleTicket
      idPrefix={idPrefix}
      lines={ticketLines}
      inquiry={activeInquiry}
      warnings={inquiryWarnings}
      soldDate={soldDate}
      paymentMethod={paymentMethod}
      customerName={customerName}
      customerPhone={customerPhone}
      customerEmail={customerEmail}
      customerOpen={customerOpen}
      total={ticketTotals.total}
      totalUnits={ticketTotals.units}
      recording={recording}
      onSoldDateChange={setSoldDate}
      onPaymentMethodChange={setPaymentMethod}
      onCustomerNameChange={setCustomerName}
      onCustomerPhoneChange={setCustomerPhone}
      onCustomerEmailChange={setCustomerEmail}
      onToggleCustomer={() => setCustomerOpen((open) => !open)}
      onQuantityChange={updateLineQuantity}
      onRemoveLine={removeLine}
      onClear={clearTicket}
      onSubmit={handleRecordSubmit}
    />
  );

  const hasTicket = ticketLines.length > 0;

  return (
    <div className={`flex flex-col gap-y-3 ${hasTicket ? "pb-20 lg:pb-0" : ""}`}>
      <Header
        title="Sell"
        actions={
          <Button
            variant="secondary"
            size="header"
            className="w-full sm:w-auto"
            onClick={() => {
              setLoadRefInput("");
              setLoadRefOpen(true);
            }}
            disabled={loadingInquiry}
          >
            <Inbox className="h-4 w-4" />
            Load ref
          </Button>
        }
      />

      {inquiryNotice && (
        <InquiryNoticeCard inquiry={inquiryNotice} onDismiss={() => setInquiryNotice(null)} />
      )}

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Container className="min-w-0">
          <div className="flex flex-col gap-2 px-4 py-3 sm:px-6 md:flex-row md:items-center">
            <div className="relative z-20 flex-1">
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
                <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-[420px] overflow-y-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-base)] shadow-[var(--elevation-flyout)]">
                  {suggestions.length > 0 ? (
                    suggestions.map((p) => {
                      const thumb = p.colors[0]?.images[0];
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            openAddProduct(p);
                            setQuery("");
                          }}
                          className="flex w-full items-center gap-3 border-b border-[var(--border-subtle)] px-3 py-2 text-left transition-colors last:border-b-0 hover:bg-[var(--bg-subtle-hover)]"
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
                            <span className="block truncate text-xs text-[var(--fg-muted)]">{p.price}</span>
                          </span>
                          {stockBadge(totalStock(p))}
                        </button>
                      );
                    })
                  ) : (
                    <p className="px-3 py-2.5 text-sm text-[var(--fg-muted)]">No products found</p>
                  )}
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 md:flex md:items-center">
              <Select
                value={availabilityFilter}
                onChange={(e) => setAvailabilityFilter(e.target.value)}
                aria-label="Stock availability"
                className="w-full md:w-36"
              >
                {AVAILABILITY_FILTERS.map((filter) => (
                  <option key={filter.key} value={filter.key}>
                    {filter.label}
                  </option>
                ))}
              </Select>
              <Select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                aria-label="Product type"
                className="w-full md:w-40"
              >
                <option value="all">All types</option>
                {types.map((type) => (
                  <option key={type.slug} value={type.slug}>
                    {type.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="hidden md:block">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--fg-muted)]">
                  <th className="px-6 py-2.5 font-medium">Product</th>
                  <th className="w-32 px-6 py-2.5 font-medium">Price</th>
                  <th className="w-28 px-6 py-2.5 font-medium">Stock</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={3} className="px-6 py-12 text-center">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin text-[var(--fg-muted)]" />
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-6 py-12 text-center text-sm text-[var(--fg-muted)]">
                      No products found
                    </td>
                  </tr>
                ) : (
                  items.map((p) => {
                    const thumb = p.colors[0]?.images[0];
                    return (
                      <tr
                        key={p.id}
                        onClick={() => openAddProduct(p)}
                        className="cursor-pointer border-b border-[var(--border-subtle)] transition-colors last:border-b-0 hover:bg-[var(--bg-subtle-hover)]"
                      >
                        <td className="px-6 py-3">
                          <div className="flex items-center gap-3">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt=""
                                className="h-10 w-10 shrink-0 rounded object-cover bg-[var(--bg-subtle)]"
                              />
                            ) : (
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-[var(--bg-subtle)]">
                                <ShoppingBag className="h-4 w-4 text-[var(--fg-disabled)]" />
                              </div>
                            )}
                            <p className="min-w-0 truncate text-sm text-[var(--fg-base)]">{p.name}</p>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-6 py-3 text-sm text-[var(--fg-base)]">{p.price}</td>
                        <td className="whitespace-nowrap px-6 py-3">{stockBadge(totalStock(p))}</td>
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
              <p className="px-4 py-12 text-center text-sm text-[var(--fg-muted)]">No products found</p>
            )}
            {items.map((p) => {
              const thumb = p.colors[0]?.images[0];
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => openAddProduct(p)}
                  className="flex w-full items-center gap-3 p-4 text-left transition-colors active:opacity-70"
                >
                  {thumb ? (
                    <img
                      src={thumb}
                      alt=""
                      className="h-12 w-12 shrink-0 rounded-md object-cover bg-[var(--bg-subtle)]"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-[var(--bg-subtle)]">
                      <ShoppingBag className="h-4 w-4 text-[var(--fg-disabled)]" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[var(--fg-base)]">{p.name}</p>
                    <p className="text-xs text-[var(--fg-muted)]">{p.price}</p>
                  </div>
                  {stockBadge(totalStock(p))}
                  <ChevronRight className="h-4 w-4 shrink-0 text-[var(--fg-disabled)]" />
                </button>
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

        <aside className="hidden lg:sticky lg:top-0 lg:block lg:max-h-[calc(100dvh-4.5rem)] lg:overflow-y-auto">
          <div className="rounded-lg bg-[var(--bg-base)] shadow-[var(--elevation-card-rest)]">
            {renderTicket("desktop-ticket")}
          </div>
        </aside>
      </div>

      {hasTicket && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-[var(--border-base)] bg-[var(--bg-base)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[var(--elevation-flyout)] lg:hidden">
          <button
            type="button"
            onClick={() => setMobileTicketOpen(true)}
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
          >
            <ShoppingBag className="h-5 w-5 shrink-0 text-[var(--fg-muted)]" />
            <span className="min-w-0">
              <span className="block text-xs text-[var(--fg-muted)]">
                {activeInquiry ? `Inquiry ${activeInquiry.ref}` : "Current sale"} · {ticketLines.length} item
                {ticketLines.length === 1 ? "" : "s"}
              </span>
              <span className="block truncate text-sm font-medium text-[var(--fg-base)]">
                {formatPeso(ticketTotals.total)}
              </span>
            </span>
          </button>
          <Button variant="primary" size="base" onClick={() => setMobileTicketOpen(true)}>
            Review
          </Button>
        </div>
      )}

      <Modal
        open={!!addProduct}
        onClose={() => setAddProduct(null)}
        title={addProduct?.name ?? "Add item"}
        footer={
          <>
            <Button variant="secondary" size="small" onClick={() => setAddProduct(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="small"
              type="submit"
              form="add-item-form"
              disabled={!addVariant || addAvailable <= 0}
            >
              Add to sale
            </Button>
          </>
        }
      >
        {addProduct && (
          <form id="add-item-form" onSubmit={handleAddSubmit} className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
              {addColor?.images[0] ? (
                <img
                  src={addColor.images[0]}
                  alt=""
                  className="h-14 w-14 shrink-0 rounded-md object-cover bg-[var(--bg-subtle)]"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-[var(--bg-subtle)]">
                  <ShoppingBag className="h-5 w-5 text-[var(--fg-disabled)]" />
                </div>
              )}
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-[var(--fg-base)]">{addProduct.name}</p>
                <p className="text-xs text-[var(--fg-muted)]">{addProduct.price}</p>
              </div>
            </div>

            <div>
              <p className="mb-2 text-sm font-medium text-[var(--fg-base)]">Colour</p>
              <div className="flex flex-wrap items-center gap-2.5">
                {addProduct.colors.map((color, index) => {
                  const colorStock = (color.sizes ?? []).reduce((sum, vs) => sum + vs.stock, 0);
                  const empty = colorStock <= 0;
                  return (
                    <button
                      key={color.name}
                      type="button"
                      onClick={() => {
                        if (empty) return;
                        setAddColorIndex(index);
                        const nextSizes = addProduct.colors[index]?.sizes ?? [];
                        setAddSize(
                          nextSizes.length === 1
                            ? nextSizes[0].size
                            : nextSizes.some((s) => s.size === addSize)
                              ? addSize
                              : ""
                        );
                        setAddQuantity(1);
                      }}
                      disabled={empty}
                      title={`${color.name} — ${colorStock} in stock`}
                      className={`h-8 w-8 rounded-full border transition-all ${
                        empty
                          ? "cursor-not-allowed border-[var(--border-subtle)] opacity-40"
                          : index === addColorIndex
                            ? "border-[var(--fg-base)] ring-1 ring-[var(--fg-base)] ring-offset-2"
                            : "border-[var(--border-base)] hover:border-[var(--fg-base)]"
                      }`}
                      style={{ background: productColorCss(color) }}
                    />
                  );
                })}
              </div>
              {addColor && (
                <p className="mt-2 text-xs text-[var(--fg-muted)]">
                  {addColor.name}: {addSizes.reduce((sum, vs) => sum + vs.stock, 0)} in stock
                </p>
              )}
            </div>

            {addSizes.length > 1 && (
              <div>
                <p className="mb-2 text-sm font-medium text-[var(--fg-base)]">
                  Size{addSize ? `: ${addSize}` : ""}
                </p>
                <div className="flex flex-wrap gap-2.5">
                  {addSizes.map((vs) => {
                    const out = vs.stock <= 0;
                    const selected = vs.size === addSize;
                    return (
                      <button
                        key={vs.size}
                        type="button"
                        onClick={() => {
                          if (out) return;
                          setAddSize(vs.size);
                          setAddQuantity(1);
                        }}
                        disabled={out}
                        title={out ? "Sold out" : `${vs.stock} in stock`}
                        className={`min-w-[3.5rem] rounded-md border px-4 py-2.5 text-sm font-medium transition-all ${
                          out
                            ? "cursor-not-allowed border-[var(--border-subtle)] bg-[var(--bg-disabled)] text-[var(--fg-disabled)] line-through"
                            : selected
                              ? "border-[var(--fg-base)] bg-[var(--fg-base)] text-[var(--fg-on-color)]"
                              : "border-[var(--border-base)] hover:border-[var(--fg-base)]"
                        }`}
                      >
                        {vs.size}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {addVariant && (
              <div className="flex flex-col gap-3">
                <div>
                  <Label htmlFor="add-item-qty">Quantity</Label>
                  <Input
                    id="add-item-qty"
                    type="number"
                    min={1}
                    max={Math.max(1, addAvailable)}
                    value={addQuantity}
                    onChange={(e) => {
                      const value = e.target.value;
                      setAddQuantity(value === "" ? "" : Number(value));
                    }}
                    className="mt-1.5 w-full sm:w-32"
                  />
                  <p
                    className={`mt-1.5 text-xs ${
                      addAvailable <= 0 ? "text-[var(--fg-error)]" : "text-[var(--fg-muted)]"
                    }`}
                  >
                    {addAvailable <= 0
                      ? `All ${addVariant.stock} in stock already in ticket.`
                      : `${addAvailable} available${addExistingQty > 0 ? ` · ${addExistingQty} in ticket` : ""}`}
                  </p>
                </div>
                <div>
                  <Label htmlFor="add-item-code">Item Code</Label>
                  <Input
                    id="add-item-code"
                    value={addItemCode}
                    maxLength={200}
                    onChange={(e) => setAddItemCode(e.target.value)}
                    placeholder="oc#213889798123"
                    className="mt-1.5"
                  />
                </div>
              </div>
            )}
          </form>
        )}
      </Modal>

      <Modal
        open={mobileTicketOpen && hasTicket}
        onClose={() => setMobileTicketOpen(false)}
        title="Current sale"
      >
        <div className="-mx-4 -my-4 sm:-mx-6">{renderTicket("mobile-ticket")}</div>
      </Modal>

      <Modal
        open={loadRefOpen}
        onClose={() => {
          if (!loadingInquiry) {
            setLoadRefOpen(false);
            setLoadRefInput("");
          }
        }}
        title="Load inquiry"
        description="Enter the ref from the customer's message."
        footer={
          <>
            <Button
              variant="secondary"
              size="small"
              onClick={() => {
                setLoadRefOpen(false);
                setLoadRefInput("");
              }}
              disabled={loadingInquiry}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="small"
              type="submit"
              form="load-ref-form"
              disabled={!loadRefInput.trim() || loadingInquiry}
            >
              {loadingInquiry ? <Loader2 className="h-4 w-4 animate-spin" /> : "Load inquiry"}
            </Button>
          </>
        }
      >
        <form
          id="load-ref-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!loadRefInput.trim() || loadingInquiry) return;
            void loadInquiry(loadRefInput);
          }}
        >
          <Label htmlFor="load-ref-input">Inquiry ref</Label>
          <Input
            id="load-ref-input"
            value={loadRefInput}
            onChange={(e) => setLoadRefInput(normalizeRef(e.target.value))}
            placeholder="K7M2QX"
            maxLength={6}
            autoComplete="off"
            spellCheck={false}
            autoFocus
            disabled={loadingInquiry}
            className="mt-1.5 w-full font-mono uppercase tracking-[0.3em]"
          />
        </form>
      </Modal>

      <Modal
        open={!!pendingInquiry}
        onClose={() => setPendingInquiry(null)}
        title="Replace current sale?"
        description={
          pendingInquiry
            ? `Loading inquiry ${pendingInquiry.inquiry.ref} will replace the ${ticketLines.length} item${ticketLines.length === 1 ? "" : "s"} currently in this ticket.`
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" size="small" onClick={() => setPendingInquiry(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="small"
              onClick={() => {
                if (!pendingInquiry) return;
                applyInquiry(pendingInquiry.inquiry, pendingInquiry.lines, pendingInquiry.warnings);
                showToast(
                  `Inquiry ${pendingInquiry.inquiry.ref} loaded${pendingInquiry.warnings.length > 0 ? " — review warnings" : ""}.`
                );
              }}
            >
              Replace ticket
            </Button>
          </>
        }
      >
        {pendingInquiry && (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-[var(--fg-muted)]">
              New ticket: {pendingInquiry.lines.length} item{pendingInquiry.lines.length === 1 ? "" : "s"} from inquiry{" "}
              <span className="font-mono font-medium text-[var(--fg-base)]">{pendingInquiry.inquiry.ref}</span>.
            </p>
            {pendingInquiry.warnings.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-xs text-[var(--tag-orange-text)]">
                {pendingInquiry.warnings.map((warning, index) => (
                  <li key={index}>{warning}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={showConfirm}
        onClose={() => {
          if (!recording) setShowConfirm(false);
        }}
        title={ticketLines.length === 1 ? "Confirm this sale?" : `Confirm ${ticketLines.length} sales?`}
        description="This will deduct stock from each item and record the sale permanently."
        footer={
          <>
            <Button
              variant="secondary"
              size="small"
              onClick={() => setShowConfirm(false)}
              disabled={recording}
            >
              Cancel
            </Button>
            <SlideToConfirm
              key={`confirm-${sliderKey}`}
              onConfirm={() => void finalizeSale()}
              disabled={recording}
              label="Slide to confirm sale"
              confirmedLabel="Sale recorded"
              className="min-w-0 flex-1"
            />
          </>
        }
      >
        <p className="mb-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--fg-muted)]">
          Confirming will record {ticketLines.length === 1 ? "the sale" : `${ticketLines.length} sales`} and update stock.
        </p>
        {activeInquiry && (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Badge color="green" size="xsmall">Inquiry</Badge>
            <span className="font-mono text-sm font-semibold tracking-[0.18em] text-[var(--fg-base)]">
              {activeInquiry.ref}
            </span>
          </div>
        )}
        <div className="flex flex-col divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)]">
          {ticketLines.map((line) => {
            const { color, variant } = lineVariant(line);
            const qty = lineQuantity(line);
            const total = parsePrice(line.product.price) * qty;
            return (
              <div key={line.key} className="flex items-center gap-3 py-2.5">
                {color?.images[0] ? (
                  <img
                    src={color.images[0]}
                    alt=""
                    className="h-12 w-12 shrink-0 rounded-md object-cover bg-[var(--bg-subtle)]"
                  />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-[var(--bg-subtle)]">
                    <ShoppingBag className="h-5 w-5 text-[var(--fg-disabled)]" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-[var(--fg-base)]">{line.product.name}</p>
                  <p className="text-xs text-[var(--fg-muted)]">
                    {color?.name} · {variant?.size ?? line.size} · ×{qty}
                  </p>
                </div>
                <span className="ml-auto whitespace-nowrap text-sm font-medium text-[var(--fg-base)]">
                  {formatPeso(total)}
                </span>
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex items-center justify-between gap-4 text-sm">
          <span className="text-[var(--fg-muted)]">
            Total ({ticketLines.length} item{ticketLines.length === 1 ? "" : "s"})
          </span>
          <span className="font-medium text-[var(--fg-base)]">{formatPeso(ticketTotals.total)}</span>
        </div>
        <dl className="mt-3 flex flex-col gap-1.5 text-[13px]">
          <div className="flex justify-between gap-4">
            <dt className="text-[var(--fg-muted)]">Date sold</dt>
            <dd className="text-[var(--fg-base)]">{soldDate}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-[var(--fg-muted)]">Payment method</dt>
            <dd className="text-[var(--fg-base)]">{paymentMethod}</dd>
          </div>
          {customerName.trim() && (
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--fg-muted)]">Customer</dt>
              <dd className="text-[var(--fg-base)]">{customerName.trim()}</dd>
            </div>
          )}
          {customerPhone.trim() && (
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--fg-muted)]">Contact no.</dt>
              <dd className="text-[var(--fg-base)]">{customerPhone.trim()}</dd>
            </div>
          )}
          {customerEmail.trim() && (
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--fg-muted)]">Email</dt>
              <dd className="text-[var(--fg-base)]">{customerEmail.trim()}</dd>
            </div>
          )}
        </dl>
      </Modal>
    </div>
  );
}
