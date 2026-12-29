import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { X, ChevronDown } from "lucide-react";
import { BagIcon, MenuIcon, SearchIcon, ShareIcon } from "./icons";
import { TYPE_LABELS, primaryColor, type Product } from "../../data/products";
import { useCatalog } from "../context/CatalogContext";
import { useBag } from "../context/BagContext";
import { getCatalogMode } from "../lib/access";
import { splitNavItems } from "../lib/site-config";
import ImageWithFallback from "./ImageWithFallback";
import { getSocialIcon } from "./social-icons";

function formatLabel(text: string): string {
  return text.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

function HeaderSubtitleLine({ text, showLines = true }: { text: string; showLines?: boolean }) {
  return (
    <span
      className="flex items-center gap-2 text-[10px] font-normal tracking-[0.25em] normal-case whitespace-nowrap"
      style={{ fontFamily: "'Cinzel', serif", WebkitTextStroke: "0" }}
    >
      {showLines && <span aria-hidden="true" className="ln-l" />}
      {text}
      {showLines && <span aria-hidden="true" className="ln-r" />}
    </span>
  );
}

function MobileDropdown({ open, children }: { open: boolean; children: ReactNode }) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | "auto">(open ? "auto" : 0);
  const mounted = useRef(false);

  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    if (!mounted.current) { mounted.current = true; return; }
    if (open) {
      setHeight(el.scrollHeight);
    } else {
      setHeight(el.scrollHeight);
      requestAnimationFrame(() => requestAnimationFrame(() => setHeight(0)));
    }
  }, [open]);

  return (
    <div
      style={{ height, overflow: "hidden" }}
      className="transition-[height] duration-300 ease-[cubic-bezier(0.4,0,0.2,1)] will-change-[height]"
      onTransitionEnd={() => { if (open) setHeight("auto"); }}
    >
      <div ref={contentRef}>{children}</div>
    </div>
  );
}

function MegaScrollList({
  children,
  resetKey,
}: {
  children: ReactNode;
  resetKey?: string | null;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [hasMore, setHasMore] = useState(false);

  const update = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setHasMore(el.scrollHeight - el.clientHeight - el.scrollTop > 4);
  }, []);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = 0;
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (contentRef.current) observer.observe(contentRef.current);
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [resetKey, update]);

  return (
    <div className="relative">
      <div
        ref={scrollRef}
        className="slim-scrollbar max-h-[320px] overflow-y-auto overscroll-contain pr-8"
      >
        <div ref={contentRef}>{children}</div>
      </div>
      {hasMore && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-white to-transparent"
        />
      )}
    </div>
  );
}

type HeaderProps = {
  onShare: () => void;
  showShare?: boolean;
};

