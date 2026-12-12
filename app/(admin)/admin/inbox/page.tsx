import { fetchAllRows } from "@/lib/supabase/fetch-all";
import Link from "next/link";
import { SupportInboxList } from "@/components/admin/support-inbox";
import { createAdminClient } from "@/lib/supabase/admin";
import type { SupportConversationWithUser } from "@/types/support";

export default async function AdminInboxPage() {
  const { data, error } = await fetchAllRows((from, to) =>
    createAdminClient()
    .from("support_conversations")
    .select(
      "id,user_id,guest_token,guest_name,guest_email,status,subject,last_message_at,last_message_preview,unread_admin,unread_user,created_at,updated_at,user:profiles!support_conversations_user_id_fkey(id,full_name,email)",
    )
    .eq("status", "open")
    .order("last_message_at", { ascending: false })
      .range(from, to),
  );

  const conversations = ((data ?? []) as Array<
    SupportConversationWithUser & {
      user:
        | SupportConversationWithUser["user"]
        | NonNullable<SupportConversationWithUser["user"]>[];
    }
  >).map((row) => ({
    ...row,
    user: Array.isArray(row.user) ? row.user[0] ?? null : row.user,
  }));

  return (
    <div className="min-w-0">
      <div className="mb-5 rounded-xl border bg-white p-4"><Link href="/admin/inbox/zoho" className="font-medium underline">Open website chats and Zoho support tickets</Link><p className="mt-1 text-sm text-slate-600">Customer conversations from the SalesIQ widget and Desk are available in the Zoho inbox.</p></div>
      {error ? (
        <p className="text-sm text-[#9a3412]">
          Inbox could not be loaded yet. Apply the latest database migration
          (`support_conversations`) and refresh.
        </p>
      ) : (
        <SupportInboxList initial={conversations} />
      )}
    </div>
  );
}
