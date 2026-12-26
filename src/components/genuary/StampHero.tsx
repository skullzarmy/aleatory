/** The top of a stamp card: how many stamps, how many more, and the one thing to press. */
import type { ReactNode } from "react";
import Link from "next/link";
import {
    earnedStamps,
    type StampCard,
    type StampMoves,
    stampMoves,
    STAMPS_TO_CLAIM,
} from "@/lib/genuary-stamps";
import { stampProgress } from "@/lib/genuary-stamp-progress";
import { ALBUM, ALBUM_BUTTON, ALBUM_LINK, STAMP_GAME } from "./album";
import { ByViewer } from "./ByViewer";
import { OwnPageLink } from "./OwnPageLink";
import { StampArt, StampSlot } from "./StampArt";
import { StampCheck, UnlessMade } from "./StampCheck";

/** What the count comes to, said to the card's owner and about them. */
function standing(
    stamps: number,
    name: string,
    opens: string,
    ended: boolean,
): { own: string; others: string } {
    const left = STAMPS_TO_CLAIM - stamps;
    if (left <= 0) {
        const earned = "earned a free commemorative NFT!";
        return {
            own: `You ${earned} ${ended ? "You can claim it here soon." : `Come back ${opens} to claim it.`}`,
            others: `${name} ${earned}`,
        };
    }
    if (ended) return { own: "Thanks for playing!", others: "That's a wrap on January" };
    return {
        own: `${left} more and you earn a free commemorative NFT!`,
        others: `${left} more and ${name} earns a free commemorative NFT!`,
    };
}

const dayHref = (day: number) => `/genuary?day=${day}#day-section`;

/** One button and up to two links, for the card's owner while the event runs. */
function Moves({
    card,
    today,
    moves: { gold, make, missed },
}: {
    card: StampCard;
    today: number;
    moves: StampMoves;
}) {
    const studio = `/studio/new?genuary=${String(today).padStart(2, "0")}`;
    const { collected: stamped, made } = card.days[today - 1] ?? {};
    // Until somebody publishes there is nothing to collect, so making comes first.
    const makeFirst = gold === "waiting" && make;

    let art = <StampArt kind="collected" day={today} seed={`today-${today}`} gold />;
    if (stamped) {
        art = <StampArt kind="collected" day={today} seed={stamped.seed} gold={stamped.gold} />;
    } else if (makeFirst) art = <StampArt kind="made" day={today} seed={`today-${today}`} />;
    else if (gold === "waiting" && made) {
        art = <StampArt kind="made" day={today} seed={made.seed} />;
    }

    let main: ReactNode = <p className="text-xl font-bold">You earned today&apos;s gold stamp!</p>;
    if (gold === "open") {
        main = (
            <Link href={dayHref(today)} className={ALBUM_BUTTON}>
                Earn today&apos;s gold stamp
            </Link>
        );
    } else if (makeFirst) {
        main = (
            <UnlessMade wallet={card.wallet} today={today}>
                <Link href={studio} className={ALBUM_BUTTON}>
                    Make today&apos;s art
                </Link>
            </UnlessMade>
        );
    } else if (gold === "waiting") {
        // The line below says so.
        main = null;
    }

    return (
        <div className="flex flex-col items-center gap-4 text-center">
            <div className="stamp-float w-40 -rotate-6 sm:w-48 lg:w-56">{art}</div>
            {main}
            <StampCheck
                wallet={card.wallet}
                today={today}
                shown={stampProgress(card)}
                earned={gold === "waiting" && !make}
                done={gold !== "open" && !make}
            />
            <div className="flex flex-wrap items-center justify-center gap-x-6">
                {make && !makeFirst && (
                    <UnlessMade wallet={card.wallet} today={today}>
                        <Link href={studio} className={ALBUM_LINK}>
                            Make today&apos;s art
                        </Link>
                    </UnlessMade>
                )}
                {missed !== null && (
                    <Link href={dayHref(missed)} className={ALBUM_LINK}>
                        Earn a stamp you missed
                    </Link>
                )}
            </div>
        </div>
    );
}

export function StampHero({
    card,
    name,
    today,
    opens,
    ended,
}: {
    card: StampCard;
    name: string;
    /** The live event day, or null outside the event. */
    today: number | null;
    /** The UTC date claiming opens, as `February 1`. */
    opens: string;
    ended: boolean;
}) {
    const earned = earnedStamps(card);
    const stamps = earned.length;
    const { own, others } = standing(stamps, name, opens, ended);

    return (
        <section
            aria-labelledby="stamp-standing-heading"
            className={`grid gap-8 overflow-hidden rounded-2xl bg-[radial-gradient(34rem_30rem_at_50%_45%,#7a2c1a,transparent)] p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)] lg:items-center lg:gap-12 lg:bg-[radial-gradient(40rem_34rem_at_85%_45%,#7a2c1a,transparent)] lg:p-10 ${ALBUM}`}
        >
            <div className="min-w-0 space-y-5">
                <p className="flex flex-wrap items-baseline gap-x-4">
                    <span className="text-8xl font-bold leading-[0.85] tracking-tight tabular-nums sm:text-9xl">
                        {stamps}
                    </span>{" "}
                    <span className="text-3xl font-bold sm:text-4xl">
                        {stamps === 1 ? "stamp" : "stamps"}
                    </span>
                </p>
                <h2
                    id="stamp-standing-heading"
                    className="text-balance text-2xl font-bold leading-tight tracking-tight sm:text-3xl"
                >
                    <ByViewer wallet={card.wallet} own={own} others={others} />
                </h2>
                {stamps === 0 && !ended && (
                    <p className="text-pretty text-lg text-[#d5d9e2]">{STAMP_GAME}</p>
                )}
                <div aria-hidden className="flex flex-wrap gap-2.5 sm:flex-nowrap sm:gap-3">
                    {Array.from({ length: STAMPS_TO_CLAIM }, (_, i) => {
                        const stamp = earned[i];
                        return (
                            <span
                                key={i}
                                className="w-[calc((100%-1.875rem)/4)] sm:w-auto sm:min-w-0 sm:flex-1"
                            >
                                {stamp ? (
                                    <StampArt {...stamp} tilt={stamp.kind === "made" ? 14 : 5} />
                                ) : (
                                    <StampSlot
                                        day={null}
                                        // The next one to fill is the one that glows.
                                        tone={i === stamps && !ended ? "today" : "open"}
                                        sealed={false}
                                    />
                                )}
                            </span>
                        );
                    })}
                </div>
            </div>
            <ByViewer
                wallet={card.wallet}
                own={
                    today === null ? null : (
                        <Moves card={card} today={today} moves={stampMoves(card, today)} />
                    )
                }
                others={
                    <div className="flex justify-center">
                        <OwnPageLink
                            shown={card.wallet}
                            path="/genuary/stamps"
                            own="See my card"
                            start={ended ? "See my card" : "Start my card"}
                            button
                        />
                    </div>
                }
            />
        </section>
    );
}
