"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { clearPersonalBrowserData } from "@/lib/auth/clear-personal-data";
import { createBrowserClient } from "@/lib/supabase/client";

const CONFIRMATION = "DELETE";

type Stage = "closed" | "checking" | "blocked" | "confirm" | "deleting";

/** Profile → Account: the customer deletes their own account. */
export function DeleteAccountPanel() {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>("closed");
  const [message, setMessage] = useState<string | null>(null);
  const [typed, setTyped] = useState("");

  async function open() {
    setStage("checking");
    setMessage(null);
    try {
      const response = await fetch("/api/account/delete", { cache: "no-store" });
      const result = (await response.json()) as { allowed?: boolean; reason?: string; error?: string };
      if (!response.ok) throw new Error(result.error ?? "We couldn't check your account.");
      if (result.allowed) {
        setStage("confirm");
      } else {
        setMessage(result.reason ?? "Your account can't be deleted right now.");
        setStage("blocked");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "We couldn't check your account.");
      setStage("blocked");
    }
  }

  async function remove() {
    if (typed.trim().toUpperCase() !== CONFIRMATION) return;
    setStage("deleting");
    setMessage(null);
    try {
      const response = await fetch("/api/account/delete", {
        body: JSON.stringify({ confirm: typed }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "We couldn't delete your account.");
      await createBrowserClient().auth.signOut().catch(() => undefined);
      clearPersonalBrowserData();
      router.replace(
        `/login?${new URLSearchParams({ message: "Your Mundoria account has been deleted." })}`,
      );
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "We couldn't delete your account.");
      setStage("confirm");
    }
  }

  if (stage === "closed" || stage === "checking") {
    return (
      <button
        className="mx-auto min-h-10 px-3 text-[13.5px] font-semibold text-[#6B6B70] underline-offset-4 transition hover:text-[#C0272D] hover:underline disabled:opacity-70"
        data-testid="delete-account-open"
        disabled={stage === "checking"}
        onClick={() => void open()}
        type="button"
      >
        {stage === "checking" ? "Checking your account…" : "Delete account"}
      </button>
    );
  }

  return (
    <div className="rounded-[14px] border-2 border-[#F1C9C6] bg-[#FEF7F6] p-4" data-testid="delete-account-panel">
      <p className="m-0 text-[15px] font-semibold text-[#1E1848]">Delete your account</p>
      {stage === "blocked" ? (
        <>
          <p className="m-0 mt-2 text-[13.5px] leading-[1.5] text-[#5F5F66]">{message}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              className="inline-flex min-h-10 items-center rounded-full border border-[#D4CCEA] bg-white px-4 text-[13.5px] font-semibold text-[#524096] no-underline transition hover:bg-[#ECE8F6]"
              href="/bookings"
            >
              View bookings
            </Link>
            <button
              className="min-h-10 px-3 text-[13.5px] font-semibold text-[#6B6B70]"
              onClick={() => setStage("closed")}
              type="button"
            >
              Close
            </button>
          </div>
        </>
      ) : (
        <>
          <ul className="m-0 mt-2 grid list-disc gap-1.5 pl-5 text-[13.5px] leading-[1.5] text-[#5F5F66]">
            <li>Your name, email, phone number, saved addresses and saved cards are erased.</li>
            <li>You won&rsquo;t be able to sign in or see past bookings again.</li>
            <li>We keep records of past bookings and payments, without your details, because the law requires it.</li>
            <li>This can&rsquo;t be undone.</li>
          </ul>
          <label className="mt-3 block text-[13px] font-semibold text-[#1E1848]" htmlFor="delete-account-confirm">
            Type {CONFIRMATION} to confirm
          </label>
          <input
            autoCapitalize="characters"
            autoComplete="off"
            className="mt-1.5 h-11 w-full rounded-[12px] border border-[#D9D5E3] bg-white px-3 text-[15px] tracking-[0.08em] text-[#1E1848] outline-none focus:border-[#C0272D]"
            data-testid="delete-account-confirm"
            id="delete-account-confirm"
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              // This sits inside the profile form: Enter must not save the profile.
              if (event.key === "Enter") {
                event.preventDefault();
                void remove();
              }
            }}
            spellCheck={false}
            value={typed}
          />
          {message ? (
            <p className="m-0 mt-2 text-[13px] font-medium text-[#C0272D]" role="alert">{message}</p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#C0272D] px-5 text-[14px] font-semibold text-white transition hover:bg-[#A11F25] disabled:opacity-50"
              data-testid="delete-account-submit"
              disabled={stage === "deleting" || typed.trim().toUpperCase() !== CONFIRMATION}
              onClick={() => void remove()}
              type="button"
            >
              {stage === "deleting" ? "Deleting…" : "Delete my account"}
            </button>
            <button
              className="min-h-11 px-3 text-[14px] font-semibold text-[#6B6B70]"
              disabled={stage === "deleting"}
              onClick={() => {
                setStage("closed");
                setTyped("");
                setMessage(null);
              }}
              type="button"
            >
              Keep my account
            </button>
          </div>
        </>
      )}
    </div>
  );
}
