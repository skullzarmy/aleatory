"use client";

import { Star } from "lucide-react";
import type { TheaterEntry } from "@/lib/genuary-theater";
import { FOCUS, GOLD_FILL, GOLD_TEXT } from "./style";

export const PLACES = ["1st", "2nd", "3rd"] as const;
export type Place = 0 | 1 | 2;

/** How a piece stands with this juror. */
export interface Standing {
    /** Its place in their top three, or null. */
    readonly place: Place | null;
    readonly saved: boolean;
}

/** What can still be done with it. */
export interface Can {
    readonly pick: boolean;
    readonly save: boolean;
}

export interface Acts {
    readonly onPick: (piece: TheaterEntry, place: Place) => void;
    readonly onSave: (piece: TheaterEntry, saved: boolean) => void;
}

/** A piece's picks and its save, on its card and beside it while it runs. */
export function PieceActions({
    piece,
    standing: { place, saved },
    can,
    acts,
}: {
    piece: TheaterEntry;
    standing: Standing;
    can: Can;
    acts: Acts;
}) {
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
            {can.save ? (
                <button
                    type="button"
                    aria-pressed={saved}
                    onClick={() => acts.onSave(piece, !saved)}
                    className={`inline-flex min-h-[32px] items-center gap-1.5 rounded text-left text-xs text-foreground hover:text-genuary sm:text-sm ${FOCUS}`}
                >
                    <Star
                        aria-hidden
                        className={`h-4 w-4 shrink-0 ${saved ? `fill-current ${GOLD_TEXT}` : ""}`}
                    />
                    {saved ? "Saved" : "Save"}
                    <span className="sr-only">: {piece.name}</span>
                </button>
            ) : saved ? (
                <span className="inline-flex min-h-[32px] items-center gap-1.5 text-xs text-foreground sm:text-sm">
                    <Star aria-hidden className={`h-4 w-4 shrink-0 fill-current ${GOLD_TEXT}`} />
                    Saved
                </span>
            ) : null}
        </div>
    );
}
