import {
  Baby,
  BedDouble,
  BriefcaseBusiness,
  Building2,
  GraduationCap,
  HeartHandshake,
  Home,
  Hotel,
  Hospital,
  MoveRight,
  RefreshCw,
  Shirt,
  Sparkles,
  Store,
  Zap,
  type LucideIcon,
} from "lucide-react";

import {
  calculateOfficeQuote,
  type OfficeSpaceSelection,
} from "@/lib/customer/office-pricing";
import {
  DEFAULT_SERVICE_PRICING,
  equipmentSupplyFromPricing,
  flatAddOnAmountFromPricing,
  productSupplyFromPricing,
  scheduleMultiplierFromPricing,
  type ServicePricingConfig,
} from "@/lib/customer/pricing-config";
import {
  equipmentSupplyRatePence,
  hourlyRatePence,
  productSupplyRatePence,
} from "@/lib/customer/rate-card";
import type {
  Address,
  CleaningStandard,
  PropertyCondition,
  ServiceCategory,
  ServiceType,
} from "@/types/customer";

export interface ServiceCategoryDefinition {
  description: string;
  icon: LucideIcon;
  label: string;
  value: ServiceCategory;
}

export interface ServiceDefinition {
  basePrice: number;
  category: ServiceCategory;
  description: string;
  duration: number;
  fixedStandard?: CleaningStandard;
  /** Kept for older bookings, hidden from new booking and marketing pickers. */
  hidden?: boolean;
  icon: LucideIcon;
  label: string;
  recommendedStandard: CleaningStandard;
  value: ServiceType;
}

export interface ServiceAddOnDefinition {
  /** Flat fee in pence. Hourly supply add-ons use amount 0 and compute via addOnAmountPence. */
  amount: number;
  categories?: ServiceCategory[];
  description: string;
  /** Optional expandable “A little more detail” copy shown in booking. */
  detail?: string;
  /** Extra cleaner time when selected (non-hourly add-ons). Defaults to 0.25h. */
  durationHours?: number;
  /**
   * When true, the add-on has no separate price: `durationHours` is added to
   * the session and billed as cleaning time (e.g. ironing adds 30 minutes).
   */
  freeDuration?: boolean;
  id: string;
  /** When set, charge this many pence per cleaner-hour instead of `amount`. */
  hourly?: "products" | "equipment";
  label: string;
  services?: ServiceType[];
}

export interface SmartRecommendation {
  autoApplied: boolean;
  message: string;
  recommendedServiceType: ServiceType;
  recommendedStandard: CleaningStandard;
  shouldShow: boolean;
}

export const CLEANING_STANDARDS: Array<{
  description: string;
  label: string;
  value: CleaningStandard;
}> = [
  {
    description: "Routine for properties that are already well maintained.",
    label: "Essential",
    value: "essential",
  },
  {
    description: "A more detailed clean for high-use and overlooked areas.",
    label: "Enhanced",
    value: "enhanced",
  },
  {
    description: "The highest standard for heavy use, handovers and full refreshes.",
    label: "Comprehensive",
    value: "comprehensive",
  },
];

export const SERVICE_CATEGORIES: ServiceCategoryDefinition[] = [
  {
    description: "For your home, one-off or on a schedule.",
    icon: Home,
    label: "House Cleaning",
    value: "residential",
  },
  {
    description: "End of tenancy, move-in and move-out cleans when you’re changing homes.",
    icon: MoveRight,
    label: "Moving Home",
    value: "moving_home",
  },
  {
    description: "Guest-ready turnovers for Airbnb, holiday lets and serviced stays.",
    icon: Hotel,
    label: "Airbnb & Short Lets",
    value: "short_term_rental",
  },
  {
    description: "Offices, retail, hospitality, education and shared areas.",
    icon: BriefcaseBusiness,
    label: "Workspace Cleaning",
    value: "commercial",
  },
  {
    description:
      "Pregnancy & postpartum, hospital discharge, or bereavement support.",
    icon: HeartHandshake,
    label: "Recovery cleaning",
    value: "recovery",
  },
];

