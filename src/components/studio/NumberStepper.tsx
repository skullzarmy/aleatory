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
    openId,
    onChange,
    onDragStateChange,
    onClose,
}: {
    target: ActiveNumberTarget;
    openId: number;
    onChange: (nextValue: number) => void;
    onDragStateChange?: (dragging: boolean) => void;
    onClose: () => void;
}) {
    const sliderRef = useRef<HTMLInputElement>(null);
    const bounds = rangeBounds(target.value, target.isDecimal);
    const formatted = formatEditedNumber(target.value, target.isDecimal);

    useEffect(() => {
        sliderRef.current?.focus();
        const raf = window.requestAnimationFrame(() => {
            sliderRef.current?.focus();
        });
        return () => window.cancelAnimationFrame(raf);
    }, [openId]);

    const stepDelta = (dir: 1 | -1, big: boolean) => {
        const delta = target.isDecimal ? (big ? 0.1 : 0.01) : big ? 10 : 1;
        const raw = target.value + dir * delta;
        const next = bounds.min >= 0 ? Math.max(bounds.min, raw) : raw;
        onChange(next);
    };

    return (
        <div
            role="region"
            aria-label={`Adjust ${target.varName}, currently ${formatted}`}
            onKeyDown={(e) => {
                if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    onClose();
                }
            }}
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
                    ref={sliderRef}
                    type="range"
                    aria-label={target.varName}
                    min={bounds.min}
                    max={bounds.max}
                    step={bounds.step}
                    value={Math.min(bounds.max, Math.max(bounds.min, target.value))}
                    onPointerDown={() => onDragStateChange?.(true)}
                    onPointerUp={() => onDragStateChange?.(false)}
                    onPointerCancel={() => onDragStateChange?.(false)}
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
