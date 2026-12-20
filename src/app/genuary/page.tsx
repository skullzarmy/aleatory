import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { AccountLink } from "@/components/account/AccountLink";
import { AutoList } from "@/components/feed/AutoGrid";
import { GeneratorCard } from "@/components/generator/GeneratorCard";
import { CollectorsCupBand } from "@/components/genuary/CollectorsCupBand";
import { PrizeGroupHeading } from "@/components/genuary/PrizeGroupHeading";
import { CollectorsCupStrip } from "@/components/genuary/CollectorsCupStrip";
import { DayGrid } from "@/components/genuary/DayGrid";
import { GenuaryFaq } from "@/components/genuary/GenuaryFaq";
import { GenuaryHero } from "@/components/genuary/GenuaryHero";
import { GenuaryClosingCard, GenuaryTodayCard } from "@/components/genuary/GenuaryTodayCard";
import { HowToEnter } from "@/components/genuary/HowToEnter";
import { LiveDayGrid, type LiveDayCardData } from "@/components/genuary/LiveDayGrid";
import { ParticipationTracker } from "@/components/genuary/ParticipationTracker";
import { BRAND, tzktLink } from "@/lib/config";
import {
    GENUARY,
    GENUARY_DAYS,
    GENUARY_FREE_ENTRY_COPY,
    currentGenuaryDayTag,
    dayCutoffIso,
    formatTotalPoolLine,
    getGenuaryAwardsForWindow,
    getGenuaryClockState,
    type GenuaryAwardId,
} from "@/lib/genuary";
import { fetchGenuaryEntries, type GenuaryChainEntry } from "@/lib/genuary-chain";
import { getCachedCupStandings } from "@/lib/genuary-cup-chain";
import { activeCupWinner } from "@/lib/genuary-cup-core.mjs";
import { isCupVisible } from "@/lib/genuary-cup-visibility";
import {
    getAllDrawResults,
    getAllPayouts,
    getAllPicks,
    getGenuaryNow,
    getGenuaryRehearsalInfo,
    getGenuaryWindowStartIso,
    getRevealedPrompts,
    getThemesPublished,
    revealedThroughDay,
    safePublicRead,
    type StoredPrompt,
} from "@/lib/genuary-store";
import { resolveNames } from "@/lib/identity";
import { shortAddress } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    alternates: { canonical: GENUARY.route },
    title: GENUARY.meta.title,
    description: GENUARY.meta.description,
    openGraph: {
        type: "website",
        title: GENUARY.hero.title,
        description: GENUARY.meta.description,
        url: `${BRAND.url}${GENUARY.route}`,
    },
    twitter: {
        card: "summary_large_image",
        title: GENUARY.hero.title,
        description: GENUARY.meta.description,
    },
};

const WEEKDAYS = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
] as const;

function utcWeekdayForEventDay(day: number, windowStartIso: string): string {
    const ms = Date.parse(windowStartIso) + (day - 1) * 86_400_000;
    return WEEKDAYS[new Date(ms).getUTCDay()];
}

function awardForDay(day: number): GenuaryAwardId {
    if (day <= 7) return "week-1";
    if (day <= 14) return "week-2";
    if (day <= 21) return "week-3";
    return "week-4";
}

function parseRequestedDay(raw: string | undefined, fallbackDay: number, maxDay: number): number {
    if (!raw || !/^\d{1,2}$/.test(raw)) return fallbackDay;
    const n = Number.parseInt(raw, 10);
    if (n < 1 || n > maxDay) return fallbackDay;
    return n;
}

