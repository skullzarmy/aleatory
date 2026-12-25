/**
 * Genuary 2027 sub-navigation: which tabs exist, where they point, and which
 * one is active for a path. Kept free of React so the rules are testable on
 * their own and the component stays a thin view over them.
 */

export interface GenuaryNavFlags {
    showCup: boolean;
    showRules: boolean;
    /** Wrapped takes the first tab after Overview once the event is over. */
    showWrapped: boolean;
}

export interface GenuaryNavLink {
    href: string;
    label: string;
    active: boolean;
    /** Days stamped on the connected wallet's card, on the Stamp card tab. */
    stampedDays?: number;
}

/** The connected wallet's stamp card, which the Stamp card tab then opens. */
export interface OwnCard {
    wallet: string;
    /** Null until it is known. */
    stampedDays: number | null;
}

/** Pages that belong to the Rules tab and carry the rule documents row. */
const RULES_PATHS = [
    "/genuary/rules",
    "/genuary/cup/rules",
    "/docs/genuary-tags",
    "/docs/genuary-draw",
    "/docs/genuary-cup",
] as const;

function clean(pathname: string | null | undefined): string {
    const path = (pathname ?? "").split(/[?#]/)[0] || "/";
    return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

function isUnder(path: string, prefix: string): boolean {
    return path === prefix || path.startsWith(`${prefix}/`);
}

/** True for every page that shows the rule documents row. */
export function isGenuaryRulesPath(pathname: string | null | undefined): boolean {
    const path = clean(pathname);
    return RULES_PATHS.some((p) => p === path);
}

/** The Genuary tabs, in order, with the active one marked. */
export function genuaryNavTabs(
    pathname: string | null | undefined,
    { showCup, showRules, showWrapped }: GenuaryNavFlags,
    ownCard?: OwnCard | null,
): GenuaryNavLink[] {
    const path = clean(pathname);
    const rules = isGenuaryRulesPath(path);
    const tabs: GenuaryNavLink[] = [
        {
            href: "/genuary",
            label: "Overview",
            active: path === "/genuary" || isUnder(path, "/genuary/draw"),
        },
    ];
    if (showWrapped) {
        tabs.push({
            href: ownCard ? `/genuary/wrapped/${ownCard.wallet}` : "/genuary/wrapped",
            label: "Wrapped",
            active: isUnder(path, "/genuary/wrapped"),
        });
    }
    if (showCup) {
        tabs.push({
            href: "/genuary/cup",
            label: "Collector's Cup",
            active: !rules && isUnder(path, "/genuary/cup"),
        });
    }
    tabs.push(
        {
            href: ownCard ? `/genuary/stamps/${ownCard.wallet}` : "/genuary/stamps",
            label: "Stamp card",
            active: isUnder(path, "/genuary/stamps"),
            stampedDays: ownCard?.stampedDays ?? undefined,
        },
        {
            href: "/genuary/theater",
            label: "Theater",
            active: isUnder(path, "/genuary/theater"),
        },
        {
            href: showRules ? "/genuary/rules" : "/docs/genuary-tags",
            label: "Rules",
            active: rules,
        },
        {
            href: "/genuary/changes",
            label: "Changes log",
            active: isUnder(path, "/genuary/changes"),
        },
    );
    return tabs;
}

/** The rule documents, in order, with the current one marked. */
export function genuaryRulesLinks(
    pathname: string | null | undefined,
    { showCup, showRules }: GenuaryNavFlags,
): GenuaryNavLink[] {
    const path = clean(pathname);
    const links: Array<{ href: string; label: string; shown: boolean }> = [
        { href: "/genuary/rules", label: "Official Rules", shown: showRules },
        { href: "/genuary/cup/rules", label: "Collector's Cup rules", shown: showCup },
        { href: "/docs/genuary-tags", label: "Entry spec", shown: true },
        { href: "/docs/genuary-draw", label: "Draw method", shown: true },
        { href: "/docs/genuary-cup", label: "Cup counting method", shown: showCup },
    ];
    return links
        .filter((l) => l.shown)
        .map(({ href, label }) => ({ href, label, active: path === href }));
}
