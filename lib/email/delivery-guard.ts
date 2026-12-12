import { createAdminClient } from "@/lib/supabase/admin";

export async function claimLifecycleEmail(eventKey: string) {
  const db=createAdminClient();
  const r=await db.from("lifecycle_email_deliveries").insert({event_key:eventKey});
  if (!r.error) return {claimed:true,sent:false};
  if (r.error.code!=="23505") throw new Error("EMAIL_DEDUPLICATION_UNAVAILABLE");
  const existing=await db.from("lifecycle_email_deliveries").select("status,provider_id").eq("event_key",eventKey).single();
  if (existing.error) throw new Error("EMAIL_DEDUPLICATION_UNAVAILABLE");
  return {claimed:false,sent:existing.data.status==="sent",providerId:existing.data.provider_id as string|null};
}
export async function settleLifecycleEmail(eventKey:string,status:"sent"|"failed"|"uncertain",providerId?:string) {
  const r=await createAdminClient().from("lifecycle_email_deliveries").update({status,provider_id:providerId??null,updated_at:new Date().toISOString()}).eq("event_key",eventKey);
  if (r.error) throw new Error("EMAIL_DELIVERY_CHECKPOINT_FAILED");
}
