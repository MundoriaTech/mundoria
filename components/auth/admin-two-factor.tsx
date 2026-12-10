"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createBrowserClient } from "@/lib/supabase/client";

type Step =
  | { kind: "loading" }
  | { kind: "enroll"; factorId: string; qrCode: string; secret: string }
  | { kind: "verify"; factorId: string }
  | { kind: "error"; message: string };

const NOT_ENABLED =
  "Authenticator sign-in isn't switched on for Mundoria yet. In Supabase, open Authentication → Multi-Factor and enable Authenticator app (TOTP), then reload this page.";

/**
 * Remove unfinished authenticator setups. The server does it (reliable); the
 * browser's own unenroll is the fallback. Leftover setups meant an admin's
 * app could hold an older Mundoria entry whose codes never matched.
 */
async function clearPendingFactors(
  supabase: ReturnType<typeof createBrowserClient>,
  factors: Array<{ factor_type: string; id: string; status: string }>,
) {
  const pending = factors.filter(
    (factor) => factor.factor_type === "totp" && factor.status !== "verified",
  );
  if (!pending.length) return;
  const response = await fetch("/api/auth/mfa/clear-pending", { method: "POST" }).catch(
    () => null,
  );
  if (response?.ok) return;
  for (const factor of pending) {
    await supabase.auth.mfa.unenroll({ factorId: factor.id }).catch(() => undefined);
  }
}

const ENROLL_STORAGE_KEY = "mundoria-admin-totp-enroll";

type StoredEnroll = {
  factorId: string;
  qrCode: string;
  secret: string;
  userId: string;
};

