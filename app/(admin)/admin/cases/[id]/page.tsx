import Link from "next/link";
import { notFound } from "next/navigation";

import { RestrictedCaseNotice } from "@/components/admin/restricted-case-notice";
import { SupportCaseActions } from "@/components/admin/support-case-actions";
import { requireAdmin } from "@/lib/admin/auth";
import { ukDateTime } from "@/lib/admin/format";
import {
  canOpenSensitiveCase,
  isSensitiveSupportCase,
  logSensitiveCaseView,
} from "@/lib/admin/sensitive-cases";
import { getSupportCase } from "@/lib/admin/support-cases";

export const dynamic = "force-dynamic";

export default async function AdminCaseDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const auth = await requireAdmin();
  const supportCase = await getSupportCase(params.id);
  if (!supportCase) notFound();

  if (
    isSensitiveSupportCase(supportCase) &&
    (!auth || !canOpenSensitiveCase(auth.profile))
  ) {
    return <RestrictedCaseNotice title="Restricted support case" />;
  }

  if (isSensitiveSupportCase(supportCase) && auth) {
    await logSensitiveCaseView({
      adminId: auth.user.id,
      category: supportCase.category,
      entityId: supportCase.id,
      entityType: "support_case",
    });
  }

  const user = auth?.user ?? null;

  const sourceLinks: { href: string; label: string }[] = [];
  if (supportCase.dispute_id) {
    sourceLinks.push({
      href: `/admin/disputes/${supportCase.dispute_id}`,
      label: "Open dispute",
    });
  }
  if (supportCase.support_conversation_id) {
    sourceLinks.push({
      href: `/admin/inbox/${supportCase.support_conversation_id}`,
      label: "Open inbox thread",
    });
  }
  if (supportCase.safety_alert_id) {
    sourceLinks.push({
      href: `/admin/safety/${supportCase.safety_alert_id}`,
      label: "Open safety alert",
    });
  }
  if (supportCase.incident_id) {
    sourceLinks.push({
      href: `/admin/incidents/${supportCase.incident_id}`,
      label: "Open incident",
    });
  }
  if (supportCase.booking_id) {
    sourceLinks.push({
      href: `/admin/booking/${supportCase.booking_id}`,
      label: "Open booking",
    });
  }
  if (supportCase.customer_id) {
    sourceLinks.push({
      href: `/admin/customer/${supportCase.customer_id}`,
      label: "Open customer",
    });
  }

  return (
    <div className="min-w-0 space-y-5 sm:space-y-6">
      <div>
        <p className="font-mono text-xs text-muted-foreground">
          {supportCase.reference}
        </p>
        <h1 className="mt-1 break-words text-2xl font-semibold tracking-tight sm:text-3xl">
          {supportCase.subject}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {supportCase.category} · {supportCase.priority} ·{" "}
          {supportCase.status.replaceAll("_", " ")}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric
          label="Customer"
          value={supportCase.customerName ?? supportCase.customerEmail ?? "—"}
        />
        <Metric label="Owner" value={supportCase.ownerName ?? "Unassigned"} />
        <Metric
          label="First response due"
          value={ukDateTime(supportCase.sla_first_response_due_at)}
        />
        <Metric
          label="Resolve due"
          value={ukDateTime(supportCase.sla_resolve_due_at)}
        />
      </div>

      <section className="rounded-xl border bg-card p-4 sm:p-5">
        <h2 className="font-semibold">Timeline</h2>
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Opened</dt>
            <dd>{ukDateTime(supportCase.created_at)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">First responded</dt>
            <dd>{ukDateTime(supportCase.first_responded_at)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Resolved</dt>
            <dd>{ukDateTime(supportCase.resolved_at)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Cleaner</dt>
            <dd>{supportCase.cleanerName ?? "—"}</dd>
          </div>
        </dl>
        {supportCase.resolution_summary ? (
          <p className="mt-4 whitespace-pre-wrap text-sm">
            {supportCase.resolution_summary}
          </p>
        ) : null}
      </section>

      {sourceLinks.length ? (
        <section className="rounded-xl border bg-card p-4 sm:p-5">
          <h2 className="font-semibold">Linked records</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Source queues stay authoritative for money, evidence, and
            conversation replies.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {sourceLinks.map((link) => (
              <Link
                className="rounded-full border border-[#EDEAF5] bg-[#fbf9ff] px-3 py-1 text-xs font-semibold text-[#524096] transition hover:border-[#524096]"
                href={link.href}
                key={link.href}
              >
                {link.label}
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {user ? (
        <SupportCaseActions
          caseId={supportCase.id}
          currentOwnerId={supportCase.owner_id}
          currentPriority={supportCase.priority}
          currentStatus={supportCase.status}
          selfId={user.id}
        />
      ) : null}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 break-words font-semibold">{value}</p>
    </div>
  );
}
