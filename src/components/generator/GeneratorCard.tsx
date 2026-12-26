import { memo } from "react";
import Image from "next/image";
import Link from "next/link";
import { AutoList } from "@/components/feed/AutoGrid";
import { CreatorNames } from "@/components/account/CreatorNames";
import { GenuaryCardBadge } from "@/components/genuary/GenuaryEntryBadge";
import { TimeAgo } from "@/components/TimeAgo";
import { formatTez, shortAddress } from "@/lib/utils";
import type { GeneratorSummary } from "@/lib/generator";

export function isOptimizableLocalSrc(src: string): boolean {
    return src.startsWith("/api/img/") || src.startsWith("/home/") || src.startsWith("/bridge/");
}

export const GeneratorCard = memo(function GeneratorCard({
    generator: c,
    priority = false,
    onCoverError,
    showGenuaryBadge = true,
}: {
    generator: GeneratorSummary;
    priority?: boolean;
    onCoverError?: (address: string) => void;
    /** Off on the Genuary page, where each card already sits under its day. */
    showGenuaryBadge?: boolean;
}) {
    const soldOut = c.editionSize > 0 && c.minted >= c.editionSize;

    return (
        <Link
            href={`/generator/${c.address}`}
            className="group block overflow-hidden rounded-lg border border-border transition-colors hover:border-foreground/30"
        >
            <div className="relative aspect-square overflow-hidden bg-muted">
                {soldOut && (
                    <span className="absolute right-2 top-2 z-10 rounded-md bg-background/90 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide backdrop-blur">
                        Sold out
                    </span>
                )}
                {!soldOut && c.paused && (
                    <span className="absolute right-2 top-2 z-10 rounded-md bg-background/90 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide backdrop-blur">
                        Paused
                    </span>
                )}
                {showGenuaryBadge && <GenuaryCardBadge generator={c.address} />}
                {c.priceMutez !== undefined && (
                    <span className="absolute bottom-2 right-2 z-10 rounded-md bg-background/90 px-2 py-0.5 text-xs font-semibold tabular-nums shadow-sm backdrop-blur">
                        <span className="sr-only">Mint price: </span>
                        {formatTez(c.priceMutez)} ꜩ
                    </span>
                )}
                {c.coverUrl ? (
                    isOptimizableLocalSrc(c.coverUrl) ? (
                        <Image
                            src={c.coverUrl}
                            alt=""
                            fill
                            sizes="(max-width: 639px) 50vw, (max-width: 1023px) 33vw, 25vw"
                            priority={priority}
                            fetchPriority={priority ? "high" : "auto"}
                            onError={onCoverError ? () => onCoverError(c.address) : undefined}
                            className="object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                        />
                    ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                            src={c.coverUrl}
                            alt=""
                            loading={priority ? "eager" : "lazy"}
                            fetchPriority={priority ? "high" : "auto"}
                            onError={onCoverError ? () => onCoverError(c.address) : undefined}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                        />
                    )
                ) : (
                    <span className="flex h-full items-center justify-center px-3 text-center text-xs text-muted-foreground">
                        {c.minted === 0 ? "Nothing minted yet" : "First image on its way"}
                    </span>
                )}
            </div>

            <div className="p-3">
                <p className="truncate text-sm font-medium">{c.name || shortAddress(c.address)}</p>
                {c.artists && c.artists.length > 0 && (
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        <CreatorNames creators={c.artists} />
                    </p>
                )}
                <p className="mt-0.5 flex items-baseline justify-between gap-x-2 text-xs text-muted-foreground max-[359px]:flex-wrap">
                    <span className="truncate">
                        {c.editionSize === 0
                            ? `${c.minted} minted, open edition`
                            : soldOut
                              ? `${c.editionSize} minted`
                              : `${c.editionSize - c.minted} of ${c.editionSize} remaining`}
                    </span>
                    {c.firstActivity ? (
                        <span className="shrink-0">
                            <TimeAgo iso={c.firstActivity} prefix="created" short />
                        </span>
                    ) : (
                        <span className="shrink-0" />
                    )}
                </p>
            </div>
        </Link>
    );
});

// Grid layout matches FeedGrid, so the two tabs line up.
export const GeneratorGrid = memo(function GeneratorGrid({
    generators,
    onCoverError,
}: {
    generators: GeneratorSummary[];
    onCoverError?: (address: string) => void;
}) {
    return (
        <AutoList className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {generators.map((c, i) => (
                <li key={c.address}>
                    <GeneratorCard generator={c} priority={i < 4} onCoverError={onCoverError} />
                </li>
            ))}
        </AutoList>
    );
});
