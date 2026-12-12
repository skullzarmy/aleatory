"use client";

import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Sparkles } from "lucide-react";
import {
    BRIDGE_TEMPLATES,
    getBridgeTemplate,
    type BridgeSpanContent,
    type BridgeTemplateId,
} from "@/lib/bridge-content";
import {
    EMPTY_INTERACTION_FLAGS,
    evaluateSpanCompletion,
    type BridgeInteractionFlags,
} from "@/lib/bridge-detect";
import { emptySpanProgress, loadBridgeProgress, updateBridgeProgress } from "@/lib/bridge-progress";
import { newDraft, saveDraft } from "@/lib/draft";
import { packageFromHtml } from "@/lib/project";
import { templateFor, templateParamsFor } from "@/lib/templates";
import { LessonPane } from "./LessonPane";

export function BridgeStudioStepView({ span }: { span: BridgeSpanContent }) {
    const router = useRouter();
    const nameInputId = useId();
    const nameErrorId = useId();

    const [selectedTemplate, setSelectedTemplate] = useState<BridgeTemplateId>("vanilla");
    const [pieceName, setPieceName] = useState("");
    const [nameError, setNameError] = useState<string | null>(null);
    const [creating, setCreating] = useState(false);
    const [workspaceDraftId, setWorkspaceDraftId] = useState<string | null>(null);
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
        const progress = loadBridgeProgress();
        const sp = progress.spans[span.number] ?? emptySpanProgress();
        setTicks(sp.ticks);
        setSkipped(sp.skipped);
        setQuizAnswer(sp.quizAnswer);
        setFlags({ ...EMPTY_INTERACTION_FLAGS, ...sp.flags });
        if (progress.workspaceTemplate) {
            setSelectedTemplate(progress.workspaceTemplate);
        }
        if (progress.workspaceDraftId) {
            setWorkspaceDraftId(progress.workspaceDraftId);
        }
        updateBridgeProgress((cur) => ({ ...cur, lastSpan: span.number }));
        setHydrated(true);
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
            const merged = { ...prev };
            let changed = false;
            const newlyTicked: string[] = [];
            for (const [id, ok] of Object.entries(evaluated)) {
                if (ok && !merged[id]) {
                    merged[id] = true;
                    changed = true;
                    newlyTicked.push(id);
                }
            }
            if (!changed) return prev;
            const requiredIds = (span.steps ?? []).filter((s) => !s.informational).map((s) => s.id);
            const allDone =
                requiredIds.length > 0 && requiredIds.every((id) => Boolean(merged[id]));
            const lastNew = newlyTicked[newlyTicked.length - 1];
            const label = span.steps?.find((s) => s.id === lastNew)?.text ?? "";
            announce(allDone ? "All steps done. Next step is ready." : `Done: ${label}`);
            return merged;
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
        setNameError(null);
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
            await navigator.clipboard.writeText(skill);
            setCopiedContext(true);
            announce("Copied.");
            window.setTimeout(() => setCopiedContext(false), 2000);
        } catch {
            announce("Could not copy to clipboard.");
        }
    }, [announce]);

    const handleCreate = useCallback(
        async (e: FormEvent) => {
            e.preventDefault();
            const trimmed = pieceName.trim();
            if (!trimmed) {
                setNameError('Enter a name for your piece, like "Untitled" or "First study".');
                return;
            }
            setNameError(null);
            setCreating(true);
            try {
                const tpl = getBridgeTemplate(selectedTemplate);
                const draft = newDraft(
                    trimmed,
                    tpl.kindId,
                    packageFromHtml(templateFor(tpl.kindId)),
                    templateParamsFor(tpl.kindId),
                );
                await saveDraft(draft);

                const nextFlags: BridgeInteractionFlags = {
                    ...flags,
                    workspaceDraftCreated: true,
                };
                const nextTicks = { ...ticks, "s7-create": true };
                setWorkspaceDraftId(draft.id);
                setFlags(nextFlags);
                setTicks(nextTicks);

                updateBridgeProgress((cur) => ({
                    ...cur,
                    lastSpan: span.number,
                    workspaceDraftId: draft.id,
                    workspaceTemplate: tpl.id,
                    spans: {
                        ...cur.spans,
                        [span.number]: {
                            ...(cur.spans[span.number] ?? emptySpanProgress()),
                            ticks: nextTicks,
                            skipped,
                            quizAnswer,
                            flags: nextFlags,
                        },
                    },
                }));

                router.push(`/studio/${draft.id}?tour=bridge`);
            } catch (err) {
                setCreating(false);
                setNameError(
                    err instanceof Error
                        ? err.message
                        : "Could not save your draft in this browser. Try again.",
                );
            }
        },
        [pieceName, selectedTemplate, flags, ticks, span.number, skipped, quizAnswer, router],
    );

    const activeTemplate = useMemo(() => getBridgeTemplate(selectedTemplate), [selectedTemplate]);

    return (
        <div className="min-h-[calc(100dvh-56px)]">
            <a
                href="#bridge-lesson"
                className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-alea-600 focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
            >
                Skip to lesson
            </a>

            <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
                {liveAnnouncement}
            </div>

            <div className="mx-auto grid max-w-7xl grid-cols-1 md:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)]">
                <main
                    id="bridge-lesson"
                    tabIndex={-1}
                    className="border-b border-border bg-background focus:outline-none md:border-b-0 md:border-r"
                >
                    <LessonPane
                        span={span}
                        ticks={ticks}
                        skipped={skipped}
                        quizAnswer={quizAnswer}
                        onQuizAnswer={(optionId, feedback) => {
                            setQuizAnswer(optionId);
                            announce(feedback);
                        }}
                        onSkipAhead={() => {
                            setSkipped(true);
                            announce("Step skipped. Next step is ready.");
                        }}
                        onReset={handleReset}
                        onCopyContext={() => void handleCopyContext()}
                        copiedContext={copiedContext}
                        nextHref="/bridge/8"
                    />
                </main>

                <aside
                    aria-label="Choose a starter template"
                    className="bg-muted/20 p-5 sm:p-8 lg:p-10"
                >
                    <div className="mx-auto max-w-2xl space-y-6">
                        <div className="space-y-2">
                            <p className="text-xs font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300">
                                Start your own piece
                            </p>
                            <h2 className="text-2xl font-bold tracking-tight text-foreground">
                                Pick a starter template
                            </h2>
                            <p className="text-sm leading-relaxed text-muted-foreground">
                                Choose one template, name your piece, and open it in Studio for a
                                quick five-stop tour.
                            </p>
                        </div>

                        <div
                            role="group"
                            aria-label="Starter templates"
                            className="grid grid-cols-1 gap-3 sm:grid-cols-3"
                        >
                            {BRIDGE_TEMPLATES.map((tpl) => {
                                const selected = selectedTemplate === tpl.id;
                                return (
                                    <button
                                        key={tpl.id}
                                        type="button"
                                        aria-pressed={selected}
                                        data-bridge-template={tpl.id}
                                        onClick={() => setSelectedTemplate(tpl.id)}
                                        className={`flex h-full flex-col justify-between gap-3 rounded-xl border p-4 text-left transition-colors coarse-touch-target ${
                                            selected
                                                ? "border-alea-600 bg-alea-600/10 ring-2 ring-alea-600/30"
                                                : "border-border bg-card-background hover:border-alea-600/60"
                                        }`}
                                    >
                                        <div className="space-y-1.5">
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-sm font-semibold text-foreground">
                                                    {tpl.name}
                                                </span>
                                                {selected && (
                                                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-alea-600 text-white">
                                                        <Check
                                                            className="h-3.5 w-3.5"
                                                            aria-hidden="true"
                                                        />
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-xs leading-relaxed text-muted-foreground">
                                                {tpl.description}
                                            </p>
                                        </div>
                                        <span className="font-mono text-[11px] font-medium text-alea-700 dark:text-alea-300">
                                            {selected ? "Selected" : "Choose template"}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>

                        <form
                            onSubmit={(e) => void handleCreate(e)}
                            noValidate
                            className="space-y-4 rounded-xl border border-border bg-card-background p-5"
                        >
                            <div className="space-y-1.5">
                                <label
                                    htmlFor={nameInputId}
                                    className="block text-sm font-semibold text-foreground"
                                >
                                    Name your piece
                                </label>
                                <input
                                    id={nameInputId}
                                    type="text"
                                    required
                                    value={pieceName}
                                    onChange={(e) => {
                                        setPieceName(e.target.value);
                                        if (nameError) setNameError(null);
                                    }}
                                    placeholder="Untitled"
                                    aria-invalid={Boolean(nameError)}
                                    aria-describedby={nameError ? nameErrorId : undefined}
                                    className="w-full rounded-md border border-border bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-alea-600 focus:outline-none focus:ring-2 focus:ring-alea-600/30 coarse-touch-target"
                                />
                                {nameError && (
                                    <p
                                        id={nameErrorId}
                                        role="alert"
                                        className="text-xs font-medium text-red-700 dark:text-red-400"
                                    >
                                        {nameError}
                                    </p>
                                )}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <p className="text-xs text-muted-foreground">
                                    Template:{" "}
                                    <span className="font-medium text-foreground">
                                        {activeTemplate.name}
                                    </span>
                                </p>
                                <button
                                    type="submit"
                                    disabled={creating}
                                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-alea-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-alea-700 disabled:opacity-60 coarse-touch-target"
                                >
                                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                                    <span>{creating ? "Creating…" : "Create my piece"}</span>
                                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                                </button>
                            </div>
                        </form>

                        {workspaceDraftId && (
                            <div className="rounded-xl border border-emerald-700/40 bg-emerald-500/10 p-4 dark:border-emerald-400/40">
                                <p className="text-sm font-medium text-foreground">
                                    Your piece is saved in Studio.
                                </p>
                                <div className="mt-3 flex flex-wrap items-center gap-3">
                                    <Link
                                        href={`/studio/${workspaceDraftId}?tour=bridge`}
                                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-alea-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-alea-700 coarse-touch-target"
                                    >
                                        <span>
                                            {ticks["s7-tour"]
                                                ? "Retake the Studio tour"
                                                : "Continue the Studio tour"}
                                        </span>
                                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                    </Link>
                                    <Link
                                        href={`/studio/${workspaceDraftId}`}
                                        className="inline-flex min-h-[44px] items-center rounded-md border border-border bg-background px-3.5 py-2 text-xs font-medium text-foreground hover:bg-accent coarse-touch-target"
                                    >
                                        Open my piece
                                    </Link>
                                </div>
                            </div>
                        )}

                        <p className="text-sm leading-relaxed text-muted-foreground">
                            More templates, including bundling npm packages and layered PNG
                            collections, are in{" "}
                            <Link
                                href="/templates"
                                className="font-medium text-foreground underline underline-offset-4 hover:text-alea-600 dark:hover:text-alea-300"
                            >
                                Starter kits
                            </Link>
                            .
                        </p>
                    </div>
                </aside>
            </div>
        </div>
    );
}
