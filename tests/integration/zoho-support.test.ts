import assert from "node:assert/strict";
import test from "node:test";
import { listSupport, supportMessages, sendSupportReply, supportOrigin, supportId, supportText, SupportError } from "../../lib/zoho/support";
import { invalidateCrmToken } from "../../lib/zoho/crm";

test("support bridge: native pagination, safe text, departmental access and no automatic send replay",async()=>{
  const original=globalThis.fetch,previous={...process.env};
  Object.assign(process.env,{ZOHO_SUPPORT_USE_CRM_TOKEN:"true",ZOHO_CLIENT_ID:"fixture",ZOHO_CLIENT_SECRET:"fixture",ZOHO_REFRESH_TOKEN:"fixture",ZOHO_ACCOUNTS_URL:"https://accounts.zoho.com",ZOHO_API_DOMAIN:"https://www.zohoapis.com",ZOHO_DESK_ORIGIN:"https://desk.zoho.com",ZOHO_DESK_ORG_ID:"123",ZOHO_DESK_DEPARTMENT_ID:"456",ZOHO_DESK_FROM_EMAIL:"support@fixture-mail.co.uk",ZOHO_SALESIQ_ORIGIN:"https://salesiq.zoho.com",ZOHO_SALESIQ_PORTAL:"fixture",ZOHO_SUPPORT_REPLIES_ENABLED:"true"});
  invalidateCrmToken();let sends=0,failSend=false,wrongDepartment=false;
  const response=(data:unknown)=>new Response(JSON.stringify(data),{headers:{"Content-Type":"application/json"}});
  globalThis.fetch=async(input,init)=>{
    const u=new URL(String(input));
    if(u.hostname==="accounts.zoho.com") return response({access_token:"fixture-token",api_domain:"https://www.zohoapis.com",expires_in:3600});
    assert.ok(["desk.zoho.com","salesiq.zoho.com"].includes(u.hostname));
    if(init?.method==="POST") {
      sends++;if(failSend) throw new Error("Synthetic timeout after acceptance");
      const data=JSON.parse(String(init.body));
      if(u.hostname==="desk.zoho.com") {assert.equal(data.to,"customer@fixture-mail.co.uk");assert.equal(data.contentType,"plainText");assert.equal(data.channel,"EMAIL");}
      else assert.deepEqual(data,{text:"Test reply"});
      return response({id:"999",data:{id:"999"}});
    }
    if(u.pathname.endsWith("/tickets")) {assert.equal(u.searchParams.get("from"),"20");assert.equal(new Headers(init?.headers).get("orgId"),"123");return response({data:[{id:"1",subject:"Synthetic ticket",status:"Open"}]});}
    if(u.pathname.endsWith("/conversations")) {assert.equal(u.searchParams.get("page"),"2");return response({data:[{id:"1",question:"Synthetic chat",visitor:{name:"Test"}}],more_data_available:true});}
    if(u.pathname.endsWith("/threads")) return response({data:[{id:"2",content:"<b>Hello</b><script>bad()</script>",author:{name:"Test"}}]});
    if(u.hostname==="desk.zoho.com") return response({id:"1",email:"customer@fixture-mail.co.uk",departmentId:wrongDepartment?"789":"456"});
    return response({data:{id:"1",question:"Test",visitor:{name:"Test"}}});
  };
  try {
    assert.equal((await listSupport("desk",1)).items.length,1);assert.equal((await listSupport("salesiq",1)).more,true);
    assert.equal((await supportMessages("desk","1")).messages[0].text,"Hello");
    await sendSupportReply("desk","1","Test reply");await sendSupportReply("salesiq","1","Test reply");assert.equal(sends,2);
    failSend=true;await assert.rejects(sendSupportReply("desk","1","Test reply"),(e:unknown)=>e instanceof SupportError&&e.uncertain);assert.equal(sends,3,"An uncertain POST must not be retried");
    wrongDepartment=true;await assert.rejects(supportMessages("desk","1"),/DEPARTMENT_FORBIDDEN/);
    assert.throws(()=>supportId("1/../../other"),/INVALID_SUPPORT_ID/);
    process.env.ZOHO_DESK_ORIGIN="https://desk.zoho.com.evil.invalid";assert.throws(()=>supportOrigin("desk"),/INVALID_SUPPORT_ORIGIN/);
    assert.equal(supportText('<img src="x" onerror="bad()">safe'),"safe");
  } finally {globalThis.fetch=original;for(const key of Object.keys(process.env)) if(!(key in previous)) delete process.env[key];Object.assign(process.env,previous);invalidateCrmToken();}
});
