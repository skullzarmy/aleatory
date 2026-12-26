import type { ReactNode } from "react";
import { CUP_PRIZE } from "@/lib/genuary-cup-copy";

/** Only for the prize itself. */
export const GOLD =
    "bg-gradient-to-b from-[#fff3bf] via-[#f7d774] to-[#e0a526] bg-clip-text text-transparent forced-colors:text-[CanvasText]";

/** A prize in gold, in XTZ, and what it takes to win it. */
export function Stakes({ prize, children }: { prize: string; children: ReactNode }) {
    return (
        <h2 className="font-bold leading-none tracking-tight">
            <span className={`block pb-1 text-[2.5rem] sm:text-5xl lg:text-6xl ${GOLD}`}>
                {prize}
                <span className="xtz">&nbsp;XTZ</span>
            </span>{" "}
            <span className="block text-balance text-xl leading-tight lg:text-2xl">{children}</span>
        </h2>
    );
}

export const CUP_STAKES = "on the line. Winner takes all!";

/** What the Collector's Cup is for, ahead of anything else it has to say. */
export function CupStakes() {
    return (
        <p className="font-bold leading-none tracking-tight">
            <span className={`block pb-1 text-5xl ${GOLD}`}>
                {CUP_PRIZE}
                <span className="xtz">&nbsp;XTZ</span>
            </span>{" "}
            <span className="block text-balance text-lg leading-tight">{CUP_STAKES}</span>
        </p>
    );
}

/** The same prize across a whole page's width, with the time there is left to win it. */
export function CupPrize({ note }: { note: string | null }) {
    return (
        <p className="font-bold tracking-tight">
            <span className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <span
                    className={`pb-1 text-[clamp(4rem,11vw,8rem)] leading-[0.9] tracking-[-0.04em] ${GOLD}`}
                >
                    {CUP_PRIZE}
                    <span className="xtz">&nbsp;XTZ</span>
                    <span className="sr-only">.</span>
                </span>{" "}
                {note && (
                    <span className="rounded-full bg-[#ff6b47] px-4 py-1.5 text-lg leading-tight text-[#17181c] sm:text-xl">
                        {note}
                        <span className="sr-only">{note.endsWith("!") ? " " : ". "}</span>
                    </span>
                )}
            </span>
            <span className="mt-3 block text-balance text-2xl leading-tight sm:text-4xl">
                One winner. Biggest collector takes it all!
            </span>
        </p>
    );
}
