import type { CellValue as ExcelCellValue, Workbook, Worksheet } from "exceljs";
import type { CmsProduct, RecentSale } from "../../data/store-types";
import type { ProductActivity, StockMovement } from "./api";
import { api } from "./api";
import { parsePrice } from "./receipt";

export type ExportFormat = "xlsx" | "csv";

type CellValue = string | number | Date | null | undefined;

type ExportColumn = {
  header: string;
  width: number;
  numFmt?: string;
  align?: "left" | "center" | "right";
};

type ExportSheet = {
  name: string;
  columns: ExportColumn[];
  rows: CellValue[][];
  totals?: CellValue[];
};

type SummaryKv = { label: string; value: CellValue; numFmt?: string };

type SummarySection =
  | { heading: string; kind: "kv"; rows: SummaryKv[] }
  | {
      heading: string;
      kind: "table";
      columns: ExportColumn[];
      rows: CellValue[][];
      totals?: CellValue[];
    };

type ReportMeta = {
  storeName: string;
  title: string;
  rangeLabel: string;
  generatedAt: Date;
};

const NUM_FMT_CURRENCY = '"₱"#,##0.00';
const NUM_FMT_INT = "#,##0";
const NUM_FMT_DATETIME = "yyyy-mm-dd h:mm AM/PM";

const COLORS = {
  white: "FFFFFFFF",
  titleFg: "FF111827",
  titleSubFg: "FF4B5563",
  accent: "FF374151",
  muted: "FF6B7280",
  headerBg: "FFF3F4F6",
  headerFg: "FF111827",
  headerBorder: "FF9CA3AF",
  border: "FFE5E7EB",
  band: "FFFAFAFA",
  totalsBg: "FFF3F4F6",
  baseFg: "FF111827",
};

function columnAlign(col: ExportColumn): "left" | "center" | "right" {
  return col.align ?? (col.numFmt && col.numFmt !== "@" ? "right" : "left");
}

function columnIndent(col: ExportColumn): number {
  return col.numFmt && col.numFmt !== "@" ? 0 : 1;
}

const KIND_LABELS: Record<StockMovement["kind"], string> = {
  sale: "Sale",
  return: "Return",
  edit: "Adjustment",
  create: "Created",
  delete: "Deleted",
  restore: "Restored",
};

