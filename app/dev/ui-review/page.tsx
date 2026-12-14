import { notFound } from "next/navigation";
import { BookingChatReviewFixture, CleanerPayReviewFixture, UiReviewFixture } from "@/tests/ui/fixture";

export const dynamic = "force-dynamic";

/** Local/CI component fixture. No accounts, bookings, or payment API calls. */
export default function UiReviewPage({ searchParams }: { searchParams: { view?: string } }) {
  if (process.env.MUNDORIA_UI_TESTS !== "1") notFound();
  if (searchParams.view === "booking-chat") return <BookingChatReviewFixture />;
  if (searchParams.view === "cleaner-pay") return <CleanerPayReviewFixture />;
  return <UiReviewFixture />;
}
