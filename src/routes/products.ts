import { Hono } from "hono";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { getDb, schema } from "../lib/db.js";
import { getAuthUser, isAdminOrAbove } from "../lib/auth.js";
import { rateLimit } from "../lib/ratelimit.js";
import { getCatalogAccess } from "../lib/catalog.js";
import { cmsProductToRow, rowToCmsProduct } from "../lib/products.js";
import {
  applyStockChanges,
  buildProductLifecycleMovements,
  buildStockDiffMovements,
  flattenStock,
  mergePreservedStock,
  resolveChangedBy,
  toMovementValues,
  type StockChange,
} from "../lib/stock-movements.js";
import {
  buildProductActivityValues,
  resolveProductActivityActor,
} from "../lib/product-activities.js";
import type { Env } from "../env.js";

const MAX_PAGE_SIZE = 32;
const MAX_STOCK = 500_000;

function hasInvalidStock(colors: unknown): boolean {
  for (const stock of flattenStock(colors).values()) {
    if (!Number.isSafeInteger(stock) || stock < 0 || stock > MAX_STOCK) {
      return true;
    }
  }
  return false;
}

function priceAsNumber(column: AnyPgColumn) {
  return sql`nullif(
    regexp_replace(
      substring(${column} from '[0-9][0-9,]*[.][0-9]+|[0-9][0-9,]*'),
      ',',
      '',
      'g'
    ),
    ''
  )::numeric`;
}

const app = new Hono<{ Bindings: Env }>();

app.patch("/rename-category", async (c) => {
  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) return c.json({ error: "Unauthorized" }, 401);
  if (!isAdminOrAbove(authUser)) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json<{ oldSlug?: string; newSlug?: string }>();
  const oldSlug = body?.oldSlug?.trim();
  const newSlug = body?.newSlug?.trim();
  if (!oldSlug || !newSlug) return c.json({ error: "Missing category slugs" }, 400);
  if (oldSlug === newSlug) return c.json({ ok: true, updatedCount: 0 });

  const db = getDb(c.env);
  const beforeRows = await db
    .select()
    .from(schema.products)
    .where(eq(schema.products.type, oldSlug));
  const actor = beforeRows.length > 0
    ? await resolveProductActivityActor(c.env, authUser.id)
    : null;
  const activities = actor
    ? beforeRows
        .map((row) =>
          buildProductActivityValues({
            productId: row.id,
            productName: row.name,
            action: "updated",
            actor,
            before: row,
            after: { ...row, type: newSlug },
          })
        )
        .filter((activity) => activity !== null)
    : [];
  const updateQuery = db
    .update(schema.products)
    .set({ type: newSlug, updatedAt: new Date() })
    .where(eq(schema.products.type, oldSlug))
    .returning({ id: schema.products.id });

  if (activities.length > 0) {
    await db.batch([
      updateQuery,
      db.insert(schema.productActivities).values(activities),
    ]);
  } else {
    await updateQuery;
  }

  return c.json({ ok: true, updatedCount: beforeRows.length });
});

app.patch("/rename-sub-category", async (c) => {
  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) return c.json({ error: "Unauthorized" }, 401);
  if (!isAdminOrAbove(authUser)) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json<{
    type?: string;
    oldSlug?: string;
    newSlug?: string;
    newLabel?: string;
  }>();
  const type = body?.type?.trim();
  const oldSlug = body?.oldSlug?.trim();
  const newSlug = body?.newSlug?.trim();
  const newLabel = body?.newLabel?.trim();
  if (!type || !oldSlug || !newSlug || !newLabel) {
    return c.json({ error: "Missing sub-category values" }, 400);
  }

  const db = getDb(c.env);
  const beforeRows = await db
    .select()
    .from(schema.products)
    .where(and(eq(schema.products.type, type), eq(schema.products.category, oldSlug)));
  const actor = beforeRows.length > 0
    ? await resolveProductActivityActor(c.env, authUser.id)
    : null;
  const activities = actor
    ? beforeRows
        .map((row) =>
          buildProductActivityValues({
            productId: row.id,
            productName: row.name,
            action: "updated",
            actor,
            before: row,
            after: { ...row, category: newSlug, categoryLabel: newLabel },
          })
        )
        .filter((activity) => activity !== null)
    : [];
  const updateQuery = db
    .update(schema.products)
    .set({
      category: newSlug,
      categoryLabel: newLabel,
      updatedAt: new Date(),
    })
    .where(and(eq(schema.products.type, type), eq(schema.products.category, oldSlug)))
    .returning({ id: schema.products.id });

  if (activities.length > 0) {
    await db.batch([
      updateQuery,
      db.insert(schema.productActivities).values(activities),
    ]);
  } else {
    await updateQuery;
  }

  return c.json({ ok: true, updatedCount: beforeRows.length });
});

