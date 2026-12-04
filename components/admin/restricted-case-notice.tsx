export function RestrictedCaseNotice({
  title = "Restricted case",
}: {
  title?: string;
}) {
  return (
    <div className="rounded-xl border border-dashed bg-card p-8 text-center">
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        This record is limited to management, support, and operations. Ask a
        teammate with access if you need to follow up.
      </p>
    </div>
  );
}
