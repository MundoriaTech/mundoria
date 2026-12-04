import { cookies } from "next/headers";
import { createServerComponentClient } from "@supabase/auth-helpers-nextjs";

import { SupportCasesTable } from "@/components/admin/support-cases-table";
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
  const supabase = createServerComponentClient({ cookies });
  const {
    data: { user },
  } = await supabase.auth.getUser();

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
    owner,
    ownerId: user?.id ?? null,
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
