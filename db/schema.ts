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
  },
  (table) => [
    index("products_status_idx").on(table.status),
    index("products_type_idx").on(table.type),
    index("products_created_at_idx").on(table.createdAt),
    index("products_name_idx").on(table.name),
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
    paymentMethod: text("payment_method"),
    customerName: text("customer_name"),
    customerPhone: text("customer_phone"),
    customerEmail: text("customer_email"),
    itemCode: text("item_code"),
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
    catalogUid: text("catalog_uid"),
    clientKey: text("client_key"),
    itemsHash: text("items_hash").notNull(),
    items: jsonb("items").notNull().default([]),
    status: text("status").notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    handledAt: timestamp("handled_at", { withTimezone: true }),
    handledBy: text("handled_by"),
    handledByUserId: text("handled_by_user_id"),
    receiptNo: text("receipt_no"),
  },
  (table) => [
    index("inquiries_status_idx").on(table.status),
    index("inquiries_client_key_idx").on(table.clientKey),
    index("inquiries_created_at_idx").on(table.createdAt),
  ]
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
  role: text("role").notNull().default("staff"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
