import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { adminRolesOf } from "@/types/auth";
import { ZohoSupportInbox } from "@/components/admin/zoho-support-inbox";

export default async function ZohoInboxPage() {
  const auth = await requireAdmin();
  if (!auth || !adminRolesOf(auth.profile).some(r=>["management","operations","support"].includes(r))) return <p>You need a support, operations or management role to open this inbox.</p>;
  return <div className="space-y-6"><Link href="/admin/inbox" className="underline">Platform inbox</Link><h1 className="text-2xl font-semibold">Customer support</h1><ZohoSupportInbox /></div>;
}
