import { addDays, format } from "date-fns";
import { notFound } from "next/navigation";
import { BookingWizard } from "@/components/customer/booking-wizard";
import { BookingChatReviewFixture, CleanerPayReviewFixture, UiReviewFixture } from "@/tests/ui/fixture";

export const dynamic = "force-dynamic";

/** Local/CI component fixture. No accounts, bookings, or payment API calls. */
export default function UiReviewPage({ searchParams }: { searchParams: { view?: string; schedule?: string } }) {
  if (process.env.MUNDORIA_UI_TESTS !== "1") notFound();
  if (searchParams.view === "recurring-calendar") {
    const weekly = searchParams.schedule === "weekly";
    const customerId = "11111111-1111-4111-8111-111111111111";
    const addressId = "22222222-2222-4222-8222-222222222222";
    return (
      <BookingWizard
        initialAddresses={[{
          id: addressId, customer_id: customerId, label: "Sample home", address_line_1: "23 Colmore Row",
          address_line_2: null, city: "Birmingham", postcode: "B3 2BS", latitude: null, longitude: null,
          is_default: true, property_type: "flat", num_bedrooms: 1, num_bathrooms: 1, num_other_rooms: 0,
          special_requirements: null, created_at: "2026-12-15", updated_at: "2026-12-15",
        }]}
        initialDraft={{
          addressId, serviceCategory: "residential", serviceType: "regular", cleaningStandard: "essential",
          frequencyChosen: weekly, hasPets: false, isRecurring: weekly, recurrencePattern: weekly ? "weekly" : null,
          scheduledDate: weekly ? format(addDays(new Date(), 7), "yyyy-MM-dd") : "",
          scheduledTime: weekly ? "09:00" : "", alternateTimes: weekly ? ["09:30"] : [],
          estimatedDurationHours: 2, numBedrooms: 1, numBathrooms: 1,
        }}
        userId={customerId}
        resumeToken="local-recurring-calendar-preview"
        suggestFromHistory={false}
        returnTo="/dev/ui-review?view=recurring-calendar&step=date"
      />
    );
  }
  if (searchParams.view === "booking-chat") return <BookingChatReviewFixture />;
  if (searchParams.view === "cleaner-pay") return <CleanerPayReviewFixture />;
  return <UiReviewFixture />;
}
