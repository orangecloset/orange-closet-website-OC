import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Check, Minus, Plus, X } from "lucide-react";
import { BagIcon, ShareIcon } from "../components/icons";
import { TYPE_LABELS, colorStock, hasSizeSelector, productColorCss, variantImages, type Product } from "../../data/products";
import { getSaleInfo } from "../../data/types";
import { useCatalog } from "../context/CatalogContext";
import { useBag } from "../context/BagContext";
import { useViewport } from "../hooks/useViewport";
import { getCatalogToken, getCatalogUid, getCatalogMode } from "../lib/access";
import ProductCard from "../components/ProductCard";
import RichText from "../components/RichText";
import { isEmptyHtml } from "../../lib/richText";
import { usePageTitle } from "../hooks/usePageTitle";
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";

const MAX_LIGHTBOX_ZOOM = 2;
const PRODUCT_CACHE_FRESH_MS = 30 * 1000;
const PRODUCT_CACHE_TTL_MS = 5 * 60 * 1000;
const PRODUCT_CACHE_MAX_ENTRIES = 40;

type CachedProduct = {
  product: Product;
  cachedAt: number;
};

const productDetailCache = new Map<string, CachedProduct>();

function getProductCacheKey(productId: string, token: string | null): string {
  return `${token ?? ""}\u0000${productId}`;
}

function getCachedProduct(key: string): CachedProduct | undefined {
  const cached = productDetailCache.get(key);
  if (!cached) return undefined;
  if (Date.now() - cached.cachedAt > PRODUCT_CACHE_TTL_MS) {
    productDetailCache.delete(key);
    return undefined;
  }
  productDetailCache.delete(key);
  productDetailCache.set(key, cached);
  return cached;
}

function cacheProduct(key: string, product: Product): void {
  productDetailCache.delete(key);
  productDetailCache.set(key, { product, cachedAt: Date.now() });
  while (productDetailCache.size > PRODUCT_CACHE_MAX_ENTRIES) {
    const oldestKey = productDetailCache.keys().next().value;
    if (oldestKey === undefined) break;
    productDetailCache.delete(oldestKey);
  }
}

