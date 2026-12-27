"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CodePane, type EditorTipBanner } from "@/components/studio/CodePane";
import { type EditorGutterBadge } from "@/components/studio/editorExtensions";
import { Frame } from "@/components/studio/Frame";
import { useStudioWorkspace } from "@/components/studio/useStudioWorkspace";
import type { Draft } from "@/lib/draft";
import { randomPreviewSeed } from "@/lib/preview-seed";
import { evaluateBridgeChecks } from "@/lib/bridge-checks";
import {
    BRIDGE_EDITOR_TIPS,
    BRIDGE_STEP6_RULES,
    BRIDGE_TOTAL_SPANS,
    type BridgeCodeNote,
    type BridgeSpanContent,
} from "@/lib/bridge-content";
import {
    BRIDGE_SETUP_MARKER,
    EMPTY_INTERACTION_FLAGS,
    evaluateSpanCompletion,
    numericVar,
    parseSketchVariables,
    type BridgeInteractionFlags,
} from "@/lib/bridge-detect";
import {
    applySpanReset,
    emptySpanProgress,
    loadBridgeProgress,
    recordSpanEntrySketch,
    updateBridgeProgress,
} from "@/lib/bridge-progress";
import { getBridgeSketch } from "@/lib/bridge-sketches";
import { BridgeChecks } from "./BridgeChecks";
import { BridgeLayout, useBridgeViewport, type CompactTab } from "./BridgeLayout";
import { BridgeLocalStepView } from "./BridgeLocalStepView";
import { BridgeSeedGrid, shortSeed } from "./BridgeSeedGrid";
import { BridgeStudioStepView } from "./BridgeStudioStepView";
import { LessonPane } from "./LessonPane";

function varsEqual(a: Record<string, string>, b: Record<string, string>): boolean {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    return keysA.every((k) => a[k] === b[k]);
}

export function BridgeSpanView({ span }: { span: BridgeSpanContent }) {
    if (span.number === 7) {
        return <BridgeStudioStepView span={span} />;
    }
    if (span.number === 8) {
        return <BridgeLocalStepView span={span} />;
    }
    return <BridgeEditorSpanView span={span} />;
}

