const STORAGE_KEY = "orange-listing-pages";
const MAX_ENTRIES = 80;

type StoredPages = Record<string, number>;

function readPages(): StoredPages {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const pages: StoredPages = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "number" && Number.isFinite(value) && value >= 1) {
        pages[key] = Math.floor(value);
      }
    }
    return pages;
  } catch {
    return {};
  }
}

function writePages(pages: StoredPages): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(pages));
  } catch {
    /* ignore storage errors */
  }
}

export function getStoredListingPage(key: string): number | null {
  const page = readPages()[key];
  return typeof page === "number" && page > 1 ? page : null;
}

export function setStoredListingPage(key: string, page: number): void {
  const pages = readPages();
  const nextPage = Math.max(1, Math.floor(page));
  if (nextPage <= 1) {
    if (!(key in pages)) return;
    delete pages[key];
  } else {
    if (pages[key] === nextPage) return;
    delete pages[key];
    pages[key] = nextPage;
    const keys = Object.keys(pages);
    if (keys.length > MAX_ENTRIES) {
      for (const staleKey of keys.slice(0, keys.length - MAX_ENTRIES)) {
        delete pages[staleKey];
      }
    }
  }
  writePages(pages);
}
