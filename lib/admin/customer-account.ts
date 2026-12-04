import { sendBrandedEmail } from "@/lib/email/send-email";
import { createAdminClient } from "@/lib/supabase/admin";

const LIVE_BOOKING_STATUSES = [
  "pending_match",
  "matched",
  "awaiting_payment",
  "confirmed",
  "cleaner_en_route",
  "in_progress",
  "awaiting_customer_confirmation",
  "disputed",
  "no_show",
] as const;

export async function assertCustomerCanBook(customerId: string) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("profiles")
    .select("restricted_at,closed_at,role")
    .eq("id", customerId)
    .maybeSingle();
  if (!data || data.role !== "customer") {
    throw new Error("Only customer accounts can create bookings.");
  }
  if (data.closed_at) {
    throw new Error("This account has been closed and cannot book.");
  }
  if (data.restricted_at) {
    throw new Error(
      "This account is restricted and cannot place new bookings. Contact support if you think this is a mistake.",
    );
  }
}

export async function countLiveCustomerBookings(customerId: string) {
  const admin = createAdminClient();
  const { count } = await admin
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("customer_id", customerId)
    .in("status", [...LIVE_BOOKING_STATUSES]);
  return count ?? 0;
}

export async function restrictCustomerAccount(input: {
  adminId: string;
  customerId: string;
  reason: string;
}) {
  const admin = createAdminClient();
  const { data: customer } = await admin
    .from("profiles")
    .select("id,closed_at,restricted_at,role")
    .eq("id", input.customerId)
    .maybeSingle();
  if (!customer || customer.role !== "customer") {
    throw new Error("Customer not found.");
  }
  if (customer.closed_at) {
    throw new Error("A closed account cannot be restricted.");
  }
  if (customer.restricted_at) {
    throw new Error("This account is already restricted.");
  }
  const now = new Date().toISOString();
  const { error } = await admin
    .from("profiles")
    .update({
      restricted_at: now,
      restricted_by: input.adminId,
      restricted_reason: input.reason.trim(),
    })
    .eq("id", input.customerId);
  if (error) throw new Error(error.message);
  return { restrictedAt: now };
}

export async function unrestrictCustomerAccount(input: {
  adminId: string;
  customerId: string;
  reason: string;
}) {
  const admin = createAdminClient();
  const { data: customer } = await admin
    .from("profiles")
    .select("id,restricted_at,role")
    .eq("id", input.customerId)
    .maybeSingle();
  if (!customer || customer.role !== "customer") {
    throw new Error("Customer not found.");
  }
  if (!customer.restricted_at) {
    throw new Error("This account is not restricted.");
  }
  const { error } = await admin
    .from("profiles")
    .update({
      restricted_at: null,
      restricted_by: null,
      restricted_reason: null,
    })
    .eq("id", input.customerId);
  if (error) throw new Error(error.message);
  return { unrestricted: true, reason: input.reason.trim() };
}

/** Scrub PII while keeping booking and finance history (ADM-08.02). */
export async function anonymiseCustomerAccount(input: {
  adminId: string;
  customerId: string;
  reason: string;
  sendEmail?: boolean;
}) {
  const admin = createAdminClient();
  const { data: customer } = await admin
    .from("profiles")
    .select("id,email,full_name,phone,role,closed_at,stripe_customer_id")
    .eq("id", input.customerId)
    .maybeSingle();
  if (!customer || customer.role !== "customer") {
    throw new Error("Customer not found.");
  }
  if (customer.closed_at) {
    throw new Error("This account is already closed.");
  }
  const live = await countLiveCustomerBookings(input.customerId);
  if (live > 0) {
    throw new Error(
      `Finish or cancel ${live} live booking${live === 1 ? "" : "s"} before closing this account.`,
    );
  }

  const closedAt = new Date().toISOString();
  const previousEmail = customer.email as string;
  const syntheticEmail = `closed+${input.customerId.replaceAll("-", "")}@mundoria.invalid`;

  const { error } = await admin
    .from("profiles")
    .update({
      avatar_url: null,
      closed_at: closedAt,
      closed_by: input.adminId,
      closed_reason: input.reason.trim(),
      email: syntheticEmail,
      full_name: "Closed account",
      onesignal_player_id: null,
      phone: null,
      phone_verified_at: null,
      referral_code: null,
      restricted_at: null,
      restricted_by: null,
      restricted_reason: null,
      stripe_customer_id: null,
    })
    .eq("id", input.customerId);
  if (error) throw new Error(error.message);

  await admin.from("addresses").update({ archived_at: closedAt }).eq("customer_id", input.customerId);
  await admin.from("favourite_cleaners").delete().eq("customer_id", input.customerId);

  try {
    await admin.auth.admin.updateUserById(input.customerId, {
      ban_duration: "876000h",
      email: syntheticEmail,
      user_metadata: { closed: true },
    });
  } catch {
    // Profile row is already scrubbed; auth ban is best-effort.
  }

  if (input.sendEmail !== false && previousEmail) {
    await sendBrandedEmail({
      data: {
        closedAt: new Date(closedAt).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "long",
          timeZone: "Europe/London",
          year: "numeric",
        }),
        email: previousEmail,
      },
      template: "auth.account_closed",
      to: previousEmail,
    }).catch(() => undefined);
  }

  return {
    closedAt,
    previousEmail,
    previousName: customer.full_name as string,
  };
}

