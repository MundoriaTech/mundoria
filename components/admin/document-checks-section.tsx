"use client";

import { useState, type ReactNode } from "react";

import type { DocumentReceipts } from "@/lib/cleaner/document-receipts";
import { DocumentViewerButton } from "@/components/admin/document-viewer";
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
  draftUploads,
  receipts,
  additionalFiles,
  additionalUtrProof,
  items,
  meta,
  taxReferenceDetail,
  taxReferenceFacts,
}: {
  cleanerId: string;
  receipts?: DocumentReceipts;
  /** Undefined for submitted applications, null if draft storage was unavailable. */
  draftUploads?: Array<{ label: string; count: number }> | null;
  additionalFiles: DocFile[];
  /** Files for reference when NI already satisfies the tax check. */
  additionalUtrProof: DocFile[];
  items: CheckItem[];
  meta: Array<{ label: string; value: ReactNode }>;
  taxReferenceDetail: string;
  taxReferenceFacts: Array<{ label: string; value: string }>;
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
          {draftUploads !== undefined ? (
            <div className="mt-1 space-y-2 text-sm text-muted-foreground">
              <p>
                Application in draft. Files become available for review after
                submission.
              </p>
              {draftUploads === null ? (
                <p>
                  Couldn’t check draft uploads. Reload this page to try again.
                </p>
              ) : draftUploads.length ? (
                <>
                  <p>Draft uploads may include earlier versions.</p>
                  <ul className="list-disc pl-5">
                    {draftUploads.map(({ label, count }) => (
                      <li key={label}>
                        {label} ({count})
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p>No draft uploads found.</p>
              )}
            </div>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">
              Open each file before reviewing it. Include a reason for any
              replacement request.
            </p>
          )}
        </div>
        {draftUploads === undefined ? (
          <p className="text-xs text-muted-foreground">
            {items.filter((item) => item.status === "verified").length}/
            {items.length} checks verified
          </p>
        ) : null}
      </div>

      {draftUploads === undefined ? (
        <>
          <div className="mt-3 scroll-mt-24 rounded-lg bg-muted px-3 py-2 text-sm" id="tax-reference">
            <h3 className="font-medium">Tax reference</h3>
            <p className="text-muted-foreground">{taxReferenceDetail}</p>
            {taxReferenceFacts.length > 0 && (
              <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                {taxReferenceFacts.map(({ label, value }) => (
                  <div key={label}>
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="select-text font-semibold tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {additionalUtrProof.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span>UTR proof · No further review needed</span>
                <DocumentViewerButton files={additionalUtrProof} />
              </div>
            )}
          </div>
          <div className="mt-3 divide-y divide-border">
            {items.map((item) => (
              <DocumentReviewControls
                checkLink={item.checkLink}
                cleanerId={cleanerId}
                detail={item.detail}
                documents={item.documents}
                receipts={receipts?.[item.kind]}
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

          {additionalFiles.length ? (
            <div className="mt-3 space-y-2 border-t pt-3 text-sm">
              <h3 className="font-medium">Additional submitted files</h3>
              <p className="text-muted-foreground">
                Kept for reference. No approval needed.
              </p>
              {additionalFiles.map((file) => (
                <div
                  className="flex items-center justify-between gap-2"
                  key={file.label}
                >
                  <span>{file.label}</span>
                  <DocumentViewerButton files={[file]} />
                </div>
              ))}
            </div>
          ) : null}
        </>
      ) : null}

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
