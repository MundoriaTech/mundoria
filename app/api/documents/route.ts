import { NextResponse } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

export const dynamic = "force-dynamic";

/** The signed-in person's documents: invoices and credit notes for customers, statements for cleaners. */
export async function GET(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const bookingId = new URL(request.url).searchParams.get("booking");
  const admin = createAdminClient();
  const select = "id,doc_type,number,booking_id,issued_at,total_pence,vat_pence";
  let customerQuery = admin
    .from("financial_documents")
    .select(select)
    .eq("customer_id", user.id)
    .in("doc_type", ["invoice", "credit_note"]);
  let cleanerQuery = admin
    .from("financial_documents")
    .select(select)
    .eq("cleaner_id", user.id)
    .in("doc_type", ["settlement", "commission"]);
  if (bookingId) {
    customerQuery = customerQuery.eq("booking_id", bookingId);
    cleanerQuery = cleanerQuery.eq("booking_id", bookingId);
  }
  const [{ data: asCustomer }, { data: asCleaner }] = await Promise.all([
    customerQuery.order("issued_at", { ascending: false }).limit(500),
    cleanerQuery.order("issued_at", { ascending: false }).limit(500),
  ]);
  const documents = [...(asCustomer ?? []), ...(asCleaner ?? [])].map((doc) => ({
    ...doc,
    url: `/api/documents/${doc.id}`,
  }));
  return NextResponse.json({ documents });
}
