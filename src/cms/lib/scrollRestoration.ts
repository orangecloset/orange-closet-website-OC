import { useEffect, useRef, type RefObject } from "react";
import { useLocation } from "react-router-dom";

const STORAGE_KEY = "orange-cms-ui:scroll-positions";

const TRACKED_PATHS = new Set([
  "/cms-admin/products",
  "/cms-admin/sell",
  "/cms-admin/inventory",
  "/cms-admin/sales-history",
]);

type ScrollPositions = Record<string, number>;

function readPositions(): ScrollPositions {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as ScrollPositions)
      : {};
  } catch {
    return {};
  }
}

function writePositions(positions: ScrollPositions): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(positions));
  } catch {
    /* ignore storage errors (private mode, quota) */
  }
}

/**
 * Persists and restores the CMS main scroll container position for the
 * list pages that navigate into detail pages or other CMS routes.
 */
export function useCmsScrollRestoration(ref: RefObject<HTMLElement | null>): void {
  const location = useLocation();
  const pathKey = `${location.pathname}${location.search}`;
  const tracked = TRACKED_PATHS.has(location.pathname);
  const positionsRef = useRef<ScrollPositions | null>(null);
  if (positionsRef.current === null) positionsRef.current = readPositions();
  const restoringRef = useRef(false);
  const persistTimerRef = useRef(0);

  // Track the scroll position while on a tracked page.
  useEffect(() => {
    const el = ref.current;
    if (!el || !tracked) return;
    const positions = positionsRef.current!;
    const scheduleWrite = () => {
      if (persistTimerRef.current) return;
      persistTimerRef.current = window.setTimeout(() => {
        persistTimerRef.current = 0;
        writePositions(positions);
      }, 150);
    };
    const handleScroll = () => {
      if (restoringRef.current) return;
      positions[pathKey] = el.scrollTop;
      scheduleWrite();
    };
    el.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", handleScroll);
      if (persistTimerRef.current) {
        window.clearTimeout(persistTimerRef.current);
        persistTimerRef.current = 0;
      }
      writePositions(positions);
    };
  }, [ref, tracked, pathKey]);

  // Restore scroll when returning to a tracked page (including Link-based Back/Cancel).
  useEffect(() => {
    const el = ref.current;
    if (!el || !tracked) return;
    const positions = positionsRef.current!;
    const target = positions[pathKey] ?? 0;
    if (target <= 0) {
      el.scrollTop = 0;
      return;
    }

    let raf = 0;
    let frames = 0;
    let cancelled = false;
    restoringRef.current = true;

    const stop = () => {
      if (cancelled) return;
      cancelled = true;
      restoringRef.current = false;
      cancelAnimationFrame(raf);
      el.removeEventListener("wheel", stop);
      el.removeEventListener("touchstart", stop);
      el.removeEventListener("pointerdown", stop);
      el.removeEventListener("keydown", stop);
    };

    el.addEventListener("wheel", stop, { passive: true });
    el.addEventListener("touchstart", stop, { passive: true });
    el.addEventListener("pointerdown", stop, { passive: true });
    el.addEventListener("keydown", stop);

    const apply = () => {
      if (cancelled) return;
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      el.scrollTop = Math.min(target, maxScroll);
      const reached = maxScroll >= target && Math.abs(el.scrollTop - target) <= 1;
      if (reached || frames >= 120) {
        stop();
        return;
      }
      frames += 1;
      raf = requestAnimationFrame(apply);
    };
    apply();

    return () => stop();
  }, [ref, tracked, pathKey, location.key]);
}
