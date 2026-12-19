"use client";

import type { ReactNode } from "react";
import { Clock, MapPin, ShoppingCart } from "@phosphor-icons/react";
import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { formatBookingDate } from "@/lib/customer/booking-flow";
import { formatHourlyRate, formatMoney } from "@/lib/customer/services";
import { cn } from "@/lib/utils";
import type { Address } from "@/types/customer";

/** Gold tint. Mundoria option 5 on the cream booking wash. */
const BASKET_SURFACE =
  "border border-transparent bg-[#fffefb] shadow-[0_10px_28px_rgba(28,19,59,0.05)]";

type BasketPromo = {
  /** Address must be saved before promo can be applied. */
  addressReady: boolean;
  code: string;
  feedback: string | null;
  onChange: (code: string) => void;
  onValidate: () => void;
};

type BasketProps = {
  addOns: {
    amount: number;
    /** Optional secondary note, e.g. "£2/h" for supply add-ons. */
    detail?: string;
    /** @deprecated Prefer visit `amount`; kept for older callers. */
    hourly?: boolean;
    label: string;
    /** When true, list the add-on with no price / Free tag. */
    quiet?: boolean;
  }[];
  address: Address | null;
  alternateTimes?: string[];
  /** Visit total in pence (labour + add-ons − promo) shown on the Cleaning row. */
  amount: number | null;
  bathrooms: number | null;
  bedrooms: number | null;
  customDates?: string[];
  chosenVisitEstimates?: { date: string; amount: number | null }[];
  /** Extra duration context (e.g. cleaner-hours or timed-arrival label). */
  durationHint?: string | null;
  durationHours: number | null;
  frequencyLabel: string | null;
  hasPets?: boolean | null;
  /** Labour rate for the selected service / standard (pence per hour). */
  hourlyRatePence?: number | null;
  /** @deprecated Unused. Cleaning header shows visit total; lines show £/h. */
  labourAmountPence?: number | null;
  priorityAreas?: string[];
  /** Checkout-only: “Add a promo code” expands to an input (Wecasa-style). */
  promo?: BasketPromo | null;
  /** Promo reduction in pence (shown as a negative line when applied). */
  promoDiscountPence?: number | null;
  /** Label for the discount row (defaults to "Promo"). */
  promoDiscountLabel?: string;
  scheduledDate: string;
  scheduledTime: string;
  /** Address setup fee on a first regular clean (already inside `amount`). */
  setupFeePence?: number;
  /** Setup fee rate, shown as "incl. a £3.75/h setup fee" on the total. */
  setupFeePerHourPence?: number;
  /** Regular cleaning: price of each later visit (no setup fee or first-visit offer). */
  followingAmount?: number | null;
  /** Short regular cleans: the promotion lands on the second visit, priced here. */
  secondVisit?: { amount: number; note: string } | null;
  /** Checkout: fold the Cleaning section to its price summary. */
  collapseCleaning?: boolean;
  serviceLabel: string | null;
  standardLabel: string | null;
};