app.post("/reassign-category", async (c) => {
  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) return c.json({ error: "Unauthorized" }, 401);
  if (!isAdminOrAbove(authUser)) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json<{
    sourceType?: unknown;
    sourceCategory?: unknown;
    targetType?: unknown;
    targetCategory?: unknown;
    targetCategoryLabel?: unknown;
  }>().catch(() => null);
  const sourceType = typeof body?.sourceType === "string" ? body.sourceType.trim() : "";
  const hasSourceCategory = body?.sourceCategory !== undefined;
  const sourceCategory =
    typeof body?.sourceCategory === "string" ? body.sourceCategory.trim() : undefined;
  const targetType = typeof body?.targetType === "string" ? body.targetType.trim() : "";
  const targetCategory =
    typeof body?.targetCategory === "string" ? body.targetCategory.trim() : "";
  const targetCategoryLabel =
    typeof body?.targetCategoryLabel === "string" ? body.targetCategoryLabel.trim() : "";
  if (
    !sourceType ||
    !targetType ||
    !targetCategory ||
    !targetCategoryLabel ||
    sourceType.length > 128 ||
    targetType.length > 128 ||
    targetCategory.length > 128 ||
    targetCategoryLabel.length > 256 ||
    (hasSourceCategory && sourceCategory === undefined) ||
    (sourceCategory !== undefined && (!sourceCategory || sourceCategory.length > 128))
  ) {
    return c.json({ error: "Invalid category reassignment." }, 400);
  }

  const db = getDb(c.env);
  const filters = sourceCategory === undefined
    ? [eq(schema.products.type, sourceType)]
    : [eq(schema.products.type, sourceType), eq(schema.products.category, sourceCategory)];
  const beforeRows = await db
    .select()
    .from(schema.products)
    .where(and(...filters));
  const actor = beforeRows.length > 0
    ? await resolveProductActivityActor(c.env, authUser.id)
    : null;
  const activities = actor
    ? beforeRows
        .map((row) =>
          buildProductActivityValues({
            productId: row.id,
            productName: row.name,
            action: "updated",
            actor,
            before: row,
            after: {
              ...row,
              type: targetType,
              category: targetCategory,
              categoryLabel: targetCategoryLabel,
            },
          })
        )
        .filter((activity) => activity !== null)
    : [];
  const updateQuery = db
    .update(schema.products)
    .set({
      type: targetType,
      category: targetCategory,
      categoryLabel: targetCategoryLabel,
      updatedAt: new Date(),
    })
    .where(and(...filters))
    .returning({ id: schema.products.id });

  if (activities.length > 0) {
    await db.batch([
      updateQuery,
      db.insert(schema.productActivities).values(activities),
    ]);
  } else {
    await updateQuery;
  }

  return c.json({ ok: true, updatedCount: beforeRows.length });
});

