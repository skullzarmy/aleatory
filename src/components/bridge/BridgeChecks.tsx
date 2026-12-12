"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Info } from "lucide-react";
import { CheckStatusIcon } from "@/components/studio/Checks";
import {
    BRIDGE_QUICK_CHECKS_NOTE,
    evaluateBridgeChecks,
    type BridgeCheckResult,
} from "@/lib/bridge-checks";
import { BRIDGE_PLAIN_CHECKS } from "@/lib/bridge-content";
import { COST_PER_BYTE, ORIGINATION_OVERHEAD_BYTES } from "@/lib/plan";
import { formatTez } from "@/lib/utils";

/**
 * Instant static code checks for Bridge span pages, updated 300ms after edits settle.
 */
export function BridgeChecks({
    html,
    onCaptureChange,
    onCheckChange,
}: {
    html: string;
    onCaptureChange?: (passing: boolean) => void;
    onCheckChange?: (checkName: string, passing: boolean) => void;
}) {
    const [results, setResults] = useState<BridgeCheckResult[]>(() => evaluateBridgeChecks(html));
    const evaluatedHtmlRef = useRef(html);
    const prevPassingRef = useRef<Record<string, boolean>>({});
    const callbacksRef = useRef({ onCaptureChange, onCheckChange });
    callbacksRef.current = { onCaptureChange, onCheckChange };

    // Notify capture state and status transitions whenever evaluated results update.
    useEffect(() => {
        const prev = prevPassingRef.current;
        const next: Record<string, boolean> = {};
        for (const item of results) {
            const passing = item.status === "pass";
            if (item.id in prev && prev[item.id] !== passing) {
                callbacksRef.current.onCheckChange?.(item.label, passing);
            }
            next[item.id] = passing;
        }
        prevPassingRef.current = next;
        callbacksRef.current.onCaptureChange?.(Boolean(next.capture));
    }, [results]);

    // Re-evaluate 300ms after the learner stops editing.
    useEffect(() => {
        if (html === evaluatedHtmlRef.current) return;
        const timer = window.setTimeout(() => {
            evaluatedHtmlRef.current = html;
            setResults(evaluateBridgeChecks(html));
        }, 300);
        return () => window.clearTimeout(timer);
    }, [html]);

    const estimatedTez = useMemo(() => {
        const bytes = new TextEncoder().encode(html).length;
        const mutez = (ORIGINATION_OVERHEAD_BYTES + bytes) * COST_PER_BYTE;
        return formatTez(mutez);
    }, [html]);

    return (
        <div className="space-y-3">
            <p className="text-xs text-muted-foreground sm:text-sm">
                Checks test your piece against the three rules.
            </p>

            <ul className="divide-y divide-border rounded-lg border border-border bg-card-background">
                {results.map((item) => (
                    <li key={item.id} className="flex items-start gap-3 px-4 py-3">
                        <CheckStatusIcon status={item.status} />
                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-sm font-medium text-foreground">
                                    {item.label}
                                </span>
                                <span
                                    className={`text-xs font-semibold ${
                                        item.status === "pass"
                                            ? "text-emerald-700 dark:text-emerald-400"
                                            : "text-red-700 dark:text-red-400"
                                    }`}
                                >
                                    {item.status === "pass" ? "Passing" : "Needs attention"}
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

            <p className="text-xs leading-relaxed text-muted-foreground">
                {BRIDGE_QUICK_CHECKS_NOTE}
            </p>
        </div>
    );
}
