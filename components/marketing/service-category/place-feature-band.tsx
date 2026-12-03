import { PhotoFeatureBand } from "@/components/marketing/service-category/photo-feature-band";

/** Place pages use the same photo feature band as category/service marketing. */
export function PlaceFeatureBand({
  cardBodies,
  heading,
}: {
  cardBodies?: readonly [string, string, string];
  heading?: string;
} = {}) {
  return <PhotoFeatureBand cardBodies={cardBodies} heading={heading} />;
}
