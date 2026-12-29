import { useEffect, useState } from "react";
import { authClient, getCmsSession, updateStoredUser } from "../store/auth";
import { api } from "../lib/api";
import { useToast } from "../store/toastContext";
import { Button, Input, Label, Modal } from "./ui";

export function ProfileModal({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void | Promise<void>;
}) {
  const { showToast } = useToast();
  const me = getCmsSession()?.user ?? null;
  const [profile, setProfile] = useState({
    name: "",
    email: "",
    currentPassword: "",
    newPassword: "",
  });
  const [profileError, setProfileError] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    if (!open) return;
    const current = getCmsSession()?.user ?? null;
    setProfile({
      name: current?.name ?? "",
      email: current?.email ?? "",
      currentPassword: "",
      newPassword: "",
    });
    setProfileError("");
  }, [open]);

  const handleProfileSave = async () => {
    if (!me) return;
    const name = profile.name.trim();
    const email = profile.email.trim().toLowerCase();
    const nameChanged = name !== me.name;
    const emailChanged = email !== me.email.toLowerCase();
    const wantsPassword = Boolean(profile.newPassword || profile.currentPassword);

    if (!name) return setProfileError("Name is required.");
    if (!/.+@.+\..+/.test(email)) return setProfileError("A valid email is required.");
    if (wantsPassword && !profile.currentPassword) {
      return setProfileError("Enter your current password to change it.");
    }
    if (profile.newPassword && profile.newPassword.length < 8) {
      return setProfileError("New password must be at least 8 characters.");
    }

    setSavingProfile(true);
    setProfileError("");
    try {
      if (profile.newPassword) {
        const res = await authClient.changePassword({
          currentPassword: profile.currentPassword,
          newPassword: profile.newPassword,
          revokeOtherSessions: true,
        });
        if (res?.error) {
          throw new Error(
            res.error.message || "Couldn't change the password. Check your current password."
          );
        }
      }
      let authNameOk = true;
      let authEmailOk = true;
      if (nameChanged) {
        const res = await authClient.updateUser({ name });
        authNameOk = !res?.error;
      }
      if (emailChanged) {
        const res = await authClient.changeEmail({ newEmail: email });
        authEmailOk = !res?.error;
      }
      if (!authNameOk || !authEmailOk) {
        throw new Error(
          !authEmailOk
            ? "Couldn't change the email. It may already be in use."
            : "Couldn't update your sign-in profile."
        );
      }

      try {
        await api.updateOwnProfile({
          ...(nameChanged ? { name } : {}),
          ...(emailChanged ? { email } : {}),
        });
      } catch {
        showToast("Saved, but the CMS list couldn't be refreshed. It will sync on next sign-in.");
      }
      updateStoredUser({ name, email });
      await onSaved?.();
      showToast("Your account has been updated.");
      onClose();
    } catch (err) {
      setProfileError(
        err instanceof Error ? err.message : "Couldn't save your changes. Please try again."
      );
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="My Account"
      description="Update your name, email or password."
      footer={
        <>
          <Button
            variant="secondary"
            size="small"
            type="button"
            onClick={onClose}
            disabled={savingProfile}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            size="small"
            type="button"
            onClick={handleProfileSave}
            disabled={savingProfile}
          >
            {savingProfile ? "Saving…" : "Save"}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleProfileSave();
        }}
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="profile-name">Name</Label>
          <Input
            id="profile-name"
            value={profile.name}
            onChange={(e) => setProfile({ ...profile, name: e.target.value })}
            placeholder="Your name"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="profile-email">Email</Label>
          <Input
            id="profile-email"
            type="email"
            value={profile.email}
            onChange={(e) => setProfile({ ...profile, email: e.target.value })}
            placeholder="you@example.com"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="profile-current-pass">Current Password</Label>
          <Input
            id="profile-current-pass"
            type="password"
            value={profile.currentPassword}
            onChange={(e) => setProfile({ ...profile, currentPassword: e.target.value })}
            placeholder="Your current password"
            autoComplete="current-password"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="profile-new-pass">New Password</Label>
          <Input
            id="profile-new-pass"
            type="password"
            value={profile.newPassword}
            onChange={(e) => setProfile({ ...profile, newPassword: e.target.value })}
            placeholder="New password (at least 8 characters)"
            autoComplete="new-password"
          />
        </div>
        {profileError && <p className="text-xs text-[var(--tag-red-text)]">{profileError}</p>}
      </form>
    </Modal>
  );
}
