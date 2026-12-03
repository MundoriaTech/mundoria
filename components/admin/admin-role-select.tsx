"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { SimpleSelect } from "@/components/ui/select";
import {
  ADMIN_ROLES,
  ADMIN_ROLE_LABELS,
  type AdminRole,
} from "@/types/auth";

/** Change an admin's staff role. Rendered for management admins only. */
export function AdminRoleSelect({
  adminId,
  role,
}: {
  adminId: string;
  role: AdminRole;
}) {
  const router = useRouter();
  const [value, setValue] = useState<AdminRole>(role);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function change(next: string) {
    const nextRole = next as AdminRole;
    setValue(nextRole);
    setError("");
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/team/${adminId}/role`, {
        body: JSON.stringify({ admin_role: nextRole }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(result.error ?? "Couldn't change the role.");
      }
      router.refresh();
    } catch (caught) {
      setValue(role);
      setError(
        caught instanceof Error ? caught.message : "Couldn't change the role.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="w-40 shrink-0">
      <SimpleSelect
        aria-label="Staff role"
        disabled={saving}
        onChange={(next) => void change(next)}
        options={ADMIN_ROLES.map((item) => ({
          label: ADMIN_ROLE_LABELS[item],
          value: item,
        }))}
        size="sm"
        value={value}
      />
      {error ? <p className="mt-1 text-xs text-red-700">{error}</p> : null}
    </div>
  );
}
