import { Hono } from "hono";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "../lib/db.js";
import { getAuthUser, isAuthorized } from "../lib/auth.js";
import { rateLimit } from "../lib/ratelimit.js";
import { normalizeInquiryRef } from "../lib/inquiries.js";
import { flattenStock, insertMovements, resolveChangedBy } from "../lib/stock-movements.js";
import type { MovementInput } from "../lib/stock-movements.js";
import type { Env } from "../env.js";

type SaleRow = typeof schema.sales.$inferSelect;

function toApiSale(r: SaleRow) {
  return {
    id: r.id,
    receiptNo: r.receiptNo ?? "",
    productId: r.productId,
    productName: r.productName,
    productImage: r.productImage,
    productSections: (r.productSections ?? null) as { title: string; body: string }[] | null,
    colorName: r.colorName,
    size: r.size,
    quantity: r.quantity,
    price: r.price,
    soldAt: (r.soldAt ?? r.createdAt).toISOString(),
    soldBy: r.soldBy,
    paymentMethod: r.paymentMethod,
    customerName: r.customerName,
    customerPhone: r.customerPhone,
    customerEmail: r.customerEmail,
    itemCode: r.itemCode,
    createdAt: r.createdAt.toISOString(),
  };
}

function optionalText(value: unknown, max = 200): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

const app = new Hono<{ Bindings: Env }>();

app.get("/", async (c) => {
  if (!(await isAuthorized(c.env, c.req.header("authorization")))) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const db = getDb(c.env);

  const fromRaw = c.req.query("from");
  const toRaw = c.req.query("to");
  const fromDate = fromRaw ? new Date(fromRaw) : null;
  const toDate = toRaw ? new Date(toRaw) : null;
  if (
    (fromDate && Number.isNaN(fromDate.getTime())) ||
    (toDate && Number.isNaN(toDate.getTime()))
  ) {
    return c.json({ error: "Invalid date range" }, 400);
  }
  const conditions = [];
  if (fromDate) {
    conditions.push(
      sql`coalesce(${schema.sales.soldAt}, ${schema.sales.createdAt}) >= ${fromDate.toISOString()}`
    );
  }
  if (toDate) {
    conditions.push(
      sql`coalesce(${schema.sales.soldAt}, ${schema.sales.createdAt}) < ${toDate.toISOString()}`
    );
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const pageParam = c.req.query("page");
  if (pageParam === undefined) {
    const limit = Math.min(200, Math.max(1, Number(c.req.query("limit")) || 50));
    const rows = await db
      .select()
      .from(schema.sales)
      .where(where)
      .orderBy(desc(schema.sales.createdAt))
      .limit(limit);
    return c.json(rows.map(toApiSale));
  }

  const page = Math.max(1, Math.floor(Number(pageParam) || 1));
  const limit = Math.min(100, Math.max(1, Number(c.req.query("limit")) || 50));
  const [countResult, rows] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.sales)
      .where(where),
    db
      .select()
      .from(schema.sales)
      .where(where)
      .orderBy(desc(schema.sales.createdAt))
      .limit(limit)
      .offset((page - 1) * limit),
  ]);
  const count = countResult[0]?.count ?? 0;

  return c.json({
    data: rows.map(toApiSale),
    page,
    limit,
    totalItems: count,
    totalPages: Math.max(1, Math.ceil(count / limit)),
    hasNextPage: page * limit < count,
    hasPrevPage: page > 1,
  });
});

