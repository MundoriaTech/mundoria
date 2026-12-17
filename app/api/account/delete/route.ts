import { NextResponse } from "next/server";
import { z } from "zod";

import {
  accountDeletionCheck,
  DELETE_ACCOUNT_CONFIRMATION,
  deleteOwnCustomerAccount,
} from "@/lib/customer/delete-account";
import { getRequestUser } from "@/lib/supabase/request-client";

export const dynamic = "force-dynamic";

const schema = z.object({ confirm: z.string() });

/** Website and app: can the signed-in customer delete their account now? */
export async function GET(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  const check = await accountDeletionCheck(user.id);
  return NextResponse.json(check);
}

/** Website and app: the signed-in customer deletes their own account. */
export async function POST(request: Request) {
  const { supabase, user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });

  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (
    !parsed.success ||
    parsed.data.confirm.trim().toUpperCase() !== DELETE_ACCOUNT_CONFIRMATION
  ) {
    return NextResponse.json(
      { error: `Type ${DELETE_ACCOUNT_CONFIRMATION} to confirm.` },
      { status: 400 },
    );
  }

  try {
    const result = await deleteOwnCustomerAccount(user.id);
    // Website: clear the session cookies. The app signs itself out.
    await supabase.auth.signOut().catch(() => undefined);
    return NextResponse.json({ deleted: true, ...result });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "We couldn't delete your account. Please contact support.",
      },
      { status: 400 },
    );
  }
}