export const SERVICES: ServiceDefinition[] = [
  {
    basePrice: 4500,
    category: "residential",
    description: "Keep your home clean and fresh with scheduled visits.",
    duration: 2,
    icon: RefreshCw,
    label: "Regular Cleaning",
    recommendedStandard: "essential",
    value: "regular",
  },
  {
    basePrice: 11500,
    category: "moving_home",
    description:
      "A full reset when you are moving in or moving out, including handovers.",
    duration: 5,
    fixedStandard: "comprehensive",
    icon: MoveRight,
    label: "Move-in / move-out cleaning",
    recommendedStandard: "comprehensive",
    value: "move_in",
  },
  {
    basePrice: 11500,
    category: "moving_home",
    description: "A move-out clean for handovers and deposit confidence.",
    duration: 5,
    fixedStandard: "comprehensive",
    hidden: true,
    icon: MoveRight,
    label: "Move-Out Cleaning",
    recommendedStandard: "comprehensive",
    value: "move_out",
  },
  {
    basePrice: 5500,
    category: "residential",
    description: "Ideal when you need a clean for a specific occasion.",
    duration: 2.5,
    icon: Sparkles,
    label: "One-Off Cleaning",
    recommendedStandard: "enhanced",
    value: "one_off",
  },
  {
    basePrice: 7500,
    category: "residential",
    description: "Need it today? Book a cleaner for as soon as capacity allows.",
    duration: 2.5,
    hidden: true,
    icon: Zap,
    label: "Same-Day Cleaning",
    recommendedStandard: "enhanced",
    value: "same_day",
  },
  {
    basePrice: 12500,
    category: "moving_home",
    description: "Move-out cleaning designed for landlord and agent standards.",
    duration: 6,
    fixedStandard: "comprehensive",
    icon: Building2,
    label: "End of Tenancy Cleaning",
    recommendedStandard: "comprehensive",
    value: "end_of_tenancy",
  },
  {
    basePrice: 8500,
    category: "residential",
    description: "A more thorough clean for areas that need extra attention.",
    duration: 4,
    icon: Home,
    label: "Deep Cleaning",
    recommendedStandard: "enhanced",
    value: "deep_clean",
  },
  {
    basePrice: 6500,
    category: "short_term_rental",
    description: "Fast, guest-ready resets between Airbnb and shortlet stays.",
    duration: 3,
    icon: Hotel,
    label: "Airbnb/Shortlet Cleaning",
    recommendedStandard: "enhanced",
    value: "airbnb_turnover",
  },
  {
    basePrice: 7000,
    category: "short_term_rental",
    description: "Guest-ready holiday let cleans with consistent presentation standards.",
    duration: 3,
    hidden: true,
    icon: BedDouble,
    label: "Holiday Let Cleaning",
    recommendedStandard: "enhanced",
    value: "holiday_let",
  },
  {
    basePrice: 7600,
    category: "short_term_rental",
    description: "Structured turnover cleaning for serviced accommodation.",
    duration: 3.5,
    icon: Hotel,
    label: "Serviced Accommodation Cleaning",
    recommendedStandard: "enhanced",
    value: "serviced_accommodation",
  },
  {
    basePrice: 7000,
    category: "commercial",
    description: "Routine workplace cleaning for offices and studios.",
    duration: 3,
    icon: Building2,
    label: "Office Cleaning",
    recommendedStandard: "essential",
    value: "office",
  },
  {
    basePrice: 7800,
    category: "commercial",
    description: "Front-of-house cleaning for shops, salons, cafes and venues.",
    duration: 3,
    icon: Store,
    label: "Retail & Hospitality Cleaning",
    recommendedStandard: "essential",
    value: "retail_hospitality",
  },
  {
    basePrice: 9800,
    category: "commercial",
    description: "A more detailed clean for classrooms and learning spaces.",
    duration: 4,
    icon: GraduationCap,
    label: "Educational Facility Cleaning",
    recommendedStandard: "enhanced",
    value: "educational_facility",
  },
  {
    basePrice: 7600,
    category: "commercial",
    description: "Shared hallways, entrances, lifts and communal spaces.",
    duration: 3,
    icon: Building2,
    label: "Communal Area Cleaning",
    recommendedStandard: "enhanced",
    value: "communal_area",
  },
  {
    basePrice: 7600,
    category: "recovery",
    description:
      "Supportive home cleaning during pregnancy and in the weeks after birth.",
    duration: 3,
    icon: Baby,
    label: "Pregnancy & postpartum cleaning",
    recommendedStandard: "enhanced",
    value: "pregnancy_support",
  },
  {
    basePrice: 10500,
    category: "recovery",
    description: "Comprehensive support cleaning after birth.",
    duration: 4.5,
    fixedStandard: "comprehensive",
    hidden: true,
    icon: Baby,
    label: "Postpartum Cleaning",
    recommendedStandard: "comprehensive",
    value: "postpartum",
  },
  {
    basePrice: 10500,
    category: "recovery",
    description:
      "Extra-care cleaning while recovering from illness, injury, or limited mobility.",
    duration: 4.5,
    hidden: true,
    icon: HeartHandshake,
    label: "Illness & injury recovery",
    recommendedStandard: "comprehensive",
    value: "illness_recovery",
  },
  {
    basePrice: 10500,
    category: "recovery",
    description: "Supportive cleaning after injury or limited mobility.",
    duration: 4.5,
    hidden: true,
    icon: Shirt,
    label: "Injury Recovery Cleaning",
    recommendedStandard: "comprehensive",
    value: "post_injury",
  },
  {
    basePrice: 11500,
    category: "recovery",
    description: "A comprehensive clean before or after hospital discharge.",
    duration: 5,
    fixedStandard: "comprehensive",
    icon: Hospital,
    label: "Hospital Discharge Home Cleaning",
    recommendedStandard: "comprehensive",
    value: "hospital_discharge",
  },
  {
    basePrice: 8500,
    category: "recovery",
    description: "Respectful practical cleaning support after bereavement.",
    duration: 4,
    icon: HeartHandshake,
    label: "Bereavement Support Cleaning",
    recommendedStandard: "enhanced",
    value: "bereavement_support",
  },
];

