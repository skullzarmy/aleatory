"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type CSSProperties,
    type KeyboardEvent,
    type PointerEvent,
    type RefObject,
} from "react";
import {
    ChevronLeft,
    ChevronRight,
    Maximize2,
    Minimize2,
    Pause,
    Play,
    RotateCcw,
    X,
} from "lucide-react";
import { useFullscreen } from "@/components/useFullscreen";
import { useWallet } from "@/context/WalletContext";
import type { StoryPiece, StoryScene, WrappedStory } from "@/lib/genuary-wrapped-read";
import type { Said } from "@/lib/genuary-wrapped";
import { PieceLink } from "./PieceLink";
import { Control, StageDialog, useWakeLock } from "./StageDialog";
import { StillWall } from "./StillWall";
import { FOCUS, headlineSize, SCRIM } from "./style";
import { TheaterScene, type Draw } from "./TheaterScene";
import { FLIP_MS, TILE_MS, useWrappedShow } from "./useWrappedShow";
import { WrappedShare } from "./WrappedShare";

/** A finger that travels this far is a swipe. */
const SWIPE_PX = 48;

type Show = ReturnType<typeof useWrappedShow>;

/** One draw, reporting by its place in the story. */
function Live({ i, draw, visible, show }: { i: number; draw: Draw; visible: boolean; show: Show }) {
    const { onShown, onFailed } = show;
    const shown = useCallback(() => onShown(i), [onShown, i]);
    const failed = useCallback(() => onFailed(i), [onFailed, i]);
    return <TheaterScene scene={draw} visible={visible} onShown={shown} onFailed={failed} />;
}

/** The stills of a run of days going past, one by one, and then round again. */
function Flip({ pieces, moving }: { pieces: readonly StoryPiece[]; moving: boolean }) {
    const [i, setI] = useState(0);
    useEffect(() => {
        if (!moving || pieces.length < 2) return;
        const id = window.setInterval(() => setI((n) => (n + 1) % pieces.length), FLIP_MS);
        return () => window.clearInterval(id);
    }, [moving, pieces.length]);
    return pieces.map(
        (p, n) =>
            p.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    key={p.key}
                    src={p.imageUrl}
                    alt=""
                    className={`absolute inset-0 h-full w-full object-cover ${n === i ? "" : "invisible"}`}
                />
            ),
    );
}

/** Square, like the viewport every piece is specified and captured in. */
const SQUARE =
    "absolute left-1/2 top-0 aspect-square w-[min(100vw,100dvh)] -translate-x-1/2 overflow-hidden [@media(max-aspect-ratio:3/4)]:top-24";

function Art({ scene, show, aspect }: { scene: StoryScene; show: Show; aspect: number }) {
    const { beat, stage, at, still, paused } = show;
    if (scene.kind === "collected" || scene.kind === "cup") {
        const fills = scene.kind === "collected";
        return (
            <StillWall
                key={scene.kind}
                pieces={scene.pieces}
                aspect={aspect}
                eager
                className={`absolute inset-0 ${fills ? "" : `opacity-60 ${still ? "" : "wrapped-drift"}`}`}
                tile={fills && !still ? "wrapped-tile" : ""}
            />
        );
    }
    const onNow = beat?.live ?? scene.pieces[0];
    return (
        <>
            {onNow.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    key={onNow.key}
                    src={onNow.imageUrl}
                    alt=""
                    className="absolute inset-0 h-full w-full scale-110 object-cover opacity-40 blur-2xl"
                />
            )}
            <div className={SQUARE}>
                {scene.kind === "streak" ? (
                    <Flip pieces={scene.pieces} moving={!still && !paused} />
                ) : (
                    <>
                        {onNow.imageUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                                key={onNow.key}
                                src={onNow.imageUrl}
                                alt=""
                                className={`absolute inset-0 h-full w-full object-cover transition-opacity delay-500 duration-500 motion-reduce:transition-none ${
                                    show.drawn ? "opacity-0" : "opacity-100"
                                }`}
                            />
                        )}
                    </>
                )}
                {stage.map(({ i, draw }) => (
                    <Live key={i} i={i} draw={draw} visible={i === at && show.drawn} show={show} />
                ))}
            </div>
        </>
    );
}

