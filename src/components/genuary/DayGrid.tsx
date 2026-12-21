import { Lock } from "lucide-react";
import { GENUARY, GENUARY_DAYS, genuaryDayDate } from "@/lib/genuary";
import { dayArtSeed, renderGenerativeSvg } from "@/lib/genuary-art";
import type { StoredPrompt } from "@/lib/genuary-themes";
import { GenuaryInMemoryBadge, alsoAcceptedLabel } from "./GenuaryTribute";

export interface GenuaryDayTileMeta {
    readonly entryCount?: number;
    readonly entrantCount?: number;
    readonly href?: string;
}

/**
 * Reusable 31-day Genuary calendar grid.
 * Each day renders a deterministic generative SVG seeded from its day number.
 * Locked tiles stay dimmed until themes are revealed. Once the themes file is
 * published, each tile carries its day's theme, so this grid is the one place
 * the 31 themes are listed before the event.
 */
export function DayGrid({
    revealedThroughDay = 0,
    activeDay = null,
    dayMeta,
    prompts,
    themesPublished = false,
    windowStartIso = GENUARY.startsAtIso,
}: {
    /** Days <= revealedThroughDay render unlocked. 0 before Jan 1. */
    revealedThroughDay?: number;
    /** Highlighted UTC day during January (1..31), or null outside January. */
    activeDay?: number | null;
    /** Optional per-day chain metadata used when the Phase 3 hub goes live. */
    dayMeta?: Readonly<Record<number, GenuaryDayTileMeta>>;
    /** Day themes, shown on each tile once `themesPublished` is true. */
    prompts?: Readonly<Record<number, StoredPrompt>>;
    themesPublished?: boolean;
    /** The event window's start, so tile dates follow a rehearsal. */
    windowStartIso?: string;
}) {
    const days = Array.from({ length: GENUARY_DAYS }, (_, i) => i + 1);
    const shortDate = (day: number) => {
        const date = genuaryDayDate(day, windowStartIso);
        return `${date.monthShort} ${date.date}`;
    };

    return (
        <section
            id="themes"
            aria-labelledby="genuary-month-heading"
            className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
        >
            {/* Earlier shared links point at #prompts. */}
            <span id="prompts" aria-hidden="true" />
            <div>
                <h2
                    id="genuary-month-heading"
                    className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                    {GENUARY.grid.heading}
                </h2>
                {themesPublished ? (
                    <p className="mt-2 text-sm text-muted-foreground sm:text-base">
                        {GENUARY.grid.leadPublished}
                    </p>
                ) : (
                    <p className="mt-2 text-sm text-muted-foreground sm:text-base">
                        {GENUARY.grid.leadPrefix}{" "}
                        <a
                            href={GENUARY.links.dailyPromptsHref}
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-foreground underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                        >
                            {GENUARY.grid.leadLinkLabel}
                        </a>{" "}
                        {GENUARY.grid.leadSuffix}
                    </p>
                )}
            </div>

            <ol className="mt-6 grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 md:grid-cols-6 lg:grid-cols-8">
                {days.map((day) => {
                    const prompt = themesPublished ? prompts?.[day] : undefined;
                    const locked = day > revealedThroughDay && !prompt;
                    const isActive = activeDay === day;
                    const honored = Boolean(prompt?.inMemoryOf);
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
                                    prompt
                                        ? `Day ${day}, ${shortDate(day)}: ${prompt.title}`
                                        : locked
                                          ? `Day ${day}`
                                          : `Day ${day}, ${shortDate(day)}`
                                }
                                className={`group relative flex h-full flex-col overflow-hidden rounded-lg border transition-colors ${
                                    isActive || honored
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
                                            {shortDate(day)}
                                        </span>
                                    )}
                                </div>

                                {prompt && (
                                    <div className="px-2.5 pb-2.5">
                                        {prompt.inMemoryOf && (
                                            <span className="mb-1.5 block">
                                                <GenuaryInMemoryBadge
                                                    name={prompt.inMemoryOf}
                                                    size="sm"
                                                />
                                            </span>
                                        )}
                                        <p className="line-clamp-3 text-xs font-medium leading-snug text-foreground">
                                            {prompt.title}
                                        </p>
                                        {prompt.alsoAccepted && (
                                            <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                                                {alsoAcceptedLabel(prompt.alsoAccepted)}
                                            </p>
                                        )}
                                    </div>
                                )}
                            </a>
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}
