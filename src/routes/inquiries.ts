import { Hono } from "hono";
import { and, eq, gt, inArray, isNull } from "drizzle-orm";
import { getDb, schema } from "../lib/db.js";
import { isAuthorized } from "../lib/auth.js";
import { getCatalogAccess } from "../lib/catalog.js";
import { rateLimit } from "../lib/ratelimit.js";
import { flattenStock } from "../lib/stock-movements.js";
import {
  INQUIRY_MAX_ITEMS,
  INQUIRY_TTL_MS,
  formatInquiry,
  generateInquiryRef,
  normalizeInquiryRef,
  type InquiryItem,
} from "../lib/inquiries.js";
import type { Env } from "../env.js";

const MAX_INQUIRY_UNITS = 999;

type RequestItem = {
  productId: string;
  colorName: string;
  size: string;
  quantity: number;
};

type ProductRowForInquiry = {
  id: string;
  name: string;
  price: string;
  colors: unknown;
  status: string;
};

function parseRequestItems(raw: unknown): RequestItem[] | string {
  if (!Array.isArray(raw) || raw.length === 0) return "Your bag is empty.";
  if (raw.length > INQUIRY_MAX_ITEMS) {
    return `Too many items in one inquiry (max ${INQUIRY_MAX_ITEMS}).`;
  }
  const items: RequestItem[] = [];
  let totalUnits = 0;
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") return "Invalid inquiry item.";
    const value = entry as Record<string, unknown>;
    const productId = typeof value.productId === "string" ? value.productId.trim() : "";
    const colorName = typeof value.colorName === "string" ? value.colorName : "";
    const size = typeof value.size === "string" ? value.size : "";
    const quantity = Number(value.quantity);
    if (
      !productId ||
      !colorName ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      productId.length > 200 ||
      colorName.length > 100 ||
      size.length > 100
    ) {
      return "Invalid inquiry item.";
    }
    totalUnits += quantity;
    if (totalUnits > MAX_INQUIRY_UNITS) {
      return "Too many units in one inquiry.";
    }
    items.push({ productId, colorName, size, quantity });
  }
  return items;
}

function buildInquirySnapshot(
  requestItems: RequestItem[],
  productMap: Map<string, ProductRowForInquiry>
): InquiryItem[] | string {
  type MergedItem = {
    productId: string;
    colorName: string;
    size: string;
    quantity: number;
  };

  const merged = new Map<string, MergedItem>();

  for (const requestItem of requestItems) {
    const row = productMap.get(requestItem.productId);
    if (!row || row.status !== "active") {
      return "One of the products in your bag is no longer available.";
    }
    const colors = (Array.isArray(row.colors) ? row.colors : []) as {
      name?: unknown;
      sizes?: { size?: unknown }[];
    }[];
    const color = colors.find((c) => c && c.name === requestItem.colorName);
    const sizes = Array.isArray(color?.sizes) ? color.sizes : [];
    let variant = sizes.find(
      (s) => s && typeof s.size === "string" && s.size === requestItem.size
    );
    if (!variant && requestItem.size === "" && sizes.length === 1) {
      variant = sizes[0];
    }
    if (!variant || typeof variant.size !== "string" || !variant.size) {
      return `${row.name} — ${requestItem.colorName}${
        requestItem.size ? ` / ${requestItem.size}` : ""
      } is no longer available.`;
    }
    const size = variant.size;
    const key = `${row.id}::${requestItem.colorName}::${size}`;
    const existing = merged.get(key);
    if (existing) {
      existing.quantity += requestItem.quantity;
    } else {
      merged.set(key, {
        productId: row.id,
        colorName: requestItem.colorName,
        size,
        quantity: requestItem.quantity,
      });
    }
  }

  const snapshot: InquiryItem[] = [];
  for (const entry of merged.values()) {
    const row = productMap.get(entry.productId)!;
    const stock = flattenStock(row.colors);
    const available = stock.get(`${entry.colorName}::${entry.size}`) ?? 0;
    if (entry.quantity > available) {
      return `Only ${available} unit${available === 1 ? "" : "s"} in stock for ${row.name} — ${entry.colorName} / ${entry.size}.`;
    }
    snapshot.push({
      productId: row.id,
      productName: row.name,
      colorName: entry.colorName,
      size: entry.size,
      quantity: entry.quantity,
      price: row.price,
    });
  }

  if (snapshot.length === 0) return "Your bag is empty.";
  return snapshot;
}

const app = new Hono<{ Bindings: Env }>();

app.post("/", async (c) => {
  const rl = await rateLimit(c.env, c.req.raw.headers, {
    key: "inquiry-create",
    limit: 20,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    if (rl.headers) {
      for (const [key, value] of Object.entries(rl.headers)) c.header(key, value);
    }
    return c.json({ error: "Too many requests. Please try again later." }, 429);
  }

  const access = await getCatalogAccess(
    c.env,
    c.req.header("authorization"),
    c.req.header("x-catalog-token")
  );
  if (!access || access.via !== "share") {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const body = await c.req.json<{ items?: unknown }>().catch(() => null);
  if (!body) return c.json({ error: "Invalid request body." }, 400);

  const requestItems = parseRequestItems(body.items);
  if (typeof requestItems === "string") return c.json({ error: requestItems }, 400);

  const db = getDb(c.env);
  const productIds = Array.from(new Set(requestItems.map((item) => item.productId)));
  const productRows = await db
    .select({
      id: schema.products.id,
      name: schema.products.name,
      price: schema.products.price,
      colors: schema.products.colors,
      status: schema.products.status,
    })
    .from(schema.products)
    .where(and(inArray(schema.products.id, productIds), isNull(schema.products.deletedAt)));
  const productMap = new Map(productRows.map((row) => [row.id, row]));

  const snapshot = buildInquirySnapshot(requestItems, productMap);
  if (typeof snapshot === "string") return c.json({ error: snapshot }, 400);

  const now = new Date();

  let inserted: { ref: string; expiresAt: Date } | undefined;
  for (let attempt = 0; attempt < 8 && !inserted; attempt++) {
    const ref = generateInquiryRef();
    const expiresAt = new Date(now.getTime() + INQUIRY_TTL_MS);
    const rows = await db
      .insert(schema.inquiries)
      .values({
        ref,
        items: snapshot,
        expiresAt,
      })
      .onConflictDoNothing({ target: schema.inquiries.ref })
      .returning({ ref: schema.inquiries.ref, expiresAt: schema.inquiries.expiresAt });
    inserted = rows[0];
  }
  if (!inserted) {
    return c.json({ error: "Couldn't create inquiry. Please try again." }, 500);
  }

  return c.json(
    {
      ref: inserted.ref,
      expiresAt: inserted.expiresAt.toISOString(),
    },
    201
  );
});

app.get("/:ref", async (c) => {
  if (!(await isAuthorized(c.env, c.req.header("authorization")))) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const ref = normalizeInquiryRef(c.req.param("ref"));
  if (!ref) return c.json({ error: "Inquiry not found or expired." }, 404);

  const db = getDb(c.env);
  const [row] = await db
    .select()
    .from(schema.inquiries)
    .where(and(eq(schema.inquiries.ref, ref), gt(schema.inquiries.expiresAt, new Date())))
    .limit(1);
  if (!row) return c.json({ error: "Inquiry not found or expired." }, 404);

  return c.json(formatInquiry(row));
});

export default app;