function formatDateTime(date: Date): string {
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatLocalDateInput(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function buildRangeLabel(range: { from?: string; to?: string }): string {
  if (!range.from && !range.to) return "All time";
  const from = range.from ? new Date(range.from) : null;
  const to = range.to ? new Date(new Date(range.to).getTime() - 1) : null;
  if (from && to) return `${formatLocalDateInput(from)} to ${formatLocalDateInput(to)}`;
  if (from) return `From ${formatLocalDateInput(from)}`;
  return `Until ${formatLocalDateInput(to as Date)}`;
}

function rangeFilePart(range: { from?: string; to?: string }): string {
  if (!range.from && !range.to) return "all-time";
  const from = range.from ? formatLocalDateInput(new Date(range.from)) : "start";
  const to = range.to
    ? formatLocalDateInput(new Date(new Date(range.to).getTime() - 1))
    : formatLocalDateInput(new Date());
  return `${from}_to_${to}`;
}

function buildFileName(
  storeName: string,
  report: string,
  range: { from?: string; to?: string },
  ext: ExportFormat
): string {
  const prefix = slugify(storeName) || "store";
  return `${prefix}-${report}-${rangeFilePart(range)}.${ext}`;
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- CSV ----------

function csvEscape(value: CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    const hh = String(value.getHours()).padStart(2, "0");
    const mm = String(value.getMinutes()).padStart(2, "0");
    return `${y}-${m}-${d} ${hh}:${mm}`;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  let text = value;
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function buildCsv(sheet: ExportSheet): string {
  const lines: string[] = [];
  lines.push(sheet.columns.map((c) => csvEscape(c.header)).join(","));
  for (const row of sheet.rows) {
    lines.push(sheet.columns.map((_, i) => csvEscape(row[i])).join(","));
  }
  if (sheet.totals) {
    lines.push(sheet.columns.map((_, i) => csvEscape(sheet.totals?.[i])).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

// ---------- Excel (ExcelJS) ----------

function borderBottom(argb: string, style: "thin" | "medium" = "thin") {
  return { bottom: { style, color: { argb } } };
}

function setRowBand(
  sheet: Worksheet,
  row: number,
  lastCol: number,
  options: {
    bg?: string;
    font?: Partial<{ bold: boolean; size: number; color: { argb: string }; name: string }>;
    border?: ReturnType<typeof borderBottom>;
  }
): void {
  for (let c = 1; c <= lastCol; c++) {
    const cell = sheet.getCell(row, c);
    if (options.bg) {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: options.bg } };
    }
    if (options.font) cell.font = options.font;
    if (options.border) cell.border = options.border;
  }
}

function writeTitleBlock(
  sheet: Worksheet,
  meta: ReportMeta,
  lastCol: number
): number {
  sheet.mergeCells(1, 1, 1, lastCol);
  sheet.getCell(1, 1).value = meta.storeName || "Store";
  setRowBand(sheet, 1, lastCol, {
    bg: COLORS.white,
    font: { bold: true, size: 16, color: { argb: COLORS.titleFg }, name: "Calibri" },
  });
  sheet.getCell(1, 1).alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  sheet.getRow(1).height = 30;

  sheet.mergeCells(2, 1, 2, lastCol);
  sheet.getCell(2, 1).value = meta.title;
  setRowBand(sheet, 2, lastCol, {
    bg: COLORS.white,
    font: { bold: true, size: 11, color: { argb: COLORS.titleSubFg }, name: "Calibri" },
  });
  sheet.getCell(2, 1).alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  sheet.getRow(2).height = 20;

  sheet.mergeCells(3, 1, 3, lastCol);
  sheet.getCell(3, 1).value = `Date range: ${meta.rangeLabel}   •   Generated: ${formatDateTime(meta.generatedAt)}`;
  setRowBand(sheet, 3, lastCol, {
    bg: COLORS.white,
    font: { size: 9, color: { argb: COLORS.muted }, name: "Calibri" },
    border: {
      bottom: { style: "medium", color: { argb: COLORS.accent } },
    },
  });
  sheet.getCell(3, 1).alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  sheet.getRow(3).height = 20;

  sheet.getRow(4).height = 6;
  return 5;
}

function writeDataTable(
  sheet: Worksheet,
  startRow: number,
  columns: ExportColumn[],
  rows: CellValue[][],
  totals?: CellValue[],
  options?: { autoFilter?: boolean }
): number {
  const lastCol = columns.length;
  const headerRow = startRow;

  columns.forEach((col, index) => {
    const cell = sheet.getCell(headerRow, index + 1);
    cell.value = col.header;
    cell.font = { bold: true, size: 10, color: { argb: COLORS.headerFg }, name: "Calibri" };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.headerBg } };
    cell.alignment = {
      vertical: "middle",
      horizontal: columnAlign(col),
      indent: 1,
    };
    cell.border = {
      bottom: { style: "medium", color: { argb: COLORS.headerBorder } },
      right: { style: "thin", color: { argb: COLORS.border } },
    };
    sheet.getColumn(index + 1).width = col.width;
  });
  sheet.getRow(headerRow).height = 22;

  if (options?.autoFilter && rows.length > 0) {
    sheet.autoFilter = {
      from: { row: headerRow, column: 1 },
      to: { row: headerRow + rows.length, column: lastCol },
    };
  }

  let currentRow = headerRow + 1;
  if (rows.length === 0) {
    sheet.mergeCells(currentRow, 1, currentRow, lastCol);
    const cell = sheet.getCell(currentRow, 1);
    cell.value = "No records found for this selection.";
    cell.font = { italic: true, size: 10, color: { argb: COLORS.muted }, name: "Calibri" };
    cell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    setRowBand(sheet, currentRow, lastCol, { border: borderBottom(COLORS.border) });
    sheet.getRow(currentRow).height = 22;
    return currentRow;
  }

  rows.forEach((row, rowIndex) => {
    const banded = rowIndex % 2 === 1;
    columns.forEach((col, colIndex) => {
      const cell = sheet.getCell(currentRow, colIndex + 1);
      const value = row[colIndex];
      cell.value = value === undefined ? null : (value as ExcelCellValue);
      cell.font = { size: 10, color: { argb: COLORS.baseFg }, name: "Calibri" };
      cell.alignment = {
        vertical: "middle",
        horizontal: columnAlign(col),
        indent: columnIndent(col),
        wrapText: false,
      };
      if (col.numFmt && value instanceof Date) {
        cell.numFmt = col.numFmt;
      } else if (col.numFmt && typeof value === "number") {
        cell.numFmt = col.numFmt;
      }
      cell.border = borderBottom(COLORS.border);
      if (banded) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.band } };
      }
    });
    sheet.getRow(currentRow).height = 18;
    currentRow += 1;
  });

  if (totals) {
    columns.forEach((col, colIndex) => {
      const cell = sheet.getCell(currentRow, colIndex + 1);
      const value = totals[colIndex];
      cell.value = value === undefined ? null : (value as ExcelCellValue);
      cell.font = { bold: true, size: 10, color: { argb: COLORS.baseFg }, name: "Calibri" };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.totalsBg } };
      cell.border = {
        top: { style: "medium", color: { argb: COLORS.accent } },
        bottom: { style: "medium", color: { argb: COLORS.accent } },
      };
      cell.alignment = {
        vertical: "middle",
        horizontal: columnAlign(col),
        indent: columnIndent(col),
      };
      if (col.numFmt && typeof value === "number") cell.numFmt = col.numFmt;
    });
    sheet.getRow(currentRow).height = 22;
    currentRow += 1;
  }

  return currentRow;
}

