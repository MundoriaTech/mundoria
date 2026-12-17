import {
  anonymiseCustomerAccount,
  countLiveCustomerBookings,
} from "@/lib/admin/customer-account";
import { getStripe } from "@/lib/stripe/server";
import { createAdminClient } from "@/lib/supabase/admin";

/** What the customer types to confirm, on the website and in the app. */
export const DELETE_ACCOUNT_CONFIRMATION = "DELETE";

export const DELETE_ACCOUNT_REASON = "Deleted by the customer from their account";

type AdminClient = ReturnType<typeof createAdminClient>;

/** Swappable for tests; production uses the real services. */
export type AccountDeletionDeps = {
  admin?: AdminClient;
  anonymise?: typeof anonymiseCustomerAccount;
  countLive?: typeof countLiveCustomerBookings;
  deleteStripeCustomer?: (id: string) => Promise<unknown>;
};

export type AccountDeletionCheck =
  | { allowed: true }
  | { allowed: false; reason: string };

/**
 * Can this person delete their own account right now?
 * Blocks live bookings (they would be left without a customer) and finished
 * cleans that have not been paid yet.
 */
export async function accountDeletionCheck(
  userId: string,
  deps: AccountDeletionDeps = {},
): Promise<AccountDeletionCheck> {
  const admin = deps.admin ?? createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("role,closed_at")
    .eq("id", userId)
    .maybeSingle();

  if (!profile) return { allowed: false, reason: "Account not found." };
  if (profile.closed_at) {
    return { allowed: false, reason: "This account has already been deleted." };
  }
  if (profile.role !== "customer") {
    return {
      allowed: false,
      reason:
        "Cleaner and staff accounts are closed by the Mundoria team. Contact support and we will help.",
    };
  }

  const live = await (deps.countLive ?? countLiveCustomerBookings)(userId);
  if (live > 0) {
    return {
      allowed: false,
      reason: `You have ${live} upcoming or open booking${live === 1 ? "" : "s"}. Cancel ${live === 1 ? "it" : "them"} or wait until ${live === 1 ? "it is" : "they are"} finished, then delete your account.`,
    };
  }

  const { count: unpaid } = await admin
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("customer_id", userId)
    .eq("status", "completed")
    .in("payment_status", ["unpaid", "held"]);
  if ((unpaid ?? 0) > 0) {
    return {
      allowed: false,
      reason:
        "A finished clean is still waiting for payment. Once it has been paid you can delete your account, or contact support for help.",
    };
  }

  return { allowed: true };
}

/**
 * The customer deletes their own account. Personal details are erased and
 * sign-in is blocked; bookings, payments and invoices stay (without the
 * person's details) because the law requires financial records to be kept.
 */
export async function deleteOwnCustomerAccount(
  userId: string,
  deps: AccountDeletionDeps = {},
) {
  const check = await accountDeletionCheck(userId, deps);
  if (!check.allowed) throw new Error(check.reason);

  const admin = deps.admin ?? createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("stripe_customer_id")
    .eq("id", userId)
    .maybeSingle();
  const stripeCustomerId = (profile?.stripe_customer_id as string | null) ?? null;

  const result = await (deps.anonymise ?? anonymiseCustomerAccount)({
    adminId: userId,
    customerId: userId,
    reason: DELETE_ACCOUNT_REASON,
    sendEmail: true,
  });

  // Things the admin close keeps but a deletion request should not.
  await Promise.allSettled([
    admin.from("booking_drafts").delete().eq("user_id", userId),
    admin.from("notifications").delete().eq("user_id", userId),
    admin.from("customer_internal_notes").insert({
      body: "The customer deleted their account themselves. Personal details were erased; booking and payment records were kept.",
      created_by: userId,
      customer_id: userId,
    }),
  ]);

  // Saved cards live at Stripe. Past payments and refunds stay intact there.
  if (stripeCustomerId) {
    try {
      await (deps.deleteStripeCustomer ??
        ((id: string) => getStripe().customers.del(id)))(stripeCustomerId);
    } catch {
      // Best effort: the profile no longer points at it either way.
    }
  }

  return { closedAt: result.closedAt };
}
