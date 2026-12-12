"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { Shuffle } from "lucide-react";
import { HOME_COPY, shortSeed } from "@/lib/home-copy";

const HomeHeroLive = dynamic(() => import("./HomeHeroLive").then((m) => m.HomeHeroLive), {
    ssr: false,
});

export interface HeroArtwork {
    readonly address: string;
    readonly title: string;
    readonly artist: string;
    readonly href: string;
    readonly coverUrl?: string;
    readonly code: string;
    readonly initialSeed: string;
    readonly maxDpr?: number;
}

/**
 * Home hero with headline on the left and a live on-chain generator on the right.
 * First paint renders the generator's priority AVIF/WebP cover through `next/image`.
 * Once the page is idle and the hero is in view, it dynamically loads the isolate
 * renderer to crossfade fresh seeds every 6s.
 */
export function HomeHero({ artwork }: { artwork: HeroArtwork }) {
    const stageRef = useRef<HTMLDivElement>(null);
    const [inView, setInView] = useState(true);
    const [idleReady, setIdleReady] = useState(false);
    const [reducedMotion, setReducedMotion] = useState(false);
    const [tabVisible, setTabVisible] = useState(true);
    const [displayedSeed, setDisplayedSeed] = useState(artwork.initialSeed);
    const [seedTrigger, setSeedTrigger] = useState(0);
    const [livePainted, setLivePainted] = useState(false);
    const [coverFailed, setCoverFailed] = useState(false);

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
        const el = stageRef.current;
        if (!el || typeof IntersectionObserver === "undefined") return;
        const obs = new IntersectionObserver(
            (entries) => setInView(entries[0]?.isIntersecting ?? true),
            { threshold: 0.1 },
        );
        obs.observe(el);
        return () => obs.disconnect();
    }, []);

    // Load live isolate bundle only after browser idle so first paint stays minimal.
    useEffect(() => {
        if (!artwork.code) return;
        const win = window as Window & {
            requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
            cancelIdleCallback?: (id: number) => void;
        };
        if (typeof win.requestIdleCallback === "function") {
            const id = win.requestIdleCallback(() => setIdleReady(true), { timeout: 1500 });
            return () => win.cancelIdleCallback?.(id);
        }
        const timer = window.setTimeout(() => setIdleReady(true), 600);
        return () => window.clearTimeout(timer);
    }, [artwork.code]);

    const handleFirstPaint = useCallback(() => setLivePainted(true), []);
    const handleSeedChange = useCallback((seed: string) => setDisplayedSeed(seed), []);

    const mountLive = Boolean(artwork.code) && (idleReady || coverFailed) && inView;
    const short = shortSeed(displayedSeed);
    const accessibleName = `${artwork.title} by ${artwork.artist}, drawn live at seed ${short}`;

    return (
        <section
            aria-labelledby="home-hero-heading"
            className="mx-auto max-w-7xl px-4 pb-5 pt-4 md:pb-6 md:pt-5 xl:pb-5 xl:pt-5"
        >
            <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-2 md:gap-8 xl:grid-cols-12 xl:gap-10">
                {/* Text column: 1/2 on medium, 5/12 on wide */}
                <div className="space-y-2 md:space-y-3 xl:col-span-5">
                    <h1
                        id="home-hero-heading"
                        className="text-[1.75rem] font-bold leading-[1.06] tracking-[-0.03em] text-foreground sm:text-4xl xl:text-[2.85rem]"
                    >
                        {HOME_COPY.hero.headline}
                    </h1>
                    <p className="max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base xl:text-lg">
                        {HOME_COPY.hero.subline}
                    </p>
                </div>

                {/* Live piece column: 72vw square on compact, 1/2 on medium, 7/12 on wide */}
                <div className="flex flex-col items-center md:items-center xl:col-span-7">
                    <figure
                        ref={stageRef}
                        aria-label={accessibleName}
                        className="w-[72vw] max-w-[280px] sm:w-[300px] sm:max-w-[300px] md:w-[310px] md:max-w-[310px] xl:w-[332px] xl:max-w-[332px]"
                    >
                        <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-border bg-card-background shadow-sm">
                            {artwork.coverUrl && !coverFailed && (
                                <Image
                                    src={artwork.coverUrl}
                                    alt={accessibleName}
                                    width={640}
                                    height={640}
                                    sizes="(max-width: 767px) 72vw, (max-width: 1279px) 310px, 332px"
                                    priority
                                    fetchPriority="high"
                                    onError={() => setCoverFailed(true)}
                                    className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-[600ms] ${
                                        livePainted
                                            ? "pointer-events-none opacity-0"
                                            : "opacity-100"
                                    }`}
                                />
                            )}

                            {mountLive && (
                                <HomeHeroLive
                                    code={artwork.code}
                                    initialSeed={artwork.initialSeed}
                                    maxDpr={artwork.maxDpr}
                                    accessibleName={accessibleName}
                                    inView={inView}
                                    tabVisible={tabVisible}
                                    reducedMotion={reducedMotion}
                                    seedTrigger={seedTrigger}
                                    onSeedChange={handleSeedChange}
                                    onFirstPaint={handleFirstPaint}
                                />
                            )}
                        </div>

                        <figcaption className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                            <span className="font-mono text-muted-foreground">seed {short}</span>

                            <div className="flex items-center gap-2">
                                {reducedMotion && artwork.code && (
                                    <button
                                        type="button"
                                        onClick={() => setSeedTrigger((n) => n + 1)}
                                        className="inline-flex min-h-[32px] items-center gap-1 rounded border border-border bg-card-background px-2 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
                                    >
                                        <Shuffle className="h-3 w-3" aria-hidden="true" />
                                        {HOME_COPY.hero.newSeedLabel}
                                    </button>
                                )}
                                <Link
                                    href={artwork.href}
                                    className="truncate text-foreground underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground"
                                >
                                    {artwork.title} by {artwork.artist}
                                </Link>
                            </div>
                        </figcaption>
                    </figure>
                </div>
            </div>
        </section>
    );
}
