import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { Minus, Plus, X } from "lucide-react";
import { BagIcon } from "../components/icons";
import type { Product } from "../../data/products";
import { colorStock, hasSizeSelector, variantImage } from "../../data/products";
import { parsePriceValue } from "../../data/types";
import { useCatalog } from "../context/CatalogContext";
import { useBag } from "../context/BagContext";
import { getCatalogMode } from "../lib/access";
import { buildMessengerUrl } from "../lib/messenger";
import { createInquiry } from "../lib/inquiries";
import { copyTextToClipboard } from "../lib/clipboard";
import { usePageTitle } from "../hooks/usePageTitle";
import ImageWithFallback from "../components/ImageWithFallback";

function formatPeso(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return `₱${rounded.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

export default function BagPage() {
  usePageTitle("Shopping Bag");
  const { fetchProductsByIds, settings } = useCatalog();
  const bag = useBag();
  const productIds = useMemo(
    () => Array.from(new Set(bag.items.map((item) => item.productId))),
    [bag.items]
  );
  const [productsById, setProductsById] = useState<Record<string, Product>>({});
  const [productsLoading, setProductsLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [inquiring, setInquiring] = useState(false);
  const [inquiryError, setInquiryError] = useState<string | null>(null);
  const [lastRef, setLastRef] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | undefined>(undefined);
  const isCustomer = getCatalogMode() === "share";

  useEffect(() => {
    let cancelled = false;
    setProductsLoading(productIds.length > 0);
    fetchProductsByIds(productIds)
      .then((products) => {
        if (!cancelled) {
          setProductsById(Object.fromEntries(products.map((product) => [product.id, product])));
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) console.error("[catalog] failed to load bag products", error);
      })
      .finally(() => {
        if (!cancelled) setProductsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchProductsByIds, productIds]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  if (!isCustomer) {
    return <Navigate to="/" replace />;
  }

  const resolved = bag.items.map((item) => {
    const product = productsById[item.productId];
    const color = product?.colors.find((c) => c.name === item.colorName);
    const needsSize = hasSizeSelector(color);
    const stock =
      product && color
        ? needsSize
          ? color.sizes.find((s) => s.size === item.size)?.stock ?? 0
          : colorStock(color)
        : 0;
    const available = Boolean(product && color && stock > 0);
    const quantity = available ? Math.min(item.quantity, stock) : item.quantity;
    const unitPrice = product ? parsePriceValue(product.price) : null;
    const subtotal =
      available && unitPrice !== null ? unitPrice * quantity : null;

    return {
      item,
      product,
      color,
      stock,
      quantity,
      available,
      subtotal,
    };
  });

  const validItems = resolved.filter((entry) => entry.available);
  const allValid = resolved.length > 0 && validItems.length === resolved.length;
  const totalItems = validItems.reduce((sum, entry) => sum + entry.quantity, 0);
  const grandTotal = validItems.reduce(
    (sum, entry) => sum + (entry.subtotal ?? 0),
    0
  );
  const messengerUrl = settings.messengerUrl?.trim() ?? "";
  const canInquire = allValid;

  const productUrl = (productId: string): string =>
    `${window.location.origin}/products/${encodeURIComponent(productId)}`;

  const handleInquire = async () => {
    if (!canInquire || inquiring) return;
    setInquiring(true);
    setInquiryError(null);
    try {
      const { ref } = await createInquiry(
        validItems.map(({ item, quantity }) => ({
          productId: item.productId,
          colorName: item.colorName,
          size: item.size,
          quantity,
        }))
      );
      setLastRef(ref);

      const lines = validItems.map((entry, index) => {
        const { product, color, item, quantity } = entry;
        if (!product || !color) return "";
        const name = color.name
          ? `${product.name} - ${color.name}`
          : product.name;
        return [
          `${index + 1}. ${name}`,
          ...(item.size ? [`Size: ${item.size}`] : []),
          `Price: ${product.price}`,
          `Quantity: ${quantity}`,
          `Link: ${productUrl(product.id)}`,
        ].join("\n");
      });
      const message =
        [
          `Hi! I'd like to inquire about these ${validItems.length === 1 ? "item" : "items"}:`,
          `Ref: ${ref}`,
        ].join("\n") +
        "\n\n" +
        lines.filter(Boolean).join("\n\n");

      const url = buildMessengerUrl(messengerUrl, message);
      void copyTextToClipboard(message).then((ok) => {
        if (!ok) return;
        setCopied(true);
        if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = window.setTimeout(() => setCopied(false), 2500);
      });
      if (url) {
        const opened = window.open(url, "_blank");
        if (opened) {
          try {
            opened.opener = null;
          } catch {
            /* ignore */
          }
        } else {
          window.location.href = url;
        }
      }
    } catch (err) {
      setInquiryError(
        err instanceof Error
          ? err.message
          : "Couldn't start your inquiry. Please try again."
      );
    } finally {
      setInquiring(false);
    }
  };

  if (bag.items.length === 0) {
    return (
      <section className="max-w-screen-2xl mx-auto px-4 sm:px-6 lg:px-8 py-24 min-h-full flex flex-col items-center justify-center text-center">
        <BagIcon className="w-16 h-16 sm:w-20 sm:h-20 text-gray-300 mb-5" />
        <h1 className="text-2xl sm:text-3xl font-semibold mb-3">
          Your bag is empty
        </h1>
        <p className="text-sm sm:text-base text-gray-500 mb-8">
          Add favourites to your bag and inquire with us.
        </p>
        <Link
          to="/"
          className="inline-block border border-black px-8 py-3 text-xs uppercase tracking-widest hover:bg-black hover:text-white transition-colors"
        >
          Continue Shopping
        </Link>
      </section>
    );
  }

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
      <div className="mb-6 sm:mb-8">
        <h1 className="text-xl sm:text-2xl font-semibold tracking-wide uppercase">
          Shopping Bag
        </h1>
        <p className="mt-1 text-xs uppercase tracking-widest text-gray-500">
          {bag.itemCount} {bag.itemCount === 1 ? "item" : "items"}
        </p>
      </div>

      <div className="flex flex-col lg:flex-row gap-8 lg:gap-14 lg:items-start">
        <div className="flex-1 min-w-0 border-t border-gray-200">
          {resolved.map(({ item, product, color, stock, quantity, available, subtotal }) => {
            const key = `${item.productId}:${item.colorName}:${item.size}`;
            const image = variantImage(color, item.size);
            const imageNode = image ? (
              <ImageWithFallback
                src={image}
                alt={`${product?.name ?? "Product"} - ${color?.name ?? item.colorName}`}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <BagIcon className="w-8 h-8 text-gray-300" />
              </div>
            );
            const label = color?.name ?? item.colorName;

            return (
              <div
                key={key}
                className="flex gap-4 py-5 border-b border-gray-200"
              >
                {product ? (
                  <Link
                    to={`/products/${product.id}`}
                    onClick={() => window.scrollTo(0, 0)}
                    className="block w-20 sm:w-24 aspect-[3/4] bg-gray-100 overflow-hidden shrink-0"
                  >
                    {imageNode}
                  </Link>
                ) : (
                  <div className="w-20 sm:w-24 aspect-[3/4] bg-gray-100 overflow-hidden shrink-0">
                    {imageNode}
                  </div>
                )}

                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      {product ? (
                        <Link
                          to={`/products/${product.id}`}
                          onClick={() => window.scrollTo(0, 0)}
                          className="text-sm font-medium text-gray-900 hover:text-black transition-colors line-clamp-2"
                        >
                          {product.name}
                        </Link>
                      ) : (
                        <p className="text-sm font-medium text-gray-900">
                          Product unavailable
                        </p>
                      )}
                      <p className="mt-1 text-xs uppercase tracking-widest text-gray-500">
                        {label}
                        {item.size ? ` / ${item.size}` : ""}
                      </p>
                      {product && (
                        <p className="mt-2 text-sm text-gray-900">
                          {product.price}
                        </p>
                      )}
                      {!available && (
                        <p className="mt-1 text-xs text-red-700">
                          {productsLoading ? "Loading…" : !product || !color ? "Unavailable" : "Out of stock"}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => bag.removeItem(item)}
                      aria-label={`Remove ${product?.name ?? "item"} from bag`}
                      className="shrink-0 text-gray-400 hover:text-black transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {available && (
                    <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
                      <div className="inline-flex items-stretch border border-gray-300">
                        <button
                          type="button"
                          onClick={() =>
                            bag.setQuantity(item, quantity - 1, stock)
                          }
                          disabled={quantity <= 1}
                          aria-label="Decrease quantity"
                          className="w-8 h-9 flex items-center justify-center text-gray-600 hover:text-black transition-colors disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:text-gray-600"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-9 flex items-center justify-center text-sm tabular-nums border-x border-gray-300">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            bag.setQuantity(item, quantity + 1, stock)
                          }
                          disabled={quantity >= stock}
                          aria-label="Increase quantity"
                          className="w-8 h-9 flex items-center justify-center text-gray-600 hover:text-black transition-colors disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:text-gray-600"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] uppercase tracking-widest text-gray-500">
                          Subtotal
                        </p>
                        <p className="text-sm font-medium">
                          {subtotal != null ? formatPeso(subtotal) : "—"}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <aside className="w-full lg:w-80 shrink-0 border border-gray-200 p-5 sm:p-6 lg:sticky lg:top-24">
          <h2 className="text-xs font-semibold uppercase tracking-widest mb-4">
            Order Summary
          </h2>
          <div className="flex items-center justify-between text-sm">
            <span className="text-gray-500">Total items</span>
            <span>{totalItems}</span>
          </div>
          <div className="mt-4 pt-4 border-t border-gray-200 flex items-center justify-between">
            <span className="text-xs uppercase tracking-widest text-gray-500">
              Grand Total
            </span>
            <span className="text-lg font-semibold">
              {formatPeso(grandTotal)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => void handleInquire()}
            disabled={!canInquire || inquiring}
            className={`mt-6 w-full inline-flex items-center justify-center border px-6 py-3 text-xs uppercase tracking-widest transition-colors ${
              canInquire && !inquiring
                ? "border-black bg-black text-white hover:bg-white hover:text-black"
                : "border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed"
            }`}
          >
            {inquiring ? "Starting Inquiry…" : "Inquire Now"}
          </button>

          {inquiryError && (
            <p className="mt-3 text-xs text-red-700">{inquiryError}</p>
          )}
          {copied && (
            <p className="mt-3 text-xs text-gray-600">
              {lastRef ? `Inquiry ${lastRef} — ` : ""}message copied to clipboard.
            </p>
          )}
          {!messengerUrl && (
            <p className="mt-3 text-xs text-red-700">
              Messenger is not configured, but your inquiry message will still
              be copied.
            </p>
          )}
          {resolved.length > 0 && !allValid && (
            <p className="mt-3 text-xs text-gray-500">
              Remove unavailable items to inquire.
            </p>
          )}
          <p className="mt-3 text-[11px] leading-relaxed text-gray-500">
            You'll be redirected to Messenger with your reference number and
            selected items pre-filled. Final price and availability will be
            confirmed by the store.
          </p>
        </aside>
      </div>
    </section>
  );
}