function formatDuration(hours: number) {
  const total = Math.round(hours * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (m === 0) return `${h}h`;
  if (m === 30) return `${h}h30`;
  return `${h}h${String(m).padStart(2, "0")}`;
}

function formatDay(date: string) {
  return formatBookingDate(date, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

function formatWhen(date: string, time: string) {
  const day = formatDay(date);
  if (!day) return null;
  if (!time) return day;
  return `${day} at ${time.slice(0, 5)}`;
}

/** Prefer line1 when it already includes city/postcode (Geoapify formatted). */
function formatBasketAddress(address: Address) {
  const line1 = address.address_line_1.trim();
  const extras = [address.address_line_2, address.city, address.postcode]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .filter(
      (part) => !line1.toLowerCase().includes(part.toLowerCase()),
    );
  return [line1, ...extras].join(", ");
}

function BasketSection({
  children,
  expandable = true,
  filled = true,
  icon,
  open,
  onToggle,
  right,
  title,
}: {
  children?: ReactNode;
  /** When false, no chevron / expand (title already shows everything). */
  expandable?: boolean;
  /** When false, show a quiet placeholder row (no chevron). */
  filled?: boolean;
  icon: ReactNode;
  open: boolean;
  onToggle: () => void;
  right?: ReactNode;
  title: string;
}) {
  const canExpand = filled && expandable;
  const row = (
    <>
      <span
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center",
          filled ? "text-[#6a45b8]" : "text-[#b0a9bc]",
        )}
      >
        {icon}
      </span>
      <span
        className={cn(
          "min-w-0 flex-1 text-sm line-clamp-2",
          filled ? "font-bold text-[#1c133b]" : "font-semibold text-[#6f6a82]",
        )}
      >
        {title}
      </span>
      {right ? (
        <span
          className={cn(
            "shrink-0 text-[11px] font-normal tabular-nums",
            filled ? "text-[#5a5470]" : "text-[#6f6a82]",
          )}
        >
          {right}
        </span>
      ) : null}
    </>
  );

  return (
    <div className="border-b border-[#e4daf5] last:border-b-0">
      <div className="flex w-full items-center gap-1 px-2 py-2 sm:px-3">
        {canExpand ? (
          <button
            className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-1.5 text-left touch-manipulation hover:bg-black/[0.03]"
            onClick={onToggle}
            type="button"
          >
            {row}
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3 px-2 py-1.5">
            {row}
          </div>
        )}
        {canExpand ? (
          <button
            aria-expanded={open}
            aria-label={open ? "Hide details" : "Show details"}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#6f6a82] touch-manipulation hover:bg-black/[0.03]"
            onClick={onToggle}
            type="button"
          >
            <ChevronDown
              className={cn("h-4 w-4 transition", open && "rotate-180")}
            />
          </button>
        ) : null}
      </div>
      {canExpand && open && children ? (
        <div className="px-4 pb-4 pl-[3.25rem] text-sm font-bold text-[#1c133b]">
          {children}
        </div>
      ) : null}
    </div>
  );
}

function BasketPanel({
  addOns,
  address,
  alternateTimes = [],
  amount,
  bathrooms,
  bedrooms,
  customDates = [],
  chosenVisitEstimates = [],
  durationHint = null,
  durationHours,
  footer = null,
  frequencyLabel,
  hasPets = null,
  headerTitle = "My basket",
  hourlyRatePence = null,
  priorityAreas = [],
  promo = null,
  promoDiscountLabel,
  promoDiscountPence = null,
  setupFeePence = 0,
  setupFeePerHourPence = 0,
  followingAmount = null,
  secondVisit = null,
  collapseCleaning = false,
  scheduledDate,
  scheduledTime,
  serviceLabel,
  standardLabel,
  showHeader = true,
}: BasketProps & {
  footer?: ReactNode;
  headerTitle?: string;
  showHeader?: boolean;
}) {
  const [open, setOpen] = useState({
    schedule: false,
    /** Open when a category is already chosen so the £/h rate is visible. */
    service: Boolean(serviceLabel),
  });
  useEffect(() => {
    if (collapseCleaning) setOpen((c) => ({ ...c, service: false }));
  }, [collapseCleaning]);
  const [promoOpen, setPromoOpen] = useState(Boolean(promo?.code));
  const promoInputId = useId();
  const promoRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (promo?.code) setPromoOpen(true);
  }, [promo?.code]);
  useEffect(() => {
    if (!promoOpen) return;

    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (target && promoRef.current?.contains(target)) return;
      setPromoOpen(false);
    }

    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [promoOpen]);
  const prevServiceLabel = useRef(serviceLabel);
  useEffect(() => {
    if (serviceLabel && serviceLabel !== prevServiceLabel.current) {
      setOpen((current) => ({ ...current, service: true }));
    }
    prevServiceLabel.current = serviceLabel;
  }, [serviceLabel]);
  const hasAnything = Boolean(address || serviceLabel || scheduledDate);
  const when = formatWhen(scheduledDate, scheduledTime);
  const scheduleDates =
    customDates.length > 0
      ? customDates
      : scheduledDate
        ? [scheduledDate]
        : [];

  if (!hasAnything) {
    return (
      <div className={cn("overflow-hidden rounded-[1.25rem]", BASKET_SURFACE)}>
        {showHeader ? (
          <p className="px-5 pt-5 text-center text-base font-bold text-[#1c133b]">
            {headerTitle}
          </p>
        ) : null}
        <div className="flex flex-col items-center px-6 pb-8 pt-6 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            alt=""
            className="h-28 w-28 bg-transparent object-contain"
            height={112}
            src="/images/booking/astronaut.png"
            width={112}
          />
          <p className="mt-4 text-base font-bold text-[#1c133b]">Welcome!</p>
          <p className="mt-1 text-sm leading-6 text-[#5a5470]">
            We can&apos;t wait to take care of your home.
          </p>
        </div>
        {footer ? (
          <div className="border-t border-[#e4daf5] px-5 py-4 text-center">
            {footer}
          </div>
        ) : null}
      </div>
    );
  }

  /** Line items show £/h; the Cleaning header already shows the visit total. */
  const hourlyLabel =
    hourlyRatePence != null ? formatHourlyRate(hourlyRatePence) : undefined;

  const serviceLines: {
    detail?: string;
    key: string;
    label: string;
    price?: string;
  }[] = [];
  if (serviceLabel) {
    serviceLines.push({
      key: "service",
      label: serviceLabel,
      price: hourlyLabel,
    });
  } else if (hourlyLabel) {
    serviceLines.push({
      key: "hourly",
      label: "Hourly rate",
      price: hourlyLabel,
    });
  }
  if (frequencyLabel) {
    serviceLines.push({ key: "frequency", label: frequencyLabel });
  }
  if (durationHours != null) {
    serviceLines.push({
      key: "duration",
      label: durationHint
        ? `For ${formatDuration(durationHours)} · ${durationHint}`
        : `For ${formatDuration(durationHours)}`,
    });
  } else if (durationHint) {
    serviceLines.push({ key: "duration-hint", label: durationHint });
  }
  if (standardLabel) {
    serviceLines.push({ key: "standard", label: standardLabel });
  }
  if (bedrooms != null || bathrooms != null) {
    const parts = [
      bedrooms != null ? `${bedrooms} bed` : null,
      bathrooms != null ? `${bathrooms} bath` : null,
    ].filter(Boolean);
    if (parts.length) {
      serviceLines.push({ key: "rooms", label: parts.join(" · ") });
    }
  }
  if (hasPets === true) {
    serviceLines.push({ key: "pets", label: "Pets present" });
  } else if (hasPets === false) {
    serviceLines.push({ key: "pets", label: "No pets" });
  }
  if (priorityAreas.length) {
    serviceLines.push({
      key: "priority",
      label: `Priority: ${priorityAreas.join(", ")}`,
    });
  }
  for (const addOn of addOns) {
    // Quiet rows (free-duration extras) show the label only.
    // Priced rows show £/h, visit total stays on the Cleaning header.
    if (addOn.quiet) {
      serviceLines.push({
        key: `addon-${addOn.label}`,
        label: addOn.label,
      });
      continue;
    }
    const price =
      addOn.amount > 0
        ? addOn.hourly
          ? formatHourlyRate(addOn.amount)
          : formatMoney(addOn.amount)
        : undefined;
    serviceLines.push({
      detail: addOn.detail,
      key: `addon-${addOn.label}`,
      label: addOn.label,
      price,
    });
  }
  if (promoDiscountPence != null && promoDiscountPence > 0) {
    serviceLines.push({
      key: "promo",
      label: promoDiscountLabel ?? "Promo",
      price: `−${formatMoney(promoDiscountPence)}`,
    });
  }
  /** Cleaning header shows the visit total; priced lines below use £/h where applicable. */
  const cleaningTotalLabel = amount != null ? formatMoney(amount) : null;

  const times = [
    scheduledTime,
    ...alternateTimes.filter((slot) => slot !== scheduledTime),
  ].filter(Boolean);

  const hasChosenDates = chosenVisitEstimates.length > 0;
  const multiSchedule = scheduleDates.length > 1;
  const scheduleTitle = multiSchedule
    ? `${scheduleDates.length} dates`
    : when ?? "Date of the session";
  /** Single date+time already lives in the title, don't repeat it in the body. */
  const scheduleExpandable =
    multiSchedule || times.length > 1;

  const addressFilled = Boolean(address);
  const serviceFilled = Boolean(serviceLabel);
  const scheduleFilled = scheduleDates.length > 0 || times.length > 0;

  return (
    <div className={cn("overflow-hidden rounded-[1.25rem]", BASKET_SURFACE)}>
      {showHeader ? (
        <div className="border-b border-[#e4daf5] px-5 py-4">
          <p className="text-center text-base font-bold text-[#1c133b]">
            {headerTitle}
          </p>
        </div>
      ) : null}

      <BasketSection
        expandable={false}
        filled={addressFilled}
        icon={<MapPin className="h-5 w-5" weight="fill" />}
        onToggle={() => {}}
        open={false}
        title={address ? formatBasketAddress(address) : "Add your address"}
      />

      <BasketSection
        filled={serviceFilled || amount != null}
        icon={<ShoppingCart className="h-5 w-5" weight="fill" />}
        onToggle={() => setOpen((c) => ({ ...c, service: !c.service }))}
        open={open.service}
        right={
          open.service || !cleaningTotalLabel ? undefined : (
            <span className="block text-right">
              <span className="block text-sm font-semibold text-[#1c133b]">
                {followingAmount != null && followingAmount > 0
                  ? hasChosenDates ? `${formatMoney(followingAmount)} next visit` : `${formatMoney(followingAmount)}/session`
                  : cleaningTotalLabel}
              </span>
              {followingAmount != null && followingAmount > 0 ? (
                <span className="block">
                  (1st session: {cleaningTotalLabel}
                  {setupFeePence > 0 ? " incl. setup fee" : ""})
                </span>
              ) : setupFeePence > 0 ? (
                <span className="block">(incl. setup fee)</span>
              ) : null}
            </span>
          )
        }
        title="Cleaning"
      >
        {serviceLines.length ? (
          <ul className="space-y-1.5">
            {serviceLines.map((line) => (
              <li
                className="flex items-baseline justify-between gap-3"
                key={line.key}
              >
                <span className="min-w-0">
                  · {line.label}
                  {line.detail ? (
                    <span className="mt-0.5 block text-[11px] font-normal text-[#6f6a82]">
                      {line.detail}
                    </span>
                  ) : null}
                </span>
                {line.price ? (
                  <span className="shrink-0 text-[11px] font-normal tabular-nums text-[#5a5470]">
                    {line.price}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="font-semibold text-[#6f6a82]">
            Choose your cleaning session.
          </p>
        )}
        {cleaningTotalLabel ? (
          <div className="mt-3 space-y-2 border-t border-[#e4daf5] pt-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 font-semibold text-[#1c133b]">
                {followingAmount != null ? "First session total" : "Total"}
                {setupFeePence > 0 && setupFeePerHourPence > 0 ? (
                  <span className="font-normal text-[#5a5470]">
                    {" "}
                    (incl. a {formatHourlyRate(setupFeePerHourPence)} setup fee)
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-[#1c133b]">
                {cleaningTotalLabel}
              </span>
            </div>
            {secondVisit && secondVisit.amount > 0 ? (
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 font-semibold text-[#1c133b]">
                  Second session total
                  <span className="font-normal text-[#5a5470]"> ({secondVisit.note})</span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-[#1c133b]">
                  {formatMoney(secondVisit.amount)}
                </span>
              </div>
            ) : null}
            {followingAmount != null && followingAmount > 0 ? (
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 font-semibold text-[#1c133b]">
                  {secondVisit && secondVisit.amount > 0 ? "Sessions after that" : hasChosenDates ? "Next visit estimate" : "Following sessions total"}
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-[#1c133b]">
                  {formatMoney(followingAmount)}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}
      </BasketSection>

      {promo ? (
        <div
          className="border-b border-[#e4daf5] px-4 py-3 sm:px-5"
          ref={promoRef}
        >
          {!promoOpen ? (
            <div className="flex justify-center">
              <button
                className="text-sm font-semibold text-[#1c133b] underline underline-offset-2 touch-manipulation"
                onClick={() => setPromoOpen(true)}
                type="button"
              >
                Add a promo code
              </button>
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-center gap-2">
                <Input
                  aria-label="Promo code"
                  autoFocus
                  className="h-9 w-[8.5rem] shrink-0 rounded-lg border-2 border-[#1c133b] bg-transparent px-2.5 text-sm focus-visible:ring-1 focus-visible:ring-[#1c133b] focus-visible:ring-offset-0"
                  id={promoInputId}
                  onChange={(event) => promo.onChange(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      promo.onValidate();
                    }
                  }}
                  placeholder="Promo code"
                  value={promo.code}
                />
                <button
                  className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg bg-[#1c133b] px-3 text-sm font-semibold text-white touch-manipulation disabled:opacity-40"
                  disabled={!promo.code.trim() || !promo.addressReady}
                  onClick={promo.onValidate}
                  type="button"
                >
                  Add
                </button>
              </div>
              {promo.feedback ? (
                <p className="mt-2 text-center text-xs leading-5 text-[#5a5470]" role="status">
                  {promo.feedback}
                </p>
              ) : null}
              {!promo.addressReady ? (
                <p className="mt-2 text-center text-xs leading-5 text-[#6f6a82]">
                  Promo codes apply once your address is saved at payment.
                </p>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      <BasketSection
        expandable={scheduleExpandable}
        filled={scheduleFilled}
        icon={<Clock className="h-5 w-5" weight="fill" />}
        onToggle={() => setOpen((c) => ({ ...c, schedule: !c.schedule }))}
        open={scheduleExpandable ? open.schedule : false}
        title={scheduleTitle}
      >
        {scheduleExpandable ? (
          scheduleDates.length || times.length ? (
            <ul className="space-y-1.5">
              {multiSchedule ? (
                <>
                  {scheduleDates.map((date) => (
                    <li key={date}>· {formatDay(date)}</li>
                  ))}
                  {times.length ? (
                    <li>
                      · Times for all days:{" "}
                      {times.map((slot) => slot.slice(0, 5)).join(", ")}
                    </li>
                  ) : null}
                </>
              ) : times.length > 1 ? (
                <li>
                  · Also available:{" "}
                  {times
                    .slice(1)
                    .map((slot) => slot.slice(0, 5))
                    .join(", ")}
                </li>
              ) : null}
            </ul>
          ) : (
            <p>Choose a date for your session.</p>
          )
        ) : null}
      </BasketSection>
      {hasChosenDates ? (
        <section className="border-t border-[#e4daf5] px-5 py-4 text-sm">
          <h3 className="font-semibold text-[#1c133b]">Upcoming visits</h3>
          <p className="mt-1 leading-6 text-[#5a5470]">
            {chosenVisitEstimates.map(({ date, amount }) => {
              const day = formatDay(date)?.replace(",", "") ?? date;
              return amount === null ? day : `${day} (${formatMoney(amount)} est.)`;
            }).join(", ")}
          </p>
        </section>
      ) : null}
      {footer ? (
        <div className="border-t border-[#e4daf5] px-5 py-4 text-center">
          {footer}
        </div>
      ) : null}
    </div>
  );
}

/** Desktop sticky sidebar basket (hidden below lg). */
export function BookingBasket({
  footer = null,
  ...props
}: BasketProps & { footer?: ReactNode }) {
  return (
    <aside className="hidden w-full lg:sticky lg:top-20 lg:block">
      <BasketPanel {...props} footer={footer} />
    </aside>
  );
}

/** Read-only basket-style summary, used on booking detail. */
export function BookingSummaryCard({
  title = "Booking details",
  ...props
}: BasketProps & { title?: string }) {
  return <BasketPanel {...props} headerTitle={title} />;
}

/** Mobile bottom sheet. WeCasa-style “My basket”. Closed via bar chevron. */
export function BookingBasketSheet({
  footer = null,
  onClose,
  open,
  ...props
}: BasketProps & {
  footer?: ReactNode;
  onClose: () => void;
  open: boolean;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }

    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      previous?.focus?.();
    };
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div
      aria-labelledby={titleId}
      aria-modal="true"
      className="fixed inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] top-0 z-[60] flex items-end justify-center bg-black/40 lg:hidden"
      role="dialog"
    >
      <button
        aria-label="Close basket"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
        type="button"
      />
      <div
        className="relative flex max-h-[min(78dvh,34rem)] w-full flex-col overflow-hidden rounded-t-[1.25rem] border border-transparent bg-[#fffefb] outline-none"
        ref={panelRef}
        tabIndex={-1}
      >
        <div className="flex shrink-0 flex-col items-center px-4 pb-4 pt-2">
          <button
            aria-label="Close basket"
            className="inline-flex h-11 w-14 items-center justify-center rounded-full text-[#1c133b] touch-manipulation hover:bg-[#f3f3f5]"
            onClick={onClose}
            type="button"
          >
            <ChevronDown className="h-6 w-6" strokeWidth={2.5} />
          </button>
          <h2
            className="mt-1 text-base font-bold text-[#1c133b]"
            id={titleId}
          >
            My basket
          </h2>
        </div>
        <div className="overflow-y-auto overscroll-contain border-t border-[#e8e8eb] px-3 pb-3 pt-3">
          <BasketPanel {...props} footer={footer} showHeader={false} />
        </div>
      </div>
    </div>
  );
}
