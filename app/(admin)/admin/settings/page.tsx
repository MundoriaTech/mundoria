import { AppVersionsForm } from "@/components/admin/app-versions-form";
import { DocumentSettingsForm } from "@/components/admin/document-settings-form";
import { SettingsForm } from "@/components/admin/settings-form";
import { currentAdminAccess } from "@/lib/admin/page-access";
import { normalizeDocumentSettings } from "@/lib/finance-docs/settings";
import { normalizeAppVersions } from "@/lib/mobile/app-versions";
import { createAdminClient } from "@/lib/supabase/admin";
import Link from "next/link";

export default async function AdminSettingsPage() {
  const admin = createAdminClient();
  const access = await currentAdminAccess();
  const { data: settings } = await admin
    .from("platform_settings")
    .select("*")
    .eq("id", true)
    .single();

  return (
    <div className="space-y-7">
      <p className="max-w-2xl text-sm leading-6 text-[#5a5470] sm:text-base">
        Service prices, commission, payment timing, cancellation rules, and
        check-in distance. Manage admin accounts on the{" "}
        <Link className="font-semibold text-[#6a45b8]" href="/admin/team">
          Team
        </Link>{" "}
        page.
      </p>
      <SettingsForm initial={settings} />
      {access.finance ? <DocumentSettingsForm initial={normalizeDocumentSettings(settings?.document_settings)} /> : null}
      <AppVersionsForm initial={normalizeAppVersions(settings?.app_versions)} />
    </div>
  );
}
