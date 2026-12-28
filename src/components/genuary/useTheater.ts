"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLive } from "@/components/LiveRefresh";
import { isBlankOrSolidBlack } from "@/lib/checks";
import { fetchGenerator } from "@/lib/generator";
import { nextEntry, type TheaterEntry } from "@/lib/genuary-theater";
import { randomValues } from "@/lib/params";
import { randomPreviewSeed } from "@/lib/preview-seed";
import { maxDprFor } from "@/lib/renderLimits";
import type { Draw, Scene } from "./TheaterScene";

/** How long each piece holds the stage. */
const SCENE_MS = 30_000;
/** Longer than the crossfade in `TheaterScene`, so the old piece leaves unseen. */
const FADE_MS = 900;
const RETRY_MS = 30_000;
const PLAYLIST_SECONDS = 300;
/** A theater runs for weeks, so what Previous can reach is bounded. */
const PAST_KEPT = 100;

/** One generator, ready to run with a seed of its own. */
export async function prepareDraw(address: string): Promise<Draw> {
    const generator = await fetchGenerator(address);
    if (!generator?.sealed || !generator.code) throw new Error("Nothing to run");
    const seed = randomPreviewSeed();
    return {
        key: seed,
        code: generator.code,
        seed,
        params: generator.paramsSchema ? randomValues(generator.paramsSchema.params) : {},
        maxDpr: maxDprFor(address),
    };
}

/** One entry, ready to run with a seed of its own. */
export async function prepareScene(entry: TheaterEntry): Promise<Scene> {
    return { ...(await prepareDraw(entry.address)), entry };
}

/**
 * The show: what is on stage, what is warming up behind it, and what comes
 * next. The piece on stage stays there until its successor has drawn, so a slow
 * or broken one costs the audience nothing.
 */
export function useTheater(initial: readonly TheaterEntry[], startShuffled: boolean) {
    const [scenes, setScenes] = useState<readonly Scene[]>([]);
    const [shown, setShown] = useState<Scene | null>(null);
    const [paused, setPaused] = useState(false);
    const [shuffle, setShuffle] = useState(startShuffled);
    const [stalled, setStalled] = useState(false);

    const entries = useRef(initial);
    const shownKey = useRef<string | null>(null);
    const seen = useRef(new Set<string>());
    const failed = useRef(new Set<string>());
    /** Addresses in the order they were on, and where in it the audience is. */
    const past = useRef<string[]>([]);
    const at = useRef(-1);
    const request = useRef(0);
    const shuffling = useRef(shuffle);
    shuffling.current = shuffle;

    const go = useCallback(async (step: 1 | -1) => {
        const mine = ++request.current;
        let back = step === -1;
        for (;;) {
            let entry: TheaterEntry | null = null;
            const target = at.current + (back ? -1 : 1);
            const known = past.current[target];
            if (known !== undefined && !failed.current.has(known)) {
                entry = entries.current.find((e) => e.address === known) ?? null;
            }
            const replay = entry !== null;
            if (!entry) {
                const current = past.current[at.current] ?? null;
                entry = nextEntry(entries.current, {
                    current,
                    shuffle: shuffling.current,
                    seen: seen.current,
                    failed: failed.current,
                });
            }
            if (!entry) {
                setStalled(true);
                return;
            }
            try {
                const scene = await prepareScene(entry);
                if (mine !== request.current) return;
                if (replay) at.current = target;
                else {
                    past.current = [...past.current.slice(0, at.current + 1), entry.address].slice(
                        -PAST_KEPT,
                    );
                    at.current = past.current.length - 1;
                }
                setStalled(false);
                setScenes((s) => [...s.filter((x) => x.key === shownKey.current), scene]);
                return;
            } catch {
                if (mine !== request.current) return;
                failed.current.add(entry.address);
                back = false;
            }
        }
    }, []);

    const onShown = useCallback((scene: Scene) => {
        if (shownKey.current === scene.key) return;
        shownKey.current = scene.key;
        // A new round starts once everything able has been on.
        const able = entries.current.filter((e) => !failed.current.has(e.address));
        if (able.every((e) => seen.current.has(e.address))) seen.current.clear();
        seen.current.add(scene.entry.address);
        setShown(scene);
    }, []);

    const onFailed = useCallback(
        (scene: Scene) => {
            failed.current.add(scene.entry.address);
            void go(1);
        },
        [go],
    );

    const onPicture = useCallback((scene: Scene, picture: string) => {
        void isBlankOrSolidBlack(picture).then((blank) => {
            if (blank) return;
            setScenes((s) => s.map((x) => (x.key === scene.key ? { ...x, picture } : x)));
        });
    }, []);

    // The curtain goes up once, and nothing in flight outlives the theater.
    useEffect(() => {
        void go(1);
        return () => {
            request.current++;
        };
    }, [go]);

    useEffect(() => {
        if (!shown) return;
        const id = window.setTimeout(
            () => setScenes((s) => s.slice(s.findIndex((x) => x.key === shown.key))),
            FADE_MS,
        );
        return () => window.clearTimeout(id);
    }, [shown]);

    // A hidden tab holds the scene: its frames are throttled, and nobody is watching.
    useEffect(() => {
        if (!shown || paused) return;
        let id = 0;
        const arm = () => {
            window.clearTimeout(id);
            if (!document.hidden) id = window.setTimeout(() => void go(1), SCENE_MS);
        };
        arm();
        document.addEventListener("visibilitychange", arm);
        return () => {
            window.clearTimeout(id);
            document.removeEventListener("visibilitychange", arm);
        };
    }, [shown, paused, go]);

    // Everything failed at once, which is an outage: give each another chance.
    useEffect(() => {
        if (!stalled) return;
        const id = window.setInterval(() => {
            failed.current.clear();
            void go(1);
        }, RETRY_MS);
        return () => window.clearInterval(id);
    }, [stalled, go]);

    useLive(() => {
        void fetch("/genuary/theater/playlist.json")
            .then(async (res) => {
                if (!res.ok) return;
                const next = ((await res.json()) as { entries: TheaterEntry[] }).entries;
                if (next.length === 0) return;
                entries.current = next;
                failed.current.clear();
            })
            .catch(() => {});
    }, PLAYLIST_SECONDS);

    return {
        scenes,
        shown,
        paused,
        shuffle,
        stalled,
        next: useCallback(() => void go(1), [go]),
        previous: useCallback(() => void go(-1), [go]),
        togglePaused: useCallback(() => setPaused((p) => !p), []),
        toggleShuffle: useCallback(() => setShuffle((s) => !s), []),
        onShown,
        onFailed,
        onPicture,
    };
}
