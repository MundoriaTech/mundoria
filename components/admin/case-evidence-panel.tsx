"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { FileUpload } from "@/components/shared/file-upload";
import { useFeedback } from "@/components/shared/feedback-provider";

export function CaseEvidencePanel({
  evidenceUrls,
  entityId,
  entityKind,
}: {
  evidenceUrls: string[];
  entityId: string;
  entityKind: "incident" | "safety";
}) {
  const router = useRouter();
  const { error: showError, success } = useFeedback();
  const [pending, setPending] = useState(false);
  const endpoint =
    entityKind === "incident"
      ? `/api/admin/incidents/${entityId}`
      : `/api/admin/safety/${entityId}`;

  async function attach(url: string) {
    setPending(true);
    try {
      const response = await fetch(endpoint, {
        body: JSON.stringify({
          evidence_url: url,
        }),
        headers: { "Content-Type": "application/json" },
        method: entityKind === "incident" ? "PATCH" : "POST",
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        showError({
          description: result.error ?? "Try again.",
          title: "Couldn’t attach evidence",
        });
        return;
      }
      success({ kind: "done", note: "Photo linked to this case.", title: "Evidence added" });
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="font-semibold">Evidence</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Photos stay on the source case. Attachments use the shared message media
        bucket.
      </p>
      {evidenceUrls.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {evidenceUrls.map((url, index) => (
            <a
              className="rounded-full border border-[#EDEAF5] bg-[#fbf9ff] px-3 py-1 text-xs font-semibold text-[#524096] transition hover:border-[#524096]"
              href={url}
              key={url}
              rel="noreferrer"
              target="_blank"
            >
              File {index + 1}
            </a>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">No evidence yet.</p>
      )}
      <div className="mt-4">
        <FileUpload
          accept={["image/jpeg", "image/png", "image/webp", "application/pdf"]}
          bucket="message-media"
          disabled={pending}
          label="Attach evidence"
          maxSizeMb={8}
          onUpload={(result) => void attach(result.publicUrl)}
        />
      </div>
    </section>
  );
}
