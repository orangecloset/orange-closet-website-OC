import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Search, ShoppingBag, ArrowLeft, ListFilter, Loader2, X, Inbox } from "lucide-react";
import { useToast } from "../store/toastContext";
import { useCms } from "../store/cmsContext";
import type { CmsProduct } from "../../data/store-types";
import { formatDateTime, randomString } from "../lib/utils";
import { api, apiErrorMessage, type Inquiry, type SaleInput } from "../lib/api";
import { invalidateInquiries, invalidateProducts, usePagedProducts, useProductSuggestions } from "../lib/queries";
import { parsePrice, downloadReceiptPdf } from "../lib/receipt";
import { getCmsSession } from "../store/auth";
import { productColorCss } from "../../data/products";
import { Badge, Button, Checkbox, Container, Header, Input, Label, MobileList, Modal, Select, SlideToConfirm } from "../components/ui";

const PAGE_SIZE = 30;
const SEARCH_DEBOUNCE_MS = 350;

function todayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const AVAILABILITY_FILTERS: { key: string; label: string; apiValue?: string }[] = [
  { key: "sold", label: "Sold", apiValue: "soldout" },
  { key: "available", label: "Available", apiValue: "available" },
  { key: "all", label: "All" },
];

function stockBadge(stock: number) {
  if (stock <= 0) return <Badge color="red">Sold out</Badge>;
  return <Badge color={stock <= 3 ? "orange" : "grey"}>{stock} in stock</Badge>;
}

function totalStock(p: CmsProduct): number {
  return p.colors.reduce(
    (sum, c) => sum + (c.sizes ?? []).reduce((s, vs) => s + vs.stock, 0),
    0
  );
}

type BatchLine = {
  key: string;
  product: CmsProduct;
  colorIndex: number;
  size: string;
  quantity: number | "";
  itemCode: string;
};

