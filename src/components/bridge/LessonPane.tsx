"use client";

import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import {
    ArrowRight,
    Check,
    ChevronDown,
    Circle,
    Copy,
    ExternalLink,
    RotateCcw,
} from "lucide-react";
import {
    BRIDGE_CONTEXT,
    BRIDGE_GLOSSARY_MAP,
    BRIDGE_HELP,
    BRIDGE_TOTAL_SPANS,
    type BridgeCodeNote,
    type BridgeSpanContent,
    type GlossaryTermId,
} from "@/lib/bridge-content";
import { GlossaryTerm } from "./GlossaryTerm";

/**
 * Replaces the first occurrence of each span glossary term with an inline
 * accessible popover button, preserving the exact prose verbatim.
 */
function renderWithGlossary(
    text: string,
    termIds: readonly GlossaryTermId[],
    used: Set<GlossaryTermId>,
): ReactNode {
    if (termIds.length === 0) return text;

    const patterns: { pattern: string; id: GlossaryTermId }[] = [];
    for (const id of termIds) {
        if (used.has(id)) continue;
        const entry = BRIDGE_GLOSSARY_MAP[id];
        for (const p of entry.matchPatterns) {
            patterns.push({ pattern: p, id });
        }
    }
    patterns.sort((a, b) => b.pattern.length - a.pattern.length);
    if (patterns.length === 0) return text;

    const re = new RegExp(
        `\\b(${patterns.map((p) => p.pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`,
        "gi",
    );

    const nodes: ReactNode[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null = re.exec(text);
    while (match !== null) {
        const matchedText = match[0];
        const lower = matchedText.toLowerCase();
        const found = patterns.find((p) => p.pattern.toLowerCase() === lower);
        if (found && !used.has(found.id)) {
            used.add(found.id);
            if (match.index > lastIndex) {
                nodes.push(text.slice(lastIndex, match.index));
            }
            nodes.push(
                <GlossaryTerm
                    key={`${found.id}-${match.index}`}
                    termId={found.id}
                    label={matchedText}
                />,
            );
            lastIndex = match.index + matchedText.length;
        }
        match = re.exec(text);
    }
    if (lastIndex < text.length) {
        nodes.push(text.slice(lastIndex));
    }
    return nodes.length > 0 ? nodes : text;
}

/**
 * Full 8-part lesson column shared across wide, medium, and compact layouts.
 */
export function LessonPane({
    span,
    ticks,
    skipped,
    quizAnswer,
    onQuizAnswer,
    onSkipAhead,
    onReset,
    onCopyContext,
    copiedContext,
    onAddReady,
    onOpenTezos,
    onSkipTezos,
    onOpenStudio,
    onSelectCodeNote,
    activeCodeNote,
    nextHref,
}: {
    span: BridgeSpanContent;
    ticks: Record<string, boolean>;
    skipped: boolean;
    quizAnswer: string | null;
    onQuizAnswer: (optionId: string, feedback: string) => void;
    onSkipAhead: () => void;
    onReset: () => void;
    onCopyContext: () => void;
    copiedContext: boolean;
    onAddReady?: () => void;
    onOpenTezos?: () => void;
    onSkipTezos?: () => void;
    onOpenStudio?: () => void;
    onSelectCodeNote?: (note: BridgeCodeNote) => void;
    activeCodeNote?: string | null;
    nextHref: string | null;
}) {
    const [hintsOpen, setHintsOpen] = useState(false);
    const quizFeedbackId = useId();

    const requiredIds =
        span.mode === "steps"
            ? (span.steps ?? []).filter((s) => !s.informational).map((s) => s.id)
            : span.goal
              ? [span.goal.id]
              : [];
    const allRequiredDone = requiredIds.length > 0 && requiredIds.every((id) => Boolean(ticks[id]));
    const canAdvance = allRequiredDone || skipped;
    const pct = Math.round((span.number / BRIDGE_TOTAL_SPANS) * 100);

    const selectedOption =
        span.quiz && quizAnswer
            ? (span.quiz.options.find((o) => o.id === quizAnswer) ?? null)
            : null;
    const usedGlossary = new Set<GlossaryTermId>();

    return (
        <div className="space-y-6 p-4 sm:p-5">
            {/* 1. Header */}
            <header className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                    <span>
                        Step {span.number} of {BRIDGE_TOTAL_SPANS}
                    </span>
                    <span>{span.time}</span>
                </div>

                <h1 className="text-xl font-bold tracking-tight text-foreground">{span.title}</h1>

                <div
                    role="progressbar"
                    aria-label={`Step ${span.number} of ${BRIDGE_TOTAL_SPANS}`}
                    aria-valuemin={1}
                    aria-valuemax={BRIDGE_TOTAL_SPANS}
                    aria-valuenow={span.number}
                    className="h-2 w-full overflow-hidden rounded-full bg-muted"
                >
                    <div
                        className="h-full rounded-full bg-alea-600 transition-[width] duration-200"
                        style={{ width: `${pct}%` }}
                    />
                </div>

                {!canAdvance && (
                    <div className="pt-1">
                        <button
                            type="button"
                            onClick={onSkipAhead}
                            className="text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground coarse-touch-target"
                        >
                            Already know this? Skip ahead
                        </button>
                    </div>
                )}
            </header>

            {/* 2. You'll be able to */}
            <section aria-labelledby={`able-${span.number}`}>
                <h2
                    id={`able-${span.number}`}
                    className="text-xs font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300"
                >
                    You&apos;ll be able to:
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-foreground">{span.youllBeAbleTo}</p>
            </section>

            {/* 3. Where you're headed */}
            <section aria-labelledby={`headed-${span.number}`}>
                <h2
                    id={`headed-${span.number}`}
                    className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                >
                    Where you&apos;re headed
                </h2>
                <div className="mt-2 overflow-hidden rounded-lg border border-border bg-card-background">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src={span.referenceImage}
                        alt={span.whereYoureHeadedAlt}
                        width={600}
                        height={600}
                        className="aspect-square w-full object-cover"
                    />
                </div>
            </section>

            {/* 4. Intro */}
            <section aria-label="Lesson introduction">
                <p className="text-sm leading-relaxed text-foreground">
                    {renderWithGlossary(span.intro, span.glossaryTerms, usedGlossary)}
                </p>
            </section>

            {/* 4b. Inside the code (steps 1 to 7) */}
            {span.insideTheCode && (
                <section aria-labelledby={`inside-code-${span.number}`} className="space-y-2.5">
                    <div>
                        <h2
                            id={`inside-code-${span.number}`}
                            className="text-xs font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300"
                        >
                            Inside the code
                        </h2>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                            {span.insideTheCode.lead}
                        </p>
                    </div>
                    <ul className="space-y-2">
                        {span.insideTheCode.items.map((item) => {
                            const active = activeCodeNote === item.code;
                            return (
                                <li key={item.code}>
                                    <button
                                        type="button"
                                        aria-pressed={active}
                                        data-bridge-code-note={item.code}
                                        onClick={() => onSelectCodeNote?.(item)}
                                        className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors coarse-touch-target ${
                                            active
                                                ? "border-alea-600 bg-alea-600/10"
                                                : "border-border bg-card-background hover:bg-accent/50"
                                        }`}
                                    >
                                        <code className="block break-words font-mono text-xs font-semibold text-foreground">
                                            {item.code}
                                        </code>
                                        <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                                            {item.explanation}
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </section>
            )}

            {/* 5. Try this / Goal */}
            <section aria-labelledby={`try-${span.number}`} className="space-y-3">
                <h2
                    id={`try-${span.number}`}
                    className="text-xs font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300"
                >
                    {span.mode === "steps" ? "Try this" : "Goal"}
                </h2>

                {span.mode === "steps" && span.steps && (
                    <ol className="space-y-2.5">
                        {span.steps.map((step, i) => {
                            const done = Boolean(ticks[step.id]);
                            return (
                                <li
                                    key={step.id}
                                    className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm leading-relaxed ${
                                        done
                                            ? "border-success/60 bg-success/10 text-foreground"
                                            : "border-border bg-card-background text-foreground"
                                    }`}
                                >
                                    {step.informational ? (
                                        <span
                                            aria-hidden="true"
                                            className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-border font-mono text-xs text-muted-foreground"
                                        >
                                            {i + 1}
                                        </span>
                                    ) : (
                                        <span
                                            aria-hidden="true"
                                            className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                                                done
                                                    ? "border-success bg-success text-success-foreground"
                                                    : "border-border text-muted-foreground"
                                            }`}
                                        >
                                            {done ? (
                                                <Check className="h-3.5 w-3.5" />
                                            ) : (
                                                <Circle className="h-2.5 w-2.5" />
                                            )}
                                        </span>
                                    )}
                                    <div className="min-w-0 flex-1">
                                        {!step.informational && (
                                            <span className="sr-only">
                                                {done ? "Done: " : "Not done: "}
                                            </span>
                                        )}
                                        <span>
                                            {renderWithGlossary(
                                                step.text,
                                                span.glossaryTerms,
                                                usedGlossary,
                                            )}
                                        </span>

                                        {step.id === "s8-tezos" && (
                                            <div className="mt-2 flex flex-wrap items-center gap-2">
                                                <Link
                                                    href="/tezos"
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    onClick={() => onOpenTezos?.()}
                                                    className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent coarse-touch-target"
                                                >
                                                    New to Tezos
                                                    <ExternalLink
                                                        className="h-3 w-3"
                                                        aria-hidden="true"
                                                    />
                                                </Link>
                                                {!done && (
                                                    <button
                                                        type="button"
                                                        onClick={() => onSkipTezos?.()}
                                                        className="text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground coarse-touch-target"
                                                    >
                                                        I already have a wallet
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ol>
                )}

                {span.mode === "goal" && span.goal && (
                    <div className="space-y-3">
                        <div
                            className={`flex items-start gap-2.5 rounded-lg border px-3 py-3 text-sm leading-relaxed ${
                                ticks[span.goal.id]
                                    ? "border-success/60 bg-success/10 text-foreground"
                                    : "border-border bg-card-background text-foreground"
                            }`}
                        >
                            <span
                                aria-hidden="true"
                                className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                                    ticks[span.goal.id]
                                        ? "border-success bg-success text-success-foreground"
                                        : "border-border text-muted-foreground"
                                }`}
                            >
                                {ticks[span.goal.id] ? (
                                    <Check className="h-3.5 w-3.5" />
                                ) : (
                                    <Circle className="h-2.5 w-2.5" />
                                )}
                            </span>
                            <div>
                                <span className="sr-only">
                                    {ticks[span.goal.id] ? "Done: " : "Not done: "}
                                </span>
                                <span className="font-medium">{span.goal.text}</span>
                            </div>
                        </div>

                        <div>
                            <button
                                type="button"
                                aria-expanded={hintsOpen}
                                onClick={() => setHintsOpen((o) => !o)}
                                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent coarse-touch-target"
                            >
                                <span>{hintsOpen ? "Hide hints" : "Need a hint?"}</span>
                                <ChevronDown
                                    className={`h-3.5 w-3.5 transition-transform ${
                                        hintsOpen ? "rotate-180" : ""
                                    }`}
                                    aria-hidden="true"
                                />
                            </button>

                            {hintsOpen && (
                                <ul className="mt-2 space-y-2 rounded-lg border border-border bg-muted/40 p-3 text-xs leading-relaxed text-foreground">
                                    {span.goal.hints.map((hint) => (
                                        <li key={hint}>
                                            {renderWithGlossary(
                                                hint,
                                                span.glossaryTerms,
                                                usedGlossary,
                                            )}
                                        </li>
                                    ))}
                                    {span.number === 7 && onAddReady && (
                                        <li className="pt-1">
                                            <button
                                                type="button"
                                                onClick={onAddReady}
                                                className="inline-flex items-center gap-1.5 rounded-md bg-alea-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-alea-700 coarse-touch-target"
                                            >
                                                Add it for me
                                            </button>
                                        </li>
                                    )}
                                </ul>
                            )}
                        </div>
                    </div>
                )}
            </section>

            {/* 6. Quick check */}
            {span.quiz && (
                <section aria-labelledby={`quiz-${span.number}`}>
                    <h2
                        id={`quiz-${span.number}`}
                        className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                        Quick check
                    </h2>
                    <fieldset className="mt-2 space-y-2 rounded-lg border border-border bg-card-background p-3.5">
                        <legend className="px-1 text-sm font-medium text-foreground">
                            {span.quiz.question}
                        </legend>
                        <div className="space-y-2 pt-1">
                            {span.quiz.options.map((opt) => {
                                const checked = quizAnswer === opt.id;
                                const inputId = `bridge-quiz-${span.number}-${opt.id}`;
                                return (
                                    <label
                                        key={opt.id}
                                        htmlFor={inputId}
                                        className={`flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 text-sm transition-colors coarse-touch-target ${
                                            checked
                                                ? opt.correct
                                                    ? "border-success bg-success/10 text-foreground"
                                                    : "border-warning bg-warning/10 text-foreground"
                                                : "border-border hover:bg-accent/50"
                                        }`}
                                    >
                                        <input
                                            id={inputId}
                                            type="radio"
                                            name={`bridge-quiz-${span.number}`}
                                            value={opt.id}
                                            checked={checked}
                                            aria-describedby={checked ? quizFeedbackId : undefined}
                                            onChange={() => onQuizAnswer(opt.id, opt.feedback)}
                                            className="h-4 w-4 accent-alea-600"
                                        />
                                        <span>{opt.label}</span>
                                    </label>
                                );
                            })}
                        </div>

                        {selectedOption && (
                            <p
                                id={quizFeedbackId}
                                className={`mt-2 rounded-md border px-3 py-2 text-xs font-medium leading-relaxed ${
                                    selectedOption.correct
                                        ? "border-success/50 bg-success/10 text-foreground"
                                        : "border-warning/50 bg-warning/10 text-foreground"
                                }`}
                            >
                                {selectedOption.correct ? "✓ " : "✗ "}
                                {selectedOption.feedback}
                            </p>
                        )}
                    </fieldset>
                </section>
            )}

            {/* 7. What you learned */}
            <section
                aria-labelledby={`learned-${span.number}`}
                className="rounded-lg border border-border bg-muted/40 p-3.5"
            >
                <h2
                    id={`learned-${span.number}`}
                    className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                >
                    What you learned
                </h2>
                <p className="mt-1 text-sm font-medium leading-relaxed text-foreground">
                    {span.whatYouLearned}
                </p>
            </section>

            {/* 8. Next step + controls */}
            <div className="space-y-3 border-t border-border pt-4">
                {nextHref ? (
                    canAdvance ? (
                        <Link
                            href={nextHref}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-alea-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-alea-700 coarse-touch-target"
                        >
                            <span>Next step</span>
                            <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                    ) : (
                        <button
                            type="button"
                            disabled
                            className="inline-flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-md bg-muted px-4 py-2.5 text-sm font-semibold text-muted-foreground coarse-touch-target"
                        >
                            <span>Next step</span>
                            <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                    )
                ) : (
                    <button
                        type="button"
                        onClick={() => onOpenStudio?.()}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-alea-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-alea-700 coarse-touch-target"
                    >
                        <span>Open in Studio to publish</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                        type="button"
                        onClick={onReset}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground coarse-touch-target"
                    >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Start this step over</span>
                    </button>

                    <Link
                        href="/bridge"
                        className="text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground coarse-touch-target"
                    >
                        All 8 steps
                    </Link>
                </div>

                {/* Copy Aleatory context */}
                <div className="rounded-lg border border-border bg-card-background p-3">
                    <button
                        type="button"
                        onClick={onCopyContext}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent coarse-touch-target"
                    >
                        {copiedContext ? (
                            <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                        ) : (
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{copiedContext ? BRIDGE_CONTEXT.copied : BRIDGE_CONTEXT.label}</span>
                    </button>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                        {BRIDGE_CONTEXT.note}
                    </p>
                </div>

                {/* Help link in the same place on every page */}
                <p className="text-xs text-muted-foreground">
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
