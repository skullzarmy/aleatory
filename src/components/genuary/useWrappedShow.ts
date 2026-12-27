"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchGenerator } from "@/lib/generator";
import type { StoryPiece, StoryScene } from "@/lib/genuary-wrapped-read";
import { decodeParams, specsOf } from "@/lib/params";
import { fetchPiece } from "@/lib/piece";
import { maxDprFor } from "@/lib/renderLimits";
import type { Draw } from "./TheaterScene";
import { prepareDraw } from "./useTheater";

/** How long a screen with one thing on it holds. */
const HOLD_MS = 6_000;
/** How long each piece holds on a screen that plays several. */
const PIECE_MS = 4_500;
/** Longest a screen waits for its piece to draw before the still carries it. */
const WAIT_MS = 8_000;
/** Between tiles as a wall fills, and between stills as a streak goes past. */
export const TILE_MS = 110;
export const FLIP_MS = 500;

/** A stretch of the story: one screen, or one live piece of a screen that plays several. */
interface Beat {
    readonly scene: number;
    /** The piece to run, or null on a screen made of stills. */
    readonly live: StoryPiece | null;
    readonly ms: number;
    /** How much of its screen is behind it when it starts, and when it ends. */
    readonly from: number;
    readonly to: number;
}

const LIVE = new Set<StoryScene["kind"]>(["first", "made", "fan", "artist"]);

function beatsOf(scenes: readonly StoryScene[]): Beat[] {
    return scenes.flatMap((s, scene): Beat[] => {
        if (LIVE.has(s.kind)) {
            const n = s.pieces.length;
            const ms = n === 1 ? HOLD_MS : PIECE_MS;
            return s.pieces.map((live, i) => ({ scene, live, ms, from: i / n, to: (i + 1) / n }));
        }
        const moving =
            s.kind === "collected"
                ? s.pieces.length * TILE_MS
                : s.kind === "streak"
                  ? s.pieces.length * FLIP_MS
                  : 0;
        return [{ scene, live: null, ms: Math.max(HOLD_MS, moving + 3_000), from: 0, to: 1 }];
    });
}

/** A collected piece as it was minted, or an entry with a draw of its own. */
async function drawOf(piece: StoryPiece): Promise<Draw> {
    if (piece.tokenId === null) return prepareDraw(piece.generator);
    const [generator, token] = await Promise.all([
        fetchGenerator(piece.generator),
        fetchPiece(piece.generator, piece.tokenId),
    ]);
    if (!generator?.code || !token?.seed) throw new Error("Nothing to run");
    return {
        key: piece.key,
        code: generator.code,
        seed: token.seed,
        params: decodeParams(specsOf(generator.paramsSchema), token.params),
        maxDpr: maxDprFor(piece.generator),
    };
}

/**
 * The story's clock: which screen is on, what runs on it, and what warms up
 * behind it. Nothing here waits on a piece for long, since every one has a
 * still to stand in for it.
 */
export function useWrappedShow(scenes: readonly StoryScene[], startPaused: boolean) {
    const beats = useMemo(() => beatsOf(scenes), [scenes]);
    const [at, setAt] = useState(0);
    const [paused, setPaused] = useState(startPaused);
    /** Nothing moves until somebody who asked for less motion presses Play. */
    const [still, setStill] = useState(startPaused);
    const [draws, setDraws] = useState<Readonly<Record<number, Draw>>>({});
    const [drawn, setDrawn] = useState<ReadonlySet<number>>(new Set());
    const [failed, setFailed] = useState<ReadonlySet<number>>(new Set());
    const [waited, setWaited] = useState(-1);

    const beat = beats[at] as Beat | undefined;
    const running = !still && beat?.live != null;
    const settled = !running || drawn.has(at) || failed.has(at) || waited === at;

    // The next piece starts once this one has drawn, so two never warm up together.
    const nextLive = beats.findIndex((b, i) => i > at && b.live);
    const wanted = still ? [] : [running ? at : -1, settled ? nextLive : -1].filter((i) => i >= 0);
    const wantedKey = wanted.join();
    useEffect(() => {
        let gone = false;
        for (const i of wantedKey ? wantedKey.split(",").map(Number) : []) {
            const piece = beats[i].live;
            if (!piece) continue;
            drawOf(piece)
                .then((draw) => {
                    if (!gone) setDraws((d) => (d[i] ? d : { ...d, [i]: draw }));
                })
                .catch(() => {
                    if (!gone) setFailed((f) => new Set(f).add(i));
                });
        }
        return () => {
            gone = true;
        };
    }, [beats, wantedKey]);

    useEffect(() => {
        if (settled) return;
        const id = window.setTimeout(() => setWaited(at), WAIT_MS);
        return () => window.clearTimeout(id);
    }, [at, settled]);

    // A hidden tab holds the screen: nobody is watching.
    const ms = beat?.ms;
    useEffect(() => {
        if (paused || !settled || ms === undefined) return;
        let id = 0;
        const arm = () => {
            window.clearTimeout(id);
            if (!document.hidden) id = window.setTimeout(() => setAt((i) => i + 1), ms);
        };
        arm();
        document.addEventListener("visibilitychange", arm);
        return () => {
            window.clearTimeout(id);
            document.removeEventListener("visibilitychange", arm);
        };
    }, [at, paused, settled, ms]);

    /** The screen that is on. One past the last is the closing one. */
    const scene = beat ? beat.scene : scenes.length;
    const goTo = useCallback(
        (screen: number) => {
            const first = beats.findIndex((b) => b.scene === screen);
            setAt(screen < 0 ? 0 : first === -1 ? beats.length : first);
            // A screen seen again runs its pieces again.
            setDrawn(new Set());
            setWaited(-1);
        },
        [beats],
    );

    return {
        at,
        scene,
        beat,
        paused,
        still,
        settled,
        /** Live draws to have in the page, by the beat they belong to. */
        stage: wanted.flatMap((i) => (draws[i] && !failed.has(i) ? [{ i, draw: draws[i] }] : [])),
        drawn: running && drawn.has(at),
        next: useCallback(() => goTo(scene + 1), [goTo, scene]),
        previous: useCallback(() => goTo(scene - 1), [goTo, scene]),
        restart: useCallback(() => goTo(0), [goTo]),
        togglePaused: useCallback(() => {
            setPaused((p) => !p);
            setStill(false);
        }, []),
        onShown: useCallback((i: number) => setDrawn((d) => new Set(d).add(i)), []),
        onFailed: useCallback((i: number) => setFailed((f) => new Set(f).add(i)), []),
    };
}
