import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import type { StampCard, StampDay } from "@/lib/genuary-stamps";
import { ALBUM, ALBUM_FOCUS } from "./album";
import { StampArt, StampSlot } from "./StampArt";

const LIFT = "transition-transform duration-200 motion-safe:hover:-translate-y-0.5";
/** A stamp comes down onto the sheet, one after another. */
const PRESS =
    "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-125 motion-safe:fill-mode-backwards motion-safe:duration-300";

/** Where a day stands against the clock, for a stamp it does not have yet. */
type Standing = "today" | "open" | "waiting";

/** A stamp or a slot: a link when there is somewhere to go. */
function Place({
    href,
    label,
    className,
    style,
    children,
}: {
    href?: string | null;
    label: string;
    className: string;
    style?: CSSProperties;
    children: ReactNode;
}) {
    const inside = (
        <>
            {children}
            <span className="sr-only">{label}</span>
        </>
    );
    return href ? (
        <Link
            href={href}
            title={label}
            className={`${className} ${LIFT} ${ALBUM_FOCUS}`}
            style={style}
        >
            {inside}
        </Link>
    ) : (
        <span className={className} style={style}>
            {inside}
        </span>
    );
}

const pieces = (n: number) => `${n} ${n === 1 ? "piece" : "pieces"}`;

function DayTile({
    day,
    standing,
    linked,
}: {
    day: StampDay;
    standing: Standing;
    linked: boolean;
}) {
    const { made, collected } = day;
    const delay = { animationDelay: `${day.day * 22}ms` };
    const earnable = standing !== "waiting" && day.entryCount > 0;

    // A stamp speaks for itself, and so does a day with nothing to do yet.
    const caption = !earnable || collected ? "" : standing === "today" ? "Earn gold" : "Earn it";

    return (
        <li className="min-w-0">
            <span className="sr-only">Day {day.day}. </span>
            <div className="relative aspect-square">
                {collected ? (
                    <Place
                        href={linked ? `/piece/${collected.generator}/${collected.tokenId}` : null}
                        label={`Collected${collected.gold ? " on the day, gold" : ""}: ${collected.name}`}
                        className={`block rounded-sm ${PRESS}`}
                        style={delay}
                    >
                        <StampArt
                            kind="collected"
                            day={day.day}
                            seed={collected.seed}
                            gold={collected.gold}
                            tilt={2.2}
                        />
                    </Place>
                ) : (
                    <Place
                        href={earnable ? `/genuary?day=${day.day}#day-section` : null}
                        label={
                            earnable
                                ? `${caption}: ${pieces(day.entryCount)} to pick from`
                                : standing === "today"
                                  ? "Today"
                                  : "No stamp yet"
                        }
                        className="block rounded-sm"
                    >
                        <StampSlot day={day.day} tone={standing} sealed={made !== null} />
                    </Place>
                )}
                {made && (
                    <Place
                        href={linked && made.generator ? `/generator/${made.generator}` : null}
                        label={`Made: ${made.name ?? "in the draw"}`}
                        className={`absolute -bottom-[5%] -right-[5%] block w-[56%] rounded-full ${PRESS}`}
                        style={delay}
                    >
                        <StampArt kind="made" day={day.day} seed={made.seed} tilt={14} />
                    </Place>
                )}
            </div>
            <p
                aria-hidden
                className={`mt-2 h-4 truncate text-center text-xs font-semibold leading-4 sm:text-sm ${
                    standing === "today" ? "text-[#ffb8a3]" : "text-white"
                }`}
            >
                {caption}
            </p>
        </li>
    );
}

function Tally({ value, label, children }: { value: number; label: string; children: ReactNode }) {
    return (
        <li className="flex items-center gap-2 sm:gap-3">
            <span className="w-10 shrink-0 sm:w-12 lg:w-16">{children}</span>
            <span>
                <span className="block font-mono text-xl font-bold leading-none tabular-nums text-white sm:text-2xl lg:text-3xl">
                    {value}
                </span>{" "}
                <span className="block text-xs text-[#c3c8d4] sm:text-sm">{label}</span>
            </span>
        </li>
    );
}

/**
 * The card itself: an album page of 31 days. A day's stamp is for a piece
 * collected from it, and the seal pressed over the corner is for a piece made
 * for it.
 */
export function StampSheet({
    card,
    today,
    ended,
    sample = false,
}: {
    card: StampCard;
    /** The live event day, or null outside the event. */
    today: number | null;
    ended: boolean;
    /** An example, drawn as one picture with nothing to press. */
    sample?: boolean;
}) {
    const standing = (day: number): Standing => {
        if (today === null || day > today) return "waiting";
        return day === today ? "today" : "open";
    };
    return (
        <div
            role={sample ? "img" : undefined}
            aria-label={
                sample
                    ? "A sample of a finished stamp card: 31 stamps, some of them gold, with seals pressed over the corners"
                    : undefined
            }
            className={`rounded-2xl p-4 shadow-xl sm:p-6 lg:p-8 ${ALBUM}`}
        >
            <div
                aria-hidden={sample || undefined}
                className="grid grid-cols-4 gap-x-3 gap-y-3 sm:grid-cols-7 sm:gap-x-4 lg:gap-x-6 lg:gap-y-5"
            >
                <ol aria-label="The 31 days of Genuary 2027" className="contents">
                    {card.days.map((day) => (
                        <DayTile
                            key={day.day}
                            day={day}
                            standing={ended ? "waiting" : standing(day.day)}
                            linked={!sample}
                        />
                    ))}
                </ol>
                <ul
                    aria-label="Stamps so far"
                    className="col-span-4 flex items-center justify-between gap-2 border-t border-white/20 pt-4 sm:justify-around sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0"
                >
                    <Tally value={card.madeCount} label="Made">
                        <StampArt kind="made" day={1} seed="tally-made" />
                    </Tally>
                    <Tally value={card.collectedCount} label="Collected">
                        <StampArt kind="collected" day={27} seed="tally-collected" />
                    </Tally>
                    <Tally value={card.goldCount} label="Gold">
                        <StampArt kind="collected" day={27} seed="tally-gold" gold />
                    </Tally>
                </ul>
            </div>
        </div>
    );
}
