import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

export function useScrollRestoration() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const prevSection = useRef("");
  const activePathRef = useRef(location.pathname);
  const initedRef = useRef(false);
  const scrollPositionsRef = useRef<Record<string, number>>({});

  if (!initedRef.current) {
    initedRef.current = true;
    try {
      const raw = sessionStorage.getItem("scroll-positions");
      scrollPositionsRef.current = raw ? JSON.parse(raw) : {};
    } catch {
      scrollPositionsRef.current = {};
    }
  }

  const persistPositions = () => {
    try {
      sessionStorage.setItem("scroll-positions", JSON.stringify(scrollPositionsRef.current));
    } catch {
      sessionStorage.removeItem("scroll-positions");
    }
  };

  useEffect(() => {
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
  }, []);

  useEffect(() => {
    let timer = 0;
    const handleScroll = () => {
      scrollPositionsRef.current[activePathRef.current] = window.scrollY;
      if (timer) return;
      timer = window.setTimeout(() => {
        timer = 0;
        persistPositions();
      }, 150);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (timer) clearTimeout(timer);
    };
  }, []);

  useLayoutEffect(() => {
    const pathname = location.pathname;
    const previousPath = activePathRef.current;
    const currentSection = pathname.split("/")[1] || "";

    // Capture where the user actually was on the page they are leaving
    // before any programmatic scroll reset on the new page runs.
    if (previousPath !== pathname) {
      scrollPositionsRef.current[previousPath] = window.scrollY;
      persistPositions();
      activePathRef.current = pathname;
    }

    if (navigationType === "POP") {
      const saved = scrollPositionsRef.current[pathname] ?? 0;
      window.scrollTo(0, saved);
    } else if (
      prevSection.current !== currentSection ||
      pathname.startsWith("/products/")
    ) {
      window.scrollTo(0, 0);
    }
    prevSection.current = currentSection;
  }, [location, navigationType]);
}
