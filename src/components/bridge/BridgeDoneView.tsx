"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BRIDGE_DONE, BRIDGE_HELP } from "@/lib/bridge-content";
import { loadBridgeProgress } from "@/lib/bridge-progress";

export function BridgeDoneView() {
    const [workspaceDraftId, setWorkspaceDraftId] = useState<string | null>(null);
    const [isJanuary, setIsJanuary] = useState(false);

    useEffect(() => {
        const progress = loadBridgeProgress();
        if (progress.workspaceDraftId) {
            setWorkspaceDraftId(progress.workspaceDraftId);
        }
        setIsJanuary(new Date().getUTCMonth() === 0);
    }, []);

    const primaryHref = workspaceDraftId ? `/studio/${workspaceDraftId}` : "/studio/new";
    const primaryLabel = workspaceDraftId
        ? BRIDGE_DONE.primaryWithDraft
        : BRIDGE_DONE.primaryWithoutDraft;

    return (
        <div className="mx-auto max-w-[720px] px-4 py-10 sm:py-16">
            <main className="space-y-10">
                <header className="space-y-4">
                    <p className="font-mono text-xs font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300">
                        The Bridge
                    </p>
                    <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                        {BRIDGE_DONE.title}
                    </h1>
                    <p className="text-base leading-relaxed text-muted-foreground sm:text-lg">
                        {BRIDGE_DONE.body}
                    </p>

                    <div className="pt-2">
                        <Link
                            href={primaryHref}
                            className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-alea-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-alea-700 coarse-touch-target"
                        >
                            <span>{primaryLabel}</span>
                            <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                    </div>
                </header>

                <section aria-labelledby="bridge-next-heading" className="space-y-4">
                    <h2
                        id="bridge-next-heading"
                        className="text-xs font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300"
                    >
                        Where to go next
                    </h2>

                    <ul className="divide-y divide-border rounded-xl border border-border bg-card-background">
                        {BRIDGE_DONE.nextLinks.map((item) => (
                            <li key={item.href}>
                                <Link
                                    href={item.href}
                                    className="group flex items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-accent/50 coarse-touch-target"
                                >
                                    <div className="min-w-0 space-y-0.5">
                                        <span className="block text-sm font-semibold text-foreground group-hover:text-alea-700 dark:group-hover:text-alea-300">
                                            {item.title}
                                        </span>
                                        <span className="block text-xs leading-relaxed text-muted-foreground sm:text-sm">
                                            {item.description}
                                        </span>
                                    </div>
                                    <ArrowRight
                                        className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                                        aria-hidden="true"
                                    />
                                </Link>
                            </li>
                        ))}
                    </ul>
                </section>

                <div className="space-y-4 border-t border-border pt-6 text-sm leading-relaxed text-muted-foreground">
                    <p>
                        <a
                            href={BRIDGE_HELP.href}
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-foreground underline underline-offset-4 hover:text-alea-600 dark:hover:text-alea-300"
                        >
                            Our Discord
                        </a>{" "}
                        is where artists share what they&apos;re making and help each other. Come
                        say hi.
                    </p>

                    {isJanuary && (
                        <p className="rounded-lg border border-alea-600/40 bg-alea-100/50 px-4 py-3 text-foreground dark:bg-alea-900/30">
                            <Link
                                href="/genuary"
                                className="font-medium underline underline-offset-4 hover:text-alea-700 dark:hover:text-alea-300"
                            >
                                {BRIDGE_DONE.genuaryLine}
                            </Link>
                        </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 text-xs">
                        <Link
                            href="/bridge"
                            className="font-medium text-foreground underline underline-offset-4 hover:text-alea-600 dark:hover:text-alea-300"
                        >
                            Back to The Bridge
                        </Link>
                        <span aria-hidden="true">·</span>
                        <Link
                            href="/bridge/glossary"
                            className="font-medium text-foreground underline underline-offset-4 hover:text-alea-600 dark:hover:text-alea-300"
                        >
                            Glossary
                        </Link>
                    </div>
                </div>
            </main>
        </div>
    );
}
