// Genie, Twiggy's mascot: an original drawing (a lamp-genie with a chef's toque and a swirl tail).
// Colours come from theme tokens, so it follows the theme.
const fill = (token: string) => ({ fill: `var(${token})` });
const stroke = (token: string) => ({ stroke: `var(${token})` });

export function Mascot({ size = 160, label = "Genie, the Twiggy mascot" }: { size?: number; label?: string | null }) {
  const isDecorative = label === null;
  return (
    <svg
      viewBox="0 0 160 180"
      width={size}
      height={(size * 180) / 160}
      role={isDecorative ? undefined : "img"}
      aria-label={isDecorative ? undefined : label}
      aria-hidden={isDecorative || undefined}
    >
      {/* swirl tail */}
      <path
        d="M80 118c18 8 30 22 22 36-6 10-22 12-30 4-6-6-2-14 6-14"
        fill="none"
        strokeWidth="14"
        strokeLinecap="round"
        style={stroke("--color-accent")}
      />
      {/* body */}
      <path d="M44 96c0-22 16-36 36-36s36 14 36 36c0 18-14 30-36 30S44 114 44 96z" style={fill("--color-accent")} />
      {/* apron */}
      <path d="M62 98h36v10c0 8-8 14-18 14s-18-6-18-14z" style={fill("--color-background-surface")} />
      <circle cx="80" cy="108" r="3" style={fill("--color-accent")} />
      {/* arms */}
      <path d="M46 92c-12 2-18 10-16 18" fill="none" strokeWidth="9" strokeLinecap="round" style={stroke("--color-accent")} />
      <path d="M114 92c12-2 20-10 20-20" fill="none" strokeWidth="9" strokeLinecap="round" style={stroke("--color-accent")} />
      {/* serving cloche in the raised hand */}
      <path d="M118 66a18 12 0 0 1 36 0z" style={fill("--color-border-emphasized")} />
      <rect x="114" y="65" width="44" height="5" rx="2.5" style={fill("--color-text-secondary")} />
      <circle cx="136" cy="51" r="3" style={fill("--color-text-secondary")} />
      {/* head */}
      <circle cx="80" cy="56" r="26" style={fill("--color-background-muted")} />
      {/* eyes and smile */}
      <path d="M68 54q4-5 8 0M84 54q4-5 8 0" fill="none" strokeWidth="3" strokeLinecap="round" style={stroke("--color-text-primary")} />
      <path d="M72 64q8 7 16 0" fill="none" strokeWidth="3" strokeLinecap="round" style={stroke("--color-text-primary")} />
      <circle cx="65" cy="63" r="3.5" style={fill("--color-accent-muted")} />
      <circle cx="95" cy="63" r="3.5" style={fill("--color-accent-muted")} />
      {/* chef's toque */}
      <path
        d="M58 34c-8-2-12-10-8-17 4-6 12-7 17-3 2-7 9-11 16-10 7 1 12 6 12 12 6-3 14 0 16 6 2 7-2 13-9 14z"
        style={fill("--color-background-surface")}
      />
      <path
        d="M58 34c-8-2-12-10-8-17 4-6 12-7 17-3 2-7 9-11 16-10 7 1 12 6 12 12 6-3 14 0 16 6 2 7-2 13-9 14z"
        fill="none"
        strokeWidth="2.5"
        style={stroke("--color-border-emphasized")}
      />
      <rect
        x="58"
        y="32"
        width="44"
        height="10"
        rx="4"
        strokeWidth="2.5"
        style={{ ...fill("--color-background-surface"), ...stroke("--color-border-emphasized") }}
      />
      {/* sparkle */}
      <path d="M26 40l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" style={fill("--color-accent")} />
      <path d="M134 18l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" style={fill("--color-accent")} />
    </svg>
  );
}

/** The small logo mark: the mascot's head and toque in a circle. */
export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden>
      <circle cx="24" cy="24" r="24" style={fill("--color-accent")} />
      <circle cx="24" cy="29" r="11" style={fill("--color-background-muted")} />
      <path d="M19 28q2.5-3 5 0M25 28q2.5-3 5 0" fill="none" strokeWidth="2" strokeLinecap="round" style={stroke("--color-text-primary")} />
      <path d="M20 33q4 3.5 8 0" fill="none" strokeWidth="2" strokeLinecap="round" style={stroke("--color-text-primary")} />
      <path d="M15 18c-3-1-4-5-2-7 2-2 5-2 7 0 1-3 4-5 7-4 3 0 5 3 5 5 3-1 6 0 6 3 1 3-1 5-4 5z" style={fill("--color-background-surface")} />
    </svg>
  );
}
