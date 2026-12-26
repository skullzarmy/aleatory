"use client";

import { Star } from "lucide-react";
import type { TheaterEntry } from "@/lib/genuary-theater";
import { FOCUS, GOLD_FILL, GOLD_TEXT, LINK } from "./style";

export const PLACES = ["1st", "2nd", "3rd"] as const;
export type Place = 0 | 1 | 2;

/** How a piece stands with this juror. */
export interface Standing {
    /** Its place in their top three, or null. */
    readonly place: Place | null;
    readonly saved: boolean;
    readonly conflicted: boolean;
}

/** What can still be done with it. */
export interface Can {
    readonly pick: boolean;
    readonly save: boolean;
}

export interface Acts {
    readonly onPick: (piece: TheaterEntry, place: Place) => void;
    readonly onSave: (piece: TheaterEntry, saved: boolean) => void;
    readonly onConflict: (piece: TheaterEntry, conflicted: boolean) => void;
}

/** A piece's picks, its save and its conflict, on its card and beside it while it runs. */
export function PieceActions({
    piece,
    standing: { place, saved, conflicted },
    can,
    acts,
}: {
    piece: TheaterEntry;
    standing: Standing;
    can: Can;
    acts: Acts;
}) {
    if (conflicted) {
        return (
            <div className="space-y-1.5 text-sm text-muted-foreground">
                <p>
                    You know this artist or worked on this piece, so you&apos;ll sit this one out.
                </p>
                {can.pick && (
                    <button
                        type="button"
                        onClick={() => acts.onConflict(piece, false)}
                        className={`${LINK} text-foreground`}
                    >
                        Undo<span className="sr-only"> for {piece.name}</span>
                    </button>
                )}
            </div>
        );
    }
    return (
        <div className="space-y-2">
            {can.pick && (
                <div
                    role="group"
                    aria-label={`Your pick: ${piece.name}`}
                    className="grid grid-cols-3 gap-1.5"
                >
                    {PLACES.map((label, i) => {
                        const on = place === i;
                        return (
                            <button
                                key={label}
                                type="button"
                                aria-pressed={on}
                                onClick={() => acts.onPick(piece, i as Place)}
                                className={`min-h-[40px] rounded-md border text-sm font-semibold transition-colors ${FOCUS} ${
                                    on
                                        ? GOLD_FILL
                                        : "border-muted-foreground/60 text-foreground hover:border-foreground hover:bg-accent"
                                }`}
                            >
                                {label}
                            </button>
                        );
                    })}
                </div>
            )}
            {(can.save || saved || can.pick) && (
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs text-foreground sm:text-sm">
                    {can.save ? (
                        <button
                            type="button"
                            aria-pressed={saved}
                            onClick={() => acts.onSave(piece, !saved)}
                            className={`inline-flex min-h-[32px] items-center gap-1.5 rounded text-left hover:text-genuary ${FOCUS}`}
                        >
                            <Star
                                aria-hidden
                                className={`h-4 w-4 shrink-0 ${saved ? `fill-current ${GOLD_TEXT}` : ""}`}
                            />
                            {saved ? "Saved for grand prize" : "Save for grand prize"}
                            <span className="sr-only">: {piece.name}</span>
                        </button>
                    ) : saved ? (
                        <span className="inline-flex min-h-[32px] items-center gap-1.5">
                            <Star
                                aria-hidden
                                className={`h-4 w-4 shrink-0 fill-current ${GOLD_TEXT}`}
                            />
                            Saved for grand prize
                        </span>
                    ) : null}
                    {can.pick && (
                        <button
                            type="button"
                            onClick={() => acts.onConflict(piece, true)}
                            className={`${LINK} min-h-[32px]`}
                        >
                            Conflict<span className="sr-only"> with {piece.name}</span>
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