export const SERVICE_ADD_ONS: ServiceAddOnDefinition[] = [
  {
    amount: 0,
    categories: ["residential"],
    description:
      "Pressing and folding during the visit. Adds about 30 minutes to the booking, charged at your cleaning rate.",
    detail:
      "We’ll add 30 minutes to your booking to start with, and you can adjust the time depending on how much ironing you have. There’s no separate charge for ironing; the extra time is charged at your hourly cleaning rate.\n\nKindly note: you’ll need to provide the ironing board. If you’ve asked the professional to bring cleaning equipment, they can also bring an iron, but the ironing board is not included.",
    durationHours: 0.5,
    freeDuration: true,
    id: "ironing",
    label: "Ironing",
  },
  {
    amount: 0,
    categories: ["residential"],
    description:
      "Wash, dry and fold during the visit. Adds about 30 minutes, charged at your cleaning rate.",
    detail:
      "We’ll add 30 minutes to your booking to start with, and you can adjust the time depending on how much laundry you have. There’s no separate charge for laundry; the extra time is charged at your hourly cleaning rate.\n\nPlease have detergent available, and note the machine must be usable during the visit.",
    durationHours: 0.5,
    freeDuration: true,
    id: "laundry",
    label: "Laundry cleaning",
  },
  {
    amount: 0,
    categories: ["residential", "moving_home", "short_term_rental", "recovery"],
    description:
      "Interior fridge clean and wipe-down. Adds about 30 minutes, charged at your cleaning rate.",
    detail:
      "We’ll add 30 minutes for shelves, drawers and seals. There’s no separate charge for fridge cleaning; the extra time is charged at your hourly cleaning rate.\n\nPlease empty perishables you don’t want moved.",
    durationHours: 0.5,
    freeDuration: true,
    id: "inside_fridge",
    label: "Fridge cleaning",
  },
  {
    amount: 0,
    categories: ["residential", "moving_home", "short_term_rental", "recovery"],
    description:
      "Oven interior clean for grease and residue. Adds about 30 minutes, charged at your cleaning rate.",
    detail:
      "We’ll add 30 minutes for interior walls, racks and door glass. There’s no separate charge for oven cleaning; the extra time is charged at your hourly cleaning rate.\n\nSelf-cleaning cycles should be finished before the visit.",
    durationHours: 0.5,
    freeDuration: true,
    id: "inside_oven",
    label: "Oven cleaning",
  },
  {
    amount: 0,
    categories: [
      "residential",
      "moving_home",
      "commercial",
      "short_term_rental",
      "recovery",
    ],
    description:
      "Interior window glass and sill clean. Adds about 30 minutes, charged at your cleaning rate.",
    detail:
      "We’ll add 30 minutes for inside glass and accessible sills. There’s no separate charge for window cleaning; the extra time is charged at your hourly cleaning rate.\n\nThis does not cover exterior glazing or high atrium windows.",
    durationHours: 0.5,
    freeDuration: true,
    id: "interior_windows",
    label: "Window cleaning",
  },
  {
    amount: 1500,
    categories: ["short_term_rental"],
    description: "Interior cupboard/cabinet wipe-down.",
    id: "inside_cabinets",
    label: "Cabinet cleaning",
  },
  {
    amount: 2000,
    categories: ["short_term_rental"],
    description: "Light clean of balcony or patio area.",
    id: "balcony_patio",
    label: "Patio cleaning",
  },
  {
    amount: 1600,
    categories: ["short_term_rental", "recovery"],
    description: "Additional limescale and bathroom-detail time.",
    id: "extra_bathroom_detail",
    label: "Bathroom cleaning",
  },
  {
    amount: 1000,
    categories: ["short_term_rental"],
    description: "Change bed linen supplied by customer or host.",
    id: "linen_change",
    label: "Linen change",
    services: ["airbnb_turnover", "holiday_let", "serviced_accommodation"],
  },
  {
    amount: 2200,
    categories: ["recovery"],
    description: "Extra care time for sensitive recovery-support bookings.",
    id: "recovery_priority",
    label: "Recovery priority care",
  },
  {
    amount: 0,
    categories: [
      "residential",
      "moving_home",
      "short_term_rental",
      "recovery",
      "commercial",
    ],
    description:
      "Cleaner brings the Mundoria product kit (£2/h home, £3/h workspace).",
    detail:
      "This option covers cleaning products only. It does not include equipment such as a vacuum, mop or bucket.\n\nIf you choose cleaning products without equipment, you’ll need to make sure suitable cleaning equipment is available at the property.",
    hourly: "products",
    id: "cleaning_products",
    label: "Cleaning products",
  },
  {
    amount: 0,
    categories: [
      "residential",
      "moving_home",
      "short_term_rental",
      "recovery",
      "commercial",
    ],
    description:
      "Cleaner brings the Mundoria equipment kit (£3/h).",
    detail:
      "This option covers cleaning equipment only, such as a vacuum, mop, bucket and other standard tools needed for the clean. It does not include cleaning products.\n\nIf you want the professional to bring both, select Cleaning products and Cleaning equipment when booking.",
    hourly: "equipment",
    id: "cleaning_equipment",
    label: "Cleaning equipment",
  },
];

