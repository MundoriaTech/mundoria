"use client";

import {
  ClientPagination,
  usePagedItems,
} from "@/components/shared/pagination-controls";
import { PAGE_SIZES } from "@/lib/pagination";

import { useMemo, useState } from "react";

import { ActionError } from "@/components/shared/action-error";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ukDate } from "@/lib/admin/format";
import {
  ADMIN_ROLE_LABELS,
  ADMIN_ROLES,
  adminRolesOf,
  type AdminRole,
} from "@/types/auth";

export interface AdminInvitationRow {
  accepted_at: string | null;
  admin_role: string;
  admin_roles?: string[] | null;
  created_at: string;
  email: string;
  expires_at: string;
  full_name: string | null;
  id: string;
  invited_by_profile?: { full_name: string | null } | null;
  revoked_at: string | null;
  status: "pending" | "accepted" | "revoked" | "expired";
}

function rolesLabel(invitation: AdminInvitationRow) {
  return adminRolesOf(invitation)
    .map((role) => ADMIN_ROLE_LABELS[role])
    .join(", ");
}

export function AdminInvitationsManager({
  canManageTeam,
  initialInvitations,
}: {
  canManageTeam: boolean;
  initialInvitations: AdminInvitationRow[];
}) {
  const { confirm, success } = useFeedback();
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [adminRoles, setAdminRoles] = useState<AdminRole[]>(["operations"]);
  const [invitations, setInvitations] = useState(initialInvitations);
  const [actionError, setActionError] = useState<{
    message: string;
    title: string;
  } | null>(null);
  const [message, setMessage] = useState("");
  const [inviteLink, setInviteLink] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const sortedInvitations = useMemo(
    () =>
      [...invitations].sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [invitations],
  );
  const { page, pageItems: pagedInvitations, setPage, totalItems } = usePagedItems(
    sortedInvitations,
    PAGE_SIZES.admin,
  );

  async function inviteAdmin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActionError(null);
    setMessage("");
    setInviteLink("");
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/admin/invitations", {
        body: JSON.stringify({ admin_roles: adminRoles, email, full_name: fullName }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json()) as {
        emailSent?: boolean;
        error?: string;
        invitation?: AdminInvitationRow;
        invitationUrl?: string;
        status?: string;
      };

      if (response.status === 202 || result.status === "pending_approval") {
        setEmail("");
        setFullName("");
        success({
          kind: "sent",
          title: "Invitation sent for approval",
          note: "A second manager needs to approve it before the invite goes out. You'll be emailed the outcome.",
        });
        return;
      }

      if (!response.ok || result.error || !result.invitation) {
        throw new Error(result.error ?? "Unable to send invitation.");
      }

      setInvitations((current) => [
        result.invitation!,
        ...current.filter((item) => item.id !== result.invitation!.id),
      ]);
      setEmail("");
      setFullName("");
      setInviteLink(result.invitationUrl ?? "");
      setMessage(
        result.emailSent
          ? ""
          : "Email isn’t configured, copy the invite link below.",
      );
      success({
        kind: "sent",
        title: result.emailSent ? "Invitation sent" : "Invitation created",
        note: result.emailSent
          ? "They’ll get an email with next steps."
          : "Copy the link below and send it yourself.",
      });
    } catch (inviteError) {
      const errorMessage =
        inviteError instanceof Error
          ? inviteError.message
          : "Unable to send invitation.";
      setActionError({
        message: errorMessage,
        title: "Couldn’t send this invitation",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function revokeInvitation(id: string) {
    const ok = await confirm({
      action: "Revoke invitation",
      description: "The invite link will stop working immediately.",
      title: "Revoke this invitation?",
      variant: "destructive",
    });
    if (!ok) return;

    setActionError(null);
    setMessage("");
    const response = await fetch(`/api/admin/invitations/${id}/revoke`, {
      method: "POST",
    });
    const result = (await response.json()) as { error?: string };

    if (!response.ok || result.error) {
      setActionError({
        message: result.error ?? "Try again in a moment.",
        title: "Couldn’t revoke this invitation",
      });
      return;
    }

    setInvitations((current) =>
      current.map((item) =>
        item.id === id
          ? {
              ...item,
              revoked_at: new Date().toISOString(),
              status: "revoked",
            }
          : item,
      ),
    );
    success({
      kind: "deleted",
      title: "Invitation revoked",
      note: "That link is no longer valid.",
    });
  }

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight sm:text-xl">
            Admin invitations
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Invite trusted team members. Admin accounts cannot self-register.
          </p>
        </div>
      </div>

      {canManageTeam ? (
        <form className="mt-5 sm:mt-6" onSubmit={inviteAdmin}>
          <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
            <Input
              onChange={(event) => setEmail(event.target.value)}
              placeholder="admin@mundoriauk.com"
              required
              type="email"
              value={email}
            />
            <Input
              onChange={(event) => setFullName(event.target.value)}
              placeholder="Full name"
              value={fullName}
            />
            <Button
              className="w-full md:w-auto"
              disabled={isSubmitting || !adminRoles.length}
              type="submit"
            >
              {isSubmitting ? "Sending…" : "Send invite"}
            </Button>
          </div>
          <fieldset className="mt-3">
            <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Staff roles they will hold
            </legend>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
              {ADMIN_ROLES.map((role) => (
                <label
                  className="flex cursor-pointer items-center gap-2 text-sm"
                  key={role}
                >
                  <input
                    checked={adminRoles.includes(role)}
                    className="h-4 w-4 rounded border accent-[#241b4d]"
                    onChange={(event) =>
                      setAdminRoles((current) =>
                        ADMIN_ROLES.filter((item) =>
                          item === role
                            ? event.target.checked
                            : current.includes(item),
                        ),
                      )
                    }
                    type="checkbox"
                  />
                  {ADMIN_ROLE_LABELS[role]}
                </label>
              ))}
            </div>
          </fieldset>
        </form>
      ) : (
        <p className="mt-5 text-sm text-muted-foreground">
          Only management admins can invite new admins or revoke invitations.
        </p>
      )}

      {actionError ? (
        <div className="mt-4">
          <ActionError message={actionError.message} title={actionError.title} />
        </div>
      ) : null}
      {message ? <p className="mt-4 text-sm">{message}</p> : null}
      {inviteLink ? (
        <div className="mt-3 rounded-xl border border-dashed bg-muted/40 p-3">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            Development invite link
          </p>
          <p className="mt-2 break-all text-sm text-primary">{inviteLink}</p>
        </div>
      ) : null}

      <div className="mt-6 space-y-3 md:hidden">
        {pagedInvitations.map((invitation) => (
          <div
            className="rounded-xl border border-border p-4"
            key={invitation.id}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-semibold">
                  {invitation.full_name ?? "-"}
                </p>
                <p className="mt-0.5 truncate text-sm text-muted-foreground">
                  {invitation.email}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {rolesLabel(invitation)}
                </p>
              </div>
              <span className="shrink-0 rounded-md bg-muted px-2 py-1 text-xs capitalize">
                {invitation.status}
              </span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Expires{" "}
              {ukDate(invitation.expires_at)}
            </p>
            {canManageTeam && invitation.status === "pending" ? (
              <Button
                className="mt-3 w-full"
                onClick={() => void revokeInvitation(invitation.id)}
                size="sm"
                type="button"
                variant="outline"
              >
                Revoke
              </Button>
            ) : null}
          </div>
        ))}
        {!sortedInvitations.length ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            No admin invitations yet.
          </p>
        ) : null}
      </div>

      <div className="mt-6 hidden overflow-x-auto rounded-xl border md:block">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>
              <th className="p-3">Invitee</th>
              <th>Status</th>
              <th>Invited by</th>
              <th>Expires</th>
              <th>Created</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {pagedInvitations.map((invitation) => (
              <tr className="border-t" key={invitation.id}>
                <td className="p-3">
                  <b>{invitation.full_name ?? "-"}</b>
                  <small className="block text-muted-foreground">
                    {invitation.email}
                  </small>
                  <small className="block text-muted-foreground">
                    {rolesLabel(invitation)}
                  </small>
                </td>
                <td className="capitalize">{invitation.status}</td>
                <td>{invitation.invited_by_profile?.full_name ?? "-"}</td>
                <td>
                  {ukDate(invitation.expires_at)}
                </td>
                <td>
                  {ukDate(invitation.created_at)}
                </td>
                <td className="p-3 text-right">
                  {canManageTeam && invitation.status === "pending" ? (
                    <Button
                      onClick={() => void revokeInvitation(invitation.id)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      Revoke
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
            {!sortedInvitations.length ? (
              <tr>
                <td className="p-6 text-center text-muted-foreground" colSpan={6}>
                  No admin invitations yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <ClientPagination
        className="mt-4"
        onPageChange={setPage}
        page={page}
        pageSize={PAGE_SIZES.admin}
        totalItems={totalItems}
      />
    </section>
  );
}