app.get("/", async (c) => {
  const catalogToken = c.req.header("x-catalog-token");
  const isCatalogRequest = Boolean(catalogToken);
  if (!(await getCatalogAccess(c.env, c.req.header("authorization"), catalogToken))) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const db = getDb(c.env);

  const pagingParams = [
    "page", "limit", "search", "type", "category", "status", "availability",
    "ids", "stats", "brand", "color", "onSale", "stockFirst", "sort", "excludeId",
    "excludeCategory", "newWithinDays", "includeFacets",
  ];
  const paginated = pagingParams.some((k) => c.req.query(k) !== undefined);

  if (!paginated) {
    const rows = await db
      .select()
      .from(schema.products)
      .where(and(eq(schema.products.status, "active"), isNull(schema.products.deletedAt)))
      .orderBy(desc(schema.products.createdAt))
      .limit(500);
    return c.json(rows.map(rowToCmsProduct));
  }

  const page = Math.max(1, Math.floor(Number(c.req.query("page")) || 1));
  const limit = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Math.floor(Number(c.req.query("limit")) || MAX_PAGE_SIZE))
  );
  const search = typeof c.req.query("search") === "string" ? c.req.query("search")!.trim() : "";
  const type = typeof c.req.query("type") === "string" ? c.req.query("type")! : "";
  const category = typeof c.req.query("category") === "string" ? c.req.query("category")! : "";
  const status = typeof c.req.query("status") === "string" ? c.req.query("status")! : "";
  const availability = typeof c.req.query("availability") === "string" ? c.req.query("availability")! : "";
  const brand = typeof c.req.query("brand") === "string" ? c.req.query("brand")!.trim() : "";
  const color = typeof c.req.query("color") === "string" ? c.req.query("color")!.trim() : "";
  const onSale = c.req.query("onSale") === "1";
  const stockFirst = c.req.query("stockFirst") === "1";
  const sort = c.req.query("sort") ?? "newest";
  const excludeId = c.req.query("excludeId") ?? "";
  const excludeCategory = c.req.query("excludeCategory") ?? "";
  const newWithinDays = Math.min(365, Math.max(1, Number(c.req.query("newWithinDays")) || 30));

  const stockTotal = sql<number>`coalesce((
    select sum((s->>'stock')::int)
    from jsonb_array_elements(${schema.products.colors}) c,
        jsonb_array_elements(c->'sizes') s
  ), 0)`;
  const hasSoldOutColor = sql<boolean>`exists (
    select 1
    from jsonb_array_elements(coalesce(${schema.products.colors}, '[]'::jsonb)) sc
    where coalesce((
      select sum((ss->>'stock')::int)
      from jsonb_array_elements(coalesce(sc->'sizes', '[]'::jsonb)) ss
    ), 0) <= 0
  )`;
  const adminSoldOut = sql<boolean>`(${stockTotal} <= 0 or ${hasSoldOutColor})`;

  if (c.req.query("stats") === "1") {
    const [countResult, soldOutRows] = await Promise.all([
      db
        .select({
          total: sql<number>`count(*)::int`,
          active: sql<number>`(count(*) filter (where ${schema.products.status} = 'active'))::int`,
          draft: sql<number>`(count(*) filter (where ${schema.products.status} = 'draft'))::int`,
          soldOut: sql<number>`(count(*) filter (where ${adminSoldOut}))::int`,
          addedThisWeek: sql<number>`(count(*) filter (where ${schema.products.createdAt} > now() - interval '7 days'))::int`,
        })
        .from(schema.products)
        .where(isNull(schema.products.deletedAt)),
      db
        .select()
        .from(schema.products)
        .where(and(isNull(schema.products.deletedAt), adminSoldOut))
        .orderBy(desc(schema.products.createdAt)),
    ]);

    return c.json({
      ...(countResult[0] ?? { total: 0, active: 0, draft: 0, soldOut: 0, addedThisWeek: 0 }),
      soldOutProducts: soldOutRows.map(rowToCmsProduct),
    });
  }

  const isDeletedView = !isCatalogRequest && status === "deleted";
  if (isDeletedView) {
    const authUser = await getAuthUser(c.env, c.req.header("authorization"));
    if (!authUser) return c.json({ error: "Unauthorized" }, 401);
    if (!isAdminOrAbove(authUser)) return c.json({ error: "Forbidden" }, 403);
  }

  const conditions = [
    isDeletedView ? isNotNull(schema.products.deletedAt) : isNull(schema.products.deletedAt),
  ];
  if (isCatalogRequest) conditions.push(eq(schema.products.status, "active"));
  if (search) {
    const searchConditions = search.split(/\s+/).filter(Boolean).map((word) => {
      const term = `%${word.replace(/[%_]/g, "\\$&")}%`;
      return sql`(
        ${schema.products.name} ILIKE ${term} ESCAPE '\\'
        OR ${schema.products.brand} ILIKE ${term} ESCAPE '\\'
        OR ${schema.products.categoryLabel} ILIKE ${term} ESCAPE '\\'
        OR ${schema.products.type} ILIKE ${term} ESCAPE '\\'
        OR ${schema.products.id} ILIKE ${term} ESCAPE '\\'
        OR EXISTS (
          SELECT 1
          FROM jsonb_array_elements(coalesce(${schema.products.colors}, '[]'::jsonb)) AS color
          WHERE color->>'name' ILIKE ${term} ESCAPE '\\'
        )
      )`;
    });
    const allWordsMatch = and(...searchConditions);
    if (allWordsMatch) conditions.push(allWordsMatch);
  }
  if (type && type !== "all") conditions.push(eq(schema.products.type, type));
  if (category && category !== "all") conditions.push(eq(schema.products.category, category));
  if (!isDeletedView && status && status !== "all") conditions.push(eq(schema.products.status, status));
  if (availability === "available") conditions.push(sql`${stockTotal} > 0`);
  if (availability === "soldout") {
    conditions.push(isCatalogRequest ? sql`${stockTotal} <= 0` : adminSoldOut);
  }
  if (brand) conditions.push(eq(schema.products.brand, brand));
  if (color) {
    conditions.push(sql`EXISTS (
      SELECT 1
      FROM jsonb_array_elements(coalesce(${schema.products.colors}, '[]'::jsonb)) AS color
      WHERE color->>'name' = ${color}
    )`);
  }
  if (onSale) {
    const price = priceAsNumber(schema.products.price);
    const compareAtPrice = priceAsNumber(schema.products.compareAtPrice);
    conditions.push(sql`${compareAtPrice} > ${price}`);
  }
  if (excludeId) conditions.push(sql`${schema.products.id} <> ${excludeId}`);
  if (excludeCategory) conditions.push(sql`${schema.products.category} <> ${excludeCategory}`);
  if (isCatalogRequest && c.req.query("newWithinDays")) {
    conditions.push(
      sql`${schema.products.createdAt} >= ${new Date(Date.now() - newWithinDays * 24 * 60 * 60 * 1000).toISOString()}`
    );
  }
  const idsParam = c.req.query("ids");
  if (typeof idsParam === "string" && idsParam.trim()) {
    const ids = idsParam.split(",").map((s) => s.trim()).filter(Boolean);
    conditions.push(inArray(schema.products.id, ids.length > 0 ? ids : ["__none__"]));
  }

  const where = and(...conditions);

  const facetConditions = [
    isNull(schema.products.deletedAt),
    ...(isCatalogRequest ? [eq(schema.products.status, "active")] : []),
    ...(type && type !== "all" ? [eq(schema.products.type, type)] : []),
    ...(category && category !== "all" ? [eq(schema.products.category, category)] : []),
  ];
  const [countResult, rows, facetRows] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.products)
      .where(where),
    db
      .select()
      .from(schema.products)
      .where(where)
      .orderBy(
        ...(stockFirst && availability !== "soldout" ? [sql`${stockTotal} > 0 desc`] : []),
        ...(sort === "price-asc"
          ? [
              sql`${priceAsNumber(schema.products.price)} is null asc`,
              sql`${priceAsNumber(schema.products.price)} asc`,
            ]
          : sort === "price-desc"
            ? [
                sql`${priceAsNumber(schema.products.price)} is null asc`,
                sql`${priceAsNumber(schema.products.price)} desc`,
              ]
            : sort === "name-asc"
              ? [sql`${schema.products.name} asc`]
              : sort === "name-desc"
                ? [sql`${schema.products.name} desc`]
                : [desc(schema.products.createdAt)]),
        asc(schema.products.id)
      )
      .limit(limit)
      .offset((page - 1) * limit),
    isCatalogRequest && c.req.query("includeFacets") === "1"
      ? db
          .select({
            brand: schema.products.brand,
            colors: schema.products.colors,
            price: schema.products.price,
            compareAtPrice: schema.products.compareAtPrice,
          })
          .from(schema.products)
          .where(and(...facetConditions))
      : Promise.resolve([]),
  ]);
  const count = countResult[0]?.count ?? 0;
  const colorOptions = new Map<string, { name: string; hex: string; hexes?: string[] }>();
  for (const row of facetRows) {
    for (const color of (row.colors ?? []) as { name?: string; hex?: string; hexes?: string[] }[]) {
      if (color.name && !colorOptions.has(color.name)) {
        colorOptions.set(color.name, {
          name: color.name,
          hex: color.hex ?? "#e5e7eb",
          ...(color.hexes ? { hexes: color.hexes } : {}),
        });
      }
    }
  }
  const facets = {
    brands: Array.from(
      new Set(facetRows.map((row) => row.brand).filter((brand): brand is string => Boolean(brand)))
    ).sort(),
    colors: Array.from(colorOptions.values()).sort((a, b) => a.name.localeCompare(b.name)),
    hasSale: facetRows.some((row) => {
      const price = Number.parseFloat(String(row.price).replace(/[^0-9.]/g, ""));
      const compareAtPrice = Number.parseFloat(String(row.compareAtPrice ?? "").replace(/[^0-9.]/g, ""));
      return Number.isFinite(price) && Number.isFinite(compareAtPrice) && compareAtPrice > price;
    }),
  };

  return c.json({
    data: rows.map(rowToCmsProduct),
    facets,
    page,
    limit,
    totalItems: count,
    totalPages: Math.max(1, Math.ceil(count / limit)),
    hasNextPage: page * limit < count,
    hasPrevPage: page > 1,
  });
});

