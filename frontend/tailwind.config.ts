import type { Config } from "tailwindcss";

const token = (name: string) => `var(--${name})`;

const config: Config = {
  content: ["./src/components/**/*.{ts,tsx}", "./src/app/**/*.{ts,tsx}"],
  theme: {
    // Only the design tokens from globals.css, so no screen can invent its own colour
    colors: {
      transparent: "transparent",
      current: "currentColor",
      ground: token("ground"),
      panel: token("panel"),
      raised: token("raised"),
      ink: { DEFAULT: token("ink"), soft: token("ink-soft") },
      muted: token("muted"),
      line: { DEFAULT: token("line"), strong: token("line-strong") },
      accent: { DEFAULT: token("accent"), deep: token("accent-deep"), soft: token("accent-soft"), ink: token("accent-ink") },
      // The violet field of the Pro plan and the drawn thumbnail look the same in both themes
      field: { DEFAULT: 'oklch(47% 0.24 290)', ink: 'oklch(98% 0.01 300)', deep: 'oklch(35% 0.2 290)' },
      picture: { DEFAULT: 'oklch(60% 0.17 292)', low: 'oklch(40% 0.17 290)', subject: 'oklch(88% 0.06 300)', ink: 'oklch(25% 0.08 290)' },
      bad: token("bad"),
    },
    fontFamily: {
      display: ["var(--font-outfit)", "system-ui", "sans-serif"],
      sans: ["var(--font-onest)", "system-ui", "sans-serif"],
    },
  },
  plugins: [],
};
export default config;