export default function Header({ onShare, showShare = true }: HeaderProps) {
  const { fetchProducts, types, settings } = useCatalog();
  const { hasItems: bagHasItems } = useBag();
  const isCustomer = getCatalogMode() === "share";
  const headerSubtitle = (settings.headerSubtitle ?? "").trim();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileMenuClosing, setMobileMenuClosing] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Product[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [megaType, setMegaType] = useState<string | null>(null);
  const [megaCategory, setMegaCategory] = useState<string>("");
  const [moreActiveType, setMoreActiveType] = useState<string | null>(null);
  const [moreCategory, setMoreCategory] = useState<string>("");
  const [mobileExpandedType, setMobileExpandedType] = useState<string | null>(null);
  const openTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const location = useLocation();
  const isBagActive = location.pathname === "/shopping-bag";
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    setMobileMenuOpen(false);
    setSearchOpen(false);
    setMoreOpen(false);
    setSearchQuery("");
    setMegaType(null);
    setMegaCategory("");
    setMoreActiveType(null);
    setMoreCategory("");
    setMobileExpandedType(null);
  }, [location]);

  useEffect(() => {
    if (mobileMenuOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => { document.body.style.overflow = ""; };
  }, [mobileMenuOpen]);

  useEffect(() => {
    const query = searchQuery.trim();
    if (!searchOpen || !query) {
      setSearchResults([]);
      setSearchLoading(false);
      setSearchError(false);
      return;
    }

    const controller = new AbortController();
    setSearchResults([]);
    setSearchLoading(true);
    setSearchError(false);
    const timer = window.setTimeout(() => {
      fetchProducts({ search: query, limit: 8 }, controller.signal)
        .then((result) => setSearchResults(result.data))
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          console.error("[catalog] failed to search products", error);
          setSearchError(true);
          setSearchResults([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearchLoading(false);
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [fetchProducts, searchOpen, searchQuery]);

  const closeSearch = () => {
    setSearchOpen(false);
    setSearchQuery("");
  };

  useEffect(() => {
    if (!searchOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        closeSearch();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSearch();
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [searchOpen]);

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  const nav = useMemo(() => splitNavItems(types), [types]);
  const mainNavItems = nav.main;
  const moreNavItems = nav.more;

  const closeMobileMenu = () => {
    setMobileMenuClosing(true);
    setMobileExpandedType(null);
    setTimeout(() => { setMobileMenuOpen(false); setMobileMenuClosing(false); }, 300);
  };

  const navigateAndCloseMobileMenu = () => {
    setMobileExpandedType(null);
  };

  const toggleMobileExpand = (slug: string) => {
    setMobileExpandedType((prev) => (prev === slug ? null : slug));
  };

  const getCATEGORIES = useMemo(() => {
    const map: Record<string, { label: string; slug: string; heroImage?: string }[]> = {};
    for (const t of types) {
      let cats: { label: string; slug: string; heroImage?: string }[] = [];
      if (t.categories && t.categories.length > 0) {
        cats = t.categories.map((c) => ({ label: c.label, slug: c.slug, heroImage: c.heroImage }));
      }
      if (!cats.some((c) => c.slug === "")) {
        cats.unshift({ label: "View All", slug: "" });
      }
      map[t.slug] = cats;
    }
    return map;
  }, [types]);

  const megaTypeHero = useMemo(() => {
    if (!megaType) return null;
    return types.find((t) => t.slug === megaType)?.heroImage ?? null;
  }, [megaType, types]);

  const megaPreviewImage = useMemo(() => {
    if (!megaType) return null;
    const cats = getCATEGORIES[megaType] ?? [];
    const cat = cats.find((c) => c.slug === megaCategory);
    if (cat?.heroImage) return cat.heroImage;
    return megaTypeHero;
  }, [megaType, megaCategory, getCATEGORIES, megaTypeHero]);

  const moreTypeHero = useMemo(() => {
    if (!moreActiveType) return null;
    return types.find((t) => t.slug === moreActiveType)?.heroImage ?? null;
  }, [moreActiveType, types]);

  const morePreviewImage = useMemo(() => {
    if (!moreActiveType) return null;
    const cats = getCATEGORIES[moreActiveType] ?? [];
    const cat = cats.find((c) => c.slug === moreCategory);
    if (cat?.heroImage) return cat.heroImage;
    return moreTypeHero;
  }, [moreActiveType, moreCategory, getCATEGORIES, moreTypeHero]);

  const clearOpenTimer = () => {
    if (openTimeoutRef.current) {
      clearTimeout(openTimeoutRef.current);
      openTimeoutRef.current = null;
    }
  };

  const clearCloseTimer = () => {
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
  };

  const closeMenus = () => {
    setMegaType(null);
    setMegaCategory("");
    setMoreOpen(false);
    setMoreActiveType(null);
    setMoreCategory("");
  };

  const openMega = (slug: string) => {
    setMoreOpen(false);
    setMoreActiveType(null);
    setMoreCategory("");
    setMegaType(slug);
    const cats = getCATEGORIES[slug];
    setMegaCategory(cats && cats.length > 0 ? cats[0].slug : "");
  };

  const openMore = () => {
    setMegaType(null);
    setMegaCategory("");
    setMoreOpen(true);
    const firstSlug = moreNavItems[0]?.href.slice(1) ?? null;
    setMoreActiveType(firstSlug);
    if (firstSlug) {
      const cats = getCATEGORIES[firstSlug];
      setMoreCategory(cats && cats.length > 0 ? cats[0].slug : "");
    }
  };

  const handleMegaEnter = (slug: string) => {
    clearCloseTimer();
    clearOpenTimer();
    const menuVisible = megaType !== null || moreOpen;
    if (menuVisible) {
      openMega(slug);
    } else {
      openTimeoutRef.current = setTimeout(() => {
        openTimeoutRef.current = null;
        openMega(slug);
      }, 60);
    }
  };

  const handleMoreEnter = () => {
    clearCloseTimer();
    clearOpenTimer();
    const menuVisible = megaType !== null || moreOpen;
    if (menuVisible) {
      openMore();
    } else {
      openTimeoutRef.current = setTimeout(() => {
        openTimeoutRef.current = null;
        openMore();
      }, 60);
    }
  };

  const handleHeaderEnter = () => {
    clearCloseTimer();
  };

  const handleHeaderLeave = () => {
    clearOpenTimer();
    closeTimeoutRef.current = setTimeout(() => {
      closeTimeoutRef.current = null;
      closeMenus();
    }, 120);
  };

  const handleMoreTypeEnter = (slug: string) => {
    setMoreActiveType(slug);
    const cats = getCATEGORIES[slug];
    setMoreCategory(cats && cats.length > 0 ? cats[0].slug : "");
  };

  const handleMoreSubCatEnter = (slug: string) => {
    setMoreCategory(slug);
  };

  const megaCats = megaType ? (getCATEGORIES[megaType] ?? []) : [];
  const moreCats = moreActiveType ? (getCATEGORIES[moreActiveType] ?? []) : [];

  const renderCatLabel = (cat: { label: string; slug: string }) =>
    cat.slug === "" ? "View All" : formatLabel(cat.label);

  const isCategoryActive = (typeSlug: string | null, catSlug: string) => {
    if (!typeSlug) return false;
    const base = `/${typeSlug}`;
    if (catSlug === "") {
      return location.pathname === base || location.pathname === `${base}/`;
    }
    return location.pathname.startsWith(`${base}/${catSlug}`);
  };

  return (
    <header
      className={`sticky top-0 bg-white shadow-sm border-b border-gray-100 ${mobileMenuOpen ? 'z-[100]' : 'z-50'}`}
      onMouseEnter={handleHeaderEnter}
      onMouseLeave={handleHeaderLeave}
    >
      <div className="px-2.5 sm:px-3.5 lg:px-16.5">
        <div className={`relative flex items-center ${headerSubtitle ? "h-17" : "h-14"} gap-4`}>

          <div
            className={`flex items-center min-w-0 flex-1 gap-4 transition-opacity duration-300 ease-out ${
              searchOpen ? "opacity-0 pointer-events-none" : "opacity-100"
            }`}
          >

            <button
              className="relative lg:hidden p-1 text-black"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Toggle menu"
            >
              <MenuIcon hasDot={isCustomer && bagHasItems} className="w-5 h-5" />
            </button>

            <nav className="hidden lg:flex items-center text-[13px] uppercase tracking-wide shrink-0">
              {mainNavItems.map((item) => {
                const isActive = location.pathname.startsWith(item.href);
                const slug = item.href.slice(1);
                const hasDropdown = (getCATEGORIES[slug]?.length ?? 0) > 0;
                const isMega = megaType === slug;
                return (
                  <div
                    key={item.label}
                    className="relative px-[10px] first:pl-0"
                    onMouseEnter={() => hasDropdown && handleMegaEnter(slug)}
                  >
                    <Link
                      to={item.href}
                      onClick={() => window.scrollTo(0, 0)}
                      className={`relative inline-block whitespace-nowrap py-2 font-medium transition-colors ${isActive || isMega ? 'text-black' : 'text-gray-500 hover:text-black'}`}
                    >
                      {item.label}
                    </Link>
                  </div>
                );
              })}
              {moreNavItems.length > 0 && (
                <div
                  className="relative px-[10px]"
                  onMouseEnter={handleMoreEnter}
                >
                  <button
                    type="button"
                    aria-expanded={moreOpen}
                    className={`flex items-center gap-1 whitespace-nowrap py-2 transition-opacity ${moreOpen ? 'opacity-100' : 'opacity-70 hover:opacity-100'}`}
                  >
                    More
                    <ChevronDown className={`w-3 h-3 transition-transform duration-200 ${moreOpen ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              )}
            </nav>

            <div className="flex-1" />
            <Link
              to="/"
              aria-label={`${settings.storeName} home`}
              onClick={() => {
                window.scrollTo(0, 0);
                try {
                  const raw = sessionStorage.getItem("scroll-positions");
                  if (raw) {
                    const positions = JSON.parse(raw) as Record<string, number>;
                    positions["/"] = 0;
                    sessionStorage.setItem("scroll-positions", JSON.stringify(positions));
                  }
                } catch {
                  // Ignore storage errors
                }
              }}
              className={
                headerSubtitle
                  ? "absolute left-1/2 -translate-x-1/2 top-3.5 sm:top-3 flex flex-col items-center"
                  : "absolute left-1/2 -translate-x-1/2"
              }
            >
              <span className="text-xl sm:text-2xl font-black tracking-[0.15em] uppercase whitespace-nowrap" style={{ fontFamily: "'Cinzel', serif", WebkitTextStroke: "0.5px" }}>
                {settings.storeName}
              </span>
              {headerSubtitle ? <HeaderSubtitleLine text={headerSubtitle} /> : null}
            </Link>

            <div className="flex items-center gap-3.5">
              <button
                aria-label="Search"
                aria-expanded={searchOpen}
                onClick={() => setSearchOpen(true)}
                className="text-gray-500 hover:text-black transition-colors"
              >
                <SearchIcon className="w-[22px] h-[22px]" />
              </button>
              {isCustomer ? (
                <Link
                  to="/shopping-bag"
                  aria-label="Shopping bag"
                  aria-current={isBagActive ? "page" : undefined}
                  className={`relative hidden lg:flex transition-colors ${
                    isBagActive ? "text-black" : "text-gray-500 hover:text-black"
                  }`}
                >
                  <BagIcon hasDot={bagHasItems} className="w-[22px] h-[22px]" />
                </Link>
              ) : (
                showShare && (
                  <button
                    aria-label="Share"
                    onClick={onShare}
                    className="hidden sm:flex text-gray-500 hover:text-black transition-colors"
                  >
                    <ShareIcon className="w-[22px] h-[22px]" />
                  </button>
                )
              )}
            </div>
          </div>

          <div
            ref={searchContainerRef}
            className={`absolute inset-0 flex items-center justify-center transition-all duration-300 ease-out ${
              searchOpen ? "opacity-100" : "opacity-0 pointer-events-none"
            }`}
          >
            <div
              className={`w-full max-w-md flex items-center gap-2 bg-gray-100 border-[1.5px] border-gray-200 focus-within:border-black rounded-none pl-3.5 pr-3 h-10 transition-all duration-300 ease-out ${
                searchOpen ? "scale-x-100" : "scale-x-90"
              }`}
            >
              <SearchIcon className="w-5 h-5 text-gray-400 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search products..."
                className="flex-1 min-w-0 outline-none bg-transparent text-sm text-black placeholder-gray-400"
              />
              <button
                onClick={closeSearch}
                aria-label="Close search"
                className="shrink-0 text-gray-400 hover:text-black transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {searchQuery.trim() && (
              <div className="absolute top-full left-0 right-0 mx-auto w-full max-w-md bg-white border border-gray-200 shadow-md max-h-80 overflow-y-auto thin-scrollbar z-50">
                {searchLoading ? (
                  <p className="px-4 py-3 text-sm text-gray-500">Searching...</p>
                ) : searchError ? (
                  <p className="px-4 py-3 text-sm text-gray-500">Search is unavailable. Please try again.</p>
                ) : searchResults.length > 0 ? (
                  <ul>
                    {searchResults.map((p) => {
                      const color = primaryColor(p);
                      return (
                        <li key={p.id}>
                          <Link
                            to={`/products/${p.id}`}
                            onClick={closeSearch}
                            className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50 transition-colors"
                          >
                            <img
                              src={color.images[0]}
                              alt=""
                              crossOrigin="anonymous"
                              draggable={false}
                              className="w-10 h-10 object-cover bg-gray-100 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-sm text-gray-900 truncate">{p.name}</p>
                              <p className="text-xs text-gray-500 capitalize">
                                {[p.brand, p.categoryLabel, TYPE_LABELS[p.type] ?? p.type, p.colors.map((c) => c.name).join(", ")]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            </div>
                            <span className="ml-auto text-sm text-gray-900 shrink-0">
                              {p.price}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="px-4 py-3 text-sm text-gray-500">No products found</p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {megaType && megaCats.length > 0 && (
        <div
          className="hidden lg:block absolute left-0 right-0 top-full bg-white border-t border-gray-100 shadow-lg z-50"
        >
          <div className="px-2.5 sm:px-3.5 lg:px-16.5 flex">
            <div className="py-6 min-w-[200px]">
              <MegaScrollList resetKey={megaType}>
                {megaCats.map((cat) => (
                  <Link
                    key={cat.slug}
                    to={cat.slug ? `/${megaType}/${cat.slug}` : `/${megaType}`}
                    onMouseEnter={() => setMegaCategory(cat.slug)}
                    onClick={() => { setMegaType(null); setMegaCategory(""); window.scrollTo(0, 0); }}
                    className={`block py-1.5 text-sm transition-colors ${megaCategory === cat.slug || isCategoryActive(megaType, cat.slug) ? 'text-black font-medium' : 'text-gray-500 hover:text-black'}`}
                  >
                    {renderCatLabel(cat)}
                  </Link>
                ))}
              </MegaScrollList>
            </div>
            <div className="w-px bg-gray-200 my-6 shrink-0" />
            <div className="flex items-center justify-center py-6 pl-8">
              {megaPreviewImage ? (
                <ImageWithFallback
                  src={megaPreviewImage}
                  alt=""
                  className="h-[320px] w-auto object-cover transition-all duration-300"
                />
              ) : (
                <div className="h-[320px] w-[320px] bg-gray-50 flex items-center justify-center text-gray-300">
                  <BagIcon className="w-12 h-12" />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {moreOpen && moreNavItems.length > 0 && (
        <div
          className="hidden lg:block absolute left-0 right-0 top-full bg-white border-t border-gray-100 shadow-lg z-50"
        >
          <div className="px-2.5 sm:px-3.5 lg:px-16.5 flex">
            <div className="py-6 min-w-[180px]">
              <MegaScrollList>
                {moreNavItems.map((item) => {
                  const slug = item.href.slice(1);
                  const isActive = moreActiveType === slug;
                  return (
                    <Link
                      key={item.label}
                      to={item.href}
                      onMouseEnter={() => handleMoreTypeEnter(slug)}
                      onClick={() => { setMoreOpen(false); setMoreActiveType(null); setMoreCategory(""); window.scrollTo(0, 0); }}
                      className={`block py-1.5 text-sm uppercase cursor-pointer transition-colors ${isActive ? 'text-black font-medium' : 'text-gray-500 hover:text-black'}`}
                    >
                      {item.label}
                    </Link>
                  );
                })}
              </MegaScrollList>
            </div>
            <div className="w-px bg-gray-200 my-6 shrink-0" />
            <div className="py-6 pl-8 min-w-[200px]">
              <MegaScrollList resetKey={moreActiveType}>
                {moreCats.length > 0 ? (
                  moreCats.map((cat) => (
                    <Link
                      key={cat.slug}
                      to={cat.slug ? `/${moreActiveType}/${cat.slug}` : `/${moreActiveType}`}
                      onMouseEnter={() => handleMoreSubCatEnter(cat.slug)}
                      onClick={() => { setMoreOpen(false); setMoreActiveType(null); setMoreCategory(""); window.scrollTo(0, 0); }}
                      className={`block py-1.5 text-sm transition-colors ${moreCategory === cat.slug || isCategoryActive(moreActiveType, cat.slug) ? 'text-black font-medium' : 'text-gray-500 hover:text-black'}`}
                    >
                      {renderCatLabel(cat)}
                    </Link>
                  ))
                ) : (
                  <div className="py-1.5 text-sm text-gray-400">No subcategories</div>
                )}
              </MegaScrollList>
            </div>
            <div className="w-px bg-gray-200 my-6 shrink-0" />
            <div className="flex items-center justify-center py-6 pl-8">
              {morePreviewImage ? (
                <ImageWithFallback
                  src={morePreviewImage}
                  alt=""
                  className="h-[320px] w-auto object-cover transition-all duration-300"
                />
              ) : (
                <div className="h-[320px] w-[320px] bg-gray-50 flex items-center justify-center text-gray-300">
                  <BagIcon className="w-12 h-12" />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50">
          <div
            className={`absolute inset-0 bg-black/50 ${mobileMenuClosing ? "overlay closing" : "overlay anim-in"}`}
            onClick={closeMobileMenu}
          />
          <div className={`panel absolute top-0 left-0 h-full w-full md:w-96 bg-white shadow-2xl flex flex-col ${mobileMenuClosing ? "anim-out" : "anim-in"}`}>
            <div className={`flex ${headerSubtitle ? "items-start" : "items-center"} justify-between px-6 ${headerSubtitle ? "h-17" : "h-14"} border-b border-gray-100 shadow-sm`}>
              <Link
                to="/"
                className={
                  headerSubtitle
                    ? "flex flex-col items-start pt-3.5 text-lg font-black tracking-[0.15em] uppercase"
                    : "text-lg font-black tracking-[0.15em] uppercase"
                }
                style={{ fontFamily: "'Cinzel', serif", WebkitTextStroke: "0.5px" }}
                onClick={() => { window.scrollTo(0, 0); navigateAndCloseMobileMenu(); }}
              >
                {settings.storeName}
                {headerSubtitle ? <HeaderSubtitleLine text={headerSubtitle} showLines={false} /> : null}
              </Link>
              <div className={headerSubtitle ? "flex items-center gap-4 self-center" : "flex items-center gap-4"}>
                <button
                  aria-label="Search"
                  onClick={() => { closeMobileMenu(); setTimeout(() => setSearchOpen(true), 200); }}
                  className="text-gray-500 hover:text-black transition-colors"
                >
                  <SearchIcon className="w-[22px] h-[22px]" />
                </button>
                {isCustomer && (
                  <Link
                    to="/shopping-bag"
                    onClick={navigateAndCloseMobileMenu}
                    aria-label="Shopping bag"
                    aria-current={isBagActive ? "page" : undefined}
                    className={`relative transition-colors ${
                      isBagActive ? "text-black" : "text-gray-500 hover:text-black"
                    }`}
                  >
                    <BagIcon hasDot={bagHasItems} className="w-[22px] h-[22px]" />
                  </Link>
                )}
                {showShare && (
                  <button
                    aria-label="Share"
                    onClick={onShare}
                    disabled={!showShare}
                    className={`transition-colors ${showShare ? "text-gray-500 hover:text-black" : "text-gray-300 cursor-not-allowed"}`}
                  >
                    <ShareIcon className="w-[22px] h-[22px]" />
                  </button>
                )}
                <button
                  onClick={closeMobileMenu}
                  aria-label="Close menu"
                  className="text-gray-500 hover:text-black transition-colors"
                >
                  <X className="w-[22px] h-[22px]" />
                </button>
              </div>
            </div>
            <nav className="flex-1 overflow-y-auto py-1">
              {[...mainNavItems, ...moreNavItems].map((item, idx) => {
                const isActive = location.pathname.startsWith(item.href);
                const showDivider = idx === 0 ? null : <div className="border-t border-gray-100 mx-6" />;
                const slug = item.href.slice(1);
                const cats = getCATEGORIES[slug] ?? [];
                const hasDropdown = cats.length > 0;
                const isExpanded = mobileExpandedType === slug;
                return (
                  <div key={item.label}>
                    {showDivider}
                    <div
                      className={`flex items-center justify-between px-6 py-3.5 text-base capitalize tracking-wide transition-colors ${
                        isActive ? "text-black font-medium" : "text-gray-500 hover:text-black hover:bg-gray-50"
                      }`}
                    >
                      <Link
                        to={item.href}
                        className="flex-1"
                        onClick={() => { window.scrollTo(0, 0); navigateAndCloseMobileMenu(); }}
                      >
                        {item.label}
                      </Link>
                      {hasDropdown && (
                        <button
                          type="button"
                          aria-label={isExpanded ? `Collapse ${item.label}` : `Expand ${item.label}`}
                          aria-expanded={isExpanded}
                          onClick={() => toggleMobileExpand(slug)}
                          className="p-1.5 mr-1 shrink-0 text-gray-700 hover:text-black transition-colors"
                        >
                          <ChevronDown
                            className={`w-5 h-5 transition-transform duration-200 ${isExpanded ? "" : "-rotate-90"}`}
                          />
                        </button>
                      )}
                    </div>
                    <MobileDropdown open={hasDropdown && isExpanded}>
                      <div className="bg-white pb-2">
                        {cats.map((cat) => (
                          <Link
                            key={cat.slug}
                            to={cat.slug ? `/${slug}/${cat.slug}` : `/${slug}`}
                            onClick={() => { window.scrollTo(0, 0); navigateAndCloseMobileMenu(); }}
                            className={`block pl-10 pr-6 py-2 text-sm capitalize transition-colors ${isCategoryActive(slug, cat.slug) ? 'text-black font-medium' : 'text-gray-500 hover:text-black'}`}
                          >
                            {renderCatLabel(cat)}
                          </Link>
                        ))}
                      </div>
                    </MobileDropdown>
                  </div>
                );
              })}
              <div className="border-t border-gray-100 mx-6" />
            </nav>
            {settings.socials.filter(s => s.url).length > 0 && (
              <div className="border-t border-gray-100 px-6 py-4 shrink-0">
                <p className="text-[10px] uppercase tracking-widest text-gray-400 mb-2">Visit us</p>
                <div className="flex items-center gap-4 flex-wrap">
                  {settings.socials.filter(s => s.url).map((s) => {
                    const Icon = getSocialIcon(s.label);
                    return (
                      <a
                        key={s.label}
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={s.label}
                        title={s.label}
                        className={Icon ? "text-gray-500 hover:text-black transition-colors" : "text-xs uppercase tracking-widest text-gray-500 hover:text-black transition-colors"}
                      >
                        {Icon ? <Icon className="w-5 h-5" /> : s.label}
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}