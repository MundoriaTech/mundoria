import { fetchAllRows } from "@/lib/supabase/fetch-all";
import {
  VerificationQueueTable,
  type VerificationQueueRow,
} from "@/components/admin/verification-queue-table";
import { ExpiringDocuments } from "@/components/admin/expiring-documents";
import { listExpiringDocuments } from "@/lib/cleaner/document-expiry";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function AdminVerificationQueuePage() {
  const { data } = await fetchAllRows((from, to) =>
    createAdminClient()
    .from("cleaner_profiles")
    .select(
      "id,status,utr_document_status,dbs_document_status,insurance_status,id_document_status,headshot_status,right_to_work_status,insurance_expiry_date,verification_flags,updated_at,profile:profiles!cleaner_profiles_id_fkey(full_name,email)",
    )
    .or(
      "utr_document_status.eq.pending,dbs_document_status.eq.pending,insurance_status.eq.pending,id_document_status.eq.pending,headshot_status.eq.pending,right_to_work_status.eq.pending,verification_flags->info_request.not.is.null",
    )
    .order("updated_at", { ascending: true })
      .range(from, to),
  );

  const rows = (data ?? []) as VerificationQueueRow[];
  const expiring = await listExpiringDocuments();

  return (
    <div className="min-w-0 space-y-5">
      <ExpiringDocuments items={expiring} />
      <VerificationQueueTable rows={rows} />
    </div>
  );
}
