import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { BRAND } from "@/lib/config";
import { GENUARY } from "@/lib/genuary";
import { GenuaryHero } from "@/components/genuary/GenuaryHero";
import { DayGrid } from "@/components/genuary/DayGrid";
import { HowToEnter } from "@/components/genuary/HowToEnter";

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
    return (
        <div className="pb-16 sm:pb-20">
            <GenuaryHero />

            <DayGrid revealedThroughDay={0} activeDay={null} />

            <HowToEnter />

            {/* Prizes */}
            <section
                aria-labelledby="genuary-prizes-heading"
                className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
            >
                <div className="max-w-2xl">
                    <h2
                        id="genuary-prizes-heading"
                        className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                    >
                        {GENUARY.prizes.heading}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
                        {GENUARY.prizes.summary}
                    </p>
                </div>

                <ul className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
                    {GENUARY.prizes.tiers.map((tier, index) => (
                        <li
                            key={tier.id}
                            className="flex flex-col justify-between rounded-xl border border-border bg-card-background p-6"
                        >
                            <div>
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-mono text-xs font-semibold uppercase tracking-wider text-genuary">
                                        {String(index + 1).padStart(2, "0")}
                                    </span>
                                    {GENUARY.prizes.showAmounts && (
                                        <span className="rounded bg-genuary-soft px-2.5 py-0.5 font-mono text-xs font-semibold text-genuary-soft-foreground">
                                            {tier.amount}
                                        </span>
                                    )}
                                </div>
                                <h3 className="mt-3 text-lg font-semibold text-foreground">
                                    {tier.label}
                                </h3>
                                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                                    {tier.summary}
                                </p>
                            </div>
                        </li>
                    ))}
                </ul>

                <p className="mt-4 text-xs text-muted-foreground sm:text-sm">
                    {GENUARY.prizes.payoutNote}
                </p>
            </section>

            {/* Open by design */}
            <section
                aria-labelledby="genuary-open-heading"
                className="mx-auto max-w-7xl px-4 pt-14 sm:pt-16"
            >
                <div className="flex flex-col gap-4 rounded-xl border border-border bg-card-background p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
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
                    <Link
                        href="/about"
                        className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                    >
                        About {BRAND.name}
                    </Link>
                </div>
            </section>

            {/* Credits */}
            <section
                aria-labelledby="genuary-credits-heading"
                className="mx-auto max-w-7xl px-4 pt-12 sm:pt-14"
            >
                <div className="flex flex-col gap-4 border-t border-border pt-8 sm:flex-row sm:items-center sm:justify-between">
                    <h2
                        id="genuary-credits-heading"
                        className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                        {GENUARY.credits.heading}
                    </h2>

                    <ul className="flex flex-wrap items-center gap-x-8 gap-y-3">
                        {GENUARY.credits.items.map((credit) => (
                            <li key={credit.name} className="flex items-baseline gap-2.5 text-sm">
                                <span className="font-semibold text-foreground">{credit.name}</span>
                                <span className="hidden text-xs text-muted-foreground md:inline">
                                    {credit.role}
                                </span>
                                <a
                                    href={credit.href}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-0.5 font-mono text-xs font-medium text-genuary underline underline-offset-4 hover:opacity-80"
                                >
                                    {credit.linkLabel}
                                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                                </a>
                            </li>
                        ))}
                    </ul>
                </div>
            </section>
        </div>
    );
}
