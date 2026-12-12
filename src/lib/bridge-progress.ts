/**
 * Local browser persistence for The Bridge progress, step ticks, quizzes,
 * editor tips, and Step 7 workspace draft reference (wrapped in try/catch).
 */
import { BRIDGE_TOTAL_SPANS, type BridgeTemplateId } from "./bridge-content";
import { EMPTY_INTERACTION_FLAGS, type BridgeInteractionFlags } from "./bridge-detect";

const STORAGE_KEY = "aleatory:bridge:v1";

export interface BridgeSpanProgress {
    ticks: Record<string, boolean>;
    skipped: boolean;
    quizAnswer: string | null;
    flags: BridgeInteractionFlags;
    /** Saved HTML for this span so returning preserves edits. */
    html?: string;
    /** Sketch captured on first entry to Step 6 for "Start this step over". */
    entryHtml?: string;
    seed?: string;
}

export interface BridgeProgressState {
    spans: Record<number, BridgeSpanProgress>;
    /** Studio draft ID created in Step 7. */
    workspaceDraftId?: string;
    /** Starter template chosen in Step 7. */
    workspaceTemplate?: BridgeTemplateId;
    /** Last active span number for "Continue step N". */
    lastSpan?: number;
    swatchTipDismissed: boolean;
    numberTipDismissed: boolean;
}

export function emptySpanProgress(): BridgeSpanProgress {
    return {
        ticks: {},
        skipped: false,
        quizAnswer: null,
        flags: { ...EMPTY_INTERACTION_FLAGS },
    };
}

export function emptyProgress(): BridgeProgressState {
    return {
        spans: {},
        swatchTipDismissed: false,
        numberTipDismissed: false,
    };
}

export function loadBridgeProgress(): BridgeProgressState {
    if (typeof window === "undefined") return emptyProgress();
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return emptyProgress();
        const parsed = JSON.parse(raw) as Partial<BridgeProgressState>;
        return {
            ...emptyProgress(),
            ...parsed,
            spans: parsed.spans ?? {},
        };
    } catch {
        return emptyProgress();
    }
}

export function saveBridgeProgress(state: BridgeProgressState): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
        // Storage unavailable in private browsing or restricted mode.
    }
}

export function updateBridgeProgress(
    updater: (current: BridgeProgressState) => BridgeProgressState,
): BridgeProgressState {
    const next = updater(loadBridgeProgress());
    saveBridgeProgress(next);
    return next;
}

export type BridgeSpanStatus = "Not started" | "In progress" | "Done";

export function getSpanStatus(
    progress: BridgeProgressState,
    spanNumber: number,
    requiredStepIds: readonly string[],
): BridgeSpanStatus {
    const sp = progress.spans[spanNumber];
    if (!sp) return "Not started";
    if (sp.skipped) return "Done";
    const allDone =
        requiredStepIds.length > 0 && requiredStepIds.every((id) => Boolean(sp.ticks[id]));
    if (allDone) return "Done";
    const anyActivity =
        Object.values(sp.ticks).some(Boolean) ||
        sp.quizAnswer !== null ||
        Boolean(sp.html) ||
        sp.flags.openedShowMore ||
        sp.flags.openedCodeParts?.length > 0 ||
        sp.flags.workspaceDraftCreated ||
        sp.flags.tourCompleted ||
        sp.flags.downloadedStarterKit ||
        sp.flags.runningLocally;
    return anyActivity ? "In progress" : "Not started";
}

export function getResumeSpan(
    progress: BridgeProgressState,
    requiredIdsBySpan: Record<number, readonly string[]>,
): { started: boolean; nextStep: number } {
    let anyStarted = false;
    let firstIncomplete = 1;
    let foundIncomplete = false;

    for (let n = 1; n <= BRIDGE_TOTAL_SPANS; n++) {
        const status = getSpanStatus(progress, n, requiredIdsBySpan[n] ?? []);
        if (status !== "Not started") anyStarted = true;
        if (status !== "Done" && !foundIncomplete) {
            firstIncomplete = n;
            foundIncomplete = true;
        }
    }

    if (!anyStarted) return { started: false, nextStep: 1 };
    if (!foundIncomplete) return { started: true, nextStep: BRIDGE_TOTAL_SPANS };
    return { started: true, nextStep: firstIncomplete };
}

/**
 * Records the entry sketch on first entry to Step 6 (which opens the learner's
 * Step 5 sketch) so "Start this step over" restores that entry sketch.
 */
export function recordSpanEntrySketch(
    progress: BridgeProgressState,
    spanNumber: number,
    entryHtml: string,
): { nextProgress: BridgeProgressState; resolvedEntryHtml: string } {
    if (spanNumber !== 6) {
        return { nextProgress: progress, resolvedEntryHtml: entryHtml };
    }
    const existing = progress.spans[spanNumber] ?? emptySpanProgress();
    if (existing.entryHtml) {
        return { nextProgress: progress, resolvedEntryHtml: existing.entryHtml };
    }
    return {
        resolvedEntryHtml: entryHtml,
        nextProgress: {
            ...progress,
            spans: {
                ...progress.spans,
                [spanNumber]: {
                    ...existing,
                    entryHtml,
                },
            },
        },
    };
}

export function getSpanResetTarget(
    progress: BridgeProgressState,
    spanNumber: number,
    builtInStartHtml: string,
): string {
    if (spanNumber === 6) {
        return progress.spans[6]?.entryHtml ?? builtInStartHtml;
    }
    return builtInStartHtml;
}

export function applySpanReset(
    progress: BridgeProgressState,
    spanNumber: number,
    builtInStartHtml: string,
): { nextProgress: BridgeProgressState; resetHtml: string } {
    const resetHtml = getSpanResetTarget(progress, spanNumber, builtInStartHtml);
    const existing = progress.spans[spanNumber] ?? emptySpanProgress();
    const nextSpan: BridgeSpanProgress = {
        ...emptySpanProgress(),
        html: resetHtml,
        seed: existing.seed,
        ...(spanNumber === 6 && existing.entryHtml ? { entryHtml: existing.entryHtml } : {}),
    };
    return {
        resetHtml,
        nextProgress: {
            ...progress,
            spans: {
                ...progress.spans,
                [spanNumber]: nextSpan,
            },
        },
    };
}