export default async function GenuaryPage({
    searchParams,
}: {
    searchParams: Promise<{ day?: string }>;
}) {
    const now = getGenuaryNow();
    const windowStartIso = getGenuaryWindowStartIso();
    const rehearsal = getGenuaryRehearsalInfo();
    const clockOffsetMs = rehearsal.active ? now.getTime() - Date.now() : 0;
    const awards = getGenuaryAwardsForWindow(windowStartIso);
    const clock = getGenuaryClockState(now.getTime(), windowStartIso);
    const totalPoolLine = formatTotalPoolLine();
    const dayTag = currentGenuaryDayTag(now.getTime(), windowStartIso);
    const showRules = GENUARY.showRules;
    const showCup = isCupVisible();

    // Before Day 1 UTC: show the pre-event signage page with early prompts section.
    if (clock.phase === "before") {
        const themesPublished = getThemesPublished();
        const [promptsRead, cupState] = await Promise.all([
            safePublicRead("hub:prompts", () => getRevealedPrompts(now), {}),
            showCup ? getCachedCupStandings() : Promise.resolve(null),
        ]);
        const cupNameMap = cupState
            ? await resolveNames(cupState.data.standings.slice(0, 3).map((s) => s.wallet)).catch(
                  () => new Map<string, string>(),
              )
            : new Map<string, string>();
        const storeUnavailable = promptsRead.degraded;
        return (
            <div className="pb-16 sm:pb-20">
                {storeUnavailable && <EventStoreUnavailableNotice />}
                <GenuaryHero
                    windowStartIso={windowStartIso}
                    clockOffsetMs={clockOffsetMs}
                    showCup={showCup}
                />
                <WhoItsForSection />
                <PrizesSection
                    totalPoolLine={totalPoolLine}
                    showRules={showRules}
                    cup={
                        showCup && cupState ? (
                            <CollectorsCupBand
                                count={cupState.data}
                                finalResult={cupState.finalResult}
                                nameMap={cupNameMap}
                            />
                        ) : null
                    }
                />
                <HowToEnter dayTag={dayTag} />
                <PreEventPromptsSection prompts={promptsRead.data} published={themesPublished} />
                <DayGrid revealedThroughDay={0} activeDay={null} />
                <GenuaryFaq showRules={showRules} />
                <OpenByDesignSection showChangesLink={false} />
                <CreditsSection />
            </div>
        );
    }

    const promptsPublished = getThemesPublished();
    const [{ day: rawDay }, promptsRead, snapshot, resultsRead, picksRead, payoutsRead, cupState] =
        await Promise.all([
            searchParams,
            safePublicRead("hub:prompts", () => getRevealedPrompts(now), {}),
            fetchGenuaryEntries().catch(() => ({ factories: [], entries: [], excluded: [] })),
            safePublicRead("hub:results", () => getAllDrawResults(), {}),
            safePublicRead("hub:picks", () => getAllPicks(), {}),
            safePublicRead("hub:payouts", () => getAllPayouts(), {}),
            showCup ? getCachedCupStandings() : Promise.resolve(null),
        ]);
    const cupNameMap = cupState
        ? await resolveNames(
              [
                  ...(cupState.finalResult && activeCupWinner(cupState.finalResult)
                      ? [activeCupWinner(cupState.finalResult)!.wallet]
                      : []),
                  ...cupState.data.standings.slice(0, 3).map((s) => s.wallet),
              ].filter(Boolean),
          ).catch(() => new Map<string, string>())
        : new Map<string, string>();
    const storeUnavailable =
        promptsRead.degraded || resultsRead.degraded || picksRead.degraded || payoutsRead.degraded;
    const revealedPrompts = promptsRead.data;
    const results = resultsRead.data;
    const picks = picksRead.data;
    const payouts = payoutsRead.data;

    const maxRevealed = revealedThroughDay(now, windowStartIso);
    const todayDay = clock.phase === "live" ? clock.day : null;
    const defaultDay = todayDay ?? GENUARY_DAYS;
    const selectedDay = parseRequestedDay(rawDay, defaultDay, maxRevealed);

    // Group entries by counted UTC seal day.
    const entriesByDay = new Map<number, GenuaryChainEntry[]>();
    const entryByAddress = new Map<string, GenuaryChainEntry>();
    for (const entry of snapshot.entries) {
        entryByAddress.set(entry.address, entry);
        if (entry.day > maxRevealed) continue;
        const list = entriesByDay.get(entry.day) ?? [];
        list.push(entry);
        entriesByDay.set(entry.day, list);
    }

    // Map published picks to the day their winning generator was sealed so badges appear on the calendar.
    const weekPickByDay = new Map<number, number>();
    let grandPrizeDay: number | null = null;
    for (const award of awards) {
        const pick = picks[award.id];
        if (!pick || pick.declined) continue;
        const entry = entryByAddress.get(pick.generator);
        if (!entry) continue;
        if (award.id === "grand") {
            grandPrizeDay = entry.day;
        } else {
            const weekNum = Number(award.id.replace("week-", ""));
            weekPickByDay.set(entry.day, weekNum);
        }
    }

    const dayCards: LiveDayCardData[] = Array.from({ length: GENUARY_DAYS }, (_, idx) => {
        const d = idx + 1;
        const revealed = d <= maxRevealed;
        const dayEntries = revealed ? (entriesByDay.get(d) ?? []) : [];
        const uniqueArtists = new Set<string>();
        for (const e of dayEntries) {
            for (const c of e.creators) uniqueArtists.add(c);
        }
        return {
            day: d,
            revealed,
            promptTitle: revealed || promptsPublished ? revealedPrompts[d]?.title : undefined,
            promptTribute: revealed || promptsPublished ? revealedPrompts[d]?.tribute : undefined,
            entryCount: dayEntries.length,
            artistCount: uniqueArtists.size,
            drawWon: Boolean(results[d]?.winner),
            weekPickAward: revealed ? weekPickByDay.get(d) : undefined,
            isGrandPrize: revealed && grandPrizeDay === d,
        };
    });

    const selectedEntries = entriesByDay.get(selectedDay) ?? [];
    const selectedPrompt = revealedPrompts[selectedDay];
    const selectedResult = results[selectedDay] ?? null;
    const selectedCutoffMs = Date.parse(dayCutoffIso(selectedDay, windowStartIso));
    const cutoffPassed = now.getTime() >= selectedCutoffMs;
    const selectedAwardId = awardForDay(selectedDay);
    const selectedDailyPayout = payouts[selectedAwardId] ?? null;
    const isSelectedToday = todayDay === selectedDay;

    return (
        <div className="pb-16 sm:pb-20">
            {storeUnavailable && <EventStoreUnavailableNotice />}
            {clock.phase === "live" ? (
                <GenuaryTodayCard
                    day={clock.day}
                    weekday={utcWeekdayForEventDay(clock.day, windowStartIso)}
                    promptTitle={revealedPrompts[clock.day]?.title ?? null}
                    promptCredit={revealedPrompts[clock.day]?.credit}
                    promptTribute={revealedPrompts[clock.day]?.tribute}
                    nextPromptIso={dayCutoffIso(clock.day, windowStartIso)}
                    initialNowIso={now.toISOString()}
                    entryCount={(entriesByDay.get(clock.day) ?? []).length}
                />
            ) : (
                <GenuaryClosingCard />
            )}

            {showCup && cupState && (
                <CollectorsCupStrip
                    count={cupState.data}
                    finalResult={cupState.finalResult}
                    nameMap={cupNameMap}
                />
            )}

            <LiveDayGrid
                days={dayCards}
                selectedDay={selectedDay}
                todayDay={todayDay}
                promptsPublished={promptsPublished}
            />

            {/* Day section */}
            <section
                id="day-section"
                aria-labelledby="genuary-day-section-heading"
                className="mx-auto max-w-7xl px-4 pt-12 sm:pt-14"
            >
                <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-border pb-4">
                    <div>
                        <h2
                            id="genuary-day-section-heading"
                            className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl"
                        >
                            Day {selectedDay}
                            {selectedPrompt?.title ? `: ${selectedPrompt.title}` : ""}
                        </h2>
                        {selectedPrompt?.credit && (
                            <p className="mt-1 text-sm text-muted-foreground">
                                Theme by {selectedPrompt.credit}
                            </p>
                        )}
                        {selectedPrompt?.tribute && (
                            <>
                                <p className="mt-1 text-sm text-muted-foreground">
                                    {GENUARY.tribute.label}: {selectedPrompt.tribute.title}
                                </p>
                                <p className="mt-0.5 text-sm text-muted-foreground">
                                    {selectedPrompt.tribute.note}{" "}
                                    {GENUARY.tribute.eitherCounts.replace(
                                        "{day}",
                                        String(selectedDay),
                                    )}
                                </p>
                            </>
                        )}
                    </div>
                    <Link
                        href={`/genuary/draw/${selectedDay}`}
                        className="text-sm font-medium text-genuary underline underline-offset-4 hover:opacity-80"
                    >
                        Draw details
                    </Link>
                </div>

                {/* Daily draw status banner */}
                {selectedResult ? (
                    <div className="mt-5 rounded-xl border border-genuary/40 bg-card-background p-5">
                        {selectedResult.forfeit ? (
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="space-y-1">
                                    <span className="text-xs font-semibold uppercase tracking-wider text-genuary">
                                        Daily draw prize forfeited
                                    </span>
                                    <p className="text-sm text-foreground">
                                        Moved to{" "}
                                        {selectedResult.forfeit.destination.kind === "day"
                                            ? `Day ${selectedResult.forfeit.destination.day}`
                                            : "the grand prize"}
                                        . {selectedResult.forfeit.reason}
                                    </p>
                                </div>
                                <Link
                                    href={`/genuary/draw/${selectedDay}`}
                                    className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                                >
                                    How this was drawn
                                </Link>
                            </div>
                        ) : selectedResult.winner ? (
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-xs font-semibold uppercase tracking-wider text-genuary">
                                            Daily draw winner
                                        </span>
                                        {selectedDailyPayout?.status === "paid" &&
                                            selectedDailyPayout.opHash && (
                                                <a
                                                    href={tzktLink(selectedDailyPayout.opHash)}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="inline-flex items-center gap-1 rounded border border-success/40 bg-success/10 px-2 py-0.5 text-xs font-semibold text-foreground hover:underline"
                                                >
                                                    Paid
                                                    <ArrowUpRight className="h-3 w-3" aria-hidden />
                                                </a>
                                            )}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-foreground">
                                        <AccountLink address={selectedResult.winner} withAvatar />
                                        {selectedResult.winnerGenerator && (
                                            <Link
                                                href={`/generator/${selectedResult.winnerGenerator}`}
                                                className="font-medium underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                                            >
                                                {entryByAddress.get(selectedResult.winnerGenerator)
                                                    ?.name ??
                                                    shortAddress(selectedResult.winnerGenerator)}
                                            </Link>
                                        )}
                                    </div>
                                </div>
                                <Link
                                    href={`/genuary/draw/${selectedDay}`}
                                    className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                                >
                                    How this was drawn
                                </Link>
                            </div>
                        ) : (
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <p className="text-sm text-foreground">
                                    No entries this day. Its draw prize rolled into{" "}
                                    {selectedDay < GENUARY_DAYS
                                        ? `Day ${selectedDay + 1}.`
                                        : "the grand prize."}
                                </p>
                                <Link
                                    href={`/genuary/draw/${selectedDay}`}
                                    className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                                >
                                    How this was drawn
                                </Link>
                            </div>
                        )}
                    </div>
                ) : cutoffPassed ? (
                    <div className="mt-5 rounded-xl border border-border bg-card-background p-4 text-sm text-muted-foreground">
                        Draw result coming soon. We&apos;re adding this day&apos;s free entries.
                    </div>
                ) : null}

                {/* Entries grid */}
                {selectedEntries.length > 0 ? (
                    <div className="mt-6">
                        <AutoList className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                            {selectedEntries.map((entry) => {
                                const summary = entry.generatorSummary ?? {
                                    address: entry.address,
                                    name: entry.name,
                                    artists: entry.creators,
                                    coverUrl: entry.coverUrl,
                                    coverOk: Boolean(entry.coverUrl),
                                    minted: 0,
                                    editionSize: 0,
                                    firstActivity: entry.sealedAt,
                                    paused: false,
                                    sealed: true,
                                };
                                return (
                                    <li key={entry.address}>
                                        <GeneratorCard generator={summary} />
                                    </li>
                                );
                            })}
                        </AutoList>
                    </div>
                ) : selectedResult?.rolledTo ? null : (
                    <div className="mt-6 rounded-xl border border-dashed border-border bg-card-background/60 p-8 text-center">
                        {isSelectedToday ? (
                            <p className="text-sm text-muted-foreground">
                                No entries yet.{" "}
                                <Link
                                    href="/studio/new"
                                    className="font-semibold text-foreground underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                                >
                                    Make the first one.
                                </Link>
                            </p>
                        ) : selectedResult?.winner ? (
                            <p className="text-sm text-muted-foreground">
                                No published generators for Day {selectedDay}.{" "}
                                {selectedResult.entrants.length}{" "}
                                {selectedResult.entrants.length === 1 ? "entrant" : "entrants"}{" "}
                                entered the daily draw.
                            </p>
                        ) : (
                            <p className="text-sm text-muted-foreground">
                                No published entries for Day {selectedDay} yet.
                            </p>
                        )}
                    </div>
                )}
            </section>

            {/* Weekly picks and grand prize */}
            <section
                aria-labelledby="genuary-picks-heading"
                className="mx-auto max-w-7xl px-4 pt-14 sm:pt-16"
            >
                <h2
                    id="genuary-picks-heading"
                    className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                    Weekly picks and grand prize
                </h2>

                <ul className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {awards.map((award) => {
                        const pick = picks[award.id];
                        const payout = payouts[award.id];
                        const entry =
                            pick && !pick.declined ? entryByAddress.get(pick.generator) : undefined;
                        return (
                            <li
                                key={award.id}
                                className="flex flex-col justify-between rounded-xl border border-border bg-card-background p-5"
                            >
                                <div>
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <h3 className="text-sm font-semibold uppercase tracking-wider text-genuary">
                                            {award.label}
                                        </h3>
                                        {payout?.status === "paid" && payout.opHash && (
                                            <a
                                                href={tzktLink(payout.opHash)}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="inline-flex items-center gap-1 rounded border border-success/40 bg-success/10 px-2 py-0.5 text-xs font-semibold text-foreground hover:underline"
                                            >
                                                Paid
                                                <ArrowUpRight className="h-3 w-3" aria-hidden />
                                            </a>
                                        )}
                                    </div>

                                    {GENUARY.prizes.showAmounts && (
                                        <p className="mt-1 font-mono text-lg font-bold text-foreground">
                                            {award.prizeTez.toLocaleString("en-US")} XTZ
                                        </p>
                                    )}

                                    {pick?.declined ? (
                                        <div className="mt-4 rounded-lg border border-border/70 bg-muted/30 p-3">
                                            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                                From Aleatory
                                            </p>
                                            <p className="mt-1 text-sm leading-relaxed text-foreground">
                                                {pick.announcement}
                                            </p>
                                        </div>
                                    ) : pick ? (
                                        <div className="mt-4 space-y-3">
                                            {entry?.generatorSummary ? (
                                                <GeneratorCard generator={entry.generatorSummary} />
                                            ) : (
                                                <Link
                                                    href={`/generator/${pick.generator}`}
                                                    className="block rounded-lg border border-border bg-muted/40 p-3 text-sm font-medium text-foreground hover:border-genuary"
                                                >
                                                    {entry?.name ?? shortAddress(pick.generator)}
                                                </Link>
                                            )}

                                            <div className="text-sm text-muted-foreground">
                                                <AccountLink address={pick.wallet} withAvatar />
                                            </div>

                                            <div className="rounded-lg border border-border/70 bg-muted/30 p-3">
                                                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                                    From Aleatory
                                                </p>
                                                <p className="mt-1 text-sm leading-relaxed text-foreground">
                                                    {pick.announcement}
                                                </p>
                                            </div>
                                        </div>
                                    ) : (
                                        <p className="mt-3 text-sm text-muted-foreground">
                                            {award.label}: announced {award.announceDateLabel}.
                                        </p>
                                    )}
                                </div>
                            </li>
                        );
                    })}
                </ul>
            </section>

            <ParticipationTracker />
            <HowToEnter dayTag={dayTag} />
            <PrizesSection
                totalPoolLine={totalPoolLine}
                showRules={showRules}
                cup={
                    showCup && cupState ? (
                        <CollectorsCupBand
                            count={cupState.data}
                            finalResult={cupState.finalResult}
                            nameMap={cupNameMap}
                        />
                    ) : null
                }
            />
            <GenuaryFaq showRules={showRules} />
            <OpenByDesignSection showChangesLink />
            <CreditsSection />
        </div>
    );
}

