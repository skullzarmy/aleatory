import type { Config } from "tailwindcss";

export default {
    // The dark variant is declared in globals.css with `@custom-variant`,
    // which is where v4 takes it from.
    content: [
        "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
        "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
        "./src/lib/**/*.{js,ts,jsx,tsx,mdx}",
    ],
    theme: {
        extend: {
            colors: {
                // Aleatory's own accent; the rest of the tokens are shared
                // with rejkt.
                //
                // Royal blue (#4169e1) carries white text at 4.85:1, just
                // clearing AA. The 600 shade used on the one control that
                // appears on every page sits at 6.64:1. Ratios are asserted
                // in brand.test.ts.
                alea: {
                    "50": "#f0f4ff",
                    "100": "#dae4fd",
                    "200": "#b9cbfb",
                    "300": "#8da9f4",
                    "400": "#6084e9",
                    "500": "#4770e1",
                    "600": "#3c67dd",
                    "700": "#2750c1",
                    "800": "#244399",
                    "900": "#203777",
                },
                background: "hsl(var(--background))",
                foreground: "hsl(var(--foreground))",
                card: {
                    DEFAULT: "hsl(var(--card))",
                    foreground: "hsl(var(--card-foreground))",
                    background: "hsl(var(--card-background))",
                },
                popover: {
                    DEFAULT: "hsl(var(--popover))",
                    foreground: "hsl(var(--popover-foreground))",
                },
                primary: {
                    DEFAULT: "hsl(var(--primary))",
                    foreground: "hsl(var(--primary-foreground))",
                },
                secondary: {
                    DEFAULT: "hsl(var(--secondary))",
                    foreground: "hsl(var(--secondary-foreground))",
                },
                muted: {
                    DEFAULT: "hsl(var(--muted))",
                    foreground: "hsl(var(--muted-foreground))",
                },
                accent: {
                    DEFAULT: "hsl(var(--accent))",
                    foreground: "hsl(var(--accent-foreground))",
                },
                destructive: {
                    DEFAULT: "hsl(var(--destructive))",
                    foreground: "hsl(var(--destructive-foreground))",
                },
                border: "hsl(var(--border))",
                input: "hsl(var(--input))",
                ring: "hsl(var(--ring))",
                warning: {
                    DEFAULT: "hsl(var(--warning))",
                    foreground: "hsl(var(--warning-foreground))",
                },
                success: {
                    DEFAULT: "hsl(var(--success))",
                    foreground: "hsl(var(--success-foreground))",
                },
                genuary: {
                    DEFAULT: "hsl(var(--genuary))",
                    foreground: "hsl(var(--genuary-foreground))",
                    soft: "hsl(var(--genuary-soft))",
                    "soft-foreground": "hsl(var(--genuary-soft-foreground))",
                },
                line: {
                    collect: "var(--line-collect)",
                    "collect-tint": "var(--line-collect-tint)",
                    "collect-fg": "var(--line-collect-fg)",
                    make: "var(--line-make)",
                    "make-tint": "var(--line-make-tint)",
                    "make-fg": "var(--line-make-fg)",
                    active: "var(--line-active)",
                    "active-fg": "var(--line-active-fg)",
                    "active-tint": "var(--line-active-tint)",
                },
            },
            borderRadius: {
                lg: "var(--radius)",
                md: "calc(var(--radius) - 2px)",
                sm: "calc(var(--radius) - 4px)",
            },
            keyframes: {
                "accordion-down": {
                    from: { height: "0" },
                    to: { height: "var(--radix-accordion-content-height)" },
                },
                "accordion-up": {
                    from: { height: "var(--radix-accordion-content-height)" },
                    to: { height: "0" },
                },
                shimmer: {
                    "100%": { transform: "translateX(100%)" },
                },
            },
            animation: {
                "accordion-down": "accordion-down 0.2s ease-out",
                "accordion-up": "accordion-up 0.2s ease-out",
            },
        },
    },
} satisfies Config;
