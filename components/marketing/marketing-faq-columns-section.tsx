import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type MarketingFaqColumnItem = {
  answer: ReactNode;
  question: string;
};

export function MarketingFaqColumnsSection({
  compact = false,
  footer,
  items,
  title,
  variant = "brand",
}: {
  compact?: boolean;
  footer?: ReactNode;
  items: MarketingFaqColumnItem[];
  title: string;
  /** `service` matches WeCasa subcategory FAQ cards: white tiles on a light wash. */
  variant?: "brand" | "service";
}) {
  const service = variant === "service";

  return (
    <section
      className={cn(
        "px-4 sm:px-8",
        compact ? "py-10 sm:py-12" : "py-12 sm:py-16",
        service ? "bg-[#f7f7f8]" : "bg-[#f3eef8]",
      )}
    >
      <div className="mx-auto max-w-6xl">
        <h2
          className={cn(
            "text-[1.35rem] font-semibold leading-tight tracking-[-0.03em] sm:text-2xl lg:text-[1.75rem]",
            service ? "text-[#1c133b]" : "text-[#c45c3a]",
          )}
        >
          {title}
        </h2>
        <div
          className={cn(
            compact ? "mt-6 gap-3.5 sm:gap-4" : "mt-8 gap-4 sm:gap-5",
            service
              ? "grid sm:grid-cols-2 lg:grid-cols-3"
              : "columns-1 sm:columns-2",
          )}
        >
          {items.map((faq) => (
            <article
              className={cn(
                "rounded-[1.35rem] border p-5 sm:rounded-[1.5rem]",
                !compact && "sm:p-6",
                service
                  ? "border-[#e6e6ea] bg-white"
                  : "mb-4 break-inside-avoid border-[#d8d4e0] bg-[#f7f6f8] sm:mb-5",
              )}
              key={faq.question}
            >
              <h3 className="text-[15px] font-bold leading-snug text-[#1c133b] sm:text-base">
                {faq.question}
              </h3>
              <div className={cn(
                "mt-2.5 text-sm font-normal text-[#414141] sm:text-[15px] [&_a]:font-semibold [&_a]:text-[#6a45b8] [&_a]:underline-offset-2 [&_a]:hover:underline [&_ul]:mt-2.5 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5",
                compact ? "leading-[1.45]" : "leading-6 sm:leading-7",
              )}>
                {faq.answer}
              </div>
            </article>
          ))}
        </div>
        {footer ? (
          <div className="mt-8 text-sm leading-6 text-[#414141] sm:mt-10">
            {footer}
          </div>
        ) : null}
      </div>
    </section>
  );
}
