import Link from "next/link";
import { GENUARY_DAYS } from "@/lib/genuary";
import { GenuaryInMemoryBadge, alsoAcceptedLabel } from "./GenuaryTribute";

export interface LiveDayCardData {
    readonly day: number;
    /** "Jan 4" and "January 4", from the event window. */
    readonly dateShort: string;
    readonly dateLong: string;
    readonly revealed: boolean;
    readonly promptTitle?: string;
    readonly promptInMemoryOf?: string;
    readonly promptAlsoAccepted?: string;
    /** Null when the entries could not be read. */
    readonly entryCount: number | null;
    readonly artistCount: number;
    readonly drawWon: boolean;
    readonly weekPickAward?: number;
    readonly isGrandPrize: boolean;
}

/**
 * Live 31-day linked calendar grid for Jan 1..31 and Feb 1+.
 * 7 columns on wide, 4 on medium, 2 on compact.
 * When prompts are published, every day card shows its prompt and future days
 * show "Jan {N}" so artists can plan ahead.
 */
export function LiveDayGrid({
    days,
    selectedDay,
    todayDay,
    promptsPublished = false,
}: {
    days: readonly LiveDayCardData[];
    selectedDay: number;
    todayDay: number | null;
    promptsPublished?: boolean;
}) {
    return (
        <section
            aria-labelledby="genuary-live-month-heading"
            className="mx-auto max-w-7xl px-4 pt-10 sm:pt-12"
        >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                    <h2
                        id="genuary-live-month-heading"
                        className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                    >
                        The {GENUARY_DAYS} days
                    </h2>
                    {promptsPublished && (
                        <p className="mt-1 text-sm text-muted-foreground">
                            Every theme is out. Each day runs 00:00 to 23:59 UTC.
                        </p>
                    )}
                </div>
                <Link
                    href="/genuary/changes"
                    className="text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-genuary"
                >
                    Changes log
                </Link>
            </div>

            <ol className="mt-5 grid grid-cols-2 gap-2.5 md:grid-cols-4 lg:grid-cols-7">
                {days.map((d) => {
                    const dayParam = String(d.day).padStart(2, "0");
                    const isSelected = d.day === selectedDay;
                    const isToday = d.day === todayDay;

                    return (
                        <li key={d.day}>
                            <Link
                                href={
                                    d.revealed
                                        ? `/genuary?day=${dayParam}#day-section`
                                        : "#how-to-enter"
                                }
                                aria-current={isSelected && d.revealed ? "page" : undefined}
                                className={`flex h-full min-h-[112px] flex-col justify-between rounded-xl border p-3 transition-colors ${
                                    isSelected && d.revealed
                                        ? "border-genuary bg-card-background ring-2 ring-genuary/70"
                                        : d.revealed
                                          ? "border-border bg-card-background hover:border-genuary"
                                          : "border-border/60 bg-muted/30 text-muted-foreground hover:border-border"
                                }`}
                            >
                                <div>
                                    <div className="flex items-center justify-between gap-1">
                                        <span
                                            className={`font-mono text-xs font-bold ${
                                                isToday || (isSelected && d.revealed)
                                                    ? "text-genuary"
                                                    : d.revealed
                                                      ? "text-foreground"
                                                      : "text-muted-foreground"
                                            }`}
                                        >
                                            Day {d.day}
                                            <span className="sr-only">, </span>
                                        </span>
                                        {isToday ? (
                                            <span className="rounded bg-genuary-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-genuary-soft-foreground">
                                                Today
                                                <span className="sr-only">, </span>
                                            </span>
                                        ) : !d.revealed ? (
                                            <span className="font-mono text-[10px] text-muted-foreground">
                                                {d.dateShort}
                                            </span>
                                        ) : null}
                                    </div>

                                    {d.promptTitle ? (
                                        <>
                                            <p
                                                className={`mt-1.5 line-clamp-2 text-xs font-medium leading-snug ${
                                                    d.revealed
                                                        ? "text-foreground"
                                                        : "text-muted-foreground"
                                                }`}
                                            >
                                                {d.promptTitle}
                                                <span className="sr-only">, </span>
                                            </p>
                                            {d.promptInMemoryOf && (
                                                <span className="mt-1.5 block">
                                                    <GenuaryInMemoryBadge
                                                        name={d.promptInMemoryOf}
                                                        size="sm"
                                                    />
                                                    <span className="sr-only">, </span>
                                                </span>
                                            )}
                                            {d.promptAlsoAccepted && (
                                                <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                                                    {alsoAcceptedLabel(d.promptAlsoAccepted)}
                                                    <span className="sr-only">, </span>
                                                </p>
                                            )}
                                        </>
                                    ) : d.revealed ? (
                                        <p className="mt-1.5 line-clamp-2 text-xs font-medium leading-snug text-foreground">
                                            {d.dateLong}
                                            <span className="sr-only">, </span>
                                        </p>
                                    ) : (
                                        <p className="mt-2 text-xs text-muted-foreground">
                                            {d.dateShort}
                                        </p>
                                    )}
                                </div>

                                {d.revealed && (
                                    <div className="mt-2.5 space-y-1.5">
                                        {d.entryCount !== null && (
                                            <p className="font-mono text-[11px] text-muted-foreground">
                                                {d.entryCount}{" "}
                                                {d.entryCount === 1 ? "entry" : "entries"} ·{" "}
                                                {d.artistCount}{" "}
                                                {d.artistCount === 1 ? "artist" : "artists"}
                                            </p>
                                        )}
                                        {(d.drawWon || d.weekPickAward || d.isGrandPrize) && (
                                            <div className="flex flex-wrap gap-1">
                                                {d.drawWon && (
                                                    <span className="rounded border border-genuary/40 bg-genuary-soft px-1.5 py-0.5 text-[10px] font-semibold text-genuary-soft-foreground">
                                                        Daily draw
                                                        <span className="sr-only"> won</span>
                                                    </span>
                                                )}
                                                {d.weekPickAward && (
                                                    <span className="rounded border border-border bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-foreground">
                                                        Week {d.weekPickAward} pick
                                                    </span>
                                                )}
                                                {d.isGrandPrize && (
                                                    <span className="rounded bg-genuary px-1.5 py-0.5 text-[10px] font-semibold text-genuary-foreground">
                                                        Grand prize
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </Link>
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}
