import { notFound } from "next/navigation";
import { CleanerPayReviewFixture, UiReviewFixture } from "@/tests/ui/fixture";

export const dynamic = "force-dynamic";

/** Local/CI component fixture. No accounts, bookings, or payment API calls. */
export default function UiReviewPage({ searchParams }: { searchParams: { view?: string } }) {
  if (process.env.MUNDORIA_UI_TESTS !== "1") notFound();
  return searchParams.view === "cleaner-pay" ? <CleanerPayReviewFixture /> : <UiReviewFixture />;
}
