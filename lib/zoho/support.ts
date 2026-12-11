import { getAccessToken, invalidateCrmToken } from "@/lib/zoho/crm";
import { zohoFetch, zohoOrigin } from "@/lib/zoho/http";

type SupportRow = {
  id?: string; subject?: string; question?: string; status?: string; email?: string;
  contact?: { firstName?: string; lastName?: string; email?: string };
  visitor?: { name?: string; email?: string };
  departmentId?: string; department?: { id?: string };
  modifiedTime?: string; updated_time?: string; start_time?: string;
  author?: { name?: string }; sender?: { name?: string; type?: string };
  content?: string; summary?: string; message?: { text?: string };
  sendDateTime?: string; createdTime?: string; time?: string; direction?: string;
};
type SupportResponse = SupportRow & { data?: SupportRow[] | SupportRow; more_data_available?: boolean };
export type SupportChannel = "desk" | "salesiq";
export type SupportItem = { id: string; title: string; name: string; email: string; status: string; updatedAt: string };
export type SupportMessage = { id: string; author: string; text: string; at: string; direction: string };
export class SupportError extends Error {
  constructor(public code: string, public status = 502, public uncertain = false) { super(code); }
}
export function supportId(value: string) {
  if (!/^\d{1,19}$/.test(value)) throw new SupportError("INVALID_SUPPORT_ID", 400);
  return value;
}
export function supportOrigin(service: SupportChannel) {
  const raw = process.env[service === "desk" ? "ZOHO_DESK_ORIGIN" : "ZOHO_SALESIQ_ORIGIN"];
  if (!raw) throw new SupportError("SUPPORT_NOT_CONFIGURED", 503);
  const u = new URL(raw);
  const host = new RegExp(`^${service}\\.zoho\\.(?:com(?:\\.au|\\.cn)?|eu|in|jp|sa|uk|ca)$`);
  if (u.protocol !== "https:" || u.port || u.username || u.password || u.pathname !== "/" || u.search || u.hash || !host.test(u.hostname)) throw new SupportError("INVALID_SUPPORT_ORIGIN", 503);
  return u.origin;
}
export function supportPortal() {
  const portal = process.env.ZOHO_SALESIQ_PORTAL ?? "";
  if (!/^[a-z0-9_.]+$/.test(portal)) throw new SupportError("SUPPORT_NOT_CONFIGURED", 503);
  return portal;
}
let cached: { token: string; expires: number } | null = null;
let refreshing: Promise<string> | null = null;
async function supportToken(): Promise<string> {
  if (process.env.ZOHO_SUPPORT_USE_CRM_TOKEN === "true") {
    const token = await getAccessToken();
    if (!token) throw new SupportError("SUPPORT_NOT_CONFIGURED", 503);
    return token.accessToken;
  }
  if (cached && cached.expires > Date.now() + 60_000) return cached.token;
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const clientId = process.env.ZOHO_SUPPORT_CLIENT_ID;
    const secret = process.env.ZOHO_SUPPORT_CLIENT_SECRET;
    const refresh = process.env.ZOHO_SUPPORT_REFRESH_TOKEN;
    const accounts = process.env.ZOHO_SUPPORT_ACCOUNTS_URL;
    if (!clientId || !secret || !refresh || !accounts) throw new SupportError("SUPPORT_NOT_CONFIGURED", 503);
    const r = await zohoFetch(`${zohoOrigin(accounts, "accounts")}/oauth/v2/token`, {
      method: "POST", body: new URLSearchParams({client_id:clientId,client_secret:secret,refresh_token:refresh,grant_type:"refresh_token"}),
      headers: {"Content-Type":"application/x-www-form-urlencoded"},
    });
    const result = await r.json().catch(() => null);
    if (!r.ok || !result?.access_token) throw new SupportError("SUPPORT_AUTH_FAILED", 503);
    cached = {token:result.access_token,expires:Date.now() + Math.min(Number(result.expires_in) || 3600,3600)*1000};
    return cached.token;
  })();
  try { return await refreshing; } finally { refreshing = null; }
}
export async function supportRequest(channel: SupportChannel, path: string, method = "GET", body?: unknown, retry = false): Promise<SupportResponse> {
  if (!/^\/(?:tickets|conversations)(?:[/?]|$)/.test(path)) throw new SupportError("INVALID_SUPPORT_PATH", 400);
  const origin = supportOrigin(channel);
  const base = channel === "desk" ? "/api/v1" : `/api/v2/${supportPortal()}`;
  const orgId = channel === "desk" ? supportId(process.env.ZOHO_DESK_ORG_ID ?? "") : null;
  const token = await supportToken();
  let r: Response;
  try {
    r = await zohoFetch(`${origin}${base}${path}`, {method,
      headers: {Authorization:`Zoho-oauthtoken ${token}`,"Content-Type":"application/json",...(orgId?{orgId}:{})},
      ...(body?{body:JSON.stringify(body)}:{}),
    });
  } catch { throw new SupportError("SUPPORT_CONNECTION_FAILED",502,method !== "GET"); }
  // GET is safe to retry. Never replay a message after an ambiguous result.
  if (r.status === 401 && !retry && method === "GET") {
    cached = null; invalidateCrmToken(); return supportRequest(channel,path,method,body,true);
  }
  if (r.status === 204) return {data:[]};
  const result = await r.json().catch(() => null);
  if (!r.ok || !result || result.error || result.errorCode) {
    const code = r.status === 429 ? "SUPPORT_RATE_LIMITED" : [401,403].includes(r.status) ? "SUPPORT_ACCESS_DENIED" : "SUPPORT_REQUEST_FAILED";
    throw new SupportError(code,r.status === 429 ? 429 : 502,method !== "GET" && (r.status >= 500 || !result));
  }
  return result;
}
const string = (v: unknown) => typeof v === "string" ? v : "";
// Render as React text, never as provider HTML. Full attachments stay in Zoho.
export function supportText(v: unknown) {
  return string(v).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<[^>]*>/g,"").replace(/&nbsp;/g," ").replace(/&amp;/g,"&").slice(0,20000);
}
export function normalizeSupportItem(channel: SupportChannel, r: SupportRow): SupportItem {
  return {id:string(r.id),title:string(channel === "desk" ? r.subject : r.question) || "Conversation",
    name:channel === "desk" ? [r.contact?.firstName,r.contact?.lastName].filter(Boolean).join(" ") : string(r.visitor?.name),
    email:string(channel === "desk" ? r.email ?? r.contact?.email : r.visitor?.email),status:string(r.status),
    updatedAt:string(channel === "desk" ? r.modifiedTime : r.updated_time ?? r.start_time)};
}
export async function listSupport(channel: SupportChannel, page: number, status?: string) {
  let result: SupportResponse;
  if (channel === "desk") {
    const department = supportId(process.env.ZOHO_DESK_DEPARTMENT_ID ?? "");
    result = await supportRequest(channel,`/tickets?from=${page*20}&limit=20&departmentId=${department}&sortBy=-modifiedTime`);
  } else {
    const params = new URLSearchParams({page:String(page+1),limit:"20"});
    if (status && ["open","closed","waiting","connected","missed","end"].includes(status)) params.set("status",status);
    if (process.env.ZOHO_SALESIQ_DEPARTMENT_ID) params.set("department_id",supportId(process.env.ZOHO_SALESIQ_DEPARTMENT_ID));
    result = await supportRequest(channel,`/conversations?${params}`);
  }
  if (!Array.isArray(result.data)) throw new SupportError("SUPPORT_INVALID_RESPONSE");
  return {items:result.data.map((r:SupportRow) => normalizeSupportItem(channel,r)),more:result.more_data_available ?? result.data.length === 20};
}
export async function getSupportRecord(channel: SupportChannel, id: string) {
  supportId(id);
  const result = await supportRequest(channel,`/${channel === "desk" ? "tickets" : "conversations"}/${id}`);
  const r = channel === "desk" ? result : result.data;
  if (!r || Array.isArray(r) || !r.id) throw new SupportError("SUPPORT_INVALID_RESPONSE");
  const allowedDepartment = process.env[channel === "desk" ? "ZOHO_DESK_DEPARTMENT_ID" : "ZOHO_SALESIQ_DEPARTMENT_ID"];
  const actualDepartment = channel === "desk" ? r.departmentId : r.department?.id;
  if (allowedDepartment && String(actualDepartment) !== allowedDepartment) throw new SupportError("SUPPORT_DEPARTMENT_FORBIDDEN",403);
  return r;
}
export async function supportMessages(channel: SupportChannel, id: string, page = 0) {
  const r = await getSupportRecord(channel,id);
  // SalesIQ exposes directional transcript anchors; return the newest 100 and
  // a native link for older history. Desk threads have ordinary offset paging.
  const result = await supportRequest(channel,channel === "desk" ? `/tickets/${id}/threads?from=${page*50}&limit=50&sortBy=-sendDateTime` : `/conversations/${id}/messages?limit=100&from=bottom&include_question=true`);
  if (!Array.isArray(result.data)) throw new SupportError("SUPPORT_INVALID_RESPONSE");
  const messages: SupportMessage[] = result.data.map((m:SupportRow) => ({id:string(m.id),author:string(m.author?.name ?? m.sender?.name),
    text:supportText(channel === "desk" ? m.content ?? m.summary : m.message?.text) || "[Attachment or system message — open in Zoho]",
    at:string(channel === "desk" ? m.sendDateTime ?? m.createdTime : m.time),direction:string(m.direction ?? m.sender?.type)}));
  return {item:normalizeSupportItem(channel,r),messages,more:result.more_data_available ?? result.data.length === 50,
    canReply:process.env.ZOHO_SUPPORT_REPLIES_ENABLED === "true" && (channel !== "desk" || Boolean(r.email ?? r.contact?.email))};
}
export async function sendSupportReply(channel: SupportChannel, id: string, text: string) {
  if (process.env.ZOHO_SUPPORT_REPLIES_ENABLED !== "true") throw new SupportError("SUPPORT_REPLIES_DISABLED",403);
  if (!text.trim() || text.length > 6000) throw new SupportError("INVALID_REPLY",400);
  const r = await getSupportRecord(channel,id);
  if (channel === "salesiq") return supportRequest(channel,`/conversations/${id}/messages`,"POST",{text});
  const to = r.email ?? r.contact?.email;
  const from = process.env.ZOHO_DESK_FROM_EMAIL;
  const email = /^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$/;
  if (!email.test(to ?? "") || !email.test(from ?? "")) throw new SupportError("SUPPORT_REPLY_EMAIL_NOT_CONFIGURED",503);
  return supportRequest(channel,`/tickets/${id}/sendReply?sendImmediately=true`,"POST",{
    channel:"EMAIL",contentType:"plainText",content:text,to,fromEmailAddress:from,isPrivate:false,
  });
}
