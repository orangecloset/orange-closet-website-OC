import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const products = pgTable(
  "products",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    brand: text("brand"),
    itemCode: text("item_code"),
    type: text("type").notNull(),
    category: text("category").notNull(),
    categoryLabel: text("category_label").notNull(),
    price: text("price").notNull(),
    compareAtPrice: text("compare_at_price"),
    colors: jsonb("colors").notNull().default([]),
    sizes: jsonb("sizes").notNull().default([]),
    status: text("status").notNull().default("active"),
    sections: jsonb("sections").notNull().default([]),
    sectionsOpen: boolean("sections_open").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("products_status_idx").on(table.status),
    index("products_type_idx").on(table.type),
    index("products_created_at_idx").on(table.createdAt),
    index("products_name_idx").on(table.name),
    index("products_deleted_at_idx").on(table.deletedAt),
  ]
);

export const sales = pgTable(
  "sales",
  {
    id: text("id").primaryKey(),
    receiptNo: text("receipt_no").notNull().default(""),
    productId: text("product_id"),
    productName: text("product_name").notNull(),
    productImage: text("product_image"),
    productSections: jsonb("product_sections"),
    colorName: text("color_name").notNull(),
    size: text("size").notNull(),
    quantity: integer("quantity").notNull(),
    price: text("price").notNull(),
    soldAt: timestamp("sold_at", { withTimezone: true }),
    soldBy: text("sold_by"),
    soldByUserId: text("sold_by_user_id"),
    paymentMethod: text("payment_method"),
    customerName: text("customer_name"),
    customerPhone: text("customer_phone"),
    customerEmail: text("customer_email"),
    itemCode: text("item_code"),
    status: text("status").notNull().default("completed"),
    returnedAt: timestamp("returned_at", { withTimezone: true }),
    returnReason: text("return_reason"),
    returnedBy: text("returned_by"),
    restocked: boolean("restocked").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("sales_created_at_idx").on(table.createdAt)]
);

export const stockMovements = pgTable(
  "stock_movements",
  {
    id: text("id").primaryKey(),
    productId: text("product_id"),
    productName: text("product_name").notNull(),
    colorName: text("color_name").notNull(),
    size: text("size").notNull(),
    prevStock: integer("prev_stock").notNull(),
    newStock: integer("new_stock").notNull(),
    kind: text("kind").notNull().default("edit"),
    reason: text("reason"),
    changedBy: text("changed_by"),
    ref: text("ref"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("stock_movements_product_id_idx").on(table.productId),
    index("stock_movements_created_at_idx").on(table.createdAt),
  ]
);

export const productActivities = pgTable(
  "product_activities",
  {
    id: text("id").primaryKey(),
    productId: text("product_id").notNull(),
    productName: text("product_name").notNull(),
    action: text("action").notNull(),
    summary: text("summary").notNull(),
    changes: jsonb("changes").notNull().default([]),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("product_activities_created_at_idx").on(table.createdAt),
    index("product_activities_product_created_idx").on(table.productId, table.createdAt),
    index("product_activities_action_idx").on(table.action),
  ]
);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const catalogLinks = pgTable("catalog_links", {
  uid: text("uid").primaryKey(),
  shareId: text("share_id").unique(),
  pin: text("pin").notNull(),
  pinEnc: text("pin_enc"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const inquiries = pgTable(
  "inquiries",
  {
    ref: text("ref").primaryKey(),
    items: jsonb("items").notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("inquiries_expires_at_idx").on(table.expiresAt)]
);

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: text("role").notNull().default("admin"),
  blocked: boolean("blocked").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