function BridgeEditorSpanView({ span }: { span: BridgeSpanContent }) {
    const { mode } = useBridgeViewport();
    const sketchPair = useMemo(() => getBridgeSketch(span.number), [span.number]);
    const isAnatomySpan = span.number === 6;

    const initialDraft = useMemo<Draft>(
        () => ({
            id: `bridge-span-${span.number}`,
            name: `Bridge Step ${span.number}`,
            kindId: 1,
            html: sketchPair.start,
            seed: sketchPair.referenceSeed,
            createdAt: 0,
            updatedAt: 0,
        }),
        [span.number, sketchPair],
    );

    const { draft, setDraft, setHtml, update, params, deps, depsReady, error, setError } =
        useStudioWorkspace(initialDraft, { persist: false });

    const [startingHtml, setStartingHtml] = useState(sketchPair.start);
    const [deferredHtml, setDeferredHtml] = useState(sketchPair.start);
    const [isDragging, setIsDragging] = useState(false);
    const [gridBaseSeed, setGridBaseSeed] = useState(sketchPair.referenceSeed);
    const [ticks, setTicks] = useState<Record<string, boolean>>({});
    const [skipped, setSkipped] = useState(false);
    const [quizAnswer, setQuizAnswer] = useState<string | null>(null);
    const [flags, setFlags] = useState<BridgeInteractionFlags>({ ...EMPTY_INTERACTION_FLAGS });
    const [swatchTipDismissed, setSwatchTipDismissed] = useState(true);
    const [numberTipDismissed, setNumberTipDismissed] = useState(true);
    const [copiedContext, setCopiedContext] = useState(false);
    const [compactTab, setCompactTab] = useState<CompactTab>("lesson");
    const [compactToast, setCompactToast] = useState<string | null>(null);
    const [liveAnnouncement, setLiveAnnouncement] = useState("");
    const [codeFocusRequest, setCodeFocusRequest] = useState<{
        code: string;
        patterns: readonly string[];
        nonce: number;
    } | null>(null);
    const [hydrated, setHydrated] = useState(false);

    const toastTimer = useRef<number | null>(null);
    const wasDraggingRef = useRef(false);
    const varsAtFirstShowMoreRef = useRef<Record<string, string> | null>(null);

    const announce = useCallback((msg: string) => {
        setLiveAnnouncement("");
        window.setTimeout(() => setLiveAnnouncement(msg), 20);
    }, []);

    const showCompactToast = useCallback((msg: string) => {
        setCompactToast(msg);
        if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
        toastTimer.current = window.setTimeout(() => setCompactToast(null), 3500);
    }, []);

    // Load saved progress; Step 6 inherits the learner's Step 5 sketch on first entry.
    useEffect(() => {
        const progress = loadBridgeProgress();
        const sp = progress.spans[span.number] ?? emptySpanProgress();
        const loadedFlags: BridgeInteractionFlags = {
            ...EMPTY_INTERACTION_FLAGS,
            ...sp.flags,
            openedCodeParts: sp.flags?.openedCodeParts ? [...sp.flags.openedCodeParts] : [],
        };

        setTicks(sp.ticks);
        setSkipped(sp.skipped);
        setQuizAnswer(sp.quizAnswer);
        setFlags(loadedFlags);
        setSwatchTipDismissed(progress.swatchTipDismissed);
        setNumberTipDismissed(progress.numberTipDismissed);

        updateBridgeProgress((cur) => ({ ...cur, lastSpan: span.number }));

        if (isAnatomySpan) {
            const step5Html = progress.spans[5]?.html;
            const candidateHtml = sp.html ?? step5Html ?? sketchPair.start;
            let resolvedEntryHtml = candidateHtml;
            updateBridgeProgress((cur) => {
                const recorded = recordSpanEntrySketch(cur, span.number, candidateHtml);
                resolvedEntryHtml = recorded.resolvedEntryHtml;
                return recorded.nextProgress;
            });
            setDraft((cur) => ({
                ...cur,
                html: candidateHtml,
                seed: sp.seed ?? progress.spans[5]?.seed ?? cur.seed,
            }));
            if (sp.seed ?? progress.spans[5]?.seed) {
                setGridBaseSeed((sp.seed ?? progress.spans[5]?.seed) as string);
            }
            setStartingHtml(resolvedEntryHtml);
            setDeferredHtml(candidateHtml);
            setHydrated(true);
            return;
        }

        const loadedHtml = sp.html ?? sketchPair.start;
        if (
            span.number === 5 &&
            loadedFlags.showMoreCount >= 1 &&
            !loadedFlags.changedAfterShowMore
        ) {
            varsAtFirstShowMoreRef.current = parseSketchVariables(loadedHtml);
        } else {
            varsAtFirstShowMoreRef.current = null;
        }

        setDraft((cur) => ({
            ...cur,
            html: loadedHtml,
            seed: sp.seed ?? cur.seed,
        }));
        setStartingHtml(sketchPair.start);
        setDeferredHtml(loadedHtml);
        if (sp.seed) setGridBaseSeed(sp.seed);
        setHydrated(true);
    }, [span.number, isAnatomySpan, sketchPair.start, setDraft]);

    // Update secondary thumbnails when a drag ends, or after 300ms idle while typing.
    useEffect(() => {
        if (isDragging) {
            wasDraggingRef.current = true;
            return;
        }
        if (wasDraggingRef.current) {
            wasDraggingRef.current = false;
            setDeferredHtml(draft.html);
            return;
        }
        if (draft.html === deferredHtml) return;
        const timer = window.setTimeout(() => {
            setDeferredHtml(draft.html);
        }, 300);
        return () => window.clearTimeout(timer);
    }, [draft.html, deferredHtml, isDragging]);

    // Evaluate Step 6's instant code checks 300ms after edits so rule-breaking ticks work on every layout.
    useEffect(() => {
        if (!hydrated || !isAnatomySpan) return;
        const timer = window.setTimeout(() => {
            const results = evaluateBridgeChecks(draft.html);
            const detPassing = results.find((c) => c.id === "determinism")?.status === "pass";
            const capPassing = results.find((c) => c.id === "capture")?.status === "pass";
            setFlags((prev) => {
                const nextSawDet = prev.sawDeterminismFail || !detPassing;
                const nextSawCap = prev.sawCaptureFail || !capPassing;
                if (
                    prev.sawDeterminismFail === nextSawDet &&
                    prev.determinismPassingNow === detPassing &&
                    prev.sawCaptureFail === nextSawCap &&
                    prev.capturePassingNow === capPassing
                ) {
                    return prev;
                }
                return {
                    ...prev,
                    sawDeterminismFail: nextSawDet,
                    determinismPassingNow: detPassing,
                    sawCaptureFail: nextSawCap,
                    capturePassingNow: capPassing,
                };
            });
        }, 300);
        return () => window.clearTimeout(timer);
    }, [draft.html, hydrated, isAnatomySpan]);

    // Track Span 3 minSize === maxSize, Span 4 goldChance high-water mark, and Span 5 post-Show-more edits.
    useEffect(() => {
        if (!hydrated) return;
        if (span.number === 3) {
            const vars = parseSketchVariables(draft.html);
            const minSize = numericVar(vars, "minSize");
            const maxSize = numericVar(vars, "maxSize");
            if (minSize !== null && maxSize !== null && minSize === maxSize) {
                setFlags((prev) =>
                    prev.sizesMatchedEqual ? prev : { ...prev, sizesMatchedEqual: true },
                );
            }
            return;
        }
        if (span.number === 4) {
            const vars = parseSketchVariables(draft.html);
            const gold = numericVar(vars, "goldChance");
            if (gold === null) return;
            setFlags((prev) => {
                let next = prev;
                if (gold >= 0.3 && !prev.goldChanceHitHigh) {
                    next = { ...next, goldChanceHitHigh: true };
                } else if (
                    prev.goldChanceHitHigh &&
                    gold < 0.3 &&
                    !prev.goldChanceChangedAfterHigh
                ) {
                    next = { ...next, goldChanceChangedAfterHigh: true };
                }
                return next;
            });
            return;
        }
        if (span.number === 5 && varsAtFirstShowMoreRef.current) {
            const currentVars = parseSketchVariables(draft.html);
            if (!varsEqual(currentVars, varsAtFirstShowMoreRef.current)) {
                setFlags((prev) =>
                    prev.changedAfterShowMore ? prev : { ...prev, changedAfterShowMore: true },
                );
            }
        }
    }, [draft.html, hydrated, span.number]);

    // Evaluate step completion rules whenever code or interaction flags change.
    useEffect(() => {
        if (!hydrated) return;
        const evaluated = evaluateSpanCompletion({
            spanNumber: span.number,
            currentHtml: draft.html,
            startingHtml,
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

            const requiredIds =
                span.mode === "steps"
                    ? (span.steps ?? []).filter((s) => !s.informational).map((s) => s.id)
                    : span.goal
                      ? [span.goal.id]
                      : [];
            const allDone =
                requiredIds.length > 0 && requiredIds.every((id) => Boolean(merged[id]));

            const labelFor = (id: string) => {
                if (span.mode === "steps") {
                    return span.steps?.find((s) => s.id === id)?.text ?? "";
                }
                return span.goal?.text ?? "";
            };

            const lastNew = newlyTicked[newlyTicked.length - 1];
            const msg = allDone
                ? "All steps done. Next step is ready."
                : `Done: ${labelFor(lastNew)}`;
            announce(msg);
            if (mode === "compact" && compactTab !== "lesson") {
                showCompactToast(msg);
            }

            return merged;
        });
    }, [
        draft.html,
        startingHtml,
        flags,
        hydrated,
        span,
        announce,
        mode,
        compactTab,
        showCompactToast,
    ]);

    // Persist span progress in localStorage.
    useEffect(() => {
        if (!hydrated) return;
        const timer = window.setTimeout(() => {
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
                        html: draft.html,
                        seed: draft.seed,
                    },
                },
            }));
        }, 350);
        return () => window.clearTimeout(timer);
    }, [draft.html, draft.seed, ticks, skipped, quizAnswer, flags, hydrated, span.number]);

    const activeHighlightVars = useMemo(() => {
        if (span.mode === "steps" && span.steps) {
            const nextStep = span.steps.find((s) => !s.informational && !ticks[s.id]);
            if (nextStep) return nextStep.highlightVars;
            return [];
        }
        return span.goal ? span.goal.highlightVars : [];
    }, [span, ticks]);

    const remainingSteps = useMemo(() => {
        if (skipped) return 0;
        if (span.mode === "steps" && span.steps) {
            return span.steps.filter((s) => !s.informational && !ticks[s.id]).length;
        }
        if (span.goal) {
            return ticks[span.goal.id] ? 0 : 1;
        }
        return 0;
    }, [span, ticks, skipped]);

    const currentStepSummary = useMemo(() => {
        if (span.mode === "steps" && span.steps) {
            const nextStep = span.steps.find((s) => !s.informational && !ticks[s.id]);
            return nextStep?.text ?? null;
        }
        if (span.goal && !ticks[span.goal.id]) {
            return span.goal.text;
        }
        return null;
    }, [span, ticks]);

    const editorTips = useMemo<EditorTipBanner[]>(() => {
        const list: EditorTipBanner[] = [];
        const hasHex = /#[0-9a-fA-F]{6}\b/.test(draft.html);
        if (hasHex && !swatchTipDismissed) {
            list.push({
                id: "swatch",
                label: BRIDGE_EDITOR_TIPS.swatch.label,
                body: BRIDGE_EDITOR_TIPS.swatch.body,
                onDismiss: () => {
                    setSwatchTipDismissed(true);
                    updateBridgeProgress((cur) => ({ ...cur, swatchTipDismissed: true }));
                },
            });
        }
        if (!numberTipDismissed && (swatchTipDismissed || span.number >= 2)) {
            list.push({
                id: "number",
                label: BRIDGE_EDITOR_TIPS.number.label,
                body: BRIDGE_EDITOR_TIPS.number.body,
                onDismiss: () => {
                    setNumberTipDismissed(true);
                    updateBridgeProgress((cur) => ({ ...cur, numberTipDismissed: true }));
                },
            });
        }
        return list;
    }, [draft.html, swatchTipDismissed, numberTipDismissed, span.number]);

    const handleShowMore = useCallback(() => {
        const nextBase = randomPreviewSeed();
        setGridBaseSeed(nextBase);
        if (span.number === 5 && varsAtFirstShowMoreRef.current === null) {
            varsAtFirstShowMoreRef.current = parseSketchVariables(draft.html);
        }
        setFlags((prev) => ({
            ...prev,
            openedShowMore: true,
            showMoreCount: prev.showMoreCount + 1,
        }));
        announce("16 new versions shown.");
    }, [announce, draft.html, span.number]);

    const handleReset = useCallback(() => {
        let resetHtml = sketchPair.start;
        updateBridgeProgress((cur) => {
            const result = applySpanReset(cur, span.number, sketchPair.start);
            resetHtml = result.resetHtml;
            return result.nextProgress;
        });

        varsAtFirstShowMoreRef.current = null;
        setHtml(resetHtml);
        setStartingHtml(resetHtml);
        setDeferredHtml(resetHtml);
        setTicks({});
        setSkipped(false);
        setFlags({ ...EMPTY_INTERACTION_FLAGS });
        announce("Step reset to its starting sketch.");
    }, [sketchPair.start, span.number, setHtml, announce]);

    const handleCopyContext = useCallback(async () => {
        try {
            const res = await fetch("/skill/aleatory-generator/SKILL.md");
            const skill = res.ok ? await res.text() : "";
            const combined = `${skill}\n\n---\n\nCurrent sketch (Step ${span.number}: ${span.title}):\n\n${draft.html}`;
            await navigator.clipboard.writeText(combined);
            setCopiedContext(true);
            announce("Copied.");
            window.setTimeout(() => setCopiedContext(false), 2000);
        } catch {
            announce("Could not copy to clipboard.");
        }
    }, [draft.html, span.number, span.title, announce]);

    const newLinePatterns = useMemo(
        () =>
            isAnatomySpan
                ? []
                : (span.insideTheCode?.items.flatMap((item) => item.matchLines) ?? []),
        [span, isAnatomySpan],
    );

    const gutterBadges = useMemo<readonly EditorGutterBadge[] | undefined>(() => {
        if (!isAnatomySpan || !span.insideTheCode) return undefined;
        return span.insideTheCode.items
            .filter((item) => item.gutterLabel && item.matchLines.length > 0)
            .map((item) => ({
                patterns: [item.matchLines[0]],
                label: item.gutterLabel!,
                ariaLabel: `${item.code} section`,
            }));
    }, [isAnatomySpan, span]);

    const handleSelectCodeNote = useCallback(
        (note: BridgeCodeNote) => {
            setCodeFocusRequest({
                code: note.code,
                patterns: note.matchLines,
                nonce: Date.now(),
            });
            if (isAnatomySpan) {
                const partKey = note.id ?? note.code;
                setFlags((prev) =>
                    prev.openedCodeParts.includes(partKey)
                        ? prev
                        : { ...prev, openedCodeParts: [...prev.openedCodeParts, partKey] },
                );
            }
            if (mode === "compact" && note.matchLines.length > 0) {
                setCompactTab("code");
            }
        },
        [isAnatomySpan, mode],
    );

    const previewTitle = `Preview of your piece, seed ${shortSeed(draft.seed)}`;
    const editorAriaLabel = `Code for step ${span.number}. Press Escape, then Tab, to leave the editor.`;
    const nextHref = `/bridge/${Math.min(span.number + 1, BRIDGE_TOTAL_SPANS)}`;

    const previewNode = (
        <div className="space-y-2">
            <div className="relative mx-auto aspect-square w-full overflow-hidden rounded-lg border border-border bg-card-background">
                {!depsReady ? (
                    <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
                        Loading preview…
                    </p>
                ) : (
                    <Frame
                        html={draft.html}
                        seed={draft.seed}
                        params={params}
                        deps={deps}
                        title={previewTitle}
                        onError={setError}
                    />
                )}
                <span className="sr-only">{previewTitle}</span>
            </div>
            {error && (
                <p
                    role="alert"
                    className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 font-mono text-xs text-foreground"
                >
                    {error}
                </p>
            )}
        </div>
    );

    const compactThumbNode = (
        <Frame html={deferredHtml} seed={draft.seed} params={params} deps={deps} decorative />
    );

    const editorNode = (
        <CodePane
            value={draft.html}
            onChange={setHtml}
            onReplace={setHtml}
            onDragStateChange={setIsDragging}
            showToolbar={false}
            fontSize={mode === "compact" ? 16 : 13}
            lineWrapping={mode === "compact"}
            setupEndMarker={isAnatomySpan ? undefined : BRIDGE_SETUP_MARKER}
            highlightedVars={activeHighlightVars}
            newLinePatterns={newLinePatterns}
            gutterBadges={gutterBadges}
            codeFocusRequest={codeFocusRequest}
            ariaLabel={editorAriaLabel}
            tips={editorTips}
        />
    );

    const versionsNode = (
        <BridgeSeedGrid
            html={deferredHtml}
            baseSeed={gridBaseSeed}
            params={params}
            deps={deps}
            onPick={(seed) => update({ seed })}
            onShowMore={handleShowMore}
        />
    );

    const handleCheckChange = useCallback(
        (name: string, passing: boolean) => {
            announce(passing ? `${name} check now passing.` : `${name} check needs attention.`);
        },
        [announce],
    );

    const checksNode = (
        <div className="space-y-4">
            <BridgeChecks html={draft.html} onCheckChange={handleCheckChange} />
            {isAnatomySpan && (
                <div className="space-y-4 rounded-lg border border-border bg-card-background p-4">
                    <section aria-labelledby="step6-three-rules" className="space-y-2">
                        <h3
                            id="step6-three-rules"
                            className="text-xs font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300"
                        >
                            The three rules
                        </h3>
                        <ul className="space-y-1.5 text-xs leading-relaxed text-foreground">
                            {BRIDGE_STEP6_RULES.map((r) => (
                                <li key={r.title}>
                                    <strong className="font-semibold">{r.title}:</strong> {r.body}
                                </li>
                            ))}
                        </ul>
                    </section>
                    <p className="border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
                        A piece can also offer params: up to five settings, like a density or a
                        color, that a collector chooses when they mint. Your code reads them with{" "}
                        <code className="font-mono">alea.param</code>. They&apos;re optional, and{" "}
                        <Link
                            href="/docs/params"
                            className="font-medium text-foreground underline underline-offset-4 hover:text-alea-600 dark:hover:text-alea-300"
                        >
                            the params guide
                        </Link>{" "}
                        covers them when you want them.
                    </p>
                </div>
            )}
        </div>
    );

    const lessonNode = (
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
            onSelectCodeNote={handleSelectCodeNote}
            activeCodeNote={codeFocusRequest?.code ?? null}
            openedCodeParts={isAnatomySpan ? flags.openedCodeParts : undefined}
            nextHref={nextHref}
        />
    );

    return (
        <BridgeLayout
            stepNumber={span.number}
            stepTitle={span.title}
            remainingSteps={remainingSteps}
            currentStepSummary={currentStepSummary}
            compactToast={compactToast}
            activeCompactTab={compactTab}
            onCompactTabChange={setCompactTab}
            lesson={lessonNode}
            editor={editorNode}
            preview={previewNode}
            compactThumb={compactThumbNode}
            versions={versionsNode}
            checks={checksNode}
            liveAnnouncement={liveAnnouncement}
        />
    );
}
