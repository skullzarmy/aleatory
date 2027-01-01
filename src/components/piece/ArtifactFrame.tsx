"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Dice5, Maximize2, Minimize2, Play, RotateCcw, Square } from "lucide-react";
import { IsolateFrame } from "@/components/IsolateFrame";
import { useDeps } from "@/components/useDeps";
import { useFullscreen } from "@/components/useFullscreen";

/**
 * The artwork: a still first, the program on request.
 *
 * The code is the piece and the image is a photograph of it. Running artist
 * code costs the viewer's CPU and can hold the main thread, so the page opens
 * on the photograph.
 *
 * `running` and `onRunningChange` make it controlled, for a caller whose own
 * controls also ask for a draw (the generator page's Randomize and parameters).
 */
export function ArtifactFrame({
    code,
    seed,
    params,
    imageUrl,
    coverUrl,
    name,
    maxDpr,
    running: runningProp,
    onRunningChange,
    onRandomize,
}: {
    /** The generator, decoded from contract storage. */
    code?: string;
    seed?: string;
    params?: Record<string, unknown>;
    imageUrl?: string;
    /** The generator's cover image, shown while a still is pending. */
    coverUrl?: string;
    name: string;
    /** Caps what `devicePixelRatio` reports inside the piece. Unset for the real one. */
    maxDpr?: number;
    running?: boolean;
    onRunningChange?: (running: boolean) => void;
    onRandomize?: () => void;
}) {
    const runnable = Boolean(code && seed);
    /** The image that has arrived. A cached one loads before React does and
     *  sends no second event, so nothing may clear this on mount. */
    const [loadedUrl, setLoadedUrl] = useState<string>();
    const ready = Boolean(imageUrl) && loadedUrl === imageUrl;
    const [runningOwn, setRunningOwn] = useState(false);
    const [runKey, setRunKey] = useState(0);
    const running = runnable && (runningProp ?? runningOwn);
    const setRunning = (next: boolean) => {
        setRunningOwn(next);
        onRunningChange?.(next);
    };

    // Bumping this remounts the element, which re-requests the image, so one
    // dropped request does not cost the published image for the page's life.
    const [attempt, setAttempt] = useState(0);
    const timer = useRef(0);
    useEffect(() => {
        setAttempt(0);
    }, [imageUrl]);
    useEffect(() => () => window.clearTimeout(timer.current), []);

    function retry() {
        if (attempt >= 3) return;
        timer.current = window.setTimeout(() => setAttempt((n) => n + 1), 1500 * 2 ** attempt);
    }

    // A cached image can settle before onLoad/onError attach. complete plus
    // naturalWidth distinguishes a cached hit from a cached miss.
    const imgRef = useRef<HTMLImageElement>(null);
    useLayoutEffect(() => {
        const img = imgRef.current;
        if (!img?.complete) return;
        if (img.naturalWidth > 0) setLoadedUrl(imageUrl);
        else retry();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [imageUrl, attempt]);

    // The button that was pressed unmounts with the state it toggles, so focus
    // follows to its counterpart.
    const runRef = useRef<HTMLButtonElement>(null);
    const stopRef = useRef<HTMLButtonElement>(null);
    const toggled = useRef(false);
    useEffect(() => {
        if (!toggled.current) return;
        toggled.current = false;
        (running ? stopRef : runRef).current?.focus();
    }, [running]);
    const toggle = (next: boolean) => {
        toggled.current = true;
        setRunning(next);
    };

    const restart = () => {
        if (!running) return;
        setRunKey((k) => k + 1);
    };

    const frameRef = useRef<HTMLDivElement>(null);
    const { isFullscreen, canFullscreen, toggleFullscreen } = useFullscreen(frameRef);

    // The libraries the generator declares, fetched and handed over as source.
    // The isolate runs under `connect-src 'none'` and a `script-src` naming no
    // host, so it can neither fetch a library nor load one by URL: whatever it
    // is not given, it cannot have. Fetched only once there is a run to feed.
    const { deps, ready: depsReady, error: depsError } = useDeps(running ? (code ?? "") : "");
    // A frame mounted before its libraries arrive runs once without them.
    const drawing = running && (depsReady || depsError !== null);

    return (
        <div className="flex flex-col">
            <div
                ref={frameRef}
                className="relative aspect-square overflow-hidden rounded-lg border border-border bg-card-background"
            >
                {drawing && (
                    <IsolateFrame
                        key={runKey}
                        code={code as string}
                        seed={seed as string}
                        params={params}
                        deps={deps}
                        liveClock
                        maxDpr={maxDpr}
                        title={name}
                        className="h-full w-full border-0"
                    />
                )}

                {/* Mounted while it loads so the fetch starts, invisible until it
                    has something to show. */}
                {imageUrl && !running && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        key={attempt}
                        ref={imgRef}
                        src={imageUrl}
                        alt={name}
                        onLoad={() => setLoadedUrl(imageUrl)}
                        onError={retry}
                        className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-200 ${
                            ready ? "opacity-100" : "pointer-events-none opacity-0"
                        }`}
                    />
                )}

                {running && !drawing && (
                    <div className="pending-shimmer flex h-full w-full items-center justify-center">
                        <span className="text-sm text-muted-foreground">Loading libraries</span>
                    </div>
                )}

                {coverUrl && !imageUrl && !running && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={coverUrl}
                        alt=""
                        aria-hidden
                        className="absolute inset-0 h-full w-full scale-105 object-cover opacity-35 blur-md pointer-events-none select-none transition-opacity duration-300"
                    />
                )}

                {!running && !ready && (
                    <div
                        className={`flex h-full w-full items-center justify-center ${
                            imageUrl
                                ? "pending-shimmer"
                                : coverUrl
                                  ? "bg-card-background/40"
                                  : "bg-muted"
                        }`}
                    >
                        {!runnable && (
                            <div className="relative z-10 rounded-xl border border-border/60 bg-background/80 px-4 py-2 text-sm text-muted-foreground shadow-md backdrop-blur-md">
                                Awaiting render
                            </div>
                        )}
                    </div>
                )}

                {runnable && !running && !imageUrl && (
                    <div className="absolute inset-0 flex items-center justify-center p-4">
                        <div className="relative z-10 flex flex-col items-center gap-3 rounded-2xl border border-border/60 bg-background/80 p-6 text-center shadow-xl backdrop-blur-md max-w-xs">
                            <button
                                type="button"
                                onClick={() => toggle(true)}
                                className="run-beckon inline-flex min-h-[44px] items-center gap-2 rounded-full bg-primary px-6 py-3 text-base font-semibold text-primary-foreground shadow-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                            >
                                <Play className="h-5 w-5 fill-current" aria-hidden />
                                Run the code
                            </button>
                            <p className="text-xs text-muted-foreground">
                                No still yet. The artwork is the program, run it to see this piece
                                now.
                            </p>
                        </div>
                    </div>
                )}
            </div>

            {runnable && (
                <div
                    role="toolbar"
                    aria-label="Artwork controls"
                    className="mt-2.5 flex items-center gap-1 self-end rounded-lg border border-border bg-card-background p-1 shadow-sm"
                >
                    {running ? (
                        <button
                            ref={stopRef}
                            type="button"
                            onClick={() => toggle(false)}
                            title="Stop running code"
                            aria-label="Stop running code"
                            className="inline-flex h-11 w-11 items-center justify-center rounded-md text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                        >
                            <Square className="h-4 w-4 fill-current" aria-hidden />
                            <span className="sr-only">Stop running code</span>
                        </button>
                    ) : (
                        <button
                            ref={runRef}
                            type="button"
                            onClick={() => toggle(true)}
                            title="Run the code"
                            aria-label="Run the code"
                            className="inline-flex h-11 w-11 items-center justify-center rounded-md text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                        >
                            <Play className="h-4 w-4 fill-current" aria-hidden />
                            <span className="sr-only">Run the code</span>
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={restart}
                        disabled={!running}
                        title="Restart code"
                        aria-label="Restart code"
                        className="inline-flex h-11 w-11 items-center justify-center rounded-md text-foreground transition-colors hover:bg-accent disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                    >
                        <RotateCcw className="h-4 w-4" aria-hidden />
                        <span className="sr-only">Restart code</span>
                    </button>

                    {onRandomize && (
                        <button
                            type="button"
                            onClick={onRandomize}
                            title="Randomize draw"
                            aria-label="Randomize draw"
                            className="inline-flex h-11 w-11 items-center justify-center rounded-md text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                        >
                            <Dice5 className="h-4 w-4" aria-hidden />
                            <span className="sr-only">Randomize draw</span>
                        </button>
                    )}

                    {canFullscreen && (
                        <button
                            type="button"
                            onClick={() => void toggleFullscreen()}
                            title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                            aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                            className="inline-flex h-11 w-11 items-center justify-center rounded-md text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                        >
                            {isFullscreen ? (
                                <Minimize2 className="h-4 w-4" aria-hidden />
                            ) : (
                                <Maximize2 className="h-4 w-4" aria-hidden />
                            )}
                            <span className="sr-only">
                                {isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                            </span>
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