function writeSheet(workbook: Workbook, spec: ExportSheet, meta: ReportMeta): Worksheet {
  const sheet = workbook.addWorksheet(spec.name, {
    views: [{ state: "frozen", ySplit: 5 }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    },
  });
  const lastCol = spec.columns.length;
  writeTitleBlock(sheet, meta, lastCol);
  writeDataTable(sheet, 5, spec.columns, spec.rows, spec.totals, { autoFilter: true });
  return sheet;
}

function writeSummarySheet(
  workbook: Workbook,
  meta: ReportMeta,
  sections: SummarySection[]
): void {
  const maxCol = Math.max(
    2,
    ...sections.map((s) =>
      s.kind === "kv" ? 2 : s.columns.reduce((sum, c) => sum + (c.width > 16 ? 2 : 1), 0)
    )
  );
  const cols = Math.min(4, maxCol);

  const sheet = workbook.addWorksheet("Summary", {
    views: [{ state: "frozen", ySplit: 3 }],
    pageSetup: {
      paperSize: 9,
      orientation: "portrait",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });
  writeTitleBlock(sheet, meta, cols);
  sheet.getColumn(1).width = 32;
  sheet.getColumn(2).width = 22;
  sheet.getColumn(3).width = 16;
  sheet.getColumn(4).width = 16;

  let row = 5;
  for (const section of sections) {
    sheet.mergeCells(row, 1, row, cols);
    const heading = sheet.getCell(row, 1);
    heading.value = section.heading;
    heading.font = { bold: true, size: 11, color: { argb: COLORS.baseFg }, name: "Calibri" };
    heading.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    setRowBand(sheet, row, cols, {
      bg: COLORS.totalsBg,
      border: borderBottom(COLORS.headerBorder),
    });
    sheet.getRow(row).height = 22;
    row += 1;

    if (section.kind === "kv") {
      for (const item of section.rows) {
        const labelCell = sheet.getCell(row, 1);
        labelCell.value = item.label;
        labelCell.font = { size: 10, color: { argb: COLORS.muted }, name: "Calibri" };
        labelCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
        labelCell.border = borderBottom(COLORS.border);
        const valueCell = sheet.getCell(row, 2);
        valueCell.value =
          item.value === undefined ? null : (item.value as ExcelCellValue);
        valueCell.font = { bold: true, size: 10, color: { argb: COLORS.baseFg }, name: "Calibri" };
        valueCell.alignment = { vertical: "middle", horizontal: "right", indent: 1 };
        valueCell.border = borderBottom(COLORS.border);
        if (item.numFmt && typeof item.value === "number") valueCell.numFmt = item.numFmt;
        sheet.getRow(row).height = 19;
        row += 1;
      }
    } else {
      section.columns.forEach((col, index) => {
        const cell = sheet.getCell(row, index + 1);
        cell.value = col.header;
        cell.font = { bold: true, size: 10, color: { argb: COLORS.headerFg }, name: "Calibri" };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.headerBg } };
        cell.alignment = {
          vertical: "middle",
          horizontal: columnAlign(col),
          indent: 1,
        };
      });
      sheet.getRow(row).height = 21;
      row += 1;

      section.rows.forEach((r, rIndex) => {
        const banded = rIndex % 2 === 1;
        section.columns.forEach((col, cIndex) => {
          const cell = sheet.getCell(row, cIndex + 1);
          const value = r[cIndex];
          cell.value = value === undefined ? null : (value as ExcelCellValue);
          cell.font = { size: 10, color: { argb: COLORS.baseFg }, name: "Calibri" };
          cell.alignment = {
            vertical: "middle",
            horizontal: columnAlign(col),
            indent: columnIndent(col),
          };
          cell.border = borderBottom(COLORS.border);
          if (col.numFmt && typeof value === "number") cell.numFmt = col.numFmt;
          if (banded) {
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.band } };
          }
        });
        sheet.getRow(row).height = 18;
        row += 1;
      });

      if (section.totals) {
        section.columns.forEach((col, cIndex) => {
          const cell = sheet.getCell(row, cIndex + 1);
          const value = section.totals?.[cIndex];
          cell.value = value === undefined ? null : (value as ExcelCellValue);
          cell.font = { bold: true, size: 10, color: { argb: COLORS.baseFg }, name: "Calibri" };
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.totalsBg } };
          cell.border = {
            top: { style: "medium", color: { argb: COLORS.accent } },
            bottom: { style: "medium", color: { argb: COLORS.accent } },
          };
          cell.alignment = {
            vertical: "middle",
            horizontal: columnAlign(col),
            indent: columnIndent(col),
          };
          if (col.numFmt && typeof value === "number") cell.numFmt = col.numFmt;
        });
        sheet.getRow(row).height = 22;
        row += 1;
      }
    }

    row += 1;
  }
}

