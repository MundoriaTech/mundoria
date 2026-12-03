import { HowItWorksSection } from "@/components/marketing/landing/how-it-works-section";

/** Under category / place heroes, same “Why Mundoria works” block as the old landing section. */
export function PhotoFeatureBand({
  cardBodies,
  heading,
}: {
  cardBodies?: readonly [string, string, string];
  heading?: string;
} = {}) {
  return <HowItWorksSection cardBodies={cardBodies} heading={heading} />;
}
