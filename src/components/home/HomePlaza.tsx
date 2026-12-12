import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { GeneratorCard } from "@/components/generator/GeneratorCard";
import type { GeneratorSummary } from "@/lib/generator";
import { HOME_COPY } from "@/lib/home";

/**
 * The plaza: eight most recently published live generators with covers,
 * plus the 24-hour proof-of-life count when 5 or more pieces minted today.
 */
export function HomePlaza({
    generators,
    mintsToday,
}: {
    generators: readonly GeneratorSummary[];
    mintsToday: number;
}) {
    if (generators.length === 0) return null;

    return (
        <section
            aria-labelledby="home-plaza-heading"
            className="mx-auto max-w-7xl border-t border-border/70 px-4 py-12 sm:py-14"
        >
            <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2
                    id="home-plaza-heading"
                    className="text-xl font-bold tracking-tight text-foreground sm:text-2xl"
                >
                    {HOME_COPY.plaza.heading}
                </h2>
                <Link
                    href={HOME_COPY.plaza.browseAll.href}
                    className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-foreground underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground"
                >
                    <span>{HOME_COPY.plaza.browseAll.label}</span>
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </Link>
            </div>

            {/* Compact: horizontal scroll-snap rail (~1.5 cards visible with clear scroll affordance).
                Medium/wide: 4-column responsive grid. */}
            <div className="relative mt-5">
                <ul className="plaza-rail -mx-4 flex gap-3 overflow-x-auto px-4 pb-3 md:mx-0 md:grid md:grid-cols-4 md:gap-4 md:overflow-visible md:px-0 md:pb-0">
                    {generators.map((g) => (
                        <li
                            key={g.address}
                            className="w-[62vw] max-w-[260px] shrink-0 snap-start md:w-auto md:max-w-none"
                        >
                            <GeneratorCard generator={g} priority={false} />
                        </li>
                    ))}

                    <li className="flex w-[48vw] max-w-[200px] shrink-0 snap-start md:hidden">
                        <Link
                            href={HOME_COPY.plaza.browseAll.href}
                            className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-card-background/70 p-4 text-center text-sm font-semibold text-foreground transition-colors hover:border-foreground/40 hover:bg-card-background"
                        >
                            <span>{HOME_COPY.plaza.browseAll.label}</span>
                            <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                    </li>
                </ul>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                {mintsToday >= 5 ? (
                    <p className="text-sm font-medium text-muted-foreground">
                        {mintsToday} pieces minted today.
                    </p>
                ) : (
                    <span />
                )}

                <Link
                    href={HOME_COPY.plaza.browseAll.href}
                    className="hidden items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground md:inline-flex"
                >
                    <span>{HOME_COPY.plaza.browseAll.label}</span>
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </Link>
            </div>
        </section>
    );
}
