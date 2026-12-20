import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { AccountLink } from "@/components/account/AccountLink";
import { CopyCommandButton } from "@/components/genuary/CopyCommandButton";
import { GenuaryInMemoryBadge } from "@/components/genuary/GenuaryTribute";
import { tzktLink } from "@/lib/config";
import { GENUARY, GENUARY_DAYS, dayCutoffIso } from "@/lib/genuary";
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
        description: `Verifiable daily random draw record for Genuary 2027 Day ${day} on Aleatory.`,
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
    const command = `node scripts/genuary-draw.mjs --day ${day}`;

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
                <p className="mt-2 font-mono text-xs text-muted-foreground">Cutoff: {cutoff}</p>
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
                    {now.getTime() < Date.parse(cutoff) ? (
                        <p>
                            This day is still open. The draw closes after the UTC cutoff ({cutoff}).
                        </p>
                    ) : (
                        <p>
                            Draw result coming soon. We&apos;re adding this day&apos;s free entries
                            and publishing the frozen record.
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
                        {result.winner ? (
                            <div className="mt-3 space-y-2">
                                <div className="flex flex-wrap items-center gap-3 text-base font-semibold text-foreground">
                                    <AccountLink address={result.winner} withAvatar />
                                    <span className="rounded border border-border bg-muted/60 px-2 py-0.5 font-mono text-xs font-medium text-foreground">
                                        {result.winnerSource}
                                    </span>
                                </div>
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
                                <p className="font-mono text-xs text-muted-foreground">
                                    Index {result.index} of {result.eligible.length} eligible
                                </p>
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
                            <p className="mt-3 text-sm text-foreground">
                                No eligible entrants. Prize rolled into{" "}
                                {result.rolledTo?.kind === "grand"
                                    ? "the grand prize"
                                    : `Day ${result.rolledTo?.day ?? day + 1}`}
                                .
                            </p>
                        )}
                    </section>

                    {/* Seed block & digest */}
                    <section
                        aria-labelledby="draw-seed-heading"
                        className="rounded-xl border border-border bg-card-background p-6"
                    >
                        <h2
                            id="draw-seed-heading"
                            className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                        >
                            Seed and computation
                        </h2>
                        <dl className="mt-4 space-y-3 text-sm">
                            <div className="grid grid-cols-1 gap-1 sm:grid-cols-[160px_1fr]">
                                <dt className="font-medium text-muted-foreground">Seed block</dt>
                                <dd className="font-mono text-foreground">
                                    <a
                                        href={tzktLink(result.seedBlock.hash)}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 break-all underline underline-offset-4 hover:text-genuary"
                                    >
                                        Level {result.seedBlock.level} ({result.seedBlock.hash})
                                        <ArrowUpRight
                                            className="h-3.5 w-3.5 shrink-0"
                                            aria-hidden
                                        />
                                    </a>
                                </dd>
                            </div>
                            <div className="grid grid-cols-1 gap-1 sm:grid-cols-[160px_1fr]">
                                <dt className="font-medium text-muted-foreground">Block time</dt>
                                <dd className="font-mono text-foreground">
                                    {result.seedBlock.timestamp}
                                </dd>
                            </div>
                            <div className="grid grid-cols-1 gap-1 sm:grid-cols-[160px_1fr]">
                                <dt className="font-medium text-muted-foreground">SHA-256 input</dt>
                                <dd className="break-all font-mono text-xs text-foreground">
                                    {result.seedBlock.hash}:{result.day}
                                </dd>
                            </div>
                            <div className="grid grid-cols-1 gap-1 sm:grid-cols-[160px_1fr]">
                                <dt className="font-medium text-muted-foreground">
                                    SHA-256 digest
                                </dt>
                                <dd className="break-all font-mono text-xs text-foreground">
                                    {result.digest}
                                </dd>
                            </div>
                            <div className="grid grid-cols-1 gap-1 sm:grid-cols-[160px_1fr]">
                                <dt className="font-medium text-muted-foreground">Winner index</dt>
                                <dd className="font-mono text-foreground">
                                    {result.index === null
                                        ? "n/a (0 eligible)"
                                        : `${result.index} (BigInt("0x" + digest) % ${result.eligible.length})`}
                                </dd>
                            </div>
                            <div className="grid grid-cols-1 gap-1 sm:grid-cols-[160px_1fr]">
                                <dt className="font-medium text-muted-foreground">
                                    Free entries JSON
                                </dt>
                                <dd className="font-mono text-xs">
                                    <a
                                        href={`/genuary/draw/${day}/free-entries.json`}
                                        className="text-genuary underline underline-offset-4 hover:opacity-80"
                                    >
                                        /genuary/draw/{day}/free-entries.json
                                    </a>
                                </dd>
                            </div>
                        </dl>
                    </section>

                    {/* Entrants */}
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

                    {/* Exclusions */}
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
                                            {ex.reason}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>

                    {/* Sorted eligible list */}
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
                                    const isWinner = idx === result.index;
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
                                                {idx}. {addr}
                                            </span>
                                            {isWinner && <span>Winner</span>}
                                        </li>
                                    );
                                })}
                            </ol>
                        )}
                    </section>
                </div>
            )}

            {/* Verify locally */}
            <section
                aria-labelledby="draw-verify-heading"
                className="mt-8 rounded-xl border border-border bg-card-background p-6"
            >
                <h2 id="draw-verify-heading" className="text-sm font-semibold text-foreground">
                    Check it yourself
                </h2>
                <p className="mt-2 text-xs text-muted-foreground">
                    Run from a clone of{" "}
                    <a
                        href="https://github.com/skullzarmy/aleatory"
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                    >
                        github.com/skullzarmy/aleatory
                    </a>{" "}
                    with Node 20 or later.
                </p>
                <div className="mt-3">
                    <CopyCommandButton command={command} />
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                    Full draw rules and verification steps are in the{" "}
                    <Link
                        href={GENUARY.links.drawSpec}
                        className="font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                    >
                        draw specification
                    </Link>
                    .
                </p>
            </section>
        </div>
    );
}
