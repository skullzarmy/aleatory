"use client";

import Image from "next/image";
import { memo, useState } from "react";
import { isOptimizableLocalSrc } from "@/components/generator/GeneratorCard";
import type { TheaterEntry } from "@/lib/genuary-theater";
import { PieceActions, type Acts, type Can, type Place } from "./PieceActions";
import { FOCUS, GOLD_EDGE, GOLD_FILL } from "./style";

/** A piece's cover, or its name where it has none that loads. */
export function Cover({ piece, sizes }: { piece: TheaterEntry; sizes: string }) {
    const [broken, setBroken] = useState(false);
    if (!piece.coverUrl || broken) {
        return (
            <span className="flex h-full w-full items-center justify-center overflow-hidden p-2 text-center text-xs text-muted-foreground">
                <span className="line-clamp-3 break-words">{piece.name}</span>
            </span>
        );
    }
    const shared = {
        src: piece.coverUrl,
        alt: "",
        onError: () => setBroken(true),
        className: "h-full w-full object-cover",
    };
    return isOptimizableLocalSrc(piece.coverUrl) ? (
        <Image {...shared} fill sizes={sizes} />
    ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img {...shared} loading="lazy" />
    );
}

/** One piece on the ballot. Its standing comes as plain values, so a pick redraws two cards and not two hundred. */
export const PieceCard = memo(function PieceCard({
    piece,
    place,
    saved,
    conflicted,
    watched,
    won,
    canPick,
    canSave,
    acts,
    onWatch,
}: {
    piece: TheaterEntry;
    place: Place | null;
    saved: boolean;
    conflicted: boolean;
    watched: boolean;
    /** The week it won, as "Week 2". */
    won: string | null;
    canPick: boolean;
    canSave: boolean;
    acts: Acts;
    onWatch: (piece: TheaterEntry) => void;
}) {
    const can: Can = { pick: canPick, save: canSave };
    return (
        // Cards off screen are not laid out, which is what keeps a long week quick.
        <li className="p-1 [contain-intrinsic-size:auto_26rem] [content-visibility:auto]">
            <article
                aria-label={piece.name}
                className={`flex h-full flex-col rounded-xl border-2 bg-card-background ${
                    place !== null ? GOLD_EDGE : "border-border"
                }`}
            >
                <button
                    type="button"
                    onClick={() => onWatch(piece)}
                    aria-label={`Watch ${piece.name}`}
                    data-piece={piece.address}
                    className={`relative block aspect-square w-full overflow-hidden rounded-t-[0.6rem] bg-muted ${FOCUS}`}
                >
                    <Cover
                        piece={piece}
                        sizes="(max-width: 767px) 50vw, (max-width: 1023px) 33vw, 25vw"
                    />
                    {conflicted && <span className="absolute inset-0 bg-background/70" />}
                </button>
                <div className="flex flex-1 flex-col gap-3 p-3">
                    <div className="min-w-0 flex-1">
                        {won && (
                            <p
                                className={`mb-1.5 inline-block rounded-full border px-2.5 py-0.5 text-xs font-bold ${GOLD_FILL}`}
                            >
                                {won} winner
                            </p>
                        )}
                        <h3 className="break-words text-base font-bold leading-snug text-foreground">
                            {piece.name}
                        </h3>
                        <p className="mt-0.5 break-words text-sm text-muted-foreground">
                            Day {piece.day}
                            {piece.theme ? ` · ${piece.theme}` : ""}
                        </p>
                        <p className="break-words text-sm text-muted-foreground">
                            {piece.artists.join(" and ")}
                        </p>
                        {watched && <p className="mt-1 text-sm text-muted-foreground">Watched</p>}
                    </div>
                    <PieceActions
                        piece={piece}
                        standing={{ place, saved, conflicted }}
                        can={can}
                        acts={acts}
                    />
                </div>
            </article>
        </li>
    );
});
