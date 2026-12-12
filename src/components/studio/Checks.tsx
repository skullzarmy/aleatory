"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Circle, Info, Loader2 } from "lucide-react";
import type { ParamSpec } from "@/lib/params";
import { executeChecks, INITIAL_CHECKS, type Check, type CheckStatus } from "@/lib/checks";
import {
    checksKey,
    createAutoRunController,
    diffCheckPassingChanges,
    type PlainCheckId,
} from "@/lib/checks-autorun";
import { BRIDGE_PLAIN_CHECKS } from "@/lib/bridge-content";
import { COST_PER_BYTE, ORIGINATION_OVERHEAD_BYTES } from "@/lib/plan";
import { formatTez } from "@/lib/utils";

function plainCopyFor(id: PlainCheckId, status: CheckStatus): { label: string; detail: string } {
    const entry = BRIDGE_PLAIN_CHECKS[id];
    if (status === "pass" || status === "warn") {
        return { label: entry.label, detail: entry.passing };
    }
    if (status === "fail") {
        return { label: entry.label, detail: entry.failing };
    }
    return { label: entry.label, detail: entry.passing };
}

function statusWord(status: CheckStatus): string {
    if (status === "pass" || status === "warn") return "Passing";
    if (status === "fail") return "Needs attention";
    if (status === "running") return "Checking";
    return "Not checked";
}

