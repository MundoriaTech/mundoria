"use client";

import * as Sentry from "@sentry/nextjs";
import { prepareDocumentUpload } from "@/lib/storage/prepare-document-upload";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ActionError } from "@/components/shared/action-error";
import { DatePickerField } from "@/components/shared/date-picker-field";
import { useFeedback } from "@/components/shared/feedback-provider";
import { SimpleSelect } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CleanerDocumentKind } from "@/lib/cleaner/document-reviews";
import { MAX_DOCUMENT_FILES, sanitiseCleanerUploadFileName } from "@/lib/cleaner/document-urls";
import {
  formatShareCode,
  MAX_RIGHT_TO_WORK_DOCUMENT_PAGES,
  normaliseShareCode,
  RIGHT_TO_WORK_SHARE_CODE_URL,
  RIGHT_TO_WORK_UPLOAD_HINTS,
  type RightToWorkRoute,
  VISA_TYPES,
} from "@/lib/cleaner/right-to-work";
import { createBrowserClient } from "@/lib/supabase/client";

/** Sections that take several files (all but the headshot). */
const MULTI_PAGE: CleanerDocumentKind[] = ["id", "dbs", "utr", "insurance"];

/**
 * Lets a cleaner replace a rejected, missing, pending or expired document
 * from their profile (or add right-to-work details). Only that item goes
 * back for review.
 */
