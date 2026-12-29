import { Hono } from "hono";
import { asc, eq, sql } from "drizzle-orm";
import { getDb, schema } from "../lib/db.js";
import { clearAuthCache, getAuthUser, isAdminOrAbove } from "../lib/auth.js";
import { rateLimit } from "../lib/ratelimit.js";
import type { Env } from "../env.js";

const app = new Hono<{ Bindings: Env }>();

const ASSIGNABLE_ROLES = new Set(["admin", "staff"]);

app.get("/", async (c) => {
  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) return c.json({ error: "Unauthorized" }, 401);
  if (!isAdminOrAbove(authUser)) return c.json({ error: "Forbidden" }, 403);

  try {
    const db = getDb(c.env);
    const rows = await db
      .select({
        id: schema.users.id,
        email: schema.users.email,
        name: schema.users.name,
        role: schema.users.role,
        blocked: schema.users.blocked,
        createdAt: schema.users.createdAt,
      })
      .from(schema.users)
      .orderBy(asc(schema.users.createdAt));
    return c.json(
      rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))
    );
  } catch (err) {
    console.error("[api/users]", err);
    return c.json({ error: "Internal server error" }, 500);
  }
});

app.post("/", async (c) => {
  const rl = await rateLimit(c.env, c.req.raw.headers, {
    key: "user-create",
    limit: 5,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return c.json({ error: "Too many requests. Please try again later." }, 429);
  }

  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) return c.json({ error: "Unauthorized" }, 401);
  if (!isAdminOrAbove(authUser)) return c.json({ error: "Forbidden" }, 403);

  try {
    const body = await c.req.json<{
      name?: string;
      email?: string;
      password?: string;
      role?: string;
    }>();
    const email = body?.email?.trim().toLowerCase();
    const password = body?.password ?? "";
    const name = body?.name?.trim() || email?.split("@")[0] || "";
    if (!email || !/.+@.+\..+/.test(email)) return c.json({ error: "A valid email is required" }, 400);
    if (password.length < 8) return c.json({ error: "Password must be at least 8 characters" }, 400);

    let targetRole: "admin" | "staff" = "staff";
    if (body?.role !== undefined) {
      if (authUser.role !== "super_admin") {
        if (body.role !== "staff") {
          return c.json({ error: "Only Super Admin can assign roles." }, 403);
        }
      } else {
        if (!ASSIGNABLE_ROLES.has(body.role)) {
          return c.json({ error: "Invalid role" }, 400);
        }
        targetRole = body.role as "admin" | "staff";
      }
    }

    const authBase = c.env.VITE_NEON_AUTH_URL;
    if (!authBase) return c.json({ error: "Neon Auth URL is not configured" }, 500);

    const origin = c.req.header("origin") ?? "https://orange-closet.local";
    const upstream = await fetch(`${authBase}/sign-up/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ email, password, name }),
    });

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => "");
      console.error("[api] neon auth sign-up failed:", upstream.status, detail);
      if (detail.includes("USER_ALREADY_EXISTS") || detail.toLowerCase().includes("already")) {
        return c.json({ error: "An account with this email already exists." }, 409);
      }
      return c.json({ error: "Could not create the account. Please try again." }, 502);
    }

    const created = (await upstream.json().catch(() => null)) as { user?: { id?: string } } | null;
    const userId = created?.user?.id;
    if (!userId) return c.json({ error: "Account service returned an unexpected response." }, 502);

    const db = getDb(c.env);
    await db
      .insert(schema.users)
      .values({ id: userId, email, name, role: targetRole, blocked: false })
      .onConflictDoUpdate({
        target: schema.users.id,
        set: { email, name, role: targetRole, blocked: false },
      });

    return c.json({ ok: true, user: { id: userId, email, name, role: targetRole, blocked: false } });
  } catch (err) {
    console.error("[api/users]", err);
    return c.json({ error: "Internal server error" }, 500);
  }
});

// /api/users/:id
app.patch("/:id", async (c) => {
  const id = c.req.param("id");
  if (!id) return c.json({ error: "Missing user id" }, 400);

  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) return c.json({ error: "Unauthorized" }, 401);

  const isSuperAdmin = authUser.role === "super_admin";
  const canManageAccounts = isAdminOrAbove(authUser);
  const isSelf = authUser.id === id;

  try {
    const body = await c.req.json<{
      role?: string;
      blocked?: boolean;
      name?: string;
      email?: string;
    }>();
    const wantsRole = typeof body?.role === "string";
    const wantsBlocked = typeof body?.blocked === "boolean";
    const wantsName = typeof body?.name === "string" && body.name.trim().length > 0;
    const wantsEmail = typeof body?.email === "string" && body.email.trim().length > 0;
    if (!wantsRole && !wantsBlocked && !wantsName && !wantsEmail) {
      return c.json({ error: "Nothing to update" }, 400);
    }

    if (wantsRole) {
      if (!isSuperAdmin) return c.json({ error: "Only Super Admin can change roles." }, 403);
      if (!ASSIGNABLE_ROLES.has(body.role!)) return c.json({ error: "Invalid role" }, 400);
      if (isSelf) return c.json({ error: "You cannot change your own role." }, 400);
    }

    if (wantsBlocked) {
      if (!canManageAccounts) return c.json({ error: "Forbidden" }, 403);
      if (isSelf) return c.json({ error: "You cannot block your own account." }, 400);
    }

    if ((wantsName || wantsEmail) && !canManageAccounts && !isSelf) {
      return c.json({ error: "Forbidden" }, 403);
    }
    if (wantsEmail) {
      const email = body.email!.trim().toLowerCase();
      if (!/.+@.+\..+/.test(email)) return c.json({ error: "A valid email is required" }, 400);
    }

    const db = getDb(c.env);
    if (!isSelf) {
      const [target] = await db
        .select({ role: schema.users.role })
        .from(schema.users)
        .where(eq(schema.users.id, id));
      if (!target) return c.json({ error: "User not found" }, 404);
      if (target.role === "super_admin") {
        return c.json({ error: "Super admins cannot be modified here." }, 403);
      }
    }

    if (wantsRole) {
      await db.update(schema.users).set({ role: body.role }).where(eq(schema.users.id, id));
    }
    if (wantsBlocked) {
      await db.update(schema.users).set({ blocked: body.blocked }).where(eq(schema.users.id, id));
    }
    if (wantsName || wantsEmail) {
      const profileUpdates: Record<string, string> = {};
      if (wantsName) profileUpdates.name = body.name!.trim();
      if (wantsEmail) profileUpdates.email = body.email!.trim().toLowerCase();
      await db.update(schema.users).set(profileUpdates).where(eq(schema.users.id, id));

      const name = wantsName ? body.name!.trim() : null;
      const email = wantsEmail ? body.email!.trim().toLowerCase() : null;
      await db.execute(sql`
        update neon_auth."user"
        set
          name = coalesce(${name}, name),
          email = coalesce(${email}, email)
        where id::text = ${id}
      `);
    }

    if (wantsRole || wantsBlocked) {
      clearAuthCache();
    }

    return c.json({ ok: true });
  } catch (err) {
    console.error("[api/users/:id]", err);
    return c.json({ error: "Internal server error" }, 500);
  }
});

app.delete("/:id", async (c) => {
  const id = c.req.param("id");
  if (!id) return c.json({ error: "Missing user id" }, 400);

  const authUser = await getAuthUser(c.env, c.req.header("authorization"));
  if (!authUser) return c.json({ error: "Unauthorized" }, 401);
  if (!isAdminOrAbove(authUser)) return c.json({ error: "Forbidden" }, 403);
  if (authUser.id === id) {
    return c.json({ error: "You cannot delete your own account." }, 400);
  }

  try {
    const db = getDb(c.env);
    const deleted = await db.execute(sql`
      with deleted_app_user as (
        delete from users
        where id = ${id} and role <> 'super_admin'
        returning id, role
      ),
      deleted_auth_user as (
        delete from neon_auth."user" auth_user
        using deleted_app_user
        where auth_user.id::text = deleted_app_user.id
        returning auth_user.id
      )
      select deleted_app_user.role
      from deleted_app_user
      left join deleted_auth_user on deleted_auth_user.id::text = deleted_app_user.id
    `);
    const deletedUser = deleted.rows[0] as { role: string } | undefined;
    if (!deletedUser) {
      const [target] = await db
        .select({ role: schema.users.role })
        .from(schema.users)
        .where(eq(schema.users.id, id));
      if (!target) return c.json({ error: "User not found" }, 404);
      return c.json({ error: "Super admins cannot be deleted here." }, 403);
    }

    clearAuthCache();
    return c.json({ ok: true });
  } catch (err) {
    console.error("[api/users/:id]", err);
    return c.json({ error: "Internal server error" }, 500);
  }
});

export default app;