export async function buildCustomerDataExport(customerId: string) {
  const admin = createAdminClient();
  const [
    { data: profile },
    { data: bookings },
    { data: addresses },
    { data: emails },
    { data: notifications },
    { data: favourites },
    { data: support },
    { data: notes },
  ] = await Promise.all([
    admin.from("profiles").select("*").eq("id", customerId).maybeSingle(),
    admin
      .from("bookings")
      .select("id,status,payment_status,service_type,scheduled_date,scheduled_start_time,amount_total,created_at,cancelled_at,cancellation_reason")
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false }),
    admin.from("addresses").select("*").eq("customer_id", customerId),
    admin
      .from("email_log")
      .select("id,template,subject,status,recipient_email,created_at,error")
      .eq("user_id", customerId)
      .order("created_at", { ascending: false })
      .limit(500),
    admin
      .from("notifications")
      .select("id,type,title,body,created_at,is_read")
      .eq("user_id", customerId)
      .order("created_at", { ascending: false })
      .limit(500),
    admin
      .from("favourite_cleaners")
      .select("cleaner_id,created_at")
      .eq("customer_id", customerId),
    admin
      .from("support_conversations")
      .select("id,status,subject,created_at,last_message_at")
      .eq("user_id", customerId),
    admin
      .from("customer_internal_notes")
      .select("id,body,created_at,created_by")
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false }),
  ]);

  if (!profile || profile.role !== "customer") {
    throw new Error("Customer not found.");
  }

  const bookingIds = (bookings ?? []).map((row) => row.id as string);
  const conversationIds = (support ?? []).map((row) => row.id as string);
  const [{ data: messages }, { data: supportMessages }] = await Promise.all([
    bookingIds.length
      ? admin
          .from("messages")
          .select("id,booking_id,sender_id,body,created_at")
          .in("booking_id", bookingIds)
          .order("created_at", { ascending: true })
          .limit(2000)
      : Promise.resolve({ data: [] }),
    conversationIds.length
      ? admin
          .from("support_messages")
          .select("id,conversation_id,sender_type,content,created_at")
          .in("conversation_id", conversationIds)
          .order("created_at", { ascending: true })
          .limit(2000)
      : Promise.resolve({ data: [] }),
  ]);

  return {
    addresses: addresses ?? [],
    bookings: bookings ?? [],
    emails: emails ?? [],
    exportedAt: new Date().toISOString(),
    favourites: favourites ?? [],
    internalNotes: notes ?? [],
    messages: messages ?? [],
    notifications: notifications ?? [],
    profile: {
      closed_at: profile.closed_at,
      created_at: profile.created_at,
      email: profile.email,
      full_name: profile.full_name,
      id: profile.id,
      phone: profile.phone,
      restricted_at: profile.restricted_at,
    },
    supportMessages: supportMessages ?? [],
    supportThreads: support ?? [],
  };
}

/**
 * Move history onto the winner and anonymise the loser.
 * Blocked when either account is restricted or closed.
 */
