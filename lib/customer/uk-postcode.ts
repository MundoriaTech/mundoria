/** Normalise a full UK postcode for address search. */
export function normalizeUkPostcode(value: string | null | undefined) {
  if (typeof value !== "string") return null;
  const compact = value.toUpperCase().replace(/\s+/g, "");
  if (!/^(?:GIR0AA|[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2})$/.test(compact)) return null;
  return `${compact.slice(0, -3)} ${compact.slice(-3)}`;
}
