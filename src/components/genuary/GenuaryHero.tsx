"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Pause, Play, Shuffle, Trophy } from "lucide-react";
import { GENUARY, type GenuaryClockState } from "@/lib/genuary";
import {
    ART_PALETTE_DARK,
    ART_PALETTE_LIGHT,
    buildHeroSketch,
    drawHeroFrame,
    formatSeedHex,
    hashSeed,
    randomSeed,
} from "@/lib/genuary-art";
import { GenuaryCountdown } from "./GenuaryCountdown";

const INITIAL_SEED = hashSeed("aleatory-genuary-2027-hero");
// 30fps keeps slow orbital drift smooth while leaving mobile main-thread headroom.
const FRAME_INTERVAL_MS = 33;

export function GenuaryHero({
    windowStartIso = GENUARY.startsAtIso,
    clockOffsetMs = 0,
    showCup = false,
}: {
    windowStartIso?: string;
    clockOffsetMs?: number;
    showCup?: boolean;
}) {
    const containerRef = useRef<HTMLElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [seed, setSeed] = useState<number>(INITIAL_SEED);
    const [paused, setPaused] = useState(false);
    const [reducedMotion, setReducedMotion] = useState(false);
    const [liveDay, setLiveDay] = useState<number | null>(null);
    const isDarkRef = useRef(true);
    const inViewRef = useRef(true);
    const sketch = useMemo(() => buildHeroSketch(seed), [seed]);

    const handleClockChange = useCallback((state: GenuaryClockState) => {
        setLiveDay(state.phase === "live" ? state.day : null);
    }, []);

    // Batch initial client reads in one effect to avoid mount re-render cascades.
    useEffect(() => {
        isDarkRef.current = document.documentElement.classList.contains("dark");
        const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
        setReducedMotion(mq.matches);
        setSeed(randomSeed());

        const onMotion = () => setReducedMotion(mq.matches);
        mq.addEventListener("change", onMotion);
        return () => mq.removeEventListener("change", onMotion);
    }, []);

    // Draw the live canvas or a single crisp still frame when paused or reduced-motion.
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        let width = 0;
        let height = 0;
        let timeSec = 0;
        let lastTs = 0;
        let lastDrawTs = 0;
        let rafId = 0;
        let startTimer = 0;

        const currentPalette = () => (isDarkRef.current ? ART_PALETTE_DARK : ART_PALETTE_LIGHT);

        const paint = () => {
            if (width <= 0 || height <= 0) return;
            drawHeroFrame(ctx, width, height, sketch, currentPalette(), timeSec);
        };

        const resize = () => {
            const rect = canvas.getBoundingClientRect();
            const maxDpr = rect.width < 640 ? 1.5 : 2;
            const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
            width = Math.max(1, Math.round(rect.width));
            height = Math.max(1, Math.round(rect.height));
            const targetW = Math.round(width * dpr);
            const targetH = Math.round(height * dpr);
            if (canvas.width !== targetW || canvas.height !== targetH) {
                canvas.width = targetW;
                canvas.height = targetH;
            }
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            paint();
        };

        resize();
        const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
        ro?.observe(canvas);

        // Follow ThemeToggle live without forcing a React re-render.
        const themeObserver = new MutationObserver(() => {
            const nextDark = document.documentElement.classList.contains("dark");
            if (nextDark !== isDarkRef.current) {
                isDarkRef.current = nextDark;
                paint();
            }
        });
        themeObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["class"],
        });

        const stopLoop = () => {
            if (rafId) {
                window.cancelAnimationFrame(rafId);
                rafId = 0;
            }
            lastTs = 0;
        };

        const frame = (ts: number) => {
            if (!lastTs) {
                lastTs = ts;
                lastDrawTs = ts;
            }
            if (ts - lastDrawTs >= FRAME_INTERVAL_MS) {
                const dt = Math.min(0.08, (ts - lastTs) / 1000);
                lastTs = ts;
                lastDrawTs = ts;
                timeSec += dt;
                paint();
            }
            rafId = window.requestAnimationFrame(frame);
        };

        const syncLoop = () => {
            const active = !reducedMotion && !paused && inViewRef.current && !document.hidden;
            if (active && !rafId) {
                rafId = window.requestAnimationFrame(frame);
            } else if (!active && rafId) {
                stopLoop();
            }
        };

        const container = containerRef.current;
        const io =
            container && typeof IntersectionObserver !== "undefined"
                ? new IntersectionObserver(
                      (entries) => {
                          inViewRef.current = entries[0]?.isIntersecting ?? true;
                          syncLoop();
                      },
                      { threshold: 0.05 },
                  )
                : null;
        if (container && io) io.observe(container);

        const onVisibility = () => syncLoop();
        document.addEventListener("visibilitychange", onVisibility);

        if (!reducedMotion && !paused) {
            // Paint the still frame immediately and begin motion once hydration settles.
            startTimer = window.setTimeout(syncLoop, 180);
        }

        return () => {
            if (startTimer) window.clearTimeout(startTimer);
            stopLoop();
            document.removeEventListener("visibilitychange", onVisibility);
            themeObserver.disconnect();
            io?.disconnect();
            ro?.disconnect();
        };
    }, [sketch, reducedMotion, paused]);

    return (
        <section
            ref={containerRef}
            aria-label={GENUARY.hero.title}
            className="mx-auto max-w-7xl px-4 pt-6 sm:pt-8"
        >
            <div className="relative overflow-hidden rounded-xl border border-border bg-card-background">
                <canvas
                    ref={canvasRef}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 h-full w-full"
                />

                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-r from-card-background via-card-background/90 to-card-background/25 sm:via-card-background/80 sm:to-transparent"
                />

                <div className="relative flex min-h-[430px] flex-col justify-between gap-10 p-6 sm:min-h-[500px] sm:p-10 lg:min-h-[540px] lg:p-14">
                    <div className="max-w-3xl">
                        <p className="inline-flex items-center gap-2 font-mono text-xs font-medium uppercase tracking-widest text-genuary">
                            <span
                                className="h-1.5 w-1.5 rounded-full bg-genuary"
                                aria-hidden="true"
                            />
                            {GENUARY.hero.eyebrow}
                        </p>

                        <h1 className="mt-4 text-[clamp(3.1rem,8.5vw,7.25rem)] font-bold leading-[0.88] tracking-[-0.04em] text-foreground">
                            <span className="block">{GENUARY.hero.displayWord}</span>
                            <span className="block text-genuary">{GENUARY.hero.displayYear}</span>
                        </h1>

                        <p className="mt-3 text-lg font-medium text-foreground sm:text-xl">
                            {GENUARY.hero.subtitle}
                        </p>

                        <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                            {GENUARY.hero.summary}
                        </p>

                        {showCup && (
                            <div className="mt-5">
                                <a
                                    href="#collectors-cup"
                                    className="group inline-flex min-h-[38px] items-center gap-2 rounded-full border border-genuary/30 bg-genuary-soft px-3.5 py-1.5 text-sm font-medium text-genuary-soft-foreground transition-colors hover:border-genuary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                                >
                                    <Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />
                                    <span>
                                        Collectors: win {GENUARY.prizes.cupPool}
                                        <sub>&nbsp;XTZ</sub> in the Collector&apos;s Cup
                                    </span>
                                    <ArrowRight
                                        className="h-3.5 w-3.5 shrink-0 opacity-75 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100"
                                        aria-hidden="true"
                                    />
                                </a>
                            </div>
                        )}

                        <div className="mt-6">
                            <GenuaryCountdown
                                onClockChange={handleClockChange}
                                windowStartIso={windowStartIso}
                                clockOffsetMs={clockOffsetMs}
                            />
                        </div>

                        <div className="mt-7 flex flex-wrap items-center gap-3">
                            {liveDay !== null ? (
                                <Link
                                    href={`/studio/new?genuary=${String(liveDay).padStart(2, "0")}`}
                                    className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-genuary px-5 py-2.5 text-sm font-semibold text-genuary-foreground transition-opacity hover:opacity-90"
                                >
                                    {GENUARY.hero.primaryCtaLive}
                                </Link>
                            ) : (
                                <a
                                    href="#how-to-enter"
                                    className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-genuary px-5 py-2.5 text-sm font-semibold text-genuary-foreground transition-opacity hover:opacity-90"
                                >
                                    {GENUARY.hero.primaryCtaBefore}
                                </a>
                            )}
                            <a
                                href={GENUARY.links.dailyPromptsHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-border bg-background/85 px-5 py-2.5 text-sm font-medium text-foreground backdrop-blur-sm transition-colors hover:bg-accent"
                            >
                                {GENUARY.hero.secondaryCta}
                                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                            </a>
                            <Link
                                href="/tezos"
                                className="inline-flex min-h-[44px] items-center px-2 text-sm font-medium text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
                            >
                                New to Tezos?
                            </Link>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
                        <p className="font-mono text-xs text-muted-foreground">
                            seed <span className="text-foreground">{formatSeedHex(seed)}</span>
                        </p>

                        <div className="flex items-center gap-2">
                            {!reducedMotion && (
                                <button
                                    type="button"
                                    onClick={() => setPaused((v) => !v)}
                                    aria-label={
                                        paused
                                            ? "Play generative sketch"
                                            : "Pause generative sketch"
                                    }
                                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-border bg-background/85 px-3 py-1.5 font-mono text-xs font-medium text-foreground backdrop-blur-sm transition-colors hover:bg-accent"
                                >
                                    {paused ? (
                                        <>
                                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                                            Play
                                        </>
                                    ) : (
                                        <>
                                            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                                            Pause
                                        </>
                                    )}
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setSeed(randomSeed())}
                                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-border bg-background/85 px-3 py-1.5 font-mono text-xs font-medium text-foreground backdrop-blur-sm transition-colors hover:bg-accent"
                            >
                                <Shuffle className="h-3.5 w-3.5 text-genuary" aria-hidden="true" />
                                {GENUARY.hero.newSeedLabel}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}