function EventStoreUnavailableNotice() {
    return (
        <div role="status" className="mx-auto max-w-7xl px-4 pt-6">
            <p className="rounded-xl border border-border bg-card-background px-4 py-3 text-sm text-muted-foreground">
                Live Genuary event data is temporarily unavailable. Check back shortly.
            </p>
        </div>
    );
}

function PreEventPromptsSection({
    prompts,
    published,
}: {
    prompts: Readonly<Record<number, StoredPrompt>>;
    published: boolean;
}) {
    return (
        <section
            id="themes"
            aria-labelledby="genuary-themes-heading"
            className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
        >
            {/* Earlier shared links point at #prompts. */}
            <span id="prompts" aria-hidden="true" />
            <h2
                id="genuary-themes-heading"
                className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
            >
                The themes
            </h2>

            {!published ? (
                <p className="mt-3 text-base text-muted-foreground">The themes are coming soon.</p>
            ) : (
                <>
                    <p className="mt-2 text-sm text-muted-foreground sm:text-base">
                        All 31 themes are here so you can plan ahead. Make each one on its day.
                    </p>
                    <ol className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                        {Array.from({ length: GENUARY_DAYS }, (_, idx) => {
                            const d = idx + 1;
                            const p = prompts[d];
                            return (
                                <li
                                    key={d}
                                    className="rounded-xl border border-border bg-card-background px-4 py-3 text-sm"
                                >
                                    <span className="font-mono text-xs font-bold text-genuary">
                                        Day {d}
                                    </span>
                                    <span className="mx-2 text-muted-foreground" aria-hidden="true">
                                        ·
                                    </span>
                                    <span className="font-medium text-foreground">
                                        {p?.title ?? `January ${d}`}
                                    </span>
                                    {p?.tribute && (
                                        <>
                                            <span
                                                className="mx-2 text-muted-foreground"
                                                aria-hidden="true"
                                            >
                                                ·
                                            </span>
                                            <span className="text-xs text-muted-foreground">
                                                Tribute: {p.tribute.title}
                                            </span>
                                        </>
                                    )}
                                    {p?.credit && (
                                        <>
                                            <span
                                                className="mx-2 text-muted-foreground"
                                                aria-hidden="true"
                                            >
                                                ·
                                            </span>
                                            <span className="text-xs text-muted-foreground">
                                                {p.credit}
                                            </span>
                                        </>
                                    )}
                                </li>
                            );
                        })}
                    </ol>
                </>
            )}
        </section>
    );
}

