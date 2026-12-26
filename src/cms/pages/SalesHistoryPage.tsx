import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Loader2, RotateCcw, ShoppingBag } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useCms } from "../store/cmsContext";
import type { RecentSale } from "../../data/store-types";
import { api, apiErrorMessage } from "../lib/api";
import type { PagedSales } from "../lib/api";
import { parsePrice, downloadReceiptPdf, openReceiptTab, openReceiptPdfTab, type ReceiptData } from "../lib/receipt";
import { Badge, Button, Checkbox, Container, Header, Input, Label, MobileList, Modal } from "../components/ui";
import { ExportDialog, type ExportDialogOptions } from "../components/ExportDialog";
import { exportSalesReport, fetchAllSales } from "../lib/export";
import { invalidateInventory, invalidateProducts } from "../lib/queries";
import { useToast } from "../store/toastContext";

const PAGE_SIZE = 50;

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const now = new Date();
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

function formatMoney(value: number): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function SalesHistoryPage() {
  const { settings } = useCms();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [items, setItems] = useState<RecentSale[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [returningSale, setReturningSale] = useState<RecentSale | null>(null);
  const [returnReason, setReturnReason] = useState("");
  const [returnRestock, setReturnRestock] = useState(true);
  const [returning, setReturning] = useState(false);

  const handleExport = async ({ format, range }: ExportDialogOptions) => {
    try {
      const sales = await fetchAllSales(range);
      const fileName = await exportSalesReport(
        { storeName: settings.storeName || "Store", range, sales },
        format
      );
      showToast(
        `Exported ${sales.length} sale${sales.length === 1 ? "" : "s"} to ${fileName}`
      );
    } catch (err) {
      console.error("[cms] failed to export sales history", err);
      showToast("Couldn't export sales history. Please try again.", false, "error");
      throw err;
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res: PagedSales = await api.listSalesPaged(page, PAGE_SIZE);
      setItems(res.data);
      setTotalItems(res.totalItems);
      setTotalPages(res.totalPages);
    } catch (err) {
      console.error("[cms] failed to load sales history", err);
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    void load();
  }, [load]);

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

  const handleDownload = async (sale: RecentSale) => {
    setDownloadingId(sale.id);
    try {
      await downloadReceiptPdf(await buildReceiptData(sale));
    } catch (err) {
      console.error("[cms] failed to generate receipt pdf", err);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleOpenReceipt = (sale: RecentSale) => {
    const win = openReceiptTab();
    if (!win) return;
    buildReceiptData(sale)
      .then((data) => openReceiptPdfTab(win, data))
      .catch((err) => {
        console.error("[cms] failed to open receipt", err);
        win.close();
      });
  };

  const openReturnModal = (sale: RecentSale) => {
    setReturningSale(sale);
    setReturnReason("");
    setReturnRestock(true);
  };

  const closeReturnModal = () => {
    if (returning) return;
    setReturningSale(null);
  };

  const handleConfirmReturn = async () => {
    if (!returningSale || returning) return;
    setReturning(true);
    try {
      const updated = await api.returnSale(returningSale.id, {
        reason: returnReason.trim() || undefined,
        restock: returnRestock,
      });
      setItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setReturningSale(null);
      invalidateProducts();
      invalidateInventory();
      showToast(
        returnRestock
          ? `Receipt ${updated.receiptNo || updated.id} returned — stock restored.`
          : `Receipt ${updated.receiptNo || updated.id} voided.`,
        false,
        "success"
      );
    } catch (err) {
      console.error("[cms] failed to return sale", err);
      showToast(
        apiErrorMessage(err, "Couldn't process the return. Please try again."),
        false,
        "error"
      );
    } finally {
      setReturning(false);
    }
  };

  return (
    <div className="flex flex-col gap-y-3">
      <Header
        title="Sales History"
        subtitle={`${totalItems} sale${totalItems === 1 ? "" : "s"} recorded`}
        actions={
          <>
            <Button variant="secondary" size="header" onClick={() => setExportOpen(true)}>
              <Download className="h-4 w-4 shrink-0" />
              Export
            </Button>
            <Button variant="secondary" size="header" onClick={() => navigate("/cms-admin/inventory")}>
              Back to Inventory
            </Button>
          </>
        }
      />

      <Container>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[960px] table-fixed text-left">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--fg-muted)]">
                <th className="w-[14%] py-2.5 pl-6 pr-2 font-medium">Receipt #</th>
                <th className="w-[25%] px-3 py-2.5 font-medium">Product</th>
                <th className="w-[9%] px-3 py-2.5 font-medium">Variant</th>
                <th className="w-[7%] px-3 py-2.5 text-right font-medium">Qty</th>
                <th className="w-[12%] px-3 py-2.5 text-right font-medium">Total</th>
                <th className="w-[13%] px-3 py-2.5 font-medium">Date Sold</th>
                <th className="w-[11%] px-3 py-2.5 font-medium">Sold By</th>
                <th className="w-[9%] px-3 py-2.5 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-[var(--fg-muted)]" />
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-sm text-[var(--fg-muted)]">
                    No sales recorded yet.
                  </td>
                </tr>
              ) : (
                items.map((s) => {
                  const total = parsePrice(s.price) * s.quantity;
                  const status = s.status ?? "completed";
                  return (
                    <tr
                      key={s.id}
                      onClick={() => handleOpenReceipt(s)}
                      className={`cursor-pointer border-b border-[var(--border-subtle)] transition-colors last:border-b-0 hover:bg-[var(--bg-subtle-hover)] ${
                        status !== "completed" ? "opacity-60" : ""
                      }`}
                    >
                      <td className="whitespace-nowrap py-3 pl-6 pr-2 text-sm">
                        <div className="flex items-center gap-1.5">
                          {s.receiptNo ? <Badge color="grey">{s.receiptNo}</Badge> : <span className="text-[var(--fg-muted)]">—</span>}
                          {status === "returned" && <Badge color="blue">Returned</Badge>}
                          {status === "voided" && <Badge color="red">Voided</Badge>}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-3">
                          {s.productImage ? (
                            <img
                              src={s.productImage}
                              alt=""
                              className="h-10 w-10 shrink-0 rounded object-cover bg-[var(--bg-subtle)]"
                            />
                          ) : (
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-[var(--bg-subtle)]">
                              <ShoppingBag className="h-4 w-4 text-[var(--fg-disabled)]" />
                            </div>
                          )}
                          <p className="min-w-0 truncate text-sm text-[var(--fg-base)]" title={s.productName}>
                            {s.productName}
                          </p>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className="block truncate text-sm text-[var(--fg-base)]"
                          title={s.colorName}
                        >
                          {s.colorName}
                        </span>
                        <span
                          className="block truncate text-xs text-[var(--fg-muted)]"
                          title={s.size}
                        >
                          {s.size}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-sm tabular-nums text-[var(--fg-base)]">
                        {s.quantity}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-sm tabular-nums text-[var(--fg-base)]">
                        {formatMoney(total)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-[13px] text-[var(--fg-muted)]">
                        {formatDate(s.soldAt ?? s.createdAt)}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className="block truncate text-sm text-[var(--fg-muted)]"
                          title={s.soldBy || undefined}
                        >
                          {s.soldBy || "—"}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center justify-end gap-0.5">
                          {status === "completed" && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openReturnModal(s);
                              }}
                              title="Return or void sale"
                              aria-label={`Return or void sale ${s.receiptNo || s.id}`}
                              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-subtle)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]"
                            >
                              <RotateCcw className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDownload(s);
                            }}
                            disabled={downloadingId === s.id}
                            title="Download PDF receipt"
                            aria-label={`Download PDF receipt ${s.receiptNo || s.id}`}
                            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-subtle)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)] disabled:opacity-50"
                          >
                            {downloadingId === s.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Download className="h-4 w-4" />
                            )}
                          </button>
                        </div>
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
            <p className="px-4 py-12 text-center text-sm text-[var(--fg-muted)]">No sales recorded yet.</p>
          )}
          {items.map((s) => {
            const total = parsePrice(s.price) * s.quantity;
            const status = s.status ?? "completed";
            return (
              <div
                key={s.id}
                onClick={() => handleOpenReceipt(s)}
                className={`flex cursor-pointer flex-col gap-2.5 p-4 transition-colors active:bg-[var(--bg-subtle-hover)] ${
                  status !== "completed" ? "opacity-60" : ""
                }`}
              >
                <div className="flex items-start gap-3">
                  {s.productImage ? (
                    <img
                      src={s.productImage}
                      alt=""
                      className="h-12 w-12 shrink-0 rounded-md object-cover bg-[var(--bg-subtle)]"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-[var(--bg-subtle)]">
                      <ShoppingBag className="h-4 w-4 text-[var(--fg-disabled)]" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[var(--fg-base)]">{s.productName}</p>
                    <p className="truncate text-xs text-[var(--fg-muted)]">
                      {s.colorName} · {s.size} · ×{s.quantity}
                    </p>
                    <p className="truncate text-xs text-[var(--fg-muted)]">
                      {formatDate(s.soldAt ?? s.createdAt)}
                      {s.soldBy ? ` · ${s.soldBy}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-sm font-medium text-[var(--fg-base)]">{formatMoney(total)}</span>
                    <div className="flex items-center gap-1">
                      {status === "returned" && <Badge color="blue">Returned</Badge>}
                      {status === "voided" && <Badge color="red">Voided</Badge>}
                      {s.receiptNo && <Badge color="grey">{s.receiptNo}</Badge>}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[var(--fg-muted)]">Tap to view receipt</span>
                  <div className="flex items-center gap-1">
                    {status === "completed" && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openReturnModal(s);
                        }}
                        title="Return or void sale"
                        aria-label={`Return or void sale ${s.receiptNo || s.id}`}
                        className="flex h-9 w-9 items-center justify-center rounded-md text-[var(--fg-subtle)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]"
                      >
                        <RotateCcw className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDownload(s);
                      }}
                      disabled={downloadingId === s.id}
                      title="Download PDF receipt"
                      aria-label={`Download PDF receipt ${s.receiptNo || s.id}`}
                      className="flex h-9 w-9 items-center justify-center rounded-md text-[var(--fg-subtle)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)] disabled:opacity-50"
                    >
                      {downloadingId === s.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Download className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </MobileList>

        <div className="flex flex-col gap-2 px-4 py-4 sm:px-6 md:flex-row md:items-center md:justify-between">
          <span className="text-xs text-[var(--fg-muted)]">
            {loading
              ? "Loading…"
              : `Page ${page} of ${totalPages} · ${totalItems} record(s)`}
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
        open={!!returningSale}
        onClose={closeReturnModal}
        title={returnRestock ? "Return sale?" : "Void sale?"}
        description={
          returningSale
            ? `${returningSale.receiptNo || returningSale.id} · ${returningSale.productName}`
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" size="small" onClick={closeReturnModal} disabled={returning}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="small"
              onClick={() => void handleConfirmReturn()}
              disabled={returning}
            >
              {returning ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : returnRestock ? (
                "Return & restock"
              ) : (
                "Void sale"
              )}
            </Button>
          </>
        }
      >
        {returningSale && (
          <div className="flex flex-col gap-4">
            <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2.5 text-sm">
              <p className="font-medium text-[var(--fg-base)]">{returningSale.productName}</p>
              <p className="mt-0.5 text-xs text-[var(--fg-muted)]">
                {returningSale.colorName} · {returningSale.size} · ×{returningSale.quantity} ·{" "}
                {formatMoney(parsePrice(returningSale.price) * returningSale.quantity)}
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Checkbox
                checked={returnRestock}
                onChange={setReturnRestock}
                disabled={returning}
                label="Add item back to stock"
              />
              <p className="text-xs text-[var(--fg-muted)]">
                {returnRestock
                  ? `Stock will increase by ${returningSale.quantity} and a Return entry will be added to Inventory.`
                  : "Stock will not change. The sale will be marked as Voided."}
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="return-reason">Reason (optional)</Label>
              <Input
                id="return-reason"
                value={returnReason}
                maxLength={300}
                disabled={returning}
                onChange={(e) => setReturnReason(e.target.value)}
                placeholder="e.g. Wrong size, customer changed mind"
              />
            </div>
          </div>
        )}
      </Modal>

      <ExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title="Export Sales History"
        description="Download sales records."
        onExport={handleExport}
      />
    </div>
  );
}
