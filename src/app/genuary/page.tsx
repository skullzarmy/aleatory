import type { Metadata } from "next";
import Link from "next/link";
import { BRAND } from "@/lib/config";
import { GENUARY } from "@/lib/genuary";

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
        <div className="mx-auto max-w-2xl px-4 py-12">
            <header className="border-l-2 border-alea-600 pl-5">
                <p className="font-mono text-xs tracking-wide text-muted-foreground">
                    {GENUARY.hero.startLabel}
                </p>
                <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                    {GENUARY.hero.title}
                </h1>
                <p className="mt-1 text-base font-medium text-muted-foreground">
                    {GENUARY.hero.subtitle}
                </p>
            </header>

            <p className="mt-8 text-base leading-relaxed text-muted-foreground">
                {GENUARY.hero.summary}
            </p>

            <Section title={GENUARY.howToEnter.heading}>
                <p>{GENUARY.howToEnter.intro}</p>

                <div className="rounded-lg border border-border bg-card-background p-4">
                    <p className="text-xs font-medium text-muted-foreground">
                        {GENUARY.howToEnter.exampleLabel}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                        {GENUARY.howToEnter.exampleTags.map((tag) => (
                            <code
                                key={tag}
                                className="inline-flex items-center rounded bg-alea-100 px-2.5 py-1 font-mono text-xs font-medium text-alea-800 dark:bg-alea-900 dark:text-alea-100"
                            >
                                #{tag}
                            </code>
                        ))}
                    </div>
                    <p className="mt-3 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs leading-relaxed text-foreground">
                        <span className="font-semibold text-warning">Permanent at publish:</span>{" "}
                        {GENUARY.howToEnter.permanenceWarning}
                    </p>
                </div>

                <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
                    {GENUARY.howToEnter.rules.map((rule) => (
                        <li key={rule}>{rule}</li>
                    ))}
                </ul>
            </Section>

            <Section title={GENUARY.theMonth.heading}>
                <p>{GENUARY.theMonth.body}</p>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card-background px-4 py-3 text-xs">
                    <span className="font-mono text-foreground">{GENUARY.hero.startLabel}</span>
                    <span className="rounded bg-muted px-2 py-0.5 font-medium text-muted-foreground">
                        {GENUARY.theMonth.status}
                    </span>
                </div>
            </Section>

            <Section title={GENUARY.prizes.heading}>
                <p>{GENUARY.prizes.summary}</p>
                <ul className="space-y-2.5">
                    {GENUARY.prizes.tiers.map((tier) => (
                        <li
                            key={tier.id}
                            className="rounded-lg border border-border bg-card-background px-4 py-3"
                        >
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <span className="font-medium text-foreground">{tier.label}</span>
                                {GENUARY.prizes.showAmounts && (
                                    <span className="rounded bg-alea-100 px-2 py-0.5 font-mono text-xs font-medium text-alea-800 dark:bg-alea-900 dark:text-alea-100">
                                        {tier.amount}
                                    </span>
                                )}
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                {tier.summary}
                            </p>
                        </li>
                    ))}
                </ul>
                <p>{GENUARY.prizes.payoutNote}</p>
            </Section>

            <Section title={GENUARY.openByDesign.heading}>
                <p>{GENUARY.openByDesign.body}</p>
            </Section>

            <Section title={GENUARY.credits.heading}>
                <ul className="space-y-2">
                    {GENUARY.credits.items.map((credit) => (
                        <li
                            key={credit.name}
                            className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-lg border border-border bg-card-background px-4 py-3"
                        >
                            <div>
                                <span className="font-medium text-foreground">{credit.name}</span>
                                <span className="ml-2 text-xs text-muted-foreground">
                                    {credit.role}
                                </span>
                            </div>
                            <a
                                href={credit.href}
                                target="_blank"
                                rel="noreferrer"
                                className="font-mono text-xs text-foreground underline underline-offset-4 hover:text-alea-700 dark:hover:text-alea-300"
                            >
                                {credit.linkLabel}
                            </a>
                        </li>
                    ))}
                </ul>
            </Section>

            <div className="mt-12 flex flex-wrap gap-3 border-t border-border pt-8">
                <Link
                    href="/studio"
                    className="rounded-md bg-alea-600 px-4 py-2 text-sm font-medium text-white hover:bg-alea-700"
                >
                    Open Studio
                </Link>
                <Link
                    href="/templates"
                    className="rounded-md border border-border px-4 py-2 text-sm hover:bg-accent"
                >
                    Starter kits
                </Link>
                <Link
                    href="/about"
                    className="rounded-md border border-border px-4 py-2 text-sm hover:bg-accent"
                >
                    About {BRAND.name}
                </Link>
            </div>
        </div>
    );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="mt-10">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                {title}
            </h2>
            <div className="mt-3 space-y-3 text-sm leading-relaxed [&>p]:text-muted-foreground">
                {children}
            </div>
        </section>
    );
}
