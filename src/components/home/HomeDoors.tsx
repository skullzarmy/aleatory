"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Pause, Play } from "lucide-react";
import { useWallet } from "@/context/WalletContext";
import {
    DEFAULT_DOOR_BRANCHES,
    HOME_COPY,
    type DoorBranch,
    type ResolvedDoorBranches,
} from "@/lib/home-copy";

const WOBBLE_STEPS = [0, 12, 25] as const;
const MOSAIC_TILES_PER_ROW = 10;
const FALLBACK_SWATCHES = [
    "#fef3c7",
    "#fde68a",
    "#f59e0b",
    "#b45309",
    "#d97706",
    "#78350f",
    "#fbbf24",
    "#fcd34d",
    "#92400e",
    "#fffbeb",
] as const;

/** Deterministic PRNG (mulberry32) so the Make preview redraws the same grid as wobble steps. */
function mulberry32(seed: number) {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function drawWobbleGrid(canvas: HTMLCanvasElement, wobble: number) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const size = 240;
    if (canvas.width !== size || canvas.height !== size) {
        canvas.width = size;
        canvas.height = size;
    }

    ctx.save();
    ctx.scale(size / 1000, size / 1000);
    ctx.fillStyle = "#f2efe8";
    ctx.fillRect(0, 0, 1000, 1000);

    const rng = mulberry32(202703);
    const columns = 8;
    const rows = 8;
    const spacing = 100;
    const minSize = 10;
    const maxSize = 90;
    const startX = 500 - ((columns - 1) * spacing) / 2;
    const startY = 500 - ((rows - 1) * spacing) / 2;

    ctx.fillStyle = "#e4572e";
    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < columns; col++) {
            const gridX = startX + col * spacing;
            const gridY = startY + row * spacing;
            const nudgeX = (rng() * 2 - 1) * wobble;
            const nudgeY = (rng() * 2 - 1) * wobble;
            const d = minSize + rng() * (maxSize - minSize);
            ctx.beginPath();
            ctx.arc(gridX + nudgeX, gridY + nudgeY, Math.max(0.5, d / 2), 0, Math.PI * 2);
            ctx.fill();
        }
    }
    ctx.restore();
}

function buildMosaicRow(covers: readonly string[], offset: number): (string | null)[] {
    if (covers.length === 0) {
        return Array.from({ length: MOSAIC_TILES_PER_ROW }, () => null);
    }
    return Array.from(
        { length: MOSAIC_TILES_PER_ROW },
        (_, i) => covers[(offset + i) % covers.length] ?? null,
    );
}

function MosaicTile({ src, fallbackIdx }: { src: string | null; fallbackIdx: number }) {
    return (
        <div className="relative h-[52px] w-[52px] shrink-0 overflow-hidden rounded-[5px] bg-muted ring-1 ring-inset ring-black/10 sm:h-[56px] sm:w-[56px] dark:ring-white/10">
            {src ? (
                src.startsWith("/") ? (
                    <Image
                        src={src}
                        alt=""
                        width={64}
                        height={64}
                        sizes="64px"
                        loading="eager"
                        fetchPriority="low"
                        decoding="async"
                        className="h-full w-full object-cover"
                    />
                ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={src}
                        alt=""
                        width={64}
                        height={64}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                    />
                )
            ) : (
                <div
                    className="h-full w-full"
                    style={{
                        backgroundColor: FALLBACK_SWATCHES[fallbackIdx % FALLBACK_SWATCHES.length],
                    }}
                />
            )}
        </div>
    );
}

