import { useEffect, useState } from "react";
import { FileSpreadsheet, FileText, Loader2 } from "lucide-react";
import { Button, Checkbox, Input, Label, Modal, Select } from "./ui";
import type { ExportFormat } from "../lib/export";

function toLocalDateInput(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function computeRange(
  fromDate: string,
  toDate: string
): { from?: string; to?: string } {
  const from = fromDate
    ? new Date(`${fromDate}T00:00:00`).toISOString()
    : undefined;
  let to: string | undefined;
  if (toDate) {
    const end = new Date(`${toDate}T00:00:00`);
    end.setDate(end.getDate() + 1);
    to = end.toISOString();
  }
  return { from, to };
}

export type ExportDialogOptions = {
  format: ExportFormat;
  range: { from?: string; to?: string };
  scope?: string;
};

export type ExportScopeOption = { value: string; label: string };

type ExportDialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  note?: string;
  includeStockOption?: boolean;
  includeStock?: boolean;
  onIncludeStockChange?: (value: boolean) => void;
  scopeOptions?: ExportScopeOption[];
  defaultScope?: string;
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
  scopeOptions,
  defaultScope,
  onExport,
}: ExportDialogProps) {
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [scope, setScope] = useState(defaultScope ?? scopeOptions?.[0]?.value ?? "");
  const [busy, setBusy] = useState<ExportFormat | null>(null);

  useEffect(() => {
    if (open) {
      setFromDate("");
      setToDate("");
      setScope(defaultScope ?? scopeOptions?.[0]?.value ?? "");
      setBusy(null);
    }
  }, [open, defaultScope, scopeOptions]);

  const today = toLocalDateInput(new Date());
  const rangeInvalid = !!fromDate && !!toDate && fromDate > toDate;

  const handleExport = async (format: ExportFormat) => {
    if (busy || rangeInvalid) return;
    setBusy(format);
    try {
      await onExport({
        format,
        range: computeRange(fromDate, toDate),
        ...(scope ? { scope } : {}),
      });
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
            disabled={!!busy || rangeInvalid}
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
            disabled={!!busy || rangeInvalid}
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
        {scopeOptions && scopeOptions.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="export-scope">Records to export</Label>
            <Select
              id="export-scope"
              value={scope}
              disabled={!!busy}
              onChange={(event) => setScope(event.target.value)}
            >
              {scopeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div className="flex flex-col gap-2">
          <Label>Date range</Label>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="export-from">From</Label>
              <Input
                id="export-from"
                type="date"
                value={fromDate}
                max={toDate || today}
                disabled={!!busy}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="export-to">To</Label>
              <Input
                id="export-to"
                type="date"
                value={toDate}
                min={fromDate || undefined}
                max={today}
                disabled={!!busy}
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>
          </div>
          {rangeInvalid ? (
            <p className="text-xs text-[var(--tag-red-text)]">
              Start date must be before end date.
            </p>
          ) : (
            <p className="text-xs text-[var(--fg-muted)]">
              Leave blank to include all dates.
            </p>
          )}
        </div>

        {includeStockOption &&
          (!scopeOptions ||
            scope === "inventory" ||
            scope === "all") && (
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