async function writeWorkbook(
  meta: ReportMeta,
  sheets: ExportSheet[],
  summary?: SummarySection[]
): Promise<Blob> {
  type ExcelModule = { Workbook: new () => Workbook };
  const mod = (await import("exceljs")) as unknown as ExcelModule & {
    default?: ExcelModule;
  };
  const ExcelJS = mod.default ?? mod;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = meta.storeName || "Store";
  workbook.created = meta.generatedAt;
  workbook.modified = meta.generatedAt;
  workbook.title = meta.title;

  for (const spec of sheets) {
    writeSheet(workbook, spec, meta);
  }
  if (summary) writeSummarySheet(workbook, meta, summary);

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer as unknown as ArrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

// ---------- Fetch helpers ----------

const FETCH_PAGE_SIZE = 100;

export async function fetchAllSales(range: { from?: string; to?: string }): Promise<RecentSale[]> {
  const first = await api.listSalesPaged(1, FETCH_PAGE_SIZE, range);
  const all: RecentSale[] = [...first.data];
  for (let page = 2; page <= first.totalPages; page += 1) {
    const res = await api.listSalesPaged(page, FETCH_PAGE_SIZE, range);
    all.push(...res.data);
  }
  return all;
}

export async function fetchAllStockMovements(params: {
  from?: string;
  to?: string;
  search?: string;
  kind?: string;
}): Promise<StockMovement[]> {
  const first = await api.listStockMovementsPaged({
    page: 1,
    limit: FETCH_PAGE_SIZE,
    ...params,
  });
  const all: StockMovement[] = [...first.data];
  for (let page = 2; page <= first.totalPages; page += 1) {
    const res = await api.listStockMovementsPaged({
      page,
      limit: FETCH_PAGE_SIZE,
      ...params,
    });
    all.push(...res.data);
  }
  return all;
}

export async function fetchAllProductActivities(params: {
  from?: string;
  to?: string;
  productId?: string;
}): Promise<ProductActivity[]> {
  const first = await api.listProductActivitiesPaged({
    page: 1,
    limit: FETCH_PAGE_SIZE,
    ...params,
  });
  const all: ProductActivity[] = [...first.data];
  for (let page = 2; page <= first.totalPages; page += 1) {
    const result = await api.listProductActivitiesPaged({
      page,
      limit: FETCH_PAGE_SIZE,
      ...params,
    });
    all.push(...result.data);
  }
  return all;
}

export async function fetchAllProducts(): Promise<CmsProduct[]> {
  const limit = 30;
  const first = await api.listProductsPaged({ page: 1, limit });
  const all: CmsProduct[] = [...first.data];
  for (let page = 2; page <= first.totalPages; page += 1) {
    const res = await api.listProductsPaged({ page, limit });
    all.push(...res.data);
  }
  return all;
}

// ---------- Sales report ----------

export type SalesReportInput = {
  storeName: string;
  range: { from?: string; to?: string };
  sales: RecentSale[];
};

const SALES_COLUMNS: ExportColumn[] = [
  { header: "Receipt #", width: 14 },
  { header: "Date Sold", width: 20, numFmt: NUM_FMT_DATETIME },
  { header: "Product", width: 34 },
  { header: "Color", width: 16 },
  { header: "Size", width: 10 },
  { header: "Qty", width: 8, numFmt: NUM_FMT_INT, align: "right" },
  { header: "Unit Price", width: 14, numFmt: NUM_FMT_CURRENCY },
  { header: "Line Total", width: 16, numFmt: NUM_FMT_CURRENCY },
  { header: "Sold By", width: 18 },
  { header: "Payment", width: 14 },
  { header: "Customer", width: 22 },
  { header: "Phone", width: 16, numFmt: "@" },
  { header: "Email", width: 26, numFmt: "@" },
  { header: "Item Code", width: 14, numFmt: "@" },
  { header: "Status", width: 12 },
];

function buildSalesSheet(sales: RecentSale[]): ExportSheet {
  let totalUnits = 0;
  let totalRevenue = 0;
  const rows: CellValue[][] = sales.map((sale) => {
    const unitPrice = parsePrice(sale.price);
    const lineTotal = unitPrice * sale.quantity;
    const isActive = sale.status !== "returned" && sale.status !== "voided";
    if (isActive) {
      totalUnits += sale.quantity;
      totalRevenue += lineTotal;
    }
    const statusLabel =
      sale.status === "returned" ? "Returned" : sale.status === "voided" ? "Voided" : "Completed";
    return [
      sale.receiptNo || "",
      new Date(sale.soldAt ?? sale.createdAt),
      sale.productName,
      sale.colorName,
      sale.size,
      sale.quantity,
      unitPrice,
      lineTotal,
      sale.soldBy || "",
      sale.paymentMethod || "",
      sale.customerName || "",
      sale.customerPhone || "",
      sale.customerEmail || "",
      sale.itemCode || "",
      statusLabel,
    ];
  });

  const totals: CellValue[] = SALES_COLUMNS.map(() => "");
  totals[0] = "TOTAL";
  totals[5] = totalUnits;
  totals[7] = Math.round(totalRevenue * 100) / 100;

  return {
    name: "Sales",
    columns: SALES_COLUMNS,
    rows,
    totals: sales.length > 0 ? totals : undefined,
  };
}

function buildSalesSummary(sales: RecentSale[]): SummarySection[] {
  const activeSales = sales.filter(
    (s) => s.status !== "returned" && s.status !== "voided"
  );
  const totalUnits = activeSales.reduce((sum, s) => sum + s.quantity, 0);
  const totalRevenue = activeSales.reduce(
    (sum, s) => sum + parsePrice(s.price) * s.quantity,
    0
  );
  const avgSale = activeSales.length > 0 ? totalRevenue / activeSales.length : 0;

  const byDay = new Map<string, { count: number; units: number; revenue: number }>();
  for (const sale of activeSales) {
    const d = new Date(sale.soldAt ?? sale.createdAt);
    if (Number.isNaN(d.getTime())) continue;
    const key = formatLocalDateInput(d);
    const bucket = byDay.get(key) ?? { count: 0, units: 0, revenue: 0 };
    bucket.count += 1;
    bucket.units += sale.quantity;
    bucket.revenue += parsePrice(sale.price) * sale.quantity;
    byDay.set(key, bucket);
  }
  const dayRows: CellValue[][] = [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, b]) => [date, b.count, b.units, Math.round(b.revenue * 100) / 100]);

  const dayTotals: CellValue[] = [
    "TOTAL",
    activeSales.length,
    totalUnits,
    Math.round(totalRevenue * 100) / 100,
  ];

  return [
    {
      heading: "Overview",
      kind: "kv",
      rows: [
        { label: "Total sales", value: activeSales.length, numFmt: NUM_FMT_INT },
        { label: "Total units sold", value: totalUnits, numFmt: NUM_FMT_INT },
        {
          label: "Total revenue",
          value: Math.round(totalRevenue * 100) / 100,
          numFmt: NUM_FMT_CURRENCY,
        },
        {
          label: "Average sale value",
          value: Math.round(avgSale * 100) / 100,
          numFmt: NUM_FMT_CURRENCY,
        },
      ],
    },
    {
      heading: "Sales by Day",
      kind: "table",
      columns: [
        { header: "Date", width: 16 },
        { header: "Sales", width: 12, numFmt: NUM_FMT_INT },
        { header: "Units", width: 12, numFmt: NUM_FMT_INT },
        { header: "Revenue", width: 18, numFmt: NUM_FMT_CURRENCY },
      ],
      rows: dayRows,
      totals: dayRows.length > 0 ? dayTotals : undefined,
    },
  ];
}

