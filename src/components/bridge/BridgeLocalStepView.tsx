"use client";

import { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Circle, Copy, Download, ExternalLink, RotateCcw } from "lucide-react";
import {
    BRIDGE_CONTEXT,
    BRIDGE_HELP,
    BRIDGE_TOTAL_SPANS,
    getBridgeTemplate,
    type BridgeSpanContent,
    type BridgeTemplateId,
    type GlossaryTermId,
} from "@/lib/bridge-content";
import {
    EMPTY_INTERACTION_FLAGS,
    evaluateSpanCompletion,
    type BridgeInteractionFlags,
} from "@/lib/bridge-detect";
import { emptySpanProgress, loadBridgeProgress, updateBridgeProgress } from "@/lib/bridge-progress";
import { buildPieceKitZip, downloadBytes, templateIdForKind } from "@/lib/bridge-kit";
import { getDraft, type Draft } from "@/lib/draft";
import { renderWithGlossary } from "./LessonPane";

async function copyText(text: string): Promise<boolean> {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch {
        // Fall through to execCommand fallback.
    }
    try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
    } catch {
        return false;
    }
}

function CopyableCodeLine({
    command,
    label,
    onCopied,
}: {
    command: string;
    label: string;
    onCopied: (msg: string) => void;
}) {
    const [copied, setCopied] = useState(false);

    async function handleCopy() {
        const ok = await copyText(command);
        if (ok) {
            setCopied(true);
            onCopied("Copied.");
            window.setTimeout(() => setCopied(false), 2000);
        } else {
            onCopied("Could not copy to clipboard.");
        }
    }

    return (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2">
            <code className="min-w-0 overflow-x-auto font-mono text-xs text-foreground sm:text-sm">
                {command}
            </code>
            <button
                type="button"
                aria-label={copied ? "Copied." : `Copy ${label}`}
                onClick={() => void handleCopy()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent coarse-touch-target"
            >
                {copied ? (
                    <Check
                        className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400"
                        aria-hidden="true"
                    />
                ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copied ? "Copied." : "Copy"}</span>
            </button>
        </div>
    );
}

export function BridgeLocalStepView({ span }: { span: BridgeSpanContent }) {
    const quizFeedbackId = useId();
    const runningCheckboxId = useId();

    const [templateId, setTemplateId] = useState<BridgeTemplateId>("vanilla");
    const [workspaceDraft, setWorkspaceDraft] = useState<Draft | null>(null);
    const [ticks, setTicks] = useState<Record<string, boolean>>({});
    const [skipped, setSkipped] = useState(false);
    const [quizAnswer, setQuizAnswer] = useState<string | null>(null);
    const [flags, setFlags] = useState<BridgeInteractionFlags>({ ...EMPTY_INTERACTION_FLAGS });
    const [copiedContext, setCopiedContext] = useState(false);
    const [liveAnnouncement, setLiveAnnouncement] = useState("");
    const [hydrated, setHydrated] = useState(false);

    const announce = useCallback((msg: string) => {
        setLiveAnnouncement("");
        window.setTimeout(() => setLiveAnnouncement(msg), 20);
    }, []);

    useEffect(() => {
        let cancelled = false;
        const progress = loadBridgeProgress();
        const sp = progress.spans[span.number] ?? emptySpanProgress();
        setTicks(sp.ticks);
        setSkipped(sp.skipped);
        setQuizAnswer(sp.quizAnswer);
        setFlags({ ...EMPTY_INTERACTION_FLAGS, ...sp.flags });
        if (progress.workspaceTemplate) {
            setTemplateId(progress.workspaceTemplate);
        }
        updateBridgeProgress((cur) => ({ ...cur, lastSpan: span.number }));
        setHydrated(true);

        if (progress.workspaceDraftId) {
            void getDraft(progress.workspaceDraftId)
                .then((draft) => {
                    if (!cancelled && draft) setWorkspaceDraft(draft);
                })
                .catch(() => {
                    // IndexedDB unavailable; fall back to Start fresh only.
                });
        }
        return () => {
            cancelled = true;
        };
    }, [span.number]);

    useEffect(() => {
        if (!hydrated) return;
        const evaluated = evaluateSpanCompletion({
            spanNumber: span.number,
            currentHtml: "",
            startingHtml: "",
            flags,
        });
        setTicks((prev) => {
            const next = { ...prev };
            let changed = false;
            const newlyTicked: string[] = [];
            for (const [id, ok] of Object.entries(evaluated)) {
                if (ok && !next[id]) {
                    next[id] = true;
                    changed = true;
                    newlyTicked.push(id);
                } else if (!ok && id === "s8-running" && next[id]) {
                    next[id] = false;
                    changed = true;
                }
            }
            if (!changed) return prev;
            if (newlyTicked.length > 0) {
                const requiredIds = (span.steps ?? [])
                    .filter((s) => !s.informational)
                    .map((s) => s.id);
                const allDone =
                    requiredIds.length > 0 && requiredIds.every((id) => Boolean(next[id]));
                const lastNew = newlyTicked[newlyTicked.length - 1];
                const label = span.steps?.find((s) => s.id === lastNew)?.text ?? "";
                announce(allDone ? "All steps done. Next step is ready." : `Done: ${label}`);
            }
            return next;
        });
    }, [flags, hydrated, span, announce]);

    useEffect(() => {
        if (!hydrated) return;
        updateBridgeProgress((cur) => ({
            ...cur,
            lastSpan: span.number,
            spans: {
                ...cur.spans,
                [span.number]: {
                    ...(cur.spans[span.number] ?? emptySpanProgress()),
                    ticks,
                    skipped,
                    quizAnswer,
                    flags,
                },
            },
        }));
    }, [ticks, skipped, quizAnswer, flags, hydrated, span.number]);

    const handleReset = useCallback(() => {
        setTicks({});
        setSkipped(false);
        setQuizAnswer(null);
        setFlags({ ...EMPTY_INTERACTION_FLAGS });
        updateBridgeProgress((cur) => ({
            ...cur,
            spans: {
                ...cur.spans,
                [span.number]: emptySpanProgress(),
            },
        }));
        announce("Step reset.");
    }, [span.number, announce]);

    const handleCopyContext = useCallback(async () => {
        try {
            const res = await fetch("/skill/aleatory-generator/SKILL.md");
            const skill = res.ok ? await res.text() : "";
            const ok = await copyText(skill);
            if (ok) {
                setCopiedContext(true);
                announce("Copied.");
                window.setTimeout(() => setCopiedContext(false), 2000);
            } else {
                announce("Could not copy to clipboard.");
            }
        } catch {
            announce("Could not copy to clipboard.");
        }
    }, [announce]);

    const tpl = getBridgeTemplate(templateId);
    const pieceName = workspaceDraft?.name.trim() || "Untitled";

    const handleDownloadPiece = useCallback(() => {
        if (!workspaceDraft) return;
        const kitTemplate = templateIdForKind(workspaceDraft.kindId, templateId);
        const { filename, bytes } = buildPieceKitZip({
            name: pieceName,
            html: workspaceDraft.html,
            templateId: kitTemplate,
        });
        downloadBytes(filename, bytes);
        setFlags((prev) =>
            prev.downloadedStarterKit ? prev : { ...prev, downloadedStarterKit: true },
        );
    }, [workspaceDraft, templateId, pieceName]);
    const requiredIds = (span.steps ?? []).filter((s) => !s.informational).map((s) => s.id);
    const allRequiredDone = requiredIds.length > 0 && requiredIds.every((id) => Boolean(ticks[id]));
    const canAdvance = allRequiredDone || skipped;
    const pct = Math.round((span.number / BRIDGE_TOTAL_SPANS) * 100);
    const selectedOption =
        span.quiz && quizAnswer
            ? (span.quiz.options.find((o) => o.id === quizAnswer) ?? null)
            : null;
    const usedGlossary = new Set<GlossaryTermId>();

    return (
        <div className="mx-auto max-w-[720px] px-4 py-8 sm:py-12">
            <a
                href="#bridge-lesson"
                className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-alea-600 focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
            >
                Skip to lesson
            </a>

            <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
                {liveAnnouncement}
            </div>

            <main id="bridge-lesson" tabIndex={-1} className="space-y-8 focus:outline-none">
                {/* 1. Header */}
                <header className="space-y-3">
                    <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                        <span>
                            Step {span.number} of {BRIDGE_TOTAL_SPANS}
                        </span>
                        <span>{span.time}</span>
                    </div>

                    <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                        {span.title}
                    </h1>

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
                                onClick={() => {
                                    setSkipped(true);
                                    announce("Step skipped. Finish is ready.");
                                }}
                                className="text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground coarse-touch-target"
                            >
                                Already know this? Skip ahead
                            </button>
                        </div>
                    )}
                </header>

                {/* 2. You'll be able to */}
                <section aria-labelledby="able-8">
                    <h2
                        id="able-8"
                        className="text-xs font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300"
                    >
                        You&apos;ll be able to:
                    </h2>
                    <p className="mt-1 text-base leading-relaxed text-foreground">
                        {span.youllBeAbleTo}
                    </p>
                </section>

                {/* 3. Intro */}
                <section aria-label="Lesson introduction">
                    <p className="text-base leading-relaxed text-foreground">
                        {renderWithGlossary(span.intro, span.glossaryTerms, usedGlossary)}
                    </p>
                </section>

                {/* Section: What you need */}
                <section aria-labelledby="s8-need" className="space-y-3">
                    <h2 id="s8-need" className="text-lg font-semibold text-foreground">
                        What you need
                    </h2>
                    <ul className="space-y-3 text-sm leading-relaxed text-foreground sm:text-base">
                        <li className="rounded-xl border border-border bg-card-background p-4">
                            <strong className="font-semibold text-foreground">VS Code:</strong> a
                            free code editor. Download it from{" "}
                            <a
                                href="https://code.visualstudio.com"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-alea-700 underline underline-offset-4 hover:text-alea-600 dark:text-alea-300"
                            >
                                code.visualstudio.com
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                            .
                        </li>
                        <li className="rounded-xl border border-border bg-card-background p-4">
                            <strong className="font-semibold text-foreground">Node.js:</strong> a
                            free tool that runs a small local server for your piece. Download the
                            LTS version from{" "}
                            <a
                                href="https://nodejs.org"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-alea-700 underline underline-offset-4 hover:text-alea-600 dark:text-alea-300"
                            >
                                nodejs.org
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                            . Version 18 or newer works.
                        </li>
                    </ul>
                </section>

                {/* Section: Get your files */}
                <section aria-labelledby="s8-kit" className="space-y-4">
                    <h2 id="s8-kit" className="text-lg font-semibold text-foreground">
                        Get your files
                    </h2>
                    <p className="text-sm leading-relaxed text-foreground sm:text-base">
                        {renderWithGlossary(
                            "Pick up your piece where you left off, or start clean. Either way you get a folder with your piece, a readme, and a small local server.",
                            span.glossaryTerms,
                            usedGlossary,
                        )}
                    </p>

                    <div
                        className={
                            workspaceDraft ? "grid grid-cols-1 gap-4 md:grid-cols-2" : "space-y-4"
                        }
                    >
                        {workspaceDraft && (
                            <div className="flex flex-col justify-between gap-4 rounded-xl border border-alea-600/60 bg-card-background p-5">
                                <div className="space-y-1.5">
                                    <h3 className="text-base font-semibold text-foreground">
                                        Continue {pieceName}
                                    </h3>
                                    <p className="text-sm leading-relaxed text-muted-foreground">
                                        Your piece from step 7, packed to run on your computer.
                                    </p>
                                </div>
                                <div>
                                    <button
                                        type="button"
                                        data-bridge-download-piece="1"
                                        onClick={handleDownloadPiece}
                                        className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-alea-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-alea-700 coarse-touch-target"
                                    >
                                        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                                        <span>Download {pieceName}</span>
                                    </button>
                                </div>
                            </div>
                        )}

                        <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card-background p-5">
                            <div className="space-y-1.5">
                                <h3 className="text-base font-semibold text-foreground">
                                    Start fresh
                                </h3>
                                <p className="text-sm leading-relaxed text-muted-foreground">
                                    A blank {tpl.name} starter, the same one Studio started you
                                    from.
                                </p>
                            </div>
                            <div>
                                <a
                                    href={tpl.zipHref}
                                    download
                                    onClick={() =>
                                        setFlags((prev) =>
                                            prev.downloadedStarterKit
                                                ? prev
                                                : { ...prev, downloadedStarterKit: true },
                                        )
                                    }
                                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-md px-4 py-2.5 text-sm font-semibold transition-colors coarse-touch-target ${
                                        workspaceDraft
                                            ? "border border-border bg-background text-foreground hover:bg-accent"
                                            : "bg-alea-600 text-white hover:bg-alea-700"
                                    }`}
                                >
                                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                                    <span>Download a blank {tpl.name} kit</span>
                                </a>
                            </div>
                        </div>
                    </div>

                    <p className="text-sm text-muted-foreground">
                        Want a different template? All starter kits are in{" "}
                        <Link
                            href="/templates"
                            className="font-medium text-foreground underline underline-offset-4 hover:text-alea-600 dark:hover:text-alea-300"
                        >
                            Starter kits
                        </Link>
                        .
                    </p>
                </section>

                {/* Section: Run it */}
                <section aria-labelledby="s8-run" className="space-y-3">
                    <h2 id="s8-run" className="text-lg font-semibold text-foreground">
                        Run it
                    </h2>
                    <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed text-foreground sm:text-base">
                        <li>Unzip the download.</li>
                        <li>
                            Open VS Code, choose File, then Open Folder, and pick the unzipped
                            folder.
                        </li>
                        <li>
                            {renderWithGlossary(
                                "Open a terminal inside VS Code: choose Terminal, then New Terminal. It opens in your folder.",
                                span.glossaryTerms,
                                usedGlossary,
                            )}
                        </li>
                        <li>
                            <span>
                                Type <code className="font-mono text-sm">node serve.mjs</code> and
                                press Enter.
                            </span>
                            <CopyableCodeLine
                                command="node serve.mjs"
                                label="node serve.mjs"
                                onCopied={announce}
                            />
                        </li>
                        <li>
                            <span>
                                Open{" "}
                                <code className="font-mono text-sm">http://localhost:4321</code> in
                                your browser. Your piece draws right away.
                            </span>
                            <CopyableCodeLine
                                command="http://localhost:4321"
                                label="http://localhost:4321"
                                onCopied={announce}
                            />
                        </li>
                    </ol>
                </section>

                {/* Section: The loop */}
                <section aria-labelledby="s8-loop" className="space-y-3">
                    <h2 id="s8-loop" className="text-lg font-semibold text-foreground">
                        The loop
                    </h2>
                    <ul className="list-disc space-y-3 pl-5 text-sm leading-relaxed text-foreground sm:text-base">
                        <li>
                            Edit the file in VS Code and save, then refresh the browser to see the
                            change.
                        </li>
                        <li>
                            <span>
                                Refresh again for a new seed. To keep one seed while you work, add
                                it to the address, like{" "}
                                <code className="font-mono text-sm">
                                    http://localhost:4321/?seed=hello
                                </code>
                                .
                            </span>
                            <CopyableCodeLine
                                command="http://localhost:4321/?seed=hello"
                                label="seed URL example"
                                onCopied={announce}
                            />
                        </li>
                        <li>
                            <span>
                                To try a param, add it the same way, like{" "}
                                <code className="font-mono text-sm">?p.density=220</code>.
                            </span>
                            <CopyableCodeLine
                                command="?p.density=220"
                                label="param query example"
                                onCopied={announce}
                            />
                        </li>
                        <li>
                            To stop the server, click in the terminal and press{" "}
                            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs">
                                Ctrl+C
                            </kbd>
                            .
                        </li>
                    </ul>
                </section>

                {/* Section: Move between your computer and Studio */}
                <section aria-labelledby="s8-move" className="space-y-3">
                    <h2 id="s8-move" className="text-lg font-semibold text-foreground">
                        Move between your computer and Studio
                    </h2>
                    <ul className="list-disc space-y-2.5 pl-5 text-sm leading-relaxed text-foreground sm:text-base">
                        <li>
                            <strong className="font-semibold">Back into Studio:</strong> open your
                            piece in Studio and choose Replace above the code, then pick your{" "}
                            <code className="font-mono text-sm">index.html</code>. Or copy
                            everything in your file and paste it over the code in Studio. Either way
                            it updates the same piece, and its name, history and settings stay put.
                        </li>
                        <li>
                            <strong className="font-semibold">Out of Studio:</strong> open your
                            piece and choose Export at the top. It saves the code as an{" "}
                            <code className="font-mono text-sm">.html</code> file you can drop into
                            your folder as <code className="font-mono text-sm">index.html</code>.
                        </li>
                        <li>
                            <strong className="font-semibold">Starting something new:</strong>{" "}
                            that&apos;s when to choose New in Studio.
                        </li>
                    </ul>
                </section>

                {/* Section: Working with an AI assistant */}
                <section
                    aria-labelledby="s8-ai"
                    className="space-y-3 rounded-xl border border-border bg-card-background p-5"
                >
                    <h2 id="s8-ai" className="text-lg font-semibold text-foreground">
                        Working with an AI assistant
                    </h2>
                    <p className="text-sm leading-relaxed text-foreground">
                        If you use an AI assistant, give it Aleatory&apos;s rules first so its
                        suggestions follow them.
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                        <button
                            type="button"
                            onClick={() => void handleCopyContext()}
                            className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-accent coarse-touch-target"
                        >
                            {copiedContext ? (
                                <Check
                                    className="h-4 w-4 text-emerald-700 dark:text-emerald-400"
                                    aria-hidden="true"
                                />
                            ) : (
                                <Copy className="h-4 w-4" aria-hidden="true" />
                            )}
                            <span>
                                {copiedContext ? BRIDGE_CONTEXT.copied : BRIDGE_CONTEXT.label}
                            </span>
                        </button>
                        <p className="text-xs text-muted-foreground">
                            Paste this in before your first question.
                        </p>
                    </div>
                </section>

                {/* Try this */}
                <section aria-labelledby="try-8" className="space-y-3">
                    <h2
                        id="try-8"
                        className="text-xs font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300"
                    >
                        Try this
                    </h2>
                    <ol className="space-y-2.5">
                        {(span.steps ?? []).map((step) => {
                            const done = Boolean(ticks[step.id]);
                            return (
                                <li
                                    key={step.id}
                                    className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm leading-relaxed ${
                                        done
                                            ? "border-success/60 bg-success/10 text-foreground"
                                            : "border-border bg-card-background text-foreground"
                                    }`}
                                >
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
                                    <div className="min-w-0 flex-1 space-y-2">
                                        <div>
                                            <span className="sr-only">
                                                {done ? "Done: " : "Not done: "}
                                            </span>
                                            <span>{step.text}</span>
                                        </div>
                                        {step.id === "s8-running" && (
                                            <label
                                                htmlFor={runningCheckboxId}
                                                className="inline-flex cursor-pointer items-center gap-2.5 rounded-md border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-accent/50 coarse-touch-target"
                                            >
                                                <input
                                                    id={runningCheckboxId}
                                                    type="checkbox"
                                                    checked={flags.runningLocally}
                                                    onChange={(e) =>
                                                        setFlags((prev) => ({
                                                            ...prev,
                                                            runningLocally: e.target.checked,
                                                        }))
                                                    }
                                                    className="h-4 w-4 accent-alea-600"
                                                />
                                                <span>My piece is running on my computer</span>
                                            </label>
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ol>
                </section>

                {/* Quick check */}
                {span.quiz && (
                    <section aria-labelledby="quiz-8">
                        <h2
                            id="quiz-8"
                            className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                        >
                            Quick check
                        </h2>
                        <fieldset className="mt-2 space-y-2 rounded-lg border border-border bg-card-background p-4">
                            <legend className="px-1 text-sm font-medium text-foreground">
                                {span.quiz.question}
                            </legend>
                            <div className="space-y-2 pt-1">
                                {span.quiz.options.map((opt) => {
                                    const checked = quizAnswer === opt.id;
                                    const inputId = `bridge-quiz-8-${opt.id}`;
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
                                                name="bridge-quiz-8"
                                                value={opt.id}
                                                checked={checked}
                                                aria-describedby={
                                                    checked ? quizFeedbackId : undefined
                                                }
                                                onChange={() => {
                                                    setQuizAnswer(opt.id);
                                                    announce(opt.feedback);
                                                }}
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

                {/* What you learned */}
                <section
                    aria-labelledby="learned-8"
                    className="rounded-lg border border-border bg-muted/40 p-4"
                >
                    <h2
                        id="learned-8"
                        className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                        What you learned
                    </h2>
                    <p className="mt-1 text-sm font-medium leading-relaxed text-foreground">
                        {span.whatYouLearned}
                    </p>
                </section>

                {/* Finish + controls */}
                <div className="space-y-4 border-t border-border pt-6">
                    {canAdvance ? (
                        <Link
                            href="/bridge/done"
                            className="inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-md bg-alea-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-alea-700 coarse-touch-target"
                        >
                            <span>Finish</span>
                            <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                    ) : (
                        <button
                            type="button"
                            disabled
                            className="inline-flex w-full min-h-[44px] cursor-not-allowed items-center justify-center gap-2 rounded-md bg-muted px-5 py-2.5 text-sm font-semibold text-muted-foreground coarse-touch-target"
                        >
                            <span>Finish</span>
                            <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                            type="button"
                            onClick={handleReset}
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
            </main>
        </div>
    );
}
