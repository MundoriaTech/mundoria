"use client";

import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { createBrowserClient } from "@/lib/supabase/client";

/**
 * Landing for deactivated admins (ADM-23.02): explains the lockout and
 * clears the local session so they are not bounced back into the portal.
 */
export default function DeactivatedPage() {
  useEffect(() => {
    void createBrowserClient().auth.signOut();
  }, []);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center px-6 py-16 text-center">
      <h1 className="text-2xl font-semibold text-[#1c133b]">
        Your admin access is switched off
      </h1>
      <p className="mt-3 text-sm leading-6 text-[#5a5470]">
        This account has been deactivated by a Mundoria manager, so it can no
        longer sign in to the admin portal. If you think this is a mistake,
        please contact a manager and they can switch it back on.
      </p>
      <Button
        className="mt-6"
        onClick={() => window.location.assign("/admin/login")}
        type="button"
      >
        Back to admin sign-in
      </Button>
    </main>
  );
}
