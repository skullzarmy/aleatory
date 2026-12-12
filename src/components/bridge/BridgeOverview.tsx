"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle, Clock } from "lucide-react";
import {
    BRIDGE_HELP,
    BRIDGE_OVERVIEW,
    BRIDGE_SPANS,
    BRIDGE_TOTAL_SPANS,
} from "@/lib/bridge-content";
import {
    emptyProgress,
    getResumeSpan,
    getSpanStatus,
    loadBridgeProgress,
    type BridgeProgressState,
    type BridgeSpanStatus,
} from "@/lib/bridge-progress";

function statusBadge(status: BridgeSpanStatus) {
    if (status === "Done") {
        return {
            icon: (
                <CheckCircle2
                    className="h-4 w-4 text-emerald-700 dark:text-emerald-400"
                    aria-hidden="true"
                />
            ),
            cls: "border-emerald-700/40 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/40 dark:text-emerald-300",
        };
    }
    if (status === "In progress") {
        return {
            icon: <Clock className="h-4 w-4 text-alea-700 dark:text-alea-300" aria-hidden="true" />,
            cls: "border-alea-600/50 bg-alea-100/60 text-alea-700 dark:bg-alea-900/40 dark:text-alea-300",
        };
    }
    return {
        icon: <Circle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />,
        cls: "border-border bg-muted/40 text-muted-foreground",
    };
}

