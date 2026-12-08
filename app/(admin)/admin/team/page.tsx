import Link from "next/link";

import { AdminAccountControls } from "@/components/admin/admin-account-controls";
import {
  AdminInvitationsManager,
  type AdminInvitationRow,
} from "@/components/admin/admin-invitations-manager";
import { AdminProfileForm } from "@/components/admin/admin-profile-form";
import { AdminRoleSelect } from "@/components/admin/admin-role-select";
import { ResetTwoFactorButton } from "@/components/admin/reset-two-factor-button";
import { UserAvatar } from "@/components/shared/user-avatar";
import { adminRolesOf } from "@/lib/admin/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerClient } from "@/lib/supabase/server";
import { ADMIN_ROLE_LABELS, type Profile } from "@/types/auth";
import { redirect } from "next/navigation";
import { ukDate, ukDateTime } from "@/lib/admin/format";

export default async function AdminTeamPage() {
  const session = createServerClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  if (!user) redirect("/admin/login");

  const admin = createAdminClient();
  const { data: me } = await admin
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();
  if (!me || me.role !== "admin") redirect("/admin/login");
  const canManageTeam = adminRolesOf(me).includes("management");

  const [{ data: admins }, { data: invitations }] = await Promise.all([
    admin
      .from("profiles")
      .select("id,full_name,email,phone,avatar_url,admin_role,admin_roles,created_at,updated_at,deactivated_at")
      .eq("role", "admin")
      .order("full_name", { ascending: true }),
    admin
      .from("admin_invitations")
      .select(
        "id,email,full_name,admin_role,admin_roles,status,expires_at,created_at,accepted_at,revoked_at,invited_by_profile:profiles!admin_invitations_invited_by_fkey(full_name)",
      )
      .order("created_at", { ascending: false })
      .limit(25),
  ]);

  // Who has an authenticator app set up (a verified TOTP factor), and
  // when each admin last signed in (ADM-23.02 login history at a glance).
  const twoFactorOn = new Set<string>();
  const lastLoginAt = new Map<string, string | null>();
  await Promise.all(
    (admins ?? []).map(async (member) => {
      const [{ data: factors }, { data: userData }] = await Promise.all([
        admin.auth.admin.mfa.listFactors({ userId: member.id }),
        admin.auth.admin.getUserById(member.id),
      ]);
      if ((factors?.factors ?? []).some((factor) => factor.status === "verified")) twoFactorOn.add(member.id);
      lastLoginAt.set(member.id, userData?.user?.last_sign_in_at ?? null);
    }),
  );
  const activeCount = (admins ?? []).filter((member) => !member.deactivated_at).length;

  return (
    <div className="space-y-7">
      <p className="max-w-2xl text-sm leading-6 text-[#5a5470] sm:text-base">
        {admins?.length ?? 0} admin
        {(admins?.length ?? 0) === 1 ? "" : "s"} who can review cleaners,
        bookings, and payouts. Invite new people here, accounts cannot
        self-register.
      </p>

      <AdminProfileForm initialProfile={me as Profile} />

      <section className="rounded-[1.5rem] border border-[#e8e0f4] bg-white p-5 shadow-[0_12px_28px_rgba(49,44,121,0.04)]">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 className="font-semibold text-[#1c133b]">Administrators</h2>
            <p className="mt-1 text-sm text-[#5a5470]">
              {activeCount} active account{activeCount === 1 ? "" : "s"}
              {admins && admins.length > activeCount
                ? ` · ${admins.length - activeCount} deactivated`
                : ""}
            </p>
          </div>
        </div>
        <ul className="mt-5 divide-y divide-border">
          {(admins ?? []).map((member) => {
            const isYou = member.id === user.id;
            const deactivated = Boolean(member.deactivated_at);
            return (
              <li
                className={`flex flex-wrap items-center gap-x-4 gap-y-3 py-4 first:pt-0 last:pb-0 sm:flex-nowrap ${deactivated ? "opacity-60" : ""}`}
                key={member.id}
              >
                <UserAvatar
                  name={member.full_name}
                  seed={member.id}
                  size="md"
                  url={member.avatar_url}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-foreground">
                    {member.full_name}
                    {isYou ? (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        you
                      </span>
                    ) : null}
                  </p>
                  <p className="truncate text-sm text-muted-foreground">
                    {member.email}
                    {member.phone ? ` · ${member.phone}` : ""}
                  </p>
                </div>
                <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto sm:shrink-0 sm:flex-nowrap sm:gap-3">
                  <span className="flex flex-wrap gap-1 sm:justify-end">
                    {adminRolesOf(member).map((role) => (
                      <span
                        className="rounded-full bg-[#f3f0fa] px-2 py-0.5 text-xs font-medium text-[#5a5470]"
                        key={role}
                      >
                        {ADMIN_ROLE_LABELS[role]}
                      </span>
                    ))}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      twoFactorOn.has(member.id)
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-800"
                    }`}
                  >
                    {twoFactorOn.has(member.id) ? "Two-factor on" : "Two-factor not set up"}
                  </span>
                  {deactivated ? (
                    <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                      Deactivated
                    </span>
                  ) : null}
                  {canManageTeam && !isYou ? (
                    <AdminRoleSelect adminId={member.id} roles={adminRolesOf(member)} />
                  ) : null}
                  {canManageTeam && !isYou && twoFactorOn.has(member.id) ? (
                    <ResetTwoFactorButton adminId={member.id} name={member.full_name ?? "This admin"} />
                  ) : null}
                  {canManageTeam && !isYou ? (
                    <AdminAccountControls
                      adminId={member.id}
                      deactivated={deactivated}
                      name={member.full_name ?? "This admin"}
                    />
                  ) : null}
                  <p className="hidden text-xs text-muted-foreground sm:block">
                    Joined {ukDate(member.created_at)} · Last login{" "}
                    {lastLoginAt.get(member.id)
                      ? ukDateTime(lastLoginAt.get(member.id))
                      : "never"}
                  </p>
                </div>
              </li>
            );
          })}
          {!admins?.length ? (
            <li className="py-6 text-sm text-muted-foreground">
              No admin accounts found.
            </li>
          ) : null}
        </ul>
      </section>

      <AdminInvitationsManager
        canManageTeam={canManageTeam}
        initialInvitations={
          (invitations ?? []).map((invitation) => ({
            ...invitation,
            invited_by_profile: Array.isArray(invitation.invited_by_profile)
              ? invitation.invited_by_profile[0] ?? null
              : invitation.invited_by_profile,
          })) as AdminInvitationRow[]
        }
      />

      <p className="text-sm text-muted-foreground">
        Platform fees and matching defaults live in{" "}
        <Link className="font-medium text-primary" href="/admin/settings">
          Settings
        </Link>
        .
      </p>
    </div>
  );
}
