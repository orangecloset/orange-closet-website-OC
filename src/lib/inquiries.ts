import crypto from "crypto";
import { and, eq, lt } from "drizzle-orm";
import { getDb, schema } from "./db.js";
import {
  INQUIRY_REF_ALPHABET,
  INQUIRY_REF_LENGTH,
  normalizeInquiryRef,
} from "./inquiry-ref.js";
import type { Env } from "../env.js";

export {
  INQUIRY_REF_ALPHABET,
  INQUIRY_REF_LENGTH,
  normalizeInquiryRef,
};

export const INQUIRY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const INQUIRY_EXPIRED_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const INQUIRY_MAX_ITEMS = 50;

export type InquiryItem = {
  productId: string;
  productName: string;
  colorName: string;
  size: string;
  quantity: number;
  price: string;
};

export type InquiryRow = typeof schema.inquiries.$inferSelect;
export type InquiryStatus = "open" | "handled" | "expired";

export function generateInquiryRef(): string {
  const bytes = crypto.randomBytes(INQUIRY_REF_LENGTH);
  let ref = "";
  for (let i = 0; i < INQUIRY_REF_LENGTH; i++) {
    ref += INQUIRY_REF_ALPHABET[bytes[i]! % INQUIRY_REF_ALPHABET.length];
  }
  return ref;
}

export function inquiryItemsHash(items: InquiryItem[]): string {
  const normalized = items
    .map((item) =>
      [item.productId, item.colorName, item.size, item.quantity].join("\u0000")
    )
    .sort()
    .join("\u0001");
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

function priceToNumber(raw: string): number {
  const cleaned = raw.replace(/[^\d.]/g, "");
  if (!cleaned) return 0;
  const value = parseFloat(cleaned);
  return Number.isFinite(value) ? value : 0;
}

export function formatInquiry(row: InquiryRow, now = Date.now()) {
  const items = (Array.isArray(row.items) ? row.items : []) as InquiryItem[];
  const expired = row.status === "open" && row.expiresAt.getTime() <= now;
  const status: InquiryStatus =
    row.status === "handled" ? "handled" : expired ? "expired" : "open";
  const totalUnits = items.reduce((sum, item) => sum + item.quantity, 0);
  const totalValue =
    Math.round(
      items.reduce(
        (sum, item) => sum + priceToNumber(String(item.price ?? "")) * item.quantity,
        0
      ) * 100
    ) / 100;

  return {
    ref: row.ref,
    status,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    handledAt: row.handledAt ? row.handledAt.toISOString() : null,
    handledBy: row.handledBy ?? null,
    receiptNo: row.receiptNo ?? null,
    items,
    itemCount: items.length,
    totalUnits,
    totalValue,
  };
}

export async function cleanupExpiredInquiries(env: Env): Promise<number> {
  const db = getDb(env);
  const cutoff = new Date(Date.now() - INQUIRY_EXPIRED_RETENTION_MS);
  const deleted = await db
    .delete(schema.inquiries)
    .where(
      and(
        eq(schema.inquiries.status, "open"),
        lt(schema.inquiries.expiresAt, cutoff)
      )
    )
    .returning({ ref: schema.inquiries.ref });
  return deleted.length;
}
