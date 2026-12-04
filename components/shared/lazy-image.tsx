import Image, { type ImageProps } from "next/image";

import { IMAGE_PREVIEWS } from "@/lib/images/placeholders";

type LazyImageProps = Omit<ImageProps, "loading" | "priority"> & {
  /** Set true only for above-the-fold LCP images (hero, logo in nav). */
  priority?: boolean;
};

/** Next.js Image with explicit lazy-loading defaults for below-the-fold media. */
export function LazyImage({
  alt = "",
  priority = false,
  ...props
}: LazyImageProps) {
  const preview = props.blurDataURL ?? (typeof props.src === "string" ? IMAGE_PREVIEWS[props.src] : undefined);
  return (
    <Image
      alt={alt}
      loading={priority ? undefined : "lazy"}
      priority={priority}
      placeholder={preview ? "blur" : undefined}
      blurDataURL={preview}
      {...props}
    />
  );
}