app.get("/category-counts", async (c) => {
  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) return c.json({ error: "Unauthorized" }, 401);

  const db = getDb(c.env);
  const rows = await db
    .select({
      type: schema.products.type,
      category: schema.products.category,
      count: sql<number>`count(*)::int`,
    })
    .from(schema.products)
    .where(isNull(schema.products.deletedAt))
    .groupBy(schema.products.type, schema.products.category);

  const byType: Record<string, number> = {};
  const bySubcategory: Record<string, Record<string, number>> = {};
  for (const row of rows) {
    const count = Number(row.count) || 0;
    byType[row.type] = (byType[row.type] ?? 0) + count;
    const sub = (bySubcategory[row.type] ??= {});
    sub[row.category] = (sub[row.category] ?? 0) + count;
  }

  return c.json({ byType, bySubcategory });
});

app.post("/", async (c) => {
  const rl = await rateLimit(c.env, c.req.raw.headers, {
    key: "products-create",
    limit: 10,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return c.json({ error: "Too many requests. Please try again later." }, 429);
  }

  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) return c.json({ error: "Unauthorized" }, 401);
  if (!isAdminOrAbove(authUser)) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json<{ id?: string; name?: string }>();
  if (!body?.id || !body?.name) return c.json({ error: "Invalid product body" }, 400);

  const db = getDb(c.env);
  const existing = await db
    .select({ id: schema.products.id })
    .from(schema.products)
    .where(eq(schema.products.id, body.id));
  if (existing.length > 0) return c.json({ error: "Product id already exists" }, 400);
  const row = cmsProductToRow(body as never);
  if (hasInvalidStock(row.colors)) {
    return c.json(
      {
        error: `Stock values must be whole numbers between 0 and ${MAX_STOCK.toLocaleString("en-US")}.`,
      },
      400
    );
  }
  const initialStock = flattenStock(row.colors);
  const actor = await resolveProductActivityActor(c.env, authUser.id);
  const activity = buildProductActivityValues({
    productId: row.id,
    productName: row.name,
    action: "created",
    actor,
  });
  if (!activity) throw new Error("Failed to build product creation activity");
  const movements = buildStockDiffMovements({
    productId: row.id,
    productName: row.name,
    before: new Map(),
    after: initialStock,
    kind: "create",
    reason: "Initial stock",
    changedBy: actor.name,
  });
  const insertProduct = db.insert(schema.products).values(row);
  const insertActivity = db.insert(schema.productActivities).values(activity);
  if (movements.length > 0) {
    await db.batch([
      insertProduct,
      insertActivity,
      db.insert(schema.stockMovements).values(toMovementValues(movements)),
    ]);
  } else {
    await db.batch([insertProduct, insertActivity]);
  }

  return c.json({ ok: true }, 201);
});

