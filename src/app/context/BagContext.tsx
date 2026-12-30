/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  CATALOG_ACCESS_EVENT,
  getCatalogMode,
  getCatalogToken,
  getCatalogTokenExpiry,
  isCatalogTokenExpired,
} from "../lib/access";

export type BagItem = {
  productId: string;
  colorName: string;
  size: string;
  quantity: number;
};

type BagContextValue = {
  items: BagItem[];
  hasItems: boolean;
  itemCount: number;
  addItem: (
    item: Omit<BagItem, "quantity">,
    quantity?: number,
    maxQuantity?: number
  ) => void;
  setQuantity: (
    item: Omit<BagItem, "quantity">,
    quantity: number,
    maxQuantity: number
  ) => void;
  removeItem: (item: Omit<BagItem, "quantity">) => void;
  clearBag: () => void;
};

const BagContext = createContext<BagContextValue | null>(null);

const BAG_KEY = "orange-closet-bag";

type StoredBag = {
  token?: unknown;
  items?: unknown;
};

type BagState = {
  token: string | null;
  items: BagItem[];
};

function sameItem(a: Omit<BagItem, "quantity">, b: Omit<BagItem, "quantity">): boolean {
  return (
    a.productId === b.productId &&
    a.colorName === b.colorName &&
    a.size === b.size
  );
}

function sanitizeItems(raw: unknown): BagItem[] {
  if (!Array.isArray(raw)) return [];
  const items: BagItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Partial<BagItem>;
    if (
      typeof item.productId !== "string" ||
      typeof item.colorName !== "string" ||
      typeof item.size !== "string"
    ) {
      continue;
    }
    const quantity = Math.floor(Number(item.quantity));
    if (!Number.isFinite(quantity) || quantity < 1) continue;
    if (items.some((existing) => sameItem(existing, item as BagItem))) continue;
    items.push({
      productId: item.productId,
      colorName: item.colorName,
      size: item.size,
      quantity,
    });
  }
  return items;
}

function readAccess(): { mode: "grant" | "share" | null; token: string | null } {
  return { mode: getCatalogMode(), token: getCatalogToken() };
}

function removeStoredBag(): void {
  try {
    localStorage.removeItem(BAG_KEY);
  } catch {
    /* ignore */
  }
}

function loadBag(mode: "grant" | "share" | null, token: string | null): BagItem[] {
  if (mode !== "share" || !token || isCatalogTokenExpired(token)) {
    removeStoredBag();
    return [];
  }
  try {
    const raw = localStorage.getItem(BAG_KEY);
    if (!raw) return [];
    const stored = JSON.parse(raw) as StoredBag;
    if (stored.token !== token) {
      removeStoredBag();
      return [];
    }
    return sanitizeItems(stored.items);
  } catch {
    removeStoredBag();
    return [];
  }
}

function initialBagState(): BagState {
  const { mode, token } = readAccess();
  const customerToken = mode === "share" ? token : null;
  return {
    token: customerToken,
    items: loadBag(mode, token),
  };
}

