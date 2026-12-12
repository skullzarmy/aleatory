"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CodePane, type EditorTipBanner } from "@/components/studio/CodePane";
import { Frame } from "@/components/studio/Frame";
import { useStudioWorkspace } from "@/components/studio/useStudioWorkspace";
import { getDraft, randomSeed, saveDraft, type Draft } from "@/lib/draft";
import { evaluateBridgeChecks } from "@/lib/bridge-checks";
import {
    BRIDGE_EDITOR_TIPS,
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
import {
    addAleaReady,
    getBridgeSketch,
    injectSpan6Features,
    stripAleaReady,
} from "@/lib/bridge-sketches";
import { BridgeChecks } from "./BridgeChecks";
import { BridgeLayout, useBridgeViewport, type CompactTab } from "./BridgeLayout";
import { BridgeSeedGrid, shortSeed } from "./BridgeSeedGrid";
import { LessonPane } from "./LessonPane";

export function BridgeSpanView({ span }: { span: BridgeSpanContent }) {
    const router = useRouter();
    const { mode } = useBridgeViewport();
    const sketchPair = useMemo(() => getBridgeSketch(span.number), [span.number]);
    const isPieceSpan = span.number >= 5;

    const initialDraft = useMemo<Draft>(
        () => ({
            id: `bridge-span-${span.number}`,
            name: `Bridge Step ${span.number}`,
            kindId: 0,
            html: sketchPair.start,
            seed: sketchPair.referenceSeed,
            createdAt: 0,
            updatedAt: 0,
            source: "bridge",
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
    const prevTicksRef = useRef<Record<string, boolean>>({});
    const pieceDraftIdRef = useRef<string | null>(null);
    const wasDraggingRef = useRef(false);

    const announce = useCallback((msg: string) => {
        setLiveAnnouncement("");
        window.setTimeout(() => setLiveAnnouncement(msg), 20);
    }, []);

    const showCompactToast = useCallback((msg: string) => {
        setCompactToast(msg);
        if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
        toastTimer.current = window.setTimeout(() => setCompactToast(null), 3500);
    }, []);

    // Load saved progress and carry-forward draft (for spans 5 to 8) after mount.
    useEffect(() => {
        let cancelled = false;
        const progress = loadBridgeProgress();
        const sp = progress.spans[span.number] ?? emptySpanProgress();

        setTicks(sp.ticks);
        prevTicksRef.current = sp.ticks;
        setSkipped(sp.skipped);
        setQuizAnswer(sp.quizAnswer);
        setFlags({ ...EMPTY_INTERACTION_FLAGS, ...sp.flags });
        setSwatchTipDismissed(progress.swatchTipDismissed);
        setNumberTipDismissed(progress.numberTipDismissed);

        updateBridgeProgress((cur) => ({ ...cur, lastSpan: span.number }));

        async function hydrateSketch() {
            if (isPieceSpan) {
                let existing: Draft | null = null;
                if (progress.pieceDraftId) {
                    try {
                        existing = await getDraft(progress.pieceDraftId);
                    } catch {
                        // Fall back to starting sketch if IndexedDB is unavailable.
                    }
                }
                if (cancelled) return;

                let carriedHtml = existing?.html ?? sp.html ?? sketchPair.start;
                if (span.number === 6) {
                    carriedHtml = injectSpan6Features(carriedHtml);
                } else if (span.number === 7 && !sp.span7Stripped) {
                    carriedHtml = stripAleaReady(carriedHtml);
                    updateBridgeProgress((cur) => ({
                        ...cur,
                        spans: {
                            ...cur.spans,
                            7: {
                                ...(cur.spans[7] ?? emptySpanProgress()),
                                span7Stripped: true,
                            },
                        },
                    }));
                }

                let resolvedEntryHtml = carriedHtml;
                updateBridgeProgress((cur) => {
                    const recorded = recordSpanEntrySketch(cur, span.number, carriedHtml);
                    resolvedEntryHtml = recorded.resolvedEntryHtml;
                    return recorded.nextProgress;
                });

                if (existing) {
                    pieceDraftIdRef.current = existing.id;
                    const carriedDraft = { ...existing, html: carriedHtml };
                    setDraft(carriedDraft);
                    setGridBaseSeed(existing.seed);
                } else {
                    setDraft((cur) => ({
                        ...cur,
                        html: carriedHtml,
                        seed: sp.seed ?? cur.seed,
                    }));
                    if (sp.seed) setGridBaseSeed(sp.seed);
                }
                setStartingHtml(resolvedEntryHtml);
                setDeferredHtml(carriedHtml);
                setHydrated(true);
                return;
            }
            if (sp.html && !cancelled) {
                setDraft((cur) => ({
                    ...cur,
                    html: sp.html ?? cur.html,
                    seed: sp.seed ?? cur.seed,
                }));
                setDeferredHtml(sp.html);
                if (sp.seed) setGridBaseSeed(sp.seed);
            } else if (!cancelled) {
                setDeferredHtml(sketchPair.start);
            }
            if (!cancelled) setHydrated(true);
        }

        void hydrateSketch();
        return () => {
            cancelled = true;
        };
    }, [span.number, isPieceSpan, sketchPair.start, setDraft]);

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

    // Evaluate Step 7's Capture check 300ms after edits so it ticks even on compact tabs.
    useEffect(() => {
        if (!hydrated || span.number !== 7) return;
        const timer = window.setTimeout(() => {
            const capture = evaluateBridgeChecks(draft.html).find((c) => c.id === "capture");
            const passing = capture?.status === "pass";
            setFlags((prev) =>
                prev.captureCheckPassed === passing
                    ? prev
                    : { ...prev, captureCheckPassed: passing },
            );
        }, 300);
        return () => window.clearTimeout(timer);
    }, [draft.html, hydrated, span.number]);

    // Track Span 3's minSize === maxSize match and Span 4's goldChance >= 0.3 high-water mark.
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
        if (span.number !== 4) return;
        const vars = parseSketchVariables(draft.html);
        const gold = numericVar(vars, "goldChance");
        if (gold === null) return;
        setFlags((prev) => {
            let next = prev;
            if (gold >= 0.3 && !prev.goldChanceHitHigh) {
                next = { ...next, goldChanceHitHigh: true };
            } else if (prev.goldChanceHitHigh && gold < 0.3 && !prev.goldChanceChangedAfterHigh) {
                next = { ...next, goldChanceChangedAfterHigh: true };
            }
            return next;
        });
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

            prevTicksRef.current = merged;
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

    // Persist progress (localStorage) and piece draft (IndexedDB for spans 5 to 8).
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

            if (isPieceSpan) {
                const draftId = pieceDraftIdRef.current ?? `bridge-piece-${Date.now()}`;
                pieceDraftIdRef.current = draftId;
                const toSave: Draft = {
                    ...draft,
                    id: draftId,
                    name: draft.name.startsWith("Bridge Step") ? "My first piece" : draft.name,
                    source: "bridge",
                    updatedAt: Date.now(),
                };
                void saveDraft(toSave)
                    .then(() => {
                        updateBridgeProgress((cur) => ({ ...cur, pieceDraftId: draftId }));
                    })
                    .catch(() => {
                        // IndexedDB unavailable.
                    });
            }
        }, 350);
        return () => window.clearTimeout(timer);
    }, [draft, ticks, skipped, quizAnswer, flags, hydrated, span.number, isPieceSpan]);

    // Highlight variables named by the next unticked step (or all goal vars).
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
        const nextBase = randomSeed();
        setGridBaseSeed(nextBase);
        setFlags((prev) => ({
            ...prev,
            openedShowMore: true,
            showMoreCount: prev.showMoreCount + 1,
        }));
        announce("16 new versions shown.");
    }, [announce]);

    const handleReset = useCallback(() => {
        let resetHtml = sketchPair.start;
        updateBridgeProgress((cur) => {
            const result = applySpanReset(cur, span.number, sketchPair.start);
            resetHtml = result.resetHtml;
            return result.nextProgress;
        });

        setHtml(resetHtml);
        setStartingHtml(resetHtml);
        setDeferredHtml(resetHtml);
        setTicks({});
        setSkipped(false);
        setFlags({ ...EMPTY_INTERACTION_FLAGS });

        if (isPieceSpan) {
            const draftId = pieceDraftIdRef.current ?? `bridge-piece-${Date.now()}`;
            pieceDraftIdRef.current = draftId;
            const restoredDraft: Draft = {
                ...draft,
                id: draftId,
                name: draft.name.startsWith("Bridge Step") ? "My first piece" : draft.name,
                html: resetHtml,
                source: "bridge",
                updatedAt: Date.now(),
            };
            void saveDraft(restoredDraft)
                .then(() => {
                    updateBridgeProgress((cur) => ({ ...cur, pieceDraftId: draftId }));
                })
                .catch(() => {
                    // IndexedDB unavailable.
                });
        }

        announce("Step reset to its starting sketch.");
    }, [sketchPair.start, span.number, isPieceSpan, draft, setHtml, announce]);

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

    const handleOpenStudio = useCallback(async () => {
        const draftId = pieceDraftIdRef.current ?? `bridge-piece-${Date.now()}`;
        pieceDraftIdRef.current = draftId;
        const toSave: Draft = {
            ...draft,
            id: draftId,
            name: draft.name.startsWith("Bridge Step") ? "My first piece" : draft.name,
            source: "bridge",
            updatedAt: Date.now(),
        };
        try {
            await saveDraft(toSave);
            updateBridgeProgress((cur) => ({
                ...cur,
                pieceDraftId: draftId,
                spans: {
                    ...cur.spans,
                    8: {
                        ...(cur.spans[8] ?? emptySpanProgress()),
                        ticks: { ...ticks, "s8-studio": true },
                        flags: { ...flags, openedStudio: true },
                    },
                },
            }));
        } catch {
            // Proceed even if storage write failed.
        }
        setFlags((prev) => ({ ...prev, openedStudio: true }));
        router.push(`/studio/${draftId}/publish?from=bridge`);
    }, [draft, flags, router, ticks]);

    const newLinePatterns = useMemo(
        () => span.insideTheCode?.items.flatMap((item) => item.matchLines) ?? [],
        [span],
    );

    const handleSelectCodeNote = useCallback(
        (note: BridgeCodeNote) => {
            setCodeFocusRequest({
                code: note.code,
                patterns: note.matchLines,
                nonce: Date.now(),
            });
            if (mode === "compact") {
                setCompactTab("code");
            }
        },
        [mode],
    );

    const previewTitle = `Preview of your piece, seed ${shortSeed(draft.seed)}`;
    const editorAriaLabel = `Code for step ${span.number}. Press Escape, then Tab, to leave the editor.`;
    const nextHref = span.number < BRIDGE_TOTAL_SPANS ? `/bridge/${span.number + 1}` : null;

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
            setupEndMarker={BRIDGE_SETUP_MARKER}
            highlightedVars={activeHighlightVars}
            newLinePatterns={newLinePatterns}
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

    const handleCaptureChange = useCallback((passing: boolean) => {
        setFlags((prev) =>
            prev.captureCheckPassed === passing ? prev : { ...prev, captureCheckPassed: passing },
        );
    }, []);

    const handleCheckChange = useCallback(
        (name: string, passing: boolean) => {
            announce(passing ? `${name} check now passing.` : `${name} check needs attention.`);
        },
        [announce],
    );

    const checksNode = (
        <BridgeChecks
            html={draft.html}
            onCaptureChange={handleCaptureChange}
            onCheckChange={handleCheckChange}
        />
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
            onAddReady={
                span.number === 7
                    ? () => {
                          setHtml(addAleaReady(draft.html));
                          announce("Added alea.ready() to your code.");
                      }
                    : undefined
            }
            onOpenTezos={() => setFlags((prev) => ({ ...prev, openedTezos: true }))}
            onSkipTezos={() => setFlags((prev) => ({ ...prev, skippedTezos: true }))}
            onOpenStudio={() => void handleOpenStudio()}
            onSelectCodeNote={handleSelectCodeNote}
            activeCodeNote={codeFocusRequest?.code ?? null}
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