app.post("/:id/stock-adjustments", async (c) => {
  const id = c.req.param("id");
  if (!id) return c.json({ error: "Missing product id" }, 400);

  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) return c.json({ error: "Unauthorized" }, 401);
  if (!isAdminOrAbove(authUser)) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req
    .json<{ reason?: unknown; changes?: unknown }>()
    .catch(() => null);

  const reason =
    typeof body?.reason === "string" ? body.reason.trim().slice(0, 200) : "";
  if (!reason) {
    return c.json({ error: "A reason is required when stock changes." }, 400);
  }

  const rawChanges = Array.isArray(body?.changes) ? body.changes : [];
  if (rawChanges.length === 0) {
    return c.json({ error: "No stock changes were provided." }, 400);
  }
  if (rawChanges.length > 500) {
    return c.json({ error: "Too many stock changes in one request." }, 400);
  }

  const changes: StockChange[] = [];
  const seen = new Set<string>();
  for (const raw of rawChanges) {
    if (!raw || typeof raw !== "object") {
      return c.json({ error: "Invalid stock change." }, 400);
    }
    const value = raw as Record<string, unknown>;
    const colorName = typeof value.colorName === "string" ? value.colorName : "";
    const size = typeof value.size === "string" ? value.size : "";
    const newStock = Number(value.newStock);

    if (
      !colorName ||
      !size ||
      !Number.isSafeInteger(newStock) ||
      newStock < 0 ||
      newStock > MAX_STOCK
    ) {
      return c.json(
        {
          error: `Stock values must be whole numbers between 0 and ${MAX_STOCK.toLocaleString("en-US")}.`,
        },
        400
      );
    }

    const key = `${colorName}::${size}`;
    if (seen.has(key)) {
      return c.json(
        { error: `Duplicate stock change for ${colorName} / ${size}.` },
        400
      );
    }
    seen.add(key);
    changes.push({ colorName, size, newStock });
  }

  const db = getDb(c.env);
  const [row] = await db
    .select({ name: schema.products.name, colors: schema.products.colors })
    .from(schema.products)
    .where(and(eq(schema.products.id, id), isNull(schema.products.deletedAt)));
  if (!row) return c.json({ error: "Product not found" }, 404);

  const before = flattenStock(row.colors);
  for (const change of changes) {
    if (!before.has(`${change.colorName}::${change.size}`)) {
      return c.json(
        { error: `Unknown variant: ${change.colorName} / ${change.size}.` },
        400
      );
    }
  }

  const updatedColors = applyStockChanges(row.colors, changes);
  const after = flattenStock(updatedColors);
  const movements = buildStockDiffMovements({
    productId: id,
    productName: row.name,
    before,
    after,
    kind: "edit",
    reason,
    changedBy: await resolveChangedBy(c.env, authUser.id),
  });

  if (movements.length === 0) {
    return c.json({ error: "The new stock matches the current stock." }, 400);
  }

  const updateQuery = db
    .update(schema.products)
    .set({ colors: updatedColors, updatedAt: new Date() })
    .where(eq(schema.products.id, id));
  const insertQuery = db
    .insert(schema.stockMovements)
    .values(toMovementValues(movements));

  await db.batch([updateQuery, insertQuery]);

  const [updated] = await db
    .select()
    .from(schema.products)
    .where(eq(schema.products.id, id));

  return c.json({
    ok: true,
    changed: movements.length,
    product: updated ? rowToCmsProduct(updated) : null,
  });
});

