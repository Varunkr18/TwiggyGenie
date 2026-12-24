// Twiggy Warm: the M10c look (cream page, orange accent, white rounded cards, soft warm shadows).
// Light only. Contrast: white on the accent 4.53:1, accent text on cream 5.3:1, secondary text 6.5:1.
import { defineTheme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";

export const colorModes = ["light"];

const SHADOW_SOFT = "0 1px 2px rgba(120, 72, 32, 0.06), 0 6px 20px rgba(120, 72, 32, 0.07)";

export const twiggyWarmTheme = defineTheme({
  name: "twiggy-warm",
  extends: neutralTheme,
  tokens: {
    "--font-family-body": "var(--font-twiggy, ui-rounded), ui-rounded, system-ui, -apple-system, sans-serif",
    "--font-family-heading": "var(--font-twiggy, ui-rounded), ui-rounded, system-ui, -apple-system, sans-serif",

    "--color-background-body": "#FFF8F1",
    "--color-background-surface": "#FFFFFF",
    "--color-background-card": "#FFFFFF",
    "--color-background-popover": "#FFFFFF",
    "--color-background-muted": "#FBEFE3",
    "--color-background-orange": "#FFEBDD",
    "--color-background-green": "#E7F5EC",
    "--color-background-red": "#FDECEC",
    "--color-background-yellow": "#FFF4D6",

    "--color-border": "#F0E2D3",
    "--color-border-control": "#DCC7B2",
    "--color-border-emphasized": "#C9AE95",

    "--color-text-primary": "#2B1D14",
    "--color-text-secondary": "#6B5646",
    "--color-icon-primary": "#2B1D14",
    "--color-icon-secondary": "#6B5646",

    "--color-accent": "#CF4A0C",
    "--color-accent-muted": "#FFE7D6",
    "--color-on-accent": "#FFFFFF",
    "--color-text-accent": "#B93D0C",
    "--color-icon-accent": "#CF4A0C",
    "--color-text-orange": "#B93D0C",
    "--color-icon-orange": "#CF4A0C",

    "--color-success": "#15803D",
    "--color-text-success": "#15803D",
    "--color-text-green": "#15803D",
    "--color-icon-green": "#15803D",
    "--color-icon-success": "#15803D",
    "--color-error": "#B91C1C",
    "--color-text-error": "#B91C1C",
    "--color-text-red": "#B91C1C",
    "--color-icon-red": "#B91C1C",
    "--color-icon-error": "#B91C1C",

    "--color-shadow": "rgba(120, 72, 32, 0.10)",
    "--shadow-low": SHADOW_SOFT,

    "--radius-inner": "10px",
    "--radius-element": "12px",
    "--radius-container": "18px",
    "--radius-page": "24px",
  },
  components: {
    card: {
      base: { boxShadow: SHADOW_SOFT, borderColor: "#F3E7DA" },
    },
    button: {
      base: { borderRadius: "9999px" },
    },
  },
});
