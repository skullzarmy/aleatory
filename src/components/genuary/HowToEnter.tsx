"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Copy } from "lucide-react";
import { BRAND } from "@/lib/config";
import { GENUARY, GENUARY_TAG } from "@/lib/genuary";
import { PROFILE_HOME } from "@/lib/identity";

export function HowToEnter({
    dayTag = "day-01",
    month = null,
}: {
    dayTag?: string;
    /** The month entries open in, until they do. */
    month?: string | null;
}) {
    const [copiedKey, setCopiedKey] = useState<string | null>(null);

    async function copyValue(key: string, value: string) {
        try {
            await navigator.clipboard.writeText(value);
            setCopiedKey(key);
            window.setTimeout(() => {
                setCopiedKey((current) => (current === key ? null : current));
            }, 1800);
        } catch {
            // Clipboard unavailable in restricted browser context.
        }
    }

    const tags = [GENUARY_TAG, dayTag] as const;
    const bothValue = `${GENUARY_TAG} ${dayTag}`;

    return (
        <section
            id="how-to-enter"
            aria-labelledby="genuary-enter-heading"
            className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
        >
            <h2
                id="genuary-enter-heading"
                className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
            >
                {GENUARY.howToEnter.heading}
            </h2>

            <ol className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
                <li className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card-background p-6">
                    <div>
                        <span className="font-mono text-2xl font-bold text-genuary">
                            {GENUARY.howToEnter.steps[0].number}
                        </span>
                        <p className="mt-3 text-base font-medium leading-snug text-foreground">
                            Make a generator in{" "}
                            <Link
                                href={`/studio/new?genuary=${dayTag.replace("day-", "")}`}
                                className="underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                            >
                                {BRAND.name} Studio
                            </Link>
                            , or{" "}
                            <Link
                                href="/bridge"
                                className="underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                            >
                                take The Bridge
                            </Link>
                            .
                        </p>
                    </div>
                    <div className="space-y-1 text-xs text-muted-foreground">
                        <p>
                            No wallet yet?{" "}
                            <Link
                                href="/tezos"
                                aria-label="Start here with New to Tezos"
                                className="font-medium text-foreground underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                            >
                                Start here
                            </Link>
                            .
                        </p>
                        <p>
                            <a
                                href={PROFILE_HOME}
                                target="_blank"
                                rel="noreferrer"
                                className="font-medium text-foreground underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                            >
                                Claim your free hack.tez name
                            </a>{" "}
                            to show your Genuary badges on your profile.
                        </p>
                    </div>
                </li>

                <li className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card-background p-6">
                    <div>
                        <span className="font-mono text-2xl font-bold text-genuary">
                            {GENUARY.howToEnter.steps[1].number}
                        </span>
                        <p className="mt-3 text-base font-medium leading-snug text-foreground">
                            {GENUARY.howToEnter.steps[1].title}
                        </p>
                    </div>
                </li>

                <li className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card-background p-6">
                    <div>
                        <span className="font-mono text-2xl font-bold text-genuary">
                            {GENUARY.howToEnter.steps[2].number}
                        </span>
                        <p className="mt-3 text-base font-medium leading-snug text-foreground">
                            {month
                                ? `Publish in ${month}. You're in.`
                                : GENUARY.howToEnter.steps[2].title}
                        </p>
                    </div>
                </li>
            </ol>

            {/* Compact, content-sized two-tag copy block */}
            <div className="mt-6 w-fit max-w-full rounded-xl border border-border bg-card-background p-5 sm:p-6">
                <p className="text-sm font-semibold text-foreground">
                    {GENUARY.howToEnter.exampleLabel}
                </p>

                <div className="mt-3 flex flex-col items-start gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
                    <div className="flex flex-wrap items-center gap-2">
                        {tags.map((tag, index) => {
                            const isCopied = copiedKey === tag;
                            const isOptional = index === 1;
                            return (
                                <button
                                    key={tag}
                                    type="button"
                                    onClick={() => void copyValue(tag, tag)}
                                    className="group inline-flex min-h-[44px] items-center gap-2.5 rounded-lg border border-border bg-muted/60 px-3.5 py-2 text-left transition-colors hover:border-alea-600/60 hover:bg-accent/70 dark:bg-background/70"
                                >
                                    <code className="font-mono text-base font-semibold tracking-tight text-foreground">
                                        {tag}
                                    </code>
                                    {isOptional && (
                                        <span className="text-xs font-normal text-muted-foreground">
                                            (optional)
                                        </span>
                                    )}
                                    <span className="inline-flex shrink-0 items-center gap-1 font-mono text-xs font-medium text-muted-foreground transition-colors group-hover:text-foreground">
                                        {isCopied ? (
                                            <>
                                                <Check
                                                    className="h-3.5 w-3.5 text-success"
                                                    aria-hidden="true"
                                                />
                                                Copied
                                            </>
                                        ) : (
                                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                        )}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    <button
                        type="button"
                        onClick={() => void copyValue("both", bothValue)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 py-2 font-mono text-xs font-semibold text-foreground transition-colors hover:border-genuary hover:bg-accent"
                    >
                        {copiedKey === "both" ? (
                            <>
                                <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                                Copied
                            </>
                        ) : (
                            <>
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                Copy both
                            </>
                        )}
                    </button>
                </div>

                <span className="sr-only" aria-live="polite">
                    {copiedKey ? "Copied to clipboard." : ""}
                </span>

                <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">
                    <strong className="font-medium text-foreground">
                        {GENUARY.howToEnter.tipLabel}:
                    </strong>{" "}
                    {GENUARY.howToEnter.tip}
                </p>

                <p className="mt-3 max-w-xl border-t border-border/60 pt-3 text-xs leading-relaxed text-muted-foreground">
                    {GENUARY.howToEnter.freeEntry}
                </p>
            </div>
        </section>
    );
}