const conditionLabels: Record<PropertyCondition, string> = {
  extra_attention: "needs a little extra attention",
  maintained: "is cleaned regularly",
  neglected: "has not been cleaned for quite some time",
};

const serviceAliases: Partial<Record<ServiceType, ServiceType[]>> = {
  bereavement_support: ["deep_clean", "one_off"],
  communal_area: ["office", "regular"],
  educational_facility: ["office", "deep_clean"],
  holiday_let: ["airbnb_turnover"],
  hospital_discharge: ["deep_clean"],
  illness_recovery: ["deep_clean"],
  move_in: ["end_of_tenancy", "deep_clean"],
  move_out: ["end_of_tenancy", "deep_clean"],
  office: ["regular"],
  post_injury: ["deep_clean"],
  postpartum: ["deep_clean"],
  pregnancy_support: ["one_off", "regular"],
  retail_hospitality: ["office", "regular"],
  serviced_accommodation: ["airbnb_turnover"],
  window_cleaning: ["regular"],
};

export function serviceDefinition(serviceType: ServiceType) {
  const service = SERVICES.find((item) => item.value === serviceType);
  if (service) return service;

  // Legacy DB values no longer offered in booking.
  if (serviceType === "post_construction") {
    return {
      basePrice: 14500,
      category: "residential" as const,
      description: "Dust and debris removal after building work.",
      duration: 6,
      icon: Home,
      label: "Post-Construction Cleaning",
      recommendedStandard: "comprehensive" as const,
      value: "post_construction" as const,
    } satisfies ServiceDefinition;
  }

  if (serviceType === "window_cleaning") {
    return {
      basePrice: 4200,
      category: "residential" as const,
      description: "Interior window cleaning (now offered as an add-on).",
      duration: 2,
      icon: Home,
      label: "Window Cleaning",
      recommendedStandard: "essential" as const,
      value: "window_cleaning" as const,
    } satisfies ServiceDefinition;
  }

  throw new Error(`Unknown service type: ${serviceType}`);
}

export function categoryDefinition(category: ServiceCategory) {
  const found = SERVICE_CATEGORIES.find((item) => item.value === category);
  if (found) return found;

  if (category === "exterior") {
    return {
      description: "External specialist cleaning such as windows.",
      icon: Home,
      label: "Exterior Cleaning",
      value: "exterior" as const,
    } satisfies ServiceCategoryDefinition;
  }

  throw new Error(`Unknown service category: ${category}`);
}

export function isOfferedService(service: ServiceDefinition) {
  return service.hidden !== true;
}

export function offeredServices() {
  return SERVICES.filter(isOfferedService);
}

export function servicesForCategory(category: ServiceCategory) {
  return SERVICES.filter(
    (service) => service.category === category && isOfferedService(service),
  );
}

export function standardLabel(standard: CleaningStandard) {
  return CLEANING_STANDARDS.find((item) => item.value === standard)!.label;
}

export function allowedStandards(serviceType: ServiceType) {
  const fixed = serviceDefinition(serviceType).fixedStandard;
  if (fixed) {
    return CLEANING_STANDARDS.filter((standard) => standard.value === fixed);
  }
  // Comprehensive is for deep cleans / handover-style work, not routine Regular.
  if (serviceType === "regular") {
    return CLEANING_STANDARDS.filter(
      (standard) => standard.value !== "comprehensive",
    );
  }
  return CLEANING_STANDARDS;
}

