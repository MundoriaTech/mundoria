import Link from "next/link";

import { DocumentsTable, type AdminDocumentRow } from "@/components/admin/documents-table";
import { FinanceNav, StatCard } from "@/components/admin/finance-nav";
import { IssueDocumentsButton } from "@/components/admin/issue-documents-button";
import { requireAdminArea } from "@/lib/admin/page-access";
import { formatMoney } from "@/lib/customer/services";
import { getDocumentSettings, vatActive } from "@/lib/finance-docs/settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all";

export const dynamic = "force-dynamic";

export default async function AdminDocumentsPage() {
  await requireAdminArea("finance");
  const [settings, { data }] = await Promise.all([
    getDocumentSettings(),
    fetchAllRows((from, to) =>
      createAdminClient()
        .from("financial_documents")
        .select(
          "id,doc_type,number,booking_id,customer_id,cleaner_id,issued_at,total_pence,vat_pence",
        )
        .order("issued_at", { ascending: false })
        .range(from, to),
    ),
  ]);
  const rows = (data ?? []) as Array<Omit<AdminDocumentRow, "party">>;
  const ids = Array.from(new Set(rows.flatMap((row) => [row.customer_id, row.cleaner_id]).filter(Boolean))) as string[];
  const names = new Map<string, string>();
  for (let index = 0; index < ids.length; index += 200) {
    const { data: people } = await createAdminClient()
      .from("profiles")
      .select("id,full_name")
      .in("id", ids.slice(index, index + 200));
    for (const person of people ?? []) names.set(person.id as string, (person.full_name as string | null) ?? "");
  }
  const docs: AdminDocumentRow[] = rows.map((row) => ({
    ...row,
    party:
      (row.doc_type === "settlement" || row.doc_type === "commission"
        ? row.cleaner_id && names.get(row.cleaner_id)
        : row.customer_id && names.get(row.customer_id)) || null,
  }));
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const thisMonth = docs.filter((doc) => new Date(doc.issued_at) >= monthStart);
  const sum = (type: string) => thisMonth.filter((doc) => doc.doc_type === type).reduce((total, doc) => total + Number(doc.total_pence), 0);
  const vat = thisMonth.reduce((total, doc) => total + Number(doc.vat_pence ?? 0), 0);

  return (
    <div className="min-w-0 space-y-5">
      <FinanceNav active="documents" />
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <p className="max-w-2xl text-sm leading-6 text-[#5a5470] sm:text-base">
          Invoices, settlement statements, commission invoices and credit notes. Each is numbered once when the money
          moves and can&apos;t be edited; a mistake is put right with a credit note.
        </p>
        <IssueDocumentsButton />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        <StatCard hint="Customer invoices this month" label="Invoiced" value={formatMoney(sum("invoice"))} />
        <StatCard hint="Credit notes this month" label="Credited" value={formatMoney(sum("credit_note"))} />
        <StatCard hint="Commission invoices this month" label="Commission" value={formatMoney(sum("commission"))} />
        <StatCard
          hint={vatActive(settings) ? `Charged on documents this month` : settings.vat_number ? `Starts ${settings.vat_from || "when a date is set"}` : "Not VAT-registered yet"}
          label="VAT"
          value={formatMoney(vat)}
        />
      </div>
      <p className="text-xs text-[#6f6a82]">
        Model: {settings.supply_model === "agent" ? "disclosed agent (cleaners supply the clean)" : "principal (Mundoria supplies the clean)"} ·
        documents from {settings.documents_from} ·{" "}
        <Link className="font-medium text-primary hover:underline" href="/admin/settings#documents">
          Company and VAT settings
        </Link>
      </p>
      <DocumentsTable docs={docs} />
    </div>
  );
}
