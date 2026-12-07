import { CleanerSignupFlow } from "@/components/auth/cleaner-signup-flow";
import { getMarketingViewer } from "@/components/marketing/marketing-shell";
import { appRouteOrSetup, hasSupabasePublicConfig } from "@/lib/supabase/config";

export const metadata = {
  title: "Create cleaner account",
};

export default async function CleanerSignupPage() {
  const configured = hasSupabasePublicConfig();
  const bookingHref = appRouteOrSetup("/booking/new");
  const viewer = await getMarketingViewer();

  return <CleanerSignupFlow bookingHref={bookingHref} viewer={viewer} />;
}
