"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  ADMIN_ROLES,
  ADMIN_ROLE_LABELS,
  type AdminRole,
} from "@/types/auth";

/**
 * Edit the staff roles an admin holds (ADM-23.01 multi-role). Rendered
 * for management admins only; at least one role must stay selected.
 */
export function AdminRoleSelect({
  adminId,
  roles,
}: {
  adminId: string;
  roles: AdminRole[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<AdminRole[]>(roles);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function toggle(role: AdminRole, checked: boolean) {
    setSelected((current) =>
      ADMIN_ROLES.filter((item) =>
        item === role ? checked : current.includes(item),
      ),
    );
  }

  async function save() {
    if (!selected.length) {
      setError("Choose at least one role.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/team/${adminId}/role`, {
        body: JSON.stringify({ admin_roles: selected }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(result.error ?? "Couldn't change the roles.");
      }
      setOpen(false);
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Couldn't change the roles.",
      );
    } finally {
      setSaving(false);
    }
  }

  const summary =
    roles.length === 1
      ? ADMIN_ROLE_LABELS[roles[0]]
      : `${roles.length} roles`;

  return (
    <div className="relative shrink-0">
      <Button
        aria-expanded={open}
        onClick={() => {
          setSelected(roles);
          setError("");
          setOpen((value) => !value);
        }}
        size="sm"
        type="button"
        variant="outline"
      >
        {summary}
      </Button>
      {open ? (
        <div className="absolute right-0 top-full z-20 mt-1 w-56 rounded-xl border bg-card p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Staff roles
          </p>
          <div className="mt-2 flex flex-col gap-1.5">
            {ADMIN_ROLES.map((role) => (
              <label
                className="flex cursor-pointer items-center gap-2 text-sm"
                key={role}
              >
                <input
                  checked={selected.includes(role)}
                  className="h-4 w-4 rounded border accent-[#241b4d]"
                  onChange={(event) => toggle(role, event.target.checked)}
                  type="checkbox"
                />
                {ADMIN_ROLE_LABELS[role]}
              </label>
            ))}
          </div>
          {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}
          <div className="mt-3 flex justify-end gap-2">
            <Button
              onClick={() => setOpen(false)}
              size="sm"
              type="button"
              variant="ghost"
            >
              Cancel
            </Button>
            <Button
              disabled={saving || !selected.length}
              onClick={() => void save()}
              size="sm"
              type="button"
            >
              {saving ? "Saving…" : "Save roles"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