export function normalizeStandard(
  serviceType: ServiceType,
  standard: CleaningStandard | null,
) {
  const preferred =
    serviceDefinition(serviceType).fixedStandard ??
    standard ??
    serviceDefinition(serviceType).recommendedStandard;
  const allowed = allowedStandards(serviceType).map((item) => item.value);
  if (allowed.includes(preferred)) return preferred;
  return allowed[0] ?? preferred;
}

export function recommendedStandardFor(serviceType: ServiceType) {
  return serviceDefinition(serviceType).recommendedStandard;
}

/** Standard used for price and duration. Not shown in the booking flow. */
export function pricingStandardFor({
  current,
  propertyCondition,
  recentlyMoved,
  serviceType,
}: {
  current?: CleaningStandard | null;
  propertyCondition: PropertyCondition | null;
  recentlyMoved: boolean | null;
  serviceType: ServiceType;
}) {
  const fixed = serviceDefinition(serviceType).fixedStandard;
  if (fixed) return fixed;

  const baseline = current ?? serviceDefinition(serviceType).recommendedStandard;
  const recommendation = getSmartRecommendation({
    propertyCondition,
    recentlyMoved,
    selectedStandard: baseline,
    serviceType,
  });
  if (
    recommendation &&
    recommendation.recommendedServiceType === serviceType &&
    recommendation.recommendedStandard !== baseline
  ) {
    return normalizeStandard(serviceType, recommendation.recommendedStandard);
  }

  return normalizeStandard(serviceType, baseline);
}

export function compatibleServiceTypes(serviceType: ServiceType) {
  return [serviceType, ...(serviceAliases[serviceType] ?? [])];
}

export function availableAddOns(serviceType: ServiceType) {
  const service = serviceDefinition(serviceType);
  return SERVICE_ADD_ONS.filter((addOn) => {
    const serviceMatch = addOn.services?.includes(serviceType) ?? false;
    const categoryMatch = addOn.categories?.includes(service.category) ?? false;
    return serviceMatch || categoryMatch;
  });
}

/** Add-on description with live admin supply rates for product/equipment kits. */
export function describeServiceAddOn(
  addOn: ServiceAddOnDefinition,
  pricing: ServicePricingConfig = DEFAULT_SERVICE_PRICING,
) {
  if (addOn.id === "cleaning_products") {
    return `Cleaner brings the Mundoria product kit (${formatHourlyRate(productSupplyFromPricing(pricing, "residential"))} home, ${formatHourlyRate(productSupplyFromPricing(pricing, "commercial"))} workspace).`;
  }
  if (addOn.id === "cleaning_equipment") {
    const standard = equipmentSupplyFromPricing(pricing, "regular");
    const heavy = equipmentSupplyFromPricing(pricing, "deep_clean");
    // One price for every service unless an admin sets a different deep-clean rate.
    return heavy === standard
      ? `Cleaner brings the Mundoria equipment kit (${formatHourlyRate(standard)}).`
      : `Cleaner brings the Mundoria equipment kit (${formatHourlyRate(standard)}, or ${formatHourlyRate(heavy)} for deep, end-of-tenancy, move-in and move-out cleans).`;
  }
  return addOn.description;
}

export type AddOnPriceContext = {
  durationHours: number;
  pricing?: ServicePricingConfig;
  serviceType: ServiceType;
  standard: CleaningStandard;
};

export function addOnAmountPence(
  addOn: ServiceAddOnDefinition,
  context?: AddOnPriceContext,
) {
  if (addOn.freeDuration) return 0;
  const pricing = context?.pricing ?? DEFAULT_SERVICE_PRICING;
  if (!addOn.hourly || !context) {
    return flatAddOnAmountFromPricing(pricing, addOn.id, addOn.amount);
  }
  const hours = Math.max(0, context.durationHours);
  if (addOn.hourly === "products") {
    const category = serviceDefinition(context.serviceType).category;
    return Math.round(hours * productSupplyRatePence(category, pricing));
  }
  return Math.round(
    hours * equipmentSupplyRatePence(context.serviceType, pricing),
  );
}

export function selectedAddOnTotal(
  selectedAddOns: string[],
  context?: AddOnPriceContext,
) {
  const selected = new Set(selectedAddOns);
  return SERVICE_ADD_ONS.filter((addOn) => selected.has(addOn.id)).reduce(
    (sum, addOn) => sum + addOnAmountPence(addOn, context),
    0,
  );
}

/**
 * Session time added by extras with no separate price (e.g. ironing). Billed as
 * cleaning time; only subtracted when re-pricing legacy bookings.
 */
export function freeAddOnDurationHours(selectedAddOns: string[]) {
  const selected = new Set(selectedAddOns);
  return SERVICE_ADD_ONS.filter(
    (addOn) => selected.has(addOn.id) && addOn.freeDuration,
  ).reduce((sum, addOn) => sum + (addOn.durationHours ?? 0), 0);
}

