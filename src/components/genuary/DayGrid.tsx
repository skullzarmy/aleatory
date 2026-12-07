import { Lock } from "lucide-react";
import { GENUARY, GENUARY_DAYS } from "@/lib/genuary";
import { dayArtSeed, renderGenerativeSvg } from "@/lib/genuary-art";

export interface GenuaryDayTileMeta {
    readonly entryCount?: number;
    readonly entrantCount?: number;
    readonly href?: string;
}

/**
 * Reusable 31-day Genuary calendar grid.
 * Each day renders a deterministic generative SVG seeded from its day number.
 * Locked days stay dimmed and reveal "Jan N" on hover or keyboard focus.
 */
export function DayGrid({
    revealedThroughDay = 0,
    activeDay = null,
    dayMeta,
}: {
    /** Days <= revealedThroughDay render unlocked. 0 before Jan 1. */
    revealedThroughDay?: number;
    /** Highlighted UTC day during January (1..31), or null outside January. */
    activeDay?: number | null;
    /** Optional per-day chain metadata used when the Phase 3 hub goes live. */
    dayMeta?: Readonly<Record<number, GenuaryDayTileMeta>>;
}) {
    const days = Array.from({ length: GENUARY_DAYS }, (_, i) => i + 1);

    return (
        <section
            aria-labelledby="genuary-month-heading"
            className="mx-auto max-w-7xl px-4 pt-14 sm:pt-16"
        >
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                    <h2
                        id="genuary-month-heading"
                        className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                    >
                        {GENUARY.grid.heading}
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">{GENUARY.grid.subheading}</p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card-background px-3 py-1 font-mono text-xs font-medium text-muted-foreground">
                    <Lock className="h-3.5 w-3.5 text-genuary" aria-hidden="true" />
                    {GENUARY.grid.lockedBadge}
                </span>
            </div>

            <ol className="mt-6 grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 md:grid-cols-6 lg:grid-cols-8">
                {days.map((day) => {
                    const locked = day > revealedThroughDay;
                    const isActive = activeDay === day;
                    const meta = dayMeta?.[day];
                    const svg = renderGenerativeSvg(dayArtSeed(day), {
                        size: 120,
                        family: (day - 1) % 6,
                    });

                    return (
                        <li key={day}>
                            <a
                                href={meta?.href ?? "#how-to-enter"}
                                aria-label={
                                    locked
                                        ? `Day ${day}, unlocks Jan ${day} at 00:00 UTC`
                                        : `Day ${day}, Jan ${day}`
                                }
                                className={`group relative flex h-full flex-col overflow-hidden rounded-lg border transition-colors ${
                                    isActive
                                        ? "border-genuary bg-card-background ring-1 ring-genuary"
                                        : locked
                                          ? "border-border/70 bg-card-background/70 hover:border-genuary/60 focus-visible:border-genuary"
                                          : "border-border bg-card-background hover:border-genuary"
                                }`}
                            >
                                <div className="relative aspect-square w-full overflow-hidden bg-background/40">
                                    <div
                                        aria-hidden="true"
                                        className={`h-full w-full p-2 transition-opacity duration-200 ${
                                            locked
                                                ? "opacity-45 group-hover:opacity-80 group-focus-visible:opacity-80"
                                                : "opacity-95"
                                        }`}
                                        // Deterministic build-time SVG generated strictly from day number.
                                        dangerouslySetInnerHTML={{ __html: svg }}
                                    />

                                    {locked && (
                                        <span
                                            aria-hidden="true"
                                            className="pointer-events-none absolute inset-0 flex items-center justify-center bg-background/75 font-mono text-xs font-semibold text-foreground opacity-0 backdrop-blur-[2px] transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                                        >
                                            Jan {day}
                                        </span>
                                    )}
                                </div>

                                <div className="flex items-center justify-between gap-1 border-t border-border/60 px-2.5 py-2">
                                    <span
                                        className={`font-mono text-xs font-semibold ${
                                            isActive
                                                ? "text-genuary"
                                                : locked
                                                  ? "text-muted-foreground group-hover:text-foreground group-focus-visible:text-foreground"
                                                  : "text-foreground"
                                        }`}
                                    >
                                        Day {day}
                                    </span>
                                    {locked ? (
                                        <Lock
                                            className="h-3 w-3 shrink-0 text-muted-foreground/80"
                                            aria-hidden="true"
                                        />
                                    ) : meta?.entryCount !== undefined ? (
                                        <span className="font-mono text-[11px] text-muted-foreground">
                                            {meta.entryCount}
                                        </span>
                                    ) : (
                                        <span className="font-mono text-[11px] text-genuary">
                                            Jan {day}
                                        </span>
                                    )}
                                </div>
                            </a>
                        </li>
                    );
                })}

                {/* 32nd colophon tile balances the 4x8 desktop gallery grid */}
                <li
                    aria-hidden="true"
                    className="hidden flex-col justify-between rounded-lg border border-dashed border-border/80 bg-card-background/40 p-3 lg:flex"
                >
                    <span className="font-mono text-xs font-semibold uppercase tracking-wider text-genuary">
                        {GENUARY.grid.colophonTitle}
                    </span>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                        {GENUARY.grid.colophonBody}
                    </p>
                </li>
            </ol>
        </section>
    );
}
