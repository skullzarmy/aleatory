"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CodePane } from "./CodePane";
import { Frame } from "./Frame";
import { SeedGrid } from "./SeedGrid";
import { Checks } from "./Checks";
import { PreflightModal } from "./PreflightModal";
import { Cost } from "./Cost";
import { ParamsPanel, useParamRows } from "./ParamsPanel";
import { MetadataPanel } from "./MetadataPanel";
import { LibraryPicker } from "./LibraryPicker";
import { BridgeStudioBar, StudioTour, StudioTourBanner } from "./StudioTour";
import { useStudioWorkspace } from "./useStudioWorkspace";
import { declaredIn } from "@/lib/libraries";
import type { Draft } from "@/lib/draft";
import {
    STUDIO_TOUR_STEPS,
    hasSeenStudioTourOffer,
    markStudioTourOfferSeen,
    type StudioTourMode,
} from "@/lib/studio-tour";
import { emptySpanProgress, updateBridgeProgress } from "@/lib/bridge-progress";
import { downloadText } from "@/lib/project";
import { resolveParams } from "@/lib/params";
import { withParams } from "@/lib/detect";
import { ArrowRight, Compass, Dice5, Download } from "lucide-react";

/**
 * Where an artist works. Code on the left, the piece on the right.
 *
 * Generative work is a loop: change a number, look, change it back. So both
 * halves are on screen at once and typing redraws. The seed is held still
 * while you type, because a piece that rerolls on every edit tells you nothing
 * about the edit.
 *
 * Everything below the preview is the rest of the job: the space rather than
 * one draw, what a collector may change, proof it behaves, and what it costs.
 * They sit under the piece rather than replacing it, so nothing you learn there
 * costs you sight of the work.
 *
 * All of it is local. The draft lives in this browser and nothing leaves it
 * until publish.
 */
type Tool = "code" | "preview" | "seeds" | "params" | "details" | "libraries" | "checks" | "cost";

/** `code` is offered only below lg, where it has no column of its own. */
const TOOLS: { id: Tool; label: string }[] = [
    { id: "code", label: "Code" },
    { id: "preview", label: "Preview" },
    { id: "seeds", label: "Seeds" },
    { id: "params", label: "Parameters" },
    { id: "details", label: "Details" },
    { id: "libraries", label: "Libraries" },
    { id: "checks", label: "Checks" },
    { id: "cost", label: "Cost" },
];

