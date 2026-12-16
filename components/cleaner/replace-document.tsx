"use client";

import type { DocumentReceipt } from "@/lib/cleaner/document-receipts";
import { dbsRenewalDate, todayIso } from "@/lib/cleaner/document-due";
import { reportUpload } from "@/lib/cleaner/upload-activity";
import { prepareDocumentUpload } from "@/lib/storage/prepare-document-upload";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ActionError } from "@/components/shared/action-error";
import { DatePickerField } from "@/components/shared/date-picker-field";
import { useFeedback } from "@/components/shared/feedback-provider";
import { SimpleSelect } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  CLEANER_DOCUMENT_LABELS,
  type CleanerDocumentKind,
} from "@/lib/cleaner/document-reviews";
import {
  MAX_DOCUMENT_FILES,
  sanitiseCleanerUploadFileName,
} from "@/lib/cleaner/document-urls";
import {
  formatShareCode,
  MAX_RIGHT_TO_WORK_DOCUMENT_PAGES,
  normaliseShareCode,
  rightToWorkIssue,
  RIGHT_TO_WORK_SHARE_CODE_URL,
  RIGHT_TO_WORK_UPLOAD_HINTS,
  type RightToWorkRoute,
  VISA_TYPES,
} from "@/lib/cleaner/right-to-work";
import { createBrowserClient } from "@/lib/supabase/client";

type Props = {
  onPending: (active: boolean) => void;
  onSent: (files: DocumentReceipt[]) => void;
  initial?: {
    date_of_birth?: string | null;
    right_to_work_expires_on?: string | null;
    right_to_work_route?: RightToWorkRoute | null;
    right_to_work_share_code?: string | null;
    right_to_work_visa_type?: string | null;
  };
  kind: CleanerDocumentKind;
  userId: string;
};

export function ReplaceDocument(props: Props) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  if (open) {
    return (
      <UploadForm
        {...props}
        close={(submitted) => {
          props.onPending(false);
          setSent(submitted);
          setOpen(false);
        }}
      />
    );
  }
  return (
    <>
      {sent ? (
        <p role="status" className="mt-2 text-sm font-medium text-emerald-800">
          {CLEANER_DOCUMENT_LABELS[props.kind]} sent for review.
        </p>
      ) : null}
      <Button
        className="mt-2 h-9 rounded-full px-4 text-sm"
        onClick={() => setOpen(true)}
        type="button"
        variant="outline"
      >
        {props.kind === "right_to_work"
          ? "Add or update right to work"
          : props.kind === "headshot"
            ? "Upload a new profile photo for review"
            : "Upload a new one"}
      </Button>
    </>
  );
}