export async function exportSalesReport(
  input: SalesReportInput,
  format: ExportFormat
): Promise<string> {
  const meta: ReportMeta = {
    storeName: input.storeName,
    title: "Sales History Report",
    rangeLabel: buildRangeLabel(input.range),
    generatedAt: new Date(),
  };
  const fileName = buildFileName(input.storeName, "sales", input.range, format);
  const sheet = buildSalesSheet(input.sales);

  if (format === "csv") {
    downloadBlob(new Blob([buildCsv(sheet)], { type: "text/csv;charset=utf-8" }), fileName);
    return fileName;
  }

  const blob = await writeWorkbook(meta, [sheet], buildSalesSummary(input.sales));
  downloadBlob(blob, fileName);
  return fileName;
}

// ---------- Inventory report ----------

export type CurrentStockRow = {
  productName: string;
  brand: string;
  itemCode: string;
  status: string;
  colorName: string;
  size: string;
  stock: number;
  unitPrice: number;
  stockValue: number;
};

export function buildCurrentStockRows(products: CmsProduct[]): CurrentStockRow[] {
  const rows: CurrentStockRow[] = [];
  for (const product of products) {
    const unitPrice = parsePrice(product.price);
    for (const color of product.colors ?? []) {
      for (const variant of color.sizes ?? []) {
        const stock = Number(variant.stock) || 0;
        rows.push({
          productName: product.name,
          brand: product.brand ?? "",
          itemCode: product.itemCode ?? "",
          status: product.status === "draft" ? "Draft" : "Active",
          colorName: color.name,
          size: variant.size,
          stock,
          unitPrice,
          stockValue: Math.round(unitPrice * stock * 100) / 100,
        });
      }
    }
  }
  return rows;
}

