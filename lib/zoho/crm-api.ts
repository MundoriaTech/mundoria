import { getAccessToken, invalidateCrmToken } from "@/lib/zoho/crm";
import { isPermanentZohoCode, ZohoPermanentError, zohoErrorCode, zohoFetch } from "@/lib/zoho/http";

export type CrmModule = "Contacts" | "Leads" | "Deals";
export type CrmRecord = Record<string, unknown> & { id?: string };
export class CrmRetryError extends Error {
  constructor(message: string, public retryAfterMs = 60_000) { super(message); }
}
export const SILENT_WRITE = { trigger: [], skip_feature_execution: [{ name: "cadences", action: "insert" }, { name: "cadences", action: "update" }] };

export async function crmRequest(path: string, method = "GET", body?: unknown, retried = false): Promise<Record<string, any>> {
  if (!/^\/(?:Contacts|Leads|Deals|settings\/fields|settings\/layouts)(?:[/?]|$)/.test(path)) throw new ZohoPermanentError("CRM_PATH_NOT_ALLOWED");
  const token = await getAccessToken();
  if (!token) throw new ZohoPermanentError("CRM_NOT_CONFIGURED");
  let response: Response;
  try {
    response = await zohoFetch(`${token.apiDomain}/crm/v8${path}`, {
      method, headers: { Authorization: `Zoho-oauthtoken ${token.accessToken}`, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch { throw new CrmRetryError("CRM_NETWORK_RETRY"); }
  if (response.status === 401 && !retried) { invalidateCrmToken(); return crmRequest(path,method,body,true); }
  if (response.status === 204) return { data: [] };
  const result = await response.json().catch(() => ({}));
  const failure = result?.data?.find?.((item: Record<string, unknown>) => item.status === "error") ?? result;
  if (!response.ok || failure.status === "error") {
    const code = zohoErrorCode(failure.code);
    if (response.status === 429 || response.status >= 500 || code === "TOO_MANY_REQUESTS") {
      const header = response.headers.get("retry-after");
      const delay = header ? (/^\d+$/.test(header) ? Number(header)*1000 : Date.parse(header)-Date.now()) : 60_000;
      throw new CrmRetryError(`CRM_${code}`,Math.max(60_000,Number.isFinite(delay) ? delay : 60_000));
    }
    const message = `CRM_${code}`;
    throw isPermanentZohoCode(code) || response.status === 401 || response.status === 403
      ? new ZohoPermanentError(message) : new CrmRetryError(message);
  }
  return result;
}

export type CrmField = { api_name: string; field_label?: string; data_type: string; unique?: object | null; pick_list_values?: Array<{actual_value: string; display_value: string}>; system_mandatory?: boolean };
export type CrmLayout = { id: string; name: string; sections?: Array<{fields?: CrmField[]}> };
export type CrmSchema = { fields: Map<string, CrmField>; layouts: CrmLayout[] };
const schemas = new Map<CrmModule,{expires:number; schema:CrmSchema}>();
export async function crmSchema(module: CrmModule): Promise<CrmSchema> {
  const cached=schemas.get(module); if(cached && cached.expires>Date.now()) return cached.schema;
  const [fields,layouts]=await Promise.all([
    crmRequest(`/settings/fields?module=${module}`), crmRequest(`/settings/layouts?module=${module}`),
  ]);
  if (!Array.isArray(fields.fields) || !Array.isArray(layouts.layouts)) throw new ZohoPermanentError("CRM_METADATA_UNAVAILABLE");
  const schema={fields:new Map<string,CrmField>(fields.fields.map((f:CrmField)=>[f.api_name,f])),layouts:layouts.layouts as CrmLayout[]};
  schemas.set(module,{expires:Date.now()+15*60_000,schema}); return schema;
}

/** Fields below come from the signed-in org's API Names screen (11 Dec 2026).
 * Runtime metadata additionally validates layout-specific picklist values. */
export function validateCrmRecord(schema: CrmSchema, record: CrmRecord, layoutName?: string) {
  const result={...record};
  const layout = layoutName ? schema.layouts.find(l=>l.name.toLowerCase()===layoutName.toLowerCase()) : schema.layouts.length===1 ? schema.layouts[0] : undefined;
  if (layoutName && !layout) throw new ZohoPermanentError(`CRM_LAYOUT_MISSING_${layoutName.toUpperCase()}`);
  if(layout) result.Layout={id:layout.id};
  const layoutFields = new Map(layout?.sections?.flatMap(s=>s.fields??[]).map(f=>[f.api_name,f])??[]);
  for(const [key,value] of Object.entries(result)) {
    if(value===undefined || value===null || value==='') { delete result[key]; continue; }
    if(key==='id' || key==='Layout') continue;
    const field=layoutFields.get(key)??schema.fields.get(key);
    if(!field) throw new ZohoPermanentError(`CRM_FIELD_MISSING_${key}`);
    if(field.data_type==='picklist') {
      const values=field.pick_list_values??schema.fields.get(key)?.pick_list_values??[];
      const found=values.find(v=>v.actual_value===value || v.display_value===value);
      if(!found) throw new ZohoPermanentError(`CRM_PICKLIST_MISMATCH_${key}`);
      result[key]=found.actual_value;
    }
  }
  return result;
}

export async function findCrmByKey(module: CrmModule, field: string, value: string) {
  if(!/^[A-Za-z_]+$/.test(field)) throw new ZohoPermanentError("CRM_INVALID_KEY");
  const escaped=value.replace(/[\\(),:]/g,'\\$&');
  const data=await crmRequest(`/${module}/search?${new URLSearchParams({criteria:`(${field}:equals:${escaped})`,per_page:'200'})}`);
  const rows=(data.data??[]) as CrmRecord[];
  if(data.info?.more_records || rows.length>1) throw new ZohoPermanentError("CRM_DUPLICATE_IDENTITY_REVIEW_REQUIRED");
  return rows[0]??null;
}

export function changedCrmFields(desired: CrmRecord, existing: CrmRecord) {
  return Object.fromEntries(Object.entries(desired).filter(([key,value])=>{
    if(value==null || value==='') return false;
    const old=existing[key];
    if(value && typeof value==='object' && 'id' in value) return (old as {id?:string}|null)?.id!==(value as {id:string}).id;
    if(typeof value==='number') return old==null || Number(old)!==value;
    if(typeof value==='string' && /^\d{4}-\d\d-\d\dT/.test(value) && typeof old==='string') return Date.parse(value)!==Date.parse(old);
    return JSON.stringify(old)!==JSON.stringify(value);
  }));
}