// Unmount the entire form on cancel so hidden files and dates cannot be reused.
function UploadForm({
  initial,
  kind,
  userId,
  onPending,
  onSent,
  close,
}: Props & {
  close: (submitted: boolean) => void;
}) {
  const router = useRouter();
  const { success } = useFeedback();
  const [files, setFiles] = useState<File[]>([]);
  const [expiry, setExpiry] = useState("");
  const [route, setRoute] = useState<RightToWorkRoute | "">(
    initial?.right_to_work_route ?? "",
  );
  const [dob, setDob] = useState(initial?.date_of_birth ?? "");
  const [shareCode, setShareCode] = useState(
    initial?.right_to_work_share_code ?? "",
  );
  const [rtwExpiry, setRtwExpiry] = useState(
    initial?.right_to_work_expires_on ?? "",
  );
  const [visaType, setVisaType] = useState(
    initial?.right_to_work_visa_type ?? "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const limit =
    kind === "headshot"
      ? 1
      : kind === "right_to_work"
        ? MAX_RIGHT_TO_WORK_DOCUMENT_PAGES
        : MAX_DOCUMENT_FILES;
  const [detailsChanged, setDetailsChanged] = useState(false);

  function fail(
    message: string,
    stage: "validation" | "session" | "storage" | "submission",
  ) {
    reportUpload({ action: "failed", kind, source: "profile", stage });
    setError(message);
  }

  function updateFiles(next: File[]) {
    setError(null);
    setFiles(next);
    onPending(next.length > 0 || detailsChanged);
    reportUpload({
      action: next.length ? "selected" : "cancelled",
      kind,
      source: "profile",
    });
  }

  const picker = (
    <label className="block cursor-pointer rounded-lg border border-[#524096] px-3 py-2 text-center text-sm font-medium text-[#312c79] focus-within:ring-2">
      {files.length
        ? limit === 1
          ? "Choose a different photo"
          : "Add more files"
        : limit === 1
          ? "Choose a photo"
          : "Choose files"}
      <input
        className="sr-only"
        accept={kind === "headshot" ? "image/*" : "image/*,application/pdf"}
        multiple={limit > 1}
        onChange={(event) => {
          const chosen = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (!chosen.length) return;
          const next = limit === 1 ? chosen : [...files, ...chosen];
          if (next.length > limit) {
            fail(
              `Choose up to ${limit} files. Your previous selection is unchanged.`,
              "validation",
            );
            return;
          }
          updateFiles(next);
        }}
        type="file"
      />
    </label>
  );

  async function submit() {
    setError(null);
    setBusy(true);
    let stage: "validation" | "session" | "storage" | "submission" =
      "validation";
    try {
      if (kind !== "right_to_work" && !files.length)
        return fail("Choose a file to upload.", stage);
      if (kind === "dbs") {
        if (!expiry || expiry > todayIso())
          return fail(
            "Enter the issue date shown on your DBS certificate.",
            stage,
          );
        const renewal = dbsRenewalDate(expiry);
        if (renewal && renewal <= todayIso())
          return fail(
            "This certificate has expired. Upload a new DBS check.",
            stage,
          );
      }
      if (kind === "insurance" && expiry <= todayIso())
        return fail("Enter a future insurance expiry date.", stage);
      const details = {
        date_of_birth: dob,
        right_to_work_expires_on: rtwExpiry,
        right_to_work_route: route,
        right_to_work_share_code: shareCode,
        right_to_work_visa_type: visaType,
      };
      if (kind === "right_to_work") {
        const issue = rightToWorkIssue(details);
        if (issue) return fail(issue, stage);
      }
      const preparedFiles: File[] = [];
      for (const selected of files) {
        const prepared = await prepareDocumentUpload(selected);
        if (!prepared.ok)
          return fail(selected.name + " — " + prepared.message, stage);
        const file = prepared.file;
        if (
          kind === "headshot" &&
          (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024)
        ) {
          return fail("Choose a photo that is 5 MB or smaller.", stage);
        }
        preparedFiles.push(file);
      }
      stage = "storage";
      const supabase = createBrowserClient();
      const bucket = kind === "headshot" ? "avatars" : "cleaner-documents";
      const paths: string[] = [];
      for (let index = 0; index < preparedFiles.length; index++) {
        const file = preparedFiles[index];
        const safeName = sanitiseCleanerUploadFileName(file.name);
        const path = `${userId}/${kind}-replacement-${Date.now()}-${index + 1}-${safeName}`;
        let { error: uploadError } = await supabase.storage
          .from(bucket)
          .upload(path, file, { upsert: false });
        if (
          uploadError &&
          /row-level security|unauthori|jwt|token|403|401/i.test(
            uploadError.message,
          )
        ) {
          // A stale browser session sends the upload unsigned and storage
          // refuses it. Refresh the session and try once more.
          await supabase.auth.refreshSession().catch(() => undefined);
          ({ error: uploadError } = await supabase.storage
            .from(bucket)
            .upload(path, file, { upsert: false }));
        }
        if (uploadError) {
          const expired =
            /row-level security|unauthori|jwt|token|403|401/i.test(
              uploadError.message,
            );
          return fail(
            expired
              ? "Your sign-in has expired. Sign in again and resend the file."
              : /mime|type/i.test(uploadError.message)
                ? "Choose a PDF or a JPG or PNG photo."
                : /size|exceed|large/i.test(uploadError.message)
                  ? "Choose a smaller file."
                  : "Upload failed. Check your connection and try again.",
            expired ? "session" : stage,
          );
        }
        paths.push(path);
      }
      stage = "submission";
      const body = {
        kind,
        paths,
        ...(kind === "right_to_work" ? details : {}),
        ...(kind === "insurance" ? { expiry_date: expiry } : {}),
        ...(kind === "dbs" ? { issued_on: expiry } : {}),
      };
      const response = await fetch("/api/cleaner/documents", {
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = await response.json().catch(() => null);
      if (
        !response.ok ||
        result?.success !== true ||
        !Array.isArray(result.receipts) ||
        result.receipts.length !== files.length
      ) {
        return fail(
          result?.error ??
            "We couldn’t confirm your submission. Refresh your profile to check before retrying.",
          response.status === 401 ? "session" : stage,
        );
      }
      onSent(result.receipts);
      success({
        kind: "done",
        note: "Mundoria will review it and let you know.",
        title: "Sent for review",
      });
      close(true);
      router.refresh();
    } catch {
      fail(
        "Couldn’t confirm the upload. Check your connection and try again.",
        stage,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset
      id={`upload-${kind}`}
      disabled={busy}
      className="mt-3 min-w-0 scroll-mt-24 space-y-3 rounded-xl border border-[#ebe4da] bg-white p-3"
      onChange={(event) => {
        if ((event.target as HTMLInputElement).type === "file") return;
        setDetailsChanged(true);
        onPending(true);
      }}
    >
      {kind === "right_to_work" ? (
        <>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-[#1c133b]">
              How can you prove it?
            </span>
            <SimpleSelect
              className="h-11 rounded-xl"
              onChange={(value) => {
                setRoute(value as RightToWorkRoute | "");
                setDetailsChanged(true);
                onPending(true);
                if (files.length) {
                  setFiles([]);
                  reportUpload({
                    action: "cancelled",
                    kind,
                    source: "profile",
                  });
                }
              }}
              options={[
                {
                  label:
                    "British or Irish citizen (passport, or birth certificate + NI number)",
                  value: "british_irish",
                },
                {
                  label: "Share code (visa, eVisa or EU Settlement)",
                  value: "share_code",
                },
              ]}
              placeholder="Choose…"
              value={route}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-[#1c133b]">
              Date of birth
            </span>
            <DatePickerField
              max={new Date().toISOString().slice(0, 10)}
              min="1920-01-01"
              onChange={setDob}
              value={dob}
            />
          </label>
          {route === "share_code" ? (
            <>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-[#1c133b]">
                  Visa or immigration status
                </span>
                <SimpleSelect
                  className="h-11 rounded-xl"
                  onChange={setVisaType}
                  options={VISA_TYPES.map((type) => ({
                    label: type.label,
                    value: type.value,
                  }))}
                  placeholder="Choose…"
                  value={visaType}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-[#1c133b]">
                  Share code
                </span>
                <Input
                  maxLength={11}
                  onChange={(event) =>
                    setShareCode(normaliseShareCode(event.target.value))
                  }
                  placeholder="W12 345 678"
                  value={formatShareCode(shareCode)}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-[#1c133b]">
                  Permission ends (leave empty if not time-limited)
                </span>
                <DatePickerField
                  min={new Date().toISOString().slice(0, 10)}
                  onChange={setRtwExpiry}
                  value={rtwExpiry}
                />
              </label>
              <a
                className="text-sm font-semibold text-[#312c79] underline"
                href={RIGHT_TO_WORK_SHARE_CODE_URL}
                rel="noreferrer"
                target="_blank"
              >
                Get a share code on GOV.UK
              </a>
            </>
          ) : null}
          {route ? (
            <div className="space-y-2 text-sm">
              <p>Right to work files (optional)</p>
              {picker}
              <p className="text-xs text-[#5c5670]">
                {RIGHT_TO_WORK_UPLOAD_HINTS[route]} Up to {limit} files.
              </p>
            </div>
          ) : null}
        </>
      ) : (
        <>
          {picker}
          {limit > 1 ? (
            <p className="text-xs text-[#5c5670]">
              Add up to {limit} files, together or one at a time. Include all
              pages, even if you only need to change one.
            </p>
          ) : null}
          {kind === "dbs" ? (
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-[#1c133b]">
                Date the certificate was issued
              </span>
              <DatePickerField
                max={new Date().toISOString().slice(0, 10)}
                min="2000-01-01"
                onChange={setExpiry}
                value={expiry}
              />
            </label>
          ) : null}
          {kind === "insurance" ? (
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-[#1c133b]">
                Insurance expiry date
              </span>
              <DatePickerField
                min={new Date().toISOString().slice(0, 10)}
                onChange={setExpiry}
                value={expiry}
              />
            </label>
          ) : null}
        </>
      )}
      {files.length > 0 ? (
        <div className="space-y-2">
          <p role="status" className="text-sm font-semibold text-[#312c79]">
            {busy ? "Sending…" : `${files.length} selected · Not sent yet`}
          </p>
          <ol className="space-y-1 text-sm">
            {files.map((file, index) => (
              <li
                key={index}
                className="flex items-center justify-between gap-2"
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {index + 1}. {file.name}
                </span>
                <button
                  type="button"
                  className="shrink-0 py-2 text-[#524096] underline"
                  aria-label={`Remove file ${index + 1}`}
                  onClick={() =>
                    updateFiles(files.filter((_, i) => i !== index))
                  }
                >
                  Remove
                </button>
              </li>
            ))}
          </ol>
          <p className="text-xs text-[#5c5670]">
            Send for review to replace the current files. Wait for confirmation
            before leaving.
          </p>
        </div>
      ) : null}
      {error ? (
        <ActionError message={error} title="Couldn’t send this" />
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          className="h-10 rounded-full px-4"
          disabled={busy || (kind !== "right_to_work" && !files.length)}
          onClick={() => void submit()}
          type="button"
        >
          {busy ? "Sending…" : "Send for review"}
        </Button>
        <Button
          className="h-10 rounded-full px-4"
          disabled={busy}
          onClick={() => {
            if (files.length)
              reportUpload({ action: "cancelled", kind, source: "profile" });
            close(false);
          }}
          type="button"
          variant="ghost"
        >
          Cancel
        </Button>
      </div>
    </fieldset>
  );
}