export function Checks({
    html,
    seed,
    params,
    values,
    deps,
    plainLanguage = false,
    showModeToggle = false,
    autoRun = false,
    onCompleted,
    onResults,
    onCheckChange,
}: {
    html: string;
    seed: string;
    params: ParamSpec[];
    values?: Record<string, unknown>;
    deps?: string[];
    plainLanguage?: boolean;
    showModeToggle?: boolean;
    autoRun?: boolean;
    onCompleted?: (passed: boolean) => void;
    onResults?: (checks: Check[]) => void;
    onCheckChange?: (checkName: string, passing: boolean) => void;
}) {
    const [checks, setChecks] = useState<Check[]>(INITIAL_CHECKS);
    const [running, setRunning] = useState(false);
    const [plainMode, setPlainMode] = useState(plainLanguage);
    const prevPassingRef = useRef<Record<string, boolean>>({});

    const callbacksRef = useRef({ onCompleted, onResults, onCheckChange });
    callbacksRef.current = { onCompleted, onResults, onCheckChange };

    useEffect(() => {
        setPlainMode(plainLanguage);
    }, [plainLanguage]);

    const estimatedTez = useMemo(() => {
        const bytes = new TextEncoder().encode(html).length;
        const mutez = (ORIGINATION_OVERHEAD_BYTES + bytes) * COST_PER_BYTE;
        return formatTez(mutez);
    }, [html]);

    const run = useCallback(async () => {
        setRunning(true);
        try {
            const results = await executeChecks({
                html,
                seed,
                params,
                values,
                deps,
                onUpdate: setChecks,
            });
            const { nextPassing, changes } = diffCheckPassingChanges(
                prevPassingRef.current,
                results,
            );
            prevPassingRef.current = nextPassing;
            for (const change of changes) {
                callbacksRef.current.onCheckChange?.(
                    BRIDGE_PLAIN_CHECKS[change.id].label,
                    change.passing,
                );
            }
            callbacksRef.current.onResults?.(results);
            const passed =
                results.length > 0 &&
                results.every((c) => c.status === "pass" || c.status === "warn");
            callbacksRef.current.onCompleted?.(passed);
        } finally {
            setRunning(false);
        }
    }, [html, seed, params, values, deps]);

    const runRef = useRef(run);
    runRef.current = run;

    const controllerRef = useRef<ReturnType<typeof createAutoRunController> | null>(null);
    if (!controllerRef.current) {
        controllerRef.current = createAutoRunController({
            debounceMs: 800,
            timer: {
                setTimeout: (fn, ms) => window.setTimeout(fn, ms),
                clearTimeout: (handle) => window.clearTimeout(handle as number),
            },
            onRun: async () => {
                await runRef.current();
            },
        });
    }

    useEffect(() => {
        const controller = controllerRef.current;
        controller?.mount();
        return () => controller?.dispose();
    }, []);

    const key = checksKey(html, seed);
    useEffect(() => {
        controllerRef.current?.sync(autoRun, key);
    }, [autoRun, key]);

    const plainItems = useMemo(() => {
        const ids: PlainCheckId[] = ["determinism", "network", "capture"];
        return ids.map((id) => {
            const found = checks.find((c) => c.id === id) ?? INITIAL_CHECKS[0];
            const copy = plainCopyFor(id, found.status);
            return {
                id,
                status: found.status,
                label: copy.label,
                detail: copy.detail,
            };
        });
    }, [checks]);

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground sm:text-sm">
                    {plainMode
                        ? "Checks test your piece against the three rules."
                        : "Checks run against the seed you have chosen."}
                </p>
                <div className="flex items-center gap-2">
                    {showModeToggle && (
                        <button
                            type="button"
                            aria-pressed={plainMode}
                            onClick={() => setPlainMode((v) => !v)}
                            className="rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-accent coarse-touch-target"
                        >
                            {plainMode ? "Technical details" : "Plain language"}
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => controllerRef.current?.runManual(key)}
                        disabled={running}
                        className="shrink-0 rounded-md bg-alea-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-alea-700 disabled:opacity-60 sm:text-sm coarse-touch-target"
                    >
                        {running ? "Running" : "Run checks"}
                    </button>
                </div>
            </div>

            {plainMode ? (
                <ul className="divide-y divide-border rounded-lg border border-border bg-card-background">
                    {plainItems.map((item) => (
                        <li key={item.id} className="flex items-start gap-3 px-4 py-3">
                            <CheckStatusIcon status={item.status} />
                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-sm font-medium text-foreground">
                                        {item.label}
                                    </span>
                                    <span
                                        className={`text-xs font-semibold ${
                                            item.status === "pass" || item.status === "warn"
                                                ? "text-emerald-700 dark:text-emerald-400"
                                                : item.status === "fail"
                                                  ? "text-red-700 dark:text-red-400"
                                                  : "text-muted-foreground"
                                        }`}
                                    >
                                        {statusWord(item.status)}
                                    </span>
                                </div>
                                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                                    {item.detail}
                                </p>
                            </div>
                        </li>
                    ))}
                    <li className="flex items-start gap-3 px-4 py-3">
                        <Info
                            className="mt-0.5 h-4 w-4 shrink-0 text-alea-700 dark:text-alea-300"
                            aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-sm font-medium text-foreground">
                                    {BRIDGE_PLAIN_CHECKS.cost.label}
                                </span>
                                <span className="text-xs font-semibold text-muted-foreground">
                                    Info
                                </span>
                            </div>
                            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                                {BRIDGE_PLAIN_CHECKS.cost.format(estimatedTez)}
                            </p>
                        </div>
                    </li>
                </ul>
            ) : (
                <ul className="divide-y divide-border rounded-lg border border-border">
                    {checks.map((c) => (
                        <li key={c.id} className="flex items-start gap-3 px-4 py-3">
                            <CheckStatusIcon status={c.status} />
                            <span className="min-w-0 flex-1">
                                <span className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-sm font-medium">{c.label}</span>
                                    <span
                                        className={`text-xs font-medium ${
                                            c.status === "pass" || c.status === "warn"
                                                ? "text-success"
                                                : c.status === "fail"
                                                  ? "text-destructive"
                                                  : "text-muted-foreground"
                                        }`}
                                    >
                                        {statusWord(c.status)}
                                    </span>
                                </span>
                                <span className="mt-0.5 block text-xs text-muted-foreground">
                                    {c.note ?? c.detail}
                                </span>
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

export function CheckStatusIcon({ status }: { status: CheckStatus }) {
    if (status === "pass" || status === "warn") {
        return <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />;
    }
    if (status === "fail") {
        return (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
        );
    }
    if (status === "running") {
        return (
            <Loader2
                className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-warning"
                aria-hidden="true"
            />
        );
    }
    return <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
}

export function CheckMark({ status }: { status: CheckStatus }) {
    return <CheckStatusIcon status={status} />;
}
