import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { HOME_COPY } from "@/lib/home";

export interface HowItWorksSample {
    readonly codeLines: readonly string[];
    readonly seed: string;
    readonly pieceName: string;
    readonly pieceHref: string;
    readonly pieceCoverUrl?: string;
}

/**
 * Three-panel explainer grounded in one real minted piece of the hero generator:
 * art code -> mint seed -> rendered piece.
 */
export function HomeHowItWorks({ sample }: { sample: HowItWorksSample }) {
    const truncatedSeed = sample.seed.length > 52 ? `${sample.seed.slice(0, 48)}…` : sample.seed;

    return (
        <section
            aria-labelledby="home-how-heading"
            className="mx-auto max-w-7xl border-t border-border/70 px-4 py-12 sm:py-14"
        >
            <h2 id="home-how-heading" className="sr-only">
                {HOME_COPY.howItWorks.heading}
            </h2>

            <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)] lg:items-center lg:gap-4">
                {/* Panel 1: Hero generator's first 10 lines of art code */}
                <figure className="flex h-full min-w-0 flex-col">
                    <div className="relative h-[220px] min-w-0 overflow-hidden rounded-xl border border-border bg-card-background p-4">
                        <pre className="w-full overflow-hidden font-mono text-xs leading-5 text-foreground/90">
                            {sample.codeLines.map((line, i) => (
                                <span key={i} className="block truncate">
                                    {line || " "}
                                </span>
                            ))}
                        </pre>
                        <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-card-background via-card-background/85 to-transparent"
                        />
                    </div>
                    <figcaption className="mt-3 text-sm font-medium text-foreground">
                        {HOME_COPY.howItWorks.steps[0].caption}
                    </figcaption>
                </figure>

                <div
                    aria-hidden="true"
                    className="hidden items-center justify-center pb-8 text-muted-foreground lg:flex"
                >
                    <ArrowRight className="h-5 w-5" />
                </div>

                {/* Panel 2: Piece seed */}
                <figure className="flex h-full min-w-0 flex-col">
                    <div className="flex h-[220px] min-w-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-card-background p-6">
                        <p className="break-all text-center font-mono text-lg font-semibold leading-snug tracking-tight text-foreground sm:text-xl">
                            {truncatedSeed}
                        </p>
                    </div>
                    <figcaption className="mt-3 text-sm font-medium text-foreground">
                        {HOME_COPY.howItWorks.steps[1].caption}
                    </figcaption>
                </figure>

                <div
                    aria-hidden="true"
                    className="hidden items-center justify-center pb-8 text-muted-foreground lg:flex"
                >
                    <ArrowRight className="h-5 w-5" />
                </div>

                {/* Panel 3: Piece cover linking to the piece */}
                <figure className="flex h-full min-w-0 flex-col">
                    <Link
                        href={sample.pieceHref}
                        className="group block h-[220px] min-w-0 overflow-hidden rounded-xl border border-border bg-card-background transition-colors hover:border-foreground/40"
                    >
                        {sample.pieceCoverUrl ? (
                            sample.pieceCoverUrl.startsWith("/") ? (
                                <Image
                                    src={sample.pieceCoverUrl}
                                    alt={sample.pieceName}
                                    width={440}
                                    height={440}
                                    sizes="(max-width: 1023px) 100vw, 33vw"
                                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                                />
                            ) : (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={sample.pieceCoverUrl}
                                    alt={sample.pieceName}
                                    width={440}
                                    height={440}
                                    loading="lazy"
                                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                                />
                            )
                        ) : (
                            <span className="flex h-full items-center justify-center px-4 text-center text-sm font-medium text-muted-foreground">
                                {sample.pieceName}
                            </span>
                        )}
                    </Link>
                    <figcaption className="mt-3 text-sm font-medium text-foreground">
                        {HOME_COPY.howItWorks.steps[2].caption}
                    </figcaption>
                </figure>
            </div>
        </section>
    );
}
