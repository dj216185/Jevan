import type { Config } from "tailwindcss";

/**
 * MARIGOLD & INK — warm cream near-white, warm near-black ink, marigold primary.
 * The live values live as CSS custom properties in index.css so light and dark
 * are one layout with two value sets; these named scales exist for the few
 * places a literal Tailwind colour class reads better than an rgb(var(--…)).
 */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: ["class", '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        cream: {
          DEFAULT: "#FFFCF6",
          50: "#FFFEFB",
          100: "#FFFCF6",
          200: "#FAF4EA",
          300: "#F6EDE0",
          400: "#FDE8CD",
        },
        ink: {
          DEFAULT: "#241C14",
          50: "#F7F4F0",
          400: "#A69784",
          500: "#7A6A58",
          600: "#5A4C3D",
          700: "#3D3125",
          800: "#241C14",
          900: "#191309",
          950: "#0F0B06",
        },
        marigold: {
          DEFAULT: "#E07A2C",
          200: "#F7D3AE",
          300: "#F0B078",
          400: "#E8934D",
          500: "#E07A2C",
          600: "#C25E13",
          700: "#A8480F",
        },
        // Warm charcoal for dark mode — the room got dark, the lamp didn't change.
        umber: {
          DEFAULT: "#1A1511",
          800: "#231C17",
          900: "#1A1511",
          950: "#14100D",
        },
      },
      fontFamily: {
        sans: [
          "Inter var",
          "Inter",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "sans-serif",
        ],
        serif: ["Spectral", "Lora", "Iowan Old Style", "Georgia", "serif"],
        deva: ["Noto Serif Devanagari", "Noto Sans Devanagari", "serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      fontSize: {
        base: ["1.0625rem", { lineHeight: "1.75" }],
        lg: ["1.1875rem", { lineHeight: "1.8" }],
        verse: ["1.25rem", { lineHeight: "2.05" }],
        deva: ["1.5rem", { lineHeight: "2.2" }],
        // Story headlines. Tight leading so a two-line headline reads as one unit.
        beat: ["clamp(1.75rem, 5vw, 3rem)", { lineHeight: "1.12", letterSpacing: "-0.02em" }],
      },
      maxWidth: {
        column: "46rem",
      },
      boxShadow: {
        // Warm-tinted shadows. A neutral grey shadow on cream reads as dirt.
        card: "0 1px 2px rgba(36,28,20,0.04), 0 8px 24px -12px rgba(36,28,20,0.13)",
        lift: "0 2px 4px rgba(36,28,20,0.05), 0 18px 40px -18px rgba(36,28,20,0.2)",
        glow: "0 0 0 1px rgba(224,122,44,0.18), 0 12px 36px -14px rgba(224,122,44,0.32)",
      },
      keyframes: {
        "token-in": {
          from: { opacity: "0", filter: "blur(2px)" },
          to: { opacity: "1", filter: "blur(0)" },
        },
        "chip-pulse": {
          "0%, 100%": { backgroundColor: "rgba(224,122,44,0.12)" },
          "50%": { backgroundColor: "rgba(224,122,44,0.32)" },
        },
        shimmer: {
          "100%": { transform: "translateX(100%)" },
        },
        "rise-in": {
          from: { opacity: "0", transform: "translateY(14px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "ember": {
          "0%, 100%": { opacity: "0.55" },
          "50%": { opacity: "1" },
        },
      },
      animation: {
        "token-in": "token-in 260ms ease-out both",
        "chip-pulse": "chip-pulse 1.1s ease-in-out 2",
        shimmer: "shimmer 1.6s infinite",
        "rise-in": "rise-in 480ms cubic-bezier(0.22,1,0.36,1) both",
        ember: "ember 2.6s ease-in-out infinite",
      },
    },
  },
  plugins: [],
} satisfies Config;