app.post("/bulk-delete", async (c) => {
  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) return c.json({ error: "Unauthorized" }, 401);
  if (!isAdminOrAbove(authUser)) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json<{ ids?: unknown }>().catch(() => null);
  const rawIds = Array.isArray(body?.ids) ? body.ids : [];
  const ids = Array.from(
    new Set(rawIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0))
  );
  if (ids.length === 0) {
    return c.json({ error: "No product ids provided." }, 400);
  }
  if (ids.length > 200) {
    return c.json({ error: "Cannot delete more than 200 products at once." }, 400);
  }

  const db = getDb(c.env);
  const rows = await db
    .select({ id: schema.products.id, name: schema.products.name, colors: schema.products.colors })
    .from(schema.products)
    .where(and(inArray(schema.products.id, ids), isNull(schema.products.deletedAt)));

  if (rows.length === 0) {
    return c.json({ ok: true, deletedCount: 0, deletedIds: [] });
  }

  const changedBy = await resolveChangedBy(c.env, authUser.id);
  const actor = await resolveProductActivityActor(c.env, authUser.id);
  const movements = rows.flatMap((row) =>
    buildProductLifecycleMovements({
      productId: row.id,
      productName: row.name,
      colors: row.colors,
      kind: "delete",
      reason: "Bulk delete",
      changedBy,
    })
  );
  const activities = rows
    .map((row) =>
      buildProductActivityValues({
        productId: row.id,
        productName: row.name,
        action: "deleted",
        actor,
      })
    )
    .filter((activity) => activity !== null);

  const now = new Date();
  const targetIds = rows.map((r) => r.id);
  const updateQuery = db
    .update(schema.products)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(inArray(schema.products.id, targetIds), isNull(schema.products.deletedAt)));
  const insertQuery = db
    .insert(schema.stockMovements)
    .values(toMovementValues(movements));

  await db.batch([
    updateQuery,
    insertQuery,
    db.insert(schema.productActivities).values(activities),
  ]);

  return c.json({ ok: true, deletedCount: targetIds.length, deletedIds: targetIds });
});

app.post("/bulk-restore", async (c) => {
  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) return c.json({ error: "Unauthorized" }, 401);
  if (!isAdminOrAbove(authUser)) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json<{ ids?: unknown }>().catch(() => null);
  const rawIds = Array.isArray(body?.ids) ? body.ids : [];
  const ids = Array.from(
    new Set(rawIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0))
  );
  if (ids.length === 0) {
    return c.json({ error: "No product ids provided." }, 400);
  }
  if (ids.length > 200) {
    return c.json({ error: "Cannot restore more than 200 products at once." }, 400);
  }

  const db = getDb(c.env);
  const rows = await db
    .select({ id: schema.products.id, name: schema.products.name, colors: schema.products.colors })
    .from(schema.products)
    .where(and(inArray(schema.products.id, ids), isNotNull(schema.products.deletedAt)));

  if (rows.length === 0) {
    return c.json({ ok: true, restoredCount: 0, restoredIds: [] });
  }

  const changedBy = await resolveChangedBy(c.env, authUser.id);
  const actor = await resolveProductActivityActor(c.env, authUser.id);
  const movements = rows.flatMap((row) =>
    buildProductLifecycleMovements({
      productId: row.id,
      productName: row.name,
      colors: row.colors,
      kind: "restore",
      reason: "Bulk restore",
      changedBy,
    })
  );
  const activities = rows
    .map((row) =>
      buildProductActivityValues({
        productId: row.id,
        productName: row.name,
        action: "restored",
        actor,
      })
    )
    .filter((activity) => activity !== null);

  const now = new Date();
  const targetIds = rows.map((r) => r.id);
  const updateQuery = db
    .update(schema.products)
    .set({ deletedAt: null, updatedAt: now })
    .where(and(inArray(schema.products.id, targetIds), isNotNull(schema.products.deletedAt)));
  const insertQuery = db
    .insert(schema.stockMovements)
    .values(toMovementValues(movements));

  await db.batch([
    updateQuery,
    insertQuery,
    db.insert(schema.productActivities).values(activities),
  ]);

  return c.json({ ok: true, restoredCount: targetIds.length, restoredIds: targetIds });
});

// /api/products/:id
app.get("/:id", async (c) => {
  const id = c.req.param("id");
  if (!id) return c.json({ error: "Missing product id" }, 400);

  const catalogToken = c.req.header("x-catalog-token");
  const isCatalogRequest = Boolean(catalogToken);
  if (!(await getCatalogAccess(c.env, c.req.header("authorization"), catalogToken))) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const db = getDb(c.env);
  const [row] = await db
    .select()
    .from(schema.products)
    .where(
      and(
        eq(schema.products.id, id),
        isNull(schema.products.deletedAt),
        ...(isCatalogRequest ? [eq(schema.products.status, "active")] : [])
      )
    );
  if (!row) return c.json({ error: "Product not found" }, 404);
  return c.json(rowToCmsProduct(row));
});