/** Arrival-time pricing, evenings and weekends cost more than weekday daytime. */
export function schedulePriceMultiplier(
  scheduledDate?: string | null,
  scheduledTime?: string | null,
  pricing: ServicePricingConfig = DEFAULT_SERVICE_PRICING,
) {
  return scheduleMultiplierFromPricing(pricing, scheduledDate, scheduledTime);
}

export function schedulePriceLabel(
  scheduledDate?: string | null,
  scheduledTime?: string | null,
  pricing: ServicePricingConfig = DEFAULT_SERVICE_PRICING,
) {
  const multiplier = schedulePriceMultiplier(
    scheduledDate,
    scheduledTime,
    pricing,
  );
  if (multiplier === 1) return null;
  if (!scheduledDate || !scheduledTime) return null;

  const day = new Date(`${scheduledDate}T12:00:00`).getDay();
  const weekend = day === 0 || day === 6;
  const hour = Number(scheduledTime.slice(0, 2));
  const early = Number.isFinite(hour) && hour < 9;
  const evening = Number.isFinite(hour) && hour >= 17;

  if (weekend && (early || evening)) return "Weekend peak arrival";
  if (weekend) return "Weekend arrival";
  if (evening) return "Evening arrival";
  if (early) return "Early arrival";
  return "Timed arrival";
}

export function estimateDuration(
  serviceType: ServiceType,
  standard: CleaningStandard = recommendedStandardFor(serviceType),
  selectedAddOns: string[] = [],
  options?: {
    bathrooms?: number | null;
    bedrooms?: number | null;
    officeSpaces?: OfficeSpaceSelection[];
    otherRooms?: number | null;
    propertyType?: Address["property_type"] | null;
  },
) {
  if (serviceType === "office" && options?.officeSpaces?.length) {
    const quote = calculateOfficeQuote(
      options.officeSpaces,
      standard,
      hourlyRatePence(serviceType, standard),
    );
    return Math.max(1, quote.jobDurationHours);
  }

  const service = serviceDefinition(serviceType);
  const standardExtra =
    standard === "comprehensive" ? 1.5 : standard === "enhanced" ? 0.75 : 0;
  // Flat extras (ironing etc.) still add time; hourly supply add-ons do not.
  const addOnExtra = selectedAddOns.reduce((sum, id) => {
    const addOn = SERVICE_ADD_ONS.find((item) => item.id === id);
    if (!addOn || addOn.hourly) return sum;
    return sum + (addOn.durationHours ?? 0.25);
  }, 0);

  const bedrooms = options?.bedrooms ?? 1;
  const bathrooms = options?.bathrooms ?? 1;
  const otherRooms = options?.otherRooms ?? 0;
  // Base service duration already covers 1 bedroom + 1 bathroom.
  const roomExtra =
    Math.max(0, bedrooms - 1) * 0.55 +
    Math.max(0, bathrooms - 1) * 0.36 +
    otherRooms * 0.27;
  const propertyMultiplier =
    options?.propertyType === "office"
      ? 1.35
      : options?.propertyType === "house"
        ? 1.1
        : 1;

  const hours =
    (service.duration + standardExtra + addOnExtra + roomExtra) *
    propertyMultiplier;
  // Never recommend under 2 hours for a home clean (1 bed / 1 bathroom floor).
  return Number(Math.max(2, hours).toFixed(2));
}

export type EstimatePriceOptions = {
  /**
   * Billable cleaner-hours override (customer-chosen session length).
   * Ignored for office quotes, which always use calculated cleaner-hours.
   */
  durationHours?: number | null;
  /**
   * Legacy rule for bookings priced before extra time was billed: subtract
   * the time of no-separate-charge extras (fridge, oven, ironing…) from the
   * billable hours. Only for re-explaining old bookings; never for new quotes.
   */
  legacyFreeExtraTime?: boolean;
  /**
   * Extra on-site hours that are not billed (first-visit gift hour).
   * Adds to visit length only; labour still uses the chosen session.
   */
  offerFreeHours?: number | null;
  officeSpaces?: OfficeSpaceSelection[];
  pricing?: ServicePricingConfig;
  /** Prefer draft room counts over the saved address when sizing the formula. */
  rooms?: {
    bathrooms?: number | null;
    bedrooms?: number | null;
    otherRooms?: number | null;
  };
};

export type PriceBreakdownAddOn = {
  amountPence: number;
  hourly: boolean;
  id: string;
  label: string;
  /** Per-hour rate for hourly supply add-ons (for secondary copy). */
  ratePence?: number;
  /** Hours the supply add-on is charged for (includes any free gift hour). */
  hours?: number;
};

