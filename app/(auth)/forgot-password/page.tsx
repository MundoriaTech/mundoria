import Link from "next/link";

import { AdminAuthShell } from "@/components/auth/admin-auth-shell";
import { AuthShell } from "@/components/auth/auth-shell";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { safeRedirectPath } from "@/lib/auth/redirects";
import { bookingCheckoutSignInPath } from "@/lib/customer/booking-auth-return";

export const metadata = {
  title: "Reset password",
};

export default function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: { expired?: string; from?: string; redirectTo?: string };
}) {
  const isAdmin = searchParams.from === "admin";
  const isCleaner = searchParams.from === "cleaner";
  const redirectTo = searchParams.redirectTo
    ? safeRedirectPath(searchParams.redirectTo, "/login")
    : null;
  const bookingSignIn = bookingCheckoutSignInPath(redirectTo);
  const loginHref = isAdmin
    ? "/admin/login"
    : isCleaner
      ? "/login/cleaner"
      : bookingSignIn
        ? bookingSignIn
        : redirectTo
          ? `/login?redirectTo=${encodeURIComponent(redirectTo)}`
          : "/login";
  const backLabel = isAdmin
    ? "Back to admin sign in"
    : isCleaner
      ? "Back to cleaner sign in"
      : bookingSignIn
        ? "Back to booking"
        : "Back to sign in";
  const expired = searchParams.expired === "1";
  const description = expired
    ? "That link has expired or was already used. Enter your email and we’ll send you a new one."
    : isAdmin
      ? "Enter your admin email and we’ll send you a secure reset link."
      : "Enter your email and we’ll send you a secure reset link.";

  const form = (
    <ForgotPasswordForm
      from={isAdmin ? "admin" : isCleaner ? "cleaner" : undefined}
      redirectTo={redirectTo}
    />
  );
  const footer = (
    <Link className="font-medium text-primary hover:underline" href={loginHref}>
      {backLabel}
    </Link>
  );

  if (isAdmin) {
    return (
      <AdminAuthShell
        description={description}
        footer={footer}
        title="Reset admin password"
      >
        {form}
      </AdminAuthShell>
    );
  }

  return (
    <AuthShell
      description={description}
      footer={footer}
      title="Forgot your password?"
    >
      {form}
    </AuthShell>
  );
}
