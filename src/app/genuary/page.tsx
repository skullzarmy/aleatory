import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { BRAND } from "@/lib/config";
import { GENUARY, formatTotalPoolLine } from "@/lib/genuary";
import { GenuaryHero } from "@/components/genuary/GenuaryHero";
import { HowToEnter } from "@/components/genuary/HowToEnter";
import { DayGrid } from "@/components/genuary/DayGrid";
import { GenuaryFaq } from "@/components/genuary/GenuaryFaq";

export const metadata: Metadata = {
    alternates: { canonical: GENUARY.route },
    title: GENUARY.meta.title,
    description: GENUARY.meta.description,
    openGraph: {
        type: "website",
        title: GENUARY.hero.title,
        description: GENUARY.meta.description,
        url: `${BRAND.url}${GENUARY.route}`,
    },
    twitter: {
        card: "summary_large_image",
        title: GENUARY.hero.title,
        description: GENUARY.meta.description,
    },
};

export default function GenuaryPage() {
    const totalPoolLine = formatTotalPoolLine();

    return (
        <div className="pb-16 sm:pb-20">
            {/* 1. What is this? */}
            <GenuaryHero />

            {/* 2. Can I do this? */}
            <section
                aria-labelledby="genuary-who-heading"
                className="mx-auto max-w-7xl px-4 pt-12 sm:pt-14"
            >
                <h2
                    id="genuary-who-heading"
                    className="text-xs font-semibold uppercase tracking-wider text-genuary"
                >
                    {GENUARY.whoItsFor.heading}
                </h2>
                <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {GENUARY.whoItsFor.items.map((item) => (
                        <li
                            key={item.text}
                            className="border-l-2 border-genuary/70 pl-4 text-sm leading-relaxed text-foreground sm:text-base"
                        >
                            {item.text}
                            {"link" in item && item.link && (
                                <>
                                    {" "}
                                    <Link
                                        href={item.link.href}
                                        className="font-medium underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                                    >
                                        {item.link.label}
                                    </Link>
                                </>
                            )}
                        </li>
                    ))}
                </ul>
            </section>

            {/* 3. What do I get? */}
            <section
                aria-labelledby="genuary-prizes-heading"
                className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
            >
                <div className="max-w-2xl">
                    <h2
                        id="genuary-prizes-heading"
                        className="text-xs font-semibold uppercase tracking-wider text-genuary"
                    >
                        {GENUARY.prizes.heading}
                    </h2>
                    {totalPoolLine && (
                        <p className="mt-2 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                            {totalPoolLine}
                        </p>
                    )}
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
                        {GENUARY.prizes.summary}{" "}
                        <a
                            href={GENUARY.links.artOnTezos.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-foreground underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                        >
                            {GENUARY.links.artOnTezos.name} ({GENUARY.links.artOnTezos.handle})
                        </a>
                        .
                    </p>
                </div>

                <ul className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
                    {GENUARY.prizes.tiers.map((tier) => (
                        <li
                            key={tier.id}
                            className="flex flex-col justify-between rounded-xl border border-border bg-card-background p-6"
                        >
                            <div>
                                <h3 className="text-sm font-semibold uppercase tracking-wider text-genuary">
                                    {tier.label}
                                </h3>
                                {GENUARY.prizes.showAmounts && (
                                    <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                                        {tier.amount}
                                    </p>
                                )}
                                <p className="mt-3 text-sm leading-relaxed text-foreground sm:text-base">
                                    {tier.summary}
                                </p>
                            </div>
                        </li>
                    ))}
                </ul>

                <p className="mt-5 text-sm font-medium text-foreground sm:text-base">
                    {GENUARY.prizes.closer}
                </p>
            </section>

            {/* 4. How do I start? */}
            <HowToEnter />

            {/* 5. What's the prompt? */}
            <DayGrid revealedThroughDay={0} activeDay={null} />

            {/* 6. What will it cost me? Do I need anything? */}
            <GenuaryFaq />

            {/* 7. Can I trust the results? */}
            <section
                aria-labelledby="genuary-open-heading"
                className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
            >
                <div className="flex flex-col gap-5 rounded-xl border border-border bg-card-background p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
                    <div className="max-w-2xl">
                        <h2
                            id="genuary-open-heading"
                            className="text-sm font-semibold uppercase tracking-wider text-genuary"
                        >
                            {GENUARY.openByDesign.heading}
                        </h2>
                        <p className="mt-2 text-sm leading-relaxed text-foreground sm:text-base">
                            {GENUARY.openByDesign.body}
                        </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2.5">
                        <a
                            href={GENUARY.links.tagSpec}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                        >
                            {GENUARY.openByDesign.tagSpecLabel}
                            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                        </a>
                        <a
                            href={GENUARY.links.drawSpec}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                        >
                            {GENUARY.openByDesign.drawMethodLabel}
                            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                        </a>
                    </div>
                </div>
            </section>

            {/* 8. Who's behind it? How do I follow? */}
            <section
                aria-labelledby="genuary-credits-heading"
                className="mx-auto max-w-7xl px-4 pt-12 sm:pt-14"
            >
                <div className="flex flex-col gap-6 border-t border-border pt-8 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
                        <h2
                            id="genuary-credits-heading"
                            className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                        >
                            {GENUARY.credits.heading}
                        </h2>
                        <ul className="flex flex-wrap items-baseline gap-x-6 gap-y-2 text-sm">
                            {GENUARY.credits.items.map((credit) => (
                                <li key={credit.name} className="inline-flex items-baseline gap-2">
                                    <span className="font-semibold text-foreground">
                                        {credit.name}
                                    </span>
                                    {credit.external ? (
                                        <a
                                            href={credit.href}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-0.5 font-mono text-xs font-medium text-genuary underline underline-offset-4 hover:opacity-80"
                                        >
                                            {credit.linkLabel}
                                            <ArrowUpRight
                                                className="h-3.5 w-3.5"
                                                aria-hidden="true"
                                            />
                                        </a>
                                    ) : (
                                        <Link
                                            href={credit.href}
                                            className="font-mono text-xs font-medium text-genuary underline underline-offset-4 hover:opacity-80"
                                        >
                                            {credit.linkLabel}
                                        </Link>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </div>

                    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
                        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            {GENUARY.credits.followHeading}
                        </span>
                        <ul className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                            {GENUARY.follow.map((item) => (
                                <li key={item.label}>
                                    <a
                                        href={item.href}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-0.5 text-xs font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                                    >
                                        {item.label}
                                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                                    </a>
                                </li>
                            ))}
                        </ul>
                    </div>
                </div>
            </section>
        </div>
    );
}
