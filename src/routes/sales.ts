import { Hono } from "hono";
import { and, desc, eq, ilike, inArray, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "../lib/db.js";
import { getAuthUser, isAdminOrAbove } from "../lib/auth.js";
import { rateLimit } from "../lib/ratelimit.js";
import {
  applyStockChanges,
  flattenStock,
  insertMovements,
  resolveChangedBy,
  toMovementValues,
} from "../lib/stock-movements.js";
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
    status: (r.status ?? "completed") as "completed" | "returned" | "voided",
    returnedAt: r.returnedAt ? r.returnedAt.toISOString() : null,
    returnReason: r.returnReason,
    returnedBy: r.returnedBy,
    restocked: r.restocked ?? false,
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
  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const db = getDb(c.env);

  const fromRaw = c.req.query("from");
  const toRaw = c.req.query("to");
  const search = optionalText(c.req.query("search"));
  const soldBy = optionalText(c.req.query("soldBy"));
  const status = c.req.query("status");
  const fromDate = fromRaw ? new Date(fromRaw) : null;
  const toDate = toRaw ? new Date(toRaw) : null;
  if (
    (fromDate && Number.isNaN(fromDate.getTime())) ||
    (toDate && Number.isNaN(toDate.getTime()))
  ) {
    return c.json({ error: "Invalid date range" }, 400);
  }
  const conditions = [];
  if (authUser.role === "staff") {
    conditions.push(eq(schema.sales.soldByUserId, authUser.id));
  }
  if (search) {
    conditions.push(
      ilike(schema.sales.productName, `%${search.replace(/[%_]/g, "\\$&")}%`)
    );
  }
  if (soldBy) {
    conditions.push(
      ilike(schema.sales.soldBy, `%${soldBy.replace(/[%_]/g, "\\$&")}%`)
    );
  }
  if (status === "completed" || status === "returned" || status === "voided") {
    conditions.push(eq(schema.sales.status, status));
  }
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
  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  if (!isAdminOrAbove(authUser)) {
    return c.json({ error: "Forbidden" }, 403);
  }

  const from = new Date(c.req.query("from") ?? "");
  const to = new Date(c.req.query("to") ?? "");
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to.getTime() <= from.getTime()) {
    return c.json({ error: "Invalid date range" }, 400);
  }
  const maxRangeMs = 366 * 24 * 60 * 60 * 1000;
  if (to.getTime() - from.getTime() > maxRangeMs) {
    return c.json({ error: "Date range must be 366 days or less" }, 400);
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
      and(
        sql`coalesce(${schema.sales.soldAt}, ${schema.sales.createdAt}) >= ${from} and coalesce(${schema.sales.soldAt}, ${schema.sales.createdAt}) < ${to}`,
        sql`${schema.sales.status} = 'completed'`,
        ...(authUser.role === "staff" ? [eq(schema.sales.soldByUserId, authUser.id)] : [])
      )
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
  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const receiptNo = c.req.param("receiptNo");
  if (!receiptNo) return c.json({ error: "Missing receipt number" }, 400);
  const db = getDb(c.env);
  const where =
    authUser.role === "staff"
      ? and(eq(schema.sales.receiptNo, receiptNo), eq(schema.sales.soldByUserId, authUser.id))
      : eq(schema.sales.receiptNo, receiptNo);
  const [row] = await db
    .select()
    .from(schema.sales)
    .where(where)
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

  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) {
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
    .where(and(eq(schema.products.id, body.productId!), isNull(schema.products.deletedAt)));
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

  const changedBy =
    optionalText(body.soldBy) ?? (await resolveChangedBy(c.env, authUser.id));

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
      soldByUserId: authUser.id,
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

  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) {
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
    .where(and(inArray(schema.products.id, productIds), isNull(schema.products.deletedAt)));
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

  const fallbackChangedBy = await resolveChangedBy(c.env, authUser.id);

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
          soldByUserId: authUser.id,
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
  } catch (err) {
    console.error("[sales] bulk create failed", err);
    return c.json({ error: "Couldn't record the sales. Please try again." }, 500);
  }

  return c.json({ data: createdRows.map(toApiSale), count: createdRows.length }, 201);
});

app.post("/:id/return", async (c) => {
  const id = c.req.param("id");
  if (!id) return c.json({ error: "Missing sale id" }, 400);

  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  if (!isAdminOrAbove(authUser)) {
    return c.json({ error: "Forbidden" }, 403);
  }

  const body = await c.req
    .json<{ reason?: unknown; restock?: unknown }>()
    .catch(() => null);
  const restock = body?.restock !== false;
  const reason = optionalText(body?.reason, 300);

  const db = getDb(c.env);
  const [sale] = await db
    .select()
    .from(schema.sales)
    .where(eq(schema.sales.id, id))
    .limit(1);
  if (!sale) return c.json({ error: "Sale not found" }, 404);
  if ((sale.status ?? "completed") !== "completed") {
    return c.json({ error: "This sale has already been returned or voided." }, 400);
  }

  const changedBy = await resolveChangedBy(c.env, authUser.id);
  const now = new Date();
  const status = restock ? "returned" : "voided";

  let updatedProduct:
    | { id: string; colors: unknown; prevStock: number; newStock: number; productName: string }
    | null = null;

  if (restock) {
    if (!sale.productId) {
      return c.json({ error: "Product not found; record this as a void instead." }, 400);
    }
    const [product] = await db
      .select({
        id: schema.products.id,
        name: schema.products.name,
        colors: schema.products.colors,
      })
      .from(schema.products)
      .where(and(eq(schema.products.id, sale.productId), isNull(schema.products.deletedAt)))
      .limit(1);
    if (!product) {
      return c.json({ error: "Product not found; record this as a void instead." }, 400);
    }
    const before = flattenStock(product.colors);
    const key = `${sale.colorName}::${sale.size}`;
    if (!before.has(key)) {
      return c.json(
        { error: "This product variant no longer exists; record this as a void instead." },
        400
      );
    }
    const prevStock = before.get(key) ?? 0;
    const newStock = prevStock + sale.quantity;
    const colors = applyStockChanges(product.colors, [
      { colorName: sale.colorName, size: sale.size, newStock },
    ]);
    updatedProduct = {
      id: product.id,
      colors,
      prevStock,
      newStock,
      productName: product.name,
    };
  }

  const saleUpdate = db
    .update(schema.sales)
    .set({
      status,
      returnedAt: now,
      returnReason: reason,
      returnedBy: changedBy,
      restocked: restock,
    })
    .where(and(eq(schema.sales.id, id), eq(schema.sales.status, "completed")));

  if (restock && updatedProduct) {
    const productUpdate = db
      .update(schema.products)
      .set({ colors: updatedProduct.colors, updatedAt: now })
      .where(eq(schema.products.id, updatedProduct.id));
    const movementInsert = db.insert(schema.stockMovements).values(
      toMovementValues([
        {
          productId: updatedProduct.id,
          productName: updatedProduct.productName,
          colorName: sale.colorName,
          size: sale.size,
          prevStock: updatedProduct.prevStock,
          newStock: updatedProduct.newStock,
          kind: "return",
          reason: reason ?? "Returned to stock",
          changedBy,
          ref: sale.receiptNo || sale.id,
        },
      ])
    );
    await db.batch([saleUpdate, productUpdate, movementInsert]);
  } else {
    await db.batch([saleUpdate]);
  }

  const [updated] = await db
    .select()
    .from(schema.sales)
    .where(eq(schema.sales.id, id))
    .limit(1);
  if (!updated) return c.json({ error: "Sale not found" }, 404);
  return c.json(toApiSale(updated));
});

export default app;