export type InventoryReportInput = {
  storeName: string;
  range: { from?: string; to?: string };
  filtersLabel?: string;
  movements: StockMovement[];
  currentStock?: CurrentStockRow[];
};

const INVENTORY_COLUMNS: ExportColumn[] = [
  { header: "Date", width: 20, numFmt: NUM_FMT_DATETIME },
  { header: "Product", width: 34 },
  { header: "Color", width: 16 },
  { header: "Size", width: 10 },
  { header: "Previous Stock", width: 14, numFmt: NUM_FMT_INT, align: "right" },
  { header: "Change", width: 10, numFmt: "+#,##0;-#,##0;0", align: "right" },
  { header: "New Stock", width: 12, numFmt: NUM_FMT_INT, align: "right" },
  { header: "Type", width: 14 },
  { header: "Reason", width: 30 },
  { header: "Changed By", width: 18 },
  { header: "Receipt / Ref", width: 16, numFmt: "@" },
];

const STOCK_COLUMNS: ExportColumn[] = [
  { header: "Product", width: 34 },
  { header: "Brand", width: 18 },
  { header: "Item Code", width: 14, numFmt: "@" },
  { header: "Status", width: 10 },
  { header: "Color", width: 16 },
  { header: "Size", width: 10 },
  { header: "Stock", width: 10, numFmt: NUM_FMT_INT, align: "right" },
  { header: "Unit Price", width: 14, numFmt: NUM_FMT_CURRENCY },
  { header: "Stock Value", width: 16, numFmt: NUM_FMT_CURRENCY },
];

function buildInventorySheet(movements: StockMovement[]): ExportSheet {
  let unitsAdded = 0;
  let unitsRemoved = 0;
  const rows: CellValue[][] = movements.map((m) => {
    const change = m.newStock - m.prevStock;
    if (change > 0) unitsAdded += change;
    if (change < 0) unitsRemoved += Math.abs(change);
    return [
      new Date(m.createdAt),
      m.productName,
      m.colorName,
      m.size,
      m.prevStock,
      change,
      m.newStock,
      KIND_LABELS[m.kind] ?? m.kind,
      m.reason || "",
      m.changedBy || "",
      m.ref || "",
    ];
  });

  const totals: CellValue[] = INVENTORY_COLUMNS.map(() => "");
  totals[0] = "TOTAL";
  totals[5] = unitsAdded - unitsRemoved;
  totals[8] = `${unitsAdded} added · ${unitsRemoved} removed`;

  return {
    name: "Stock Changes",
    columns: INVENTORY_COLUMNS,
    rows,
    totals: movements.length > 0 ? totals : undefined,
  };
}

function buildStockSheet(currentStock: CurrentStockRow[]): ExportSheet {
  let totalUnits = 0;
  let totalValue = 0;
  const rows: CellValue[][] = currentStock.map((r) => {
    totalUnits += r.stock;
    totalValue += r.stockValue;
    return [
      r.productName,
      r.brand,
      r.itemCode,
      r.status,
      r.colorName,
      r.size,
      r.stock,
      r.unitPrice,
      r.stockValue,
    ];
  });

  const totals: CellValue[] = STOCK_COLUMNS.map(() => "");
  totals[0] = "TOTAL";
  totals[6] = totalUnits;
  totals[8] = Math.round(totalValue * 100) / 100;

  return {
    name: "Current Stock",
    columns: STOCK_COLUMNS,
    rows,
    totals: currentStock.length > 0 ? totals : undefined,
  };
}

