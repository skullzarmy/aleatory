"use client";

import { useCallback, useEffect, useState } from "react";
import { IsolateFrame } from "@/components/IsolateFrame";
import { useDeps } from "@/components/useDeps";

const CYCLE_MS = 6_000;

function generateSeed(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return (
        "oo" +
        Array.from(bytes)
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("")
            .slice(0, 49)
    );
}

/**
 * Lazy-loaded live isolate renderer for the home hero.
 * Mounted after `requestIdleCallback` and only while the hero is in view.
 */
export function HomeHeroLive({
    code,
    initialSeed,
    maxDpr,
    accessibleName,
    inView,
    tabVisible,
    reducedMotion,
    seedTrigger,
    onSeedChange,
    onFirstPaint,
}: {
    code: string;
    initialSeed: string;
    maxDpr?: number;
    accessibleName: string;
    inView: boolean;
    tabVisible: boolean;
    reducedMotion: boolean;
    seedTrigger: number;
    onSeedChange: (seed: string) => void;
    onFirstPaint: () => void;
}) {
    const [slots, setSlots] = useState<[string, string]>([initialSeed, initialSeed]);
    const [activeSlot, setActiveSlot] = useState<0 | 1>(0);
    const [pendingSlot, setPendingSlot] = useState<0 | 1 | null>(null);
    const [painted, setPainted] = useState(false);

    const { deps, ready: depsReady, error: depsError } = useDeps(code);
    const canMountFrame = depsReady || depsError !== null;

    const requestNextSeed = useCallback(() => {
        const nextSeed = generateSeed();
        const nextSlot: 0 | 1 = activeSlot === 0 ? 1 : 0;
        setSlots((prev) => (nextSlot === 0 ? [nextSeed, prev[1]] : [prev[0], nextSeed]));
        setPendingSlot(nextSlot);
    }, [activeSlot]);

    // Manual seed button trigger (reduced motion).
    useEffect(() => {
        if (seedTrigger > 0) {
            requestNextSeed();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [seedTrigger]);

    // Cycle every 6 seconds when visible and motion is permitted.
    useEffect(() => {
        if (!canMountFrame || !painted || reducedMotion || !tabVisible || !inView) return;
        const id = window.setInterval(requestNextSeed, CYCLE_MS);
        return () => window.clearInterval(id);
    }, [canMountFrame, painted, reducedMotion, tabVisible, inView, requestNextSeed]);

    const handleSlotReady = useCallback(
        (slot: 0 | 1) => {
            if (!painted) {
                setPainted(true);
                onFirstPaint();
            }
            setActiveSlot(slot);
            setPendingSlot((curr) => (curr === slot ? null : curr));
            onSeedChange(slots[slot]);
        },
        [painted, onFirstPaint, onSeedChange, slots],
    );

    if (!canMountFrame) return null;

    return (
        <>
            {(activeSlot === 0 || pendingSlot === 0 || !painted) && (
                <div
                    className={`absolute inset-0 transition-opacity duration-[600ms] ${
                        painted && activeSlot === 0
                            ? "z-10 opacity-100"
                            : "pointer-events-none z-0 opacity-0"
                    }`}
                >
                    <IsolateFrame
                        code={code}
                        seed={slots[0]}
                        deps={deps}
                        maxDpr={maxDpr ?? 2}
                        title={accessibleName}
                        decorative={activeSlot !== 0}
                        onReady={() => handleSlotReady(0)}
                    />
                </div>
            )}

            {(activeSlot === 1 || pendingSlot === 1) && (
                <div
                    className={`absolute inset-0 transition-opacity duration-[600ms] ${
                        painted && activeSlot === 1
                            ? "z-10 opacity-100"
                            : "pointer-events-none z-0 opacity-0"
                    }`}
                >
                    <IsolateFrame
                        code={code}
                        seed={slots[1]}
                        deps={deps}
                        maxDpr={maxDpr ?? 2}
                        title={accessibleName}
                        decorative={activeSlot !== 1}
                        onReady={() => handleSlotReady(1)}
                    />
                </div>
            )}
        </>
    );
}
