"use client";

import { useEffect, useState } from "react";
import type { SupportChannel, SupportItem, SupportMessage } from "@/lib/zoho/support";

export function ZohoSupportInbox() {
  const [channel,setChannel] = useState<SupportChannel>("desk");
  const [page,setPage] = useState(0);
  const [items,setItems] = useState<SupportItem[]>([]);
  const [more,setMore] = useState(false);
  const [selected,setSelected] = useState<SupportItem|null>(null);
  const [messages,setMessages] = useState<SupportMessage[]>([]);
  const [canReply,setCanReply] = useState(false);
  const [error,setError] = useState("");
  const [detailError,setDetailError] = useState("");
  const [loading,setLoading] = useState(true);
  const [text,setText] = useState("");
  const [sending,setSending] = useState(false);
  const [locked,setLocked] = useState(false);
  const [notice,setNotice] = useState("");
  const [refresh,setRefresh] = useState(0);
  const [threadPage,setThreadPage] = useState(0);
  const [moreMessages,setMoreMessages] = useState(false);
  const native = channel === "desk" ? "https://desk.zoho.com/agent/mundoria221/mundoria/tickets/list" : "https://salesiq.zoho.com/fadiorabosoye";

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const r = await fetch(`/api/admin/zoho-support?channel=${channel}&page=${page}`,{signal:controller.signal});
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || "Could not load Zoho");
        setItems(data.items);setMore(data.more);setError("");
      } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Could not load Zoho"); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }
    setLoading(true);void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); },30000);
    return () => {controller.abort();clearInterval(timer);};
  },[channel,page,refresh]);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    async function load() {
      try {
        const r = await fetch(`/api/admin/zoho-support?channel=${channel}&id=${selected!.id}&page=${threadPage}`,{signal:controller.signal});
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || "Could not load conversation");
        setMessages(data.messages);setCanReply(data.canReply);setMoreMessages(data.more);setDetailError("");
      } catch(e) { if (!controller.signal.aborted) {setDetailError(e instanceof Error ? e.message : "Could not load conversation");setCanReply(false);} }
    }
    void load();const timer = setInterval(() => {if (!document.hidden) void load();},30000);
    return () => {controller.abort();clearInterval(timer);};
  },[selected,channel,threadPage,refresh]);
  function select(item:SupportItem) {setSelected(item);setMessages([]);setCanReply(false);setText("");setLocked(false);setNotice("");setThreadPage(0);setDetailError("");}
  async function reply() {
    if (!selected || sending || locked || !text.trim()) return;
    setSending(true);setNotice("");
    // Retain the action id for the request. An uncertain response locks the
    // composer so a second click cannot create a duplicate message.
    try {
      const r = await fetch("/api/admin/zoho-support",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({channel,id:selected.id,text:text.trim(),actionId:crypto.randomUUID()})});
      const data = await r.json();
      if (!r.ok) {if (data.uncertain) setLocked(true);throw new Error(data.error || "Reply was not accepted");}
      setText("");setNotice("Zoho accepted your reply. This does not confirm delivery.");setRefresh(v=>v+1);
    } catch(e) {setLocked(true);setNotice(`${e instanceof Error ? e.message : "Connection interrupted"}. Check the conversation in Zoho before sending again.`);}
    finally {setSending(false);}
  }
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center gap-3">
      {(["desk","salesiq"] as const).map(c=><button key={c} className={`rounded-xl border px-4 py-2 ${channel===c?"bg-black text-white":"bg-white"}`} onClick={()=>{setChannel(c);setPage(0);setSelected(null);setItems([]);setMessages([]);setText("");setNotice("");}}>{c==="desk"?"Support tickets":"Website chats"}</button>)}
      <a href={native} target="_blank" rel="noreferrer" className="underline">Open in Zoho</a>
      <button className="rounded-xl border px-3 py-2" onClick={()=>setRefresh(v=>v+1)}>Refresh</button>
    </div>
    <p className="text-sm text-slate-600">{channel==="desk"?"Tickets created from website chats also appear here. A ticket reply is an email; use Website chats to reply inside the live widget.":"Pick up or transfer a chat in Zoho when needed. Replies here use the connected Zoho operator account."} Updates refresh every 30 seconds.</p>
    {error&&<p role="alert" className="rounded-xl bg-amber-50 p-4">Zoho could not be loaded: {error.replaceAll("_"," ").toLowerCase()}. Use Open in Zoho while the connection is being checked.</p>}
    <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
      <section aria-label="Conversations" className="space-y-2">
        {loading&&<p>Loading conversations…</p>}
        {!loading&&!error&&!items.length&&<p>No conversations on this page.</p>}
        {items.map(item=><button key={item.id} onClick={()=>select(item)} className={`w-full rounded-xl border p-4 text-left ${selected?.id===item.id?"border-black bg-slate-50":"bg-white"}`}><p className="font-medium">{item.title}</p><p className="text-sm">{item.name || item.email || "Website visitor"}</p><p className="text-xs text-slate-500">{item.status}</p></button>)}
        <div className="flex gap-3"><button disabled={page===0} onClick={()=>setPage(p=>p-1)} className="disabled:opacity-40">Previous</button><span>Page {page+1}</span><button disabled={!more} onClick={()=>setPage(p=>p+1)} className="disabled:opacity-40">Next</button></div>
      </section>
      <section className="min-w-0 space-y-4 rounded-2xl border bg-white p-5" aria-label="Selected conversation">
        {!selected?<p>Select a conversation to read and reply.</p>:<>
          <h2 className="text-lg font-semibold">{selected.title}</h2><p className="text-sm">{selected.email} · {selected.status}</p>
          {detailError&&<p role="alert">Conversation could not be loaded: {detailError}</p>}
          <div className="max-h-[520px] space-y-4 overflow-auto">{messages.map(m=><article key={m.id} className="rounded-xl bg-slate-50 p-3"><p className="text-xs font-semibold">{m.author || m.direction || "Message"}</p><p className="whitespace-pre-wrap break-words text-sm">{m.text}</p></article>)}</div>
          {channel==="desk"?<div className="flex gap-4"><button disabled={threadPage===0} onClick={()=>setThreadPage(p=>p-1)}>Newer messages</button><button disabled={!moreMessages} onClick={()=>setThreadPage(p=>p+1)}>Older messages</button></div>:moreMessages&&<p className="text-xs">Showing the newest 100 messages. Open in Zoho for earlier history and attachments.</p>}
          <label className="block text-sm font-medium" htmlFor="zoho-reply">{channel==="desk"?"Email reply to this customer":"Live chat reply"}</label>
          <textarea id="zoho-reply" value={text} onChange={e=>setText(e.target.value)} maxLength={6000} rows={4} disabled={!canReply||locked||sending} className="w-full rounded-xl border p-3 disabled:bg-slate-100" />
          {!canReply&&<p className="text-sm text-slate-600">Reply access is not available here yet. Use Open in Zoho.</p>}
          <button onClick={()=>void reply()} disabled={!canReply||locked||sending||!text.trim()} className="rounded-xl bg-black px-4 py-2 text-white disabled:opacity-40">{sending?"Sending…":channel==="desk"?"Send email reply":"Send chat reply"}</button>
          {notice&&<p role="status" className="text-sm">{notice}</p>}
        </>}
      </section>
    </div>
  </div>;
}
