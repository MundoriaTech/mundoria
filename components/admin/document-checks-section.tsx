"use client";

import { useState, type ReactNode } from "react";

import { DocumentReviewControls } from "@/components/admin/document-review-controls";
import type { CleanerDocumentKind } from "@/lib/cleaner/document-reviews";

type DocFile = {
  label: string;
  path: string | null;
  url: string | null;
};

type CheckItem = {
  checkLink?: { href: string; label: string } | null;
  detail: string;
  facts?: Array<{ label: string; value: string }>;
  reviewable?: boolean;
  documents: DocFile[];
  kind: CleanerDocumentKind;
  note?: string | null;
  status: string;
  workRestriction?: "unrestricted" | "restricted" | null;
  requireWorkRestriction?: boolean;
};

export function DocumentChecksSection({
  cleanerId,
  draftUploadCount,
  items,
  meta,
  taxReferenceDetail,
}: {
  cleanerId: string;
  /** Undefined for submitted applications, null if draft storage was unavailable. */
  draftUploadCount?: number | null;
  items: CheckItem[];
  meta: Array<{ label: string; value: ReactNode }>;
  taxReferenceDetail: string;
}) {
  const firstPending = items.find(
    (item) =>
      item.status === "pending" &&
      (item.reviewable || item.documents.some((doc) => Boolean(doc.url))),
  )?.kind;
  const [openKind, setOpenKind] = useState<CleanerDocumentKind | null>(
    firstPending ?? null,
  );

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-semibold">Checks & documents</h2>
          {draftUploadCount !== undefined ? (
            <div className="mt-1 space-y-1 text-sm text-muted-foreground">
              <p>Application draft. Documents are available for review once the cleaner submits the application.</p>
              {draftUploadCount === null ? (
                <p>Couldn’t check for draft uploads. Reload this page to try again.</p>
              ) : draftUploadCount > 0 ? (
                <p>{draftUploadCount === 100 ? "At least 100" : draftUploadCount} draft {draftUploadCount === 1 ? "file" : "files"} in private storage.</p>
              ) : null}
            </div>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">
              Open a file, then Review. Approve in one click. Add a reason if the cleaner needs to upload a replacement.
            </p>
          )}
        </div>
        {draftUploadCount === undefined ? (
          <p className="text-xs text-muted-foreground">
            {items.filter((item) => item.status === "verified").length}/
            {items.filter((item) => item.documents.some((doc) => Boolean(doc.url)))
              .length || items.length}{" "}
            uploaded approved
          </p>
        ) : null}
      </div>

      {draftUploadCount === undefined ? (
        <div className="mt-3 rounded-lg bg-muted px-3 py-2 text-sm">
          <span className="font-medium">Tax reference</span>
          <p className="text-muted-foreground">{taxReferenceDetail}</p>
        </div>
      ) : null}

      <div className="mt-3 divide-y divide-border">
        {items.map((item) => (
          <DocumentReviewControls
            checkLink={item.checkLink}
            cleanerId={cleanerId}
            detail={item.detail}
            documents={item.documents}
            facts={item.facts}
            key={item.kind}
            kind={item.kind}
            note={item.note}
            onToggle={() =>
              setOpenKind((current) =>
                current === item.kind ? null : item.kind,
              )
            }
            open={openKind === item.kind}
            requireWorkRestriction={item.requireWorkRestriction}
            reviewable={item.reviewable}
            status={item.status}
            workRestriction={item.workRestriction}
          />
        ))}
      </div>

      <dl className="mt-4 grid gap-3 border-t pt-4 text-sm sm:grid-cols-2">
        {meta.map((row) => (
          <div key={row.label}>
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="font-medium">{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