function readStoredEnroll(userId: string): StoredEnroll | null {
  try {
    const raw = sessionStorage.getItem(ENROLL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredEnroll;
    if (
      parsed?.userId === userId &&
      parsed.factorId &&
      parsed.qrCode &&
      parsed.secret
    ) {
      return parsed;
    }
  } catch {
    // Ignore bad storage and start a fresh enrol.
  }
  return null;
}

function writeStoredEnroll(value: StoredEnroll) {
  try {
    sessionStorage.setItem(ENROLL_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Private mode / blocked storage: enroll still works for this page load.
  }
}

function clearStoredEnroll() {
  try {
    sessionStorage.removeItem(ENROLL_STORAGE_KEY);
  } catch {
    // no-op
  }
}

/**
 * Admins set up an authenticator app the first time, then enter a code from
 * it at every sign-in. Supabase marks the session aal2 once a code is
 * verified; the admin portal only opens for aal2 sessions.
 */
export function AdminTwoFactor({ redirectTo }: { redirectTo: string }) {
  const [step, setStep] = useState<Step>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Enrolling twice in parallel (React dev double-effects) races: the
  // first enrol wins and the second fails with an opaque error. Start once.
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    let cancelled = false;
    async function start() {
      const supabase = createBrowserClient();
      const { data: assurance } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assurance?.currentLevel === "aal2") {
        clearStoredEnroll();
        window.location.assign(redirectTo);
        return;
      }
      const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
      if (listError) {
        if (!cancelled) setStep({ kind: "error", message: listError.message });
        return;
      }
      const verified = factors?.totp?.[0];
      if (verified) {
        clearStoredEnroll();
        if (!cancelled) setStep({ kind: "verify", factorId: verified.id });
        return;
      }

      const {
        data: { user },
      } = await supabase.auth.getUser();
      const userId = user?.id ?? "";
      const cached = userId ? readStoredEnroll(userId) : null;
      const stillPending = (factors?.all ?? []).some(
        (factor) =>
          factor.id === cached?.factorId &&
          factor.factor_type === "totp" &&
          factor.status !== "verified",
      );
      // Reuse the same QR across reloads. Re-enrolling every visit invalidated
      // codes from an already-scanned authenticator entry.
      if (cached && stillPending) {
        if (!cancelled) {
          setStep({
            factorId: cached.factorId,
            kind: "enroll",
            qrCode: cached.qrCode,
            secret: cached.secret,
          });
        }
        return;
      }

      // Clear half-finished setups so a fresh QR code can be made.
      await clearPendingFactors(supabase, factors?.all ?? []);
      clearStoredEnroll();
      const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: `Mundoria admin ${new Date().toISOString().slice(0, 16)}`,
        issuer: "Mundoria",
      });
      if (cancelled) return;
      if (enrollError || !enrolled) {
        const raw = enrollError?.message ?? "";
        const message = raw && raw !== "{}" ? raw : "";
        setStep({
          kind: "error",
          message: /disabled|not enabled|mfa_totp_enroll_not_enabled/i.test(message)
            ? NOT_ENABLED
            : message || "Couldn't start the authenticator setup. Reload the page to try again.",
        });
        return;
      }
      const nextEnroll = {
        factorId: enrolled.id,
        kind: "enroll" as const,
        qrCode: enrolled.totp.qr_code,
        secret: enrolled.totp.secret,
      };
      if (userId) {
        writeStoredEnroll({
          factorId: nextEnroll.factorId,
          qrCode: nextEnroll.qrCode,
          secret: nextEnroll.secret,
          userId,
        });
      }
      setStep(nextEnroll);
    }
    void start();
    return () => {
      cancelled = true;
    };
  }, [redirectTo]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (step.kind !== "enroll" && step.kind !== "verify") return;
    setBusy(true);
    setError("");
    const { error: verifyError } = await createBrowserClient().auth.mfa.challengeAndVerify({
      code: code.replace(/\s+/g, ""),
      factorId: step.factorId,
    });
    setBusy(false);
    if (verifyError) {
      setError(
        /invalid|expired/i.test(verifyError.message)
          ? "That code didn't work. Delete every Mundoria entry in your authenticator app, then use “Get a new QR code” below and scan once."
          : verifyError.message,
      );
      setCode("");
      return;
    }
    clearStoredEnroll();
    // Record the sign-in for the team page's login history (ADM-23.02).
    // Fire-and-forget: it must never block getting into the portal.
    void fetch("/api/admin/session", { keepalive: true, method: "POST" }).catch(
      () => undefined,
    );
    // A full load so the server sees the upgraded session.
    window.location.assign(redirectTo);
  }

  async function restartEnroll() {
    setBusy(true);
    setError("");
    setCode("");
    clearStoredEnroll();
    const supabase = createBrowserClient();
    const { data: factors } = await supabase.auth.mfa.listFactors();
    await clearPendingFactors(supabase, factors?.all ?? []);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: `Mundoria admin ${new Date().toISOString().slice(0, 16)}`,
      issuer: "Mundoria",
    });
    setBusy(false);
    if (enrollError || !enrolled) {
      setStep({
        kind: "error",
        message:
          enrollError?.message ||
          "Couldn't make a new QR code. Sign out and try again.",
      });
      return;
    }
    const nextEnroll = {
      factorId: enrolled.id,
      kind: "enroll" as const,
      qrCode: enrolled.totp.qr_code,
      secret: enrolled.totp.secret,
    };
    if (user?.id) {
      writeStoredEnroll({
        factorId: nextEnroll.factorId,
        qrCode: nextEnroll.qrCode,
        secret: nextEnroll.secret,
        userId: user.id,
      });
    }
    setStep(nextEnroll);
  }

  async function signOut() {
    await createBrowserClient().auth.signOut();
    window.location.assign("/admin/login");
  }

  if (step.kind === "loading") {
    return <p className="text-sm text-[#5a5470]">Loading…</p>;
  }
  if (step.kind === "error") {
    return (
      <div className="space-y-4">
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{step.message}</p>
        <Button className="w-full" onClick={() => void signOut()} variant="outline">
          Sign out
        </Button>
      </div>
    );
  }

  return (
    <form className="space-y-5" onSubmit={submit}>
      {step.kind === "enroll" ? (
        <div className="space-y-3 text-sm text-[#1c133b]">
          <p className="font-semibold">Set up your authenticator app</p>
          <ol className="list-decimal space-y-1 pl-5 text-[#5a5470]">
            <li>
              Open an authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator or
              1Password.
            </li>
            <li>
              Remove any older Mundoria accounts in that app first, then add a
              new one and scan this code.
            </li>
            <li>Enter the 6-digit code shown for that new entry.</li>
          </ol>
          {/* Supabase returns the QR code as an SVG data URL. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            alt="QR code for your authenticator app"
            className="mx-auto h-48 w-48 rounded-lg border border-[#e8e0f4] bg-white p-2"
            src={step.qrCode}
          />
          <details className="text-xs text-[#5a5470]">
            <summary className="cursor-pointer">Can&apos;t scan it? Enter this key instead</summary>
            <code className="mt-2 block break-all rounded bg-[#f5f2fb] p-2 font-mono text-[#1c133b]">
              {step.secret}
            </code>
          </details>
        </div>
      ) : (
        <p className="text-sm text-[#5a5470]">Enter the 6-digit code from your authenticator app.</p>
      )}

      <Input
        aria-label="6-digit code"
        autoComplete="one-time-code"
        autoFocus
        inputMode="numeric"
        maxLength={7}
        onChange={(event) => setCode(event.target.value)}
        pattern="[0-9 ]*"
        placeholder="123456"
        value={code}
      />
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      <Button className="w-full" disabled={busy || code.replace(/\s+/g, "").length !== 6} type="submit">
        {busy ? "Checking…" : step.kind === "enroll" ? "Finish setup" : "Continue"}
      </Button>
      {step.kind === "enroll" ? (
        <button
          className="w-full text-sm font-medium text-[#6a45b8] hover:underline disabled:opacity-40"
          disabled={busy}
          onClick={() => void restartEnroll()}
          type="button"
        >
          Get a new QR code
        </button>
      ) : null}
      <p className="text-center text-xs text-[#5a5470]">
        Lost your phone? Ask another admin to reset your two-factor on the Team page.{" "}
        <button className="font-medium text-[#6a45b8] hover:underline" onClick={() => void signOut()} type="button">
          Sign out
        </button>
      </p>
    </form>
  );
}