function buildInventorySummary(input: InventoryReportInput): SummarySection[] {
  const unitsAdded = input.movements.reduce(
    (sum, m) => sum + Math.max(0, m.newStock - m.prevStock),
    0
  );
  const unitsRemoved = input.movements.reduce(
    (sum, m) => sum + Math.max(0, m.prevStock - m.newStock),
    0
  );

  const sections: SummarySection[] = [
    {
      heading: "Overview",
      kind: "kv",
      rows: [
        { label: "Total stock changes", value: input.movements.length, numFmt: NUM_FMT_INT },
        { label: "Units added", value: unitsAdded, numFmt: NUM_FMT_INT },
        { label: "Units removed", value: unitsRemoved, numFmt: NUM_FMT_INT },
        { label: "Net change", value: unitsAdded - unitsRemoved, numFmt: "+#,##0;-#,##0;0" },
        ...(input.filtersLabel
          ? [{ label: "Filters applied", value: input.filtersLabel }]
          : []),
      ],
    },
  ];

  const kindOrder: StockMovement["kind"][] = ["sale", "return", "edit", "create", "delete", "restore"];
  const byKind = new Map<StockMovement["kind"], { count: number; added: number; removed: number }>();
  for (const m of input.movements) {
    const diff = m.newStock - m.prevStock;
    const bucket = byKind.get(m.kind) ?? { count: 0, added: 0, removed: 0 };
    bucket.count += 1;
    if (diff > 0) bucket.added += diff;
    else bucket.removed += Math.abs(diff);
    byKind.set(m.kind, bucket);
  }
  const kindRows: CellValue[][] = kindOrder
    .filter((k) => byKind.has(k))
    .map((k) => {
      const b = byKind.get(k)!;
      return [KIND_LABELS[k], b.count, b.added, b.removed];
    });
  sections.push({
    heading: "Breakdown by Type",
    kind: "table",
    columns: [
      { header: "Type", width: 18 },
      { header: "Records", width: 12, numFmt: NUM_FMT_INT },
      { header: "Units Added", width: 14, numFmt: NUM_FMT_INT },
      { header: "Units Removed", width: 16, numFmt: NUM_FMT_INT },
    ],
    rows: kindRows,
    totals:
      kindRows.length > 0
        ? ["TOTAL", input.movements.length, unitsAdded, unitsRemoved]
        : undefined,
  });

  if (input.currentStock) {
    const totalUnits = input.currentStock.reduce((sum, r) => sum + r.stock, 0);
    const totalValue = input.currentStock.reduce((sum, r) => sum + r.stockValue, 0);
    sections.push({
      heading: "Current Stock",
      kind: "kv",
      rows: [
        { label: "Variants tracked", value: input.currentStock.length, numFmt: NUM_FMT_INT },
        { label: "Units in stock", value: totalUnits, numFmt: NUM_FMT_INT },
        {
          label: "Inventory value",
          value: Math.round(totalValue * 100) / 100,
          numFmt: NUM_FMT_CURRENCY,
        },
      ],
    });
  }

  return sections;
}

export async function exportInventoryReport(
  input: InventoryReportInput,
  format: ExportFormat
): Promise<string> {
  const meta: ReportMeta = {
    storeName: input.storeName,
    title: "Inventory Report",
    rangeLabel: buildRangeLabel(input.range),
    generatedAt: new Date(),
  };
  const fileName = buildFileName(input.storeName, "inventory", input.range, format);
  const sheets: ExportSheet[] = [buildInventorySheet(input.movements)];
  if (input.currentStock) {
    sheets.push(buildStockSheet(input.currentStock));
  }

  if (format === "csv") {
    downloadBlob(
      new Blob([buildCsv(sheets[0])], { type: "text/csv;charset=utf-8" }),
      fileName
    );
    return fileName;
  }

  const blob = await writeWorkbook(meta, sheets, buildInventorySummary(input));
  downloadBlob(blob, fileName);
  return fileName;
}

export type ActivityExportScope = "inventory" | "products" | "all";

export type ActivityExportInput = {
  storeName: string;
  range: { from?: string; to?: string };
  scope: ActivityExportScope;
  movements: StockMovement[];
  productActivities: ProductActivity[];
  currentStock?: CurrentStockRow[];
};

const PRODUCT_ACTIVITY_COLUMNS: ExportColumn[] = [
  { header: "Date", width: 22, numFmt: NUM_FMT_DATETIME },
  { header: "Product", width: 30 },
  { header: "Activity", width: 46 },
  { header: "Change details", width: 58 },
  { header: "Changed by", width: 22 },
];

function activityChangeDetails(activity: ProductActivity): string {
  return activity.changes
    .map((change) => {
      if (change.kind === "image_added") return `Image added (${change.location})`;
      if (change.kind === "image_removed") return `Image removed (${change.location})`;
      if (change.kind === "image_replaced") return `Image replaced (${change.location})`;
      return `${change.label}: ${formatValueForExport(change.oldValue)} → ${formatValueForExport(change.newValue)}`;
    })
    .join("; ");
}