export function Workspace({ draft: initial }: { draft: Draft }) {
    const router = useRouter();
    const {
        draft,
        update,
        setHtml,
        rollSeed,
        persistNow,
        values,
        setValues,
        saved,
        error,
        setError,
        params,
        deps,
        depsReady,
        depsError,
        kind,
        detailsStatus,
    } = useStudioWorkspace(initial);
    const declaration = useParamRows(params, (next) => setHtml(withParams(draft.html, next)));
    const [tool, setTool] = useState<Tool>("preview");
    const [showPreflight, setShowPreflight] = useState(false);
    const [bridgeContext, setBridgeContext] = useState(false);
    const [tourMode, setTourMode] = useState<StudioTourMode | null>(null);
    const [tourActive, setTourActive] = useState(false);
    const [tourIndex, setTourIndex] = useState(0);
    const [showTourOffer, setShowTourOffer] = useState(false);
    const [tourAnnouncement, setTourAnnouncement] = useState("");

    // Detect ?tour=bridge (from Step 7), ?tour=studio (standalone), or first-visit offer.
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const tourParam = params.get("tour");
        if (tourParam === "bridge") {
            setBridgeContext(true);
            setTourMode("bridge");
            setTourActive(true);
            setTourIndex(0);
            setShowTourOffer(false);
            return;
        }
        if (tourParam === "studio") {
            markStudioTourOfferSeen();
            setTourMode("studio");
            setTourActive(true);
            setTourIndex(0);
            setShowTourOffer(false);
            return;
        }
        if (!hasSeenStudioTourOffer()) {
            setShowTourOffer(true);
        }
    }, []);

    // Switch Studio tab to match the active tour step (including compact screens).
    useEffect(() => {
        if (!tourActive) return;
        const step = STUDIO_TOUR_STEPS[tourIndex];
        if (!step) return;
        const isWide = window.matchMedia("(min-width: 1024px)").matches;
        if (step.id === "code") {
            setTool(isWide ? "preview" : "code");
        } else if (step.id === "preview") {
            setTool("seeds");
        } else if (step.id === "checks") {
            setTool("checks");
        } else if (step.id === "params") {
            setTool("params");
        } else if (step.id === "drafts") {
            setTool("preview");
        }
        setTourAnnouncement(
            `Studio tour step ${tourIndex + 1} of ${STUDIO_TOUR_STEPS.length}: ${step.title}`,
        );
    }, [tourActive, tourIndex]);

    const activeTourTarget = tourActive ? (STUDIO_TOUR_STEPS[tourIndex]?.id ?? null) : null;

    const handleStartStandaloneTour = useCallback(() => {
        markStudioTourOfferSeen();
        setShowTourOffer(false);
        setTourMode("studio");
        setTourIndex(0);
        setTourActive(true);
    }, []);

    const handleDismissTourOffer = useCallback(() => {
        markStudioTourOfferSeen();
        setShowTourOffer(false);
    }, []);

    const handleFinishTour = useCallback(() => {
        if (tourMode === "bridge") {
            updateBridgeProgress((cur) => {
                const prev7 = cur.spans[7] ?? emptySpanProgress();
                return {
                    ...cur,
                    lastSpan: 7,
                    spans: {
                        ...cur.spans,
                        7: {
                            ...prev7,
                            ticks: { ...prev7.ticks, "s7-tour": true },
                            flags: { ...prev7.flags, tourCompleted: true },
                        },
                    },
                };
            });
            setTourActive(false);
            router.push("/bridge/7");
            return;
        }
        setTourActive(false);
        setTourAnnouncement("Tour finished.");
    }, [router, tourMode]);

    const handleEndTour = useCallback(() => {
        setTourActive(false);
        setTourAnnouncement("Studio tour ended.");
    }, []);

    // Code has its own column from lg up, so the tab is offered only below it.
    // Widening the window while that tab is open would otherwise leave the
    // panel showing nothing, since the pane it selects is hidden at that size.
    useEffect(() => {
        const wide = window.matchMedia("(min-width: 1024px)");
        const snap = () => setTool((t) => (wide.matches && t === "code" ? "preview" : t));
        snap();
        wide.addEventListener("change", snap);
        return () => wide.removeEventListener("change", snap);
    }, []);

    // The draft still holds the last valid declaration, so publishing now would
    // publish a value the artist is in the middle of replacing.
    const handlePublish = () => {
        if (declaration.errors.length === 0) {
            setShowPreflight(true);
            return;
        }
        setTool("params");
        window.setTimeout(
            () => document.querySelector<HTMLElement>("[data-param-errors]")?.focus(),
            0,
        );
    };

    const handlePreflightPassed = useCallback(async () => {
        await persistNow({ preflightPassedHtml: draft.html });
        setShowPreflight(false);
        router.push(`/studio/${draft.id}/publish`);
    }, [draft.html, draft.id, persistNow, router]);

    return (
        // Full height, not a column of content. This is a workbench.
        <div className="flex h-[calc(100vh-5rem)] flex-col">
            <h1 className="sr-only">Studio: {draft.name || "Untitled"}</h1>
            <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
                {tourAnnouncement}
            </div>

            {bridgeContext && (
                <BridgeStudioBar
                    tourActive={tourActive}
                    onResumeTour={() => {
                        setTourMode("bridge");
                        setTourIndex(0);
                        setTourActive(true);
                    }}
                />
            )}

            {!bridgeContext && showTourOffer && !tourActive && (
                <StudioTourBanner
                    onStartTour={handleStartStandaloneTour}
                    onDismiss={handleDismissTourOffer}
                />
            )}

            <header
                data-tour-target="drafts"
                className={`flex shrink-0 flex-wrap items-center justify-between gap-4 border-b border-border px-4 py-3 ${
                    activeTourTarget === "drafts"
                        ? "bg-alea-600/10 ring-2 ring-inset ring-alea-600"
                        : ""
                }`}
            >
                <div className="min-w-0">
                    <input
                        value={draft.name}
                        onChange={(e) => update({ name: e.target.value })}
                        className="w-full max-w-sm bg-transparent text-lg font-semibold tracking-tight outline-none"
                        aria-label="Draft name"
                    />
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        {kind.label}
                        {" · "}
                        {saved ? "Saved in this browser" : "Saving…"}
                    </p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={handleStartStandaloneTour}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-accent coarse-touch-target"
                    >
                        <Compass size={14} aria-hidden />
                        Tour
                    </button>

                    <Link
                        href="/studio"
                        className="inline-flex min-h-[38px] items-center rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-accent coarse-touch-target"
                    >
                        Drafts
                    </Link>

                    <button
                        type="button"
                        onClick={() =>
                            downloadText(`${draft.name || "generator"}.html`, draft.html)
                        }
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-accent coarse-touch-target"
                    >
                        <Download size={14} aria-hidden />
                        Export
                    </button>

                    <button
                        type="button"
                        onClick={handlePublish}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-alea-600 px-4 py-2 text-sm font-medium text-white hover:bg-alea-700 coarse-touch-target"
                    >
                        Publish
                        <ArrowRight size={14} aria-hidden />
                    </button>
                </div>
            </header>

            <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
                {/* The code keeps its own column on a wide screen. On a narrow
                    one it is a tab like everything else, because stacking a
                    code editor above a preview above a panel gives all three
                    too little and makes the page a scroll. */}
                <section
                    data-tour-target="code"
                    className={`hidden min-h-0 flex-col border-border lg:flex lg:w-1/2 lg:border-r ${
                        activeTourTarget === "code" ? "ring-2 ring-inset ring-alea-600" : ""
                    }`}
                    aria-label="Generator source"
                >
                    <CodePane value={draft.html} onChange={setHtml} onReplace={setHtml} />
                </section>

                <section
                    data-tour-target="workspace"
                    className={`flex min-h-0 flex-1 flex-col lg:w-1/2 ${
                        activeTourTarget === "preview" ||
                        activeTourTarget === "checks" ||
                        activeTourTarget === "params" ||
                        (activeTourTarget === "code" && tool === "code")
                            ? "ring-2 ring-inset ring-alea-600"
                            : ""
                    }`}
                    aria-label="Workspace"
                >
                    {/* One row of tabs owning one area. The preview used to be
                        pinned above them, which left every panel a strip at the
                        bottom of the column and put the parameters below the
                        fold on a laptop. A panel that needs to show the work
                        renders it: the seed grid does, checks does, and the
                        parameters panel does, because tuning a control you
                        cannot see the effect of is the one thing it must not
                        ask of anybody. */}
                    <nav
                        className="flex shrink-0 gap-1 overflow-x-auto border-b border-border px-2"
                        aria-label="Workspace panels"
                    >
                        {TOOLS.map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => setTool(t.id)}
                                aria-current={tool === t.id ? "true" : undefined}
                                className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors ${
                                    t.id === "code" ? "lg:hidden " : ""
                                }${
                                    tool === t.id
                                        ? "border-alea-600 font-medium text-foreground"
                                        : "border-transparent text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                {t.label}
                                {t.id === "params" && params.length > 0 && (
                                    <span className="ml-1.5 text-xs text-muted-foreground">
                                        {params.length}
                                    </span>
                                )}
                                {t.id === "details" && (
                                    <>
                                        <span
                                            aria-hidden="true"
                                            className={`ml-1.5 inline-block h-2 w-2 rounded-full ${
                                                detailsStatus.complete
                                                    ? "bg-success"
                                                    : "bg-destructive"
                                            }`}
                                            title={
                                                detailsStatus.complete
                                                    ? "Details complete"
                                                    : "Details incomplete"
                                            }
                                        />
                                        <span className="sr-only">
                                            {detailsStatus.complete
                                                ? " (Details complete)"
                                                : " (Details incomplete)"}
                                        </span>
                                    </>
                                )}
                            </button>
                        ))}
                    </nav>

                    {/* The seed belongs to whatever is drawing, so it sits with
                        the panels that draw and stays out of the way of the
                        ones that do not. */}
                    {(tool === "preview" || tool === "params") && (
                        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-3 py-2">
                            <code
                                className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground"
                                title={draft.seed}
                            >
                                {draft.seed}
                            </code>
                            <button
                                type="button"
                                onClick={rollSeed}
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs hover:bg-accent"
                            >
                                <Dice5 size={12} aria-hidden />
                                New seed
                            </button>
                        </div>
                    )}

                    {tool === "code" ? (
                        <div className="flex min-h-0 flex-1 flex-col lg:hidden">
                            <CodePane value={draft.html} onChange={setHtml} onReplace={setHtml} />
                        </div>
                    ) : (
                        <div
                            tabIndex={0}
                            className="min-h-0 flex-1 overflow-auto p-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-alea-600"
                        >
                            {(tool === "preview" || tool === "params") && (
                                <div
                                    className={`relative mx-auto aspect-square w-full overflow-hidden rounded-lg border border-border ${
                                        tool === "params"
                                            ? "max-w-[min(100%,38vh)]"
                                            : "max-w-[min(100%,70vh)]"
                                    }`}
                                >
                                    {!depsReady ? (
                                        <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
                                            Loading{" "}
                                            {declaredIn(draft.html).join(", ") || "libraries"}…
                                        </p>
                                    ) : (
                                        <Frame
                                            html={draft.html}
                                            seed={draft.seed}
                                            params={params}
                                            values={values}
                                            deps={deps}
                                            onError={setError}
                                        />
                                    )}
                                </div>
                            )}

                            {depsError && (
                                <p className="mt-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs">
                                    {depsError}
                                </p>
                            )}

                            {error && (
                                <p className="mt-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 font-mono text-xs">
                                    {error}
                                </p>
                            )}

                            {tool === "preview" && (
                                <p className="mt-4 text-xs text-muted-foreground">
                                    Edit the code and this redraws. The seed stays put until you
                                    change it.
                                </p>
                            )}

                            {tool === "seeds" && (
                                <SeedGrid
                                    deps={deps}
                                    html={draft.html}
                                    baseSeed={draft.seed}
                                    params={params}
                                    values={values}
                                    onPick={(seed) => {
                                        update({ seed });
                                        setTool("preview");
                                    }}
                                />
                            )}

                            {tool === "params" && (
                                <div className="mt-4">
                                    <ParamsPanel
                                        specs={params}
                                        declaration={declaration}
                                        values={resolveParams(params, values)}
                                        onValuesChange={setValues}
                                    />
                                </div>
                            )}

                            {tool === "details" && (
                                <MetadataPanel
                                    draft={draft}
                                    params={params}
                                    deps={deps}
                                    depsReady={depsReady}
                                    depsError={depsError}
                                    onUpdate={update}
                                />
                            )}

                            {tool === "libraries" && (
                                <LibraryPicker html={draft.html} onChange={setHtml} />
                            )}

                            {tool === "checks" && (
                                <Checks
                                    deps={deps}
                                    html={draft.html}
                                    seed={draft.seed}
                                    params={params}
                                    values={values}
                                    showModeToggle
                                    onCompleted={(passed) => {
                                        if (passed) {
                                            void persistNow({ preflightPassedHtml: draft.html });
                                        }
                                    }}
                                />
                            )}

                            {tool === "cost" && <Cost html={draft.html} />}
                        </div>
                    )}
                </section>
            </div>

            {tourActive && (
                <StudioTour
                    stepIndex={tourIndex}
                    onBack={() => setTourIndex((i) => Math.max(0, i - 1))}
                    onNext={() =>
                        setTourIndex((i) => Math.min(STUDIO_TOUR_STEPS.length - 1, i + 1))
                    }
                    onFinish={handleFinishTour}
                    onEnd={handleEndTour}
                />
            )}

            <PreflightModal
                open={showPreflight}
                draft={draft}
                params={params}
                values={values}
                deps={deps}
                onClose={() => setShowPreflight(false)}
                onProceed={handlePreflightPassed}
            />
        </div>
    );
}
