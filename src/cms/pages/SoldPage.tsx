import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Download, History, Inbox, Loader2, Search, ShoppingBag, X } from "lucide-react";
import { useToast } from "../store/toastContext";
import { useCms } from "../store/cmsContext";
import type { CmsProduct, RecentSale } from "../../data/store-types";
import { randomString } from "../lib/utils";
import { api, apiErrorMessage, type Inquiry, type SaleInput } from "../lib/api";
import { invalidateProducts, usePagedProducts, useProductSuggestions } from "../lib/queries";
import { usePersistentState } from "../lib/persistedState";
import { downloadReceiptPdf, parsePrice, type ReceiptData } from "../lib/receipt";
import { getCmsSession } from "../store/auth";
import { productColorCss, variantImage } from "../../data/products";
import { Badge, Button, Container, Header, Input, Label, MobileList, Modal, Select, SlideToConfirm } from "../components/ui";

const PAGE_SIZE = 30;
const SEARCH_DEBOUNCE_MS = 350;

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

function SaleTicket({
  idPrefix,
  desktop,
  lines,
  inquiry,
  warnings,
  soldDate,
  paymentMethod,
  customerName,
  customerPhone,
  customerEmail,
  total,
  totalUnits,
  recording,
  onSoldDateChange,
  onPaymentMethodChange,
  onCustomerNameChange,
  onCustomerPhoneChange,
  onCustomerEmailChange,
  onQuantityChange,
  onRemoveLine,
  onPreviewImage,
  onSubmit,
}: {
  idPrefix: string;
  desktop: boolean;
  lines: TicketLine[];
  inquiry: Inquiry | null;
  warnings: string[];
  soldDate: string;
  paymentMethod: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  total: number;
  totalUnits: number;
  recording: boolean;
  onSoldDateChange: (value: string) => void;
  onPaymentMethodChange: (value: string) => void;
  onCustomerNameChange: (value: string) => void;
  onCustomerPhoneChange: (value: string) => void;
  onCustomerEmailChange: (value: string) => void;
  onQuantityChange: (key: string, value: number | "") => void;
  onRemoveLine: (key: string) => void;
  onPreviewImage: (url: string) => void;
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
    <form
      id={`${idPrefix}-form`}
      onSubmit={onSubmit}
      className={desktop ? "flex min-h-0 flex-1 flex-col" : "flex flex-col"}
    >
      {(inquiry || desktop) && (
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="min-w-0">
            {inquiry ? (
              <div className="flex flex-wrap items-center gap-2">
                <Badge color="green" size="xsmall">Inquiry</Badge>
                <span className="font-mono text-sm font-semibold tracking-[0.18em] text-[var(--fg-base)]">
                  {inquiry.ref}
                </span>
              </div>
            ) : (
              desktop && <h3 className="text-sm font-medium text-[var(--fg-base)]">Current sale</h3>
            )}
          </div>
        </div>
      )}

      <div className={desktop ? "slim-scrollbar min-h-0 flex-1 overflow-y-auto" : ""}>
        {inquiry && warnings.length > 0 && (
          <div className="mx-4 mt-3 rounded-md border border-orange-300 bg-orange-50 px-3 py-2 text-xs text-[var(--tag-orange-text)] sm:mx-6 lg:mx-4">
            <ul className="list-disc space-y-1 pl-4">
              {warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="divide-y divide-[var(--border-subtle)]">
          {lines.map((line) => {
            const { color, variant } = lineVariant(line);
            const stock = variant?.stock ?? 0;
            const qty = lineQuantity(line);
            const over = qty > stock;
            const lineImage = variantImage(color, variant?.size ?? line.size);
            return (
              <div key={line.key} className="px-4 py-3 sm:px-6 lg:px-4">
                <div className="flex items-start gap-3">
                  {lineImage ? (
                    <button
                      type="button"
                      onClick={() => onPreviewImage(lineImage)}
                      title="Click to preview"
                      aria-label={`Preview ${line.product.name} image`}
                      className="shrink-0 cursor-zoom-in overflow-hidden rounded-md outline-none transition-shadow hover:ring-2 hover:ring-[var(--border-base)] focus-visible:ring-2 focus-visible:ring-[var(--fg-base)]"
                    >
                      <img
                        src={lineImage}
                        alt=""
                        className="h-10 w-10 rounded-md object-cover bg-[var(--bg-subtle)] transition-transform duration-200 hover:scale-105"
                      />
                    </button>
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

        <div className="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] px-4 py-3 sm:px-6 lg:px-4">
          <span className="text-xs text-[var(--fg-muted)]">
            {lines.length} item{lines.length === 1 ? "" : "s"} · {totalUnits} unit{totalUnits === 1 ? "" : "s"}
          </span>
          <span className="text-sm font-medium text-[var(--fg-base)]">{formatPeso(total)}</span>
        </div>

        <div className="border-t border-[var(--border-subtle)] px-4 py-3 sm:px-6 lg:px-4">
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

          <div className="mt-3 flex flex-col gap-3">
            <p className="text-sm font-medium text-[var(--fg-base)]">Customer</p>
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
        </div>
      </div>

      {desktop && (
        <div className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-base)] px-4 py-3">
          <Button type="submit" variant="primary" size="base" className="w-full" disabled={recording}>
            {recording ? <Loader2 className="h-4 w-4 animate-spin" /> : "Record Sale"}
          </Button>
        </div>
      )}
    </form>
  );
}

export default function SoldPage() {
  const { recordBulkSale, types, settings } = useCms();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [page, setPage] = usePersistentState("sell:page", 1);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = usePersistentState("sell:category", "all");
  const [typeFilter, setTypeFilter] = usePersistentState("sell:type", "all");

  const [ticketLines, setTicketLines] = useState<TicketLine[]>([]);
  const [activeInquiry, setActiveInquiry] = useState<Inquiry | null>(null);
  const [inquiryWarnings, setInquiryWarnings] = useState<string[]>([]);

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

  const [showConfirm, setShowConfirm] = useState(false);
  const [recording, setRecording] = useState(false);
  const [sliderKey, setSliderKey] = useState(0);
  const [mobileTicketOpen, setMobileTicketOpen] = useState(false);
  const [completedSales, setCompletedSales] = useState<RecentSale[]>([]);
  const [receiptBusyId, setReceiptBusyId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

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

  const categoryOptions = useMemo(
    () => (typeFilter === "all" ? [] : types.find((t) => t.slug === typeFilter)?.categories ?? []),
    [types, typeFilter]
  );

  const productsQuery = usePagedProducts({
    page,
    category: categoryFilter,
    type: typeFilter,
    limit: PAGE_SIZE,
  });
  const items = useMemo(() => productsQuery.data?.data ?? [], [productsQuery.data]);
  const totalItems = productsQuery.data?.totalItems ?? 0;
  const totalPages = productsQuery.data?.totalPages ?? 1;
  const loading = productsQuery.isPending;

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const handleChange = () => {
      if (mq.matches) setMobileTicketOpen(false);
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    if (!previewImage) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreviewImage(null);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKey);
    };
  }, [previewImage]);

  const resetSaleFields = () => {
    setSoldDate(todayIso());
    setPaymentMethod("Cash");
    setCustomerName("");
    setCustomerPhone("");
    setCustomerEmail("");
  };

  const buildReceiptData = async (sale: RecentSale): Promise<ReceiptData> => {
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
    };
  };

  const handleDownloadCompletedReceipt = async (sale: RecentSale) => {
    setReceiptBusyId(`${sale.id}:download`);
    try {
      await downloadReceiptPdf(await buildReceiptData(sale));
    } catch (err) {
      console.error("[cms] failed to generate receipt pdf", err);
      showToast("Couldn't download the receipt. Please try again.", false, "error");
    } finally {
      setReceiptBusyId(null);
    }
  };

  const closeCompletedSales = () => {
    if (receiptBusyId) return;
    setCompletedSales([]);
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

  const applyInquiry = (inquiry: Inquiry, lines: TicketLine[], warnings: string[]) => {
    resetSaleFields();
    setTicketLines(lines);
    setActiveInquiry(inquiry);
    setInquiryWarnings(warnings);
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
          productImage: variantImage(color, variant?.size ?? line.size) || undefined,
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
      const created = await recordBulkSale(inputs);
      setShowConfirm(false);
      setTicketLines([]);
      setActiveInquiry(null);
      setInquiryWarnings([]);
      setMobileTicketOpen(false);
      resetSaleFields();
      invalidateProducts();
      setCompletedSales(created);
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
      desktop={idPrefix === "desktop-ticket"}
      lines={ticketLines}
      inquiry={activeInquiry}
      warnings={inquiryWarnings}
      soldDate={soldDate}
      paymentMethod={paymentMethod}
      customerName={customerName}
      customerPhone={customerPhone}
      customerEmail={customerEmail}
      total={ticketTotals.total}
      totalUnits={ticketTotals.units}
      recording={recording}
      onSoldDateChange={setSoldDate}
      onPaymentMethodChange={setPaymentMethod}
      onCustomerNameChange={setCustomerName}
      onCustomerPhoneChange={setCustomerPhone}
      onCustomerEmailChange={setCustomerEmail}
      onQuantityChange={updateLineQuantity}
      onRemoveLine={removeLine}
      onPreviewImage={setPreviewImage}
      onSubmit={handleRecordSubmit}
    />
  );

  const hasTicket = ticketLines.length > 0;

  return (
    <div className={`flex flex-col gap-y-3 ${hasTicket ? "min-h-full" : ""}`}>
      <Header
        title="Sell"
        subtitle="Record sales"
        actions={
          <>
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
            <Button
              variant="secondary"
              size="header"
              className="w-full sm:w-auto"
              onClick={() =>
                navigate("/cms-admin/sales-history", { state: { from: "sell" } })
              }
            >
              <History className="h-4 w-4" />
              Sales History
            </Button>
          </>
        }
      />

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_440px]">
        <Container className="min-w-0">
          <div className="flex flex-col gap-2 px-4 py-3 sm:px-6 xl:flex-row xl:items-center">
            <div className="relative z-20 min-w-0 flex-1">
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
            <div className="grid grid-cols-2 gap-2 xl:flex xl:items-center">
              <Select
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value);
                  setCategoryFilter("all");
                  setPage(1);
                }}
                aria-label="Category"
                className="w-full xl:w-36"
              >
                <option value="all">All categories</option>
                {types.map((type) => (
                  <option key={type.slug} value={type.slug}>
                    {type.label}
                  </option>
                ))}
              </Select>
              <Select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Subcategory"
                disabled={categoryOptions.length === 0}
                className="w-full xl:w-40"
              >
                <option value="all">
                  {typeFilter === "all"
                    ? "Select a category first"
                    : categoryOptions.length === 0
                      ? "No subcategories"
                      : "All subcategories"}
                </option>
                {categoryOptions.map((category) => (
                  <option key={category.slug} value={category.slug}>
                    {category.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[560px] table-fixed text-left">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--fg-muted)]">
                  <th className="w-[64%] py-2.5 pl-6 pr-3 font-medium">Product</th>
                  <th className="w-[18%] px-3 py-2.5 font-medium">Price</th>
                  <th className="w-[18%] py-2.5 pl-3 pr-6 font-medium">Stock</th>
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
                        <td className="py-3 pl-6 pr-3">
                          <div className="flex min-w-0 items-center gap-3">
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
                            <p className="min-w-0 flex-1 truncate text-sm text-[var(--fg-base)]" title={p.name}>
                              {p.name}
                            </p>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-sm text-[var(--fg-base)]">{p.price}</td>
                        <td className="whitespace-nowrap py-3 pl-3 pr-6">{stockBadge(totalStock(p))}</td>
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

        <aside className="hidden lg:sticky lg:top-0 lg:flex lg:max-h-[calc(100dvh-5.5rem)] lg:flex-col">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg bg-[var(--bg-base)] shadow-[var(--elevation-card-rest)]">
            {renderTicket("desktop-ticket")}
          </div>
        </aside>
      </div>

      {hasTicket && (
        <div className="sticky -bottom-3 sm:-bottom-4 z-40 mt-auto -mx-3 -mb-3 sm:-mx-4 sm:-mb-4 flex items-center gap-3 border-t border-[var(--border-base)] bg-[var(--bg-base)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[var(--elevation-flyout)] lg:hidden">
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
              {variantImage(addColor, addSize) ? (
                <button
                  type="button"
                  onClick={() => {
                    const url = variantImage(addColor, addSize);
                    if (url) setPreviewImage(url);
                  }}
                  title="Click to preview"
                  aria-label={`Preview ${addProduct.name} image`}
                  className="shrink-0 cursor-zoom-in overflow-hidden rounded-md outline-none transition-shadow hover:ring-2 hover:ring-[var(--border-base)] focus-visible:ring-2 focus-visible:ring-[var(--fg-base)]"
                >
                  <img
                    src={variantImage(addColor, addSize)}
                    alt=""
                    className="h-14 w-14 rounded-md object-cover bg-[var(--bg-subtle)] transition-transform duration-200 hover:scale-105"
                  />
                </button>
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
                    className="mt-1.5 block w-full sm:w-32"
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
        bodyClassName="!p-0"
        footer={
          <div className="flex w-full items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-[var(--fg-muted)]">
                {ticketLines.length} item{ticketLines.length === 1 ? "" : "s"} · {ticketTotals.units} unit
                {ticketTotals.units === 1 ? "" : "s"}
              </p>
              <p className="truncate text-sm font-semibold text-[var(--fg-base)]">
                {formatPeso(ticketTotals.total)}
              </p>
            </div>
            <Button
              type="submit"
              form="mobile-ticket-form"
              variant="primary"
              size="base"
              className="shrink-0"
              disabled={recording}
            >
              {recording ? <Loader2 className="h-4 w-4 animate-spin" /> : "Record Sale"}
            </Button>
          </div>
        }
      >
        {renderTicket("mobile-ticket")}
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
        description={
          ticketLines.length === 1
            ? "This will deduct stock, record the sale permanently, and generate a receipt."
            : "This will deduct stock, record the sales permanently, and generate a receipt for each item."
        }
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
            const lineImage = variantImage(color, variant?.size ?? line.size);
            return (
              <div key={line.key} className="flex items-center gap-3 py-2.5">
                {lineImage ? (
                  <button
                    type="button"
                    onClick={() => setPreviewImage(lineImage)}
                    title="Click to preview"
                    aria-label={`Preview ${line.product.name} image`}
                    className="shrink-0 cursor-zoom-in overflow-hidden rounded-md outline-none transition-shadow hover:ring-2 hover:ring-[var(--border-base)] focus-visible:ring-2 focus-visible:ring-[var(--fg-base)]"
                  >
                    <img
                      src={lineImage}
                      alt=""
                      className="h-12 w-12 rounded-md object-cover bg-[var(--bg-subtle)] transition-transform duration-200 hover:scale-105"
                    />
                  </button>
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

      <Modal
        open={completedSales.length > 0}
        onClose={closeCompletedSales}
        title={
          completedSales.length === 1
            ? "Sale recorded"
            : `${completedSales.length} sales recorded`
        }
        description={
          completedSales.length === 1
            ? "Stock has been updated and the receipt is ready."
            : "Stock has been updated and a receipt was generated for each item."
        }
        footer={
          <>
            <Button
              variant="secondary"
              size="small"
              disabled={!!receiptBusyId}
              onClick={() => {
                setCompletedSales([]);
                navigate("/cms-admin/sales-history", { state: { from: "sell" } });
              }}
            >
              View Sales History
            </Button>
            <Button
              variant="primary"
              size="small"
              disabled={!!receiptBusyId}
              onClick={closeCompletedSales}
            >
              Done
            </Button>
          </>
        }
      >
        <div className="flex flex-col divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
          {completedSales.map((sale) => {
            const downloading = receiptBusyId === `${sale.id}:download`;
            return (
              <div key={sale.id} className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-medium text-[var(--fg-base)]">
                      {sale.productName}
                    </p>
                    {sale.receiptNo && (
                      <Badge color="green" size="xsmall">
                        {sale.receiptNo}
                      </Badge>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--fg-muted)]">
                    {sale.colorName} · {sale.size} · ×{sale.quantity} ·{" "}
                    {formatPeso(parsePrice(sale.price) * sale.quantity)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center">
                  <Button
                    variant="primary"
                    size="small"
                    disabled={downloading}
                    onClick={() => void handleDownloadCompletedReceipt(sale)}
                  >
                    {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                    PDF
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </Modal>

      {previewImage &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Image preview"
            className="fixed inset-0 z-[100] flex cursor-zoom-out items-center justify-center bg-black/90 p-4 sm:p-8"
            onClick={() => setPreviewImage(null)}
          >
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              aria-label="Close image preview"
              className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-white/80 transition-colors hover:bg-black/70 hover:text-white"
            >
              <X className="h-6 w-6" />
            </button>
            <img
              src={previewImage}
              alt=""
              className="max-h-full max-w-full rounded-md object-contain shadow-2xl"
            />
          </div>,
          document.body
        )}
    </div>
  );
}