function Stage({
    story,
    ref: stageRef,
}: {
    story: WrappedStory;
    ref: RefObject<HTMLDivElement | null>;
}) {
    const { scenes, wall, label, best } = story;
    const own = useWallet().address === story.wallet;
    const say = (said: Said) => (own ? said.own : said.others);
    const [lessMotion] = useState(
        () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    const show = useWrappedShow(scenes, lessMotion);
    const { scene: at, beat, paused, still, settled } = show;
    const { isFullscreen, canFullscreen, toggleFullscreen } = useFullscreen(stageRef);
    useWakeLock();

    const [aspect, setAspect] = useState(() => window.innerWidth / window.innerHeight);
    useEffect(() => {
        const measure = () => setAspect(window.innerWidth / window.innerHeight);
        window.addEventListener("resize", measure);
        return () => window.removeEventListener("resize", measure);
    }, []);

    const scene = scenes[at] as StoryScene | undefined;
    const over = scene === undefined;
    const line = scene
        ? say(scene.line)
        : own
          ? "That was your Genuary."
          : `That was ${label}'s Genuary.`;
    const small = scene ? say(scene.small) : best;

    function onKeyDown(e: KeyboardEvent) {
        if (e.key === "ArrowRight" && !over) show.next();
        else if (e.key === "ArrowLeft") show.previous();
        else if (
            e.key === " " &&
            !over &&
            !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement)
        ) {
            e.preventDefault();
            show.togglePaused();
        }
    }

    const down = useRef<number | null>(null);
    function onPointerUp(e: PointerEvent) {
        if (down.current === null) return;
        const moved = e.clientX - down.current;
        down.current = null;
        if (moved > SWIPE_PX) show.previous();
        else if (!over) show.next();
    }

    const credit = beat?.live;
    return (
        <div
            ref={stageRef}
            tabIndex={-1}
            onKeyDown={onKeyDown}
            className="relative h-full w-full overflow-hidden bg-black text-white outline-none"
        >
            {scene ? (
                <div key={scene.kind} aria-hidden className="absolute inset-0">
                    <Art scene={scene} show={show} aspect={aspect} />
                </div>
            ) : (
                <StillWall
                    pieces={wall}
                    aspect={aspect}
                    eager
                    className="absolute inset-0"
                    tile={still ? "" : "wrapped-tile"}
                />
            )}

            {/* Over the frames, which would otherwise keep every press to themselves. */}
            {!over && (
                <div
                    className="absolute inset-0 touch-none"
                    onPointerDown={(e) => {
                        down.current = e.clientX;
                    }}
                    onPointerUp={onPointerUp}
                />
            )}

            <div className="absolute inset-x-0 top-0 z-10 bg-gradient-to-b from-black/80 to-transparent px-4 pb-8 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6">
                <div aria-hidden className="flex gap-1.5">
                    {[...scenes, null].map((s, i) => (
                        <div
                            key={s?.kind ?? "last"}
                            className="h-1 flex-1 overflow-hidden rounded-full bg-white/35"
                        >
                            <div
                                key={i === at ? show.at : undefined}
                                style={
                                    i === at && beat
                                        ? ({
                                              "--from": beat.from,
                                              "--to": beat.to,
                                              animationDuration: `${beat.ms}ms`,
                                              animationPlayState:
                                                  paused || !settled ? "paused" : "running",
                                          } as CSSProperties)
                                        : undefined
                                }
                                className={`h-full origin-left rounded-full bg-white ${
                                    i < at || (i === at && over)
                                        ? ""
                                        : i === at
                                          ? "wrapped-tick"
                                          : "scale-x-0"
                                }`}
                            />
                        </div>
                    ))}
                </div>
                <div
                    role="toolbar"
                    aria-label="Story controls"
                    className="ml-auto mt-3 flex w-fit items-center gap-1 rounded-full border border-white/25 bg-black/70 p-1"
                >
                    <Control label="Back" onClick={show.previous} disabled={at === 0}>
                        <ChevronLeft className="h-5 w-5" aria-hidden />
                    </Control>
                    {!over && (
                        <>
                            <Control label={paused ? "Play" : "Pause"} onClick={show.togglePaused}>
                                {paused ? (
                                    <Play className="h-5 w-5" aria-hidden />
                                ) : (
                                    <Pause className="h-5 w-5" aria-hidden />
                                )}
                            </Control>
                            <Control label="Next" onClick={show.next}>
                                <ChevronRight className="h-5 w-5" aria-hidden />
                            </Control>
                        </>
                    )}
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
                        <Control label="Close">
                            <X className="h-5 w-5" aria-hidden />
                        </Control>
                    </DialogPrimitive.Close>
                </div>
            </div>

            {/* The words stand on black deep enough for any artwork, and the fade starts above them. */}
            <div
                className={`pointer-events-none absolute inset-x-0 bottom-0 px-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:px-10 sm:pb-10 ${
                    over
                        ? "flex max-h-full flex-col justify-end overflow-y-auto pt-28"
                        : `${SCRIM} pt-32`
                }`}
            >
                {/* Always in the page, so each new line in it is read out. */}
                <div
                    role="status"
                    className={
                        over
                            ? "rounded-t-3xl bg-[#111318] px-5 pt-6 sm:px-8 sm:pt-8 lg:max-w-3xl"
                            : ""
                    }
                >
                    <div key={at} className="wrapped-line">
                        <p
                            style={over ? headlineSize(line, 5, 48) : headlineSize(line, 2.5)}
                            className="max-w-5xl text-balance break-words font-bold leading-[0.98] tracking-[-0.035em]"
                        >
                            {line}
                        </p>
                        {small && (
                            <p
                                className={`mt-4 break-words text-lg font-semibold sm:text-2xl ${over ? "text-[#ff7a55]" : "text-white/90"}`}
                            >
                                {small}
                            </p>
                        )}
                    </div>
                </div>
                {scene && credit && scene.kind !== "first" && (
                    <p
                        key={credit.key}
                        className="wrapped-line mt-1 text-sm text-white/85 sm:text-base"
                    >
                        {credit.name}
                        {credit.tokenId !== null && ` by ${credit.artists.join(" and ")}`}
                    </p>
                )}
                {over && (
                    <div className="dark pointer-events-auto space-y-4 rounded-b-3xl bg-[#111318] px-5 pb-6 pt-5 text-foreground sm:px-8 sm:pb-8 lg:max-w-3xl">
                        <WrappedShare story={story} />
                        <button
                            type="button"
                            onClick={() => {
                                show.restart();
                                stageRef.current?.focus();
                            }}
                            className={`inline-flex min-h-[44px] items-center gap-2 rounded text-sm font-semibold text-white underline underline-offset-4 hover:opacity-80 ${FOCUS}`}
                        >
                            <RotateCcw className="h-4 w-4" aria-hidden />
                            Watch it again
                        </button>
                        <p className="text-sm text-white/85">
                            <PieceLink piece={scenes[0].pieces[0]} />
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
}

/** The story, over the whole window from the press that asked for it. */
export function WrappedShow({
    story,
    opener,
    onClose,
}: {
    story: WrappedStory;
    opener: RefObject<HTMLButtonElement | null>;
    onClose: () => void;
}) {
    const stageRef = useRef<HTMLDivElement>(null);
    return (
        <DialogPrimitive.Root
            open
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
        >
            <StageDialog
                title={`${story.label}'s Genuary Wrapped`}
                description="A month of art, one screen after another. The left and right arrows change the screen, the space bar holds it, and Escape leaves."
                stageRef={stageRef}
                opener={opener}
            >
                <Stage ref={stageRef} story={story} />
            </StageDialog>
        </DialogPrimitive.Root>
    );
}
