import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import Image from "next/image";

const RADIUS = {
  element: "var(--radius-element)",
  container: "var(--radius-container)",
  full: "var(--radius-full)",
  none: "0",
} as const;

/**
 * A food photo from public/food, optimized and lazy-loaded by next/image. The ratio box reserves its space, so
 * nothing shifts while it loads. Decorative photos pass alt="" (the dish name is always in text beside them).
 */
export function FoodPhoto({
  src,
  alt,
  ratio = 4 / 3,
  sizes,
  radius = "element",
  isPriority = false,
}: {
  src: string;
  alt: string;
  ratio?: number;
  /** next/image sizes, e.g. "(max-width: 600px) 50vw, 240px". */
  sizes: string;
  radius?: keyof typeof RADIUS;
  isPriority?: boolean;
}) {
  return (
    <AspectRatio ratio={ratio} shape={radius === "full" ? "ellipse" : "rectangle"}>
      <Image
        src={src}
        alt={alt}
        fill
        sizes={sizes}
        priority={isPriority}
        className="food-photo"
        style={{ objectFit: "cover", borderRadius: RADIUS[radius] }}
      />
    </AspectRatio>
  );
}
