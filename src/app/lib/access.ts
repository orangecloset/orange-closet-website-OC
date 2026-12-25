const ACCESS_KEY = "orange-catalog-access";
export const CATALOG_ACCESS_EVENT = "orange-catalog-access-changed";

function notifyAccessChange(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CATALOG_ACCESS_EVENT));
  }
}

export type CatalogAccessStore = {
  mode: "grant" | "share";
  token: string;
  uid?: string;
};

function getCatalogAccess(): CatalogAccessStore | null {
  try {
    const raw = localStorage.getItem(ACCESS_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<CatalogAccessStore> as CatalogAccessStore;
  } catch {
    return null;
  }
}

export function getCatalogToken(): string | null {
  return getCatalogAccess()?.token ?? null;
}

export function getCatalogMode(): "grant" | "share" | null {
  return getCatalogAccess()?.mode ?? null;
}

export function getCatalogUid(): string | null {
  return getCatalogAccess()?.uid ?? null;
}

export function hasValidGrantSession(): boolean {
  const access = getCatalogAccess();
  return (
    access?.mode === "grant" &&
    Boolean(access.token) &&
    !isCatalogTokenExpired(access.token)
  );
}

export function getCatalogTokenExpiry(token: string | null): number | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const expiresAt = Number(parts[2]);
  return Number.isFinite(expiresAt) ? expiresAt : null;
}

export function isCatalogTokenExpired(token: string | null): boolean {
  const expiresAt = getCatalogTokenExpiry(token);
  return expiresAt !== null && expiresAt <= Date.now();
}

export function setCatalogAccess(access: CatalogAccessStore): void {
  localStorage.setItem(ACCESS_KEY, JSON.stringify(access));
  notifyAccessChange();
}

export function clearCatalogToken(): void {
  localStorage.removeItem(ACCESS_KEY);
  notifyAccessChange();
}
