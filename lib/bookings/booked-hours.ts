/**
 * A first visit with the free hour is stored with the free hour included in
 * its length (e.g. 2 booked hours + 1 free = 3 h on site). Customers think in
 * the hours they booked and pay for, so the change-booking screens show and
 * take booked hours, and the free hour is added back here.
 */

type ChangeRow = { field: string; from: string; to: string };

export function freeHoursOf(offerFreeHours: number | null | undefined) {
  const hours = Number(offerFreeHours ?? 0);
  return Number.isFinite(hours) && hours > 0 ? hours : 0;
}

/** Booked (paid) hours from the stored on-site length. */
export function bookedHoursFor(storedHours: number, freeHours: number) {
  return Math.max(1, Number((storedHours - freeHours).toFixed(2)));
}

/** Stored on-site length from the booked (paid) hours. */
export function onSiteHoursFor(bookedHours: number, freeHours: number) {
  return Number((bookedHours + freeHours).toFixed(2));
}

/** Shows a length change to the customer in booked hours. */
export function customerLengthChanges<T extends ChangeRow>(changes: T[], freeHours: number): T[] {
  if (freeHours <= 0) return changes;
  const booked = (text: string) => {
    const hours = Number.parseFloat(text);
    return Number.isFinite(hours) ? `${bookedHoursFor(hours, freeHours)} h` : text;
  };
  return changes.map((change) =>
    change.field === "Length"
      ? { ...change, field: "Hours booked", from: booked(change.from), to: booked(change.to) }
      : change,
  );
}