app.put("/:id", async (c) => {
  const id = c.req.param("id");
  if (!id) return c.json({ error: "Missing product id" }, 400);

  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) return c.json({ error: "Unauthorized" }, 401);
  if (!isAdminOrAbove(authUser)) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json<{
    name?: string;
    itemCode?: string;
    stockReason?: string;
    colors?: unknown;
    sizes?: unknown;
  }>();
  if (!body?.name) return c.json({ error: "Invalid product body" }, 400);

  const db = getDb(c.env);
  const [oldRow] = await db
    .select({
      id: schema.products.id,
      name: schema.products.name,
      brand: schema.products.brand,
      itemCode: schema.products.itemCode,
      type: schema.products.type,
      category: schema.products.category,
      categoryLabel: schema.products.categoryLabel,
      price: schema.products.price,
      compareAtPrice: schema.products.compareAtPrice,
      colors: schema.products.colors,
      sizes: schema.products.sizes,
      status: schema.products.status,
      sections: schema.products.sections,
      sectionsOpen: schema.products.sectionsOpen,
      createdAt: schema.products.createdAt,
      updatedAt: schema.products.updatedAt,
      deletedAt: schema.products.deletedAt,
    })
    .from(schema.products)
    .where(and(eq(schema.products.id, id), isNull(schema.products.deletedAt)));
  if (!oldRow) return c.json({ error: "Product not found" }, 404);

  const values = cmsProductToRow(body as never);
  delete values.createdAt;
  if (body.itemCode === undefined) values.itemCode = oldRow.itemCode;

  const legacyReason =
    typeof body.stockReason === "string" && body.stockReason.trim()
      ? body.stockReason.trim().slice(0, 200)
      : null;

  let preservedBefore: Map<string, number> | null = null;
  if (body.colors === undefined) {
    values.colors = oldRow.colors;
  } else if (!legacyReason) {
    const merged = mergePreservedStock(values.colors, oldRow.colors);
    if (merged.removedInStock.length > 0) {
      return c.json(
        {
          error: `Cannot remove or rename ${merged.removedInStock.join(
            ", "
          )}. Adjust the stock to 0 first, then save the change.`,
        },
        400
      );
    }
    values.colors = merged.colors;
    preservedBefore = merged.preservedBefore;
    if (hasInvalidStock(values.colors)) {
      return c.json(
        {
          error: `Stock values must be whole numbers between 0 and ${MAX_STOCK.toLocaleString("en-US")}.`,
        },
        400
      );
    }
  }

  if (body.sizes === undefined && body.colors === undefined) {
    values.sizes = oldRow.sizes;
  }

  if (legacyReason && body.colors !== undefined && hasInvalidStock(values.colors)) {
    return c.json(
      {
        error: `Stock values must be whole numbers between 0 and ${MAX_STOCK.toLocaleString("en-US")}.`,
      },
      400
    );
  }

  const updatedAt = new Date();
  values.updatedAt = updatedAt;
  const activity = buildProductActivityValues({
    productId: id,
    productName: values.name ?? oldRow.name,
    action: "updated",
    actor: await resolveProductActivityActor(c.env, authUser.id),
    before: oldRow,
    after: { ...oldRow, ...values },
  });
  const stockReason = legacyReason ?? (body.colors !== undefined ? "Initial stock" : null);
  const movements = stockReason
    ? buildStockDiffMovements({
        productId: id,
        productName: values.name ?? oldRow.name,
        before: preservedBefore ?? flattenStock(oldRow.colors),
        after: flattenStock(values.colors ?? []),
        kind: "edit",
        reason: stockReason,
        changedBy: await resolveChangedBy(c.env, authUser.id),
      })
    : [];
  const updateQuery = db
    .update(schema.products)
    .set(values)
    .where(and(eq(schema.products.id, id), isNull(schema.products.deletedAt)))
    .returning({ id: schema.products.id });

  if (activity && movements.length > 0) {
    await db.batch([
      updateQuery,
      db.insert(schema.productActivities).values(activity),
      db.insert(schema.stockMovements).values(toMovementValues(movements)),
    ]);
  } else if (activity) {
    await db.batch([
      updateQuery,
      db.insert(schema.productActivities).values(activity),
    ]);
  } else if (movements.length > 0) {
    await db.batch([
      updateQuery,
      db.insert(schema.stockMovements).values(toMovementValues(movements)),
    ]);
  } else {
    await updateQuery;
  }

  return c.json({ ok: true });
});

