import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Download } from "lucide-react";
import { BRIDGE_HELP, BRIDGE_LOCAL } from "@/lib/bridge-content";

export const metadata: Metadata = {
    alternates: { canonical: "/bridge/local" },
    title: "Work offline · The Bridge",
    description: BRIDGE_LOCAL.lead,
};

export default function BridgeLocalPage() {
    return (
        <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
            <Link
                href="/bridge"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground coarse-touch-target"
            >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Back to The Bridge</span>
            </Link>

            <header className="mt-4 space-y-2">
                <h1 className="text-3xl font-bold tracking-tight text-foreground">
                    {BRIDGE_LOCAL.title}
                </h1>
                <p className="text-base leading-relaxed text-muted-foreground">
                    {BRIDGE_LOCAL.lead}
                </p>
            </header>

            <p className="mt-6 rounded-lg border border-alea-600/40 bg-alea-100/50 px-4 py-3 text-sm leading-relaxed text-foreground dark:bg-alea-900/30 md:hidden">
                {BRIDGE_LOCAL.compactNotice}
            </p>

            <div className="mt-6">
                <a
                    href={BRIDGE_LOCAL.zipHref}
                    download="aleatory-bridge-sketches.zip"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-alea-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-alea-700 coarse-touch-target"
                >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>Download the starter sketches (.zip)</span>
                </a>
            </div>

            <ol className="mt-8 space-y-4">
                {BRIDGE_LOCAL.steps.map((step, i) => (
                    <li
                        key={step}
                        className="flex items-start gap-3.5 rounded-xl border border-border bg-card-background p-5"
                    >
                        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-alea-600 font-mono text-xs font-bold text-white">
                            {i + 1}
                        </span>
                        <p className="text-sm leading-relaxed text-foreground sm:text-base">
                            {step}
                        </p>
                    </li>
                ))}
            </ol>

            <div className="mt-8 space-y-4 border-t border-border pt-6 text-sm text-muted-foreground">
                <p>
                    {BRIDGE_LOCAL.closingPrefix}{" "}
                    <Link
                        href="/docs"
                        className="font-medium text-foreground underline underline-offset-4 hover:text-alea-600 dark:hover:text-alea-300"
                    >
                        {BRIDGE_LOCAL.closingLink}
                    </Link>
                    .
                </p>

                <p className="text-xs">
                    {BRIDGE_HELP.prompt}{" "}
                    <a
                        href={BRIDGE_HELP.href}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-foreground underline underline-offset-4 hover:text-alea-600 dark:hover:text-alea-300"
                    >
                        {BRIDGE_HELP.linkLabel}
                    </a>
                </p>
            </div>
        </div>
    );
}
