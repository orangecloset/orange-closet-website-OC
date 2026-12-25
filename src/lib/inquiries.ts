import crypto from "crypto";
import { lt } from "drizzle-orm";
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

export function generateInquiryRef(): string {
  const bytes = crypto.randomBytes(INQUIRY_REF_LENGTH);
  let ref = "";
  for (let i = 0; i < INQUIRY_REF_LENGTH; i++) {
    ref += INQUIRY_REF_ALPHABET[bytes[i]! % INQUIRY_REF_ALPHABET.length];
  }
  return ref;
}

export function formatInquiry(row: InquiryRow) {
  const items = (Array.isArray(row.items) ? row.items : []) as InquiryItem[];
  return {
    ref: row.ref,
    expiresAt: row.expiresAt.toISOString(),
    items,
  };
}

export async function cleanupExpiredInquiries(env: Env): Promise<number> {
  const db = getDb(env);
  const deleted = await db
    .delete(schema.inquiries)
    .where(lt(schema.inquiries.expiresAt, new Date()))
    .returning({ ref: schema.inquiries.ref });
  return deleted.length;
}