app.patch("/:id", async (c) => {
  const id = c.req.param("id");
  if (!id) return c.json({ error: "Missing product id" }, 400);

  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) return c.json({ error: "Unauthorized" }, 401);
  if (!isAdminOrAbove(authUser)) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json<Record<string, unknown>>();

  if (body.colors !== undefined || body.sizes !== undefined) {
    return c.json(
      {
        error:
          "Stock and variant changes must be made through the product form or the stock adjustment endpoint.",
      },
      400
    );
  }

  const PATCHABLE: Record<string, (v: unknown) => unknown> = {
    name: (v) => String(v),
    itemCode: (v) => (v == null ? null : String(v).trim()),
    brand: (v) => (v == null ? null : String(v)),
    type: (v) => String(v),
    category: (v) => String(v),
    categoryLabel: (v) => String(v),
    price: (v) => String(v),
    compareAtPrice: (v) => (v == null ? null : String(v)),
    status: (v) => (v === "active" || v === "draft" ? v : undefined),
    sections: (v) =>
      Array.isArray(v) &&
      v.every(
        (section) =>
          section !== null &&
          typeof section === "object" &&
          typeof (section as { title?: unknown }).title === "string" &&
          typeof (section as { body?: unknown }).body === "string"
      )
        ? v
        : undefined,
    sectionsOpen: (v) => (typeof v === "boolean" ? v : undefined),
  };

  const values: Record<string, unknown> = { updatedAt: new Date() };
  let touched = false;
  for (const [key, transform] of Object.entries(PATCHABLE)) {
    if (body[key] !== undefined) {
      const result = transform(body[key]);
      if (result !== undefined) {
        values[key] = result;
        touched = true;
      }
    }
  }
  if (!touched) return c.json({ error: "Nothing to update" }, 400);

  const db = getDb(c.env);
  const [oldRow] = await db
    .select()
    .from(schema.products)
    .where(and(eq(schema.products.id, id), isNull(schema.products.deletedAt)));
  if (!oldRow) return c.json({ error: "Product not found" }, 404);

  const activity = buildProductActivityValues({
    productId: id,
    productName: typeof values.name === "string" ? values.name : oldRow.name,
    action: "updated",
    actor: await resolveProductActivityActor(c.env, authUser.id),
    before: oldRow,
    after: { ...oldRow, ...values },
  });
  const updateQuery = db
    .update(schema.products)
    .set(values)
    .where(and(eq(schema.products.id, id), isNull(schema.products.deletedAt)))
    .returning({ id: schema.products.id });

  if (activity) {
    await db.batch([
      updateQuery,
      db.insert(schema.productActivities).values(activity),
    ]);
  } else {
    await updateQuery;
  }

  return c.json({ ok: true });
});

app.post("/:id/restore", async (c) => {
  const id = c.req.param("id");
  if (!id) return c.json({ error: "Missing product id" }, 400);

  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) return c.json({ error: "Unauthorized" }, 401);
  if (!isAdminOrAbove(authUser)) return c.json({ error: "Forbidden" }, 403);

  const db = getDb(c.env);
  const [row] = await db
    .select({ id: schema.products.id, name: schema.products.name, colors: schema.products.colors })
    .from(schema.products)
    .where(and(eq(schema.products.id, id), isNotNull(schema.products.deletedAt)));
  if (!row) return c.json({ error: "Deleted product not found" }, 404);

  const changedBy = await resolveChangedBy(c.env, authUser.id);
  const actor = await resolveProductActivityActor(c.env, authUser.id);
  const movements = buildProductLifecycleMovements({
    productId: row.id,
    productName: row.name,
    colors: row.colors,
    kind: "restore",
    reason: "Restored product",
    changedBy,
  });
  const activity = buildProductActivityValues({
    productId: row.id,
    productName: row.name,
    action: "restored",
    actor,
  });
  if (!activity) throw new Error("Failed to build product restoration activity");

  const now = new Date();
  const updateQuery = db
    .update(schema.products)
    .set({ deletedAt: null, updatedAt: now })
    .where(and(eq(schema.products.id, id), isNotNull(schema.products.deletedAt)));
  const insertQuery = db
    .insert(schema.stockMovements)
    .values(toMovementValues(movements));

  await db.batch([
    updateQuery,
    insertQuery,
    db.insert(schema.productActivities).values(activity),
  ]);
  return c.json({ ok: true });
});

app.delete("/:id", async (c) => {
  const id = c.req.param("id");
  if (!id) return c.json({ error: "Missing product id" }, 400);

  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  if (!isAdminOrAbove(authUser)) return c.json({ error: "Forbidden" }, 403);

  const db = getDb(c.env);
  const [row] = await db
    .select({ id: schema.products.id, name: schema.products.name, colors: schema.products.colors })
    .from(schema.products)
    .where(and(eq(schema.products.id, id), isNull(schema.products.deletedAt)));
  if (!row) return c.json({ error: "Product not found" }, 404);

  const changedBy = await resolveChangedBy(c.env, authUser.id);
  const actor = await resolveProductActivityActor(c.env, authUser.id);
  const movements = buildProductLifecycleMovements({
    productId: row.id,
    productName: row.name,
    colors: row.colors,
    kind: "delete",
    reason: "Deleted product",
    changedBy,
  });
  const activity = buildProductActivityValues({
    productId: row.id,
    productName: row.name,
    action: "deleted",
    actor,
  });
  if (!activity) throw new Error("Failed to build product deletion activity");

  const now = new Date();
  const updateQuery = db
    .update(schema.products)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(schema.products.id, id), isNull(schema.products.deletedAt)));
  const insertQuery = db
    .insert(schema.stockMovements)
    .values(toMovementValues(movements));

  await db.batch([
    updateQuery,
    insertQuery,
    db.insert(schema.productActivities).values(activity),
  ]);
  return c.json({ ok: true });
});

export default app;
