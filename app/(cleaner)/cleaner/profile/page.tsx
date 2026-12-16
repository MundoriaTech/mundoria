import { redirect } from "next/navigation";

import { CleanerProfileForm } from "@/components/cleaner/cleaner-profile-form";
import { loadDocumentReceipts } from "@/lib/cleaner/document-receipts";
import { getCleanerContext } from "@/lib/cleaner/server";
import { createServerClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/auth";

export default async function CleanerProfilePage() {
  const supabase = createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const context = await getCleanerContext(supabase, user.id);
  if (!context.cleanerProfile || !context.profile) redirect("/");

  return (
    <CleanerProfileForm
      areas={context.areas}
      availability={context.availability}
      cleaner={context.cleanerProfile}
      profile={context.profile as Profile}
      receipts={await loadDocumentReceipts(supabase, user.id, context.cleanerProfile)}
      services={context.services}
    />
  );
}
