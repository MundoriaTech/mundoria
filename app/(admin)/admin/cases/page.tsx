import { SupportCasesTable } from "@/components/admin/support-cases-table";
import { requireAdmin } from "@/lib/admin/auth";
import { canOpenSensitiveCase } from "@/lib/admin/sensitive-cases";
import { listSupportCases } from "@/lib/admin/support-cases";

export const dynamic = "force-dynamic";

export default async function AdminCasesPage({
  searchParams,
}: {
  searchParams: {
    category?: string;
    owner?: string;
    priority?: string;
    q?: string;
    status?: string;
  };
}) {
  const auth = await requireAdmin();
  const includeSensitive = Boolean(
    auth && canOpenSensitiveCase(auth.profile),
  );

  const status = searchParams.status ?? "queue";
  const priority = searchParams.priority ?? "all";
  const category = searchParams.category ?? "all";
  const owner =
    searchParams.owner === "mine" || searchParams.owner === "unassigned"
      ? searchParams.owner
      : "all";
  const q = searchParams.q ?? "";

  const cases = await listSupportCases({
    category,
    includeSensitive,
    owner,
    ownerId: auth?.user.id ?? null,
    priority,
    q,
    status,
  });

  return (
    <div className="min-w-0">
      <SupportCasesTable
        cases={cases}
        filters={{ category, owner, priority, q, status }}
      />
    </div>
  );
}