export async function mergeCustomerAccounts(input: {
  adminId: string;
  loserId: string;
  reason: string;
  winnerId: string;
}) {
  if (input.winnerId === input.loserId) {
    throw new Error("Pick two different accounts.");
  }
  const admin = createAdminClient();
  const { data: rows } = await admin
    .from("profiles")
    .select("id,email,full_name,role,restricted_at,closed_at")
    .in("id", [input.winnerId, input.loserId]);
  const winner = rows?.find((row) => row.id === input.winnerId);
  const loser = rows?.find((row) => row.id === input.loserId);
  if (!winner || winner.role !== "customer" || !loser || loser.role !== "customer") {
    throw new Error("Both accounts must be customers.");
  }
  if (winner.restricted_at || loser.restricted_at) {
    throw new Error("Unrestrict both accounts before merging.");
  }
  if (winner.closed_at || loser.closed_at) {
    throw new Error("Closed accounts cannot be merged.");
  }

  const liveLoser = await countLiveCustomerBookings(input.loserId);
  if (liveLoser > 0) {
    throw new Error(
      `The duplicate still has ${liveLoser} live booking${liveLoser === 1 ? "" : "s"}. Finish those first.`,
    );
  }

  await admin
    .from("bookings")
    .update({ customer_id: input.winnerId })
    .eq("customer_id", input.loserId);
  await admin
    .from("addresses")
    .update({ customer_id: input.winnerId })
    .eq("customer_id", input.loserId);
  await admin
    .from("booking_drafts")
    .update({ user_id: input.winnerId })
    .eq("user_id", input.loserId);
  await admin
    .from("email_log")
    .update({ user_id: input.winnerId })
    .eq("user_id", input.loserId);
  await admin
    .from("notifications")
    .update({ user_id: input.winnerId })
    .eq("user_id", input.loserId);
  await admin
    .from("support_conversations")
    .update({ user_id: input.winnerId })
    .eq("user_id", input.loserId);
  await admin
    .from("financial_documents")
    .update({ customer_id: input.winnerId })
    .eq("customer_id", input.loserId);
  await admin
    .from("customer_internal_notes")
    .update({ customer_id: input.winnerId })
    .eq("customer_id", input.loserId);
  await admin
    .from("leads")
    .update({ profile_id: input.winnerId })
    .eq("profile_id", input.loserId);

  const { data: loserFavourites } = await admin
    .from("favourite_cleaners")
    .select("cleaner_id")
    .eq("customer_id", input.loserId);
  for (const row of loserFavourites ?? []) {
    await admin.from("favourite_cleaners").upsert({
      cleaner_id: row.cleaner_id,
      customer_id: input.winnerId,
    });
  }
  await admin.from("favourite_cleaners").delete().eq("customer_id", input.loserId);

  const { data: loserBlocks } = await admin
    .from("blocked_pairs")
    .select("cleaner_id,reason")
    .eq("customer_id", input.loserId);
  for (const row of loserBlocks ?? []) {
    await admin.from("blocked_pairs").upsert({
      cleaner_id: row.cleaner_id,
      customer_id: input.winnerId,
      reason: row.reason,
    });
  }
  await admin.from("blocked_pairs").delete().eq("customer_id", input.loserId);

  await admin.from("customer_internal_notes").insert({
    body: `Merged duplicate account ${loser.email} (${input.loserId.slice(0, 8)}) into this profile. Reason: ${input.reason.trim()}`,
    created_by: input.adminId,
    customer_id: input.winnerId,
  });

  const { data: mergeRow, error: mergeError } = await admin
    .from("customer_account_merges")
    .insert({
      admin_id: input.adminId,
      loser_id: input.loserId,
      reason: input.reason.trim(),
      verification: {
        loserEmail: loser.email,
        loserName: loser.full_name,
        winnerEmail: winner.email,
        winnerName: winner.full_name,
      },
      winner_id: input.winnerId,
    })
    .select("id")
    .single();
  if (mergeError) throw new Error(mergeError.message);

  await anonymiseCustomerAccount({
    adminId: input.adminId,
    customerId: input.loserId,
    reason: `Merged into ${input.winnerId}: ${input.reason.trim()}`,
    sendEmail: true,
  });

  return { mergeId: mergeRow.id };
}
