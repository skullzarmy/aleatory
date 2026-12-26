import Link from "next/link";
import {
    activeCupWinner,
    type CupCountResult,
    type CupFinalResult,
} from "@/lib/genuary-cup-core.mjs";
import { CUP_PRIZE, ordinal } from "@/lib/genuary-cup-copy";
import type { CupRace } from "@/lib/genuary-cup-visibility";
import { formatTezFixed, shortAddress } from "@/lib/utils";
import { ALBUM_BUTTON, ALBUM_FOCUS } from "./album";
import { GOLD } from "./CupStakes";
import { PrizeLabel } from "./PrizesSection";

/** The collectors' half of the prizes on `/genuary`, gated by `isCupVisible()`. */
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
    const nameOf = (wallet: string) => nameMap.get(wallet) || shortAddress(wallet);
    const top = count.standings.slice(0, 3);

    return (
        <section
            id="collectors-cup"
            aria-labelledby="genuary-cup-heading"
            className="flex scroll-mt-4 flex-col border-t border-white/20 bg-[#0a0b0e]/55 px-5 py-8 sm:p-10 lg:border-l lg:border-t-0 xl:px-11 xl:py-12"
        >
            <div className="@container">
                <h3 id="genuary-cup-heading">
                    <PrizeLabel>For collectors</PrizeLabel>{" "}
                    <span
                        className={`mt-2 block pb-1.5 text-[min(4.5rem,15cqw)] font-bold leading-none tracking-[-0.03em] lg:text-[min(4.5rem,24cqw)] ${GOLD}`}
                    >
                        {CUP_PRIZE}
                    </span>
                </h3>
                <p className="mt-4 text-balance text-xl font-bold leading-tight sm:text-2xl">
                    <span className="inline-block">The Collector&apos;s Cup.</span>{" "}
                    <span className="inline-block">Biggest collector takes it all!</span>
                </p>
                <p className="mt-3 text-balance text-base leading-snug text-[#d5d9e2]">
                    Every tez you spend on Genuary art on Aleatory counts.
                </p>
                <h4 className="mt-7 text-base text-[#d5d9e2]">
                    <Link
                        href="/genuary/cup"
                        className={`rounded font-bold text-white underline decoration-white/40 underline-offset-4 hover:decoration-white ${ALBUM_FOCUS}`}
                    >
                        {winner
                            ? `${nameOf(winner.wallet)} won the Collector's Cup!`
                            : "Who's winning"}
                    </Link>
                    {!winner && race.note && ` · ${race.note}`}
                </h4>
                {top.length > 0 ? (
                    <ol className="mt-3 text-base text-[#d5d9e2]">
                        {top.map((row, i) => (
                            <li
                                key={row.wallet}
                                className={`flex items-baseline gap-3 border-t border-white/15 py-3 ${i === 0 ? "font-bold text-white" : ""}`}
                            >
                                <span className="w-9 shrink-0 font-normal text-[#d5d9e2]">
                                    {ordinal(i + 1)}
                                </span>
                                <span className="min-w-0 flex-1 truncate" title={row.wallet}>
                                    {nameOf(row.wallet)}
                                </span>
                                <span className="shrink-0 tabular-nums">
                                    {formatTezFixed(Number(row.totalMutez))} tez
                                </span>
                            </li>
                        ))}
                    </ol>
                ) : (
                    <p className="mt-3 border-t border-white/15 py-3 text-base text-[#d5d9e2]">
                        The lead is wide open. Take it!
                    </p>
                )}
            </div>
            {race.live && (
                <div className="mt-auto pt-6">
                    <Link href="/genuary#day-section" className={ALBUM_BUTTON}>
                        Get in the race
                    </Link>
                </div>
            )}
        </section>
    );
}
