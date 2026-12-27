"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { mergeProgress, stampCount, type StampProgress } from "@/lib/genuary-stamp-progress";
import { ALBUM_LINK } from "./album";
import { checkCard } from "./checkCard";
import { STAMP_EARNED, STAMP_ON_ITS_WAY } from "./StampLanding";
import { useMadeStamp } from "./useMadeStamp";

type Said = "checking" | "earned" | "other" | "not-yet" | "slow";

const SAID: Record<Said, string> = {
    checking: "Checking...",
    earned: STAMP_EARNED,
    // Collecting a piece from a day gone by stamps that day.
    other: "New stamp!",
    "not-yet": "Not yet! New pieces take a minute or two to show up.",
    slow: "Tezos is running slow. New stamps will show up here soon.",
};

const holds = ({ made, collected }: StampProgress, day: number) =>
    Number(made.includes(day)) + Number(collected.includes(day));

/**
 * Where today's stamp stands, for the card's owner: on its way, just earned, or
 * a press away from a fresh look at the chain. One line, so a screen reader
 * hears each turn it takes.
 */
export function StampCheck({
    wallet,
    today,
    shown,
    earned,
    done,
}: {
    wallet: string;
    today: number;
    /** What the page's card holds. */
    shown: StampProgress;
    /** Nothing else on the page says that today is stamped. */
    earned: boolean;
    /** Today has every stamp it can have for now, so there is nothing to look for. */
    done: boolean;
}) {
    const made = useMadeStamp(wallet);
    const landed = made?.landed?.day === today;
    const [press, setPress] = useState<{
        readonly said: Said;
        readonly today: number;
        /** Stamps on the card when it was pressed. */
        readonly count: number;
    } | null>(null);
    const line = useRef<HTMLParagraphElement>(null);
    const focused = useRef(false);

    const count = stampCount(shown);
    let said = press && press.today === today ? press.said : null;
    // It turned up by itself after a press that didn't find it.
    if (press && (said === "not-yet" || said === "slow") && (landed || count > press.count)) {
        said = "earned";
    }

    // The button goes with today's last stamp, and the focus stays with the news.
    useEffect(() => {
        if (done && focused.current) line.current?.focus();
        focused.current = false;
    }, [done]);

    async function check() {
        if (said === "checking") return;
        setPress({ said: "checking", today, count });
        const news = await checkCard(wallet);
        const say = (next: Said) => setPress({ said: next, today, count });
        if (!news) return say("slow");
        const now = mergeProgress(news.progress, shown);
        if (holds(now, today) > holds(shown, today)) say("earned");
        else if (stampCount(now) > count) say("other");
        else say(news.degraded ? "slow" : "not-yet");
    }

    let text: string | null = done ? null : "Just made or collected something?";
    if (said) text = SAID[said];
    else if (made && !made.landed) text = STAMP_ON_ITS_WAY;
    else if (landed || earned) text = STAMP_EARNED;
    const cheer = text === STAMP_EARNED || text === SAID.other;

    return (
        <div className={`flex flex-col items-center ${text || !done ? "" : "hidden"}`}>
            <p
                ref={line}
                role="status"
                tabIndex={-1}
                className={`text-balance focus:outline-none ${cheer ? "text-xl font-bold" : "text-base text-[#d5d9e2]"}`}
            >
                {text}
            </p>
            {!done && (
                <button
                    type="button"
                    onClick={() => void check()}
                    onFocus={() => {
                        focused.current = true;
                    }}
                    onBlur={() => {
                        focused.current = false;
                    }}
                    aria-disabled={said === "checking"}
                    className={`${ALBUM_LINK} aria-disabled:cursor-default aria-disabled:opacity-60`}
                >
                    Check for my stamp
                </button>
            )}
        </div>
    );
}

/** The nudge to make today's art, until this browser has published some. */
export function UnlessMade({
    wallet,
    today,
    children,
}: {
    wallet: string;
    today: number;
    children: ReactNode;
}) {
    const made = useMadeStamp(wallet);
    return made && (!made.landed || made.landed.day === today) ? null : children;
}
