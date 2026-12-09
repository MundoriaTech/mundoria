"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { FormField } from "@/components/auth/form-field";
import { FormStatus } from "@/components/auth/form-status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  forgotPasswordSchema,
  type ForgotPasswordValues,
} from "@/lib/auth/schemas";

export function ForgotPasswordForm({
  from,
  redirectTo,
}: {
  from?: "admin" | "cleaner";
  redirectTo?: string | null;
}) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
  } = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  const onSubmit = handleSubmit(async ({ email }) => {
    setFormError(null);

    const response = await fetch("/api/auth/forgot-password", {
      body: JSON.stringify({
        email,
        ...(redirectTo ? { redirectTo } : {}),
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json()) as { error?: string };

    if (!response.ok) {
      setFormError(result.error ?? "Unable to send reset link.");
      return;
    }

    const params = new URLSearchParams();
    if (from === "admin" || from === "cleaner") params.set("from", from);
    if (redirectTo) params.set("redirectTo", redirectTo);
    const query = params.toString();
    router.replace(
      query ? `/forgot-password/sent?${query}` : "/forgot-password/sent",
    );
  });

  return (
    <form className="space-y-5" data-journey="forgot-password-form" onSubmit={onSubmit}>
      <FormStatus message={formError} title="Couldn’t send the reset link" />
      <FormField error={errors.email} htmlFor="email" label="Email">
        <Input
          autoComplete="email"
          id="email"
          placeholder=" "
          type="email"
          {...register("email")}
        />
      </FormField>
      <Button className="w-full" disabled={isSubmitting} type="submit">
        {isSubmitting ? "Sending reset link…" : "Send reset link"}
      </Button>
    </form>
  );
}
