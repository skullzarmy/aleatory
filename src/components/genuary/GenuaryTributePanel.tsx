import { GENUARY } from "@/lib/genuary";
import type { StoredPromptTribute } from "@/lib/genuary-themes";

function fill(template: string, values: Readonly<Record<string, string>>): string {
    return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}

/** "Honorary theme · In memory of Piero", or "Honorary theme" with no credit. */
export function tributeEyebrow(tribute: StoredPromptTribute): string {
    return tribute.credit
        ? `${GENUARY.tribute.label} · ${fill(GENUARY.tribute.inMemory, { credit: tribute.credit })}`
        : GENUARY.tribute.label;
}

/** "Genuary 2026, Day 1 · prompt by Piero", when both parts are known. */
export function tributeOrigin(tribute: StoredPromptTribute): string | null {
    return tribute.credit && tribute.origin
        ? fill(GENUARY.tribute.origin, { origin: tribute.origin, credit: tribute.credit })
        : null;
}

/** "Both themes count for Day 1. Make either one, or both." */
export function tributeBothCount(day: number): string {
    return fill(GENUARY.tribute.bothCount, { day: String(day) });
}

/**
 * An honorary theme in its own panel, beside the day's Genuary theme.
 * `hero` sits next to the Today card's headline at the same size; `section`
 * sits under a day heading and carries the both-count line itself.
 */
export function GenuaryTributePanel({
    tribute,
    day,
    variant = "section",
}: {
    tribute: StoredPromptTribute;
    day: number;
    variant?: "hero" | "section";
}) {
    const origin = tributeOrigin(tribute);
    const hero = variant === "hero";
    const TitleTag = hero ? "h2" : "p";

    return (
        <aside
            aria-label={tributeEyebrow(tribute)}
            className={`rounded-xl border-2 border-genuary/70 bg-genuary-soft text-genuary-soft-foreground ${
                hero ? "p-5 sm:p-6" : "mt-4 p-4 sm:p-5"
            }`}
        >
            <p className="font-mono text-xs font-semibold uppercase tracking-wider">
                {tributeEyebrow(tribute)}
            </p>
            <TitleTag
                className={`font-bold tracking-tight ${
                    hero ? "mt-3 text-3xl sm:text-4xl lg:text-5xl" : "mt-2 text-xl sm:text-2xl"
                }`}
            >
                {tribute.title}
            </TitleTag>
            {origin && <p className="mt-2 text-sm font-medium sm:text-base">{origin}</p>}
            <p className={`mt-3 leading-relaxed ${hero ? "text-sm sm:text-base" : "text-sm"}`}>
                {tribute.note}
            </p>
            {!hero && <p className="mt-3 text-sm font-semibold">{tributeBothCount(day)}</p>}
        </aside>
    );
}
