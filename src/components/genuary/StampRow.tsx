import { GENUARY_DAYS } from "@/lib/genuary";

/**
 * 31-cell Genuary participation stamp row. Pairs color fill with visible day
 * numbers and an accessible summary so status never relies on color alone.
 */
export function StampRow({
    daysEntered,
    totalDays,
    currentStreak,
    longestStreak,
}: {
    daysEntered: readonly number[];
    totalDays: number;
    currentStreak: number;
    longestStreak: number;
}) {
    const entered = new Set(daysEntered);
    const days = Array.from({ length: GENUARY_DAYS }, (_, i) => i + 1);

    return (
        <div className="space-y-3">
            <p className="text-sm font-medium text-foreground">
                {totalDays} of {GENUARY_DAYS} days · Current streak {currentStreak} · Longest{" "}
                {longestStreak}
            </p>
            <ol
                aria-label="Genuary 2027 days entered"
                className="grid grid-cols-7 gap-1.5 sm:grid-cols-11 lg:grid-cols-[repeat(31,minmax(0,1fr))]"
            >
                {days.map((day) => {
                    const hit = entered.has(day);
                    return (
                        <li
                            key={day}
                            aria-label={`Day ${day}: ${hit ? "entered" : "not entered"}`}
                            title={`Day ${day}: ${hit ? "entered" : "not entered"}`}
                            className={`flex h-8 items-center justify-center rounded border font-mono text-[11px] font-semibold ${
                                hit
                                    ? "border-genuary bg-genuary text-genuary-foreground"
                                    : "border-border/70 bg-muted/40 text-muted-foreground"
                            }`}
                        >
                            {day}
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}
