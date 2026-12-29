import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Ban, Check, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useToast } from "../store/toastContext";
import {
  ActionMenu,
  Badge,
  Button,
  ConfirmDialog,
  Container,
  Header,
  Input,
  Label,
  MobileList,
  Modal,
  Select,
} from "../components/ui";
import { ProfileModal } from "../components/ProfileModal";
import { api, type CmsUser } from "../lib/api";

const CACHE_TTL_MS = 60_000;
const accountsCache = { data: null as CmsUser[] | null, ts: 0 };
const ownAccountCache = {
  userId: null as string | null,
  data: null as CmsUser | null,
  ts: 0,
};
import { getCmsSession, isAdminOrAbove, isSuperAdminRole, updateStoredUser } from "../store/auth";
import { formatDate } from "../lib/utils";

function invalidateAccountsCache() {
  accountsCache.data = null;
  accountsCache.ts = 0;
  ownAccountCache.data = null;
  ownAccountCache.ts = 0;
  ownAccountCache.userId = null;
}

function roleBadge(role: string, blocked = false) {
  if (blocked || role === "pending") {
    return (
      <Badge color="grey" className="min-w-0 sm:min-w-[104px]">
        Blocked
      </Badge>
    );
  }
  if (role === "super_admin") {
    return (
      <Badge color="orange" className="min-w-0 sm:min-w-[104px]">
        Super Admin
      </Badge>
    );
  }
  if (role === "admin") {
    return (
      <Badge color="green" className="min-w-0 sm:min-w-[104px]">
        Admin
      </Badge>
    );
  }
  return (
    <Badge color="blue" className="min-w-0 sm:min-w-[104px]">
      Staff
    </Badge>
  );
}

