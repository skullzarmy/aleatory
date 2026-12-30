import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccountLink } from "@/components/account/AccountLink";
import { DayTurn } from "@/components/genuary/DayTurn";
import { GenuaryInMemoryBadge } from "@/components/genuary/GenuaryTribute";
import { GENUARY, GENUARY_DAYS, dayCutoffIso, genuaryDayDate } from "@/lib/genuary";
import { formatUtcLongDate, formatUtcMinute } from "@/lib/genuary-cup-visibility";
import {
    getDrawResult,
    getGenuaryNow,
    getGenuaryWindowStartIso,
    getRevealedPrompts,
    revealedThroughDay,
    safePublicRead,
} from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

type Params = Promise<{ day: string }>;

/** What the draw's own codes come to in words. */
const EXCLUDED: Record<string, string> = { "max-wins": "Already won twice" };

function parseDayParam(raw: string): number | null {
    if (!/^\d{1,2}$/.test(raw)) return null;
    const n = Number.parseInt(raw, 10);
    return n >= 1 && n <= GENUARY_DAYS ? n : null;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { day: raw } = await params;
    const day = parseDayParam(raw);
    if (!day) return { title: "Draw not found" };
    return {
        title: `Genuary 2027 · Day ${day} Draw`,
        description: `Daily draw record for Genuary 2027 Day ${day} on Aleatory.`,
        alternates: { canonical: `/genuary/draw/${day}` },
    };
}

