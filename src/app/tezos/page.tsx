import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { BRAND } from "@/lib/config";
import { ART_PALETTE_ALEA_CSS, hashSeed, renderGenerativeSvg } from "@/lib/genuary-art";
import { TEZOS_GUIDE } from "@/lib/tezos";
import { TezosOnboarding } from "@/components/tezos/TezosOnboarding";
import { ExploreTezosGrid } from "@/components/tezos/ExploreTezosGrid";

export const metadata: Metadata = {
    alternates: { canonical: TEZOS_GUIDE.route },
    title: TEZOS_GUIDE.meta.title,
    description: TEZOS_GUIDE.meta.description,
    openGraph: {
        type: "website",
        title: TEZOS_GUIDE.meta.title,
        description: TEZOS_GUIDE.meta.description,
        url: `${BRAND.url}${TEZOS_GUIDE.route}`,
    },
};

export default function TezosPage() {
    const heroArt = renderGenerativeSvg(hashSeed("aleatory-new-to-tezos-hero"), {
        size: 360,
        family: 1,
        strokeScale: 1.3,
        palette: ART_PALETTE_ALEA_CSS,
    });

    return (
        <div className="bg-gradient-to-b from-line-collect-tint/55 via-background to-background pb-16 sm:pb-20 dark:from-line-collect-tint/35">
            {/* Hero */}
            <section
                aria-label={TEZOS_GUIDE.meta.title}
                className="mx-auto max-w-7xl px-4 pt-6 sm:pt-8"
            >
                <div className="relative overflow-hidden rounded-xl border border-border bg-card-background p-6 sm:p-10 lg:p-14">
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -right-10 top-1/2 hidden h-[360px] w-[360px] -translate-y-1/2 opacity-45 md:block lg:right-8 lg:opacity-65"
                        // Deterministic static SVG generated from fixed seed.
                        dangerouslySetInnerHTML={{ __html: heroArt }}
                    />

                    <div className="relative max-w-2xl">
                        <p className="inline-flex items-center gap-2 font-mono text-xs font-medium uppercase tracking-widest text-alea-700 dark:text-alea-300">
                            <span
                                className="h-1.5 w-1.5 rounded-full bg-alea-600"
                                aria-hidden="true"
                            />
                            {TEZOS_GUIDE.hero.eyebrow}
                        </p>
                        <h1 className="mt-4 text-[clamp(2.5rem,6vw,4.75rem)] font-bold leading-[0.95] tracking-[-0.03em] text-foreground">
                            {TEZOS_GUIDE.hero.title}
                        </h1>
                        <p className="mt-3 text-xl font-semibold text-alea-700 dark:text-alea-300 sm:text-2xl">
                            {TEZOS_GUIDE.hero.subtitle}
                        </p>
                        <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                            {TEZOS_GUIDE.hero.summary}
                        </p>
                    </div>
                </div>
            </section>

            {/* Pick your path + Steps 1 to 5 */}
            <TezosOnboarding />

            {/* Explore Tezos */}
            <ExploreTezosGrid />

            {/* What you own */}
            <section
                aria-labelledby="tezos-own-heading"
                className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
            >
                <div className="rounded-xl border border-border bg-card-background p-6 sm:p-8">
                    <h2
                        id="tezos-own-heading"
                        className="text-sm font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300"
                    >
                        {TEZOS_GUIDE.ownership.heading}
                    </h2>
                    <div className="mt-4 grid grid-cols-1 gap-4 text-sm leading-relaxed text-foreground sm:text-base md:grid-cols-3">
                        {TEZOS_GUIDE.ownership.sentences.map((sentence) => (
                            <p key={sentence}>{sentence}</p>
                        ))}
                    </div>
                </div>
            </section>

            {/* FAQ */}
            <section
                aria-labelledby="tezos-faq-heading"
                className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
            >
                <h2
                    id="tezos-faq-heading"
                    className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                    {TEZOS_GUIDE.faq.heading}
                </h2>

                <div className="mt-6 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card-background">
                    {TEZOS_GUIDE.faq.items.map((item) => (
                        <details key={item.id} className="group">
                            <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-sm font-medium text-foreground transition-colors hover:bg-accent/40 sm:px-6 sm:text-base [&::-webkit-details-marker]:hidden">
                                <span>{item.question}</span>
                                <ChevronDown
                                    className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180"
                                    aria-hidden="true"
                                />
                            </summary>
                            <div className="px-5 pb-5 pt-1 text-sm leading-relaxed text-muted-foreground sm:px-6">
                                <p>
                                    {item.answer}
                                    {item.link && (
                                        <>
                                            {" "}
                                            <a
                                                href={item.link.href}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="font-medium text-foreground underline decoration-alea-600/60 underline-offset-4 hover:text-alea-700 dark:hover:text-alea-300"
                                            >
                                                {item.link.label}
                                            </a>
                                            .
                                        </>
                                    )}
                                </p>
                            </div>
                        </details>
                    ))}
                </div>
            </section>

            {/* Closing CTA row */}
            <section aria-label="Next steps" className="mx-auto max-w-7xl px-4 pt-14 sm:pt-16">
                <div className="flex flex-wrap items-center gap-3 border-t border-border pt-8">
                    <Link
                        href={TEZOS_GUIDE.closingCtas.studio.href}
                        className="btn-line-primary inline-flex min-h-[44px] items-center justify-center rounded-md px-5 py-2.5 text-sm font-semibold"
                    >
                        {TEZOS_GUIDE.closingCtas.studio.label}
                    </Link>
                    <Link
                        href={TEZOS_GUIDE.closingCtas.browse.href}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-border px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                    >
                        {TEZOS_GUIDE.closingCtas.browse.label}
                    </Link>
                    <a
                        href={TEZOS_GUIDE.closingCtas.tezonia.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-border bg-card-background px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:border-alea-600 hover:text-alea-700 dark:hover:text-alea-300"
                    >
                        {TEZOS_GUIDE.closingCtas.tezonia.label}
                        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </a>
                    <Link
                        href={TEZOS_GUIDE.closingCtas.about.href}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-border px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                    >
                        {TEZOS_GUIDE.closingCtas.about.label}
                    </Link>
                </div>
            </section>
        </div>
    );
}
