import DOMPurify from "dompurify";
import type { RecentSale } from "../../data/store-types";
import { isEmptyHtml, normalizeRichHtml } from "../../lib/richText";

export type ReceiptProductContent = {
  sections?: { title: string; body: string }[];
};

export type ReceiptData = {
  storeName: string;
  logoUrl?: string;
  sale: RecentSale;
  productContent?: ReceiptProductContent;
};

const PT_PER_IN = 72;
const PX_PER_IN = 96;
const PX_TO_PT = PT_PER_IN / PX_PER_IN;
const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;
const MARGIN_PT = PT_PER_IN;
const MARGIN_TOP_BOTTOM_PT = PT_PER_IN * 0.5;
const CONTENT_WIDTH_PT = A4_WIDTH_PT - MARGIN_PT * 2;
const CONTENT_WIDTH_PX = Math.round(CONTENT_WIDTH_PT / PX_TO_PT);
const PAGE_HEIGHT_PX = Math.floor((A4_HEIGHT_PT - MARGIN_TOP_BOTTOM_PT * 2) / PX_TO_PT) - 2;

export function flexibleImageUrl(url?: string | null): string {
  return url ?? "";
}

export function parsePrice(price: string): number {
  const n = Number(String(price).replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function formatMoney(value: number): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

function formatTime(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const RECEIPT_RICH_TAGS = [
  "p", "br", "strong", "b", "em", "i", "u", "s",
  "ul", "ol", "li", "h1", "h2", "h3", "h4", "h5", "h6",
  "table", "thead", "tbody", "tfoot", "tr", "th", "td",
  "blockquote", "pre", "code", "hr", "a",
];

const RECEIPT_RICH_ATTR = ["href", "title", "target", "rel", "colspan", "rowspan"];

function renderSectionBody(text: string): string {
  return normalizeRichHtml(
    DOMPurify.sanitize(text, {
      ALLOWED_TAGS: RECEIPT_RICH_TAGS,
      ALLOWED_ATTR: RECEIPT_RICH_ATTR,
    })
  );
}

const RECEIPT_STYLES = `
  .receipt { font-family: 'Segoe UI', Arial, sans-serif; background: #fff; color: #1a1a1a; width: ${CONTENT_WIDTH_PX}px; height: ${PAGE_HEIGHT_PX}px; display: flex; flex-direction: column; overflow: hidden; margin: 0 auto; padding: 0; }
  .receipt *, .receipt *::before, .receipt *::after { box-sizing: border-box; margin: 0; padding: 0; }
  .main { flex: 1 1 0; min-height: 0; overflow: hidden; }
  .bottom { flex-shrink: 0; }
  .header { display: flex; align-items: center; justify-content: center; gap: 14px; border-bottom: 2px solid #1a1a1a; padding-bottom: 16px; }
  .logo { width: 52px; height: 52px; object-fit: contain; flex-shrink: 0; }
  .header-text { display: flex; flex-direction: column; align-items: flex-start; }
  .store-name { font-size: 20px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; }
  .receipt-title { font-size: 13px; letter-spacing: 3px; text-transform: uppercase; margin-top: 4px; color: #444; }
  .status-banner { margin-top: 12px; padding: 8px 12px; border: 1px solid; text-align: center; font-size: 12px; line-height: 1.5; }
  .status-banner.voided { background: #ffe4e6; color: #9f1239; border-color: #fecdd3; }
  .status-banner.returned { background: #dbeafe; color: #1e40af; border-color: #bfdbfe; }
  .status-banner-title { font-weight: 700; }
  .status-banner-reason { white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
  .product { display: flex; gap: 14px; padding: 16px 0; border-bottom: 1px solid #ddd; }
  .product img { width: 140px; height: 175px; object-fit: cover; border-radius: 4px; flex-shrink: 0; background: #f3f3f3; }
  .product-info { flex: 1; min-width: 0; }
  .product-name { font-size: 15px; font-weight: 600; }
  .product-meta { font-size: 12px; color: #555; margin-top: 4px; line-height: 1.6; }
  table.totals { width: 100%; border-collapse: collapse; margin-top: 4px; }
  table.totals td { padding: 4px 0; font-size: 13px; line-height: 1.5; }
  table.totals tr.qty td { padding-bottom: 12px; }
  table.totals tr.grand td { border-top: 1px solid #1a1a1a; padding-top: 10px; font-weight: 700; font-size: 15px; }
  table.details { width: 100%; border-collapse: collapse; padding: 12px 0; }
  table.details td { font-size: 12px; padding: 3px 0; vertical-align: top; }
  table.details td:first-child { color: #666; width: 150px; padding-right: 24px; }
  .section { padding: 12px 0; border-bottom: 1px solid #ddd; }
  .section:last-child { border-bottom: none; }
  .section-label { font-size: 10px; letter-spacing: 2px; text-transform: uppercase; color: #888; margin-bottom: 6px; }
  .content-desc { font-size: 10.5px; color: #333; line-height: 1.6; margin-bottom: 8px; }
  .content-desc p { margin: 2px 0; }
  .content-desc p:first-child { margin-top: 0; }
  .content-desc p:last-child { margin-bottom: 0; }
  .content-desc h1, .content-desc h2, .content-desc h3, .content-desc h4, .content-desc h5, .content-desc h6 { font-size: 10.5px; font-weight: 600; margin: 6px 0 2px; }
  .content-desc strong, .content-desc b { font-weight: 700; }
  .content-desc em, .content-desc i { font-style: italic; }
  .content-desc u { text-decoration: underline; }
  .content-desc s { text-decoration: line-through; }
  .content-desc ul { list-style: disc; padding-left: 18px; margin: 2px 0; }
  .content-desc ol { list-style: decimal; padding-left: 18px; margin: 2px 0; }
  .content-desc li { font-size: 10.5px; color: #333; line-height: 1.6; }
  .content-desc table { width: 100%; border-collapse: collapse; margin: 4px 0; }
  .content-desc td, .content-desc th { font-size: 10.5px; color: #333; padding: 3px 24px 3px 0; vertical-align: top; text-align: left; }
  .content-desc td:last-child, .content-desc th:last-child { padding-right: 0; }
  .content-desc th { font-weight: 600; }
  .content-desc a { color: #1a1a1a; text-decoration: underline; }
  .signatures { display: flex; gap: 24px; padding: 64px 0 8px; }
  .sig { flex: 1; text-align: center; }
  .sig-line { border-top: 1px solid #1a1a1a; margin-bottom: 8px; }
  .sig-label { font-size: 11px; color: #444; }
  .footer { text-align: center; font-size: 11px; color: #777; padding-top: 20px; line-height: 1.7; }
`;

function scopeReceiptCss(scope: string): string {
  return RECEIPT_STYLES.replace(/(^|\n)([^\n{@]+)\{/g, (_m, br, sel: string) => {
    const scoped = sel
      .trim()
      .split(",")
      .map((s) => `${scope} ${s.trim()}`)
      .join(",");
    return `${br}${scoped}{`;
  });
}

export function buildReceiptHtml({ storeName, logoUrl, sale, productContent }: ReceiptData): string {
  const unit = parsePrice(sale.price);
  const hasPrice = String(sale.price ?? "").trim() !== "" && unit > 0;
  const total = unit * sale.quantity;
  const priceCell = hasPrice ? formatMoney(unit) : "--";
  const totalCell = hasPrice ? formatMoney(total) : "--";
  const image = flexibleImageUrl(sale.productImage);
  const isVoided = sale.status === "voided";
  const isReturned = sale.status === "returned";
  const isInactive = isVoided || isReturned;
  const reason = sale.returnReason ?? "";
  const statusBanner = isInactive
    ? `
    <div class="status-banner ${isVoided ? "voided" : "returned"}">
      <div class="status-banner-title">${isVoided ? "VOIDED" : "RETURNED"} • ${esc(formatDate(sale.returnedAt ?? undefined))}</div>
      ${reason.trim() ? `<div class="status-banner-reason">Reason: ${esc(reason)}</div>` : ""}
    </div>`
    : "";
  const signatureLabels = isVoided
    ? ["Customer Signature", "Voided by (Admin)"]
    : isReturned
      ? ["Returned by (Customer)", "Received by (Admin)"]
      : ["Customer Signature", "Received by (Admin)"];
  const footer = isVoided
    ? "This receipt is void and not valid."
    : isReturned
      ? "Item returned. Not valid as proof of ownership."
      : "Thank you for your purchase!";

  const sections = (productContent?.sections ?? []).filter(
    (s) => s.title.trim() && !isEmptyHtml(s.body)
  );

  const contentSection =
    sections.length > 0
      ? `
  <div class="section content-section">
    ${sections.map((s) => `
      <div class="section-label">${esc(s.title)}</div>
      <div class="content-desc">${renderSectionBody(s.body)}</div>
    `).join("")}
  </div>`
      : "";

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>Receipt ${esc(sale.receiptNo || sale.id)}</title>
<style>${RECEIPT_STYLES}
  html, body { margin: 0; background: #fff; }
  @page { size: A4; margin: 0.5in 1in; }
  @media print {
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style>
</head>
<body>
<div class="receipt">
  <div class="main">
    <div class="header">
      ${logoUrl ? `<img class="logo" src="${esc(flexibleImageUrl(logoUrl))}" alt="" onerror="this.style.display='none'" />` : ""}
      <div class="header-text">
        <div class="store-name">${esc(storeName)}</div>
        <div class="receipt-title">Sales Receipt • ${esc(sale.receiptNo || "—")}</div>
      </div>
    </div>

    ${statusBanner}

    <div class="product">
      ${image ? `<img src="${esc(image)}" alt="" onerror="this.style.display='none'" />` : ""}
      <div class="product-info">
        <div class="product-name">${esc(sale.productName)}</div>
        <div class="product-meta">
          ${sale.colorName ? `Color: ${esc(sale.colorName)}<br/>` : ""}
          ${sale.size ? `Size: ${esc(sale.size)}` : ""}
        </div>
        <table class="totals">
          <tr><td>Unit price</td><td style="text-align:right">${priceCell}</td></tr>
          <tr class="qty"><td>Quantity</td><td style="text-align:right">× ${sale.quantity}</td></tr>
          <tr class="grand"><td>Total</td><td style="text-align:right">${totalCell}</td></tr>
        </table>
      </div>
    </div>

    <div class="section">
      <div class="section-label">Transaction Details</div>
      <table class="details">
        <tr><td>Date sold</td><td>${esc(formatDate(sale.soldAt))}</td></tr>
        <tr><td>Time of transaction</td><td>${esc(formatTime(sale.createdAt))}</td></tr>
        ${sale.paymentMethod ? `<tr><td>Payment method</td><td>${esc(sale.paymentMethod)}</td></tr>` : ""}
        ${sale.itemCode ? `<tr><td>Item code</td><td>${esc(sale.itemCode)}</td></tr>` : ""}
      </table>
    </div>

    ${(sale.customerName || sale.customerPhone || sale.customerEmail) ? `
    <div class="section">
      <div class="section-label">Customer</div>
      <table class="details">
        ${sale.customerName ? `<tr><td>Name</td><td>${esc(sale.customerName)}</td></tr>` : ""}
        ${sale.customerPhone ? `<tr><td>Contact no.</td><td>${esc(sale.customerPhone)}</td></tr>` : ""}
        ${sale.customerEmail ? `<tr><td>Email</td><td>${esc(sale.customerEmail)}</td></tr>` : ""}
      </table>
    </div>` : ""}

    ${contentSection}
  </div>

  <div class="bottom">
    <div class="signatures">
      <div class="sig">
        <div class="sig-line"></div>
        <div class="sig-label">${signatureLabels[0]}</div>
      </div>
      <div class="sig">
        <div class="sig-line"></div>
        <div class="sig-label">${signatureLabels[1]}</div>
      </div>
    </div>

    <div class="footer">
      ${footer}
    </div>
  </div>
</div>
</body>
</html>`;
}

async function waitForImages(root: ParentNode): Promise<void> {
  const images = Array.from(root.querySelectorAll("img"));
  await Promise.all(
    images.map((img) =>
      img.complete ? Promise.resolve() : new Promise<void>((resolve) => {
        img.addEventListener("load", () => resolve(), { once: true });
        img.addEventListener("error", () => resolve(), { once: true });
      })
    )
  );
}

function fitReceiptToPage(receipt: HTMLElement): void {
  const main = receipt.querySelector<HTMLElement>(".main");
  const original = receipt.querySelector<HTMLElement>(".content-section");
  if (!main || !original) return;

  const fits = () => main.scrollHeight <= main.clientHeight;
  if (fits()) return;

  const doc = receipt.ownerDocument;
  const textNodes = (root: Node): Text[] => {
    const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
    const nodes: Text[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      if (node.parentElement?.closest(".content-desc")) nodes.push(node);
    }
    return nodes;
  };

  const cuts: { node: number; offset: number }[] = [];
  textNodes(original).forEach((text, node) => {
    for (const match of text.data.matchAll(/\S+/g)) {
      cuts.push({ node, offset: (match.index ?? 0) + match[0].length });
    }
  });

  const truncatedAt = (index: number): HTMLElement => {
    const copy = original.cloneNode(true) as HTMLElement;
    const { node, offset } = cuts[index];
    const text = textNodes(copy)[node];
    const range = doc.createRange();
    range.setStart(text, offset);
    range.setEnd(copy, copy.childNodes.length);
    range.deleteContents();
    text.data = `${text.data.replace(/[\s.,;:]+$/, "")}......`;
    return copy;
  };

  let current = original;
  const show = (next: HTMLElement) => {
    current.replaceWith(next);
    current = next;
  };

  let low = 0;
  let high = cuts.length - 1;
  let best: HTMLElement | null = null;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = truncatedAt(mid);
    show(candidate);
    if (fits()) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  if (best) {
    show(best);
  } else {
    const dots = doc.createElement("div");
    dots.className = "content-desc";
    dots.textContent = "...";
    show(dots);
  }
}

export function printReceipt(data: ReceiptData): void {
  const html = buildReceiptHtml(data);
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.left = "-10000px";
  iframe.style.top = "0";
  iframe.style.width = `${CONTENT_WIDTH_PX}px`;
  iframe.style.height = `${PAGE_HEIGHT_PX}px`;
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  const printWhenReady = async () => {
    await waitForImages(doc);
    await doc.fonts.ready;
    const receipt = doc.querySelector<HTMLElement>(".receipt");
    if (receipt) fitReceiptToPage(receipt);
    win.focus();
    win.print();
    setTimeout(() => iframe.remove(), 1000);
  };
  void printWhenReady();
}

export function openReceiptTab(): Window | null {
  return window.open("about:blank", "_blank");
}

export async function openReceiptPdfTab(win: Window, data: ReceiptData): Promise<void> {
  const blob = await generateReceiptPdfBlob(data);
  const url = URL.createObjectURL(blob);
  win.location.href = url;
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function generateReceiptPdfBlob(data: ReceiptData): Promise<Blob> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import("html2canvas"),
    import("jspdf"),
  ]);

  const parsed = new DOMParser().parseFromString(buildReceiptHtml(data), "text/html");

  const holder = document.createElement("div");
  holder.className = "receipt-root";
  holder.style.position = "fixed";
  holder.style.left = "-10000px";
  holder.style.top = "0";
  holder.style.width = `${CONTENT_WIDTH_PX}px`;
  const styleEl = document.createElement("style");
  styleEl.textContent = scopeReceiptCss(".receipt-root");
  holder.appendChild(styleEl);
  holder.appendChild(parsed.body.firstElementChild as HTMLElement);
  document.body.appendChild(holder);

  const textFix = document.createElement("style");
  textFix.textContent = "body > div:last-child img { display: inline-block; }";
  document.head.appendChild(textFix);

  try {
    await waitForImages(holder);
    await document.fonts.ready;
    const target = holder.querySelector(".receipt") as HTMLElement;
    fitReceiptToPage(target);

    const SCALE = 3;
    const canvas = await html2canvas(target, { scale: SCALE, backgroundColor: "#ffffff", useCORS: true });

    const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
    pdf.addImage(
      canvas.toDataURL("image/jpeg", 0.95),
      "JPEG",
      MARGIN_PT,
      MARGIN_TOP_BOTTOM_PT,
      CONTENT_WIDTH_PT,
      (canvas.height / SCALE) * PX_TO_PT
    );
    return pdf.output("blob");
  } finally {
    textFix.remove();
    holder.remove();
  }
}

export async function downloadReceiptPdf(data: ReceiptData): Promise<void> {
  const blob = await generateReceiptPdfBlob(data);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Receipt-${data.sale.receiptNo || data.sale.id}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}