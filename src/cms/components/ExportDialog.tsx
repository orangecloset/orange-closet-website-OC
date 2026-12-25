import { useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, FileText, Loader2 } from "lucide-react";
import { Button, Checkbox, Input, Label, Modal } from "./ui";
import { cn } from "../lib/utils";
import type { ExportFormat } from "../lib/export";

type RangePreset = "month" | "last-month" | "year" | "custom";

const PRESETS: { key: RangePreset; label: string }[] = [
  { key: "month", label: "This month" },
  { key: "last-month", label: "Last month" },
  { key: "year", label: "This year" },
  { key: "custom", label: "Custom" },
];

function toLocalDateInput(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function computeRange(
  preset: RangePreset,
  customFrom: string,
  customTo: string
): { from?: string; to?: string } {
  const now = new Date();
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  switch (preset) {
    case "month":
      return {
        from: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(),
        to: endOfToday.toISOString(),
      };
    case "last-month":
      return {
        from: new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString(),
        to: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(),
      };
    case "year":
      return {
        from: new Date(now.getFullYear(), 0, 1).toISOString(),
        to: endOfToday.toISOString(),
      };
    case "custom": {
      const from = customFrom
        ? new Date(`${customFrom}T00:00:00`).toISOString()
        : undefined;
      let to: string | undefined;
      if (customTo) {
        const end = new Date(`${customTo}T00:00:00`);
        end.setDate(end.getDate() + 1);
        to = end.toISOString();
      }
      return { from, to };
    }
  }
}

export type ExportDialogOptions = {
  format: ExportFormat;
  range: { from?: string; to?: string };
};

type ExportDialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  note?: string;
  includeStockOption?: boolean;
  includeStock?: boolean;
  onIncludeStockChange?: (value: boolean) => void;
  onExport: (options: ExportDialogOptions) => Promise<void>;
};

export function ExportDialog({
  open,
  onClose,
  title,
  description,
  note,
  includeStockOption = false,
  includeStock = false,
  onIncludeStockChange,
  onExport,
}: ExportDialogProps) {
  const [preset, setPreset] = useState<RangePreset>("month");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [busy, setBusy] = useState<ExportFormat | null>(null);

  useEffect(() => {
    if (open) {
      setPreset("month");
      setCustomFrom("");
      setCustomTo("");
      setBusy(null);
    }
  }, [open]);

  const today = useMemo(() => toLocalDateInput(new Date()), []);
  const customInvalid =
    preset === "custom" && !!customFrom && !!customTo && customFrom > customTo;

  const handleExport = async (format: ExportFormat) => {
    if (busy || customInvalid) return;
    setBusy(format);
    try {
      await onExport({ format, range: computeRange(preset, customFrom, customTo) });
      onClose();
    } catch (err) {
      console.error("[cms] export failed", err);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" size="small" disabled={!!busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="secondary"
            size="small"
            disabled={!!busy || customInvalid}
            onClick={() => void handleExport("csv")}
          >
            {busy === "csv" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileText className="h-4 w-4" />
            )}
            CSV
          </Button>
          <Button
            variant="primary"
            size="small"
            disabled={!!busy || customInvalid}
            onClick={() => void handleExport("xlsx")}
          >
            {busy === "xlsx" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-4 w-4" />
            )}
            Excel
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label>Date range</Label>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                disabled={!!busy}
                onClick={() => setPreset(p.key)}
                className={cn(
                  "rounded-md px-2.5 py-1.5 text-[13px] font-medium outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                  preset === p.key
                    ? "bg-[var(--button-inverted)] text-[var(--contrast-fg-primary)] shadow-[var(--buttons-inverted)]"
                    : "bg-[var(--button-neutral)] text-[var(--fg-base)] shadow-[var(--buttons-neutral)] hover:bg-[var(--button-neutral-hover)]"
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
          {preset === "custom" && (
            <div className="mt-1 grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="export-from">From</Label>
                <Input
                  id="export-from"
                  type="date"
                  value={customFrom}
                  max={customTo || today}
                  disabled={!!busy}
                  onChange={(e) => setCustomFrom(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="export-to">To</Label>
                <Input
                  id="export-to"
                  type="date"
                  value={customTo}
                  min={customFrom || undefined}
                  max={today}
                  disabled={!!busy}
                  onChange={(e) => setCustomTo(e.target.value)}
                />
              </div>
              {customInvalid && (
                <p className="col-span-2 text-xs text-[var(--tag-red-text)]">
                  Start date must be before end date.
                </p>
              )}
            </div>
          )}
        </div>

        {includeStockOption && (
          <Checkbox
            checked={includeStock}
            onChange={(value) => onIncludeStockChange?.(value)}
            disabled={!!busy}
            label="Include current stock sheet"
          />
        )}

        {note && <p className="text-xs text-[var(--fg-muted)]">{note}</p>}
      </div>
    </Modal>
  );
}
