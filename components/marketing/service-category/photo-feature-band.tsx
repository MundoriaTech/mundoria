import { HowItWorksSection } from "@/components/marketing/landing/how-it-works-section";

/** Under category / place heroes, same “Why Mundoria works” block as the old landing section. */
export function PhotoFeatureBand({
  cardBodies,
  heading,
  pricingFirst,
}: {
  cardBodies?: readonly [string, string, string];
  heading?: string;
  pricingFirst?: boolean;
} = {}) {
  return <HowItWorksSection cardBodies={cardBodies} heading={heading} pricingFirst={pricingFirst} />;
}