function GalleryImage({
  src,
  alt,
  className,
  eager,
  onError,
  onLoad,
  adaptBg,
}: {
  src: string;
  alt: string;
  className?: string;
  eager?: boolean;
  onError?: (src: string) => void;
  onLoad?: (src: string) => void;
  adaptBg?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [wide, setWide] = useState(false);

  if (failed) {
    return (
      <div className={`bg-gray-100 flex items-center justify-center ${className ?? ""}`}>
        <BagIcon className="w-10 h-10 text-gray-300" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      className={`${className ?? ""} ${adaptBg ? (wide ? "bg-white" : "bg-[#f5f5f5]") : ""}`}
      crossOrigin="anonymous"
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      draggable={false}
      onLoad={(e) => {
        const img = e.currentTarget;
        setWide(img.naturalWidth > img.naturalHeight);
        onLoad?.(src);
      }}
      onError={() => {
        setFailed(true);
        onError?.(src);
      }}
    />
  );
}

function getPreviewImages(state: unknown): string[] {
  if (!state || typeof state !== "object" || !("productPreviewImages" in state)) return [];
  const images = state.productPreviewImages;
  return Array.isArray(images)
    ? images.filter((image): image is string => typeof image === "string")
    : [];
}

type ProductDetailPreview = {
  id: string;
  name: string;
  color: string;
  type: string;
  category: string;
  categoryLabel: string;
};

function getProductPreview(state: unknown, productId?: string): ProductDetailPreview | null {
  if (!state || typeof state !== "object" || !("productPreview" in state)) return null;
  const preview = state.productPreview;
  if (!preview || typeof preview !== "object") return null;
  if (
    !("id" in preview) ||
    !("name" in preview) ||
    !("color" in preview) ||
    !("type" in preview) ||
    !("category" in preview) ||
    !("categoryLabel" in preview)
  ) {
    return null;
  }
  if (
    typeof preview.id !== "string" ||
    preview.id !== productId ||
    typeof preview.name !== "string" ||
    typeof preview.color !== "string" ||
    typeof preview.type !== "string" ||
    typeof preview.category !== "string" ||
    typeof preview.categoryLabel !== "string"
  ) {
    return null;
  }
  return {
    id: preview.id,
    name: preview.name,
    color: preview.color,
    type: preview.type,
    category: preview.category,
    categoryLabel: preview.categoryLabel,
  };
}

function DetailSkeleton({
  images = [],
  isCustomer,
  showShareButton,
  preview,
  thumbnailCount = 5,
}: {
  images?: string[];
  isCustomer: boolean;
  showShareButton: boolean;
  preview?: ProductDetailPreview & { typeLabel: string; typeRoute: string };
  thumbnailCount?: number;
}) {
  const bar = "skeleton-shimmer";
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6" aria-label="Loading product">
      <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-14">
        <div className="w-full shrink-0 lg:sticky lg:w-[55%] lg:pt-4 lg:self-start">
          {preview ? (
            <nav className="mb-4 flex flex-wrap items-center gap-1.5 text-[11px] uppercase tracking-wide text-gray-500 sm:mb-6">
              <Link to="/" className="hover:text-black transition-colors">Home</Link>
              <span>/</span>
              <Link to={preview.typeRoute} className="hover:text-black transition-colors">
                {preview.typeLabel}
              </Link>
              <span>/</span>
              <span className="text-gray-400 sm:hidden">…</span>
              <span className="sm:hidden">/</span>
              <Link
                to={`${preview.typeRoute}/${preview.category}`}
                className="hidden sm:inline hover:text-black transition-colors"
              >
                {preview.categoryLabel}
              </Link>
              <span className="hidden sm:inline">/</span>
              <span className="text-gray-900">{preview.name}</span>
            </nav>
          ) : (
            <div className="mb-4 flex h-4 items-center gap-2 sm:mb-6">
              <span className={`${bar} h-3 w-9`} />
              <span className={`${bar} h-3 w-2`} />
              <span className={`${bar} h-3 w-16`} />
              <span className={`${bar} h-3 w-2`} />
              <span className={`${bar} h-3 w-24`} />
            </div>
          )}
          <div className="flex flex-col gap-3 lg:flex-row">
            <div className="flex lg:flex-col gap-2 order-2 lg:order-1 shrink-0 lg:w-20">
              <div className="flex lg:flex-col gap-2 overflow-x-auto lg:overflow-y-auto no-scrollbar pb-1 lg:pb-0 lg:max-h-[min(70vh,640px)]">
                {Array.from({ length: Math.max(5, thumbnailCount, images.length) }, (_, index) => {
                  const frameClass = `relative block shrink-0 w-14 lg:w-20 aspect-square overflow-hidden border ${
                    index === 0 ? "border-black" : "border-transparent"
                  }`;
                  return images[index] ? (
                    <span key={images[index]} className={`${frameClass} bg-gray-100`}>
                      <img
                        src={images[index]}
                        alt=""
                        className={`absolute inset-0 h-full w-full object-cover ${
                          index === 0 ? "opacity-100" : "opacity-60"
                        }`}
                        crossOrigin="anonymous"
                        loading="eager"
                        decoding="async"
                      />
                    </span>
                  ) : (
                    <span key={index} className={`${frameClass} ${bar}`} />
                  );
                })}
              </div>
            </div>
            <div className="order-1 lg:order-2 relative flex-1 bg-[#f5f5f5]">
              <div className="relative aspect-square sm:aspect-[4/3] lg:aspect-[3/4] w-full overflow-hidden">
                {images[0] ? (
                  <img
                    src={images[0]}
                    alt=""
                    className="h-full w-full object-contain"
                    crossOrigin="anonymous"
                    loading="eager"
                    decoding="async"
                  />
                ) : (
                  <div className={`h-full w-full ${bar}`} />
                )}
              </div>
            </div>
          </div>
        </div>
        <div className="w-full min-w-0 lg:flex-1 lg:pt-[17px]">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex h-5 items-center gap-1.5">
                <span className={`${bar} h-4 w-12`} />
                <span className={`${bar} h-4 w-16`} />
              </div>
              <span className={`${bar} mt-1 block h-3 w-24`} />
              {preview ? (
                <h1 className="mt-2 line-clamp-2 text-xl font-semibold leading-snug sm:text-2xl">
                  {preview.name} - {preview.color}
                </h1>
              ) : (
                <>
                  <span className={`${bar} mt-2 block h-6 w-4/5 sm:h-7`} />
                  <span className={`${bar} mt-1 block h-6 w-3/5 sm:h-7`} />
                </>
              )}
              <span className={`${bar} mt-3 block h-5 w-28`} />
            </div>
            {showShareButton && <span className={`${bar} mt-1 h-6 w-6 shrink-0`} />}
          </div>
          <div className="mt-5 border-t border-gray-200 pt-5">
            {preview ? (
              <p className="mb-3 text-xs uppercase tracking-widest text-gray-500">
                Colour: <span className="text-black">{preview.color}</span>
              </p>
            ) : (
              <span className={`${bar} mb-3 block h-3 w-36`} />
            )}
            <div className="flex gap-2">
              {Array.from({ length: 4 }, (_, index) => (
                <span
                  key={index}
                  className={`${bar} h-8 w-8 rounded-full border border-gray-300 ring-1 ring-gray-300 ring-offset-2`}
                />
              ))}
            </div>
          </div>
          <div className="mt-5 border-t border-gray-200 pt-5">
            <span className={`${bar} mb-3 block h-3 w-16`} />
            <div className="flex gap-2">
              {Array.from({ length: 4 }, (_, index) => (
                <span key={index} className={`${bar} h-10 w-14`} />
              ))}
            </div>
          </div>
          {isCustomer && (
            <div className="mt-5 border-t border-gray-200 pt-5">
              <span className={`${bar} mb-3 block h-3 w-20`} />
              <div className="flex gap-3">
                <span className={`${bar} h-11 w-24`} />
                <span className={`${bar} h-11 flex-1`} />
              </div>
            </div>
          )}
          <div className="mt-6 border-t border-gray-200">
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} className="flex h-[53px] items-center gap-3 border-b border-gray-200 py-4">
                <span className={`${bar} h-4 w-4 shrink-0 rounded-full`} />
                <span className={`${bar} h-3 w-32`} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Accordion({
  title,
  children,
  defaultOpen = false,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [height, setHeight] = useState<number | "auto">(defaultOpen ? "auto" : 0);
  const contentRef = useRef<HTMLDivElement>(null);

  const toggle = () => {
    const el = contentRef.current;
    if (!el) return;
    if (!open) {
      setHeight(el.scrollHeight);
      setOpen(true);
    } else {
      setHeight(el.scrollHeight);
      requestAnimationFrame(() => requestAnimationFrame(() => setHeight(0)));
      setOpen(false);
    }
  };

  return (
    <div className="border-b border-gray-200">
      <button
        onClick={toggle}
        className="w-full flex items-center gap-3 py-4 text-left text-sm font-medium text-gray-900"
      >
        <ChevronRight
          className={`w-4 h-4 text-gray-500 shrink-0 transition-transform duration-200 ${
            open ? "rotate-90" : ""
          }`}
        />
        {title}
      </button>
      <div
        style={{ height, overflow: "hidden" }}
        className="transition-[height] duration-300 ease-[cubic-bezier(0.4,0,0.2,1)] will-change-[height]"
        onTransitionEnd={() => { if (open) setHeight("auto"); }}
      >
        <div ref={contentRef} className="pb-5 pl-7 text-sm text-gray-600 space-y-2">
          {children}
        </div>
      </div>
    </div>
  );
}

export default function ProductDetailPage() {
  const { productId } = useParams<{ productId: string }>();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { fetchProduct, fetchProducts, settings, types } = useCatalog();
  const { addItem: addToBag, items: bagItems } = useBag();
  const viewport = useViewport();
  const [product, setProduct] = useState<Product | null>(null);
  const [productLoading, setProductLoading] = useState(true);
  const [initialImagesReady, setInitialImagesReady] = useState(false);
  const [previewImagesReady, setPreviewImagesReady] = useState(false);
  const [loadedThumbnailSources, setLoadedThumbnailSources] = useState<string[]>([]);
  const [similar, setSimilar] = useState<Product[]>([]);
  const colorParam = searchParams.get("color");
  const previewImages = useMemo(() => getPreviewImages(location.state), [location.state]);
  const previewImagesKey = previewImages.join("\u0000");
  const productPreview = useMemo(
    () => getProductPreview(location.state, productId),
    [location.state, productId]
  );
  const previewTypeInfo = productPreview
    ? types.find((type) => type.slug === productPreview.type)
    : undefined;
  const previewDetails = productPreview
    ? {
        ...productPreview,
        typeLabel:
          previewTypeInfo?.label ??
          TYPE_LABELS[productPreview.type as keyof typeof TYPE_LABELS] ??
          productPreview.type,
        typeRoute: previewTypeInfo?.route || `/${productPreview.type}`,
      }
    : undefined;

  useEffect(() => {
    let cancelled = false;
    setPreviewImagesReady(false);
    if (previewImages.length === 0) return;
    Promise.all(
      previewImages.map(
        (src) =>
          new Promise<void>((resolve) => {
            const image = new window.Image();
            image.crossOrigin = "anonymous";
            image.onload = () => resolve();
            image.onerror = () => resolve();
            image.src = src;
            if (image.complete) resolve();
          })
      )
    ).then(() => {
      if (!cancelled) setPreviewImagesReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [previewImages, previewImagesKey]);

  useEffect(() => {
    if (!productId) {
      setProduct(null);
      setProductLoading(false);
      return;
    }
    const tokenAtRequest = getCatalogToken();
    const cacheKey = getProductCacheKey(productId, tokenAtRequest);
    const cached = getCachedProduct(cacheKey);
    setProduct(cached?.product ?? null);
    setProductLoading(!cached);
    setInitialImagesReady(false);
    setLoadedThumbnailSources([]);
    if (cached && Date.now() - cached.cachedAt <= PRODUCT_CACHE_FRESH_MS) return;

    const controller = new AbortController();
    fetchProduct(productId, controller.signal)
      .then((fetchedProduct) => {
        cacheProduct(cacheKey, fetchedProduct);
        setProduct(fetchedProduct);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error("[catalog] failed to load product", error);
        if (!cached || getCatalogToken() !== tokenAtRequest) setProduct(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setProductLoading(false);
      });
    return () => controller.abort();
  }, [fetchProduct, productId]);

  const colorOrder: number[] = (() => {
    if (!product) return [];
    const available: number[] = [];
    const unavailable: number[] = [];
    product.colors.forEach((c, i) => (colorStock(c) > 0 ? available : unavailable).push(i));
    return [...available, ...unavailable];
  })();

  const requestedColorIndex = useMemo(() => {
    if (!product || !colorParam) return null;
    const normalized = colorParam.trim().toLowerCase();
    const idx = product.colors.findIndex(
      (c) => c.name.trim().toLowerCase() === normalized
    );
    return idx >= 0 ? idx : null;
  }, [product, colorParam]);

  const [pickedColor, setPickedColor] = useState<number | null>(null);
  const [selectedSize, setSelectedSize] = useState<string>("");
  const colorIndex = Math.min(
    pickedColor ?? requestedColorIndex ?? colorOrder[0] ?? 0,
    Math.max((product?.colors.length ?? 1) - 1, 0)
  );
  const [imageIndex, setImageIndex] = useState(0);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [lightboxClosing, setLightboxClosing] = useState(false);
  const lightboxCloseTimerRef = useRef<number | undefined>(undefined);
  const lightboxCloseRef = useRef<HTMLButtonElement>(null);
  const [lightboxFade, setLightboxFade] = useState<string | null>(null);
  const lightboxFadeKeyRef = useRef(0);
  const [lightboxZoomed, setLightboxZoomed] = useState(false);
  const lightboxZoomedRef = useRef(false);
  const lightboxZoomRef = useRef({ scale: 1, x: 0, y: 0 });
  const lightboxImageRef = useRef<HTMLDivElement>(null);
  const lightboxPointersRef = useRef(new Map<number, { x: number; y: number }>());
  const lightboxGestureRef = useRef<{ dist: number; midX: number; midY: number } | null>(null);
  const lightboxPanRef = useRef<{ x: number; y: number } | null>(null);
  const lightboxDraggedRef = useRef(false);
  const [failedImages, setFailedImages] = useState<string[]>([]);

  const activeColorObj = product?.colors[colorIndex];
  const activeColor = activeColorObj;
  const activeImages = useMemo(
    () => variantImages(activeColorObj, selectedSize).filter((src) => !failedImages.includes(src)),
    [activeColorObj, selectedSize, failedImages]
  );
  const priorityImages = useMemo(() => activeImages.slice(0, 2), [activeImages]);
  const priorityImagesKey = priorityImages.join("\u0000");

  useEffect(() => {
    if (!product) return;
    let cancelled = false;
    if (priorityImages.length === 0) {
      setInitialImagesReady(true);
      return;
    }
    Promise.all(
      priorityImages.map(
        (src) =>
          new Promise<void>((resolve) => {
            const image = new window.Image();
            image.crossOrigin = "anonymous";
            image.onload = () => resolve();
            image.onerror = () => resolve();
            image.src = src;
            if (image.complete) resolve();
          })
      )
    ).then(() => {
      if (!cancelled) {
        setLoadedThumbnailSources((current) => Array.from(new Set([...current, ...priorityImages])));
        setInitialImagesReady(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [product, priorityImages, priorityImagesKey]);

  const galleryRef = useRef<HTMLDivElement>(null);
  const imageCountRef = useRef(0);
  const imageIndexRef = useRef(0);
  const lockedRef = useRef(false);
  const wheelAccumRef = useRef(0);
  const lockTimeoutRef = useRef<number | undefined>(undefined);
  const lightboxDebounceRef = useRef(false);
  const swipeRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    axis: "x" | "y" | null;
  } | null>(null);
  const ignoreGalleryClickUntilRef = useRef(0);
  const thumbRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const thumbScrollRef = useRef<HTMLDivElement>(null);
  const [thumbScrollState, setThumbScrollState] = useState({ up: false, down: false });
  const [galleryHeight, setGalleryHeight] = useState<number | undefined>(undefined);
  const advanceRef = useRef<(direction: number) => void>(() => {});

  const [isDesktop, setIsDesktop] = useState(
    () => window.matchMedia("(min-width: 1024px)").matches
  );
  const isDesktopRef = useRef(isDesktop);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const update = () => {
      isDesktopRef.current = mq.matches;
      setIsDesktop(mq.matches);
    };
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const finePointerRef = useRef(false);
  useEffect(() => {
    const mq = window.matchMedia("(hover: hover) and (pointer: fine)");
    const update = () => {
      finePointerRef.current = mq.matches;
    };
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const [stickyTop, setStickyTop] = useState(80);
  useLayoutEffect(() => {
    const header = document.querySelector<HTMLElement>("header");
    if (!header) return;
    const update = () => setStickyTop(header.offsetHeight + 24);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  const advanceImage = (direction: number) => {
    if (lockedRef.current) return;
    lockedRef.current = true;
    if (lockTimeoutRef.current) window.clearTimeout(lockTimeoutRef.current);
    lockTimeoutRef.current = window.setTimeout(() => {
      lockedRef.current = false;
    }, 600);
    setImageIndex((prev) => {
      const count = imageCountRef.current;
      if (count <= 1) return prev;
      const next = prev + direction;
      if (next < 0 || next >= count) return prev;
      return next;
    });
  };
  advanceRef.current = advanceImage;

  const navigateLightboxRef = useRef<(direction: number) => void>(() => {});
  navigateLightboxRef.current = (direction: number) => {
    if (lightboxDebounceRef.current) return;
    lightboxDebounceRef.current = true;
    window.setTimeout(() => { lightboxDebounceRef.current = false; }, 400);
    commitLightboxZoom({ scale: 1, x: 0, y: 0 });
    setLightboxIndex((prev) => {
      if (prev === null) return prev;
      const next = (prev + direction + activeImages.length) % activeImages.length;
      lightboxFadeKeyRef.current += 1;
      setLightboxFade(activeImages[prev]);
      return next;
    });
  };

  useEffect(() => {
    const el = galleryRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (!isDesktopRef.current || !finePointerRef.current) return;
      if (imageCountRef.current <= 1) return;
      const delta =
        e.deltaMode === 1
          ? e.deltaY * 16
          : e.deltaMode === 2
            ? e.deltaY * window.innerHeight
            : e.deltaY;
      const direction = delta > 0 ? 1 : -1;
      const current = imageIndexRef.current;
      const canAdvance =
        direction > 0 ? current < imageCountRef.current - 1 : current > 0;
      if (!canAdvance) {
        wheelAccumRef.current = 0;
        return;
      }
      e.preventDefault();
      if (lockedRef.current) {
        wheelAccumRef.current = 0;
        return;
      }
      wheelAccumRef.current += delta;
      if (Math.abs(wheelAccumRef.current) >= 40) {
        wheelAccumRef.current = 0;
        advanceRef.current(direction);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || imageCountRef.current <= 1) return;
      swipeRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        axis: null,
      };
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const swipe = swipeRef.current;
      if (!swipe || swipe.pointerId !== e.pointerId) return;
      const dx = e.clientX - swipe.startX;
      const dy = e.clientY - swipe.startY;
      if (swipe.axis !== null) return;
      if (Math.hypot(dx, dy) < 8) return;
      swipe.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    };

    const finishSwipe = (e: PointerEvent, cancelled: boolean) => {
      const swipe = swipeRef.current;
      if (!swipe || swipe.pointerId !== e.pointerId) return;
      swipeRef.current = null;
      if (cancelled || swipe.axis !== "x" || imageCountRef.current <= 1) return;
      const dx = e.clientX - swipe.startX;
      const dy = e.clientY - swipe.startY;
      if (Math.abs(dx) < 40 || Math.abs(dx) <= Math.abs(dy)) return;
      ignoreGalleryClickUntilRef.current = performance.now() + 350;
      advanceRef.current(dx < 0 ? 1 : -1);
    };

    const handlePointerUp = (e: PointerEvent) => finishSwipe(e, false);
    const handlePointerCancel = (e: PointerEvent) => finishSwipe(e, true);

    el.addEventListener("wheel", handleWheel, { passive: false });
    el.addEventListener("pointerdown", handlePointerDown);
    el.addEventListener("pointermove", handlePointerMove);
    el.addEventListener("pointerup", handlePointerUp);
    el.addEventListener("pointercancel", handlePointerCancel);

    return () => {
      el.removeEventListener("wheel", handleWheel);
      el.removeEventListener("pointerdown", handlePointerDown);
      el.removeEventListener("pointermove", handlePointerMove);
      el.removeEventListener("pointerup", handlePointerUp);
      el.removeEventListener("pointercancel", handlePointerCancel);
    };
  }, [product, initialImagesReady]);

  useEffect(() => {
    setPickedColor(null);
    setImageIndex(0);
    setAdded(false);
    setToastOpen(false);
    setToastClosing(false);
    setQuantity(1);
    setFailedImages([]);
    setSelectedSize("");
  }, [product?.id, colorParam]);

  const handleImageError = (src: string) => {
    setFailedImages((prev) => (prev.includes(src) ? prev : [...prev, src]));
  };

  useEffect(() => {
    if (imageIndex >= activeImages.length) {
      setImageIndex(Math.max(activeImages.length - 1, 0));
    }
  }, [activeImages.length, imageIndex]);

  useEffect(() => {
    imageCountRef.current = activeImages.length;
  }, [activeImages.length]);

  useEffect(() => {
    imageIndexRef.current = imageIndex;
  }, [imageIndex]);

  useEffect(() => {
    const container = thumbScrollRef.current;
    const activeThumb = thumbRefs.current[imageIndex];
    if (!container || !activeThumb) return;
    const thumbRect = activeThumb.getBoundingClientRect();
    const boxRect = container.getBoundingClientRect();
    if (isDesktop) {
      if (thumbRect.top < boxRect.top + 8) {
        container.scrollBy({
          top: thumbRect.top - boxRect.top - 8,
          behavior: "smooth",
        });
      } else if (thumbRect.bottom > boxRect.bottom - 8) {
        container.scrollBy({
          top: thumbRect.bottom - boxRect.bottom + 8,
          behavior: "smooth",
        });
      }
    } else if (thumbRect.left < boxRect.left + 8) {
      container.scrollBy({
        left: thumbRect.left - boxRect.left - 8,
        behavior: "smooth",
      });
    } else if (thumbRect.right > boxRect.right - 8) {
      container.scrollBy({
        left: thumbRect.right - boxRect.right + 8,
        behavior: "smooth",
      });
    }
  }, [imageIndex, isDesktop, activeImages.length]);

  const needsSize = hasSizeSelector(activeColorObj);
  const cmsTypeInfo = product ? types.find((t) => t.slug === product.type) : undefined;
  const typeLabel = product
    ? (cmsTypeInfo?.label ?? TYPE_LABELS[product.type] ?? product.type)
    : undefined;
  const typeRoute = product
    ? (cmsTypeInfo?.route || `/${product.type}`)
    : "/";
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const [addedCount, setAddedCount] = useState(1);
  const [toastOpen, setToastOpen] = useState(false);
  const [toastClosing, setToastClosing] = useState(false);
  const addedTimerRef = useRef<number | undefined>(undefined);
  const toastExitTimerRef = useRef<number | undefined>(undefined);
  const addedDeadlineRef = useRef(0);
  const addedRemainingRef = useRef(0);
  const [copied, setCopied] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [toastKind, setToastKind] = useState<"added" | "copied">("added");
  const copiedTimerRef = useRef<number | undefined>(undefined);
  const isCustomer = getCatalogMode() === "share";

  const variantStock = activeColorObj
    ? needsSize
      ? selectedSize
        ? activeColorObj.sizes.find((s) => s.size === selectedSize)?.stock ?? 0
        : 0
      : colorStock(activeColorObj)
    : 0;

  const inBagQuantity =
    product && activeColorObj
      ? (bagItems.find(
          (item) =>
            item.productId === product.id &&
            item.colorName === activeColorObj.name &&
            item.size === (needsSize ? selectedSize : "")
        )?.quantity ?? 0)
      : 0;
  const remainingStock = Math.max(0, variantStock - inBagQuantity);

  useEffect(() => {
    setQuantity((prev) => Math.max(1, Math.min(prev, Math.max(1, remainingStock))));
  }, [remainingStock, colorIndex, selectedSize]);

  useEffect(() => {
    return () => {
      if (addedTimerRef.current !== undefined) window.clearTimeout(addedTimerRef.current);
      if (toastExitTimerRef.current !== undefined) window.clearTimeout(toastExitTimerRef.current);
      if (copiedTimerRef.current !== undefined) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const clearAddedTimer = () => {
    if (addedTimerRef.current !== undefined) {
      window.clearTimeout(addedTimerRef.current);
      addedTimerRef.current = undefined;
    }
  };

  const clearToastExitTimer = () => {
    if (toastExitTimerRef.current !== undefined) {
      window.clearTimeout(toastExitTimerRef.current);
      toastExitTimerRef.current = undefined;
    }
  };

  const beginToastExit = () => {
    clearToastExitTimer();
    setToastClosing(true);
    toastExitTimerRef.current = window.setTimeout(() => {
      toastExitTimerRef.current = undefined;
      setToastOpen(false);
      setToastClosing(false);
    }, 300);
  };

  const startAddedTimer = (ms: number) => {
    clearAddedTimer();
    addedRemainingRef.current = ms;
    addedDeadlineRef.current = Date.now() + ms;
    addedTimerRef.current = window.setTimeout(() => {
      addedTimerRef.current = undefined;
      addedRemainingRef.current = 0;
      setAdded(false);
      beginToastExit();
    }, ms);
  };

  const pauseAddedTimer = () => {
    if (addedTimerRef.current === undefined) return;
    clearAddedTimer();
    addedRemainingRef.current = Math.max(0, addedDeadlineRef.current - Date.now());
  };

  const resumeAddedTimer = () => {
    if (addedTimerRef.current !== undefined || addedRemainingRef.current <= 0) return;
    startAddedTimer(addedRemainingRef.current);
  };

  const handleSelectColor = (index: number) => {
    setPickedColor(index);
    setImageIndex(0);
    setSelectedSize("");
    setQuantity(1);
    clearAddedTimer();
    addedRemainingRef.current = 0;
    setAdded(false);
    if (toastOpen) beginToastExit();
  };

  const handleSelectSize = (size: string) => {
    setSelectedSize(size);
    setImageIndex(0);
    setQuantity(1);
    clearAddedTimer();
    addedRemainingRef.current = 0;
    setAdded(false);
    if (toastOpen) beginToastExit();
  };

  const atBagLimit =
    isCustomer &&
    Boolean(product) &&
    Boolean(activeColorObj) &&
    variantStock > 0 &&
    (!needsSize || Boolean(selectedSize)) &&
    remainingStock <= 0;

  const canAddToBag =
    isCustomer &&
    Boolean(product) &&
    Boolean(activeColorObj) &&
    variantStock > 0 &&
    remainingStock > 0 &&
    (!needsSize || Boolean(selectedSize));

  const handleAddToBag = () => {
    if (!product || !activeColorObj || !canAddToBag) return;
    const addedQuantity = Math.min(quantity, remainingStock);
    addToBag(
      {
        productId: product.id,
        colorName: activeColorObj.name,
        size: needsSize ? selectedSize : "",
      },
      quantity,
      variantStock
    );
    setAddedCount(addedQuantity);
    setAdded(true);
    setToastKind("added");
    clearToastExitTimer();
    setToastClosing(false);
    setToastOpen(true);
    startAddedTimer(4000);
  };

  const showCopiedToast = () => {
    setCopied(true);
    if (copiedTimerRef.current !== undefined) window.clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = window.setTimeout(() => {
      copiedTimerRef.current = undefined;
      setCopied(false);
    }, 5000);
    clearAddedTimer();
    addedRemainingRef.current = 0;
    setAdded(false);
    setToastKind("copied");
    clearToastExitTimer();
    setToastClosing(false);
    setToastOpen(true);
    startAddedTimer(4000);
  };

  const handleShare = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      const token = getCatalogToken();
      if (!token) return;
      const res = await fetch("/api/catalog-links/share", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Catalog-Token": token },
        body: JSON.stringify({ uid: getCatalogUid() }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; token?: string } | null;
      if (!res.ok || !data?.ok || !data.token) return;
      const path = window.location.pathname;
      const url = `${window.location.origin}/catalog/access?t=${encodeURIComponent(data.token)}&p=${encodeURIComponent(path)}`;
      const canNativeShare = typeof navigator.share === "function";
      if (canNativeShare && viewport !== "desktop") {
        try {
          // Pass only the URL so the shared text is the plain link, not a title + link.
          await navigator.share({ url });
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") return;
        }
      }
      await navigator.clipboard.writeText(url);
      showCopiedToast();
    } catch {
      // user cancelled or error
    } finally {
      setSharing(false);
    }
  };

  useEffect(() => {
    if (!product) {
      setSimilar([]);
      return;
    }
    const controller = new AbortController();
    const limit = viewport === "mobile" ? 4 : viewport === "tablet" ? 6 : 8;
    fetchProducts({
      type: product.type,
      category: product.category,
      excludeId: product.id,
      sort: "newest",
      limit,
    }, controller.signal)
      .then((result) => {
        if (result.data.length >= limit) {
          setSimilar(result.data);
          return;
        }
        return fetchProducts({
          type: product.type,
          excludeId: product.id,
          excludeCategory: product.category,
          sort: "newest",
          limit: 30,
        }, controller.signal).then((fallback) => {
          setSimilar([...result.data, ...fallback.data].slice(0, limit));
        });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.error("[catalog] failed to load related products", error);
        }
      });
    return () => controller.abort();
  }, [fetchProducts, product, viewport]);

  usePageTitle(
    product
      ? `${product.name}${product.colors[colorIndex] ? ` - ${product.colors[colorIndex].name}` : ""}`
      : "Product Not Found"
  );

  const updateThumbScrollState = useCallback(() => {
    const el = thumbScrollRef.current;
    if (!el) return;
    setThumbScrollState((prev) => {
      const next = {
        up: el.scrollTop > 4,
        down: el.scrollTop + el.clientHeight < el.scrollHeight - 4,
      };
      return next.up === prev.up && next.down === prev.down ? prev : next;
    });
  }, []);

  useEffect(() => {
    const el = thumbScrollRef.current;
    if (!el) return;
    updateThumbScrollState();
    el.addEventListener("scroll", updateThumbScrollState, { passive: true });
    const observer = new ResizeObserver(updateThumbScrollState);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", updateThumbScrollState);
      observer.disconnect();
    };
  }, [updateThumbScrollState, activeImages.length, isDesktop, galleryHeight]);

  useEffect(() => {
    if (!isDesktop) {
      setGalleryHeight(undefined);
      setThumbScrollState({ up: false, down: false });
      return;
    }
    const gallery = galleryRef.current;
    if (!gallery) return;
    const update = () => setGalleryHeight(gallery.offsetHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(gallery);
    return () => observer.disconnect();
  }, [isDesktop, activeImages.length]);

  const scrollThumbs = (direction: number) => {
    thumbScrollRef.current?.scrollBy({
      top: direction * 96,
      left: direction * 96,
      behavior: "smooth",
    });
  };

  const showThumbChevrons = isDesktop && activeImages.length > 7;

  const openLightbox = useCallback((index: number) => {
    if (lightboxCloseTimerRef.current) {
      window.clearTimeout(lightboxCloseTimerRef.current);
      lightboxCloseTimerRef.current = undefined;
    }
    setLightboxClosing(false);
    setLightboxIndex(index);
  }, []);

  const closeLightbox = useCallback(() => {
    if (lightboxCloseTimerRef.current) {
      window.clearTimeout(lightboxCloseTimerRef.current);
    }
    setLightboxClosing(true);
    lightboxCloseTimerRef.current = window.setTimeout(() => {
      setLightboxIndex(null);
      setLightboxClosing(false);
      setLightboxFade(null);
      lightboxCloseTimerRef.current = undefined;
    }, 300);
  }, []);

  useEffect(
    () => () => {
      if (lightboxCloseTimerRef.current) {
        window.clearTimeout(lightboxCloseTimerRef.current);
      }
    },
    []
  );

  const lightboxOpen = lightboxIndex !== null;

  useEffect(() => {
    if (!lightboxOpen) return;
    const scrollY = window.scrollY;
    const body = document.body;
    const prevRootOverscroll = document.documentElement.style.overscrollBehavior;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyOverscroll = body.style.overscrollBehavior;
    const prevBodyPaddingRight = body.style.paddingRight;
    const prevBodyPosition = body.style.position;
    const prevBodyTop = body.style.top;
    const prevBodyLeft = body.style.left;
    const prevBodyRight = body.style.right;
    const prevBodyWidth = body.style.width;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

    document.documentElement.style.overscrollBehavior = "none";
    body.style.overscrollBehavior = "none";
    if (scrollbarWidth > 0) {
      const currentPadding = parseFloat(window.getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = `${currentPadding + scrollbarWidth}px`;
    }
    // Pin the page in place instead of setting overflow hidden on <html>, which
    // resets the scroll position to the top on some mobile browsers.
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";

    lightboxCloseRef.current?.focus();

    const lightbox = document.querySelector("[data-lightbox]") as HTMLElement | null;
    const getFocusable = () => lightbox ? Array.from(lightbox.querySelectorAll<HTMLElement>("button, [href], [tabindex]:not([tabindex='-1'])")) : [];

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { closeLightbox(); return; }
      if (e.key === "ArrowRight") { navigateLightboxRef.current(1); return; }
      if (e.key === "ArrowLeft") { navigateLightboxRef.current(-1); return; }
      if (e.key === "Tab") {
        const focusable = getFocusable();
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first) { e.preventDefault(); last.focus(); }
        } else {
          if (document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      document.documentElement.style.overscrollBehavior = prevRootOverscroll;
      body.style.overflow = prevBodyOverflow;
      body.style.overscrollBehavior = prevBodyOverscroll;
      body.style.paddingRight = prevBodyPaddingRight;
      body.style.position = prevBodyPosition;
      body.style.top = prevBodyTop;
      body.style.left = prevBodyLeft;
      body.style.right = prevBodyRight;
      body.style.width = prevBodyWidth;
      window.removeEventListener("keydown", handleKey);
      window.scrollTo({ top: scrollY, left: 0, behavior: "instant" as ScrollBehavior });
    };
  }, [lightboxOpen, closeLightbox]);

  const commitLightboxZoom = useCallback((next: { scale: number; x: number; y: number }) => {
    lightboxZoomRef.current = next;
    const el = lightboxImageRef.current;
    if (el) {
      el.style.transform =
        next.scale === 1 && next.x === 0 && next.y === 0
          ? ""
          : `translate3d(${next.x}px, ${next.y}px, 0) scale(${next.scale})`;
    }
    const zoomed = next.scale > 1;
    if (lightboxZoomedRef.current !== zoomed) {
      lightboxZoomedRef.current = zoomed;
      setLightboxZoomed(zoomed);
    }
  }, []);

  const applyLightboxZoom = useCallback(
    (targetScale: number, clientX: number, clientY: number, panX = 0, panY = 0) => {
      const el = lightboxImageRef.current;
      const current = lightboxZoomRef.current;
      const scale = Math.min(MAX_LIGHTBOX_ZOOM, Math.max(1, targetScale));
      if (!el) {
        commitLightboxZoom({ scale, x: 0, y: 0 });
        return;
      }
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const ratio = scale / current.scale;
      let x = current.x + (clientX - cx) * (1 - ratio) + panX;
      let y = current.y + (clientY - cy) * (1 - ratio) + panY;
      if (scale <= 1) {
        x = 0;
        y = 0;
      } else {
        const maxX = (el.offsetWidth * (scale - 1)) / 2;
        const maxY = (el.offsetHeight * (scale - 1)) / 2;
        x = Math.max(-maxX, Math.min(maxX, x));
        y = Math.max(-maxY, Math.min(maxY, y));
      }
      commitLightboxZoom({ scale, x, y });
    },
    [commitLightboxZoom]
  );

  useEffect(() => {
    lightboxPointersRef.current.clear();
    lightboxGestureRef.current = null;
    lightboxPanRef.current = null;
    commitLightboxZoom({ scale: 1, x: 0, y: 0 });
  }, [lightboxIndex, commitLightboxZoom]);

  useEffect(() => {
    const el = lightboxImageRef.current;
    if (!el || lightboxIndex === null) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      applyLightboxZoom(
        lightboxZoomRef.current.scale * Math.exp(-e.deltaY * 0.0015),
        e.clientX,
        e.clientY
      );
    };
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [lightboxIndex, applyLightboxZoom]);

  const handleLightboxPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    lightboxDraggedRef.current = false;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const pointers = lightboxPointersRef.current;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      lightboxPanRef.current = { x: e.clientX, y: e.clientY };
      lightboxGestureRef.current = null;
    } else if (pointers.size === 2) {
      const [a, b] = Array.from(pointers.values());
      lightboxGestureRef.current = {
        dist: Math.hypot(a.x - b.x, a.y - b.y),
        midX: (a.x + b.x) / 2,
        midY: (a.y + b.y) / 2,
      };
      lightboxPanRef.current = null;
    }
  };

  const handleLightboxPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const pointers = lightboxPointersRef.current;
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size >= 2) {
      lightboxDraggedRef.current = true;
      const [a, b] = Array.from(pointers.values());
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const gesture = lightboxGestureRef.current;
      if (gesture) {
        const ratio = gesture.dist > 0 ? dist / gesture.dist : 1;
        applyLightboxZoom(
          lightboxZoomRef.current.scale * ratio,
          midX,
          midY,
          midX - gesture.midX,
          midY - gesture.midY
        );
      }
      lightboxGestureRef.current = { dist, midX, midY };
      return;
    }

    const el = lightboxImageRef.current;
    const pan = lightboxPanRef.current;
    const current = lightboxZoomRef.current;
    if (!el || !pan || current.scale <= 1) return;
    const dx = e.clientX - pan.x;
    const dy = e.clientY - pan.y;
    if (dx === 0 && dy === 0) return;
    lightboxDraggedRef.current = true;
    lightboxPanRef.current = { x: e.clientX, y: e.clientY };
    const maxX = (el.offsetWidth * (current.scale - 1)) / 2;
    const maxY = (el.offsetHeight * (current.scale - 1)) / 2;
    commitLightboxZoom({
      scale: current.scale,
      x: Math.max(-maxX, Math.min(maxX, current.x + dx)),
      y: Math.max(-maxY, Math.min(maxY, current.y + dy)),
    });
  };

  const handleLightboxPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const pointers = lightboxPointersRef.current;
    pointers.delete(e.pointerId);
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    lightboxGestureRef.current = null;
    if (pointers.size === 1) {
      const remaining = Array.from(pointers.values())[0];
      lightboxPanRef.current = { x: remaining.x, y: remaining.y };
    } else if (pointers.size === 0) {
      lightboxPanRef.current = null;
    }
  };

  const handleLightboxDoubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (lightboxZoomRef.current.scale > 1) {
      commitLightboxZoom({ scale: 1, x: 0, y: 0 });
    } else {
      applyLightboxZoom(MAX_LIGHTBOX_ZOOM, e.clientX, e.clientY);
    }
  };

  if (!product) {
    if (productLoading) {
      return (
        <DetailSkeleton
          images={previewImagesReady ? previewImages : []}
          isCustomer={isCustomer}
          showShareButton={!isCustomer && settings.showShareButton}
          preview={previewDetails}
          thumbnailCount={previewImages.length}
        />
      );
    }
    return (
      <section className="max-w-screen-2xl mx-auto px-4 sm:px-6 lg:px-8 py-24 min-h-full flex flex-col items-center justify-center text-center">
        <h1 className="text-2xl sm:text-3xl lg:text-4xl font-semibold mb-3">Product not found</h1>
        <p className="text-sm sm:text-base text-gray-500 mb-8">
          We could not find the product you are looking for.
        </p>
        <Link
          to="/"
          className="inline-block border border-black px-8 py-3 text-xs uppercase tracking-widest hover:bg-black hover:text-white transition-colors"
        >
          Back to Home
        </Link>
      </section>
    );
  }

  if (!initialImagesReady) {
    return (
      <DetailSkeleton
        images={previewImagesReady ? previewImages : []}
        isCustomer={isCustomer}
        showShareButton={!isCustomer && settings.showShareButton}
        preview={previewDetails}
        thumbnailCount={activeImages.length}
      />
    );
  }

  const color = activeColor!;

  return (
    <>
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">

      <div className="flex flex-col lg:flex-row gap-8 lg:gap-14 lg:items-start">

        <div
          className="w-full lg:w-[55%] shrink-0 lg:sticky lg:pt-4 lg:self-start"
          style={{ top: stickyTop }}
        >
          <nav className="text-[11px] text-gray-500 uppercase tracking-wide mb-4 sm:mb-6 flex flex-wrap items-center gap-1.5">
            <Link to="/" className="hover:text-black transition-colors">
              Home
            </Link>
            <span>/</span>
            <Link to={typeRoute} className="hover:text-black transition-colors">
              {typeLabel}
            </Link>
            <span>/</span>
            <span className="sm:hidden text-gray-400">…</span>
            <span className="sm:hidden">/</span>
            <Link
              to={`${typeRoute}/${product.category}`}
              className="hidden sm:inline hover:text-black transition-colors"
            >
              {product.categoryLabel}
            </Link>
            <span className="hidden sm:inline">/</span>
            <span className="text-gray-900">{product.name}</span>
          </nav>
          <div className="flex flex-col lg:flex-row gap-3">

            <div className="flex lg:flex-col gap-2 order-2 lg:order-1 shrink-0 lg:w-20">
              {showThumbChevrons && (
                <button
                  type="button"
                  onClick={() => scrollThumbs(-1)}
                  aria-label="Scroll thumbnails up"
                  disabled={!thumbScrollState.up}
                  className="flex items-center justify-center h-6 w-full text-gray-700 hover:text-black transition-colors disabled:opacity-40 disabled:cursor-default disabled:hover:text-gray-700"
                >
                  <ChevronUp className="w-4 h-4" />
                </button>
              )}
              <div
                  ref={thumbScrollRef}
                  onScroll={updateThumbScrollState}
                  className="flex lg:flex-col gap-2 overflow-x-auto lg:overflow-y-auto no-scrollbar pb-1 lg:pb-0 lg:max-h-[min(70vh,640px)]"
                  style={
                    showThumbChevrons && galleryHeight !== undefined
                      ? { maxHeight: Math.max(0, galleryHeight - 64) }
                      : undefined
                  }
                >
                {activeImages.map((src, i) => (
                  <button
                    key={i}
                    ref={(el) => {
                      thumbRefs.current[i] = el;
                    }}
                    onClick={() => setImageIndex(i)}
                    className={`relative shrink-0 w-14 lg:w-20 aspect-square bg-gray-100 border overflow-hidden transition-all ${
                      i === imageIndex
                        ? "border-black opacity-100"
                        : "border-transparent opacity-60 hover:opacity-100 hover:border-gray-300"
                    }`}
                    aria-label={`View image ${i + 1}`}
                  >
                    <GalleryImage
                      key={src}
                      src={src}
                      alt={`${product.name} - ${color.name} view ${i + 1}`}
                      className="w-full h-full object-cover"
                      eager={i < 2}
                      onError={handleImageError}
                      onLoad={(loadedSrc) =>
                        setLoadedThumbnailSources((current) =>
                          current.includes(loadedSrc) ? current : [...current, loadedSrc]
                        )
                      }
                    />
                    {!loadedThumbnailSources.includes(src) && (
                      <span
                        className="skeleton-shimmer absolute inset-0"
                      />
                    )}
                  </button>
                ))}
              </div>
              {showThumbChevrons && (
                <button
                  type="button"
                  onClick={() => scrollThumbs(1)}
                  aria-label="Scroll thumbnails down"
                  disabled={!thumbScrollState.down}
                  className="flex items-center justify-center h-6 w-full text-gray-700 hover:text-black transition-colors disabled:opacity-40 disabled:cursor-default disabled:hover:text-gray-700"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              )}
            </div>

            <div
              ref={galleryRef}
              className="order-1 lg:order-2 relative flex-1 touch-pan-y bg-[#f5f5f5] cursor-zoom-in select-none"
              onClick={() => {
                if (performance.now() < ignoreGalleryClickUntilRef.current) return;
                if (activeImages.length > 0) openLightbox(imageIndex);
              }}
            >
              <div className="relative aspect-square sm:aspect-[4/3] lg:aspect-[3/4] w-full overflow-hidden">
                {activeImages.length > 0 ? (
                  <div
                    className="h-full flex flex-row lg:flex-col will-change-transform transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    style={{
                      transform: isDesktop
                        ? `translateY(-${imageIndex * 100}%)`
                        : `translateX(-${imageIndex * 100}%)`,
                    }}
                  >
                    {activeImages.map((src, idx) => (
                      <div key={src} className="h-full w-full shrink-0">
                        <GalleryImage
                          src={src}
                          alt={`${product.name} - ${color.name}`}
                          className="w-full h-full object-contain"
                          eager={idx < 2}
                          onError={handleImageError}
                          adaptBg={viewport === "mobile"}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <BagIcon className="w-10 h-10 text-gray-300" />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="w-full lg:flex-1 min-w-0 lg:pt-[17px]">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                {(() => {
                  const saleInfo = getSaleInfo(product.price, product.compareAtPrice);
                  return (
                    <>
                      {product.isNew && (
                        <span className="inline-block border border-black px-2 py-[3px] text-[10px] uppercase tracking-widest leading-none">
                          New
                        </span>
                      )}
                      {colorStock(color) === 0 && (
                        <span className="inline-block border border-red-800/90 bg-red-800/90 text-white px-2 py-[3px] text-[10px] uppercase tracking-widest leading-none">
                          Sold Out
                        </span>
                      )}
                      {saleInfo.onSale && (
                        <span className="inline-block border border-black bg-black text-white px-2 py-[3px] text-[10px] uppercase tracking-widest leading-none">
                          {saleInfo.label}
                        </span>
                      )}
                    </>
                  );
                })()}
                {colorStock(color) > 0 && settings.showStockOnStorefront && (
                  <span className="inline-block text-[10px] uppercase tracking-widest px-2 py-[3px] border border-gray-100 bg-gray-100 text-gray-600 leading-none">
                    {colorStock(color)} in stock
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-gray-500">{product.brand}</p>
              <h1 className="text-xl sm:text-2xl font-semibold leading-snug line-clamp-2">
                {product.name} - {color.name}
              </h1>
              <p className="mt-2 text-base">
                {product.price}
                {product.compareAtPrice && (
                  <span className="ml-2 text-gray-400 line-through">
                    {product.compareAtPrice}
                  </span>
                )}
              </p>
            </div>
            {settings.showShareButton && getCatalogMode() === "grant" && (
              <button
                onClick={handleShare}
                disabled={sharing || copied}
                aria-label="Share this product"
                className={`shrink-0 mt-1 transition-colors ${copied ? "text-black cursor-default" : sharing ? "opacity-50 cursor-not-allowed" : "text-gray-500 hover:text-black"}`}
              >
                {copied ? <Check className="w-5 h-5" /> : <ShareIcon className="w-5 h-5" />}
              </button>
            )}
          </div>

          <div className="border-t border-gray-200 mt-5 pt-5">
            <p className="text-xs uppercase tracking-widest text-gray-500 mb-3">
              Colour: <span className="text-black">{color.name}</span>
            </p>
            <div className="flex items-center gap-2">
              {colorOrder.map((i) => {
                const swatch = product.colors[i];
                return (
                  <button
                    key={swatch.name}
                    onClick={() => handleSelectColor(i)}
                    aria-label={`Select colour ${swatch.name}`}
                    className={`w-8 h-8 rounded-full border transition-all ${
                      i === colorIndex
                        ? "border-black ring-1 ring-black ring-offset-2"
                        : "border-gray-300 hover:border-black"
                    }`}
                    style={{ background: productColorCss(swatch) }}
                  />
                );
              })}
            </div>
          </div>

          {needsSize && activeColorObj && (
            <div className="border-t border-gray-200 mt-5 pt-5">
              <p className="text-xs uppercase tracking-widest text-gray-500 mb-3">
                Size{selectedSize ? `: ${selectedSize}` : ""}
              </p>
              <div className="flex flex-wrap gap-2">
                {activeColorObj.sizes?.map((vs) => {
                  const out = vs.stock <= 0;
                  const selected = vs.size === selectedSize;
                  return (
                    <button
                      key={vs.size}
                      onClick={() => !out && handleSelectSize(vs.size)}
                      disabled={out}
                      title={out ? "Out of stock" : `${vs.stock} available`}
                      className={`relative min-w-[3rem] px-4 py-2.5 text-sm font-medium border transition-all ${
                        out
                          ? "border-gray-200 text-gray-300 cursor-not-allowed line-through bg-gray-50"
                          : selected
                            ? "border-black bg-black text-white shadow-sm"
                            : "border-gray-300 hover:border-black hover:shadow-sm"
                      }`}
                    >
                      {vs.size}
                    </button>
                  );
                })}
              </div>
              {selectedSize && settings.showStockOnStorefront && (() => {
                const vs = activeColorObj.sizes?.find((s) => s.size === selectedSize);
                if (!vs) return null;
                return (
                  <p className="mt-2 text-xs text-gray-500">
                    {vs.stock <= 5
                      ? `Only ${vs.stock} left in stock`
                      : `${vs.stock} available`}
                  </p>
                );
              })()}
            </div>
          )}

          {isCustomer && (
            <div className="border-t border-gray-200 mt-5 pt-5">
              <p className="text-xs uppercase tracking-widest text-gray-500 mb-3">
                Quantity
                {inBagQuantity > 0 && (
                  <span> · Already in bag: {inBagQuantity}</span>
                )}
              </p>
              <div className="flex items-stretch gap-3">
                <div className="inline-flex items-stretch border border-gray-300 shrink-0">
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    disabled={quantity <= 1 || remainingStock <= 0}
                    aria-label="Decrease quantity"
                    className="w-9 flex items-center justify-center text-gray-600 hover:text-black transition-colors disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:text-gray-600"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-10 flex items-center justify-center text-sm tabular-nums border-x border-gray-300">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setQuantity((q) => Math.min(Math.max(1, remainingStock), q + 1))
                    }
                    disabled={remainingStock <= 0 || quantity >= remainingStock}
                    aria-label="Increase quantity"
                    className="w-9 flex items-center justify-center text-gray-600 hover:text-black transition-colors disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:text-gray-600"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                {!added && atBagLimit ? (
                  <Link
                    to="/shopping-bag"
                    className="flex-1 min-w-0 inline-flex items-center justify-center gap-2 border border-black bg-black px-4 py-3 text-xs uppercase tracking-widest text-white transition-colors hover:bg-white hover:text-black"
                  >
                    <Check className="w-4 h-4 shrink-0" />
                    In your bag
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={handleAddToBag}
                    disabled={!canAddToBag || added}
                    className={`flex-1 min-w-0 inline-flex items-center justify-center gap-2 border px-4 py-3 text-xs uppercase tracking-widest transition-colors ${
                      added
                        ? "border-black bg-black text-white cursor-default"
                        : !canAddToBag
                          ? "border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed"
                          : "border-black bg-black text-white hover:bg-white hover:text-black"
                    }`}
                  >
                    {added ? (
                      <>
                        <Check className="w-4 h-4 shrink-0" />
                        Added to Bag
                      </>
                    ) : (
                      "Add to Bag"
                    )}
                  </button>
                )}
              </div>
              {needsSize && !selectedSize && variantStock === 0 && (
                <p className="mt-2 text-xs text-gray-500">
                  Select a size to add this item to your bag.
                </p>
              )}
            </div>
          )}

          <div className="mt-6 border-t border-gray-200">
            {(product.sections ?? [])
              .filter((section) => !isEmptyHtml(section.body))
              .map((section) => (
                <Accordion key={section.title} title={section.title} defaultOpen={product.sectionsOpen}>
                  <RichText html={section.body} />
                </Accordion>
              ))}
          </div>
        </div>
      </div>
    </div>

      {similar.length > 0 && (
        <section className="mt-8 mb-8 sm:mt-16 sm:mb-16 px-4 sm:px-6 lg:px-10">
          <h2 className="text-xl font-bold mb-6">You May Also Like</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5">
              {similar.map((item) => (
                <div key={item.id} onClick={() => window.scrollTo(0, 0)}>
                  <ProductCard product={item} variant="compact" />
                </div>
              ))}
            </div>
        </section>
      )}

      {toastOpen && toastKind === "added" && (
        <Link
          to="/shopping-bag"
          aria-label={`${addedCount} ${addedCount === 1 ? "item" : "items"} added. View bag.`}
          onMouseEnter={pauseAddedTimer}
          onMouseLeave={resumeAddedTimer}
          className={`toast ${toastClosing ? "anim-out pointer-events-none" : "anim-in"} fixed bottom-4 sm:bottom-6 left-1/2 z-[110] inline-flex max-w-[calc(100vw-1.5rem)] items-center gap-1.5 sm:gap-2 whitespace-nowrap border border-black bg-black px-3.5 sm:px-5 py-2.5 sm:py-3 text-[10px] sm:text-xs uppercase tracking-widest text-white shadow-lg transition-colors hover:bg-white hover:text-black`}
        >
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>{addedCount} {addedCount === 1 ? "item" : "items"} added</span>
          <span aria-hidden="true" className="opacity-50">·</span>
          <span className="underline underline-offset-4">View bag</span>
        </Link>
      )}

      {toastOpen && toastKind === "copied" && (
        <div
          role="status"
          aria-live="polite"
          className={`toast ${toastClosing ? "anim-out pointer-events-none" : "anim-in"} pointer-events-none fixed bottom-4 sm:bottom-6 left-1/2 z-[110] inline-flex max-w-[calc(100vw-1.5rem)] items-center gap-1.5 sm:gap-2 whitespace-nowrap border border-black bg-black px-3.5 sm:px-5 py-2.5 sm:py-3 text-[10px] sm:text-xs uppercase tracking-widest text-white shadow-lg`}
        >
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>Link copied</span>
        </div>
      )}

      {lightboxIndex !== null && activeImages[lightboxIndex] && (
        <div
          data-lightbox
          className={`lightbox fixed inset-0 z-[100] flex touch-none items-center justify-center overflow-hidden overscroll-none bg-black/90 ${
            lightboxClosing ? "anim-out pointer-events-none" : "anim-in"
          }`}
          onClick={(e) => {
            if (e.target !== e.currentTarget) return;
            if (lightboxDraggedRef.current) { lightboxDraggedRef.current = false; return; }
            closeLightbox();
          }}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) lightboxDraggedRef.current = false;
          }}
        >
          <button
            ref={lightboxCloseRef}
            onClick={closeLightbox}
            className="absolute top-4 right-4 text-white/80 hover:text-white transition-colors z-10"
            aria-label="Close"
          >
            <X className="w-8 h-8" />
          </button>

          {activeImages.length > 1 && !lightboxZoomed && (
            <button
              onClick={(e) => { e.stopPropagation(); navigateLightboxRef.current(-1); }}
              className="absolute bottom-4 left-1/2 z-10 flex h-10 w-10 -translate-x-[calc(100%+0.375rem)] items-center justify-center rounded-full bg-white/10 text-white/90 backdrop-blur-sm transition-colors hover:bg-white/20 hover:text-white md:bottom-auto md:left-2 md:top-1/2 md:h-auto md:w-auto md:-translate-x-0 md:-translate-y-1/2 md:bg-transparent md:text-gray-400 md:backdrop-blur-none md:hover:bg-transparent"
              aria-label="Previous image"
            >
              <ChevronLeft className="h-5 w-5 md:h-10 md:w-10" />
            </button>
          )}

          {activeImages.length > 1 && !lightboxZoomed && (
            <button
              onClick={(e) => { e.stopPropagation(); navigateLightboxRef.current(1); }}
              className="absolute bottom-4 left-1/2 z-10 flex h-10 w-10 translate-x-[0.375rem] items-center justify-center rounded-full bg-white/10 text-white/90 backdrop-blur-sm transition-colors hover:bg-white/20 hover:text-white md:bottom-auto md:left-auto md:right-2 md:top-1/2 md:h-auto md:w-auto md:translate-x-0 md:-translate-y-1/2 md:bg-transparent md:text-gray-400 md:backdrop-blur-none md:hover:bg-transparent"
              aria-label="Next image"
            >
              <ChevronRight className="h-5 w-5 md:h-10 md:w-10" />
            </button>
          )}

          <div
            ref={lightboxImageRef}
            className={`relative max-h-[80vh] max-w-[90vw] touch-none select-none sm:max-h-[90vh] md:max-w-[calc(100vw-7rem)] ${
              lightboxZoomed ? "cursor-grab" : "cursor-zoom-in"
            }`}
            style={{ transformOrigin: "center center" }}
            onPointerDown={handleLightboxPointerDown}
            onPointerMove={handleLightboxPointerMove}
            onPointerUp={handleLightboxPointerEnd}
            onPointerCancel={handleLightboxPointerEnd}
            onDoubleClick={handleLightboxDoubleClick}
          >
            <img
              src={activeImages[lightboxIndex]}
              alt={`${product.name} - ${color.name}`}
              crossOrigin="anonymous"
              className={`lightbox-image max-h-[80vh] max-w-[90vw] object-contain select-none sm:max-h-[90vh] md:max-w-[calc(100vw-7rem)] ${
                lightboxClosing ? "" : "anim-in"
              }`}
              draggable={false}
            />
          </div>

          {lightboxFade && !lightboxZoomed && (
            <img
              key={lightboxFadeKeyRef.current}
              src={lightboxFade}
              alt={`${product.name} - ${color.name}`}
              crossOrigin="anonymous"
              className="pointer-events-none absolute left-1/2 top-1/2 z-[5] max-h-[80vh] max-w-[90vw] -translate-x-1/2 -translate-y-1/2 object-contain select-none sm:max-h-[90vh] md:max-w-[calc(100vw-7rem)]"
              style={{ transition: "opacity 350ms ease-out", opacity: 1 }}
              ref={(el) => {
                if (el) {
                  requestAnimationFrame(() => { el.style.opacity = "0"; });
                }
              }}
              onTransitionEnd={() => setLightboxFade(null)}
              draggable={false}
            />
          )}
        </div>
      )}
    </>
  );
}