/** Mutez as tez, at the precision the number deserves. */
export function tez(mutez: number): string {
    const t = mutez / 1_000_000;
    if (t === 0) return "0 ꜩ";
    if (Math.abs(t) < 0.01) return `${t.toFixed(6).replace(/0+$/, "")} ꜩ`;
    // Locale pinned to en-US: server and browser locales can disagree on
    // digit grouping, and a hydration mismatch on that fails the render.
    return `${t.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 6,
    })} ꜩ`;
}

export function bps(n: number): string {
    return `${(n / 100).toFixed(2).replace(/\.00$/, "")}%`;
}

export function shortAddress(a: string): string {
    if (!a || a.length < 12) return a;
    return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

const UTC_DATE = new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
});

/** "December 30 at 00:00 UTC". */
export function utcMoment(iso: string): string {
    const d = new Date(iso);
    return `${UTC_DATE.format(d)} at ${d.toISOString().slice(11, 16)} UTC`;
}