export type PriceBreakdown = {
  addOns: PriceBreakdownAddOn[];
  /** Cleaner-hours used for labour + hourly supply (office = team hours). */
  billableHours: number;
  labourPence: number;
  ratePence: number;
  scheduleLabel: string | null;
  scheduleMult: number;
  totalPence: number;
  /** Wall-clock visit length for office; same as billableHours otherwise. */
  visitHours: number;
  /**
   * Hours charged for supplies and the setup fee: paid hours plus any free
   * gift hour (office = team cleaner-hours).
   */
  siteHours: number;
};

/** Full visit price with line items that sum to `totalPence`. */
export function estimatePriceBreakdown(
  serviceType: ServiceType,
  address: Address,
  standard: CleaningStandard = recommendedStandardFor(serviceType),
  selectedAddOns: string[] = [],
  schedule?: {
    date?: string | null;
    time?: string | null;
  },
  options?: EstimatePriceOptions,
): PriceBreakdown {
  const pricing = options?.pricing ?? DEFAULT_SERVICE_PRICING;
  const scheduleMult = schedulePriceMultiplier(
    schedule?.date,
    schedule?.time,
    pricing,
  );
  const rate = hourlyRatePence(serviceType, standard, pricing);
  const scheduleLabel = schedulePriceLabel(
    schedule?.date,
    schedule?.time,
    pricing,
  );

  let billableHours: number;
  let visitHours: number;
  let labourBasePence: number;
  // Products and equipment are charged for every hour the cleaner is on site,
  // including a free first-visit gift hour (the gift covers labour only).
  let supplyHours: number;

  if (serviceType === "office" && options?.officeSpaces?.length) {
    const quote = calculateOfficeQuote(options.officeSpaces, standard, rate);
    billableHours = quote.cleanerHours;
    visitHours = Math.max(1, quote.jobDurationHours);
    labourBasePence = quote.pricePence;
    supplyHours = billableHours;
  } else {
    const formulaHours = estimateDuration(serviceType, standard, selectedAddOns, {
      bathrooms: options?.rooms?.bathrooms ?? address.num_bathrooms,
      bedrooms: options?.rooms?.bedrooms ?? address.num_bedrooms,
      otherRooms: options?.rooms?.otherRooms ?? address.num_other_rooms,
      propertyType: address.property_type,
    });
    const chosen = options?.durationHours;
    const sessionHours =
      chosen != null && Number.isFinite(chosen) && chosen >= 1
        ? Number(chosen)
        : formulaHours;
    // Extras with no separate price (fridge, oven, ironing…) still add their
    // time to the session, and that time is billed as cleaning time.
    const freeHours = options?.legacyFreeExtraTime
      ? freeAddOnDurationHours(selectedAddOns)
      : 0;
    const giftHours = Math.max(0, Number(options?.offerFreeHours ?? 0));
    // A first-visit gift hour extends time on site without changing the charge.
    visitHours = Number((sessionHours + giftHours).toFixed(2));
    billableHours = Math.max(1, Number((sessionHours - freeHours).toFixed(2)));
    labourBasePence = Math.round(billableHours * rate);
    supplyHours = Number((billableHours + giftHours).toFixed(2));
  }

  const labourPence = Math.round(labourBasePence * scheduleMult);
  const selected = new Set(selectedAddOns);
  const addOns: PriceBreakdownAddOn[] = SERVICE_ADD_ONS.filter((addOn) =>
    selected.has(addOn.id),
  ).map((addOn) => {
    const amountPence = addOnAmountPence(addOn, {
      durationHours: supplyHours,
      pricing,
      serviceType,
      standard,
    });
    if (addOn.hourly === "products") {
      return {
        amountPence,
        hourly: true,
        id: addOn.id,
        label: addOn.label,
        hours: supplyHours,
        ratePence: productSupplyRatePence(
          serviceDefinition(serviceType).category,
          pricing,
        ),
      };
    }
    if (addOn.hourly === "equipment") {
      return {
        amountPence,
        hourly: true,
        id: addOn.id,
        label: addOn.label,
        hours: supplyHours,
        ratePence: equipmentSupplyRatePence(serviceType, pricing),
      };
    }
    return {
      amountPence,
      hourly: false,
      id: addOn.id,
      label: addOn.label,
    };
  });

  const addOnTotal = addOns.reduce((sum, item) => sum + item.amountPence, 0);
  return {
    addOns,
    billableHours,
    labourPence,
    ratePence: rate,
    scheduleLabel,
    scheduleMult,
    siteHours: supplyHours,
    totalPence: labourPence + addOnTotal,
    visitHours,
  };
}

export function estimatePrice(
  serviceType: ServiceType,
  address: Address,
  standard: CleaningStandard = recommendedStandardFor(serviceType),
  selectedAddOns: string[] = [],
  schedule?: {
    date?: string | null;
    time?: string | null;
  },
  options?: EstimatePriceOptions,
) {
  return estimatePriceBreakdown(
    serviceType,
    address,
    standard,
    selectedAddOns,
    schedule,
    options,
  ).totalPence;
}