function WhoItsForSection() {
    return (
        <section
            aria-labelledby="genuary-who-heading"
            className="mx-auto max-w-7xl px-4 pt-12 sm:pt-14"
        >
            <h2
                id="genuary-who-heading"
                className="text-xs font-semibold uppercase tracking-wider text-genuary"
            >
                {GENUARY.whoItsFor.heading}
            </h2>
            <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {GENUARY.whoItsFor.items.map((item) => (
                    <li
                        key={item.text}
                        className="border-l-2 border-genuary/70 pl-4 text-sm leading-relaxed text-foreground sm:text-base"
                    >
                        {item.text}
                        {"link" in item && item.link && (
                            <>
                                {" "}
                                <Link
                                    href={item.link.href}
                                    className="font-medium underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                                >
                                    {item.link.label}
                                </Link>
                            </>
                        )}
                    </li>
                ))}
            </ul>
        </section>
    );
}

/** A tier amount like "31 XTZ / day": the figure as the card headline, its period beside it. */
function TierAmount({ amount }: { amount: string }) {
    const [figure, period] = amount.split(" / ");
    return (
        <p className="mt-3 flex items-baseline gap-2">
            <span className="text-4xl font-bold leading-none tracking-tight text-foreground sm:text-5xl">
                {figure}
            </span>
            {period && (
                <span className="text-base font-medium text-genuary-soft-foreground">
                    / {period}
                </span>
            )}
        </p>
    );
}

