"use client";

import { useEffect, useRef } from "react";
import { Minus, Plus, X } from "lucide-react";
import { formatEditedNumber, type ActiveNumberTarget } from "./editorExtensions";

function rangeBounds(
    value: number,
    isDecimal: boolean,
): { min: number; max: number; step: number } {
    if (isDecimal) {
        if (value >= 0 && value <= 1) {
            return { min: 0, max: 1, step: 0.01 };
        }
        const span = Math.max(10, Math.abs(value) * 2);
        return { min: Math.min(0, value - span), max: value + span, step: 0.05 };
    }
    if (value >= 0 && value <= 1000) {
        const max = value <= 20 ? 30 : value <= 100 ? 250 : 1000;
        return { min: 0, max, step: 1 };
    }
    const span = Math.max(100, Math.abs(value) * 2);
    return { min: Math.min(0, value - span), max: value + span, step: 1 };
}

/**
 * Single-pointer and keyboard alternative to horizontal number dragging.
 */
export function NumberStepper({
    target,
    onChange,
    onClose,
}: {
    target: ActiveNumberTarget;
    onChange: (nextValue: number) => void;
    onClose: () => void;
}) {
    const closeRef = useRef<HTMLButtonElement>(null);
    const bounds = rangeBounds(target.value, target.isDecimal);
    const formatted = formatEditedNumber(target.value, target.isDecimal);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.preventDefault();
                onClose();
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    const stepDelta = (dir: 1 | -1, big: boolean) => {
        const delta = target.isDecimal ? (big ? 0.1 : 0.01) : big ? 10 : 1;
        onChange(target.value + dir * delta);
    };

    return (
        <div
            role="region"
            aria-label={`Adjust ${target.varName}, currently ${formatted}`}
            className="flex flex-wrap items-center gap-2 border-b border-border bg-card-background px-3 py-2 text-xs shadow-sm"
        >
            <span className="font-mono font-semibold text-foreground">
                {target.varName}: <span className="tabular-nums">{formatted}</span>
            </span>

            <div className="flex items-center gap-1.5">
                <button
                    type="button"
                    aria-label="Decrease"
                    onClick={(e) => stepDelta(-1, e.shiftKey)}
                    className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-border bg-background text-foreground hover:bg-accent coarse-touch-target"
                >
                    <Minus className="h-4 w-4" aria-hidden="true" />
                </button>

                <input
                    type="range"
                    aria-label={target.varName}
                    min={bounds.min}
                    max={bounds.max}
                    step={bounds.step}
                    value={Math.min(bounds.max, Math.max(bounds.min, target.value))}
                    onChange={(e) => onChange(Number(e.target.value))}
                    className="h-6 w-32 accent-alea-600 sm:w-44"
                />

                <button
                    type="button"
                    aria-label="Increase"
                    onClick={(e) => stepDelta(1, e.shiftKey)}
                    className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-border bg-background text-foreground hover:bg-accent coarse-touch-target"
                >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
            </div>

            <button
                ref={closeRef}
                type="button"
                aria-label="Close number adjuster"
                onClick={onClose}
                className="ml-auto inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground coarse-touch-target"
            >
                <X className="h-4 w-4" aria-hidden="true" />
            </button>
        </div>
    );
}
