"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { AuthPhoneField } from "@/components/auth/auth-phone-field";
import { AuthSignupLegal } from "@/components/auth/auth-signup-legal";
import { FormField } from "@/components/auth/form-field";
import { FormStatus } from "@/components/auth/form-status";
import { PasswordRequirementsList } from "@/components/auth/password-requirements";
import { OAuthButton } from "@/components/auth/oauth-button";
import { passwordMeetsRequirements } from "@/lib/auth/password-requirements";
import {
  clearSignupEmail,
  readSignupEmail,
  rememberSignupEmail,
  SIGNUP_VERIFY_MESSAGE,
} from "@/lib/auth/signup-email-pending";
import {
  bookingCheckoutReturnPath,
  markBookingAuthReturn,
  rememberBookingCheckoutStep,
  syncBookingCheckoutUrl,
} from "@/lib/customer/booking-auth-return";
import { ActionError } from "@/components/shared/action-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import {
  nationalFromPhone,
  storedPhone,
} from "@/lib/auth/uk-phone";
import { trackCrmEvent } from "@/lib/analytics/crm-events";
import { createBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { isUserRole } from "@/types/auth";
import { getAttribution } from "@/lib/analytics/attribution";
import { authErrorReason, trackBookingAuth } from "@/lib/analytics/booking-auth-events";

export type BookingAuthMode = "ask" | "create" | "signin";

export function BookingAuthPrompt({
  hideTitle = false,
  initialEmail = "",
  initialVerifyPending = false,
  initialError = null,
  resumeToken = null,
  mode,
  onModeChange,
}: {
  hideTitle?: boolean;
  /** Prefill from the date-step “Where should we send your booking?” field. */
  initialEmail?: string;
  /** Landing from email-confirmation signup, open sign-in with success copy. */
  initialVerifyPending?: boolean;
  initialError?: string | null;
  resumeToken?: string | null;
  mode: BookingAuthMode;
  onModeChange: (mode: BookingAuthMode) => void;
}) {
  const router = useRouter();
  const returnPath = bookingCheckoutReturnPath(resumeToken);
  const [email, setEmail] = useState(() => initialEmail.trim().toLowerCase());
  const [fullName, setFullName] = useState("");
  const [nationalNumber, setNationalNumber] = useState("");
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [message, setMessage] = useState<string | null>(initialError);
  const [successMessage, setSuccessMessage] = useState<string | null>(
    initialVerifyPending ? SIGNUP_VERIFY_MESSAGE : null,
  );
  const [busy, setBusy] = useState(false);
  const autoResolvedRef = useRef(false);
  const passwordReady = passwordMeetsRequirements(password);

  useEffect(() => {
    const trimmed = initialEmail.trim().toLowerCase();
    if (trimmed && trimmed !== email) setEmail(trimmed);
  }, [email, initialEmail]);

  // Where people stop at this step: shown, tried, failed (why), or left.
  useEffect(() => {
    trackBookingAuth("gate_view", { mode, verify: initialVerifyPending });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per visit to this step
  }, []);

  useEffect(() => {
    if (!initialVerifyPending) return;
    const stored = readSignupEmail();
    if (stored) {
      setEmail(stored);
      clearSignupEmail();
    }
  }, [initialVerifyPending]);

  function setMode(next: BookingAuthMode) {
    setMessage(null);
    setSuccessMessage(null);
    setPasswordError(undefined);
    onModeChange(next);
  }

  async function resolveEmail(rawEmail: string) {
    const trimmed = rawEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setMessage("Enter a valid email address.");
      trackBookingAuth("email_checked", { result: "invalid" });
      return;
    }
    setEmail(trimmed);
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/auth/email-status", {
        body: JSON.stringify({ email: trimmed }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json()) as {
        error?: string;
        exists?: boolean;
        role?: string | null;
      };
      if (!response.ok) {
        throw new Error(result.error ?? "Unable to check that email.");
      }
      if (result.exists) {
        if (result.role && result.role !== "customer") {
          trackBookingAuth("email_checked", { result: "blocked" });
          setMessage(
            result.role === "cleaner"
              ? "Cleaner accounts can’t book. Use a customer email instead."
              : "This account can’t continue a booking. Use a customer email.",
          );
          return;
        }
        trackBookingAuth("email_checked", { result: "signin" });
        setMode("signin");
        return;
      }
      trackBookingAuth("email_checked", { result: "create" });
      setMode("create");
    } catch (error) {
      trackBookingAuth("email_checked", { result: "error" });
      setMessage(
        error instanceof Error ? error.message : "Unable to check that email.",
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    autoResolvedRef.current = false;
  }, [initialEmail]);

  // Date-step email already collected, skip re-asking and open create/sign-in.
  // If the customer taps “edit email”, autoResolvedRef stays true so ask stays editable.
  useEffect(() => {
    if (mode !== "ask" || autoResolvedRef.current) return;
    const trimmed = initialEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return;
    autoResolvedRef.current = true;
    void resolveEmail(trimmed);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot from date-step email
  }, [mode, initialEmail]);

  async function continueWithEmail(event: React.FormEvent) {
    event.preventDefault();
    await resolveEmail(email);
  }

  async function createAccount(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    setPasswordError(undefined);
    trackBookingAuth("signup_submit");
    const phone = storedPhone(nationalFromPhone(nationalNumber));
    if (phone.replace(/\D/g, "").length < 10) {
      trackBookingAuth("signup_error", { reason: "invalid_phone" });
      setMessage("Enter a valid phone number.");
      setBusy(false);
      return;
    }
    if (!passwordMeetsRequirements(password)) {
      trackBookingAuth("signup_error", { reason: "weak_password" });
      setPasswordError(
        "Use 8+ characters with uppercase, lowercase, a number, and a symbol.",
      );
      setBusy(false);
      return;
    }
    try {
      const response = await fetch("/api/auth/signup", {
        body: JSON.stringify({
          attribution: getAttribution(),
          email: email.trim(),
          full_name: fullName.trim(),
          marketing_opt_in: marketingOptIn,
          next: returnPath,
          password,
          phone,
          referral_code: "",
          role: "customer",
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json()) as {
        code?: string;
        error?: string;
        requiresEmailConfirmation?: boolean;
      };

      if (result.code === "email_taken") {
        trackBookingAuth("signup_error", { reason: "email_taken" });
        setMode("signin");
        setBusy(false);
        return;
      }

      if (!response.ok || result.error) {
        throw new Error(result.error ?? "Unable to create your account.");
      }

      // Booking signup auto-confirms, sign in immediately and stay on checkout.
      if (!result.requiresEmailConfirmation) {
        const supabase = createBrowserClient();
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
        if (signInError) {
          trackBookingAuth("signup_error", { reason: `after_signup_${authErrorReason(signInError.message)}` });
          rememberSignupEmail(email.trim());
          setPassword("");
          setSuccessMessage(
            "Account created. Enter your password to continue this booking.",
          );
          onModeChange("signin");
          return;
        }
        trackBookingAuth("signup_success");
        markBookingAuthReturn();
        // Pin checkout in the URL/storage, then refresh session in place so the
        // wizard does not rebuild history from earlier steps.
        syncBookingCheckoutUrl();
        router.refresh();
        return;
      }

      trackBookingAuth("signup_needs_confirm");
      rememberSignupEmail(email.trim());
      setPassword("");
      setPasswordError(undefined);
      setMessage(null);
      setSuccessMessage(SIGNUP_VERIFY_MESSAGE);
      onModeChange("signin");
    } catch (error) {
      trackBookingAuth("signup_error", {
        reason: authErrorReason(error instanceof Error ? error.message : null),
      });
      setMessage(
        error instanceof Error ? error.message : "Unable to create your account.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    trackBookingAuth("signin_submit");
    try {
      const supabase = createBrowserClient();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw new Error(error.message);

      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", data.user.id)
        .single();

      if (profile && isUserRole(profile.role) && profile.role !== "customer") {
        await supabase.auth.signOut();
        trackBookingAuth("signin_error", { reason: "not_customer" });
        setMessage(
          profile.role === "cleaner"
            ? "Cleaner accounts can’t book. Create or sign in with a customer account instead."
            : "This account can’t continue a booking. Use a customer account.",
        );
        setBusy(false);
        return;
      }

      trackBookingAuth("signin_success");
      trackCrmEvent("login_success", {
        action: "sign_in",
        customer_id: data.user.id,
      });
      markBookingAuthReturn();
      syncBookingCheckoutUrl();
      router.refresh();
    } catch (error) {
      trackBookingAuth("signin_error", {
        reason: authErrorReason(error instanceof Error ? error.message : null),
      });
      setMessage(error instanceof Error ? error.message : "Unable to sign in.");
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-sm">
      {!hideTitle ? (
        <>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            {mode === "ask"
              ? "Where should we send your booking?"
              : mode === "create"
                ? "Create your account"
                : "Sign in"}
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {mode === "ask"
              ? "Your selections are already saved. Enter your email to create an account or sign in."
              : mode === "create"
                ? "Save your details to finish this booking. You can manage cleans from your account anytime."
                : "Enter your password to continue this booking."}
          </p>
        </>
      ) : null}

      {mode === "ask" ? (
        <div className={cn("space-y-4", !hideTitle && "mt-6")}>
          {busy && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? (
            <p className="text-sm leading-6 text-muted-foreground">
              Checking {email}…
            </p>
          ) : (
            <>
              <form
                className="space-y-3"
                onSubmit={(event) => void continueWithEmail(event)}
              >
                <FormField htmlFor="booking-auth-email" label="Email" plain>
                  <Input
                    autoComplete="email"
                    id="booking-auth-email"
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder=" "
                    type="email"
                    value={email}
                  />
                </FormField>
                <Button className="h-11 w-full" disabled={busy} type="submit">
                  {busy ? "Checking…" : "Continue"}
                </Button>
              </form>

              <OAuthButton
                label="Use Google"
                next={returnPath}
                onBeforeRedirect={() => {
                  trackBookingAuth("oauth_start");
                  markBookingAuthReturn();
                  rememberBookingCheckoutStep();
                }}
                role="customer"
              />

              <button
                className="w-full text-center text-sm text-muted-foreground hover:text-foreground"
                onClick={() => setMode("signin")}
                type="button"
              >
                I already have an account
              </button>
            </>
          )}
        </div>
      ) : null}

      {mode === "create" ? (
        <form
          className={cn("space-y-3", !hideTitle && "mt-6")}
          onSubmit={(event) => void createAccount(event)}
        >
          <EmailChip email={email} onEdit={() => setMode("ask")} />
          <FormField htmlFor="booking-auth-full-name" label="Full name">
            <Input
              autoComplete="name"
              id="booking-auth-full-name"
              onChange={(event) => setFullName(event.target.value)}
              placeholder=" "
              required
              value={fullName}
            />
          </FormField>
          <AuthPhoneField
            htmlFor="booking-auth-phone"
            nationalNumber={nationalNumber}
            onNationalNumberChange={(value) =>
              setNationalNumber(nationalFromPhone(value))
            }
            required
          />
          <div className="space-y-2">
            <FormField
              error={
                passwordError ? { message: passwordError, type: "validate" } : undefined
              }
              htmlFor="booking-auth-password"
              label="Password"
            >
              <PasswordInput
                autoComplete="new-password"
                id="booking-auth-password"
                onChange={(event) => {
                  setPassword(event.target.value);
                  setPasswordError(undefined);
                }}
                placeholder=" "
                required
                value={password}
              />
            </FormField>
            <PasswordRequirementsList password={password} />
          </div>
          <AuthSignupLegal
            checked={marketingOptIn}
            id="booking-marketing-opt-in"
            onCheckedChange={setMarketingOptIn}
          />
          <Button
            className="h-11 w-full"
            disabled={busy || !passwordReady}
            type="submit"
          >
            {busy ? "Saving…" : "Create account"}
          </Button>
          <button
            className="w-full text-center text-sm text-muted-foreground hover:text-foreground"
            onClick={() => setMode("signin")}
            type="button"
          >
            Sign in instead
          </button>
        </form>
      ) : null}

      {mode === "signin" ? (
        <form
          className={cn("space-y-3", !hideTitle && "mt-6")}
          onSubmit={(event) => void signIn(event)}
        >
          <FormStatus message={successMessage} tone="success" />
          {email ? (
            <EmailChip email={email} onEdit={() => setMode("ask")} />
          ) : (
            <FormField htmlFor="booking-auth-signin-email" label="Email">
              <Input
                autoComplete="email"
                id="booking-auth-signin-email"
                onChange={(event) => setEmail(event.target.value)}
                placeholder=" "
                type="email"
                value={email}
              />
            </FormField>
          )}
          <FormField htmlFor="booking-auth-signin-password" label="Password">
            <PasswordInput
              autoComplete="current-password"
              id="booking-auth-signin-password"
              onChange={(event) => setPassword(event.target.value)}
              placeholder=" "
              required
              value={password}
            />
          </FormField>
          <Button className="h-11 w-full" disabled={busy} type="submit">
            {busy ? "Signing in…" : "Continue booking"}
          </Button>
          <OAuthButton
            label="Use Google"
            next={returnPath}
            onBeforeRedirect={() => {
              trackBookingAuth("oauth_start");
              markBookingAuthReturn();
              rememberBookingCheckoutStep();
            }}
            role="customer"
          />
          <div className="flex justify-between gap-3 text-sm text-muted-foreground">
            <Link
              className="hover:text-foreground"
              href={`/forgot-password?redirectTo=${encodeURIComponent(returnPath)}`}
              onClick={() => {
                trackBookingAuth("forgot_click");
                markBookingAuthReturn();
              }}
            >
              Forgot password?
            </Link>
            <button
              className="hover:text-foreground"
              onClick={() => setMode(email ? "create" : "ask")}
              type="button"
            >
              New account
            </button>
          </div>
        </form>
      ) : null}

      {message ? (
        <div className="mt-4">
          <ActionError
            message={message}
            title={
              mode === "signin"
                ? "Couldn’t sign you in"
                : "Couldn’t continue"
            }
          />
        </div>
      ) : null}
    </div>
  );
}

function EmailChip({
  email,
  onEdit,
}: {
  email: string;
  onEdit: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border pb-3 text-sm">
      <span className="min-w-0 truncate text-foreground">{email}</span>
      <button
        className="shrink-0 text-muted-foreground hover:text-foreground"
        onClick={onEdit}
        type="button"
      >
        Edit
      </button>
    </div>
  );
}
