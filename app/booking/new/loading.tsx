import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function Loading() {
  return <div className="mx-auto w-full max-w-6xl px-4 py-8"><PageSkeleton label="Loading your booking" /></div>;
}
