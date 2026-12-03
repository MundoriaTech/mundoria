import { notFound } from "next/navigation";
import { UiReviewFixture } from "@/tests/ui/fixture";

export const dynamic = "force-dynamic";

/** Local/CI component fixture. No accounts, bookings, or payment API calls. */
export default function UiReviewPage() {
  if (process.env.MUNDORIA_UI_TESTS !== "1") notFound();
  return <UiReviewFixture />;
}