function CollectPreview({
    covers,
    active,
    reducedMotion,
}: {
    covers: readonly string[];
    active: boolean;
    reducedMotion: boolean;
}) {
    const [paused, setPaused] = useState(false);

    const { topRow, bottomRow } = useMemo(() => {
        const secondOffset =
            covers.length >= MOSAIC_TILES_PER_ROW * 2
                ? MOSAIC_TILES_PER_ROW
                : Math.max(1, Math.floor(covers.length / 2));
        return {
            topRow: buildMosaicRow(covers, 0),
            bottomRow: buildMosaicRow(covers, secondOffset),
        };
    }, [covers]);

    const isPaused = !active || reducedMotion || paused;

    return (
        <div
            className={`collect-grid-stage relative h-[124px] w-full overflow-hidden rounded-lg border border-border/70 bg-card-background/85 sm:h-[132px] ${
                isPaused ? "collect-grid-paused" : ""
            }`}
        >
            <div
                aria-hidden="true"
                className="collect-grid-mask flex h-full w-full flex-col justify-center gap-1.5 py-1.5"
            >
                <div className="collect-grid-track-left">
                    {[0, 1].map((copy) => (
                        <div key={copy} className="flex shrink-0 gap-1.5 pr-1.5">
                            {topRow.map((src, i) => (
                                <MosaicTile key={`t-${copy}-${i}`} src={src} fallbackIdx={i} />
                            ))}
                        </div>
                    ))}
                </div>

                <div className="collect-grid-track-right">
                    {[0, 1].map((copy) => (
                        <div key={copy} className="flex shrink-0 gap-1.5 pr-1.5">
                            {bottomRow.map((src, i) => (
                                <MosaicTile key={`b-${copy}-${i}`} src={src} fallbackIdx={i + 5} />
                            ))}
                        </div>
                    ))}
                </div>
            </div>

            {!reducedMotion && (
                <button
                    type="button"
                    onClick={() => setPaused((p) => !p)}
                    aria-label={paused ? "Play artwork grid" : "Pause artwork grid"}
                    className="coarse-touch-target absolute bottom-1.5 right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-card-background/95 text-foreground shadow-sm transition-opacity hover:bg-card-background"
                >
                    {paused ? (
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                </button>
            )}
        </div>
    );
}

function MakePreview({ active, reducedMotion }: { active: boolean; reducedMotion: boolean }) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [stepIdx, setStepIdx] = useState(2); // Starts at reference value wobble = 25
    const [flash, setFlash] = useState(false);
    const wobble = WOBBLE_STEPS[stepIdx];

    useEffect(() => {
        if (canvasRef.current) {
            drawWobbleGrid(canvasRef.current, wobble);
        }
    }, [wobble]);

    useEffect(() => {
        if (!active || reducedMotion) return;
        let flashTimer: number | undefined;
        const id = window.setInterval(() => {
            setStepIdx((prev) => (prev + 1) % WOBBLE_STEPS.length);
            setFlash(true);
            flashTimer = window.setTimeout(() => setFlash(false), 700);
        }, 3_000);
        return () => {
            window.clearInterval(id);
            if (flashTimer !== undefined) window.clearTimeout(flashTimer);
        };
    }, [active, reducedMotion]);

    return (
        <div className="flex h-[124px] w-full items-center gap-2.5 rounded-lg border border-border/70 bg-card-background/90 p-2 sm:h-[132px]">
            <span className="sr-only">{HOME_COPY.doors.make.previewCaption}</span>
            <pre
                aria-hidden="true"
                className="min-w-0 flex-1 overflow-hidden font-mono text-[10.5px] leading-[17px] text-foreground/90 sm:text-[11px] sm:leading-[18px]"
            >
                <span className="block truncate">const minSize = 10;</span>
                <span className="block truncate">const maxSize = 90;</span>
                <span className="block truncate">
                    const wobble ={" "}
                    <span
                        className={`rounded px-1 font-semibold ${
                            flash
                                ? "bg-line-make text-line-make-fg"
                                : "bg-line-make-tint text-foreground"
                        }`}
                    >
                        {wobble}
                    </span>
                    ;
                </span>
                <span className="block truncate text-muted-foreground">
                    const dx = alea.randBetween(-wobble, wobble);
                </span>
                <span className="block truncate text-muted-foreground">
                    const dy = alea.randBetween(-wobble, wobble);
                </span>
                <span className="block truncate text-muted-foreground">
                    circle(gridX + dx, gridY + dy, d, color);
                </span>
            </pre>
            <div
                aria-hidden="true"
                className="aspect-square h-[106px] w-[106px] shrink-0 overflow-hidden rounded border border-border/60 bg-[#f2efe8] sm:h-[114px] sm:w-[114px]"
            >
                <canvas ref={canvasRef} className="h-full w-full" />
            </div>
        </div>
    );
}

function DoorRail({
    line,
    primary,
    secondary,
}: {
    line: "collect" | "make";
    primary: DoorBranch;
    secondary: DoorBranch;
}) {
    const dotPrimary = line === "collect" ? "bg-line-collect" : "bg-line-make";
    const dotSecondary =
        line === "collect"
            ? "border-line-collect bg-card-background"
            : "border-line-make bg-card-background";
    const lineBg = line === "collect" ? "bg-line-collect/45" : "bg-line-make/45";
    const primaryHover =
        line === "collect" ? "hover:border-line-collect/70" : "hover:border-line-make/70";

    return (
        <div className="relative mt-3 pl-6">
            {/* Vertical transit rail connecting the primary and secondary stops. */}
            <span
                aria-hidden="true"
                className={`absolute bottom-[22px] left-[7px] top-[22px] w-[2px] ${lineBg}`}
            />

            <ul className="space-y-1">
                <li className="relative">
                    <span
                        aria-hidden="true"
                        className={`absolute -left-[22px] top-1/2 h-3 w-3 -translate-y-1/2 rounded-full ${dotPrimary}`}
                    />
                    <Link
                        href={primary.href}
                        prefetch
                        className={`group flex min-h-[44px] items-center justify-between gap-2 rounded-md border border-transparent px-2.5 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-card-background/80 ${primaryHover}`}
                    >
                        <span className="truncate">{primary.label}</span>
                        <ArrowRight
                            className="h-4 w-4 shrink-0 text-foreground transition-transform group-hover:translate-x-0.5"
                            aria-hidden="true"
                        />
                    </Link>
                </li>

                <li className="relative">
                    <span
                        aria-hidden="true"
                        className={`absolute -left-[20px] top-1/2 h-2 w-2 -translate-y-1/2 rounded-full border-2 ${dotSecondary}`}
                    />
                    <Link
                        href={secondary.href}
                        prefetch
                        className="group flex min-h-[44px] items-center justify-between gap-2 rounded-md border border-transparent px-2.5 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-card-background/70 hover:text-foreground"
                    >
                        <span className="truncate">{secondary.label}</span>
                        <ArrowRight
                            className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                            aria-hidden="true"
                        />
                    </Link>
                </li>
            </ul>
        </div>
    );
}

/**
 * The fork: two transit-line doors (Collect and Make) with live previews and
 * browser-local returning-visitor shortcuts.
 */
export function HomeDoors({ recentCovers }: { recentCovers: readonly string[] }) {
    const containerRef = useRef<HTMLDivElement>(null);
    const { address } = useWallet();
    const [inView, setInView] = useState(true);
    const [tabVisible, setTabVisible] = useState(true);
    const [reducedMotion, setReducedMotion] = useState(false);

    const [branches, setBranches] = useState<ResolvedDoorBranches>(DEFAULT_DOOR_BRANCHES);

    useEffect(() => {
        const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
        setReducedMotion(mq.matches);
        const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
        mq.addEventListener("change", onChange);
        return () => mq.removeEventListener("change", onChange);
    }, []);

    useEffect(() => {
        const onVis = () => setTabVisible(document.visibilityState === "visible");
        onVis();
        document.addEventListener("visibilitychange", onVis);
        return () => document.removeEventListener("visibilitychange", onVis);
    }, []);

    useEffect(() => {
        const el = containerRef.current;
        if (!el || typeof IntersectionObserver === "undefined") return;
        const obs = new IntersectionObserver(
            (entries) => setInView(entries[0]?.isIntersecting ?? true),
            { threshold: 0.1 },
        );
        obs.observe(el);
        return () => obs.disconnect();
    }, []);

    // Browser-only returning-visitor resolution, dynamically imported after hydration
    // so IndexedDB draft helpers and Bridge metadata stay out of `/` first-load JS.
    useEffect(() => {
        let cancelled = false;
        void import("@/lib/home-returning")
            .then(({ loadReturningBranches }) => loadReturningBranches(address))
            .then((resolved) => {
                if (!cancelled) setBranches(resolved);
            })
            .catch(() => {
                // Storage unavailable in private browsing or restricted mode.
            });
        return () => {
            cancelled = true;
        };
    }, [address]);

    const animatePreviews = inView && tabVisible;

    return (
        <div
            id="doors"
            ref={containerRef}
            tabIndex={-1}
            className="mx-auto max-w-7xl px-4 pb-10 pt-1 md:pb-12"
        >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5">
                {/* Collect Door */}
                <section
                    aria-labelledby="door-collect-heading"
                    className="home-door-card flex flex-col justify-between overflow-hidden rounded-xl border border-border border-t-2 border-t-line-collect bg-gradient-to-b from-line-collect-tint/60 via-line-collect-tint/25 to-card-background p-4 sm:p-5 dark:from-line-collect-tint/70 dark:via-line-collect-tint/35 dark:to-card-background"
                >
                    <div>
                        <CollectPreview
                            covers={recentCovers}
                            active={animatePreviews}
                            reducedMotion={reducedMotion}
                        />
                        <h2
                            id="door-collect-heading"
                            className="mt-3 text-xl font-bold tracking-tight text-foreground"
                        >
                            {HOME_COPY.doors.collect.title}
                        </h2>
                        <p className="mt-1 text-sm leading-snug text-muted-foreground">
                            {HOME_COPY.doors.collect.line}
                        </p>
                    </div>

                    <DoorRail
                        line="collect"
                        primary={branches.collectPrimary}
                        secondary={branches.collectSecondary}
                    />
                </section>

                {/* Make Door */}
                <section
                    aria-labelledby="door-make-heading"
                    className="home-door-card flex flex-col justify-between overflow-hidden rounded-xl border border-border border-t-2 border-t-line-make bg-gradient-to-b from-line-make-tint/60 via-line-make-tint/25 to-card-background p-4 sm:p-5 dark:from-line-make-tint/70 dark:via-line-make-tint/35 dark:to-card-background"
                >
                    <div>
                        <MakePreview active={animatePreviews} reducedMotion={reducedMotion} />
                        <h2
                            id="door-make-heading"
                            className="mt-3 text-xl font-bold tracking-tight text-foreground"
                        >
                            {HOME_COPY.doors.make.title}
                        </h2>
                        <p className="mt-1 text-sm leading-snug text-muted-foreground">
                            {HOME_COPY.doors.make.line}
                        </p>
                    </div>

                    <DoorRail
                        line="make"
                        primary={branches.makePrimary}
                        secondary={branches.makeSecondary}
                    />
                </section>
            </div>
        </div>
    );
}