function PrizesSection({
    totalPoolLine,
    showRules = GENUARY.showRules,
    cup = null,
}: {
    totalPoolLine: string | null;
    showRules?: boolean;
    /** The Collector's Cup prize group, shown after the creator prizes. */
    cup?: ReactNode;
}) {
    const { prizes } = GENUARY;
    return (
        <section
            aria-labelledby="genuary-prizes-heading"
            className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
        >
            <h2
                id="genuary-prizes-heading"
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1"
            >
                {totalPoolLine ? (
                    <>
                        <span className="text-[clamp(3.25rem,10vw,7rem)] font-bold leading-[0.9] tracking-[-0.04em] text-genuary">
                            {prizes.totalPool}
                        </span>
                        <span className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                            in prizes
                        </span>
                    </>
                ) : (
                    <span className="text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
                        {prizes.heading}
                    </span>
                )}
            </h2>

            <div className="mt-10 sm:mt-12">
                <PrizeGroupHeading
                    label={prizes.creatorHeading}
                    amount={totalPoolLine ? prizes.creatorPool : null}
                />
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                    {prizes.summary}{" "}
                    <a
                        href={GENUARY.links.artOnTezos.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-foreground underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                    >
                        {GENUARY.links.artOnTezos.name} ({GENUARY.links.artOnTezos.handle})
                    </a>
                    .
                </p>

                <ul className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
                    {prizes.tiers.map((tier) => (
                        <li
                            key={tier.id}
                            className="flex flex-col justify-between rounded-2xl border border-genuary/30 bg-genuary-soft p-6 sm:p-8"
                        >
                            <div>
                                <h4 className="text-sm font-semibold uppercase tracking-wider text-genuary-soft-foreground">
                                    {tier.label}
                                </h4>
                                {prizes.showAmounts && <TierAmount amount={tier.amount} />}
                                <p className="mt-4 text-sm leading-relaxed text-foreground sm:text-base">
                                    {tier.summary}
                                </p>
                                {tier.badge && (
                                    <p className="mt-3 text-sm leading-relaxed text-genuary-soft-foreground">
                                        {tier.badge}
                                    </p>
                                )}
                            </div>
                        </li>
                    ))}
                </ul>

                <p className="mt-4 text-sm text-muted-foreground">{prizes.badgeNote}</p>
                <p className="mt-5 text-sm font-medium text-foreground sm:text-base">
                    {prizes.closer}
                </p>
            </div>

            {cup}

            {showRules && (
                <p className="mt-8 text-sm text-muted-foreground">
                    {GENUARY.rules.prefix}{" "}
                    <Link
                        href={GENUARY.rules.href}
                        className="font-medium text-foreground underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                    >
                        {GENUARY.rules.linkLabel}
                    </Link>
                </p>
            )}
        </section>
    );
}

function OpenByDesignSection({ showChangesLink }: { showChangesLink: boolean }) {
    return (
        <section
            aria-labelledby="genuary-open-heading"
            className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
        >
            <div className="flex flex-col gap-5 rounded-xl border border-border bg-card-background p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
                <div className="max-w-2xl space-y-2">
                    <h2
                        id="genuary-open-heading"
                        className="text-sm font-semibold uppercase tracking-wider text-genuary"
                    >
                        {GENUARY.openByDesign.heading}
                    </h2>
                    <p className="text-sm leading-relaxed text-foreground sm:text-base">
                        {GENUARY.openByDesign.body}
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                        {GENUARY_FREE_ENTRY_COPY}
                    </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2.5">
                    <Link
                        href={GENUARY.links.tagSpec}
                        className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                    >
                        {GENUARY.openByDesign.tagSpecLabel}
                    </Link>
                    <Link
                        href={GENUARY.links.drawSpec}
                        className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                    >
                        {GENUARY.openByDesign.drawMethodLabel}
                    </Link>
                    {showChangesLink && (
                        <Link
                            href="/genuary/changes"
                            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                        >
                            Changes log
                        </Link>
                    )}
                </div>
            </div>
        </section>
    );
}

function CreditsSection() {
    return (
        <section
            aria-labelledby="genuary-credits-heading"
            className="mx-auto max-w-7xl px-4 pt-12 sm:pt-14"
        >
            <div className="flex flex-col gap-6 border-t border-border pt-8 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
                    <h2
                        id="genuary-credits-heading"
                        className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                        {GENUARY.credits.heading}
                    </h2>
                    <ul className="flex flex-wrap items-baseline gap-x-6 gap-y-2 text-sm">
                        {GENUARY.credits.items.map((credit) => (
                            <li key={credit.name} className="inline-flex items-baseline gap-2">
                                <span className="font-semibold text-foreground">{credit.name}</span>
                                {credit.external ? (
                                    <a
                                        href={credit.href}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-0.5 font-mono text-xs font-medium text-genuary underline underline-offset-4 hover:opacity-80"
                                    >
                                        {credit.linkLabel}
                                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                                    </a>
                                ) : (
                                    <Link
                                        href={credit.href}
                                        className="font-mono text-xs font-medium text-genuary underline underline-offset-4 hover:opacity-80"
                                    >
                                        {credit.linkLabel}
                                    </Link>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>

                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {GENUARY.credits.followHeading}
                    </span>
                    <ul className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                        {GENUARY.follow.map((item) => (
                            <li key={item.label}>
                                <a
                                    href={item.href}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-0.5 text-xs font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                                >
                                    {item.label}
                                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                                </a>
                            </li>
                        ))}
                    </ul>
                </div>
            </div>
        </section>
    );
}
