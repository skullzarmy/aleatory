"use client";

import { Dice5 } from "lucide-react";
import { Frame } from "@/components/studio/Frame";
import { seedAt } from "@/lib/draft";
import type { ParamSpec } from "@/lib/params";
import { shortAddress } from "@/lib/utils";

export function shortSeed(seed: string): string {
    return shortAddress(seed, 6, 4);
}

/**
 * Accessible 16-seed grid for Bridge span pages with "Show more" control
 * and responsive columns (4 columns from 360px, 3 columns below 360px).
 */
export function BridgeSeedGrid({
    html,
    baseSeed,
    params,
    deps,
    onPick,
    onShowMore,
}: {
    html: string;
    baseSeed: string;
    params: ParamSpec[];
    deps?: string[];
    onPick: (seed: string) => void;
    onShowMore: () => void;
}) {
    return (
        <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    16 versions
                </h2>
                <button
                    type="button"
                    onClick={onShowMore}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent coarse-touch-target"
                >
                    <Dice5 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Show more</span>
                </button>
            </div>

            <div
                className="grid grid-cols-3 gap-2 min-[360px]:grid-cols-4"
                data-bridge-versions-grid
            >
                {Array.from({ length: 16 }).map((_, i) => {
                    const seed = seedAt(baseSeed, i);
                    const short = shortSeed(seed);
                    return (
                        <button
                            key={seed}
                            type="button"
                            onClick={() => onPick(seed)}
                            aria-label={`Version with seed ${short}, open larger`}
                            className="group relative aspect-square overflow-hidden rounded-md border border-border bg-muted transition-shadow hover:shadow-md coarse-touch-target"
                        >
                            <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0"
                            >
                                <Frame
                                    html={html}
                                    seed={seed}
                                    params={params}
                                    deps={deps}
                                    decorative
                                />
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
