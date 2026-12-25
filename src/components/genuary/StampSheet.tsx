import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { genuaryDayDate } from "@/lib/genuary";
import type { StampCard, StampDay } from "@/lib/genuary-stamps";
import { StampArt, StampSlot } from "./StampArt";

/** The sheet is dark in both themes, so its focus ring is its own. */
const FOCUS =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#15171b]";
const LIFT = "transition-transform duration-200 motion-safe:hover:-translate-y-0.5";
/** A stamp comes down onto the sheet, one after another. */
const PRESS =
    "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-125 motion-safe:fill-mode-backwards motion-safe:duration-300";

function shortDate(windowStartIso: string, day: number): string {
    const { monthShort, date } = genuaryDayDate(day, windowStartIso);
    return `${monthShort} ${date}`;
}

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
        <Link href={href} title={label} className={`${className} ${LIFT} ${FOCUS}`} style={style}>
            {inside}
        </Link>
    ) : (
        <span className={className} style={style}>
            {inside}
        </span>
    );
}

const entries = (n: number) => `${n} ${n === 1 ? "entry" : "entries"}`;

function DayTile({
    day,
    standing,
    date,
    linked,
}: {
    day: StampDay;
    standing: Standing;
    date: string;
    linked: boolean;
}) {
    const { made, collected } = day;
    const delay = { animationDelay: `${day.day * 22}ms` };
    const earnable = standing !== "waiting" && day.entryCount > 0;

    let caption = date;
    if (collected) caption = collected.gold ? "Gold" : "Collected";
    else if (standing === "today") caption = day.entryCount > 0 ? "Gold is open" : "Today";
    else if (earnable) caption = entries(day.entryCount);
    else if (made) caption = "Made";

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
                                ? `Collected stamp open: ${entries(day.entryCount)} to pick from`
                                : "Collected stamp open"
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
                className={`mt-2 truncate text-center text-[11px] leading-4 sm:text-xs ${
                    standing === "today" && !collected
                        ? "font-semibold text-[#ffb8a3]"
                        : "text-[#c3c8d4]"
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
 * The card itself: an album page of 31 days. A day's stamp is the piece
 * collected from it, and the seal pressed over the corner is the piece made
 * for it.
 */
export function StampSheet({
    card,
    today,
    ended,
    windowStartIso,
    sample = false,
}: {
    card: StampCard;
    /** The live event day, or null outside the event. */
    today: number | null;
    ended: boolean;
    windowStartIso: string;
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
            className="rounded-2xl border border-white/20 bg-[#15171b] p-4 shadow-xl sm:p-6 lg:p-8"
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
                            date={shortDate(windowStartIso, day.day)}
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