function formatValueForExport(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.map(formatValueForExport).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function buildProductActivitySheet(activities: ProductActivity[]): ExportSheet {
  return {
    name: "Product Activity",
    columns: PRODUCT_ACTIVITY_COLUMNS,
    rows: activities.map((activity) => [
      new Date(activity.createdAt),
      activity.productName,
      activity.summary,
      activityChangeDetails(activity),
      activity.actorName,
    ]),
  };
}

function buildUnifiedActivitySheet(input: ActivityExportInput): ExportSheet {
  const rows: CellValue[][] = [];
  for (const movement of input.movements) {
    rows.push([
      new Date(movement.createdAt),
      "Inventory",
      movement.productName,
      KIND_LABELS[movement.kind] ?? movement.kind,
      `${movement.colorName} / ${movement.size}`,
      movement.prevStock,
      movement.newStock - movement.prevStock,
      movement.newStock,
      movement.reason || "",
      movement.changedBy || "",
      movement.ref || "",
    ]);
  }
  for (const activity of input.productActivities) {
    rows.push([
      new Date(activity.createdAt),
      "Product",
      activity.productName,
      activity.summary,
      "",
      "",
      "",
      "",
      activityChangeDetails(activity),
      activity.actorName,
      "",
    ]);
  }
  rows.sort((a, b) => {
    const first = a[0] instanceof Date ? a[0].getTime() : 0;
    const second = b[0] instanceof Date ? b[0].getTime() : 0;
    return second - first;
  });
  return {
    name: "All Activity",
    columns: [
      { header: "Date", width: 22, numFmt: NUM_FMT_DATETIME },
      { header: "Record type", width: 14 },
      { header: "Product", width: 30 },
      { header: "Activity", width: 32 },
      { header: "Variant", width: 22 },
      { header: "Previous stock", width: 16, numFmt: NUM_FMT_INT },
      { header: "Stock change", width: 15, numFmt: "+#,##0;-#,##0;0" },
      { header: "New stock", width: 13, numFmt: NUM_FMT_INT },
      { header: "Reason / details", width: 55 },
      { header: "Changed by", width: 22 },
      { header: "Reference", width: 18 },
    ],
    rows,
  };
}

async function writeSimpleActivityWorkbook(
  storeName: string,
  sheets: ExportSheet[]
): Promise<Blob> {
  type ExcelModule = { Workbook: new () => Workbook };
  const mod = (await import("exceljs")) as unknown as ExcelModule & {
    default?: ExcelModule;
  };
  const ExcelJS = mod.default ?? mod;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = storeName || "Store";
  workbook.created = new Date();
  workbook.modified = workbook.created;
  workbook.title = "Activity Export";
  workbook.subject = "Inventory and product activity";

  for (const spec of sheets) {
    const sheet = workbook.addWorksheet(spec.name, {
      views: [{ state: "frozen", ySplit: 1 }],
      pageSetup: {
        paperSize: 9,
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
      },
    });
    for (const [index, column] of spec.columns.entries()) {
      const cell = sheet.getCell(1, index + 1);
      cell.value = column.header;
      cell.font = { bold: true, size: 10, color: { argb: "FF1F2937" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F4F6" } };
      cell.alignment = { vertical: "middle", horizontal: "left" };
      cell.border = { bottom: { style: "thin", color: { argb: "FFD1D5DB" } } };
      sheet.getColumn(index + 1).width = column.width;
    }
    sheet.getRow(1).height = 22;
    spec.rows.forEach((row, rowIndex) => {
      row.forEach((value, columnIndex) => {
        const cell = sheet.getCell(rowIndex + 2, columnIndex + 1);
        cell.value = value === undefined ? null : (value as ExcelCellValue);
        cell.font = { size: 10, color: { argb: "FF111827" } };
        cell.alignment = {
          vertical: "top",
          horizontal: columnAlign(spec.columns[columnIndex]),
          wrapText: false,
        };
        cell.border = { bottom: { style: "hair", color: { argb: "FFE5E7EB" } } };
        const column = spec.columns[columnIndex];
        if (column.numFmt && (value instanceof Date || typeof value === "number")) {
          cell.numFmt = column.numFmt;
        }
      });
    });
    if (spec.rows.length > 0) {
      sheet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: spec.rows.length + 1, column: spec.columns.length },
      };
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer as unknown as ArrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export async function exportActivityReport(
  input: ActivityExportInput,
  format: ExportFormat
): Promise<string> {
  const name = input.scope === "all" ? "activity" : `${input.scope}-activity`;
  const fileName = buildFileName(input.storeName, name, input.range, format);
  const unifiedSheet = buildUnifiedActivitySheet(input);

  if (format === "csv") {
    downloadBlob(
      new Blob([buildCsv(unifiedSheet)], { type: "text/csv;charset=utf-8" }),
      fileName
    );
    return fileName;
  }

  const sheets: ExportSheet[] =
    input.scope === "inventory"
      ? [buildInventorySheet(input.movements)]
      : input.scope === "products"
        ? [buildProductActivitySheet(input.productActivities)]
        : [
            buildInventorySheet(input.movements),
            buildProductActivitySheet(input.productActivities),
          ];
  if (input.currentStock) sheets.push(buildStockSheet(input.currentStock));

  const blob = await writeSimpleActivityWorkbook(input.storeName, sheets);
  downloadBlob(blob, fileName);
  return fileName;
}
