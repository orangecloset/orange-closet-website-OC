import { eq } from "drizzle-orm";
import { getDb, schema } from "./db.js";
import type { Env } from "../env.js";
import {
  diffProductActivity,
  summarizeProductActivity,
  type ProductAuditSnapshot,
} from "./product-activity-diff.js";

export type ProductActivityAction = "created" | "updated" | "deleted" | "restored";

export type { ProductActivityChange } from "./product-activity-diff.js";

export type ProductActivityActor = {
  id: string;
  name: string;
};

function activityId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function resolveProductActivityActor(
  env: Env,
  userId: string
): Promise<ProductActivityActor> {
  const [user] = await getDb(env)
    .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1);
  if (!user) throw new Error(`Activity actor ${userId} was not found`);
  return { id: user.id, name: user.name.trim() || user.email };
}

type ProductActivityInput = {
  productId: string;
  productName: string;
  action: ProductActivityAction;
  actor: ProductActivityActor;
  before?: ProductAuditSnapshot;
  after?: ProductAuditSnapshot;
};

export function buildProductActivityValues(
  input: ProductActivityInput
): typeof schema.productActivities.$inferInsert | null {
  const changes =
    input.action === "updated" && input.before && input.after
      ? diffProductActivity(input.before, input.after)
      : [];
  if (input.action === "updated" && changes.length === 0) return null;

  const summary =
    input.action === "updated"
      ? summarizeProductActivity(changes)
      : input.action === "created"
        ? "Created product"
        : input.action === "deleted"
          ? "Deleted product"
          : "Restored product";

  return {
    id: activityId(),
    productId: input.productId,
    productName: input.productName,
    action: input.action,
    summary,
    changes,
    actorId: input.actor.id,
    actorName: input.actor.name,
  };
}
