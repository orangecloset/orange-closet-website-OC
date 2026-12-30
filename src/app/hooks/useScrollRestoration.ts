import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

type RestoreState = {
  path: string;
  target: number;
  raf: number;
  cleanup: () => void;
};

export function useScrollRestoration() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const prevSection = useRef("");
  const activePathRef = useRef(location.pathname);
  const initedRef = useRef(false);
  const scrollPositionsRef = useRef<Record<string, number>>({});
  const persistTimerRef = useRef(0);
  const suppressUntilRef = useRef(0);
  const restoreRef = useRef<RestoreState | null>(null);

  if (!initedRef.current) {
    initedRef.current = true;
    try {
      const raw = sessionStorage.getItem("scroll-positions");
      scrollPositionsRef.current = raw ? JSON.parse(raw) : {};
    } catch {
      scrollPositionsRef.current = {};
    }
  }

  const persistPositions = useCallback(() => {
    try {
      sessionStorage.setItem("scroll-positions", JSON.stringify(scrollPositionsRef.current));
    } catch {
      sessionStorage.removeItem("scroll-positions");
    }
  }, []);

  const schedulePersist = useCallback(() => {
    if (persistTimerRef.current) return;
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = 0;
      persistPositions();
    }, 150);
  }, [persistPositions]);

  const cancelRestore = useCallback(() => {
    const current = restoreRef.current;
    if (!current) return;
    restoreRef.current = null;
    cancelAnimationFrame(current.raf);
    current.cleanup();
  }, []);

  const restorePosition = useCallback(
    (path: string, target: number) => {
      cancelRestore();

      if (target <= 0) {
        suppressUntilRef.current = performance.now() + 150;
        window.scrollTo(0, 0);
        scrollPositionsRef.current[path] = 0;
        schedulePersist();
        return;
      }

      let deadline = 0;

      const onUserInput = () => {
        cancelRestore();
        suppressUntilRef.current = performance.now() + 150;
      };

      const cleanup = () => {
        window.removeEventListener("wheel", onUserInput);
        window.removeEventListener("touchstart", onUserInput);
        window.removeEventListener("pointerdown", onUserInput);
        window.removeEventListener("keydown", onUserInput);
      };

      const state: RestoreState = {
        path,
        target,
        raf: 0,
        cleanup,
      };

      const finish = () => {
        if (restoreRef.current !== state) return;
        restoreRef.current = null;
        cleanup();
        suppressUntilRef.current = performance.now() + 150;
      };

      const apply = () => {
        if (restoreRef.current !== state) return;
        const maxScroll = Math.max(
          0,
          document.documentElement.scrollHeight - window.innerHeight
        );
        window.scrollTo(0, Math.min(target, maxScroll));
        const reachedTarget =
          maxScroll >= target && Math.abs(window.scrollY - target) <= 1;

        if (reachedTarget || performance.now() >= deadline) {
          finish();
          return;
        }

        state.raf = requestAnimationFrame(apply);
      };

      deadline = performance.now() + 10_000;
      restoreRef.current = state;
      window.addEventListener("wheel", onUserInput, { passive: true });
      window.addEventListener("touchstart", onUserInput, { passive: true });
      window.addEventListener("pointerdown", onUserInput, { passive: true });
      window.addEventListener("keydown", onUserInput);
      apply();
    },
    [cancelRestore, schedulePersist]
  );

  useLayoutEffect(() => {
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      if (restoreRef.current) return;
      if (performance.now() < suppressUntilRef.current) return;
      scrollPositionsRef.current[activePathRef.current] = window.scrollY;
      schedulePersist();
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (persistTimerRef.current) {
        clearTimeout(persistTimerRef.current);
        persistTimerRef.current = 0;
      }
    };
  }, [schedulePersist]);

  useEffect(() => {
    const handleClickCapture = (event: MouseEvent) => {
      if (restoreRef.current) return;
      const target = event.target instanceof Element ? event.target : null;
      const anchor = target?.closest("a");
      if (!anchor) return;
      scrollPositionsRef.current[activePathRef.current] = window.scrollY;
      suppressUntilRef.current = performance.now() + 250;
    };
    document.addEventListener("click", handleClickCapture, true);
    return () => document.removeEventListener("click", handleClickCapture, true);
  }, []);

  useLayoutEffect(() => {
    const pathname = location.pathname;
    const previousPath = activePathRef.current;
    const currentSection = pathname.split("/")[1] || "";

    if (previousPath !== pathname) {
      persistPositions();
      activePathRef.current = pathname;
    }

    if (navigationType === "POP") {
      const saved = scrollPositionsRef.current[pathname] ?? 0;
      restorePosition(pathname, saved);
    } else {
      cancelRestore();
      const preserveCategoryScroll =
        (location.state as { preserveCategoryScroll?: boolean } | null)?.preserveCategoryScroll === true;
      if (
        prevSection.current !== currentSection ||
        (previousPath !== pathname && !preserveCategoryScroll)
      ) {
        suppressUntilRef.current = performance.now() + 150;
        window.scrollTo(0, 0);
        scrollPositionsRef.current[pathname] = 0;
        schedulePersist();
      } else {
        scrollPositionsRef.current[pathname] = window.scrollY;
        schedulePersist();
      }
    }
    prevSection.current = currentSection;
  }, [
    location,
    navigationType,
    persistPositions,
    restorePosition,
    cancelRestore,
    schedulePersist,
  ]);
}
