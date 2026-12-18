"use client";

import { useState } from "react";

import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AppVersions } from "@/lib/mobile/app-versions";

/** Oldest phone-app versions allowed before people must update. */
export function AppVersionsForm({ initial }: { initial: AppVersions }) {
  const { error: showError, success } = useFeedback();
  const [value, setValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof AppVersions>(key: K, next: AppVersions[K]) =>
    setValue((prev) => ({ ...prev, [key]: next }));

  async function save() {
    setSaving(true);
    const response = await fetch("/api/admin/settings/app-versions", {
      body: JSON.stringify(value),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json().catch(() => ({}))) as { error?: string };
    setSaving(false);
    if (!response.ok) {
      showError({ description: result.error ?? "Try again.", title: "Versions not saved" });
      return;
    }
    success({ kind: "done", note: "Older apps ask people to update the next time they open.", title: "Saved" });
  }

  const label = "text-sm font-medium text-[#1E1848]";
  const hint = "mt-1 text-xs text-[#6f6a82]";
  return (
    <section
      className="rounded-[1.25rem] border border-[#EDEAF5] bg-white p-4 shadow-[0_4px_12px_rgba(82,64,150,0.05)] sm:p-6"
      id="app-versions"
    >
      <h2 className="text-lg font-semibold text-[#1E1848]">Phone apps: required version</h2>
      <p className="mt-1 max-w-2xl text-sm text-[#5a5470]">
        Anyone on an older version sees &quot;A fresh update is ready&quot; and can&apos;t use the app until they update.
        Only raise this after the new version is live in both the App Store and Google Play. Leave empty for no minimum.
      </p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={label}>Customer app: oldest allowed version</span>
          <Input className="mt-1" onChange={(event) => set("customer_min_version", event.target.value)} placeholder="e.g. 1.0.0" value={value.customer_min_version} />
        </label>
        <label className="block">
          <span className={label}>Mundoria Pro: oldest allowed version</span>
          <Input className="mt-1" onChange={(event) => set("pro_min_version", event.target.value)} placeholder="e.g. 1.0.0" value={value.pro_min_version} />
        </label>
        <label className="block">
          <span className={label}>Customer app App Store link</span>
          <Input className="mt-1" onChange={(event) => set("customer_ios_url", event.target.value)} placeholder="https://apps.apple.com/…" value={value.customer_ios_url} />
        </label>
        <label className="block">
          <span className={label}>Mundoria Pro App Store link</span>
          <Input className="mt-1" onChange={(event) => set("pro_ios_url", event.target.value)} placeholder="https://apps.apple.com/…" value={value.pro_ios_url} />
        </label>
      </div>
      <p className={hint}>Google Play links are filled in automatically. Add the App Store links once each app is listed.</p>
      <div className="mt-6">
        <Button disabled={saving} onClick={() => void save()}>
          {saving ? "Saving…" : "Save versions"}
        </Button>
      </div>
    </section>
  );
}
