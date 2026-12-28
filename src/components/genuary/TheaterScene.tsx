"use client";

import { useEffect, useRef, useState } from "react";
import { IsolateFrame } from "@/components/IsolateFrame";
import { useDeps } from "@/components/useDeps";
import type { TheaterEntry } from "@/lib/genuary-theater";

/** One run of a program: the code, and what it draws from. */
export interface Draw {
    /** Unique per draw, so one entry can follow itself with a new seed. */
    readonly key: string;
    readonly code: string;
    readonly seed: string;
    readonly params: Record<string, unknown>;
    readonly maxDpr?: number;
}

export interface Scene extends Draw {
    readonly entry: TheaterEntry;
    /** This draw as an image, once it has one to give. */
    readonly picture?: string;
}

/** Longest a piece may take to say it has drawn before the curtain goes up anyway. */
const REVEAL_MS = 6_000;
/** The isolate signals for a silent piece at 20 seconds, so past this it is stuck. */
const STUCK_MS = 25_000;

/**
 * One live draw, invisible until it has something to show. It reports once,
 * either way: `onShown` when it is worth looking at, `onFailed` when its
 * libraries did not load, its code threw before drawing, or it hung.
 */
export function TheaterScene<T extends Draw>({
    scene,
    visible,
    overStill = false,
    onShown,
    onFailed,
    onPicture,
}: {
    scene: T;
    visible: boolean;
    /** A still stands in for it, so it goes up only once it says it has drawn. */
    overStill?: boolean;
    onShown: (scene: T) => void;
    onFailed: (scene: T) => void;
    onPicture?: (scene: T, picture: string) => void;
}) {
    const { deps, ready, error } = useDeps(scene.code);
    const [drawn, setDrawn] = useState(false);
    const threw = useRef(false);
    const report = useRef({ onShown, onFailed });
    report.current = { onShown, onFailed };

    useEffect(() => {
        if (error !== null) report.current.onFailed(scene);
    }, [error, scene]);

    useEffect(() => {
        if (drawn) {
            report.current.onShown(scene);
            return;
        }
        if (!ready) {
            const late = window.setTimeout(() => report.current.onFailed(scene), STUCK_MS);
            return () => window.clearTimeout(late);
        }
        const reveal = window.setTimeout(() => {
            if (overStill) return;
            if (threw.current) report.current.onFailed(scene);
            else report.current.onShown(scene);
        }, REVEAL_MS);
        const stuck = window.setTimeout(() => report.current.onFailed(scene), STUCK_MS);
        return () => {
            window.clearTimeout(reveal);
            window.clearTimeout(stuck);
        };
    }, [ready, drawn, scene, overStill]);

    return (
        <div
            className={`absolute inset-0 transition-opacity duration-700 motion-reduce:transition-none ${
                visible ? "opacity-100" : "opacity-0"
            }`}
        >
            {ready && (
                <IsolateFrame
                    code={scene.code}
                    seed={scene.seed}
                    params={scene.params}
                    deps={deps}
                    liveClock
                    maxDpr={scene.maxDpr}
                    decorative
                    wantImage={onPicture !== undefined}
                    onReady={({ image }) => {
                        setDrawn(true);
                        // The piece writes this message, so nothing but pixels gets through.
                        if (image?.startsWith("data:image/png;base64,")) onPicture?.(scene, image);
                    }}
                    onError={() => {
                        threw.current = true;
                    }}
                />
            )}
        </div>
    );
}
