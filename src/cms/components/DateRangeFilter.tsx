import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays } from "lucide-react";
import { Button, Input, Label } from "./ui";

function localDateInput(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function DateRangeFilter({
  fromDate,
  toDate,
  onChange,
}: {
  fromDate: string;
  toDate: string;
  onChange: (fromDate: string, toDate: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const id = useId();
  const active = Boolean(fromDate || toDate);
  const today = localDateInput(new Date());

  const updatePosition = useCallback(() => {
    const button = rootRef.current?.querySelector("button");
    const panel = panelRef.current;
    if (!button || !panel) return;

    const buttonRect = button.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const gap = 8;
    const left = Math.max(
      gap,
      Math.min(buttonRect.right - panelRect.width, window.innerWidth - panelRect.width - gap)
    );
    const below = buttonRect.bottom + panelRect.height + gap;
    const desiredTop =
      below <= window.innerHeight - gap
        ? buttonRect.bottom + 8
        : buttonRect.top - panelRect.height - 8;
    const top = Math.max(gap, Math.min(desiredTop, window.innerHeight - panelRect.height - gap));

    setPosition({ top, left });
  }, []);

  useLayoutEffect(() => {
    if (!open || !portalTarget) return;
    updatePosition();
    document.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      document.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open, portalTarget, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !rootRef.current?.contains(event.target) &&
        !panelRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <div className="relative shrink-0" ref={rootRef}>
      <Button
        variant="secondary"
        size="base"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => {
          if (open) {
            setOpen(false);
            return;
          }
          const cmsRoot = rootRef.current?.closest(".cms-admin");
          setPortalTarget(cmsRoot instanceof HTMLElement ? cmsRoot : document.body);
          setPosition(null);
          setOpen(true);
        }}
      >
        <CalendarDays className="h-4 w-4" />
        Date
        {active && (
          <span
            role="status"
            aria-label="Date filter active"
            title="Date filter active"
            className="h-2 w-2 shrink-0 rounded-full bg-[var(--fg-base)]"
          />
        )}
      </Button>
      {open &&
        portalTarget &&
        createPortal(
          <div
            ref={panelRef}
            id={`${id}-panel`}
            role="dialog"
            aria-label="Filter by date"
            className="fixed z-[60] w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-base)] p-4 shadow-[var(--elevation-card-rest)]"
            style={{
              top: position?.top ?? 0,
              left: position?.left ?? 0,
              visibility: position ? "visible" : "hidden",
            }}
          >
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-from`}>From</Label>
                <Input
                  id={`${id}-from`}
                  type="date"
                  value={fromDate}
                  max={toDate || today}
                  onChange={(event) => onChange(event.target.value, toDate)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-to`}>To</Label>
                <Input
                  id={`${id}-to`}
                  type="date"
                  value={toDate}
                  min={fromDate || undefined}
                  max={today}
                  onChange={(event) => onChange(fromDate, event.target.value)}
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                {active && (
                  <Button
                    variant="ghost"
                    size="small"
                    onClick={() => {
                      onChange("", "");
                      setOpen(false);
                    }}
                  >
                    Clear
                  </Button>
                )}
                <Button variant="primary" size="small" onClick={() => setOpen(false)}>
                  Done
                </Button>
              </div>
            </div>
          </div>,
          portalTarget
        )}
    </div>
  );
}
