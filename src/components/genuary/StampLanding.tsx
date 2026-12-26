import type { ReactNode } from "react";
import Link from "next/link";
import { starPath } from "@/lib/genuary-stamp-art";
import { STAMPS_TO_CLAIM } from "@/lib/genuary-stamp-progress";
import { ALBUM, ALBUM_LINK } from "./album";
import { StampSlot } from "./StampArt";

const STAR = starPath(50, 50, 48);
/** Where each star flies as the stamp lands, in stamp widths from its middle. */
const BURST = Array.from({ length: 12 }, (_, i) => {
    const angle = (i / 12) * Math.PI * 2 + (i % 2 ? 0.2 : 0);
    const reach = i % 2 ? 85 : 110;
    return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach, turn: i % 2 ? 200 : -160 };
});

/** Said while a stamp is on its way and the card can't be asked. */
export const STAMP_ON_ITS_WAY = "It'll be on your card in a minute.";

/** Said when today's stamp lands on the card. */
export const STAMP_EARNED = "You earned today's stamp!";

/** What a card's count comes to after the stamp that just landed on it. */
export function countLine(count: number, opens: string): string {
    const left = STAMPS_TO_CLAIM - count;
    if (left > 0) return `${left} more and you earn a free commemorative NFT!`;
    if (left === 0) return `You earned a free commemorative NFT! Come back ${opens} to claim it.`;
    return `${count} stamps and counting.`;
}

/** A stamp coming down on its place, with what it was for and the way to the card. */
export function StampLanding({
    stamp,
    day,
    gold = false,
    title,
    under,
    wallet,
}: {
    /** The stamp once it has landed, or null while it is on its way. */
    stamp: ReactNode | null;
    day: number | null;
    gold?: boolean;
    /** Null while there is nothing to say, which keeps the words' place. */
    title: string | null;
    under: string | null;
    wallet: string | null | undefined;
}) {
    return (
        <div
            className={`mt-4 flex items-center gap-5 overflow-hidden rounded-xl bg-[radial-gradient(24rem_18rem_at_20%_50%,#7a2c1a,transparent)] p-5 ${ALBUM}`}
        >
            <span className="relative block w-32 shrink-0 [container-type:inline-size] sm:w-40">
                {stamp ? (
                    <>
                        {BURST.map(({ x, y, turn }, i) => (
                            <svg
                                key={i}
                                aria-hidden
                                viewBox="0 0 100 100"
                                className="claim-burst pointer-events-none absolute left-1/2 top-1/2 w-[14cqw]"
                                style={
                                    {
                                        "--x": `${x}cqw`,
                                        "--y": `${y}cqw`,
                                        "--turn": `${turn}deg`,
                                    } as React.CSSProperties
                                }
                            >
                                <path d={STAR} fill={gold ? "#f7d774" : "#ff8f70"} />
                            </svg>
                        ))}
                        <span className="claim-land relative block">{stamp}</span>
                    </>
                ) : (
                    <span className="block motion-safe:animate-pulse">
                        <StampSlot day={day} tone="today" sealed={false} />
                    </span>
                )}
            </span>
            <div className={`min-w-0 ${title || under ? "" : "invisible"}`}>
                {(title || !under) && (
                    <p className="text-balance text-3xl font-bold leading-tight sm:text-4xl">
                        {title ?? "New stamp!"}
                    </p>
                )}
                {under && (
                    <p className="mt-1 text-pretty text-base font-semibold sm:text-lg">{under}</p>
                )}
                <Link
                    href={wallet ? `/genuary/stamps/${wallet}` : "/genuary/stamps"}
                    className={ALBUM_LINK}
                >
                    See my card
                </Link>
            </div>
        </div>
    );
}
