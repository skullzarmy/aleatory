"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import Link from "next/link";
import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type ComponentProps,
    type KeyboardEvent,
    type RefObject,
} from "react";
import {
    ChevronLeft,
    ChevronRight,
    Maximize2,
    Minimize2,
    Pause,
    Play,
    Shuffle,
    X,
} from "lucide-react";
import { useFullscreen } from "@/components/useFullscreen";
import type { TheaterEntry } from "@/lib/genuary-theater";
import { TheaterScene } from "./TheaterScene";
import { useTheater } from "./useTheater";

/** How long the caption and controls stay up after a change or a movement. */
const AWAKE_MS = 5_000;

const FOCUS =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Keeps the screen on while the show runs, where the browser allows it. */
function useWakeLock() {
    useEffect(() => {
        let lock: WakeLockSentinel | null = null;
        let done = false;
        async function hold() {
            if (document.hidden || !("wakeLock" in navigator)) return;
            try {
                lock = await navigator.wakeLock.request("screen");
                if (done) void lock.release();
            } catch {
                /* refused on low battery, and the show goes on */
            }
        }
        void hold();
        // The browser drops the lock whenever the tab is hidden.
        const onVisibility = () => void hold();
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            done = true;
            document.removeEventListener("visibilitychange", onVisibility);
            void lock?.release().catch(() => {});
        };
    }, []);
}

function Control({ label, children, ...props }: { label: string } & ComponentProps<"button">) {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white aria-pressed:bg-white aria-pressed:text-black"
            {...props}
        >
            {children}
        </button>
    );
}

function Stage({
    entries,
    shuffled,
    ref: stageRef,
}: {
    entries: readonly TheaterEntry[];
    shuffled: boolean;
    ref: RefObject<HTMLDivElement | null>;
}) {
    const show = useTheater(entries, shuffled);
    const { shown, paused } = show;
    const [awake, setAwake] = useState(true);
    const { isFullscreen, canFullscreen, toggleFullscreen } = useFullscreen(stageRef);
    useWakeLock();

    const timer = useRef(0);
    const wake = useCallback(() => {
        setAwake(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setAwake(false), AWAKE_MS);
    }, []);
    useEffect(() => {
        wake();
        return () => window.clearTimeout(timer.current);
    }, [shown, wake]);

    function onKeyDown(e: KeyboardEvent) {
        wake();
        if (e.key === "ArrowRight") show.next();
        else if (e.key === "ArrowLeft") show.previous();
        else if (e.key === " " && !(e.target instanceof HTMLButtonElement)) {
            e.preventDefault();
            show.togglePaused();
        }
    }

    const up = awake || paused || !shown;
    const fade = `transition-opacity duration-300 motion-reduce:transition-none group-has-[:focus-visible]:pointer-events-auto group-has-[:focus-visible]:opacity-100 ${
        up ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
    }`;
    const byline = shown ? `${shown.entry.name} by ${shown.entry.artists.join(" and ")}` : "";

    return (
        <div
            ref={stageRef}
            tabIndex={-1}
            onKeyDown={onKeyDown}
            className={`relative outline-none h-full w-full overflow-hidden bg-black ${up ? "" : "cursor-none"}`}
        >
            {shown?.entry.coverUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    key={shown.entry.address}
                    src={shown.entry.coverUrl}
                    alt=""
                    className="absolute inset-0 h-full w-full scale-110 object-cover opacity-30 blur-2xl"
                />
            )}

            {/* Square, like the viewport every piece is specified and captured in. */}
            <div className="absolute inset-0 flex items-center justify-center">
                <div
                    role="img"
                    aria-label={byline || "Loading"}
                    className="relative aspect-square w-[min(100vw,100dvh)] overflow-hidden"
                >
                    {show.scenes.map((scene) => (
                        <TheaterScene
                            key={scene.key}
                            scene={scene}
                            visible={scene.key === shown?.key}
                            onShown={show.onShown}
                            onFailed={show.onFailed}
                        />
                    ))}
                </div>
            </div>

            {!shown && (
                <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white">
                    {show.stalled ? "Tezos is running slow. Your show will start soon." : "Loading"}
                </p>
            )}

            {/* Over the frames, which would otherwise keep every movement to themselves. */}
            <div className="absolute inset-0" onPointerMove={wake} onPointerDown={wake} />

            <p className="sr-only" role="status">
                {shown ? `Now showing ${byline}, Day ${shown.entry.day}` : ""}
            </p>

            <div
                onPointerMove={wake}
                className="group pointer-events-none absolute inset-x-0 bottom-0 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-16 text-white sm:px-6"
            >
                <div
                    aria-hidden
                    className={`absolute inset-0 bg-gradient-to-t from-black via-black/85 to-transparent [@media(min-aspect-ratio:3/2)]:hidden ${fade}`}
                />
                <div className="relative flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
                    {/* On a wide screen the credit stands beside the piece, so it stays up. */}
                    <div
                        className={`min-w-0 [@media(min-aspect-ratio:3/2)]:pointer-events-auto [@media(min-aspect-ratio:3/2)]:max-w-[calc((100vw-100dvh)/2-2.5rem)] [@media(min-aspect-ratio:3/2)]:opacity-100 ${fade}`}
                    >
                        {shown && (
                            <>
                                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-white/85">
                                    Day {shown.entry.day}
                                    {shown.entry.theme ? ` · ${shown.entry.theme}` : ""}
                                </p>
                                <p className="mt-0.5 line-clamp-2 break-words text-lg font-semibold sm:text-2xl [@media(min-aspect-ratio:3/2)]:line-clamp-4">
                                    {shown.entry.name}
                                </p>
                                <p className="break-words text-sm text-white/85">
                                    by {shown.entry.artists.join(" and ")}
                                </p>
                                <Link
                                    href={`/generator/${shown.entry.address}`}
                                    className="mt-1 inline-block rounded text-sm underline underline-offset-4 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                                >
                                    See this piece&apos;s generator
                                </Link>
                            </>
                        )}
                    </div>
                    <div
                        role="toolbar"
                        aria-label="Theater controls"
                        className={`flex shrink-0 items-center gap-1 self-center rounded-full border border-white/25 bg-black/70 p-1 sm:self-end ${fade}`}
                    >
                        <Control label="Previous" onClick={show.previous}>
                            <ChevronLeft className="h-5 w-5" aria-hidden />
                        </Control>
                        <Control
                            label={paused ? "Keep playing" : "Pause on this piece"}
                            onClick={show.togglePaused}
                        >
                            {paused ? (
                                <Play className="h-5 w-5" aria-hidden />
                            ) : (
                                <Pause className="h-5 w-5" aria-hidden />
                            )}
                        </Control>
                        <Control label="Next" onClick={show.next}>
                            <ChevronRight className="h-5 w-5" aria-hidden />
                        </Control>
                        <Control
                            label="Shuffle"
                            aria-pressed={show.shuffle}
                            onClick={show.toggleShuffle}
                        >
                            <Shuffle className="h-5 w-5" aria-hidden />
                        </Control>
                        {canFullscreen && (
                            <Control
                                label={isFullscreen ? "Exit full screen" : "Full screen"}
                                onClick={() => void toggleFullscreen()}
                            >
                                {isFullscreen ? (
                                    <Minimize2 className="h-5 w-5" aria-hidden />
                                ) : (
                                    <Maximize2 className="h-5 w-5" aria-hidden />
                                )}
                            </Control>
                        )}
                        <DialogPrimitive.Close asChild>
                            <Control label="Exit theater">
                                <X className="h-5 w-5" aria-hidden />
                            </Control>
                        </DialogPrimitive.Close>
                    </div>
                </div>
            </div>
        </div>
    );
}

