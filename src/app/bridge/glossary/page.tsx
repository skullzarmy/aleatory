import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import {
    BRIDGE_GLOSSARY,
    BRIDGE_GLOSSARY_LEAD,
    BRIDGE_HELP,
    firstStepForGlossaryTerm,
    type GlossaryEntry,
} from "@/lib/bridge-content";

export const metadata: Metadata = {
    alternates: { canonical: "/bridge/glossary" },
    title: "Glossary · The Bridge",
    description: BRIDGE_GLOSSARY_LEAD,
};

function renderDefinition(entry: GlossaryEntry) {
    if (entry.id !== "hex-code") return entry.definition;
    const hex = "#e4572e";
    const idx = entry.definition.indexOf(hex);
    if (idx === -1) return entry.definition;
    return (
        <>
            {entry.definition.slice(0, idx)}
            <span
                aria-hidden="true"
                className="glossary-hex-swatch mr-1 inline-block h-3.5 w-3.5 translate-y-[2px] rounded-[3px] border border-foreground/30 align-baseline"
                style={{ backgroundColor: hex }}
            />
            <code className="font-mono text-[0.9375em]">{hex}</code>
            {entry.definition.slice(idx + hex.length)}
        </>
    );
}

export default function BridgeGlossaryPage() {
    return (
        <div className="mx-auto max-w-[720px] px-4 py-10 sm:py-14">
            <Link
                href="/bridge"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground coarse-touch-target"
            >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Back to The Bridge</span>
            </Link>

            <header className="mt-4 space-y-2">
                <h1 className="text-3xl font-bold tracking-tight text-foreground">Glossary</h1>
                <p className="text-base leading-[1.6] text-muted-foreground">
                    {BRIDGE_GLOSSARY_LEAD}
                </p>
            </header>

            <dl className="mt-8 divide-y divide-border border-y border-border">
                {BRIDGE_GLOSSARY.map((entry) => {
                    const step = firstStepForGlossaryTerm(entry.id);
                    return (
                        <div
                            key={entry.id}
                            id={entry.id}
                            className="glossary-row scroll-mt-24 py-5 md:grid md:grid-cols-[160px_1fr] md:gap-x-6"
                        >
                            <dt
                                className={`text-[16px] font-semibold leading-[1.6] text-foreground ${
                                    entry.id === "alea" ? "font-mono" : ""
                                }`}
                            >
                                {entry.term}
                            </dt>
                            <dd className="mt-1.5 space-y-2 text-[16px] leading-[1.6] text-foreground md:mt-0">
                                <p>{renderDefinition(entry)}</p>
                                <p className="text-sm">
                                    <Link
                                        href={`/bridge/${step}`}
                                        className="font-medium text-alea-700 underline underline-offset-4 hover:text-alea-600 dark:text-alea-300 dark:hover:text-alea-200"
                                    >
                                        Learn it in Step {step}
                                    </Link>
                                </p>
                            </dd>
                        </div>
                    );
                })}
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
