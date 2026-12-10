import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BRIDGE_GLOSSARY, BRIDGE_HELP } from "@/lib/bridge-content";

export const metadata: Metadata = {
    alternates: { canonical: "/bridge/glossary" },
    title: "Glossary · The Bridge",
    description:
        "Plain-language definitions for the ten terms used across The Bridge and Aleatory.",
};

export default function BridgeGlossaryPage() {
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
                <h1 className="text-3xl font-bold tracking-tight text-foreground">Glossary</h1>
                <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
                    The ten words used in The Bridge, in plain language.
                </p>
            </header>

            <dl className="mt-8 divide-y divide-border rounded-xl border border-border bg-card-background">
                {BRIDGE_GLOSSARY.map((entry) => (
                    <div key={entry.id} id={entry.id} className="px-5 py-4 sm:px-6">
                        <dt className="text-base font-semibold text-foreground">{entry.term}</dt>
                        <dd className="mt-1 text-sm leading-relaxed text-muted-foreground">
                            {entry.definition}
                        </dd>
                    </div>
                ))}
            </dl>

            <p className="mt-8 text-xs text-muted-foreground">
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
    );
}
