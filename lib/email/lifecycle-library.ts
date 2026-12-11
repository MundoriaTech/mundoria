import library from "@/lib/email/lifecycle-content.json";

/** Reviewed source content; importing this library never enrolls or sends. */
export const LIFECYCLE_EMAILS = library;
export function lifecycleCopy(id: string, values: Record<string,string>, actionUrl?: string) {
  const item = library.find(e=>e.id===id);
  if (!item) throw new Error("LIFECYCLE_TEMPLATE_UNKNOWN");
  const render = (source:string) => source.replace(/\{\{([a-z_]+)\}\}/g,(_,key:string)=>{
    if (!values[key]?.trim()) throw new Error(`LIFECYCLE_VALUE_REQUIRED_${key}`);
    return values[key];
  });
  if (item.actionLabel && !actionUrl) throw new Error("LIFECYCLE_ACTION_REQUIRED");
  if (actionUrl) {
    const url = new URL(actionUrl);
    if (url.protocol !== "https:" || !(url.hostname === "mundoria.co.uk" || url.hostname.endsWith(".mundoria.co.uk")) || url.username || url.password) throw new Error("LIFECYCLE_UNSAFE_ACTION");
  }
  return {subject:render(item.subject),body:render(item.body),actionLabel:item.actionLabel??undefined,actionUrl};
}