export default async function GenuaryDrawPage({ params }: { params: Params }) {
    const { day: raw } = await params;
    const day = parseDayParam(raw);
    if (!day) notFound();

    const now = getGenuaryNow();
    const windowStartIso = getGenuaryWindowStartIso();
    const maxRevealed = revealedThroughDay(now, windowStartIso);
    const [promptsRead, resultRead] = await Promise.all([
        safePublicRead("draw:prompts", () => getRevealedPrompts(now), {}),
        safePublicRead(`draw:result:${day}`, () => getDrawResult(day), null),
    ]);
    const revealedPrompts = promptsRead.data;
    const result = resultRead.data;
    const storeUnavailable = promptsRead.degraded || resultRead.degraded;

    const prompt = day <= maxRevealed ? revealedPrompts[day] : undefined;
    const cutoff = dayCutoffIso(day, windowStartIso);
    const cutoffDay = formatUtcLongDate(cutoff);
    const opens = genuaryDayDate(day, windowStartIso);
    const opensMs = Date.parse(cutoff) - 86_400_000;

    return (
        <div className="mx-auto max-w-4xl px-4 py-10 sm:py-12">
            <Link
                href={`/genuary?day=${String(day).padStart(2, "0")}#day-section`}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-genuary"
            >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to Genuary Day {day}
            </Link>

            <header className="mt-5 border-b border-border pb-6">
                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-genuary">
                    Genuary 2027 · Daily draw
                </p>
                <h1 className="mt-2 text-3xl font-bold tracking-tight text-foreground">
                    Day {day}
                    {prompt?.title ? `: ${prompt.title}` : ""}
                </h1>
                {prompt?.inMemoryOf && (
                    <>
                        <div className="mt-3">
                            <GenuaryInMemoryBadge name={prompt.inMemoryOf} />
                        </div>
                        <p className="mt-3 text-sm leading-relaxed text-foreground">
                            {GENUARY.tribute.explainer}
                        </p>
                    </>
                )}
                <p className="mt-2 text-sm text-muted-foreground">
                    Closes {cutoffDay} at 00:00 UTC
                </p>
            </header>

            {storeUnavailable && (
                <p
                    role="status"
                    className="mt-6 rounded-xl border border-border bg-card-background px-4 py-3 text-sm text-muted-foreground"
                >
                    Live Genuary event data is temporarily unavailable. Check back shortly.
                </p>
            )}

            {!result ? (
                <div className="mt-8 rounded-xl border border-border bg-card-background p-6 text-sm text-muted-foreground">
                    <DayTurn nowIso={now.toISOString()} />
                    {now.getTime() < Date.parse(cutoff) ? (
                        <p>
                            {now.getTime() < opensMs
                                ? `Opens ${opens.month} ${opens.date} at 00:00 UTC.`
                                : `This day is open. The draw comes after it closes, ${cutoffDay} at 00:00 UTC.`}
                        </p>
                    ) : (
                        <p>
                            Draw result coming soon. The winner will be posted here once the draw is
                            recorded.
                        </p>
                    )}
                </div>
            ) : (
                <div className="mt-8 space-y-8">
                    {/* Winner or rollover summary */}
                    <section
                        aria-labelledby="draw-outcome-heading"
                        className="rounded-xl border border-genuary/40 bg-card-background p-6"
                    >
                        <h2
                            id="draw-outcome-heading"
                            className="text-xs font-semibold uppercase tracking-wider text-genuary"
                        >
                            Result
                        </h2>
                        {result.winner !== null ? (
                            <div className="mt-3 space-y-2">
                                <div className="flex flex-wrap items-center gap-3 text-base font-semibold text-foreground">
                                    <AccountLink address={result.winner} withAvatar />
                                    {result.winnerSource && (
                                        <span className="rounded border border-border bg-muted/60 px-2 py-0.5 font-mono text-xs font-medium text-foreground">
                                            {result.winnerSource}
                                        </span>
                                    )}
                                </div>
                                {result.prizeTez !== undefined && (
                                    <p className="text-sm font-semibold text-foreground">
                                        Prize: {result.prizeTez}
                                        <span className="xtz">&nbsp;XTZ</span>
                                    </p>
                                )}
                                {result.winnerGenerator && (
                                    <p className="text-sm text-muted-foreground">
                                        Generator:{" "}
                                        <Link
                                            href={`/generator/${result.winnerGenerator}`}
                                            className="font-mono text-foreground underline underline-offset-4 hover:text-genuary"
                                        >
                                            {result.winnerGenerator}
                                        </Link>
                                    </p>
                                )}
                                {result.recordedAt && (
                                    <p className="text-xs text-muted-foreground">
                                        Recorded {formatUtcMinute(result.recordedAt)}
                                    </p>
                                )}
                                {result.forfeit && (
                                    <div
                                        role="status"
                                        className="mt-3 rounded-lg border border-genuary/40 bg-genuary-soft/60 p-3 text-sm text-foreground"
                                    >
                                        <p className="font-semibold">
                                            Prize forfeited (
                                            {result.forfeit.category === "ineligible"
                                                ? "ineligible winner"
                                                : "unclaimed after 14 days"}
                                            )
                                        </p>
                                        <p className="mt-1 text-xs text-muted-foreground">
                                            {result.forfeit.amountTez} XTZ moved to{" "}
                                            {result.forfeit.destination.kind === "day"
                                                ? `Day ${result.forfeit.destination.day}`
                                                : "the grand prize"}
                                            . Reason: {result.forfeit.reason}
                                        </p>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="mt-3 space-y-2">
                                <p className="text-sm text-foreground">
                                    No eligible entrants. Prize rolled into{" "}
                                    {result.rolledTo.kind === "grand"
                                        ? "the grand prize"
                                        : `Day ${result.rolledTo.day}`}
                                    .
                                </p>
                                {result.recordedAt && (
                                    <p className="text-xs text-muted-foreground">
                                        Recorded {formatUtcMinute(result.recordedAt)}
                                    </p>
                                )}
                            </div>
                        )}
                    </section>

                    {/* Optional entrants */}
                    {result.entrants !== undefined && (
                        <section
                            aria-labelledby="draw-entrants-heading"
                            className="rounded-xl border border-border bg-card-background p-6"
                        >
                            <h2
                                id="draw-entrants-heading"
                                className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                            >
                                All entrants ({result.entrants.length})
                            </h2>
                            {result.entrants.length === 0 ? (
                                <p className="mt-3 text-sm text-muted-foreground">No entrants.</p>
                            ) : (
                                <ul className="mt-4 divide-y divide-border/60 text-sm">
                                    {result.entrants.map((entrant) => (
                                        <li
                                            key={entrant.address}
                                            className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                                        >
                                            <span className="font-mono text-xs text-foreground">
                                                {entrant.address}
                                            </span>
                                            <span className="rounded border border-border bg-muted/50 px-2 py-0.5 text-xs font-medium text-foreground">
                                                {entrant.source}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>
                    )}

                    {/* Optional exclusions */}
                    {result.exclusions !== undefined && (
                        <section
                            aria-labelledby="draw-exclusions-heading"
                            className="rounded-xl border border-border bg-card-background p-6"
                        >
                            <h2
                                id="draw-exclusions-heading"
                                className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                            >
                                Exclusions ({result.exclusions.length})
                            </h2>
                            {result.exclusions.length === 0 ? (
                                <p className="mt-3 text-sm text-muted-foreground">None.</p>
                            ) : (
                                <ul className="mt-4 divide-y divide-border/60 text-sm">
                                    {result.exclusions.map((ex, i) => (
                                        <li
                                            key={`${ex.address}-${i}`}
                                            className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                                        >
                                            <span className="font-mono text-xs text-foreground">
                                                {ex.address}
                                            </span>
                                            <span className="rounded border border-border bg-muted/50 px-2 py-0.5 text-xs font-medium text-muted-foreground">
                                                {EXCLUDED[ex.reason] ?? ex.reason}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>
                    )}

                    {/* Optional sorted eligible list */}
                    {result.eligible !== undefined && (
                        <section
                            aria-labelledby="draw-eligible-heading"
                            className="rounded-xl border border-border bg-card-background p-6"
                        >
                            <h2
                                id="draw-eligible-heading"
                                className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                            >
                                Sorted eligible list ({result.eligible.length})
                            </h2>
                            {result.eligible.length === 0 ? (
                                <p className="mt-3 text-sm text-muted-foreground">
                                    No eligible wallets.
                                </p>
                            ) : (
                                <ol className="mt-4 space-y-1.5 font-mono text-xs">
                                    {result.eligible.map((addr, idx) => {
                                        const isWinner =
                                            result.winner !== null && addr === result.winner;
                                        return (
                                            <li
                                                key={addr}
                                                className={`flex items-center justify-between gap-2 rounded px-2.5 py-1.5 ${
                                                    isWinner
                                                        ? "border border-genuary/50 bg-genuary-soft font-semibold text-genuary-soft-foreground"
                                                        : "text-foreground"
                                                }`}
                                            >
                                                <span>
                                                    {idx + 1}. {addr}
                                                </span>
                                                {isWinner && <span>Winner</span>}
                                            </li>
                                        );
                                    })}
                                </ol>
                            )}
                        </section>
                    )}

                    {/* Optional matching entries */}
                    {result.matchingEntries !== undefined && (
                        <section
                            aria-labelledby="draw-entries-heading"
                            className="rounded-xl border border-border bg-card-background p-6"
                        >
                            <h2
                                id="draw-entries-heading"
                                className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                            >
                                Matching entries ({result.matchingEntries.length})
                            </h2>
                            {result.matchingEntries.length === 0 ? (
                                <p className="mt-3 text-sm text-muted-foreground">
                                    No matching entries.
                                </p>
                            ) : (
                                <ul className="mt-4 divide-y divide-border/60 text-sm">
                                    {result.matchingEntries.map((entry) => (
                                        <li key={entry.address} className="space-y-1 py-2.5">
                                            <Link
                                                href={`/generator/${entry.address}`}
                                                className="font-mono text-xs font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                                            >
                                                {entry.name
                                                    ? `${entry.name} (${entry.address})`
                                                    : entry.address}
                                            </Link>
                                            <p className="font-mono text-[11px] text-muted-foreground">
                                                Published {formatUtcMinute(entry.sealedAt)} ·{" "}
                                                {entry.creators.length}{" "}
                                                {entry.creators.length === 1
                                                    ? "creator"
                                                    : "creators"}
                                            </p>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>
                    )}

                    {/* Optional factories */}
                    {result.factories !== undefined && (
                        <section
                            aria-labelledby="draw-factories-heading"
                            className="rounded-xl border border-border bg-card-background p-6"
                        >
                            <h2
                                id="draw-factories-heading"
                                className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                            >
                                Factories ({result.factories.length})
                            </h2>
                            {result.factories.length === 0 ? (
                                <p className="mt-3 text-sm text-muted-foreground">None.</p>
                            ) : (
                                <ul className="mt-4 space-y-1.5 font-mono text-xs text-foreground">
                                    {result.factories.map((factory) => (
                                        <li key={factory} className="break-all">
                                            {factory}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>
                    )}
                </div>
            )}
        </div>
    );
}