export default function AccountsPage() {
  const { showToast } = useToast();
  const me = getCmsSession()?.user ?? null;
  const canManageAccounts = isAdminOrAbove(me?.role);
  const isSuperAdmin = isSuperAdminRole(me?.role);

  const ownAccountValid =
    !canManageAccounts &&
    me?.id === ownAccountCache.userId &&
    ownAccountCache.data !== null &&
    Date.now() - ownAccountCache.ts < CACHE_TTL_MS;
  const accountsValid =
    canManageAccounts && accountsCache.data && Date.now() - accountsCache.ts < CACHE_TTL_MS;

  const [users, setUsers] = useState<CmsUser[]>(
    accountsValid
      ? accountsCache.data!
      : ownAccountValid
        ? [ownAccountCache.data!]
        : []
  );
  const [loading, setLoading] = useState(!accountsValid && !ownAccountValid);
  const [deleteTarget, setDeleteTarget] = useState<CmsUser | null>(null);
  const [blockTarget, setBlockTarget] = useState<CmsUser | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<{
    name: string;
    email: string;
    password: string;
    role: "admin" | "staff";
  }>({ name: "", email: "", password: "", role: "staff" });
  const [createError, setCreateError] = useState("");
  const [creatingBusy, setCreatingBusy] = useState(false);

  const loadUsers = useCallback(
    async (force = false) => {
      if (!canManageAccounts) {
        const userId = me?.id;
        if (
          !force &&
          userId &&
          ownAccountCache.userId === userId &&
          ownAccountCache.data &&
          Date.now() - ownAccountCache.ts < CACHE_TTL_MS
        ) {
          setUsers([ownAccountCache.data]);
          setLoading(false);
          return;
        }
        try {
          const self = await api.getMyAccount();
          ownAccountCache.userId = self.id;
          ownAccountCache.data = self;
          ownAccountCache.ts = Date.now();
          setUsers([self]);
        } catch (err) {
          console.error("[cms] failed to load account", err);
          showToast("Couldn't load your account. (ACC_01)");
        } finally {
          setLoading(false);
        }
        return;
      }
      const now = Date.now();
      if (!force && accountsCache.data && now - accountsCache.ts < CACHE_TTL_MS) {
        setUsers(accountsCache.data);
        setLoading(false);
        return;
      }
      try {
        const data = await api.listUsers();
        accountsCache.data = data;
        accountsCache.ts = Date.now();
        setUsers(data);
      } catch (err) {
        console.error("[cms] failed to load users", err);
        showToast("Couldn't load accounts. (ACC_01)");
      } finally {
        setLoading(false);
      }
    },
    [canManageAccounts, me?.id, showToast]
  );

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const refreshUsers = useCallback(async () => {
    invalidateAccountsCache();
    await loadUsers(true);
  }, [loadUsers]);

  const handleSetBlocked = async (user: CmsUser, blocked: boolean) => {
    setBusyId(user.id);
    try {
      await api.setUserBlocked(user.id, blocked);
      showToast(blocked ? `${user.email} blocked.` : `${user.email} unblocked.`);
      await refreshUsers();
    } catch (err) {
      console.error("[cms] failed to update user", err);
      showToast("Couldn't update the account. (ACC_02)");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      await api.deleteUser(deleteTarget.id);
      showToast(`${deleteTarget.email} deleted.`);
      setDeleteTarget(null);
      await refreshUsers();
    } catch (err) {
      console.error("[cms] failed to delete user", err);
      showToast("Couldn't remove the account. (ACC_03)");
    } finally {
      setBusyId(null);
    }
  };

  const openCreate = () => {
    setForm({ name: "", email: "", password: "", role: "staff" });
    setCreateError("");
    setCreating(true);
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError("");
    setCreatingBusy(true);
    try {
      await api.createUser({
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        ...(isSuperAdmin ? { role: form.role } : {}),
      });
      showToast(`${form.email.trim()} created.`);
      setCreating(false);
      setForm({ name: "", email: "", password: "", role: "staff" });
      await refreshUsers();
    } catch (err) {
      console.error("[cms] failed to create user", err);
      const message = err instanceof Error ? err.message : "";
      if (message.includes("409")) {
        setCreateError("An account with this email already exists.");
      } else if (message.includes("400")) {
        setCreateError("Check the details — email format or password length.");
      } else {
        setCreateError("Couldn't create the account. Please try again. (ACC_04)");
      }
    } finally {
      setCreatingBusy(false);
    }
  };

  const adminCount = users.filter((u) => u.role === "admin" && !u.blocked).length;
  const staffCount = users.filter((u) => u.role === "staff" && !u.blocked).length;
  const blockedCount = users.filter((u) => u.blocked || u.role === "pending").length;

  const [editTarget, setEditTarget] = useState<CmsUser | null>(null);
  const [editForm, setEditForm] = useState<{
    name: string;
    email: string;
    role: "admin" | "staff";
  }>({ name: "", email: "", role: "staff" });
  const [editError, setEditError] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const openEditAccount = (u: CmsUser) => {
    setEditTarget(u);
    setEditForm({
      name: u.name,
      email: u.email,
      role: u.role === "admin" ? "admin" : "staff",
    });
    setEditError("");
  };

  const handleEditSave = async () => {
    if (!editTarget) return;
    const name = editForm.name.trim();
    const email = editForm.email.trim().toLowerCase();
    if (!name) return setEditError("Name is required.");
    if (!/.+@.+\..+/.test(email)) return setEditError("A valid email is required.");
    setSavingEdit(true);
    setEditError("");
    try {
      const canEditRole = isSuperAdmin && editTarget.id !== me?.id && editTarget.role !== "super_admin";
      await api.updateAccount(editTarget.id, {
        name,
        email,
        ...(canEditRole ? { role: editForm.role } : {}),
      });
      showToast(`${email} updated.`);
      setEditTarget(null);
      await refreshUsers();
      if (me && editTarget.id === me.id) updateStoredUser({ name, email });
    } catch (err) {
      console.error("[cms] failed to update account", err);
      setEditError("Couldn't save the changes. Please try again.");
    } finally {
      setSavingEdit(false);
    }
  };

  const [profileOpen, setProfileOpen] = useState(false);

  const myAccountButton = (
    <Button variant="secondary" size="header" onClick={() => setProfileOpen(true)}>
      My Account
    </Button>
  );

  const profileModal = (
    <ProfileModal
      open={profileOpen}
      onClose={() => setProfileOpen(false)}
      onSaved={refreshUsers}
    />
  );

  const renderActions = (u: CmsUser) => {
    if (!canManageAccounts) {
      return null;
    }
    if (u.id === me?.id) {
      if (isSuperAdmin) return null;
      return (
        <ActionMenu
          items={[
            {
              label: "Edit",
              icon: <Pencil className="h-4 w-4" />,
              onClick: () => setProfileOpen(true),
            },
          ]}
        />
      );
    }
    if (busyId === u.id) {
      return <Loader2 className="h-4 w-4 animate-spin text-[var(--fg-muted)]" />;
    }
    const isBlocked = Boolean(u.blocked || u.role === "pending");
    const items = [
      { label: "Edit", icon: <Pencil className="h-4 w-4" />, onClick: () => openEditAccount(u) },
      isBlocked
        ? {
            label: "Unblock",
            icon: <Check className="h-4 w-4" />,
            onClick: () => void handleSetBlocked(u, false),
          }
        : {
            label: "Block",
            icon: <Ban className="h-4 w-4" />,
            onClick: () => setBlockTarget(u),
          },
      {
        label: "Delete",
        icon: <Trash2 className="h-4 w-4" />,
        danger: true,
        onClick: () => setDeleteTarget(u),
      },
    ];
    return <ActionMenu items={items} />;
  };

  return (
    <div className="flex flex-col gap-y-3">
      <Header
        title={canManageAccounts ? "Accounts" : "My Account"}
        subtitle={
          canManageAccounts
            ? "Create admin accounts and manage access"
            : "View and update your account details"
        }
        actions={
          canManageAccounts ? (
            <>
              {isSuperAdmin && myAccountButton}
              <Button variant="primary" size="header" onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Add Account
              </Button>
            </>
          ) : (
            <Button variant="secondary" size="header" onClick={() => setProfileOpen(true)}>
              Edit Account
            </Button>
          )
        }
      />

      <Container>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[560px] text-left">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--fg-muted)]">
                <th className="px-6 py-2.5 font-medium">Name</th>
                <th className="px-6 py-2.5 font-medium">Email</th>
                <th className="w-36 px-6 py-2.5 font-medium">Role</th>
                <th className="w-32 px-6 py-2.5 font-medium">Joined</th>
                {canManageAccounts && (
                  <th className="w-24 px-6 py-2.5 font-medium text-right">Actions</th>
                )}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={canManageAccounts ? 5 : 4} className="px-6 py-12 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-[var(--fg-muted)]" />
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={canManageAccounts ? 5 : 4} className="px-6 py-12 text-center text-sm text-[var(--fg-muted)]">
                    No accounts yet.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isMe = u.id === me?.id;
                  const isSuper = u.role === "super_admin";
                  return (
                    <tr key={u.id} className="border-b border-[var(--border-subtle)] transition-colors last:border-b-0 hover:bg-[var(--bg-subtle-hover)]">
                      <td className="max-w-[180px] truncate px-6 py-3 text-sm text-[var(--fg-base)]">
                        {u.name}
                        {isMe && (
                          <span className="ml-1.5 text-xs text-[var(--fg-muted)]">(you)</span>
                        )}
                      </td>
                      <td className="max-w-[220px] truncate px-6 py-3 text-sm text-[var(--fg-base)]">
                        {u.email}
                      </td>
                      <td className="px-6 py-3">{roleBadge(u.role, u.blocked)}</td>
                      <td className="whitespace-nowrap px-6 py-3 text-sm text-[var(--fg-muted)]">
                        {formatDate(u.createdAt)}
                      </td>
                      {canManageAccounts && (
                        <td className="px-6 py-3">
                          <div className="flex items-center justify-end">
                            {!isSuper && renderActions(u)}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <MobileList>
          {loading && (
            <div className="flex justify-center px-4 py-12">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--fg-muted)]" />
            </div>
          )}
          {!loading && users.length === 0 && (
            <p className="px-4 py-12 text-center text-sm text-[var(--fg-muted)]">No accounts yet.</p>
          )}
          {users.map((u) => {
            const isMe = u.id === me?.id;
            const isSuper = u.role === "super_admin";
            return (
              <div key={u.id} className="flex flex-col gap-2.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[var(--fg-base)]">
                      {u.name}
                      {isMe && <span className="ml-1.5 text-xs text-[var(--fg-muted)]">(you)</span>}
                    </p>
                    <p className="truncate text-xs text-[var(--fg-muted)]">{u.email}</p>
                    <p className="mt-0.5 text-xs text-[var(--fg-muted)]">Joined {formatDate(u.createdAt)}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {roleBadge(u.role, u.blocked)}
                    {canManageAccounts && !isSuper && renderActions(u)}
                  </div>
                </div>
              </div>
            );
          })}
        </MobileList>

        {canManageAccounts && (
          <div className="px-4 py-3 text-xs text-[var(--fg-muted)] sm:px-6">
            {users.length} account{users.length === 1 ? "" : "s"} · {adminCount} admin{adminCount === 1 ? "" : "s"} · {staffCount} staff
            {blockedCount > 0 ? ` · ${blockedCount} blocked` : ""} · super admin cannot be modified
          </div>
        )}
      </Container>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="Add Account"
        description={
          isSuperAdmin
            ? "Creates an Admin or Staff account that can sign in right away."
            : "Creates a Staff account that can sign in right away."
        }
        footer={
          <>
            <Button variant="secondary" size="small" type="button" onClick={() => setCreating(false)} disabled={creatingBusy}>
              Cancel
            </Button>
            <Button variant="primary" size="small" type="submit" form="create-account-form" disabled={creatingBusy}>
              Create Account
            </Button>
          </>
        }
      >
        <form id="create-account-form" onSubmit={handleCreate} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="acc-name">Name</Label>
            <Input
              id="acc-name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Their name"
              autoComplete="off"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="acc-email">Email</Label>
            <Input
              id="acc-email"
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="admin@example.com"
              required
              autoComplete="off"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="acc-password">Password</Label>
            <Input
              id="acc-password"
              type="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="At least 8 characters"
              minLength={8}
              required
              autoComplete="new-password"
            />
          </div>
          {isSuperAdmin && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="acc-role">Role</Label>
              <Select
                id="acc-role"
                value={form.role}
                onChange={(e) =>
                  setForm({ ...form, role: e.target.value === "admin" ? "admin" : "staff" })
                }
              >
                <option value="staff">Staff</option>
                <option value="admin">Admin</option>
              </Select>
            </div>
          )}
          {createError && <p className="text-xs text-[var(--tag-red-text)]">{createError}</p>}
        </form>
      </Modal>

      <Modal
        open={editTarget !== null}
        onClose={() => setEditTarget(null)}
        title="Edit Account"
        description={editTarget ? `Editing ${editTarget.email}` : ""}
        footer={
          <>
            <Button variant="secondary" size="small" type="button" onClick={() => setEditTarget(null)} disabled={savingEdit}>
              Cancel
            </Button>
            <Button variant="primary" size="small" type="button" onClick={handleEditSave} disabled={savingEdit}>
              {savingEdit ? "Saving…" : "Save"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="edit-name">Name</Label>
            <Input
              id="edit-name"
              value={editForm.name}
              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="edit-email">Email</Label>
            <Input
              id="edit-email"
              type="email"
              value={editForm.email}
              onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
            />
          </div>
          {isSuperAdmin && editTarget && editTarget.id !== me?.id && editTarget.role !== "super_admin" && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="edit-role">Role</Label>
              <Select
                id="edit-role"
                value={editForm.role}
                onChange={(e) =>
                  setEditForm({ ...editForm, role: e.target.value === "admin" ? "admin" : "staff" })
                }
              >
                <option value="staff">Staff</option>
                <option value="admin">Admin</option>
              </Select>
            </div>
          )}
          {editError && <p className="text-xs text-[var(--tag-red-text)]">{editError}</p>}
        </div>
      </Modal>

      {profileModal}

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete Account"
        description={
          deleteTarget
            ? `Permanently delete ${deleteTarget.email}? They will immediately lose access to the CMS.`
            : ""
        }
        confirmLabel="Delete"
        confirmKeyword={deleteTarget?.name}
      />

      <ConfirmDialog
        open={blockTarget !== null}
        onClose={() => setBlockTarget(null)}
        onConfirm={() => {
          if (blockTarget) void handleSetBlocked(blockTarget, true);
        }}
        title="Block Account"
        description={
          blockTarget
            ? `Are you sure you want to block ${blockTarget.name} (${blockTarget.email})? They will no longer be able to sign in to the CMS.`
            : ""
        }
        confirmLabel="Block"
      />
    </div>
  );
}
