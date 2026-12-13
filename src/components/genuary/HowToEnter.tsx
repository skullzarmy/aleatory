"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Copy } from "lucide-react";
import { BRAND } from "@/lib/config";
import { GENUARY } from "@/lib/genuary";

export function HowToEnter() {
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

    const exampleTags = GENUARY.howToEnter.exampleTags;
    const bothValue = exampleTags.join(", ");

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
                                href="/studio"
                                className="underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                            >
                                {BRAND.name} Studio
                            </Link>
                            , or{" "}
                            <Link
                                href="/templates"
                                className="underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                            >
                                start from a template
                            </Link>
                            .
                        </p>
                    </div>
                    <div className="space-y-1 text-xs text-muted-foreground">
                        <p>
                            Never written code?{" "}
                            <Link
                                href="/bridge"
                                aria-label="Start here with The Bridge"
                                className="font-medium text-foreground underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                            >
                                Start here.
                            </Link>
                        </p>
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
                            {GENUARY.howToEnter.steps[2].title}
                        </p>
                    </div>
                </li>
            </ol>

            <div className="mt-6 rounded-xl border border-border bg-card-background p-6 sm:p-8">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm font-medium text-foreground">
                        {GENUARY.howToEnter.exampleLabel}
                    </p>
                    {exampleTags.length > 1 && (
                        <button
                            type="button"
                            onClick={() => void copyValue("both", bothValue)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-border px-3 py-1.5 font-mono text-xs font-medium text-foreground transition-colors hover:bg-accent"
                        >
                            {copiedKey === "both" ? (
                                <>
                                    <Check
                                        className="h-3.5 w-3.5 text-success"
                                        aria-hidden="true"
                                    />
                                    Copied both
                                </>
                            ) : (
                                <>
                                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                    Copy both
                                </>
                            )}
                        </button>
                    )}
                </div>

                <div
                    className={`mt-4 grid grid-cols-1 gap-3 ${
                        exampleTags.length > 1 ? "sm:grid-cols-2" : "sm:max-w-sm"
                    }`}
                >
                    {exampleTags.map((tag) => {
                        const isCopied = copiedKey === tag;
                        return (
                            <button
                                key={tag}
                                type="button"
                                onClick={() => void copyValue(tag, tag)}
                                className="group flex min-h-[64px] items-center justify-between gap-4 rounded-lg border border-border bg-muted/60 px-5 py-3 text-left transition-colors hover:border-alea-600/60 hover:bg-accent/70 dark:bg-background/70"
                            >
                                <code className="font-mono text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                                    <span className="text-muted-foreground">#</span>
                                    {tag}
                                </code>
                                <span className="inline-flex shrink-0 items-center gap-1.5 rounded border border-border bg-background/80 px-2.5 py-1 font-mono text-xs font-medium text-muted-foreground transition-colors group-hover:text-foreground">
                                    {isCopied ? (
                                        <>
                                            <Check
                                                className="h-3.5 w-3.5 text-success"
                                                aria-hidden="true"
                                            />
                                            Copied
                                        </>
                                    ) : (
                                        <>
                                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                            Copy
                                        </>
                                    )}
                                </span>
                            </button>
                        );
                    })}
                </div>

                <span className="sr-only" aria-live="polite">
                    {copiedKey ? "Copied to clipboard." : ""}
                </span>

                <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                    <strong className="font-medium text-foreground">
                        {GENUARY.howToEnter.tipLabel}:
                    </strong>{" "}
                    {GENUARY.howToEnter.tip}
                </p>

                <p className="mt-3 border-t border-border/60 pt-3 text-xs leading-relaxed text-muted-foreground">
                    {GENUARY.howToEnter.freeEntry}
                </p>
            </div>
        </section>
    );
}
