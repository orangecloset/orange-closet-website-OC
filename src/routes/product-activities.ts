import { and, desc, eq, ilike, sql } from "drizzle-orm";
import { Hono } from "hono";
import { getDb, schema } from "../lib/db.js";
import { getAuthUser, isAdminOrAbove } from "../lib/auth.js";
import type { Env } from "../env.js";

const app = new Hono<{ Bindings: Env }>();

app.get("/", async (c) => {
  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  if (!isAdminOrAbove(authUser)) {
    return c.json({ error: "Forbidden" }, 403);
  }

  const page = Math.max(1, Math.floor(Number(c.req.query("page")) || 1));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(c.req.query("limit")) || 50)));
  const productId = c.req.query("productId")?.trim() ?? "";
  const search = c.req.query("search")?.trim() ?? "";
  const actor = c.req.query("actor")?.trim() ?? "";
  const action = c.req.query("action")?.trim() ?? "";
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
  if (productId) conditions.push(eq(schema.productActivities.productId, productId));
  if (search) {
    conditions.push(
      ilike(
        schema.productActivities.productName,
        `%${search.replace(/[%_]/g, "\\$&")}%`
      )
    );
  }
  if (actor) {
    conditions.push(
      ilike(schema.productActivities.actorName, `%${actor.replace(/[%_]/g, "\\$&")}%`)
    );
  }
  if (
    action === "created" ||
    action === "updated" ||
    action === "deleted" ||
    action === "restored"
  ) {
    conditions.push(eq(schema.productActivities.action, action));
  }
  if (fromDate) {
    conditions.push(
      sql`${schema.productActivities.createdAt} >= ${fromDate.toISOString()}`
    );
  }
  if (toDate) {
    conditions.push(
      sql`${schema.productActivities.createdAt} < ${toDate.toISOString()}`
    );
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const db = getDb(c.env);
  const [countResult, rows] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.productActivities)
      .where(where),
    db
      .select()
      .from(schema.productActivities)
      .where(where)
      .orderBy(desc(schema.productActivities.createdAt))
      .limit(limit)
      .offset((page - 1) * limit),
  ]);
  const totalItems = countResult[0]?.count ?? 0;

  return c.json({
    data: rows.map((row) => ({
      id: row.id,
      productId: row.productId,
      productName: row.productName,
      action: row.action,
      summary: row.summary,
      changes: row.changes,
      actorId: row.actorId,
      actorName: row.actorName,
      createdAt: row.createdAt.toISOString(),
    })),
    page,
    limit,
    totalItems,
    totalPages: Math.max(1, Math.ceil(totalItems / limit)),
    hasNextPage: page * limit < totalItems,
    hasPrevPage: page > 1,
  });
});

export default app;
