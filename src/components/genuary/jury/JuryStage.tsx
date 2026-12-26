"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { TheaterEntry } from "@/lib/genuary-theater";
import { TheaterScene, type Scene } from "../TheaterScene";
import { prepareScene } from "../useTheater";
import { PieceActions, type Acts, type Can, type Standing } from "./PieceActions";
import { Cover } from "./PieceCard";
import { FOCUS, LINK } from "./style";

const STEP = `inline-flex min-h-[44px] flex-1 items-center justify-center gap-1 rounded-md border border-muted-foreground/60 px-3 text-sm font-semibold text-foreground transition-colors hover:border-foreground hover:bg-accent ${FOCUS}`;

/** One piece running large, with its picks and the way to the next one beside it. */
export function JuryStage({
    pieces,
    piece,
    standing,
    can,
    acts,
    notice,
    onMove,
    onWatched,
    onClose,
}: {
    /** The ballot, as the page has it filtered and sorted. */
    pieces: readonly TheaterEntry[];
    piece: TheaterEntry | null;
    standing: Standing;
    can: Can;
    acts: Acts;
    notice: string | null;
    onMove: (piece: TheaterEntry) => void;
    onWatched: (address: string) => void;
    onClose: () => void;
}) {
    const stage = useRef<HTMLDivElement>(null);
    /** The card to go back to, which is the last one that was on. */
    const last = useRef<string | null>(null);
    if (piece) last.current = piece.address;

    const at = piece ? pieces.findIndex((p) => p.address === piece.address) : -1;
    const step = (by: 1 | -1) => {
        if (at >= 0) onMove(pieces[(at + by + pieces.length) % pieces.length]);
    };
    function onKeyDown(e: KeyboardEvent) {
        if (e.key === "ArrowRight") step(1);
        else if (e.key === "ArrowLeft") step(-1);
    }

    return (
        <DialogPrimitive.Root
            open={piece !== null}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
        >
            <DialogPrimitive.Portal>
                <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-background" />
                <DialogPrimitive.Content
                    ref={stage}
                    onKeyDown={onKeyDown}
                    onOpenAutoFocus={(e) => {
                        e.preventDefault();
                        stage.current?.focus();
                    }}
                    onCloseAutoFocus={(e) => {
                        e.preventDefault();
                        const back =
                            document.querySelector<HTMLElement>(`[data-piece="${last.current}"]`) ??
                            document.getElementById("jury-pieces");
                        back?.focus();
                    }}
                    aria-describedby={undefined}
                    className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background outline-none lg:grid lg:grid-cols-[minmax(0,1fr)_24rem] lg:overflow-hidden"
                >
                    {piece && (
                        <>
                            <div className="flex shrink-0 items-center justify-center bg-black lg:h-[100dvh]">
                                <Running key={piece.address} piece={piece} onWatched={onWatched} />
                            </div>
                            <div className="flex flex-1 flex-col gap-5 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6 lg:overflow-y-auto">
                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                        <p className="text-sm text-muted-foreground">
                                            {at + 1} of {pieces.length}
                                        </p>
                                        <DialogPrimitive.Title className="mt-1 break-words text-2xl font-bold leading-tight text-foreground">
                                            {piece.name}
                                        </DialogPrimitive.Title>
                                        <p className="mt-1 break-words text-base text-muted-foreground">
                                            Day {piece.day}
                                            {piece.theme ? ` · ${piece.theme}` : ""}
                                        </p>
                                        <p className="break-words text-base text-muted-foreground">
                                            {piece.artists.join(" and ")}
                                        </p>
                                    </div>
                                    <DialogPrimitive.Close
                                        aria-label="Back to the ballot"
                                        title="Back to the ballot"
                                        className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground hover:bg-accent ${FOCUS}`}
                                    >
                                        <X className="h-5 w-5" aria-hidden />
                                    </DialogPrimitive.Close>
                                </div>
                                <PieceActions
                                    piece={piece}
                                    standing={standing}
                                    can={can}
                                    acts={acts}
                                />
                                {notice && (
                                    <p className="text-sm font-medium text-genuary">{notice}</p>
                                )}
                                <a
                                    href={`/generator/${piece.address}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={`${LINK} self-start text-sm text-foreground`}
                                >
                                    See this piece&apos;s generator
                                    <span className="sr-only"> (opens in a new tab)</span>
                                </a>
                                <div className="mt-auto flex gap-2">
                                    <button type="button" onClick={() => step(-1)} className={STEP}>
                                        <ChevronLeft className="h-4 w-4" aria-hidden />
                                        Previous
                                    </button>
                                    <button type="button" onClick={() => step(1)} className={STEP}>
                                        Next
                                        <ChevronRight className="h-4 w-4" aria-hidden />
                                    </button>
                                </div>
                                <p className="sr-only" role="status">
                                    {piece.name}, {at + 1} of {pieces.length}
                                </p>
                            </div>
                        </>
                    )}
                </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    );
}

/** The piece itself, over its cover until it has drawn. */
function Running({
    piece,
    onWatched,
}: {
    piece: TheaterEntry;
    onWatched: (address: string) => void;
}) {
    const [scene, setScene] = useState<Scene | null>(null);
    const [shown, setShown] = useState(false);
    const [failed, setFailed] = useState(false);
    const [tries, setTries] = useState(0);

    // `piece` is a new object after every refresh, and the address is what it runs by.
    const latest = useRef(piece);
    latest.current = piece;
    useEffect(() => {
        let live = true;
        setFailed(false);
        prepareScene(latest.current)
            .then((next) => {
                if (live) setScene(next);
            })
            .catch(() => {
                if (live) setFailed(true);
            });
        return () => {
            live = false;
        };
    }, [piece.address, tries]);

    return (
        <div className="relative aspect-square w-[min(100vw,62dvh)] overflow-hidden lg:w-[min(calc(100vw-24rem),100dvh)]">
            <div aria-hidden className={shown ? "" : "opacity-40"}>
                <Cover piece={piece} sizes="(max-width: 1023px) 100vw, 75vw" />
            </div>
            {scene && !failed && (
                <div
                    role="group"
                    aria-label={`${piece.name}, running`}
                    className="absolute inset-0"
                >
                    <TheaterScene
                        key={scene.key}
                        scene={scene}
                        visible={shown}
                        onShown={() => {
                            setShown(true);
                            onWatched(piece.address);
                        }}
                        onFailed={() => setFailed(true)}
                    />
                </div>
            )}
            {!shown && !failed && (
                <p
                    role="status"
                    className="absolute inset-x-0 bottom-4 text-center text-sm font-medium text-white"
                >
                    Loading
                </p>
            )}
            {failed && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 p-6 text-center text-white">
                    <p role="alert">This piece didn&apos;t start.</p>
                    <button
                        type="button"
                        onClick={() => {
                            setShown(false);
                            setScene(null);
                            setTries((n) => n + 1);
                        }}
                        className="min-h-[44px] rounded-md border border-white px-4 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black"
                    >
                        Try again
                    </button>
                </div>
            )}
        </div>
    );
}
