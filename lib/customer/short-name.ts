/** "Sarah Mensah" → "Sarah M." (what customers see of a cleaner's name). */
export function shortName(full: string | null | undefined, fallback = "Your cleaner") {
  const parts = (full ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return fallback;
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}