app.get("/stats", async (c) => {
  if (!(await isAuthorized(c.env, c.req.header("authorization")))) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const from = new Date(c.req.query("from") ?? "");
  const to = new Date(c.req.query("to") ?? "");
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to.getTime() <= from.getTime()) {
    return c.json({ error: "Invalid date range" }, 400);
  }
  const maxRangeMs = 92 * 24 * 60 * 60 * 1000;
  if (to.getTime() - from.getTime() > maxRangeMs) {
    return c.json({ error: "Date range must be 90 days or less" }, 400);
  }

  const requestedTz = (c.req.query("tz") ?? "").trim();
  let tz = "UTC";
  if (requestedTz) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: requestedTz });
      tz = requestedTz;
    } catch {
      tz = "UTC";
    }
  }

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const dayKey = (date: Date) => {
    const parts = formatter.formatToParts(date);
    const value = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
    return `${value("year")}-${value("month")}-${value("day")}`;
  };

  const db = getDb(c.env);
  const rows = await db
    .select({
      price: schema.sales.price,
      quantity: schema.sales.quantity,
      soldAt: schema.sales.soldAt,
      createdAt: schema.sales.createdAt,
    })
    .from(schema.sales)
    .where(
      sql`coalesce(${schema.sales.soldAt}, ${schema.sales.createdAt}) >= ${from} and coalesce(${schema.sales.soldAt}, ${schema.sales.createdAt}) < ${to}`
    );

  const buckets = new Map<string, { date: string; revenue: number; units: number; count: number }>();
  for (const row of rows) {
    const key = dayKey(row.soldAt ?? row.createdAt);
    const bucket = buckets.get(key) ?? { date: key, revenue: 0, units: 0, count: 0 };
    const parsed = Number(String(row.price).replace(/[^0-9.]/g, ""));
    const lineRevenue = (Number.isFinite(parsed) ? parsed : 0) * row.quantity;
    bucket.revenue += lineRevenue;
    bucket.units += row.quantity;
    bucket.count += 1;
    buckets.set(key, bucket);
  }

  const start = dayKey(from).split("-").map(Number);
  const end = dayKey(new Date(to.getTime() - 1)).split("-").map(Number);
  const startUtc = Date.UTC(start[0], start[1] - 1, start[2]);
  const endUtc = Date.UTC(end[0], end[1] - 1, end[2]);
  const days: Array<{ date: string; revenue: number; units: number; count: number }> = [];
  for (let t = startUtc; t <= endUtc; t += 24 * 60 * 60 * 1000) {
    const d = new Date(t);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    const bucket = buckets.get(key);
    days.push(
      bucket
        ? { ...bucket, revenue: Math.round(bucket.revenue * 100) / 100 }
        : { date: key, revenue: 0, units: 0, count: 0 }
    );
  }

  return c.json({
    days,
    totals: {
      revenue: Math.round(days.reduce((sum, d) => sum + d.revenue, 0) * 100) / 100,
      units: days.reduce((sum, d) => sum + d.units, 0),
      count: days.reduce((sum, d) => sum + d.count, 0),
    },
  });
});

app.get("/by-receipt/:receiptNo", async (c) => {
  if (!(await isAuthorized(c.env, c.req.header("authorization")))) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const receiptNo = c.req.param("receiptNo");
  if (!receiptNo) return c.json({ error: "Missing receipt number" }, 400);
  const db = getDb(c.env);
  const [row] = await db
    .select()
    .from(schema.sales)
    .where(eq(schema.sales.receiptNo, receiptNo))
    .limit(1);
  if (!row) return c.json({ error: "Sale not found" }, 404);
  return c.json(toApiSale(row));
});

