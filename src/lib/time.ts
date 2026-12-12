/**
 * Relative timestamp formatting, kept independent of `tailwind-merge` so
 * client components rendering dates never pull CSS utilities into `/` bundles.
 */
const UNITS: [name: string, short: string, per: number][] = [
    ["second", "s", 60],
    ["minute", "m", 60],
    ["hour", "h", 24],
    ["day", "d", 7],
    ["week", "w", 4.345],
    ["month", "mo", 12],
    ["year", "y", Infinity],
];

function age(iso: string): { value: number; unit: number } | null {
    const then = new Date(iso).getTime();
    if (Number.isNaN(then)) return null;
    let value = Math.max(0, (Date.now() - then) / 1000);
    let i = 0;
    while (i < UNITS.length - 1 && value >= UNITS[i][2]) {
        value /= UNITS[i][2];
        i++;
    }
    return { value: Math.floor(value), unit: i };
}

/** "3 minutes ago", for feed rows. */
export function timeAgo(iso: string): string {
    const a = age(iso);
    if (!a) return "";
    if (a.unit === 0 && a.value < 10) return "just now";
    const unit = UNITS[a.unit][0];
    return `${a.value} ${unit}${a.value === 1 ? "" : "s"} ago`;
}

/** "3m ago". The same measurement, for a line it has to share with a name. */
export function timeAgoShort(iso: string): string {
    const a = age(iso);
    if (!a) return "";
    if (a.unit === 0 && a.value < 10) return "just now";
    return `${a.value}${UNITS[a.unit][1]} ago`;
}