export function getSmartRecommendation({
  propertyCondition,
  recentlyMoved,
  selectedStandard,
  serviceType,
}: {
  propertyCondition: PropertyCondition | null;
  recentlyMoved: boolean | null;
  selectedStandard: CleaningStandard | null;
  serviceType: ServiceType | null;
}): SmartRecommendation | null {
  if (!serviceType) return null;

  const service = serviceDefinition(serviceType);
  const normalizedStandard = normalizeStandard(serviceType, selectedStandard);

  if (service.fixedStandard && selectedStandard !== service.fixedStandard) {
    return {
      autoApplied: true,
      message: `${service.label} is delivered exclusively to our ${standardLabel(service.fixedStandard)} Standard to keep service quality consistent.`,
      recommendedServiceType: serviceType,
      recommendedStandard: service.fixedStandard,
      shouldShow: true,
    };
  }

  if (
    serviceType === "regular" &&
    propertyCondition === "neglected"
  ) {
    return {
      autoApplied: false,
      message: `Based on your selections, ${serviceDefinition("deep_clean").label} may be more suitable because your property ${conditionLabels.neglected}.`,
      recommendedServiceType: "deep_clean",
      recommendedStandard: "enhanced",
      shouldShow: true,
    };
  }

  if (recentlyMoved && serviceType === "regular") {
    return {
      autoApplied: false,
      message: "Most customers moving in or out choose a dedicated move clean, because handover areas need more detail than a routine visit.",
      recommendedServiceType: "move_in",
      recommendedStandard: "comprehensive",
      shouldShow: true,
    };
  }

  if (propertyCondition === "neglected" && normalizedStandard !== "comprehensive") {
    return {
      autoApplied: false,
      message: `Based on your property condition, we recommend the ${standardLabel("comprehensive")} Standard for a more complete reset.`,
      recommendedServiceType: serviceType,
      recommendedStandard: "comprehensive",
      shouldShow: true,
    };
  }

  if (
    propertyCondition === "extra_attention" &&
    normalizedStandard === "essential"
  ) {
    return {
      autoApplied: false,
      message: `A better fit may be the ${standardLabel("enhanced")} Standard, which gives extra attention to high-use and overlooked areas.`,
      recommendedServiceType: serviceType,
      recommendedStandard: "enhanced",
      shouldShow: true,
    };
  }

  return null;
}

export function formatMoney(amountInPence: number | null | undefined) {
  return new Intl.NumberFormat("en-GB", {
    currency: "GBP",
    style: "currency",
  }).format((amountInPence ?? 0) / 100);
}

/** Labour rate for display, e.g. "£22/h". */
export function formatHourlyRate(amountInPence: number | null | undefined) {
  return `${formatMoney(amountInPence)}/h`;
}

/** Published hourly labour rate for a service at its default pricing standard. */
export function indicativeHourlyRatePence(
  serviceType: ServiceType,
  pricing: ServicePricingConfig = DEFAULT_SERVICE_PRICING,
) {
  return hourlyRatePence(
    serviceType,
    normalizeStandard(serviceType, null),
    pricing,
  );
}

/** Baseline “from” price for cards / early basket (1 bed · 1 bath · recommended standard). */
export function indicativeFromPrice(
  serviceType: ServiceType,
  pricing: ServicePricingConfig = DEFAULT_SERVICE_PRICING,
) {
  const stub = {
    address_line_1: "",
    address_line_2: null,
    city: "",
    created_at: "",
    customer_id: "",
    id: "indicative",
    is_default: false,
    label: null,
    latitude: null,
    longitude: null,
    num_bathrooms: 1,
    num_bedrooms: 1,
    num_other_rooms: 0,
    postcode: "",
    property_type: "flat" as const,
    special_requirements: null,
    updated_at: "",
  };
  return estimatePrice(
    serviceType,
    stub,
    normalizeStandard(serviceType, null),
    [],
    undefined,
    { pricing },
  );
}

export function formatServiceName(serviceType: ServiceType) {
  return serviceDefinition(serviceType).label;
}

/**
 * A booking's service name. Regular cleaning booked once (not on a repeat
 * schedule) is priced as One-Off Cleaning and is named that way everywhere.
 * It stays stored as "regular" so cleaners who take regular work still match.
 */
export function bookingServiceName(booking: {
  is_recurring?: boolean | null;
  service_type: ServiceType | string;
}) {
  if (booking.service_type === "regular" && booking.is_recurring === false) {
    return formatServiceName("one_off");
  }
  return formatServiceName(booking.service_type as ServiceType);
}
