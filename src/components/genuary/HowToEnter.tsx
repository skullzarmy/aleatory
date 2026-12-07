"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Copy } from "lucide-react";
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

    const bothValue = GENUARY.howToEnter.exampleTags.join(", ");

    return (
        <section
            id="how-to-enter"
            aria-labelledby="genuary-enter-heading"
            className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
        >
            <div className="max-w-2xl">
                <h2
                    id="genuary-enter-heading"
                    className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                    {GENUARY.howToEnter.heading}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
                    {GENUARY.howToEnter.intro}
                </p>
            </div>

            {/* Three numbered steps */}
            <ol className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
                {GENUARY.howToEnter.steps.map((step) => (
                    <li
                        key={step.number}
                        className="flex flex-col rounded-xl border border-border bg-card-background p-6"
                    >
                        <span className="font-mono text-2xl font-bold text-genuary">
                            {step.number}
                        </span>
                        <h3 className="mt-3 text-base font-semibold text-foreground">
                            {step.title}
                        </h3>
                        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                            {step.body}
                        </p>
                    </li>
                ))}
            </ol>

            {/* Large one-click copyable tags + permanent warning */}
            <div className="mt-6 rounded-xl border border-border bg-card-background p-6 sm:p-8">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm font-medium text-foreground">
                        {GENUARY.howToEnter.exampleLabel}
                    </p>
                    <button
                        type="button"
                        onClick={() => void copyValue("both", bothValue)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-border px-3 py-1.5 font-mono text-xs font-medium text-foreground transition-colors hover:bg-accent"
                    >
                        {copiedKey === "both" ? (
                            <>
                                <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                                Copied both
                            </>
                        ) : (
                            <>
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                Copy both
                            </>
                        )}
                    </button>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {GENUARY.howToEnter.exampleTags.map((tag) => {
                        const isCopied = copiedKey === tag;
                        return (
                            <button
                                key={tag}
                                type="button"
                                onClick={() => void copyValue(tag, tag)}
                                className="group flex min-h-[64px] items-center justify-between gap-4 rounded-lg border-2 border-genuary/40 bg-genuary-soft px-5 py-3 text-left transition-colors hover:border-genuary"
                            >
                                <code className="font-mono text-xl font-bold tracking-tight text-genuary-soft-foreground sm:text-2xl">
                                    #{tag}
                                </code>
                                <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs font-medium text-genuary-soft-foreground">
                                    {isCopied ? (
                                        <>
                                            <Check className="h-4 w-4" aria-hidden="true" />
                                            Copied
                                        </>
                                    ) : (
                                        <>
                                            <Copy className="h-4 w-4" aria-hidden="true" />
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

                <div className="mt-5 flex items-start gap-3 rounded-lg border border-warning/50 bg-warning/10 px-4 py-3.5">
                    <AlertTriangle
                        className="mt-0.5 h-5 w-5 shrink-0 text-warning"
                        aria-hidden="true"
                    />
                    <p className="text-sm leading-relaxed text-foreground">
                        <strong className="font-semibold text-warning">
                            {GENUARY.howToEnter.permanenceTitle}:
                        </strong>{" "}
                        {GENUARY.howToEnter.permanenceWarning}
                    </p>
                </div>

                <div className="mt-6 flex flex-col gap-4 border-t border-border/70 pt-5 lg:flex-row lg:items-center lg:justify-between">
                    <ul className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-xs text-muted-foreground sm:grid-cols-2">
                        {GENUARY.howToEnter.rules.map((rule) => (
                            <li key={rule} className="flex items-start gap-2">
                                <span
                                    className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-genuary"
                                    aria-hidden="true"
                                />
                                <span>{rule}</span>
                            </li>
                        ))}
                    </ul>
                    <div className="flex shrink-0 flex-wrap gap-2.5">
                        <Link
                            href="/studio"
                            className="inline-flex min-h-[40px] items-center justify-center rounded-md bg-genuary px-4 py-2 text-sm font-semibold text-genuary-foreground transition-opacity hover:opacity-90"
                        >
                            Open Studio
                        </Link>
                        <Link
                            href="/templates"
                            className="inline-flex min-h-[40px] items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                        >
                            Starter kits
                        </Link>
                    </div>
                </div>
            </div>
        </section>
    );
}
