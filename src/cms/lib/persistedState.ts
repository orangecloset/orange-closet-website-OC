import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

const STORAGE_PREFIX = "orange-cms-ui:";

function readStoredValue<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_PREFIX + key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function setPersistedState<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
  } catch {
    /* ignore storage errors (private mode, quota) */
  }
}

/**
 * State backed by sessionStorage so list filters, search, tabs and pagination
 * survive navigating into a detail page and back (or refreshing the tab).
 */
export function usePersistentState<T>(
  key: string,
  initialValue: T | (() => T)
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    const fallback =
      typeof initialValue === "function"
        ? (initialValue as () => T)()
        : initialValue;
    return readStoredValue(key, fallback);
  });

  useEffect(() => {
    setPersistedState(key, value);
  }, [key, value]);

  return [value, setValue];
}

export function clearPersistedCmsState(): void {
  if (typeof window === "undefined") return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (key?.startsWith(STORAGE_PREFIX)) keys.push(key);
    }
    for (const key of keys) window.sessionStorage.removeItem(key);
  } catch {
    /* ignore storage errors */
  }
}
