/**
 * Pure auto-run scheduler and status-change differ for Studio/Bridge Checks.
 * Keyed strictly to (html, seed) so parent re-renders or new callback identities
 * never restart checks.
 */
import type { Check, CheckStatus } from "./checks";

export type PlainCheckId = "determinism" | "network" | "capture";

export function isPassingStatus(status: CheckStatus): boolean {
    return status === "pass" || status === "warn";
}

export function checksKey(html: string, seed: string): string {
    return `${seed}\0${html}`;
}

/**
 * Returns checks whose passing state changed between completed runs.
 * The first completed run seeds the baseline and emits no announcements.
 */
export function diffCheckPassingChanges(
    prevPassing: Record<string, boolean>,
    results: readonly Check[],
): { nextPassing: Record<string, boolean>; changes: { id: PlainCheckId; passing: boolean }[] } {
    const nextPassing = { ...prevPassing };
    const changes: { id: PlainCheckId; passing: boolean }[] = [];

    for (const item of results) {
        if (item.id !== "determinism" && item.id !== "network" && item.id !== "capture") continue;
        if (item.status !== "pass" && item.status !== "warn" && item.status !== "fail") continue;
        const passing = isPassingStatus(item.status);
        if (item.id in prevPassing && prevPassing[item.id] !== passing) {
            changes.push({ id: item.id, passing });
        }
        nextPassing[item.id] = passing;
    }

    return { nextPassing, changes };
}

export interface AutoRunTimer {
    setTimeout: (fn: () => void, ms: number) => unknown;
    clearTimeout: (handle: unknown) => void;
}

/**
 * Coordinates auto-run execution:
 * - Runs once immediately on initial enablement.
 * - Subsequent code/seed changes run once after `debounceMs` (800ms) idle.
 * - Never re-runs when the current key matches the last completed run.
 * - While a run is in progress, waits for completion and then runs once more
 *   only if the key changed in the meantime.
 */
export function createAutoRunController({
    debounceMs = 800,
    timer,
    onRun,
}: {
    debounceMs?: number;
    timer: AutoRunTimer;
    onRun: (key: string) => Promise<void>;
}) {
    let enabled = false;
    let currentKey: string | null = null;
    let lastCompletedKey: string | null = null;
    let inFlight = false;
    let hasStartedOnce = false;
    let pendingHandle: unknown = null;
    let disposed = false;

    const clearPending = () => {
        if (pendingHandle !== null) {
            timer.clearTimeout(pendingHandle);
            pendingHandle = null;
        }
    };

    const executeForKey = async (keyToRun: string) => {
        if (disposed) return;
        inFlight = true;
        hasStartedOnce = true;
        try {
            await onRun(keyToRun);
            lastCompletedKey = keyToRun;
        } finally {
            inFlight = false;
            if (!disposed && enabled && currentKey !== null && currentKey !== lastCompletedKey) {
                schedule(debounceMs);
            }
        }
    };

    const schedule = (delayMs: number) => {
        clearPending();
        if (disposed || !enabled || currentKey === null) return;
        if (currentKey === lastCompletedKey || inFlight) return;
        if (delayMs <= 0) {
            void executeForKey(currentKey);
            return;
        }
        const scheduledKey = currentKey;
        pendingHandle = timer.setTimeout(() => {
            pendingHandle = null;
            if (disposed || !enabled || inFlight) return;
            if (currentKey === null || currentKey === lastCompletedKey) return;
            void executeForKey(currentKey === scheduledKey ? scheduledKey : currentKey);
        }, delayMs);
    };

    return {
        sync(nextEnabled: boolean, nextKey: string) {
            const keyChanged = currentKey !== nextKey;
            enabled = nextEnabled;
            currentKey = nextKey;

            if (!enabled) {
                clearPending();
                return;
            }
            if (currentKey === lastCompletedKey) {
                clearPending();
                return;
            }
            if (inFlight) {
                clearPending();
                return;
            }
            if (!hasStartedOnce) {
                schedule(0);
            } else if (keyChanged || pendingHandle === null) {
                schedule(debounceMs);
            }
        },
        runManual(key: string) {
            currentKey = key;
            clearPending();
            if (inFlight) return;
            void executeForKey(key);
        },
        mount() {
            disposed = false;
        },
        dispose() {
            disposed = true;
            clearPending();
        },
    };
}
