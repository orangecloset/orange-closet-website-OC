import { useEffect, useId, useRef, useState } from "react";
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
  const id = useId();
  const active = Boolean(fromDate || toDate);
  const today = localDateInput(new Date());

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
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
        onClick={() => setOpen((current) => !current)}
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
      {open && (
        <div
          id={`${id}-panel`}
          role="dialog"
          aria-label="Filter by date"
          className="absolute right-0 top-full z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-base)] p-4 shadow-[var(--elevation-card-rest)]"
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
        </div>
      )}
    </div>
  );
}
