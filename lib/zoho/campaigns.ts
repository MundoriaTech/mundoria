import { zohoErrorCode, zohoFetch, zohoOrigin } from "@/lib/zoho/http";

export type RebookCampaignConfig = {
  domain: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  listKey: string;
  workflowKey: string;
  triggerKey: string;
};

const allowedRegions = new Set(["com", "eu", "in", "com.au", "jp", "com.cn"]);

export async function connectRebookCampaign(config: RebookCampaignConfig) {
  if (!allowedRegions.has(config.domain)) throw new Error("Invalid Zoho Campaigns region");
  const accounts = zohoOrigin(`https://accounts.zoho.${config.domain}`, "accounts");
  const campaigns = `https://campaigns.zoho.${config.domain}/api/v1.1`;
  const tokenResponse = await zohoFetch(`${accounts}/oauth/v2/token`, {
    method: "POST",
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: "refresh_token",
      refresh_token: config.refreshToken,
    }),
  });
  const token = (await tokenResponse.json().catch(() => null)) as { access_token?: string } | null;
  if (!tokenResponse.ok || !token?.access_token) throw new Error("Zoho Campaigns token refresh failed");
  const headers = { Authorization: `Zoho-oauthtoken ${token.access_token}` };

  return {
    async activeRecipients(limit: number) {
      const params = new URLSearchParams({ listkey: config.listKey, resfmt: "JSON", status: "active", fromindex: "1", range: String(limit + 1) });
      const response = await zohoFetch(`${campaigns}/getlistsubscribers?${params}`, { headers });
      const result = (await response.json().catch(() => null)) as {
        code?: string | number;
        list_of_details?: { contact_email?: string }[];
        status?: string;
      } | null;
      if (!response.ok || String(result?.code) !== "0" || !Array.isArray(result?.list_of_details)) {
        throw new Error(`Zoho Campaigns pilot list could not be read (${response.status}, ${zohoErrorCode(result?.code)})`);
      }
      return new Set(result.list_of_details.map((contact) => contact.contact_email?.trim().toLowerCase()).filter(Boolean));
    },

    async trigger(email: string) {
      const params = new URLSearchParams({ details: JSON.stringify({ lead_email: email, triggerkey: config.triggerKey, listkey: config.listKey }) });
      const response = await zohoFetch(`${campaigns}/workflow/${encodeURIComponent(config.workflowKey)}/action/trigger?${params}`, {
        headers,
        method: "POST",
      });
      const result = (await response.json().catch(() => null)) as {
        code?: string | number;
        status?: string;
        triggered_leads?: string[];
        already_triggered?: string[];
        ignored_leads?: string[];
      } | null;
      if (!response.ok || String(result?.code) !== "200" || result?.status !== "success") {
        throw new Error(`Zoho Campaigns pilot trigger could not be confirmed (${response.status}, ${zohoErrorCode(result?.code)})`);
      }
      const includesEmail = (list: string[] | undefined) =>
        Array.isArray(list) && list.some((value) => typeof value === "string" && value.trim().toLowerCase() === email);
      if (includesEmail(result.triggered_leads) || includesEmail(result.already_triggered)) return "submitted";
      if (includesEmail(result.ignored_leads)) return "suppressed";
      throw new Error("Zoho Campaigns returned no outcome for the approved contact");
    },
  };
}