/**
 * The way in: one press runs the show in order, the other lets chance pick.
 * Artist code costs the viewer's processor and moves on its own, so it waits
 * for a press.
 */
export function Theater({
    entries,
    ended,
}: {
    entries: readonly TheaterEntry[];
    /** The event is over, and with it new entries. */
    ended: boolean;
}) {
    const [mode, setMode] = useState<"order" | "shuffle" | null>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const opener = useRef<HTMLButtonElement>(null);
    const covers = entries.filter((e) => e.coverUrl).slice(0, 8);

    return (
        <DialogPrimitive.Root
            open={mode !== null}
            onOpenChange={(open) => {
                if (!open) setMode(null);
            }}
        >
            <div className="relative flex min-h-[22rem] items-center justify-center overflow-hidden rounded-2xl border border-border bg-black sm:aspect-video sm:min-h-0">
                <div aria-hidden className="absolute inset-0 grid grid-cols-2 sm:grid-cols-4">
                    {covers.map((e) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                            key={e.address}
                            src={e.coverUrl ?? undefined}
                            alt=""
                            loading="lazy"
                            className="h-full min-h-0 w-full object-cover opacity-35"
                        />
                    ))}
                </div>
                <div className="relative z-10 m-4 flex flex-col items-center gap-4 rounded-2xl border border-border bg-background p-6 text-center shadow-xl sm:p-8">
                    <p className="text-sm font-medium text-foreground">
                        {entries.length} {entries.length === 1 ? "piece" : "pieces"}
                        {ended ? "" : " and counting"}
                    </p>
                    <div className="flex flex-col gap-3 sm:flex-row">
                        <button
                            type="button"
                            onClick={(e) => {
                                opener.current = e.currentTarget;
                                setMode("order");
                            }}
                            className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md bg-genuary px-6 py-3 text-base font-semibold text-genuary-foreground transition-opacity hover:opacity-90 ${FOCUS}`}
                        >
                            <Play className="h-5 w-5 fill-current" aria-hidden />
                            Play
                        </button>
                        <button
                            type="button"
                            onClick={(e) => {
                                opener.current = e.currentTarget;
                                setMode("shuffle");
                            }}
                            className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-border bg-card-background px-6 py-3 text-base font-medium text-foreground transition-colors hover:bg-accent ${FOCUS}`}
                        >
                            <Shuffle className="h-5 w-5" aria-hidden />
                            Shuffle
                        </button>
                    </div>
                </div>
            </div>

            <DialogPrimitive.Portal>
                {/* Holds the page still behind the show. */}
                <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black" />
                <DialogPrimitive.Content
                    // A control holding focus keeps the controls up, so the stage takes it.
                    onOpenAutoFocus={(e) => {
                        e.preventDefault();
                        stageRef.current?.focus();
                    }}
                    onCloseAutoFocus={(e) => {
                        e.preventDefault();
                        opener.current?.focus();
                    }}
                    // Escape leaves full screen first, and the theater on the next press.
                    onEscapeKeyDown={(e) => {
                        if (!document.fullscreenElement) return;
                        e.preventDefault();
                        void document.exitFullscreen().catch(() => {});
                    }}
                    className="fixed inset-0 z-50 bg-black focus:outline-none"
                >
                    <DialogPrimitive.Title className="sr-only">
                        Genuary 2027 theater
                    </DialogPrimitive.Title>
                    <DialogPrimitive.Description className="sr-only">
                        Every Genuary entry running live, one after another. The left and right
                        arrows change the piece, the space bar holds it, and Escape leaves.
                    </DialogPrimitive.Description>
                    <Stage ref={stageRef} entries={entries} shuffled={mode === "shuffle"} />
                </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    );
}
