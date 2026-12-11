"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpen, Code2, Eye, PanelLeftClose, PanelLeftOpen } from "lucide-react";

export type BridgeViewportMode = "compact" | "medium" | "wide";
export type CompactTab = "lesson" | "code" | "preview";
export type MediumSubTab = "versions" | "checks";

export function useBridgeViewport(): { mode: BridgeViewportMode; isShort: boolean } {
    const [mode, setMode] = useState<BridgeViewportMode>("wide");
    const [isShort, setIsShort] = useState(false);

    useEffect(() => {
        const mqWide = window.matchMedia("(min-width: 1280px)");
        const mqMed = window.matchMedia("(min-width: 768px)");
        const mqShort = window.matchMedia("(max-height: 499px)");

        const sync = () => {
            if (mqWide.matches) setMode("wide");
            else if (mqMed.matches) setMode("medium");
            else setMode("compact");
            setIsShort(mqShort.matches);
        };
        sync();
        mqWide.addEventListener("change", sync);
        mqMed.addEventListener("change", sync);
        mqShort.addEventListener("change", sync);
        return () => {
            mqWide.removeEventListener("change", sync);
            mqMed.removeEventListener("change", sync);
            mqShort.removeEventListener("change", sync);
        };
    }, []);

    return { mode, isShort };
}

/**
 * Responsive 3-mode Bridge span shell:
 * - Wide (>=1280px): 360px lesson | flexible editor | 440px preview + seeds + checks
 * - Medium (768..1279px): collapsible 340px->48px lesson | preview (<=45vh) + Versions/Checks tabs + editor
 * - Compact (<768px): single column with sticky bottom Lesson/Code/Preview tab bar
 */
