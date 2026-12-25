import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import {
    activeCupWinner,
    type CupCountResult,
    type CupFinalResult,
} from "@/lib/genuary-cup-core.mjs";
import { GENUARY } from "@/lib/genuary";
import type { CupRace } from "@/lib/genuary-cup-visibility";
import { formatTezFixed } from "@/lib/utils";
import { ALBUM, ALBUM_BUTTON, ALBUM_FOCUS, ALBUM_LINK } from "./album";
import { CupAddressDisplay } from "./CupAddressDisplay";
import { CupPodium, type CupPodiumEntry } from "./CupPodium";
import { CupPrize } from "./CupStakes";
import { PrizeGroupHeading } from "./PrizeGroupHeading";

/**
 * Collector's Cup prize group on `/genuary`, rendered inside the prizes
 * section after the creator prizes and gated by `isCupVisible()`.
 */
export function CollectorsCupBand({
    count,
    finalResult,
    nameMap,
    race,
}: {
    count: CupCountResult;
    finalResult: CupFinalResult | null;
    nameMap: ReadonlyMap<string, string>;
    race: CupRace;
}) {
    const winner = finalResult ? activeCupWinner(finalResult) : null;
    const podiumEntries: CupPodiumEntry[] = count.standings.slice(0, 3).map((row, idx) => ({
        rank: (idx + 1) as 1 | 2 | 3,
        wallet: row.wallet,
        name: nameMap.get(row.wallet) ?? null,
        totalFormatted: formatTezFixed(Number(row.totalMutez)),
    }));

    return (
        <section
            id="collectors-cup"
            aria-labelledby="genuary-cup-heading"
            className="mt-14 scroll-mt-24 sm:mt-16"
        >
            <PrizeGroupHeading
                id="genuary-cup-heading"
                label={GENUARY.prizes.cupHeading}
                amount={GENUARY.prizes.showTotal ? GENUARY.prizes.cupPool : null}
            />
            <div
                className={`mt-6 rounded-2xl bg-[radial-gradient(44rem_30rem_at_20%_0%,#7a2c1a,transparent)] p-6 sm:p-10 lg:p-12 ${ALBUM}`}
            >
                <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center lg:gap-10">
                    {/* Left column */}
                    <div className="space-y-6 lg:col-span-7">
                        <CupPrize as="h4" note={race.note} />
                        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                            {race.live && (
                                <Link href="/genuary#day-section" className={ALBUM_BUTTON}>
                                    Get in the race
                                </Link>
                            )}
                            <Link href="/genuary/cup" className={ALBUM_LINK}>
                                See the leaderboard
                            </Link>
                            <Link href="/genuary/cup/rules" className={ALBUM_LINK}>
                                Cup rules
                            </Link>
                        </div>
                        <p className="max-w-2xl text-sm leading-relaxed text-[#d5d9e2] sm:text-base">
                            Every tez you spend collecting Genuary 2027 pieces on Aleatory in
                            January counts. The wallet with the highest total takes{" "}
                            {GENUARY.prizes.cupPool} and a permanent Collector&apos;s Cup 2027 badge
                            on Aleatory and hack.tez. The hack.tez badge appears once the winner has
                            claimed a free hack.tez subdomain.
                        </p>
                        <p className="text-sm text-[#d5d9e2]">
                            Sponsored by{" "}
                            <a
                                href="https://fafolab.xyz"
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`inline-flex items-center gap-0.5 rounded font-semibold text-white underline underline-offset-4 hover:text-[#ffb7a4] ${ALBUM_FOCUS}`}
                            >
                                FAFOlab
                                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                        </p>
                    </div>

                    {/* Right column: Top collectors podium */}
                    <div className="rounded-xl border border-genuary/25 bg-card-background p-5 text-foreground sm:p-6 lg:col-span-5">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-genuary">
                            Top collectors
                        </h4>
                        {finalResult && winner && (
                            <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm font-semibold text-foreground">
                                <CupAddressDisplay
                                    address={winner.wallet}
                                    name={nameMap.get(winner.wallet) ?? null}
                                    linkTarget="cup-wallet"
                                    withAvatar
                                />
                                <span>won the Collector&apos;s Cup.</span>
                            </p>
                        )}
                        <CupPodium
                            entries={podiumEntries}
                            winnerWallet={winner?.wallet ?? null}
                            className="mt-4"
                        />
                    </div>
                </div>
            </div>
        </section>
    );
}
