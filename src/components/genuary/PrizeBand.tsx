import type { ReactNode } from "react";
import Link from "next/link";
import { Paintbrush, Trophy, type LucideIcon } from "lucide-react";
import {
    GENUARY,
    GENUARY_AWARDS,
    GENUARY_DAILY_PRIZE_TEZ,
    GENUARY_DAYS,
    GENUARY_GRAND_PRIZE_TEZ,
    GENUARY_WEEKLY_PRIZE_TEZ,
} from "@/lib/genuary";
import type { CupCountResult } from "@/lib/genuary-cup-core.mjs";
import { CUP_PRIZE } from "@/lib/genuary-cup-copy";
import { formatTezFixed, shortAddress } from "@/lib/utils";
import { ALBUM, ALBUM_BUTTON } from "./album";
import { CUP_STAKES, Stakes } from "./CupStakes";

/** One draw a day, and every jury award. */
const CHANCES = GENUARY_DAYS + GENUARY_AWARDS.length;
const BUTTON = `${ALBUM_BUTTON} max-sm:min-h-12 max-sm:py-2`;

function Half({
    icon: Icon,
    glow,
    label,
    prize,
    stakes,
    under,
    children,
}: {
    icon: LucideIcon;
    glow: string;
    label: string;
    prize: string;
    stakes: string;
    under: ReactNode;
    children: ReactNode;
}) {
    return (
        <div className={`flex min-w-0 flex-1 gap-6 px-5 py-5 sm:p-8 ${glow}`}>
            <Icon
                className="mt-6 hidden h-14 w-14 shrink-0 text-[#f7d774] lg:block"
                strokeWidth={1.5}
                aria-hidden="true"
            />
            <div className="flex min-w-0 flex-1 flex-col items-start">
                <p className="font-mono text-sm font-semibold uppercase tracking-wider text-[#ffb7a4]">
                    {label}
                </p>
                <Stakes prize={prize}>{stakes}</Stakes>
                <p className="mb-4 mt-2 text-base text-[#d5d9e2] sm:mb-6">{under}</p>
                <div className="mt-auto w-full">{children}</div>
            </div>
        </div>
    );
}

/** Everything there is to win while the event runs, for artists and for collectors. */
export function PrizeBand({
    cup,
}: {
    /** Null while the Collector's Cup is hidden. */
    cup: {
        count: CupCountResult;
        nameMap: ReadonlyMap<string, string>;
        /** Nobody on the board, because it could not be read. */
        unread: boolean;
    } | null;
}) {
    const leader = cup?.count.standings[0];
    return (
        <section aria-label="What you can win" className="mx-auto max-w-7xl px-4 pt-4">
            <div className={`flex flex-col overflow-hidden rounded-2xl md:flex-row ${ALBUM}`}>
                <Half
                    icon={Paintbrush}
                    glow="bg-[radial-gradient(30rem_20rem_at_10%_40%,#7a2c1a,transparent)]"
                    label="Make art"
                    prize={GENUARY.prizes.creatorPool}
                    stakes={`for artists. ${CHANCES} chances to win!`}
                    under={
                        <>
                            {GENUARY_DAILY_PRIZE_TEZ}
                            <sub>&nbsp;XTZ</sub> every day, {GENUARY_WEEKLY_PRIZE_TEZ} every week,
                            and {GENUARY_GRAND_PRIZE_TEZ.toLocaleString("en-US")} for the best of
                            the month.
                        </>
                    }
                >
                    <a href="#prizes" className={BUTTON}>
                        See the prizes
                    </a>
                </Half>
                {cup && (
                    <Half
                        icon={Trophy}
                        glow="border-t border-white/20 bg-[radial-gradient(30rem_20rem_at_20%_40%,#4d3610,transparent)] md:border-l md:border-t-0"
                        label="Collect art"
                        prize={CUP_PRIZE}
                        stakes={CUP_STAKES}
                        under={
                            leader ? (
                                <>
                                    {cup.nameMap.get(leader.wallet) || shortAddress(leader.wallet)}{" "}
                                    is winning with {formatTezFixed(Number(leader.totalMutez))}
                                    <sub>&nbsp;XTZ</sub>.
                                </>
                            ) : cup.unread ? (
                                "Biggest collector takes it all!"
                            ) : (
                                "The lead is wide open. Take it!"
                            )
                        }
                    >
                        <Link href="/genuary/cup" className={BUTTON}>
                            See the race
                        </Link>
                    </Half>
                )}
            </div>
        </section>
    );
}