function createBatchLine(product: CmsProduct): BatchLine | null {
  if (totalStock(product) <= 0) return null;
  const firstInStock = product.colors.findIndex((c) =>
    (c.sizes ?? []).some((vs) => vs.stock > 0)
  );
  const colorIndex = firstInStock >= 0 ? firstInStock : 0;
  const sizes = product.colors[colorIndex]?.sizes ?? [];
  return {
    key: `${product.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    product,
    colorIndex,
    size: sizes.length === 1 ? sizes[0].size : "",
    quantity: 1,
    itemCode: product.itemCode ?? "",
  };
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
    <div
      className={`mx-4 mt-4 rounded-md border px-4 py-3 sm:mx-6 ${
        handled
          ? "border-[var(--border-base)] bg-[var(--bg-subtle)]"
          : "border-orange-300 bg-orange-50"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge color={handled ? "blue" : "orange"} size="xsmall">
              {handled ? "Handled" : "Expired"}
            </Badge>
            <span className="font-mono text-sm font-semibold tracking-[0.18em] text-[var(--fg-base)]">
              {inquiry.ref}
            </span>
          </div>
          {handled ? (
            <p className="mt-1.5 text-xs text-[var(--fg-muted)]">
              This inquiry was already handled
              {inquiry.handledAt ? ` on ${formatDateTime(inquiry.handledAt)}` : ""}
              {inquiry.handledBy ? ` by ${inquiry.handledBy}` : ""}. It is read-only — receipt details are below.
            </p>
          ) : (
            <p className="mt-1.5 text-xs text-[var(--fg-muted)]">
              This inquiry expired on {formatDateTime(inquiry.expiresAt)} and can no longer be loaded into a sale.
            </p>
          )}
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
          <p className="mt-2 text-xs text-[var(--fg-muted)]">
            {inquiry.itemCount} item{inquiry.itemCount === 1 ? "" : "s"} ·{" "}
            {inquiry.totalUnits} unit{inquiry.totalUnits === 1 ? "" : "s"} ·{" "}
            <span className="font-medium text-[var(--fg-base)]">
              {formatPeso(inquiry.totalValue)}
            </span>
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

export default function SoldPage() {
  const { recordSale, recordBulkSale, settings, types } = useCms();
  const { showToast } = useToast();

  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [availabilityFilter, setAvailabilityFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [selectedProduct, setSelectedProduct] = useState<CmsProduct | null>(null);
  const [colorIndex, setColorIndex] = useState(0);
  const [selectedSize, setSelectedSize] = useState("");
  const [quantity, setQuantity] = useState<number | "">(1);
  const [soldDate, setSoldDate] = useState(todayIso());
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [itemCode, setItemCode] = useState("");
  const [showConfirm, setShowConfirm] = useState(false);
  const [recording, setRecording] = useState(false);
  const [sliderKey, setSliderKey] = useState(0);

  const [selectedProducts, setSelectedProducts] = useState<Map<string, CmsProduct>>(new Map());
  const [batchMode, setBatchMode] = useState(false);
  const [batchLines, setBatchLines] = useState<BatchLine[]>([]);
  const [showBatchConfirm, setShowBatchConfirm] = useState(false);

  const [searchParams, setSearchParams] = useSearchParams();
  const [loadRefInput, setLoadRefInput] = useState("");
  const [loadingInquiry, setLoadingInquiry] = useState(false);
  const loadingInquiryRef = useRef(false);
  const [loadedInquiry, setLoadedInquiry] = useState<Inquiry | null>(null);
  const [inquiryNotice, setInquiryNotice] = useState<Inquiry | null>(null);
  const [inquiryWarnings, setInquiryWarnings] = useState<string[]>([]);
  const autoLoadedRefRef = useRef<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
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

  const selectedIds = useMemo(
    () => new Set(selectedProducts.keys()),
    [selectedProducts]
  );

  useEffect(() => {
    setSelectedProducts((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Map(prev);
      for (const p of items) {
        if (next.has(p.id) && next.get(p.id) !== p) {
          next.set(p.id, p);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [items]);

  const reload = invalidateProducts;

  const product: CmsProduct | null = selectedProduct;
  const activeColor = product?.colors[colorIndex];
  const activeVariant = activeColor?.sizes?.find(
    (vs) => vs.size === selectedSize
  );
  const sizeStock = activeVariant?.stock ?? 0;
  const qty = Math.max(1, quantity || 1);
  const sizeChoices = activeColor?.sizes ?? [];
  const hasSizeVariety = sizeChoices.length > 1;

  useEffect(() => {
    const sizes = activeColor?.sizes ?? [];
    if (sizes.length === 1) setSelectedSize(sizes[0].size);
  }, [activeColor]);

  const cycleAvailability = () => {
    const keys = AVAILABILITY_FILTERS.map((f) => f.key);
    const idx = keys.indexOf(availabilityFilter);
    setAvailabilityFilter(keys[(idx + 1) % keys.length]);
  };

  const resetSaleForm = () => {
    setSelectedProduct(null);
    setColorIndex(0);
    setSelectedSize("");
    setQuantity(1);
    setQuery("");
  };

  const handleSelect = (p: CmsProduct) => {
    setSelectedProduct(p);
    setColorIndex(0);
    setSelectedSize("");
    setQuantity(1);
    setSoldDate(todayIso());
    setPaymentMethod("Cash");
    setCustomerName("");
    setCustomerPhone("");
    setCustomerEmail("");
    setItemCode(p.itemCode ?? "");
  };

  const handleBack = () => {
    resetSaleForm();
    setBatchMode(false);
    setBatchLines([]);
    setShowBatchConfirm(false);
    setLoadedInquiry(null);
    setInquiryWarnings([]);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!product || !activeColor || !activeVariant || activeVariant.stock <= 0)
      return;
    if (qty > activeVariant.stock) {
      showToast(
        `Only ${activeVariant.stock} in stock for ${activeColor.name} / ${activeVariant.size}.`,
        false,
        "error"
      );
      return;
    }
    setShowConfirm(true);
  };

  const finalizeSale = async () => {
    if (!product || !activeColor || !activeVariant) return;
    setRecording(true);
    try {
      const sale = await recordSale({
        id: `rs-${randomString(8)}`,
        productId: product.id,
        productName: product.name,
        productImage: activeColor.images[0] || undefined,
        colorName: activeColor.name,
        size: selectedSize,
        quantity: Math.min(Math.max(1, qty), activeVariant.stock),
        price: product.price,
        soldAt: new Date(`${soldDate}T12:00:00`).toISOString(),
        soldBy: getCmsSession()?.user?.name,
        paymentMethod,
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        customerEmail: customerEmail.trim() || undefined,
        itemCode: itemCode.trim() || undefined,
      });
      showToast("Sale recorded — stock updated.");
      setShowConfirm(false);
      resetSaleForm();
      reload();
      const AUTO_DOWNLOAD_PDF = false;
      if (AUTO_DOWNLOAD_PDF) {
        try {
          await downloadReceiptPdf({
            storeName: settings.storeName || "Store",
            logoUrl: settings.faviconUrl || undefined,
            sale,
            productContent: {
              sections: sale.productSections ?? product.sections,
            },
          });
        } catch (pdfErr) {
          console.error("[cms] failed to generate receipt pdf", pdfErr);
          showToast("Sale saved, but receipt download failed.");
        }
      }
    } catch (err) {
      console.error("[cms] failed to record sale", err);
      showToast(
        apiErrorMessage(
          err,
          "Couldn't record the sale. Please try again. (SLL_01)"
        ),
        false,
        "error"
      );
      setSliderKey((k) => k + 1);
    } finally {
      setRecording(false);
    }
  };

  const payloadQty = (value: number | "", stock: number) =>
    Math.min(Math.max(1, value || 1), Math.max(1, stock));

  const resetSharedSaleFields = () => {
    setSoldDate(todayIso());
    setPaymentMethod("Cash");
    setCustomerName("");
    setCustomerPhone("");
    setCustomerEmail("");
  };

  const loadInquiry = async (rawRef: string): Promise<void> => {
    const ref = rawRef.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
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
        setLoadedInquiry(null);
        setInquiryWarnings([]);
        setLoadRefInput("");
        showToast(`Inquiry ${inquiry.ref} was already handled — it is read-only.`);
        return;
      }
      if (inquiry.status === "expired") {
        setInquiryNotice(inquiry);
        setLoadedInquiry(null);
        setInquiryWarnings([]);
        setLoadRefInput("");
        showToast(`Inquiry ${inquiry.ref} has expired.`, false, "error");
        return;
      }

      const productIds = Array.from(
        new Set(inquiry.items.map((item) => item.productId))
      );
      const productMap = new Map<string, CmsProduct>();
      for (let i = 0; i < productIds.length; i += 30) {
        const chunk = productIds.slice(i, i + 30);
        const res = await api.getProductsByIds(chunk);
        for (const p of res.data) productMap.set(p.id, p);
      }

      const warnings: string[] = [];
      const lines: BatchLine[] = [];
      for (const item of inquiry.items) {
        const product = productMap.get(item.productId);
        if (!product) {
          warnings.push(
            `${item.productName} (${item.colorName}${item.size ? ` / ${item.size}` : ""}) is no longer available and was skipped.`
          );
          continue;
        }
        const lineColorIndex = product.colors.findIndex(
          (c) => c.name === item.colorName
        );
        const color = lineColorIndex >= 0 ? product.colors[lineColorIndex] : undefined;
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
            `${product.name} — ${color.name} / ${variant.size}: only ${variant.stock} in stock (inquiry requested ${item.quantity}). Reduce quantity before recording.`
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
          key: `inq-${inquiry.ref}-${item.productId}-${lineColorIndex}-${variant.size}-${lines.length}`,
          product,
          colorIndex: lineColorIndex,
          size: variant.size,
          quantity: item.quantity,
          itemCode: product.itemCode ?? "",
        });
      }

      if (lines.length === 0) {
        setInquiryWarnings(warnings);
        showToast(
          warnings[0] ?? "None of the items in this inquiry are available anymore.",
          false,
          "error"
        );
        return;
      }

      resetSharedSaleFields();
      setQuery("");
      setSelectedProduct(null);
      setColorIndex(0);
      setSelectedSize("");
      setQuantity(1);
      setSelectedProducts(new Map());
      setBatchLines(lines);
      setLoadedInquiry(inquiry);
      setInquiryWarnings(warnings);
      setInquiryNotice(null);
      setShowBatchConfirm(false);
      setBatchMode(true);
      setLoadRefInput("");
      showToast(
        `Inquiry ${inquiry.ref} loaded${warnings.length > 0 ? " — review stock warnings" : ""}.`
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

  const refParam = searchParams.get("ref");
  useEffect(() => {
    if (!refParam) {
      autoLoadedRefRef.current = null;
      return;
    }
    const normalized = refParam.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!normalized || autoLoadedRefRef.current === normalized) return;
    autoLoadedRefRef.current = normalized;
    void loadInquiry(normalized).finally(() => {
      setSearchParams(
        (prev) => {
          if (!prev.has("ref")) return prev;
          const next = new URLSearchParams(prev);
          next.delete("ref");
          return next;
        },
        { replace: true }
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refParam]);

  const selectableItems = items.filter((p) => totalStock(p) > 0);
  const allPageSelected =
    selectableItems.length > 0 &&
    selectableItems.every((p) => selectedIds.has(p.id));

  const toggleSelect = (p: CmsProduct) => {
    setSelectedProducts((prev) => {
      const next = new Map(prev);
      if (next.has(p.id)) next.delete(p.id);
      else if (totalStock(p) > 0) next.set(p.id, p);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allPageSelected) {
      setSelectedProducts((prev) => {
        const next = new Map(prev);
        selectableItems.forEach((p) => next.delete(p.id));
        return next;
      });
    } else {
      setSelectedProducts((prev) => {
        const next = new Map(prev);
        selectableItems.forEach((p) => next.set(p.id, p));
        return next;
      });
    }
  };

  const startBatch = () => {
    const lines = Array.from(selectedProducts.values())
      .map((p) => createBatchLine(p))
      .filter((line): line is BatchLine => line !== null);
    if (lines.length === 0) {
      showToast("Selected products are out of stock.", false, "error");
      return;
    }
    resetSharedSaleFields();
    setQuery("");
    setBatchLines(lines);
    setSelectedProducts(new Map());
    setLoadedInquiry(null);
    setInquiryWarnings([]);
    setBatchMode(true);
  };

  const addBatchProduct = (p: CmsProduct) => {
    const line = createBatchLine(p);
    if (!line) {
      showToast(`${p.name} is out of stock.`, false, "error");
      return;
    }
    setBatchLines((prev) => [...prev, line]);
    setQuery("");
  };

  const removeBatchLine = (key: string) => {
    setBatchLines((prev) => prev.filter((line) => line.key !== key));
  };

  const updateBatchLine = (key: string, patch: Partial<BatchLine>) => {
    setBatchLines((prev) =>
      prev.map((line) => (line.key === key ? { ...line, ...patch } : line))
    );
  };

  const selectBatchColor = (key: string, nextColorIndex: number) => {
    setBatchLines((prev) =>
      prev.map((line) => {
        if (line.key !== key) return line;
        const nextSizes = line.product.colors[nextColorIndex]?.sizes ?? [];
        const nextSize =
          nextSizes.length === 1
            ? nextSizes[0].size
            : nextSizes.some((s) => s.size === line.size)
              ? line.size
              : "";
        return { ...line, colorIndex: nextColorIndex, size: nextSize, quantity: 1 };
      })
    );
  };

  const batchTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const line of batchLines) {
      const color = line.product.colors[line.colorIndex];
      const variant = color?.sizes?.find((vs) => vs.size === line.size);
      if (!color || !variant) continue;
      const key = `${line.product.id}::${color.name}::${variant.size}`;
      totals.set(key, (totals.get(key) ?? 0) + Math.max(1, line.quantity || 1));
    }
    return totals;
  }, [batchLines]);

  const batchGrandTotal = useMemo(
    () =>
      batchLines.reduce(
        (sum, line) =>
          sum + parsePrice(line.product.price) * Math.max(1, line.quantity || 1),
        0
      ),
    [batchLines]
  );

  const handleBatchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (batchLines.length === 0) {
      showToast("Add at least one item to sell.", false, "error");
      return;
    }
    for (const line of batchLines) {
      const color = line.product.colors[line.colorIndex];
      const variant = color?.sizes?.find((vs) => vs.size === line.size);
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
      const totalForKey =
        batchTotals.get(`${line.product.id}::${color.name}::${variant.size}`) ?? 0;
      if (totalForKey > variant.stock) {
        showToast(
          `Only ${variant.stock} in stock for ${color.name} / ${variant.size}.`,
          false,
          "error"
        );
        return;
      }
    }
    setShowBatchConfirm(true);
  };

  const finalizeBatchSale = async () => {
    if (batchLines.length === 0) return;
    setRecording(true);
    try {
      const soldAt = new Date(`${soldDate}T12:00:00`).toISOString();
      const soldBy = getCmsSession()?.user?.name;
      const inputs: SaleInput[] = batchLines.map((line) => {
        const color = line.product.colors[line.colorIndex];
        const variant = color?.sizes?.find((vs) => vs.size === line.size);
        return {
          id: `rs-${randomString(8)}`,
          productId: line.product.id,
          productName: line.product.name,
          productImage: color?.images[0] || undefined,
          colorName: color?.name ?? "",
          size: variant?.size ?? line.size,
          quantity: payloadQty(line.quantity, variant?.stock ?? 1),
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
      const activeInquiry = loadedInquiry;
      const inquiryRef = activeInquiry?.ref;
      const created = await recordBulkSale(inputs, inquiryRef);
      const receiptNo =
        created
          .map((sale) => sale.receiptNo)
          .filter((value): value is string => Boolean(value))
          .join(", ") || null;
      const completedNotice: Inquiry | null =
        activeInquiry && inquiryRef
          ? {
              ...activeInquiry,
              status: "handled",
              handledAt: new Date().toISOString(),
              handledBy: soldBy ?? null,
              receiptNo,
            }
          : null;
      showToast(
        inquiryRef
          ? `Inquiry ${inquiryRef} handled — ${created.length} sale${created.length === 1 ? "" : "s"} recorded — stock updated.`
          : `${created.length} sale${created.length === 1 ? "" : "s"} recorded — stock updated.`
      );
      setShowBatchConfirm(false);
      setBatchMode(false);
      setBatchLines([]);
      if (inquiryRef) {
        setInquiryNotice(completedNotice);
        setLoadedInquiry(null);
        setInquiryWarnings([]);
        invalidateInquiries();
      }
      resetSharedSaleFields();
      reload();
    } catch (err) {
      console.error("[cms] failed to record bulk sales", err);
      showToast(
        apiErrorMessage(
          err,
          "Couldn't record the sales. Please try again. (SLL_02)"
        ),
        false,
        "error"
      );
      setSliderKey((k) => k + 1);
    } finally {
      setRecording(false);
    }
  };

  return (
    <div className="flex flex-col gap-y-3">
      <Header
        title="Sell"
        subtitle={
          batchMode
            ? loadedInquiry
              ? `Inquiry ${loadedInquiry.ref} — review the items, then record the sale.`
              : "Record multiple sales in one go."
            : "Search the sold item or load an inquiry ref."
        }
        actions={
          <>
            {!product && !batchMode && (
              <Button variant="secondary" size="header" className="w-full sm:w-36" onClick={cycleAvailability}>
                <ListFilter className="h-4 w-4 shrink-0" />
                {AVAILABILITY_FILTERS.find((f) => f.key === availabilityFilter)?.label}
              </Button>
            )}
            {(product || batchMode) && (
              <Button variant="secondary" size="header" onClick={handleBack}>
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
            )}
          </>
        }
      />

      <Container>
        {!product && !batchMode ? (
          <>
            {inquiryNotice && (
              <InquiryNoticeCard
                inquiry={inquiryNotice}
                onDismiss={() => setInquiryNotice(null)}
              />
            )}

            <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-3 sm:px-6">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!loadRefInput.trim() || loadingInquiry) return;
                  void loadInquiry(loadRefInput);
                }}
                className="flex flex-col gap-2 sm:flex-row sm:items-center"
              >
                <Label htmlFor="load-inquiry-ref">
                  <span className="flex items-center gap-1.5">
                    <Inbox className="h-4 w-4" />
                    Load inquiry
                  </span>
                </Label>
                <div className="flex flex-1 flex-wrap items-center gap-2">
                  <Input
                    id="load-inquiry-ref"
                    value={loadRefInput}
                    onChange={(e) =>
                      setLoadRefInput(
                        e.target.value
                          .toUpperCase()
                          .replace(/[^A-Z0-9]/g, "")
                          .slice(0, 6)
                      )
                    }
                    placeholder="Ref e.g. K7M2QX"
                    maxLength={6}
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="Inquiry reference"
                    className="w-full font-mono tracking-[0.18em] sm:w-44"
                    disabled={loadingInquiry}
                  />
                  <Button
                    variant="primary"
                    size="base"
                    type="submit"
                    disabled={!loadRefInput.trim() || loadingInquiry}
                  >
                    {loadingInquiry ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      "Load inquiry"
                    )}
                  </Button>
                  <span className="hidden text-xs text-[var(--fg-muted)] sm:inline">
                    Paste the ref from the customer's message.
                  </span>
                </div>
              </form>
            </div>

            <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] px-4 py-4 sm:px-6 lg:flex-row lg:items-center">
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
                  <div className="max-h-[420px] overflow-y-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-base)] shadow-[var(--elevation-flyout)] absolute left-0 right-0 top-full mt-1">
                    {suggestions.length > 0 ? (
                      suggestions.map((p) => {
                        const thumb = p.colors[0]?.images[0];
                        const outOfStock = totalStock(p) <= 0;
                        return (
                          <div
                            key={p.id}
                            className={`flex w-full items-center gap-3 border-b border-[var(--border-subtle)] px-3 py-2 transition-colors last:border-b-0 hover:bg-[var(--bg-subtle-hover)] ${selectedIds.has(p.id) ? "bg-[var(--bg-subtle)]" : ""}`}
                          >
                            <Checkbox
                              checked={selectedIds.has(p.id)}
                              onChange={() => toggleSelect(p)}
                              disabled={outOfStock}
                              className="shrink-0"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                handleSelect(p);
                                setQuery("");
                              }}
                              className="flex min-w-0 flex-1 items-center gap-3 text-left transition-colors active:opacity-70"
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
                          </div>
                        );
                      })
                    ) : (
                      <p className="px-3 py-2.5 text-sm text-[var(--fg-muted)]">No products found</p>
                    )}
                  </div>
                )}
              </div>
              <div className="w-full shrink-0 lg:w-44">
                <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
                  <option value="all">All types</option>
                  {types.map((t) => (<option key={t.slug} value={t.slug}>{t.label}</option>))}
                </Select>
              </div>
            </div>

            {selectedProducts.size > 0 && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-3 sm:px-6">
                <span className="text-sm text-[var(--fg-muted)]">{selectedProducts.size} selected</span>
                <div className="flex items-center gap-3">
                  <Button variant="primary" size="small" onClick={startBatch}>
                    Sell selected
                  </Button>
                  <Button variant="secondary" size="small" onClick={() => setSelectedProducts(new Map())}>
                    Clear
                  </Button>
                </div>
              </div>
            )}

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[640px] text-left">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--fg-muted)]">
                    <th className="w-10 py-2.5 pl-6 pr-0">
                      <Checkbox
                        checked={allPageSelected}
                        onChange={toggleSelectAll}
                        disabled={selectableItems.length === 0}
                      />
                    </th>
                    <th className="px-6 py-2.5 font-medium">Product</th>
                    <th className="w-32 px-6 py-2.5 font-medium">Price</th>
                    <th className="w-28 px-6 py-2.5 font-medium">Stock</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={4} className="px-6 py-12 text-center">
                        <Loader2 className="mx-auto h-5 w-5 animate-spin text-[var(--fg-muted)]" />
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-6 py-12 text-center text-sm text-[var(--fg-muted)]">
                        No products found
                      </td>
                    </tr>
                  ) : (
                    items.map((p) => {
                      const thumb = p.colors[0]?.images[0];
                      const outOfStock = totalStock(p) <= 0;
                      return (
                         <tr
                           key={p.id}
                           onClick={() => handleSelect(p)}
                          className={`cursor-pointer border-b border-[var(--border-subtle)] transition-colors last:border-b-0 hover:bg-[var(--bg-subtle-hover)] ${selectedIds.has(p.id) ? "bg-[var(--bg-subtle)]" : ""}`}
                        >
                          <td
                            className="w-10 py-3 pl-6 pr-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Checkbox
                              checked={selectedIds.has(p.id)}
                              onChange={() => toggleSelect(p)}
                              disabled={outOfStock}
                            />
                          </td>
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
                              <p className="truncate text-sm text-[var(--fg-base)]">{p.name}</p>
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

            {!loading && selectableItems.length > 0 && (
              <div className="flex items-center justify-between px-4 py-2.5 md:hidden">
                <Checkbox checked={allPageSelected} onChange={toggleSelectAll} label="Select all" />
                <span className="text-xs text-[var(--fg-muted)]">{items.length} on this page</span>
              </div>
            )}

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
                const outOfStock = totalStock(p) <= 0;
                return (
                  <div
                    key={p.id}
                    className={`flex w-full items-center gap-3 p-4 transition-colors ${selectedIds.has(p.id) ? "bg-[var(--bg-subtle)]" : ""}`}
                  >
                    <Checkbox
                      checked={selectedIds.has(p.id)}
                      onChange={() => toggleSelect(p)}
                      disabled={outOfStock}
                      className="shrink-0"
                    />
                    <button
                      type="button"
                      onClick={() => handleSelect(p)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left transition-colors active:opacity-70"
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
          </>
        ) : batchMode ? (
          <>
            <form
              id="batch-sell-form"
              onSubmit={handleBatchSubmit}
              className="flex flex-col gap-6 p-4 pb-28 sm:p-6 md:pb-6"
            >
              {loadedInquiry && (
                <div className="rounded-md border border-[var(--border-base)] bg-[var(--bg-subtle)] px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge color="green" size="xsmall">
                      Inquiry
                    </Badge>
                    <span className="font-mono text-sm font-semibold tracking-[0.18em] text-[var(--fg-base)]">
                      {loadedInquiry.ref}
                    </span>
                    <span className="text-xs text-[var(--fg-muted)]">
                      Submitted {formatDateTime(loadedInquiry.createdAt)} · Expires{" "}
                      {formatDateTime(loadedInquiry.expiresAt)}
                    </span>
                  </div>
                  {inquiryWarnings.length > 0 && (
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-[var(--tag-orange-text)]">
                      {inquiryWarnings.map((warning, index) => (
                        <li key={index}>{warning}</li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-2 text-xs text-[var(--fg-muted)]">
                    Customer bag snapshot ({loadedInquiry.itemCount} item
                    {loadedInquiry.itemCount === 1 ? "" : "s"}). Recording this
                    sale marks the inquiry as handled.
                  </p>
                </div>
              )}

              <div>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-[var(--fg-base)]">
                    Items{" "}
                    <span className="text-[var(--fg-muted)]">({batchLines.length})</span>
                  </p>
                </div>
                <div className="relative z-20">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fg-muted)]" />
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setQuery("");
                    }}
                    placeholder="Add another product..."
                    className="pl-8"
                  />
                  {query.trim() && (
                    <div className="absolute left-0 right-0 top-full mt-1 overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-base)] shadow-[var(--elevation-flyout)]">
                      {suggestions.length > 0 ? (
                        suggestions.map((p) => {
                          const thumb = p.colors[0]?.images[0];
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => addBatchProduct(p)}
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
              </div>

              {batchLines.length === 0 ? (
                <p className="rounded-md border border-dashed border-[var(--border-subtle)] px-4 py-8 text-center text-sm text-[var(--fg-muted)]">
                  No items yet. Search above to add products.
                </p>
              ) : (
                <div className="flex flex-col gap-4">
                  {batchLines.map((line) => {
                    const color = line.product.colors[line.colorIndex];
                    const sizes = color?.sizes ?? [];
                    const hasSizeVariety = sizes.length > 1;
                    const variant = sizes.find((vs) => vs.size === line.size);
                    const sizeStock = variant?.stock ?? 0;
                    const lineQty = Math.max(1, line.quantity || 1);
                    const colorStock = sizes.reduce((s, vs) => s + vs.stock, 0);
                    const variantKey =
                      color && variant
                        ? `${line.product.id}::${color.name}::${variant.size}`
                        : "";
                    const totalForKey = variantKey ? batchTotals.get(variantKey) ?? 0 : 0;
                    const overStock = !!variant && totalForKey > variant.stock;
                    return (
                      <div
                        key={line.key}
                        className="rounded-md border border-[var(--border-subtle)] p-4"
                      >
                        <div className="flex items-start gap-3">
                          {color?.images[0] ? (
                            <img
                              src={color.images[0]}
                              alt=""
                              className="h-14 w-14 shrink-0 rounded-md object-cover bg-[var(--bg-subtle)]"
                            />
                          ) : (
                            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-[var(--bg-subtle)]">
                              <ShoppingBag className="h-5 w-5 text-[var(--fg-disabled)]" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <h3 className="truncate text-sm font-medium text-[var(--fg-base)]">{line.product.name}</h3>
                            <p className="text-xs text-[var(--fg-muted)]">{line.product.price}</p>
                          </div>
                          <Button
                            variant="ghost"
                            size="small"
                            aria-label={`Remove ${line.product.name}`}
                            onClick={() => removeBatchLine(line.key)}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </div>

                        <div className="mt-3 border-t border-[var(--border-subtle)] pt-3">
                          <p className="mb-2.5 text-sm font-medium text-[var(--fg-base)]">Colour</p>
                          <div className="flex flex-wrap items-center gap-2.5">
                            {line.product.colors.map((c, i) => {
                              const cStock = (c.sizes ?? []).reduce((s, vs) => s + vs.stock, 0);
                              const empty = cStock <= 0;
                              return (
                                <button
                                  key={c.name}
                                  type="button"
                                  onClick={() => {
                                    if (!empty) selectBatchColor(line.key, i);
                                  }}
                                  disabled={empty}
                                  title={`${c.name} — ${cStock} in stock`}
                                  className={`h-8 w-8 rounded-full border transition-all ${
                                    empty
                                      ? "cursor-not-allowed border-[var(--border-subtle)] opacity-40"
                                      : i === line.colorIndex
                                        ? "border-[var(--fg-base)] ring-1 ring-[var(--fg-base)] ring-offset-2"
                                        : "border-[var(--border-base)] hover:border-[var(--fg-base)]"
                                  }`}
                                  style={{ background: productColorCss(c) }}
                                />
                              );
                            })}
                          </div>
                          {color && (
                            <p className="mt-2 text-xs text-[var(--fg-muted)]">
                              {color.name}: {colorStock} in stock
                            </p>
                          )}
                        </div>

                        {color && hasSizeVariety && (
                          <div className="mt-3 border-t border-[var(--border-subtle)] pt-3">
                            <p className="mb-2.5 text-sm font-medium text-[var(--fg-base)]">
                              Size{line.size ? `: ${line.size}` : ""}
                            </p>
                            <div className="flex flex-wrap gap-2.5">
                              {sizes.map((vs) => {
                                const out = vs.stock <= 0;
                                const selected = vs.size === line.size;
                                return (
                                  <button
                                    key={vs.size}
                                    type="button"
                                    onClick={() => {
                                      if (!out) {
                                        updateBatchLine(line.key, { size: vs.size, quantity: 1 });
                                      }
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

                        {variant && (
                          <div className="mt-3 border-t border-[var(--border-subtle)] pt-3">
                            <Label htmlFor={`batch-qty-${line.key}`}>Quantity Sold </Label>
                            <Input
                              id={`batch-qty-${line.key}`}
                              type="number"
                              min={1}
                              max={sizeStock}
                              value={line.quantity}
                              onChange={(e) => {
                                const v = e.target.value;
                                updateBatchLine(line.key, {
                                  quantity: v === "" ? "" : Number(v),
                                });
                              }}
                              className="mt-1.5 w-full sm:w-40"
                            />
                            <p
                              className={`mt-1.5 text-xs ${
                                overStock
                                  ? "text-[var(--fg-error)]"
                                  : "text-[var(--fg-muted)]"
                              }`}
                            >
                              Current stock: {sizeStock} → {Math.max(0, sizeStock - lineQty)}
                              {overStock ? ` (only ${variant.stock} available)` : ""}
                            </p>
                            <div className="mt-3">
                              <Label htmlFor={`batch-item-code-${line.key}`}>Item Code</Label>
                              <Input
                                id={`batch-item-code-${line.key}`}
                                value={line.itemCode}
                                maxLength={200}
                                onChange={(e) =>
                                  updateBatchLine(line.key, { itemCode: e.target.value })
                                }
                                placeholder="oc#213889798123"
                                className="mt-1.5 w-full sm:w-72"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="border-t border-[var(--border-subtle)] pt-4">
                <Label htmlFor="batch-sell-date">Date Sold </Label>
                <Input
                  id="batch-sell-date"
                  type="date"
                  value={soldDate}
                  max={todayIso()}
                  onChange={(e) => setSoldDate(e.target.value)}
                  required
                  className="mt-1.5 w-full sm:w-52"
                />
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="batch-sell-payment">Payment Method *</Label>
                    <Select
                      id="batch-sell-payment"
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className="mt-1.5"
                    >
                      <option value="Cash">Cash</option>
                      <option value="GCash">GCash</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="Other">Other</option>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="batch-sell-customer-name">Customer Name</Label>
                    <Input
                      id="batch-sell-customer-name"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Walk-in customer"
                      className="mt-1.5"
                    />
                  </div>
                  <div>
                    <Label htmlFor="batch-sell-customer-phone">Contact Number</Label>
                    <Input
                      id="batch-sell-customer-phone"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="09XX XXX XXXX"
                      className="mt-1.5"
                    />
                  </div>
                  <div>
                    <Label htmlFor="batch-sell-customer-email">Customer Email</Label>
                    <Input
                      id="batch-sell-customer-email"
                      type="email"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="customer@example.com"
                      className="mt-1.5"
                    />
                  </div>
                </div>
              </div>

              <div className="hidden border-t border-[var(--border-subtle)] pt-5 md:block">
                <div className="flex items-center justify-end gap-4">
                  <p className="text-sm text-[var(--fg-muted)]">
                    Total:{" "}
                    <span className="font-medium text-[var(--fg-base)]">
                      ₱{batchGrandTotal.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                    </span>
                  </p>
                  <Button
                    variant="primary"
                    size="base"
                    type="submit"
                    disabled={batchLines.length === 0}
                  >
                    Record Sale{batchLines.length === 1 ? "" : "s"}
                  </Button>
                </div>
              </div>
            </form>
          </>
        ) : product ? (
          <form
            id="sell-form"
            onSubmit={handleSubmit}
            className="flex flex-col gap-6 p-4 pb-28 sm:p-6 md:pb-6"
          >
            <div className="flex items-center gap-4">
              <img
                src={product.colors[0]?.images[0]}
                alt=""
                className="h-16 w-16 shrink-0 rounded-lg object-cover bg-[var(--bg-subtle)]"
              />
              <div className="min-w-0">
                <h3 className="truncate text-lg font-medium text-[var(--fg-base)]">{product.name}</h3>
                <p className="text-sm text-[var(--fg-muted)]">{product.price}</p>
              </div>
            </div>

            <div className="border-t border-[var(--border-subtle)] pt-4">
              <p className="mb-3 text-sm font-medium text-[var(--fg-base)]">Colour</p>
              <div className="flex flex-wrap items-center gap-2.5">
                {product.colors.map((color, i) => {
                  const colorStock = (color.sizes ?? []).reduce((s, vs) => s + vs.stock, 0);
                  const empty = colorStock <= 0;
                  return (
                    <button
                      key={color.name}
                      type="button"
                      onClick={() => {
                        if (!empty) {
                          setColorIndex(i);
                          const nextSizes = product.colors[i]?.sizes ?? [];
                          if (nextSizes.length === 1) {
                            setSelectedSize(nextSizes[0].size);
                          } else {
                            setSelectedSize((prev) =>
                              nextSizes.some((s) => s.size === prev) ? prev : ""
                            );
                          }
                          setQuantity(1);
                        }
                      }}
                      disabled={empty}
                      title={`${color.name} — ${colorStock} in stock`}
                      className={`h-8 w-8 rounded-full border transition-all ${
                        empty
                          ? "cursor-not-allowed border-[var(--border-subtle)] opacity-40"
                          : i === colorIndex
                            ? "border-[var(--fg-base)] ring-1 ring-[var(--fg-base)] ring-offset-2"
                            : "border-[var(--border-base)] hover:border-[var(--fg-base)]"
                      }`}
                      style={{ background: productColorCss(color) }}
                    />
                  );
                })}
              </div>
              {activeColor && (
                <p className="mt-2 text-xs text-[var(--fg-muted)]">
                  {activeColor.name}:{" "}
                  {(activeColor.sizes ?? []).reduce((s, vs) => s + vs.stock, 0)} in stock
                </p>
              )}
            </div>

            {activeColor && hasSizeVariety && (
              <div className="border-t border-[var(--border-subtle)] pt-4">
                <p className="mb-3 text-sm font-medium text-[var(--fg-base)]">
                  Size{selectedSize ? `: ${selectedSize}` : ""}
                </p>
                <div className="flex flex-wrap gap-2.5">
                  {sizeChoices.map((vs) => {
                    const out = vs.stock <= 0;
                    const selected = vs.size === selectedSize;
                    return (
                      <button
                        key={vs.size}
                        type="button"
                        onClick={() => {
                          if (!out) {
                            setSelectedSize(vs.size);
                            setQuantity(1);
                          }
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

            {activeVariant && (
              <div className="border-t border-[var(--border-subtle)] pt-4">
                <Label htmlFor="sell-qty">Quantity Sold </Label>
                <Input
                  id="sell-qty"
                  type="number"
                  min={1}
                  max={sizeStock}
                  value={quantity}
                  onChange={(e) => {
                    const v = e.target.value;
                    setQuantity(v === "" ? "" : Number(v));
                  }}
                  className="mt-1.5 w-full sm:w-40"
                />
                <p className="mt-1.5 text-xs text-[var(--fg-muted)]">
                  Current stock: {sizeStock} → {" "}
                  {Math.max(0, sizeStock - qty)}
                </p>
              </div>
            )}

            <div className="border-t border-[var(--border-subtle)] pt-4">
              <Label htmlFor="sell-date">Date Sold </Label>
              <Input
                id="sell-date"
                type="date"
                value={soldDate}
                max={todayIso()}
                onChange={(e) => setSoldDate(e.target.value)}
                required
                className="mt-1.5 w-full sm:w-52"
              />
            </div>

            <div className="border-t border-[var(--border-subtle)] pt-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="sell-payment">Payment Method *</Label>
                  <Select
                    id="sell-payment"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="mt-1.5"
                  >
                    <option value="Cash">Cash</option>
                    <option value="GCash">GCash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Other">Other</option>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="sell-customer-name">Customer Name</Label>
                  <Input
                    id="sell-customer-name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Walk-in customer"
                    className="mt-1.5"
                  />
                </div>
                <div>
                  <Label htmlFor="sell-customer-phone">Contact Number</Label>
                  <Input
                    id="sell-customer-phone"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="09XX XXX XXXX"
                    className="mt-1.5"
                  />
                </div>
                <div>
                  <Label htmlFor="sell-customer-email">Customer Email</Label>
                  <Input
                    id="sell-customer-email"
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="customer@example.com"
                    className="mt-1.5"
                  />
                </div>
                <div>
                  <Label htmlFor="sell-item-code">Item Code</Label>
                  <Input
                    id="sell-item-code"
                    value={itemCode}
                    maxLength={200}
                    onChange={(e) => setItemCode(e.target.value)}
                    placeholder="oc#213889798123"
                    className="mt-1.5"
                  />
                  <p className="mt-1.5 text-xs text-[var(--fg-muted)]">
                    Auto-filled from the product record when available. Shown on the receipt.
                  </p>
                </div>
              </div>
            </div>

            <div className="hidden border-t border-[var(--border-subtle)] pt-5 md:block">
              <div className="flex justify-end">
                <Button
                  variant="primary"
                  size="base"
                  type="submit"
                  disabled={!activeVariant || sizeStock <= 0}
                >
                  Record Sale
                </Button>
              </div>
            </div>
          </form>
          ) : null}
      </Container>

      {product && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-[var(--border-base)] bg-[var(--bg-base)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[var(--elevation-flyout)] md:hidden">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] uppercase tracking-wide text-[var(--fg-muted)]">Total</p>
            <p className="truncate text-sm font-medium text-[var(--fg-base)]">
              ₱{(parsePrice(product.price) * Math.max(1, qty)).toLocaleString("en-US", { minimumFractionDigits: 2 })}
            </p>
          </div>
          <Button
            variant="primary"
            size="base"
            type="submit"
            form="sell-form"
            disabled={!activeVariant || sizeStock <= 0}
          >
            Record Sale
          </Button>
        </div>
      )}

      {batchMode && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-[var(--border-base)] bg-[var(--bg-base)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[var(--elevation-flyout)] md:hidden">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] uppercase tracking-wide text-[var(--fg-muted)]">
              Total · {batchLines.length} item{batchLines.length === 1 ? "" : "s"}
            </p>
            <p className="truncate text-sm font-medium text-[var(--fg-base)]">
              ₱{batchGrandTotal.toLocaleString("en-US", { minimumFractionDigits: 2 })}
            </p>
          </div>
          <Button
            variant="primary"
            size="base"
            type="submit"
            form="batch-sell-form"
            disabled={batchLines.length === 0}
          >
            Record Sale{batchLines.length === 1 ? "" : "s"}
          </Button>
        </div>
      )}

      {product && activeColor && activeVariant && (
        <Modal
          open={showConfirm}
          onClose={() => setShowConfirm(false)}
          title="Confirm this sale?"
          description="This will deduct stock from the product and record the sale permanently."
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
                key={sliderKey}
                onConfirm={() => finalizeSale()}
                disabled={recording}
                label="Slide to confirm sale"
                confirmedLabel="Sale recorded"
                className="min-w-0 flex-1"
              />
            </>
          }
        >
          <p className="mb-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--fg-muted)]">
            Confirming will record the sale and update stock.
          </p>
          <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] pb-3">
            {activeColor.images[0] ? (
              <img src={activeColor.images[0]} alt="" className="h-14 w-14 shrink-0 rounded-md object-cover bg-[var(--bg-subtle)]" />
            ) : (
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-[var(--bg-subtle)]">
                <ShoppingBag className="h-5 w-5 text-[var(--fg-disabled)]" />
              </div>
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-[var(--fg-base)]">{product.name}</p>
              <p className="text-xs text-[var(--fg-muted)]">{activeColor.name} · {selectedSize} · ×{Math.max(1, qty)}</p>
            </div>
            <span className="ml-auto whitespace-nowrap text-sm font-medium text-[var(--fg-base)]">
              ₱{(parsePrice(product.price) * Math.max(1, qty)).toLocaleString("en-US", { minimumFractionDigits: 2 })}
            </span>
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
            {itemCode.trim() && (
              <div className="flex justify-between gap-4">
                <dt className="text-[var(--fg-muted)]">Item code</dt>
                <dd className="text-[var(--fg-base)]">{itemCode.trim()}</dd>
              </div>
            )}
          </dl>
        </Modal>
      )}

      {batchMode && batchLines.length > 0 && (
        <Modal
          open={showBatchConfirm}
          onClose={() => {
            if (!recording) setShowBatchConfirm(false);
          }}
          title={`Confirm ${batchLines.length} sale${batchLines.length === 1 ? "" : "s"}?`}
          description="This will deduct stock from each item and record the sales permanently."
          footer={
            <>
              <Button
                variant="secondary"
                size="small"
                onClick={() => setShowBatchConfirm(false)}
                disabled={recording}
              >
                Cancel
              </Button>
              <SlideToConfirm
                key={`batch-${sliderKey}`}
                onConfirm={() => finalizeBatchSale()}
                disabled={recording}
                label="Slide to confirm sale"
                confirmedLabel="Sale recorded"
                className="min-w-0 flex-1"
              />
            </>
          }
        >
          <p className="mb-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--fg-muted)]">
            Confirming will record {batchLines.length} sale{batchLines.length === 1 ? "" : "s"} and update stock.
          </p>
          <div className="flex flex-col divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)]">
            {batchLines.map((line) => {
              const color = line.product.colors[line.colorIndex];
              const variant = color?.sizes?.find((vs) => vs.size === line.size);
              const lineQty = Math.max(1, line.quantity || 1);
              const total = parsePrice(line.product.price) * lineQty;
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
                      {color?.name} · {variant?.size ?? line.size} · ×{lineQty}
                    </p>
                  </div>
                  <span className="ml-auto whitespace-nowrap text-sm font-medium text-[var(--fg-base)]">
                    ₱{total.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex items-center justify-between gap-4 text-sm">
            <span className="text-[var(--fg-muted)]">
              Total ({batchLines.length} item{batchLines.length === 1 ? "" : "s"})
            </span>
            <span className="font-medium text-[var(--fg-base)]">
              ₱{batchGrandTotal.toLocaleString("en-US", { minimumFractionDigits: 2 })}
            </span>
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
      )}
    </div>
  );
}
