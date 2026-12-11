import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/auth";
import { adminRolesOf } from "@/types/auth";
import { listSupport, supportMessages, sendSupportReply, SupportError, supportId, type SupportChannel } from "@/lib/zoho/support";

export const dynamic = "force-dynamic";
const headers = {"Cache-Control":"no-store, private"};
async function permitted() {
  const auth = await requireAdmin();
  return auth && adminRolesOf(auth.profile).some(r => ["management","operations","support"].includes(r)) ? auth : null;
}
function channel(value: unknown): SupportChannel {
  if (value !== "desk" && value !== "salesiq") throw new SupportError("INVALID_CHANNEL",400);
  return value;
}
function failure(error: unknown) {
  const e = error instanceof SupportError ? error : new SupportError("SUPPORT_UNAVAILABLE");
  return NextResponse.json({error:e.code,uncertain:e.uncertain},{status:e.status,headers});
}
export async function GET(request: Request) {
  if (!await permitted()) return NextResponse.json({error:"Forbidden"},{status:403,headers});
  try {
    const q = new URL(request.url).searchParams;
    const c = channel(q.get("channel")); const id = q.get("id");
    const page = Math.max(0,Math.min(10000,Number.parseInt(q.get("page") ?? "0",10) || 0));
    return NextResponse.json(id ? await supportMessages(c,id,page) : await listSupport(c,page,q.get("status") ?? undefined),{headers});
  } catch (e) { return failure(e); }
}
export async function POST(request: Request) {
  const auth = await permitted();
  if (!auth) return NextResponse.json({error:"Forbidden"},{status:403,headers});
  if (request.headers.get("origin") !== new URL(request.url).origin) return NextResponse.json({error:"Invalid origin"},{status:403,headers});
  try {
    if (Number(request.headers.get("content-length") ?? 0) > 16000) throw new SupportError("INVALID_REPLY",400);
    const input = await request.json(); const c = channel(input.channel); const id = supportId(input.id);
    if (typeof input.text !== "string" || !input.text.trim() || input.text.length > 6000 || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(input.actionId ?? "")) throw new SupportError("INVALID_REPLY",400);
    const hash = createHash("sha256").update(JSON.stringify([c,id,input.text])).digest("hex");
    const claim = await auth.admin.from("zoho_support_actions").insert({id:input.actionId,admin_id:auth.user.id,channel:c,conversation_id:id,request_hash:hash});
    if (claim.error) {
      if (claim.error.code !== "23505") throw new SupportError("SUPPORT_AUDIT_UNAVAILABLE",503);
      const {data} = await auth.admin.from("zoho_support_actions").select("admin_id,request_hash,status").eq("id",input.actionId).single();
      if (!data || data.admin_id !== auth.user.id || data.request_hash !== hash) throw new SupportError("ACTION_CONFLICT",409);
      if (data.status === "accepted") return NextResponse.json({status:"accepted",duplicate:true},{headers});
      throw new SupportError("CHECK_ZOHO_BEFORE_RETRYING",409,true);
    }
    try {
      await sendSupportReply(c,id,input.text);
      const saved = await auth.admin.from("zoho_support_actions").update({status:"accepted",updated_at:new Date().toISOString()}).eq("id",input.actionId);
      if (saved.error) throw new SupportError("CHECK_ZOHO_BEFORE_RETRYING",409,true);
      return NextResponse.json({status:"accepted"},{headers});
    } catch (e) {
      const err = e instanceof SupportError ? e : new SupportError("SUPPORT_UNAVAILABLE",502,true);
      await auth.admin.from("zoho_support_actions").update({status:err.uncertain?"uncertain":"failed",error_code:err.code,updated_at:new Date().toISOString()}).eq("id",input.actionId);
      throw err;
    }
  } catch (e) { return failure(e); }
}
