import Link from "next/link";
import { redirect } from "next/navigation";

import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { buildPrivateMetadata } from "@/lib/seo/site";
import { authReturnDestination, authRetryPath } from "@/lib/auth/retry-path";

export const metadata = buildPrivateMetadata("Continue");

const COPY: Record<string, { button: string; description: string; title: string }> = {
  magiclink: {
    button: "Continue",
    description: "Press continue to sign in to your Mundoria account.",
    title: "Sign in to Mundoria",
  },
  recovery: {
    button: "Continue",
    description: "Press continue to choose your password.",
    title: "Set your password",
  },
  signup: {
    button: "Confirm my email",
    description: "Press the button below to confirm your email address.",
    title: "Confirm your email",
  },
};

/**
 * Landing page for emailed auth links. The one-time token is only used when
 * the person presses the button (a POST to /auth/callback): Outlook, Hotmail
 * and other mail scanners open links before the recipient does, and a plain
 * GET link was being used up by the scanner.
 */
export default function AuthConfirmPage({
  searchParams,
}: {
  searchParams: { next?: string; token_hash?: string; type?: string };
}) {
  const tokenHash = searchParams.token_hash;
  const type = searchParams.type ?? "";
  const copy = COPY[type];
  if (!tokenHash || !copy) redirect(authRetryPath(searchParams.next));
  const destination = authReturnDestination(searchParams.next);
  const signInHref = destination ? `/login?redirectTo=${encodeURIComponent(destination)}` : "/login";

  return (
    <AuthShell
      description={copy.description}
      footer={
        <Link className="font-medium text-primary hover:underline" href={signInHref}>
          Back to sign in
        </Link>
      }
      title={copy.title}
    >
      <form action="/auth/callback" method="post">
        <input name="token_hash" type="hidden" value={tokenHash} />
        <input name="type" type="hidden" value={type} />
        {searchParams.next ? (
          <input name="next" type="hidden" value={searchParams.next} />
        ) : null}
        <Button className="w-full" type="submit">
          {copy.button}
        </Button>
      </form>
    </AuthShell>
  );
}