app.post("/", async (c) => {
  const rl = await rateLimit(c.env, c.req.raw.headers, {
    key: "sales-create",
    limit: 10,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return c.json({ error: "Too many requests. Please try again later." }, 429);
  }

  if (!(await isAuthorized(c.env, c.req.header("authorization")))) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const body = await c.req.json<{
    id?: string;
    productId?: string;
    productName?: string;
    productImage?: string;
    colorName?: string;
    size?: string;
    quantity?: number;
    price?: string;
    soldAt?: string;
    soldBy?: string;
    paymentMethod?: string;
    customerName?: string;
    customerPhone?: string;
    customerEmail?: string;
    itemCode?: string;
  }>();

  if (
    !body?.id ||
    !body?.productId ||
    !body?.productName ||
    !body?.colorName ||
    !body?.size ||
    !body?.quantity ||
    !body?.price
  ) {
    return c.json({ error: "Missing sale fields" }, 400);
  }

  if (!Number.isInteger(body.quantity) || body.quantity < 1) {
    return c.json({ error: "Quantity must be a positive integer" }, 400);
  }

  let soldAt: Date | null = null;
  if (body.soldAt !== undefined && body.soldAt !== null && body.soldAt !== "") {
    soldAt = new Date(body.soldAt);
    if (Number.isNaN(soldAt.getTime())) return c.json({ error: "Invalid soldAt date" }, 400);
  }

  const db = getDb(c.env);

  const [productRow] = await db
    .select({
      name: schema.products.name,
      colors: schema.products.colors,
      sections: schema.products.sections,
    })
    .from(schema.products)
    .where(eq(schema.products.id, body.productId!));
  if (!productRow) {
    return c.json({ error: "Product not found" }, 404);
  }

  const beforeStock = flattenStock(productRow.colors);
  const key = `${body.colorName}::${body.size}`;
  const prevStock = beforeStock.get(key) ?? 0;

  if (body.quantity > prevStock) {
    return c.json(
      {
        error: `Only ${prevStock} unit${prevStock === 1 ? "" : "s"} in stock for ${body.colorName} / ${body.size}.`,
      },
      400
    );
  }

  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  const changedBy =
    optionalText(body.soldBy) ?? (await resolveChangedBy(c.env, authUser?.id ?? null));

  const [row] = await db
    .insert(schema.sales)
    .values({
      id: body.id!,
      receiptNo: sql`'RCPT-' || lpad(((select coalesce(max(nullif(regexp_replace(receipt_no, '[^0-9]', '', 'g'), '')::int), 0) from ${schema.sales}) + 1)::text, 4, '0')`,
      productId: body.productId!,
      productName: body.productName!,
      productImage: optionalText(body.productImage, 2048),
      productSections: (productRow?.sections ?? []) as { title: string; body: string }[],
      colorName: body.colorName!,
      size: body.size!,
      quantity: body.quantity!,
      price: body.price!,
      soldAt,
      soldBy: optionalText(body.soldBy),
      paymentMethod: optionalText(body.paymentMethod),
      customerName: optionalText(body.customerName),
      customerPhone: optionalText(body.customerPhone),
      customerEmail: optionalText(body.customerEmail),
      itemCode: optionalText(body.itemCode),
    })
    .returning();

  await db.execute(sql`
    update ${schema.products} set
      colors = (
        select coalesce(jsonb_agg(
          case when c->>'name' = ${body.colorName} then
            jsonb_set(c, '{sizes}', (
              select coalesce(jsonb_agg(
                case when s->>'size' = ${body.size} then
                  jsonb_set(s, '{stock}', to_jsonb(greatest(0, (s->>'stock')::int - ${body.quantity})))
                else s end
                order by sord
              ), '[]'::jsonb)
              from jsonb_array_elements(c->'sizes') with ordinality as st(s, sord)
            ))
          else c end
          order by cord
        ), '[]'::jsonb)
        from jsonb_array_elements(${schema.products.colors}) with ordinality as ct(c, cord)
      ),
      updated_at = now()
    where id = ${body.productId}
  `);

  const newStock = Math.max(0, prevStock - body.quantity);
  await insertMovements(c.env, [
    {
      productId: body.productId!,
      productName: body.productName!,
      colorName: body.colorName!,
      size: body.size!,
      prevStock,
      newStock,
      kind: "sale",
      reason: null,
      changedBy,
      ref: row.receiptNo || null,
    },
  ]);

  return c.json(toApiSale(row), 201);
});

app.post("/bulk", async (c) => {
  const rl = await rateLimit(c.env, c.req.raw.headers, {
    key: "sales-bulk-create",
    limit: 20,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return c.json({ error: "Too many requests. Please try again later." }, 429);
  }

  if (!(await isAuthorized(c.env, c.req.header("authorization")))) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const body = await c.req.json<{
    items?: Array<{
      id?: string;
      productId?: string;
      productName?: string;
      productImage?: string;
      colorName?: string;
      size?: string;
      quantity?: number;
      price?: string;
      soldAt?: string;
      soldBy?: string;
      paymentMethod?: string;
      customerName?: string;
      customerPhone?: string;
      customerEmail?: string;
      itemCode?: string;
    }>;
    inquiryRef?: string;
  }>();

  const items = body?.items;
  if (!Array.isArray(items) || items.length === 0) {
    return c.json({ error: "Missing sale items" }, 400);
  }
  if (items.length > 50) {
    return c.json({ error: "Too many items in one batch (max 50)." }, 400);
  }

  const seenIds = new Set<string>();
  for (const item of items) {
    if (
      !item?.id ||
      !item?.productId ||
      !item?.productName ||
      !item?.colorName ||
      !item?.size ||
      !item?.quantity ||
      !item?.price
    ) {
      return c.json({ error: "Missing sale fields" }, 400);
    }
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      return c.json({ error: "Quantity must be a positive integer" }, 400);
    }
    if (seenIds.has(item.id)) {
      return c.json({ error: "Duplicate sale id in batch" }, 400);
    }
    seenIds.add(item.id);
    if (item.soldAt !== undefined && item.soldAt !== null && item.soldAt !== "") {
      if (Number.isNaN(new Date(item.soldAt).getTime())) {
        return c.json({ error: "Invalid soldAt date" }, 400);
      }
    }
  }

  const db = getDb(c.env);
  const productIds = Array.from(new Set(items.map((item) => item.productId!)));
  const productRows = await db
    .select({
      id: schema.products.id,
      name: schema.products.name,
      colors: schema.products.colors,
      sections: schema.products.sections,
    })
    .from(schema.products)
    .where(inArray(schema.products.id, productIds));
  const productMap = new Map(productRows.map((row) => [row.id, row]));

  const stockByProduct = new Map<string, Map<string, number>>();
  const requestedByVariant = new Map<string, number>();
  for (const item of items) {
    const productRow = productMap.get(item.productId!);
    if (!productRow) {
      return c.json({ error: `Product not found: ${item.productName}` }, 404);
    }
    let stock = stockByProduct.get(productRow.id);
    if (!stock) {
      stock = flattenStock(productRow.colors);
      stockByProduct.set(productRow.id, stock);
    }
    const variantKey = `${item.colorName}::${item.size}`;
    const available = stock.get(variantKey) ?? 0;
    const requestKey = `${productRow.id}::${variantKey}`;
    const totalRequested = (requestedByVariant.get(requestKey) ?? 0) + item.quantity!;
    requestedByVariant.set(requestKey, totalRequested);
    if (totalRequested > available) {
      return c.json(
        {
          error: `Only ${available} unit${available === 1 ? "" : "s"} in stock for ${item.colorName} / ${item.size}.`,
        },
        400
      );
    }
  }

  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  const fallbackChangedBy = await resolveChangedBy(c.env, authUser?.id ?? null);

  const rawInquiryRef = body.inquiryRef;
  let inquiryRef: string | null = null;
  if (rawInquiryRef !== undefined && rawInquiryRef !== null && rawInquiryRef !== "") {
    inquiryRef = normalizeInquiryRef(rawInquiryRef);
    if (!inquiryRef) {
      return c.json({ error: "Invalid inquiry reference" }, 400);
    }
  }

  const claimedAt = new Date();
  if (inquiryRef) {
    const claimed = await db
      .update(schema.inquiries)
      .set({
        status: "handled",
        handledAt: claimedAt,
        handledBy: fallbackChangedBy,
        handledByUserId: authUser?.id ?? null,
        receiptNo: null,
      })
      .where(
        and(
          eq(schema.inquiries.ref, inquiryRef),
          eq(schema.inquiries.status, "open"),
          gt(schema.inquiries.expiresAt, claimedAt)
        )
      )
      .returning({ ref: schema.inquiries.ref });
    if (claimed.length === 0) {
      const [existingInquiry] = await db
        .select()
        .from(schema.inquiries)
        .where(eq(schema.inquiries.ref, inquiryRef))
        .limit(1);
      if (!existingInquiry) return c.json({ error: "Inquiry not found" }, 404);
      if (existingInquiry.status === "handled") {
        const receipt = existingInquiry.receiptNo
          ? ` (receipt ${existingInquiry.receiptNo})`
          : "";
        return c.json(
          { error: `Inquiry ${inquiryRef} was already handled${receipt}.` },
          409
        );
      }
      return c.json({ error: `Inquiry ${inquiryRef} has expired.` }, 410);
    }
  }

  const runningStock = new Map<string, Map<string, number>>();
  for (const [productId, stock] of stockByProduct) {
    runningStock.set(productId, new Map(stock));
  }

  const createdRows: SaleRow[] = [];
  const movements: MovementInput[] = [];

  try {
    for (const item of items) {
      let soldAt: Date | null = null;
      if (item.soldAt !== undefined && item.soldAt !== null && item.soldAt !== "") {
        soldAt = new Date(item.soldAt);
      }

      const productRow = productMap.get(item.productId!)!;
      const stock = runningStock.get(item.productId!)!;
      const variantKey = `${item.colorName}::${item.size}`;
      const prevStock = stock.get(variantKey) ?? 0;

      const [row] = await db
        .insert(schema.sales)
        .values({
          id: item.id!,
          receiptNo: sql`'RCPT-' || lpad(((select coalesce(max(nullif(regexp_replace(receipt_no, '[^0-9]', '', 'g'), '')::int), 0) from ${schema.sales}) + 1)::text, 4, '0')`,
          productId: item.productId!,
          productName: item.productName!,
          productImage: optionalText(item.productImage, 2048),
          productSections: (productRow.sections ?? []) as { title: string; body: string }[],
          colorName: item.colorName!,
          size: item.size!,
          quantity: item.quantity!,
          price: item.price!,
          soldAt,
          soldBy: optionalText(item.soldBy),
          paymentMethod: optionalText(item.paymentMethod),
          customerName: optionalText(item.customerName),
          customerPhone: optionalText(item.customerPhone),
          customerEmail: optionalText(item.customerEmail),
          itemCode: optionalText(item.itemCode),
        })
        .returning();

      await db.execute(sql`
        update ${schema.products} set
          colors = (
            select coalesce(jsonb_agg(
              case when c->>'name' = ${item.colorName} then
                jsonb_set(c, '{sizes}', (
                  select coalesce(jsonb_agg(
                    case when s->>'size' = ${item.size} then
                      jsonb_set(s, '{stock}', to_jsonb(greatest(0, (s->>'stock')::int - ${item.quantity})))
                    else s end
                    order by sord
                  ), '[]'::jsonb)
                  from jsonb_array_elements(c->'sizes') with ordinality as st(s, sord)
                ))
              else c end
              order by cord
            ), '[]'::jsonb)
            from jsonb_array_elements(${schema.products.colors}) with ordinality as ct(c, cord)
          ),
          updated_at = now()
        where id = ${item.productId}
      `);

      const newStock = Math.max(0, prevStock - item.quantity!);
      stock.set(variantKey, newStock);
      createdRows.push(row);
      movements.push({
        productId: item.productId!,
        productName: item.productName!,
        colorName: item.colorName!,
        size: item.size!,
        prevStock,
        newStock,
        kind: "sale",
        reason: null,
        changedBy: optionalText(item.soldBy) ?? fallbackChangedBy,
        ref: row.receiptNo || null,
      });
    }

    await insertMovements(c.env, movements);

    if (inquiryRef) {
      const receiptNos = createdRows
        .map((row) => row.receiptNo)
        .filter((value): value is string => Boolean(value));
      await db
        .update(schema.inquiries)
        .set({ receiptNo: receiptNos.join(", ") || null })
        .where(eq(schema.inquiries.ref, inquiryRef));
    }
  } catch (err) {
    console.error("[sales] bulk create failed", err);
    if (inquiryRef) {
      try {
        await db
          .update(schema.inquiries)
          .set({
            status: "open",
            handledAt: null,
            handledBy: null,
            handledByUserId: null,
            receiptNo: null,
          })
          .where(
            and(
              eq(schema.inquiries.ref, inquiryRef),
              eq(schema.inquiries.status, "handled"),
              eq(schema.inquiries.handledAt, claimedAt)
            )
          );
      } catch (revertErr) {
        console.error("[sales] failed to revert inquiry claim", revertErr);
      }
    }
    return c.json({ error: "Couldn't record the sales. Please try again." }, 500);
  }

  return c.json({ data: createdRows.map(toApiSale), count: createdRows.length }, 201);
});

export default app;
