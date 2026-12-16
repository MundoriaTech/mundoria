import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { VerificationQueueTable } from "@/components/admin/verification-queue-table";
import { ExpiringDocuments } from "@/components/admin/expiring-documents";
import { listExpiringDocuments } from "@/lib/cleaner/document-expiry";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function AdminVerificationQueuePage() {
  const { data } = await fetchAllRows((from, to) =>
    createAdminClient()
      .from("cleaner_profiles")
      .select(
        "id,status,utr_document_status,dbs_document_status,national_insurance_number,id_document_status,headshot_status,right_to_work_status,verification_flags,updated_at,profile:profiles!cleaner_profiles_id_fkey(full_name,email)",
      )
      .eq("onboarding_complete", true)
      .or(
        "utr_document_status.eq.pending,dbs_document_status.eq.pending,id_document_status.eq.pending,headshot_status.eq.pending,right_to_work_status.eq.pending,verification_flags->info_request.not.is.null",
      )
      .order("updated_at", { ascending: true })
      .range(from, to),
  );

  const rows = data
    .map(({ national_insurance_number, ...row }) => ({
      ...row,
      utr_document_status: national_insurance_number?.trim()
        ? "NI on file"
        : row.utr_document_status,
    }))
    .filter(
      (row) =>
        row.verification_flags?.info_request ||
        [
          row.utr_document_status,
          row.dbs_document_status,
          row.id_document_status,
          row.headshot_status,
          row.right_to_work_status,
        ].includes("pending"),
    );
  const expiring = await listExpiringDocuments();

  return (
    <div className="min-w-0 space-y-5">
      <ExpiringDocuments items={expiring} />
      <VerificationQueueTable rows={rows} />
    </div>
  );
}
