import { Hono } from "hono";
import { and, desc, eq, ilike, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "../lib/db.js";
import { getAuthUser, isAdminOrAbove } from "../lib/auth.js";
import type { Env } from "../env.js";

const app = new Hono<{ Bindings: Env }>();

function toApiMovement(r: typeof schema.stockMovements.$inferSelect) {
  return {
    id: r.id,
    productId: r.productId ?? "",
    productName: r.productName,
    colorName: r.colorName,
    size: r.size,
    prevStock: r.prevStock,
    newStock: r.newStock,
    kind: r.kind,
    reason: r.reason,
    changedBy: r.changedBy,
    ref: r.ref,
    createdAt: r.createdAt.toISOString(),
  };
}

app.get("/", async (c) => {
  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  if (!isAdminOrAbove(authUser)) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const db = getDb(c.env);

  const page = Math.max(1, Math.floor(Number(c.req.query("page")) || 1));
  const limit = Math.min(100, Math.max(1, Number(c.req.query("limit")) || 50));
  const search = typeof c.req.query("search") === "string" ? c.req.query("search")!.trim() : "";
  const changedBy =
    typeof c.req.query("changedBy") === "string" ? c.req.query("changedBy")!.trim() : "";
  const kind = typeof c.req.query("kind") === "string" ? c.req.query("kind")!.trim() : "";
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
  if (search) {
    conditions.push(
      ilike(schema.stockMovements.productName, `%${search.replace(/[%_]/g, "\\$&")}%`)
    );
  }
  if (changedBy) {
    conditions.push(
      ilike(schema.stockMovements.changedBy, `%${changedBy.replace(/[%_]/g, "\\$&")}%`)
    );
  }
  if (
    kind === "sale" ||
    kind === "edit" ||
    kind === "create" ||
    kind === "return" ||
    kind === "delete" ||
    kind === "restore"
  ) {
    conditions.push(eq(schema.stockMovements.kind, kind));
  }
  if (fromDate) {
    conditions.push(sql`${schema.stockMovements.createdAt} >= ${fromDate.toISOString()}`);
  }
  if (toDate) {
    conditions.push(sql`${schema.stockMovements.createdAt} < ${toDate.toISOString()}`);
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [countResult, rows] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.stockMovements)
      .where(where),
    db
      .select()
      .from(schema.stockMovements)
      .where(where)
      .orderBy(desc(schema.stockMovements.createdAt))
      .limit(limit)
      .offset((page - 1) * limit),
  ]);
  const count = countResult[0]?.count ?? 0;

  return c.json({
    data: rows.map(toApiMovement),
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
  const db = getDb(c.env);

  const stockTotal = sql<number>`coalesce((
    select sum((s->>'stock')::int)
    from jsonb_array_elements(${schema.products.colors}) c,
        jsonb_array_elements(c->'sizes') s
  ), 0)`;

  const [row] = await db
    .select({
      totalUnits: sql<number>`coalesce(sum(${stockTotal}), 0)::int`,
      productsWithStock: sql<number>`(count(*) filter (where ${stockTotal} > 0))::int`,
      soldOut: sql<number>`(count(*) filter (where ${stockTotal} <= 0))::int`,
    })
    .from(schema.products)
    .where(isNull(schema.products.deletedAt));

  const productRows = await db
    .select({ price: schema.products.price, stock: stockTotal })
    .from(schema.products)
    .where(isNull(schema.products.deletedAt));

  let totalValue = 0;
  for (const p of productRows) {
    const price = Number(String(p.price).replace(/[^0-9.]/g, ""));
    if (Number.isFinite(price) && price > 0) totalValue += price * (Number(p.stock) || 0);
  }

  return c.json({
    totalUnits: row?.totalUnits ?? 0,
    productsWithStock: row?.productsWithStock ?? 0,
    soldOut: row?.soldOut ?? 0,
    totalValue,
  });
});

export default app;