export function BridgeLayout({
    stepNumber,
    totalSteps = 8,
    stepTitle,
    remainingSteps,
    currentStepSummary,
    compactToast,
    activeCompactTab,
    onCompactTabChange,
    lesson,
    editor,
    preview,
    compactThumb,
    versions,
    checks,
    liveAnnouncement,
}: {
    stepNumber: number;
    totalSteps?: number;
    stepTitle: string;
    remainingSteps: number;
    currentStepSummary: string | null;
    compactToast: string | null;
    activeCompactTab: CompactTab;
    onCompactTabChange: (tab: CompactTab) => void;
    lesson: ReactNode;
    editor: ReactNode;
    preview: ReactNode;
    compactThumb: ReactNode;
    versions: ReactNode;
    checks: ReactNode;
    liveAnnouncement: string;
}) {
    const { mode, isShort } = useBridgeViewport();
    const [lessonCollapsed, setLessonCollapsed] = useState(false);
    // Start on Checks so the 16-frame Versions panel stays unmounted until opened.
    const [mediumTab, setMediumTab] = useState<MediumSubTab>("checks");
    const compactTabRefs = useRef<Record<CompactTab, HTMLButtonElement | null>>({
        lesson: null,
        code: null,
        preview: null,
    });
    const mediumTabRefs = useRef<Record<MediumSubTab, HTMLButtonElement | null>>({
        versions: null,
        checks: null,
    });

    const pct = Math.round((stepNumber / totalSteps) * 100);

    const handleCompactTabKeyDown = useCallback(
        (e: React.KeyboardEvent<HTMLButtonElement>, current: CompactTab) => {
            const order: CompactTab[] = ["lesson", "code", "preview"];
            const idx = order.indexOf(current);
            let next: CompactTab | null = null;
            if (e.key === "ArrowRight") next = order[(idx + 1) % order.length];
            else if (e.key === "ArrowLeft") next = order[(idx - 1 + order.length) % order.length];
            else if (e.key === "Home") next = order[0];
            else if (e.key === "End") next = order[order.length - 1];
            if (!next) return;
            e.preventDefault();
            onCompactTabChange(next);
            compactTabRefs.current[next]?.focus();
        },
        [onCompactTabChange],
    );

    const handleMediumTabKeyDown = useCallback(
        (e: React.KeyboardEvent<HTMLButtonElement>, current: MediumSubTab) => {
            const order: MediumSubTab[] = ["versions", "checks"];
            const idx = order.indexOf(current);
            let next: MediumSubTab | null = null;
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                next = order[(idx + 1) % order.length];
            } else if (e.key === "Home") next = order[0];
            else if (e.key === "End") next = order[order.length - 1];
            if (!next) return;
            e.preventDefault();
            setMediumTab(next);
            mediumTabRefs.current[next]?.focus();
        },
        [],
    );

    return (
        <div className="bridge-shell flex min-h-[calc(100dvh-4rem)] flex-col sm:min-h-[calc(100dvh-5rem)]">
            <a
                href="#bridge-lesson"
                className="sr-only rounded-md bg-background px-4 py-2 text-sm font-medium underline focus:not-sr-only focus:fixed focus:left-4 focus:top-20 focus:z-50"
            >
                Skip to lesson
            </a>

            {/* Single centralized polite live region for step ticks, quiz feedback, checks, and copies. */}
            <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
                {liveAnnouncement}
            </div>

            {isShort && (
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-card-background px-3 py-1.5 text-xs">
                    <span className="truncate font-semibold text-foreground">
                        Step {stepNumber} of {totalSteps}: {stepTitle}
                    </span>
                    <div
                        role="progressbar"
                        aria-label={`Step ${stepNumber} of ${totalSteps}`}
                        aria-valuemin={1}
                        aria-valuemax={totalSteps}
                        aria-valuenow={stepNumber}
                        className="h-2 w-24 shrink-0 overflow-hidden rounded-full bg-muted"
                    >
                        <div className="h-full bg-alea-600" style={{ width: `${pct}%` }} />
                    </div>
                </div>
            )}

            {mode === "wide" && (
                <div className="flex h-[calc(100dvh-5rem)] min-h-0 flex-1 overflow-hidden">
                    <div
                        id="bridge-lesson"
                        tabIndex={-1}
                        className="w-[360px] shrink-0 overflow-y-auto border-r border-border bg-background"
                    >
                        {lesson}
                    </div>

                    <aside
                        aria-label="Workspace"
                        className="flex min-h-0 min-w-0 flex-1 overflow-hidden"
                    >
                        <div className="flex min-h-0 min-w-0 flex-1 flex-col border-r border-border">
                            {editor}
                        </div>

                        <div className="w-[440px] shrink-0 overflow-y-auto bg-background p-4">
                            <div className="space-y-6">
                                <div>{preview}</div>
                                <div>{versions}</div>
                                <div>{checks}</div>
                            </div>
                        </div>
                    </aside>
                </div>
            )}

            {mode === "medium" && (
                <div className="flex h-[calc(100dvh-5rem)] min-h-0 flex-1 overflow-hidden">
                    <div
                        id="bridge-lesson"
                        tabIndex={-1}
                        className={`shrink-0 border-r border-border bg-background transition-[width] ${
                            lessonCollapsed
                                ? "flex w-12 flex-col items-center py-3"
                                : "flex w-[340px] flex-col overflow-hidden"
                        }`}
                    >
                        <div
                            className={`flex shrink-0 items-center border-b border-border ${
                                lessonCollapsed
                                    ? "flex-col gap-3 border-b-0 px-1"
                                    : "justify-between px-3 py-2"
                            }`}
                        >
                            <button
                                type="button"
                                onClick={() => setLessonCollapsed((c) => !c)}
                                aria-label={lessonCollapsed ? "Show lesson" : "Hide lesson"}
                                aria-expanded={!lessonCollapsed}
                                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center gap-1.5 rounded-md border border-border bg-card-background px-2 py-1 text-xs font-medium text-foreground hover:bg-accent coarse-touch-target"
                            >
                                {lessonCollapsed ? (
                                    <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
                                ) : (
                                    <>
                                        <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
                                        <span>Hide lesson</span>
                                    </>
                                )}
                            </button>

                            {lessonCollapsed && (
                                <div className="flex flex-col items-center gap-2 pt-2">
                                    <span className="font-mono text-xs font-bold text-foreground">
                                        {stepNumber}/{totalSteps}
                                    </span>
                                    <div
                                        role="progressbar"
                                        aria-label={`Step ${stepNumber} of ${totalSteps}`}
                                        aria-valuemin={1}
                                        aria-valuemax={totalSteps}
                                        aria-valuenow={stepNumber}
                                        className="h-24 w-2 overflow-hidden rounded-full bg-muted"
                                    >
                                        <div
                                            className="w-full bg-alea-600"
                                            style={{ height: `${pct}%` }}
                                        />
                                    </div>
                                </div>
                            )}
                        </div>

                        {!lessonCollapsed && (
                            <div className="min-h-0 flex-1 overflow-y-auto">{lesson}</div>
                        )}
                    </div>

                    <aside
                        aria-label="Workspace"
                        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
                    >
                        <div className="shrink-0 border-b border-border p-3">
                            <div className="mx-auto w-full max-w-[min(100%,45vh)]">{preview}</div>

                            <div
                                role="tablist"
                                aria-label="Preview tools"
                                className="mt-3 flex gap-2 border-b border-border"
                            >
                                <button
                                    ref={(el) => {
                                        mediumTabRefs.current.versions = el;
                                    }}
                                    id="bridge-medium-tab-versions"
                                    type="button"
                                    role="tab"
                                    aria-selected={mediumTab === "versions"}
                                    tabIndex={mediumTab === "versions" ? 0 : -1}
                                    onClick={() => setMediumTab("versions")}
                                    onKeyDown={(e) => handleMediumTabKeyDown(e, "versions")}
                                    className="bridge-tab px-3 py-2 text-sm font-medium coarse-touch-target"
                                >
                                    Versions
                                </button>
                                <button
                                    ref={(el) => {
                                        mediumTabRefs.current.checks = el;
                                    }}
                                    id="bridge-medium-tab-checks"
                                    type="button"
                                    role="tab"
                                    aria-selected={mediumTab === "checks"}
                                    tabIndex={mediumTab === "checks" ? 0 : -1}
                                    onClick={() => setMediumTab("checks")}
                                    onKeyDown={(e) => handleMediumTabKeyDown(e, "checks")}
                                    className="bridge-tab px-3 py-2 text-sm font-medium coarse-touch-target"
                                >
                                    Checks
                                </button>
                            </div>

                            <div
                                role="tabpanel"
                                aria-labelledby="bridge-medium-tab-versions"
                                hidden={mediumTab !== "versions"}
                                className="pt-3"
                            >
                                {mediumTab === "versions" && versions}
                            </div>
                            <div
                                role="tabpanel"
                                aria-labelledby="bridge-medium-tab-checks"
                                hidden={mediumTab !== "checks"}
                                className="pt-3"
                            >
                                {mediumTab === "checks" && checks}
                            </div>
                        </div>

                        <div className="flex min-h-[280px] flex-1 flex-col">{editor}</div>
                    </aside>
                </div>
            )}

            {mode === "compact" && (
                <div className="flex min-h-0 flex-1 flex-col pb-16">
                    <div
                        id="bridge-lesson"
                        tabIndex={-1}
                        role="tabpanel"
                        aria-labelledby="bridge-compact-tab-lesson"
                        hidden={activeCompactTab !== "lesson"}
                        className="flex-1"
                    >
                        {activeCompactTab === "lesson" && lesson}
                    </div>

                    <aside
                        aria-label="Workspace"
                        className={
                            activeCompactTab === "lesson" ? "hidden" : "flex flex-1 flex-col"
                        }
                    >
                        <div
                            role="tabpanel"
                            aria-labelledby="bridge-compact-tab-code"
                            hidden={activeCompactTab !== "code"}
                            className="flex min-h-[calc(100dvh-10rem)] flex-1 flex-col"
                        >
                            {activeCompactTab === "code" && (
                                <>
                                    <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border bg-card-background px-3 py-2">
                                        <div className="min-w-0 flex-1">
                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300">
                                                Current step
                                            </p>
                                            <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-foreground">
                                                {currentStepSummary ??
                                                    "All steps done. Ready for the next step."}
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => onCompactTabChange("preview")}
                                            aria-label="Open full preview"
                                            className="relative h-24 w-24 shrink-0 overflow-hidden rounded-md border border-border bg-muted"
                                        >
                                            <span
                                                aria-hidden="true"
                                                className="pointer-events-none absolute inset-0"
                                            >
                                                {compactThumb}
                                            </span>
                                        </button>
                                    </div>
                                    <div className="flex min-h-[280px] flex-1 flex-col">
                                        {editor}
                                    </div>
                                </>
                            )}
                        </div>

                        <div
                            role="tabpanel"
                            aria-labelledby="bridge-compact-tab-preview"
                            hidden={activeCompactTab !== "preview"}
                            className="space-y-6 p-3"
                        >
                            {activeCompactTab === "preview" && (
                                <>
                                    <div>{preview}</div>
                                    <div>{versions}</div>
                                    <div>{checks}</div>
                                </>
                            )}
                        </div>
                    </aside>

                    {compactToast && (
                        <div className="fixed bottom-16 left-3 right-3 z-40 rounded-lg border border-success/50 bg-card-background px-3 py-2 text-xs font-medium text-foreground shadow-lg">
                            {compactToast}
                        </div>
                    )}

                    <div
                        role="tablist"
                        aria-label="Bridge sections"
                        className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-3 border-t border-border bg-background/95 backdrop-blur"
                    >
                        <button
                            ref={(el) => {
                                compactTabRefs.current.lesson = el;
                            }}
                            id="bridge-compact-tab-lesson"
                            type="button"
                            role="tab"
                            aria-selected={activeCompactTab === "lesson"}
                            tabIndex={activeCompactTab === "lesson" ? 0 : -1}
                            onClick={() => onCompactTabChange("lesson")}
                            onKeyDown={(e) => handleCompactTabKeyDown(e, "lesson")}
                            className="bridge-tab flex min-h-[52px] items-center justify-center gap-1.5 px-2 py-2 text-xs font-medium"
                        >
                            <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>Lesson</span>
                            {remainingSteps > 0 && (
                                <>
                                    <span className="sr-only">, </span>
                                    <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-alea-600 px-1.5 font-mono text-[11px] font-semibold text-white">
                                        {remainingSteps}
                                    </span>
                                    <span className="sr-only">
                                        {" "}
                                        {remainingSteps === 1 ? "step" : "steps"} left
                                    </span>
                                </>
                            )}
                        </button>

                        <button
                            ref={(el) => {
                                compactTabRefs.current.code = el;
                            }}
                            id="bridge-compact-tab-code"
                            type="button"
                            role="tab"
                            aria-selected={activeCompactTab === "code"}
                            tabIndex={activeCompactTab === "code" ? 0 : -1}
                            onClick={() => onCompactTabChange("code")}
                            onKeyDown={(e) => handleCompactTabKeyDown(e, "code")}
                            className="bridge-tab flex min-h-[52px] items-center justify-center gap-1.5 px-2 py-2 text-xs font-medium"
                        >
                            <Code2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>Code</span>
                        </button>

                        <button
                            ref={(el) => {
                                compactTabRefs.current.preview = el;
                            }}
                            id="bridge-compact-tab-preview"
                            type="button"
                            role="tab"
                            aria-selected={activeCompactTab === "preview"}
                            tabIndex={activeCompactTab === "preview" ? 0 : -1}
                            onClick={() => onCompactTabChange("preview")}
                            onKeyDown={(e) => handleCompactTabKeyDown(e, "preview")}
                            className="bridge-tab flex min-h-[52px] items-center justify-center gap-1.5 px-2 py-2 text-xs font-medium"
                        >
                            <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>Preview</span>
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
