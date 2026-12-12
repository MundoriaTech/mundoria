import Link from "next/link";

import { PaymentConsoleActions } from "@/components/admin/payment-console-actions";
import { humanize, ukDateTime } from "@/lib/admin/format";
import { extraTimeChargeBreakdown } from "@/lib/bookings/extra-time-totals";
import { formatMoney } from "@/lib/customer/services";
import { getBookingPaymentConsole } from "@/lib/payments/console";

/**
 * The booking's whole money picture (ADM-11.01): current charge,
 * authorised, captured, refunded, Stripe fee, still to collect, the
 * cleaner/platform split, authorisation attempts, and the payout link.
 */
export async function PaymentConsole({
  bookingId,
  canRefundMoney,
  extraTime,
  extraCleanerPence,
}: {
  bookingId: string;
  canRefundMoney: boolean;
  extraTime: Parameters<typeof extraTimeChargeBreakdown>[0] | null;
  extraCleanerPence: number | null;
}) {
  const data = await getBookingPaymentConsole(bookingId);
  if (!data) return null;

  const amounts = data.amounts;
  const extraCharges = extraTimeChargeBreakdown(extraTime ?? []);
  const hasExtraCharge = extraCharges.totalPence > 0;
  const originalOutstanding = data.auth.writeOffAt || ["released", "refunded"].includes(data.paymentStatus)
    ? 0
    : amounts.stillToCollectPence;
  const includesExtraTimeSplit = hasExtraCharge && extraCleanerPence !== null;
  const cleanerPence = amounts.cleanerPence + (includesExtraTimeSplit ? extraCleanerPence : 0);
  const platformPence = amounts.platformPence + (includesExtraTimeSplit ? extraCharges.totalPence - extraCleanerPence : 0);
  const extraChargeStatuses = [
    { amount: extraCharges.approvedPence, label: "awaiting collection" },
    { amount: extraCharges.chargedPence, label: "collected" },
    { amount: extraCharges.failedPence, label: "collection failed" },
  ].filter(({ amount }) => amount > 0);

  const figures: Array<{ label: string; value: string }> = [
    {
      label: extraTime === null ? "Original visit charge" : "Booking total",
      value: formatMoney(amounts.currentPence + extraCharges.totalPence),
    },
    {
      label: "Authorised (held)",
      value:
        amounts.authorisedPence !== null
          ? formatMoney(amounts.authorisedPence)
          : "—",
    },
    {
      label: extraTime === null ? "Original visit captured" : "Captured",
      value: formatMoney(amounts.capturedPence + extraCharges.chargedPence),
    },
    {
      label: hasExtraCharge || extraTime === null ? "Original visit refunded" : "Refunded",
      value: formatMoney(amounts.refundedPence),
    },
    {
      label: hasExtraCharge || extraTime === null ? "Original visit Stripe fee" : "Stripe fee",
      value:
        amounts.stripeFeePence !== null
          ? formatMoney(amounts.stripeFeePence)
          : "—",
    },
    {
      label: extraTime === null ? "Original visit still to collect" : "Still to collect",
      value: formatMoney(originalOutstanding + extraCharges.outstandingPence),
    },
  ];

  const authBits: string[] = [];
  if (data.auth.attemptsMax) {
    authBits.push(
      `Attempt ${data.auth.attemptsUsed} of ${data.auth.attemptsMax}`,
    );
  } else if (data.auth.attemptsUsed) {
    authBits.push(`${data.auth.attemptsUsed} authorisation attempt(s)`);
  }
  if (data.auth.windowOpensAt) {
    authBits.push(`window opens ${ukDateTime(data.auth.windowOpensAt)}`);
  }
  if (data.auth.deadlineAt) {
    authBits.push(`deadline ${ukDateTime(data.auth.deadlineAt)}`);
  }
  if (data.auth.nextAttemptAt) {
    authBits.push(`next try ${ukDateTime(data.auth.nextAttemptAt)}`);
  }
  if (data.auth.stopRetries) authBits.push("retries stopped");
  if (data.auth.captureAttemptsUsed) {
    authBits.push(
      `capture attempt ${data.auth.captureAttemptsUsed} of 3`,
    );
  }
  if (data.auth.captureNextAttemptAt) {
    authBits.push(
      `next capture retry ${ukDateTime(data.auth.captureNextAttemptAt)}`,
    );
  }
  if (data.auth.writeOffAt) {
    authBits.push(`written off ${ukDateTime(data.auth.writeOffAt)}`);
  }

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Payment</h2>
        <span className="rounded-full bg-[#f3f0fa] px-2 py-0.5 text-xs font-medium capitalize text-[#5a5470]">
          {humanize(data.paymentState)}
        </span>
        <span className="text-xs text-muted-foreground">
          Stripe status: {humanize(data.paymentStatus)}
          {data.intent ? ` · intent ${humanize(data.intent.status)}` : ""}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {figures.map((figure) => (
          <div className="rounded-lg bg-muted/50 p-3" key={figure.label}>
            <p className="text-xs font-medium text-muted-foreground">
              {figure.label}
            </p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums tracking-tight">
              {figure.value}
            </p>
          </div>
        ))}
      </div>
      {extraTime === null ? (
        <p className="mt-3 text-xs text-amber-700">
          Extra-time charges could not be loaded. Reload this booking for the full payment total.
        </p>
      ) : hasExtraCharge ? (
        <p className="mt-3 text-xs text-muted-foreground">
          Original visit {formatMoney(amounts.currentPence)} · Extra time {formatMoney(extraCharges.totalPence)}
          {" "}(separate charge: {extraChargeStatuses.map(({ amount, label }) => `${formatMoney(amount)} ${label}`).join(" · ")}).
        </p>
      ) : null}
      <p className="mt-3 text-xs text-muted-foreground">
        {extraTime === null || (hasExtraCharge && !includesExtraTimeSplit) ? "Original visit split" : "Split"}:
        {" "}cleaner {formatMoney(cleanerPence)} · platform {formatMoney(platformPence)}
        {data.payout ? (
          <>
            {" "}· payout {formatMoney(data.payout.amountPence)} (
            {humanize(data.payout.status)}
            {data.payout.transferredAt
              ? `, sent ${ukDateTime(data.payout.transferredAt)}`
              : ""}
            ){" "}
            <Link
              className="font-medium text-[#524096] hover:underline"
              href="/admin/payouts"
            >
              View payouts
            </Link>
          </>
        ) : (
          " · no payout yet"
        )}
      </p>

      {authBits.length || data.auth.lastFailureReason || data.auth.captureFailureReason ? (
        <div className="mt-3 rounded-lg border border-dashed p-3 text-sm">
          {authBits.length ? <p>{authBits.join(" · ")}</p> : null}
          {data.auth.lastFailureReason ? (
            <p className="mt-1 text-red-700">
              Last authorisation failure: {data.auth.lastFailureReason}
            </p>
          ) : null}
          {data.auth.captureFailureReason ? (
            <p className="mt-1 text-red-700">
              Capture failure: {data.auth.captureFailureReason}
            </p>
          ) : null}
        </div>
      ) : null}

      {data.attempts.length ? (
        <div className="mt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Authorisation attempts
          </p>
          <ul className="mt-2 divide-y text-sm">
            {data.attempts.map((attempt) => (
              <li
                className="flex flex-wrap items-baseline gap-x-3 py-1.5"
                key={attempt.attemptNumber}
              >
                <span className="font-medium">#{attempt.attemptNumber}</span>
                <span
                  className={
                    attempt.outcome === "succeeded"
                      ? "text-emerald-700"
                      : "text-red-700"
                  }
                >
                  {humanize(attempt.outcome)}
                </span>
                {attempt.attemptedAt ? (
                  <span className="text-muted-foreground">
                    {ukDateTime(attempt.attemptedAt)}
                  </span>
                ) : null}
                {attempt.declineCode ? (
                  <span className="text-muted-foreground">
                    {humanize(attempt.declineCode)}
                  </span>
                ) : null}
                {attempt.errorMessage ? (
                  <span className="text-muted-foreground">
                    {attempt.errorMessage}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-3 space-y-0.5 text-xs text-muted-foreground">
        {data.intent ? (
          <p className="break-all">
            Payment intent: <span className="font-mono">{data.intent.id}</span>
          </p>
        ) : null}
        {data.card.setupIntentId ? (
          <p className="break-all">
            Setup intent:{" "}
            <span className="font-mono">{data.card.setupIntentId}</span>
          </p>
        ) : null}
        <p>
          Card:{" "}
          {data.card.saved ? (
            <span className="break-all font-mono">
              {data.card.paymentMethodId}
            </span>
          ) : (
            "no card saved"
          )}
        </p>
        {data.stripeError ? (
          <p className="text-amber-700">
            Live Stripe data unavailable: {data.stripeError}
          </p>
        ) : null}
      </div>

      <PaymentConsoleActions
        actions={data.actions}
        bookingId={bookingId}
        canRefundMoney={canRefundMoney}
      />
    </section>
  );
}
