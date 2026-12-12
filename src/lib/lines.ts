/**
 * Transit-line wayfinding map.
 * Each site path maps to one color line (Collect, Make, Genuary) or none.
 */

export type SiteLine = "collect" | "make" | "genuary";

const COLLECT_PREFIXES = [
    "/explore",
    "/generator",
    "/piece",
    "/market",
    "/mints",
    "/mine",
    "/offers",
    "/tezos",
    "/wallet",
] as const;

const MAKE_PREFIXES = ["/studio", "/templates", "/docs", "/bridge"] as const;

const GENUARY_PREFIXES = ["/genuary"] as const;

function matchesPrefix(pathname: string, prefix: string): boolean {
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * Returns the transit line for a pathname, or null for the home page and neutral routes.
 */
export function lineForPath(pathname: string | null | undefined): SiteLine | null {
    if (!pathname) return null;
    const clean = pathname.split(/[?#]/)[0] || "/";
    if (clean === "/") return null;

    for (const prefix of GENUARY_PREFIXES) {
        if (matchesPrefix(clean, prefix)) return "genuary";
    }
    for (const prefix of COLLECT_PREFIXES) {
        if (matchesPrefix(clean, prefix)) return "collect";
    }
    for (const prefix of MAKE_PREFIXES) {
        if (matchesPrefix(clean, prefix)) return "make";
    }
    return null;
}

export const LINE_TOKENS = {
    collect: {
        light: "#b45309",
        dark: "#fbbf24",
        tintLight: "#fef3c7",
        tintDark: "#451a03",
        fgLight: "#ffffff",
        fgDark: "#09090b",
    },
    make: {
        light: "#0f766e",
        dark: "#2dd4bf",
        tintLight: "#ccfbf1",
        tintDark: "#042f2e",
        fgLight: "#ffffff",
        fgDark: "#09090b",
    },
} as const;
