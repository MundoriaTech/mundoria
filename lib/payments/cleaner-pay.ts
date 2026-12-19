/** Default cleaner base rates and supplements, in pence per cleaner-hour. */
export const CLEANER_HOURLY_RATE_PENCE = 1300;
/** Deep cleaning, and (provisionally) move-in, move-out and end of tenancy. */
export const DEEP_CLEANER_HOURLY_RATE_PENCE = 1500;
/** Airbnb and short lets. */
export const SHORT_LET_CLEANER_HOURLY_RATE_PENCE = 1400;
export const CLEANER_PRODUCTS_RATE_PENCE = 150;
export const CLEANER_EQUIPMENT_RATE_PENCE = 200;
export const CLEANER_RATE_MIN_PENCE = 100;
export const CLEANER_RATE_MAX_PENCE = 10000;

/** Today's standard rate. Bookings keep the rate they were booked at. */
export function standardCleanerRatePence(serviceType: string) {
  switch (serviceType) {
    case "deep_clean":
    case "move_in":
    case "move_out":
    case "end_of_tenancy":
      return DEEP_CLEANER_HOURLY_RATE_PENCE;
    case "airbnb_turnover":
    case "holiday_let":
    case "serviced_accommodation":
      return SHORT_LET_CLEANER_HOURLY_RATE_PENCE;
    default:
      return CLEANER_HOURLY_RATE_PENCE;
  }
}

type PayRate = {
  addOnIds?: readonly string[];
  /** Admin-set base rate for this booking. */
  hourlyRatePence?: number | null;
  serviceType: string;
  /** The standard rate when the booking was made (bookings.cleaner_standard_rate_pence). */
  standardRatePence?: number | null;
};

export function cleanerHourlyPay({ addOnIds = [], hourlyRatePence, serviceType, standardRatePence }: PayRate) {
  const standard = standardRatePence ?? standardCleanerRatePence(serviceType);
  const base = hourlyRatePence ?? standard;
  const products = addOnIds.includes("cleaning_products") ? CLEANER_PRODUCTS_RATE_PENCE : 0;
  const equipment = addOnIds.includes("cleaning_equipment") ? CLEANER_EQUIPMENT_RATE_PENCE : 0;
  return { base, products, equipment, standard, total: base + products + equipment };
}

type PayHours = {
  allocatedCleaners?: number | null;
  /** Total cleaner-hours across the team (office quotes). */
  cleanerHours?: number | null;
  estimatedDurationHours?: number | null;
};

type TimeExtension = { minutes: number; status: string };

/** The visit timer includes approved extensions, which are paid separately. */
export function bookedDurationHours(
  duration: number | null | undefined,
  extensions: readonly TimeExtension[] = [],
) {
  const extraMinutes = extensions.reduce(
    (sum, row) => ["approved", "charged", "failed"].includes(row.status) ? sum + row.minutes : sum,
    0,
  );
  return Math.max(0, Number((Number(duration ?? 0) - extraMinutes / 60).toFixed(2)));
}

/** Paid cleaner-hours on a booking, summed across every cleaner on it. */
export function paidCleanerHours({
  allocatedCleaners,
  cleanerHours,
  estimatedDurationHours,
}: PayHours) {
  const team = Number(cleanerHours ?? 0);
  if (Number.isFinite(team) && team > 0) return team;
  const hours = Number(estimatedDurationHours ?? 0);
  const cleaners = Math.max(1, Number(allocatedCleaners ?? 1) || 1);
  return Number.isFinite(hours) && hours > 0 ? hours * cleaners : 0;
}

export function cleanerPayPence(booking: PayHours & PayRate) {
  return Math.round(paidCleanerHours(booking) * cleanerHourlyPay(booking).total);
}

/** Split the customer total. Mundoria covers any shortfall in cleaner pay. */
export function splitBookingAmount(totalPence: number, booking: PayHours & PayRate) {
  const total = Math.max(0, Math.round(Number(totalPence) || 0));
  const cleaner = cleanerPayPence(booking);
  return { amount_cleaner: cleaner, amount_platform: total - cleaner };
}

/** What one cleaner earns for approved extra minutes on the day, in pence. */
export function extraTimeCleanerPence(minutes: number, ratePence: number) {
  return Math.round((ratePence * Math.max(0, minutes)) / 60);
}

/** Hourly detail for the cleaner's app, alongside the recorded share. */
export function cleanerPayForOne(booking: {
  allocated_cleaners?: number | null;
  amount_cleaner?: number | null;
  booking_add_ons?: { add_on_id: string }[] | null;
  booking_time_extensions?: TimeExtension[] | null;
  cleaner_hourly_rate_pence?: number | null;
  cleaner_hours?: number | null;
  cleaner_standard_rate_pence?: number | null;
  estimated_duration_hours?: number | null;
  service_type: string;
}, { amountIsShare = false } = {}) {
  const team = Math.max(1, Number(booking.allocated_cleaners ?? 1) || 1);
  const totalHours = paidCleanerHours({
    allocatedCleaners: booking.allocated_cleaners,
    cleanerHours: booking.cleaner_hours,
    estimatedDurationHours: bookedDurationHours(
      booking.estimated_duration_hours,
      booking.booking_time_extensions ?? undefined,
    ),
  });
  const { total } = cleanerHourlyPay({
    addOnIds: booking.booking_add_ons?.map((item) => item.add_on_id),
    hourlyRatePence: booking.cleaner_hourly_rate_pence,
    serviceType: booking.service_type,
    standardRatePence: booking.cleaner_standard_rate_pence,
  });
  const divisor = amountIsShare ? 1 : team;
  const pence = Math.floor(Number(booking.amount_cleaner ?? 0) / divisor);
  const expectedShare = Math.floor(Math.round(totalHours * total) / team);
  return {
    customRate: booking.cleaner_hourly_rate_pence != null,
    hours: Number((totalHours / team).toFixed(2)),
    pence,
    // Older visits can have a different recorded amount. Display their actual
    // share without presenting a formula that disagrees with it.
    ratePence: booking.amount_cleaner != null && totalHours > 0 && pence === expectedShare ? total : null,
  };
}