export function ReplaceDocument({
  initial,
  kind,
  userId,
}: {
  initial?: {
    date_of_birth?: string | null;
    right_to_work_expires_on?: string | null;
    right_to_work_route?: RightToWorkRoute | null;
    right_to_work_share_code?: string | null;
    right_to_work_visa_type?: string | null;
  };
  kind: CleanerDocumentKind;
  userId: string;
}) {
  const router = useRouter();
  const { success } = useFeedback();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [expiry, setExpiry] = useState("");
  const [route, setRoute] = useState<RightToWorkRoute | "">(initial?.right_to_work_route ?? "");
  const [dob, setDob] = useState(initial?.date_of_birth ?? "");
  const [shareCode, setShareCode] = useState(initial?.right_to_work_share_code ?? "");
  const [rtwExpiry, setRtwExpiry] = useState(initial?.right_to_work_expires_on ?? "");
  const [visaType, setVisaType] = useState(initial?.right_to_work_visa_type ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      const supabase = createBrowserClient();
      const bucket = kind === "headshot" ? "avatars" : "cleaner-documents";
      const uploadFiles = async () => {
        const paths: string[] = [];
        for (let index = 0; index < files.length; index += 1) {
          // Phone photos (HEIC, or over 10 MB) become a readable JPEG first;
          // anything unusable gets a plain explanation, not a storage error.
          const prepared = await prepareDocumentUpload(files[index]);
          if (!prepared.ok) {
            setError(prepared.message);
            return null;
          }
          const file = prepared.file;
          if (kind === "headshot" && (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024)) {
            setError("Choose a photo that is 5 MB or smaller.");
            return null;
          }
          const safeName = sanitiseCleanerUploadFileName(file.name);
          const path = `${userId}/${kind}-replacement-${Date.now()}-${index + 1}-${safeName}`;
          let { error: uploadError } = await supabase.storage
            .from(bucket)
            .upload(path, file, { upsert: false });
          if (uploadError && /row-level security|unauthori|jwt|token|403|401/i.test(uploadError.message)) {
            // A stale browser session sends the upload unsigned and storage
            // refuses it. Refresh the session and try once more.
            await supabase.auth.refreshSession().catch(() => undefined);
            ({ error: uploadError } = await supabase.storage
              .from(bucket)
              .upload(path, file, { upsert: false }));
          }
          if (uploadError) {
            Sentry.captureMessage(`Cleaner document upload failed: ${uploadError.message}`, {
              extra: { kind, size: file.size, type: file.type },
              level: "warning",
            });
            setError(
              /mime|type/i.test(uploadError.message)
                ? "That file type isn't supported. Upload a PDF, or a photo (JPG or PNG)."
                : /size|exceed|large/i.test(uploadError.message)
                  ? "That file is over 10 MB. Upload a smaller file or a photo of each page."
                  : /row-level security|unauthori|jwt|token/i.test(uploadError.message)
                    ? "Your sign-in has expired. Sign out, sign back in, then upload the file again."
                    : uploadError.message || "Upload failed. Try again.",
            );
            return null;
          }
          paths.push(path);
        }
        return paths;
      };
      let body: Record<string, unknown>;
      if (kind === "right_to_work") {
        if (files.length > MAX_RIGHT_TO_WORK_DOCUMENT_PAGES) {
          setError(`Choose up to ${MAX_RIGHT_TO_WORK_DOCUMENT_PAGES} files.`);
          return;
        }
        const paths = await uploadFiles();
        if (!paths) return;
        body = {
          date_of_birth: dob,
          kind,
          paths,
          right_to_work_expires_on: rtwExpiry,
          right_to_work_route: route,
          right_to_work_share_code: shareCode,
          right_to_work_visa_type: visaType,
        };
      } else {
        if (!files.length) {
          setError("Choose a file to upload.");
          return;
        }
        if (files.length > MAX_DOCUMENT_FILES) {
          setError(`Choose up to ${MAX_DOCUMENT_FILES} files.`);
          return;
        }
        if (kind === "dbs" && !expiry) {
          setError("Enter the date your DBS certificate was issued.");
          return;
        }
        if (kind === "insurance" && !expiry) {
          setError("Enter the date your insurance expires.");
          return;
        }
        const paths = await uploadFiles();
        if (!paths) return;
        body = {
          kind,
          paths,
          ...(kind === "insurance" ? { expiry_date: expiry } : {}),
          ...(kind === "dbs" ? { issued_on: expiry } : {}),
        };
      }
      const response = await fetch("/api/cleaner/documents", {
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "Couldn’t send that. Try again.");
        return;
      }
      success({
        kind: "done",
        note: "Mundoria will review it and let you know.",
        title: "Sent for review",
      });
      setOpen(false);
      setFiles([]);
      router.refresh();
    } catch {
      setError("Couldn’t send the document. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button
        className="mt-2 h-9 rounded-full px-4 text-sm"
        onClick={() => setOpen(true)}
        type="button"
        variant="outline"
      >
        {kind === "right_to_work"
          ? "Add or update right to work"
          : kind === "headshot"
            ? "Upload a new profile photo for review"
            : "Upload a new one"}
      </Button>
    );
  }

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-[#ebe4da] bg-white p-3">
      {kind === "right_to_work" ? (
        <>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-[#1c133b]">How can you prove it?</span>
            <SimpleSelect
              className="h-11 rounded-xl"
              onChange={(value) => setRoute(value as RightToWorkRoute | "")}
              options={[
                { label: "British or Irish citizen (passport, or birth certificate + NI number)", value: "british_irish" },
                { label: "Share code (visa, eVisa or EU Settlement)", value: "share_code" },
              ]}
              placeholder="Choose…"
              value={route}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-[#1c133b]">Date of birth</span>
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
                <span className="mb-1 block font-medium text-[#1c133b]">Visa or immigration status</span>
                <SimpleSelect
                  className="h-11 rounded-xl"
                  onChange={setVisaType}
                  options={VISA_TYPES.map((type) => ({ label: type.label, value: type.value }))}
                  placeholder="Choose…"
                  value={visaType}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-[#1c133b]">Share code</span>
                <Input
                  maxLength={11}
                  onChange={(event) => setShareCode(normaliseShareCode(event.target.value))}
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
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-[#1c133b]">
                Upload your right to work (optional)
              </span>
              <Input
                accept="image/*,application/pdf"
                multiple
                onChange={(event) => setFiles(Array.from(event.target.files ?? []))}
                type="file"
              />
              <span className="mt-1 block text-xs text-[#5c5670]">
                {RIGHT_TO_WORK_UPLOAD_HINTS[route]} Up to {MAX_RIGHT_TO_WORK_DOCUMENT_PAGES} files.
              </span>
            </label>
          ) : null}
        </>
      ) : (
        <>
          <Input
            accept={kind === "headshot" ? "image/*" : "image/*,application/pdf"}
            multiple={MULTI_PAGE.includes(kind)}
            onChange={(event) => setFiles(Array.from(event.target.files ?? []))}
            type="file"
          />
          {MULTI_PAGE.includes(kind) ? (
            <p className="text-xs text-[#5c5670]">
              You can choose up to {MAX_DOCUMENT_FILES} files, for example the front and back or every page.
            </p>
          ) : null}
          {kind === "dbs" ? (
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-[#1c133b]">Date the certificate was issued</span>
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
              <span className="mb-1 block font-medium text-[#1c133b]">Insurance expiry date</span>
              <DatePickerField
                min={new Date().toISOString().slice(0, 10)}
                onChange={setExpiry}
                value={expiry}
              />
            </label>
          ) : null}
        </>
      )}
      {error ? <ActionError message={error} title="Couldn’t send this" /> : null}
      <div className="flex flex-wrap gap-2">
        <Button className="h-10 rounded-full px-4" disabled={busy} onClick={() => void submit()} type="button">
          {busy ? "Sending…" : "Send for review"}
        </Button>
        <Button
          className="h-10 rounded-full px-4"
          disabled={busy}
          onClick={() => setOpen(false)}
          type="button"
          variant="ghost"
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
