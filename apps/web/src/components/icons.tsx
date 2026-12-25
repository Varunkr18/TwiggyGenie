// Outline icons the Astryx built-in set does not have, as SVG components for <Icon icon={...}>.
// 24 × 24, 1.8 stroke, currentColor (Icon sets the size and the colour from a token).
import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement>;
const base = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

export const ChatIcon = (p: P) => (
  <svg aria-hidden {...base} {...p}>
    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z" />
    <path d="M8.5 9.5h7M8.5 12.5h4" />
  </svg>
);
export const StoreIcon = (p: P) => (
  <svg aria-hidden {...base} {...p}>
    <path d="M4 9.5 5.5 4h13L20 9.5" />
    <path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0" />
    <path d="M5.5 12.5V20h13v-7.5M10 20v-4.5h4V20" />
  </svg>
);
export const ReceiptIcon = (p: P) => (
  <svg aria-hidden {...base} {...p}>
    <path d="M6 3h12v18l-2.5-1.6L13 21l-2.5-1.6L8 21l-2-1.3z" />
    <path d="M9 8h6M9 11.5h6M9 15h3.5" />
  </svg>
);
export const CartIcon = (p: P) => (
  <svg aria-hidden {...base} {...p}>
    <path d="M3 4h2.2l2.3 11h10.2l2.1-7.5H6.6" />
    <circle cx="9.5" cy="19" r="1.4" />
    <circle cx="16.5" cy="19" r="1.4" />
  </svg>
);
export const UserIcon = (p: P) => (
  <svg aria-hidden {...base} {...p}>
    <circle cx="12" cy="8" r="3.8" />
    <path d="M4.5 20.5c1.2-3.8 4-5.8 7.5-5.8s6.3 2 7.5 5.8" />
  </svg>
);
export const HomeIcon = (p: P) => (
  <svg aria-hidden {...base} {...p}>
    <path d="M3.5 11 12 4l8.5 7" />
    <path d="M6 9.5V20h12V9.5" />
  </svg>
);
export const PlusIcon = (p: P) => (
  <svg aria-hidden {...base} strokeWidth={2.2} {...p}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const MinusIcon = (p: P) => (
  <svg aria-hidden {...base} strokeWidth={2.2} {...p}>
    <path d="M5 12h14" />
  </svg>
);
export const PinIcon = (p: P) => (
  <svg aria-hidden {...base} {...p}>
    <path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" />
    <circle cx="12" cy="10" r="2.3" />
  </svg>
);
export const SparkleIcon = (p: P) => (
  <svg aria-hidden {...base} fill="currentColor" stroke="none" {...p}>
    <path d="M12 2.5 13.9 9 20.5 11l-6.6 2-1.9 6.5L10.1 13 3.5 11l6.6-2zM19 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" />
  </svg>
);
export const ShieldIcon = (p: P) => (
  <svg aria-hidden {...base} {...p}>
    <path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z" />
    <path d="m8.8 12 2.2 2.2 4.2-4.4" />
  </svg>
);
export const StarIcon = (p: P) => (
  <svg aria-hidden {...base} fill="currentColor" stroke="none" {...p}>
    <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />
  </svg>
);
export const ScooterIcon = (p: P) => (
  <svg aria-hidden {...base} {...p}>
    <circle cx="6" cy="17.5" r="2.5" />
    <circle cx="18" cy="17.5" r="2.5" />
    <path d="M8.5 17.5h7l2-6h-4M13.5 7.5h3l1 4M4 13.5h6l1.5 4" />
  </svg>
);
export const MoonIcon = (p: P) => (
  <svg aria-hidden {...base} {...p}>
    <path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" />
  </svg>
);
export const PencilIcon = (p: P) => (
  <svg aria-hidden {...base} {...p}>
    <path d="m4 20 1-4L16 5l3 3L8 19z" />
  </svg>
);

// Voice (speak the replies): a speaker with sound waves, and the same speaker muted.
export const VolumeIcon = (p: P) => (
  <svg aria-hidden {...base} {...p}>
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
    <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
  </svg>
);
export const VolumeOffIcon = (p: P) => (
  <svg aria-hidden {...base} {...p}>
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
    <path d="m16 9.5 5 5m0-5-5 5" />
  </svg>
);
