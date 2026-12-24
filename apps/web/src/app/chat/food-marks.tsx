// Food marks drawn as SVG components for Astryx <Icon>: it sizes them and sets their colour from a token.
import { Icon } from "@astryxdesign/core/Icon";
import { HStack } from "@astryxdesign/core/Layout";
import type { SVGProps } from "react";

/** The Indian food mark: a square outline with a dot (veg, egg) or a triangle (non-veg). */
function VegDotSvg(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden {...props}>
      <rect x="1" y="1" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="8" cy="8" r="3.6" fill="currentColor" />
    </svg>
  );
}
function NonVegSvg(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden {...props}>
      <rect x="1" y="1" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8 4.2 12 11.4H4z" fill="currentColor" />
    </svg>
  );
}

const MARKS = {
  veg: { icon: VegDotSvg, color: "green", label: "Vegetarian" },
  // The theme's yellow icon is too faint on white (under 3:1), so the egg mark uses its orange.
  egg: { icon: VegDotSvg, color: "orange", label: "Contains egg" },
  nonveg: { icon: NonVegSvg, color: "red", label: "Non-vegetarian" },
} as const;

export function VegMark({ type }: { type: string }) {
  const mark = MARKS[type as keyof typeof MARKS] ?? MARKS.nonveg;
  return (
    <HStack role="img" aria-label={mark.label} vAlign="center">
      <Icon icon={mark.icon} color={mark.color} size="sm" />
    </HStack>
  );
}

function ChilliSvg(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden {...props}>
      <path d="M11.6 2.2c-.4-.5-1.1-.4-1.3.2l-.2.7c-1 .1-1.8.8-2.1 1.8C7.2 8 5.4 10.4 2.6 11.6c-.6.3-.5 1.2.2 1.3 4.6.8 8.6-1.8 9.4-6.3.2-1-.1-1.9-.8-2.5l.4-.6c.3-.5.2-1.1-.2-1.3z" />
    </svg>
  );
}

/** Spice 0-5 as five chillies, the first `level` in red. The whole row has one accessible name. */
export function SpiceMeter({ level }: { level: number }) {
  const n = Math.max(0, Math.min(5, Math.round(level)));
  return (
    <HStack gap={0} vAlign="center" role="img" aria-label={n === 0 ? "Not spicy" : `Spice ${n} of 5`}>
      {Array.from({ length: 5 }, (_, i) => (
        <Icon key={i} icon={ChilliSvg} size="xsm" color={i < n ? "red" : "disabled"} />
      ))}
    </HStack>
  );
}