export function BridgeOverview() {
    const [progress, setProgress] = useState<BridgeProgressState>(emptyProgress);

    useEffect(() => {
        setProgress(loadBridgeProgress());
    }, []);

    const requiredBySpan = useMemo(() => {
        const map: Record<number, readonly string[]> = {};
        for (const span of BRIDGE_SPANS) {
            map[span.number] =
                span.mode === "steps"
                    ? (span.steps ?? []).filter((s) => !s.informational).map((s) => s.id)
                    : span.goal
                      ? [span.goal.id]
                      : [];
        }
        return map;
    }, []);

    const resume = useMemo(
        () => getResumeSpan(progress, requiredBySpan),
        [progress, requiredBySpan],
    );

    const completedCount = useMemo(
        () =>
            BRIDGE_SPANS.filter(
                (s) => getSpanStatus(progress, s.number, requiredBySpan[s.number]) === "Done",
            ).length,
        [progress, requiredBySpan],
    );

    const ctaLabel = resume.started
        ? BRIDGE_OVERVIEW.continueButton(resume.nextStep)
        : BRIDGE_OVERVIEW.startButton;

    return (
        <div className="bg-gradient-to-b from-line-make-tint/55 via-background to-background dark:from-line-make-tint/35">
            <div className="mx-auto max-w-7xl px-4 py-10 sm:py-14">
                <div className="grid grid-cols-1 gap-10 xl:grid-cols-12 xl:items-start">
                    {/* Intro column (top CTA stays at top on every screen size) */}
                    <div className="space-y-6 xl:sticky xl:top-24 xl:col-span-5">
                        <header className="space-y-4">
                            <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                                {BRIDGE_OVERVIEW.title}
                            </h1>
                            <p className="text-base font-medium leading-relaxed text-foreground sm:text-lg">
                                {BRIDGE_OVERVIEW.lead}
                            </p>

                            <div className="pt-1">
                                <Link
                                    href={`/bridge/${resume.nextStep}`}
                                    className="btn-line-primary inline-flex min-h-[44px] items-center gap-2 rounded-md px-5 py-2.5 text-sm font-semibold coarse-touch-target"
                                >
                                    <span>{ctaLabel}</span>
                                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                                </Link>
                            </div>

                            {completedCount > 0 && (
                                <div className="space-y-1.5 pt-1">
                                    <p className="text-xs font-medium text-muted-foreground">
                                        {completedCount} of {BRIDGE_TOTAL_SPANS} steps done
                                    </p>
                                    <div
                                        role="progressbar"
                                        aria-label={`${completedCount} of ${BRIDGE_TOTAL_SPANS} steps done`}
                                        aria-valuemin={0}
                                        aria-valuemax={BRIDGE_TOTAL_SPANS}
                                        aria-valuenow={completedCount}
                                        className="h-2 w-full max-w-xs overflow-hidden rounded-full bg-muted"
                                    >
                                        <div
                                            className="h-full rounded-full bg-alea-600"
                                            style={{
                                                width: `${Math.round(
                                                    (completedCount / BRIDGE_TOTAL_SPANS) * 100,
                                                )}%`,
                                            }}
                                        />
                                    </div>
                                </div>
                            )}
                        </header>

                        <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
                            {BRIDGE_OVERVIEW.body}
                        </p>

                        <section aria-labelledby="bridge-learn-heading" className="space-y-2">
                            <h2
                                id="bridge-learn-heading"
                                className="text-xs font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300"
                            >
                                What you&apos;ll learn
                            </h2>
                            <p className="text-sm leading-relaxed text-foreground">
                                {BRIDGE_OVERVIEW.whatYoullLearn.join(" · ")}.
                            </p>
                        </section>
                    </div>

                    {/* Eight step cards grouped under Part 1 (Understand) and Part 2 (Your workspace) */}
                    <div className="space-y-10 xl:col-span-7">
                        {BRIDGE_OVERVIEW.parts.map((part, partIdx) => {
                            const partSteps: readonly number[] = part.steps;
                            const partSpans = BRIDGE_SPANS.filter((s) =>
                                partSteps.includes(s.number),
                            );
                            const headingId = `bridge-part-${part.id}`;
                            return (
                                <section
                                    key={part.id}
                                    aria-labelledby={headingId}
                                    className="space-y-4"
                                >
                                    <div className="space-y-1">
                                        <p className="text-xs font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300">
                                            Part {partIdx + 1}
                                        </p>
                                        <h2
                                            id={headingId}
                                            className="text-xl font-bold tracking-tight text-foreground"
                                        >
                                            {part.heading}
                                        </h2>
                                        <p className="text-sm leading-relaxed text-muted-foreground">
                                            {part.line}
                                        </p>
                                    </div>

                                    <ol className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                                        {partSpans.map((span) => {
                                            const status = getSpanStatus(
                                                progress,
                                                span.number,
                                                requiredBySpan[span.number],
                                            );
                                            const badge = statusBadge(status);
                                            return (
                                                <li key={span.number}>
                                                    <Link
                                                        href={`/bridge/${span.number}`}
                                                        className="group flex h-full flex-col justify-between gap-4 rounded-xl border border-border bg-card-background p-5 transition-colors hover:border-alea-600 coarse-touch-target"
                                                    >
                                                        <div className="space-y-2">
                                                            <div className="flex items-center justify-between gap-2 text-xs">
                                                                <span className="font-mono font-semibold text-alea-700 dark:text-alea-300">
                                                                    Step {span.number}
                                                                </span>
                                                                <span className="text-muted-foreground">
                                                                    {span.time}
                                                                </span>
                                                            </div>
                                                            <h3 className="text-base font-semibold text-foreground group-hover:text-alea-700 dark:group-hover:text-alea-300">
                                                                {span.title}
                                                            </h3>
                                                            <p className="text-xs leading-relaxed text-muted-foreground">
                                                                {span.youllBeAbleTo}
                                                            </p>
                                                        </div>

                                                        <div className="flex items-center justify-between gap-2">
                                                            <span
                                                                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.cls}`}
                                                            >
                                                                {badge.icon}
                                                                <span>{status}</span>
                                                            </span>
                                                            <ArrowRight
                                                                className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                                                                aria-hidden="true"
                                                            />
                                                        </div>
                                                    </Link>
                                                </li>
                                            );
                                        })}
                                    </ol>
                                </section>
                            );
                        })}

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pt-6 text-sm text-muted-foreground">
                            <p>
                                {BRIDGE_OVERVIEW.discordLead}{" "}
                                <a
                                    href={BRIDGE_HELP.href}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="font-medium text-foreground underline underline-offset-4 hover:text-alea-600 dark:hover:text-alea-300"
                                >
                                    {BRIDGE_OVERVIEW.discordLink}
                                </a>
                                {BRIDGE_OVERVIEW.discordSuffix}
                            </p>
                            <span aria-hidden="true">·</span>
                            <Link
                                href="/bridge/glossary"
                                className="font-medium text-foreground underline underline-offset-4 hover:text-alea-600 dark:hover:text-alea-300"
                            >
                                Glossary
                            </Link>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