export function BagProvider({ children }: { children: ReactNode }) {
  const [bag, setBag] = useState<BagState>(initialBagState);

  const syncFromAccess = useCallback(() => {
    const { mode, token } = readAccess();
    const customerToken = mode === "share" ? token : null;
    setBag({ token: customerToken, items: loadBag(mode, token) });
  }, []);

  useEffect(() => {
    window.addEventListener(CATALOG_ACCESS_EVENT, syncFromAccess);
    window.addEventListener("storage", syncFromAccess);
    return () => {
      window.removeEventListener(CATALOG_ACCESS_EVENT, syncFromAccess);
      window.removeEventListener("storage", syncFromAccess);
    };
  }, [syncFromAccess]);

  useEffect(() => {
    if (bag.token) return;
    removeStoredBag();
  }, [bag.token]);

  useEffect(() => {
    if (!bag.token) return;
    const expiresAt = getCatalogTokenExpiry(bag.token);
    if (expiresAt === null) return;
    const delay = expiresAt - Date.now();
    if (delay <= 0) {
      removeStoredBag();
      setBag((prev) => (prev.token === bag.token ? { ...prev, items: [] } : prev));
      return;
    }
    const timer = window.setTimeout(() => {
      removeStoredBag();
      setBag((prev) => (prev.token === bag.token ? { ...prev, items: [] } : prev));
    }, Math.min(delay + 100, 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [bag.token]);

  useEffect(() => {
    if (
      !bag.token ||
      isCatalogTokenExpired(bag.token) ||
      bag.items.length === 0
    ) {
      removeStoredBag();
      return;
    }
    try {
      localStorage.setItem(
        BAG_KEY,
        JSON.stringify({ token: bag.token, items: bag.items })
      );
    } catch {
      /* ignore */
    }
  }, [bag]);

  const commitItems = useCallback(
    (updater: (prev: BagItem[]) => BagItem[]) => {
      setBag((prev) => {
        if (!prev.token || isCatalogTokenExpired(prev.token)) {
          return prev.items.length === 0 ? prev : { ...prev, items: [] };
        }
        const next = updater(prev.items);
        return next === prev.items ? prev : { ...prev, items: next };
      });
    },
    []
  );

  const addItem = useCallback(
    (
      item: Omit<BagItem, "quantity">,
      quantity = 1,
      maxQuantity = Number.POSITIVE_INFINITY
    ) => {
      commitItems((prev) => {
        const max = Number.isFinite(maxQuantity)
          ? Math.floor(maxQuantity)
          : Number.POSITIVE_INFINITY;
        if (max <= 0) return prev;
        const addQty = Math.max(1, Math.floor(quantity));
        const existing = prev.find((entry) => sameItem(entry, item));
        if (existing) {
          const nextQuantity = Math.min(max, existing.quantity + addQty);
          if (nextQuantity === existing.quantity) return prev;
          return prev.map((entry) =>
            entry === existing ? { ...entry, quantity: nextQuantity } : entry
          );
        }
        return [...prev, { ...item, quantity: Math.min(max, addQty) }];
      });
    },
    [commitItems]
  );

  const setQuantity = useCallback(
    (item: Omit<BagItem, "quantity">, quantity: number, maxQuantity: number) => {
      commitItems((prev) => {
        const existing = prev.find((entry) => sameItem(entry, item));
        if (!existing) return prev;
        const max = Math.max(1, Math.floor(maxQuantity));
        const nextQuantity = Math.max(1, Math.min(max, Math.floor(quantity), max));
        if (nextQuantity === existing.quantity) return prev;
        return prev.map((entry) =>
          entry === existing ? { ...entry, quantity: nextQuantity } : entry
        );
      });
    },
    [commitItems]
  );

  const removeItem = useCallback(
    (item: Omit<BagItem, "quantity">) => {
      commitItems((prev) => {
        if (!prev.some((entry) => sameItem(entry, item))) return prev;
        return prev.filter((entry) => !sameItem(entry, item));
      });
    },
    [commitItems]
  );

  const clearBag = useCallback(() => {
    commitItems(() => []);
  }, [commitItems]);

  const value = useMemo<BagContextValue>(() => {
    const itemCount = bag.items.reduce((sum, item) => sum + item.quantity, 0);
    return {
      items: bag.items,
      hasItems: bag.items.length > 0,
      itemCount,
      addItem,
      setQuantity,
      removeItem,
      clearBag,
    };
  }, [bag.items, addItem, setQuantity, removeItem, clearBag]);

  return <BagContext.Provider value={value}>{children}</BagContext.Provider>;
}

export function useBag(): BagContextValue {
  const ctx = useContext(BagContext);
  if (!ctx) throw new Error("useBag must be used within a BagProvider");
  return ctx;
}
