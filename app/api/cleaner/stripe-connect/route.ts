import { getRequestUser } from "@/lib/supabase/request-client";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";

import {
  buildCleanerExpressAccountCreateParams,
  isBankFocusedConnectAccount,
  syncCleanerConnectAccount,
} from "@/lib/stripe/cleaner-connect";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe/server";

export async function POST(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = createAdminClient();
  const [{ data: profile }, { data: cleaner }] = await Promise.all([
    admin
      .from("profiles")
      .select("email, full_name, phone, stripe_account_id")
      .eq("id", user.id)
      .single(),
    admin
      .from("cleaner_profiles")
      .select("onboarding_complete, status, stripe_onboarding_complete")
      .eq("id", user.id)
      .maybeSingle(),
  ]);

  if (
    !cleaner?.onboarding_complete ||
    (cleaner.status !== "certified" && cleaner.status !== "active")
  ) {
    return NextResponse.json(
      {
        error:
          "Connect Stripe after Mundoria approves your application. You’ll see payout setup on your dashboard.",
      },
      { status: 403 },
    );
  }

  let stripe;
  try {
    stripe = getStripe();
  } catch (error) {
    Sentry.captureException(error);

    return NextResponse.json(
      {
        error: "Payout setup is temporarily unavailable. Try again shortly.",
      },
      { status: 503 },
    );
  }

  let accountId = profile?.stripe_account_id as string | null;
  const identity = {
    email: profile?.email,
    fullName: profile?.full_name,
    phone: profile?.phone,
  };

  try {
    let account;
    if (!accountId) {
      account = await stripe.accounts.create(
        buildCleanerExpressAccountCreateParams({
          ...identity,
          userId: user.id,
        }),
        { idempotencyKey: `mundoria_cleaner_connect_${user.id}` },
      );
      accountId = account.id;
      const { error } = await admin
        .from("profiles")
        .update({ stripe_account_id: accountId })
        .eq("id", user.id);
      if (error) throw error;
    } else {
      account = await syncCleanerConnectAccount(stripe, accountId, identity);
    }

    // Read the result straight from Stripe rather than waiting for the
    // account.updated webhook, so a missed webhook never leaves a finished
    // cleaner stuck on "Connect Stripe".
    const stripeComplete = Boolean(account.details_submitted && account.payouts_enabled);
    if (stripeComplete !== Boolean(cleaner.stripe_onboarding_complete)) {
      await admin
        .from("cleaner_profiles")
        .update({ stripe_onboarding_complete: stripeComplete })
        .eq("id", user.id);
    }

    const session = await stripe.accountSessions.create({
      account: accountId,
      components: {
        account_management: {
          enabled: true,
          features: { external_account_collection: true },
        },
        account_onboarding: {
          enabled: true,
          features: { external_account_collection: true },
        },
        notification_banner: {
          enabled: true,
          features: { external_account_collection: true },
        },
      },
    });

    return NextResponse.json({
      bankFocused: isBankFocusedConnectAccount(account),
      clientSecret: session.client_secret,
      stripeComplete,
    });
  } catch (error) {
    Sentry.captureException(error);

    return NextResponse.json(
      {
        error: "Couldn’t open payout setup. Try again shortly. If it keeps happening, contact Mundoria support.",
      },
      { status: 503 },
    );
  }
}
