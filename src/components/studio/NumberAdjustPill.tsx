"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";
import {
    clampDraggedNumber,
    formatEditedNumber,
    stepNumericValue,
    type ActiveNumberTarget,
} from "./editorExtensions";

function sliderBounds(value: number, startValue: number, isDecimal: boolean) {
    const floor = startValue >= 0 ? 0 : Math.min(value, startValue) - (isDecimal ? 10 : 500);
    if (isDecimal) {
        return {
            min: floor,
            max: Math.max(1, Math.ceil(Math.max(value, startValue) * 2)),
        };
    }
    return {
        min: floor,
        max: Math.max(1000, Math.ceil(Math.max(value, startValue) * 2)),
    };
}

/**
 * Floating adjust pill shown above (or below) the editable number under the cursor.
 * Never steals editor focus during stepping or dragging, so typing continues uninterrupted.
 */
export function NumberAdjustPill({
    target,
    editorView,
    containerRef,
    onStep,
    onSetValue,
    onDragStateChange,
    onDismiss,
}: {
    target: ActiveNumberTarget;
    editorView: EditorView | null;
    containerRef: React.RefObject<HTMLDivElement | null>;
    onStep: (dir: 1 | -1, big: boolean) => void;
    onSetValue: (nextValue: number) => void;
    onDragStateChange?: (dragging: boolean) => void;
    onDismiss: () => void;
}) {
    const pillRef = useRef<HTMLDivElement>(null);
    const stripRef = useRef<HTMLDivElement>(null);
    const [pos, setPos] = useState<{ top: number; left: number; visible: boolean }>({
        top: 0,
        left: 8,
        visible: false,
    });

    // Latest refs for hold-to-repeat intervals and drag handlers.
    const onStepRef = useRef(onStep);
    const onSetValueRef = useRef(onSetValue);
    const targetRef = useRef(target);
    onStepRef.current = onStep;
    onSetValueRef.current = onSetValue;
    targetRef.current = target;

    const repeatDelayRef = useRef<number | null>(null);
    const repeatIntervalRef = useRef<number | null>(null);
    const activeTouchPointersRef = useRef<Set<number>>(new Set());
    const dragRef = useRef<{
        pointerId: number;
        startX: number;
        startVal: number;
        floorStartVal: number;
        isDecimal: boolean;
        dragging: boolean;
    } | null>(null);

    const stopRepeat = useCallback(() => {
        if (repeatDelayRef.current !== null) {
            window.clearTimeout(repeatDelayRef.current);
            repeatDelayRef.current = null;
        }
        if (repeatIntervalRef.current !== null) {
            window.clearInterval(repeatIntervalRef.current);
            repeatIntervalRef.current = null;
        }
    }, []);

    useEffect(() => () => stopRepeat(), [stopRepeat]);

    const updatePosition = useCallback(() => {
        const container = containerRef.current;
        const pill = pillRef.current;
        if (!editorView || !container || !pill) return;

        const docLen = editorView.state.doc.length;
        const from = Math.max(0, Math.min(target.from, docLen));
        const to = Math.max(from, Math.min(target.to, docLen));
        const startCoords = editorView.coordsAtPos(from);
        const endCoords = editorView.coordsAtPos(to) ?? startCoords;
        if (!startCoords || !endCoords) {
            setPos((prev) => (prev.visible ? { ...prev, visible: false } : prev));
            return;
        }

        const cRect = container.getBoundingClientRect();
        const inView =
            startCoords.bottom >= cRect.top &&
            startCoords.top <= cRect.bottom &&
            endCoords.right >= cRect.left &&
            startCoords.left <= cRect.right;

        if (!inView) {
            setPos((prev) => (prev.visible ? { ...prev, visible: false } : prev));
            return;
        }

        const pillW = pill.offsetWidth || 128;
        const pillH = pill.offsetHeight || 34;
        const gap = 6;
        const pad = 8;

        const numCenterX = (startCoords.left + endCoords.right) / 2 - cRect.left;
        const clampedLeft = Math.max(
            pad,
            Math.min(numCenterX - pillW / 2, Math.max(pad, cRect.width - pillW - pad)),
        );

        const aboveTop = startCoords.top - cRect.top - pillH - gap;
        const belowTop = startCoords.bottom - cRect.top + gap;
        const top =
            aboveTop >= pad
                ? aboveTop
                : Math.min(belowTop, Math.max(pad, cRect.height - pillH - pad));

        setPos({ top, left: clampedLeft, visible: true });
    }, [editorView, containerRef, target.from, target.to]);

    useLayoutEffect(() => {
        updatePosition();
        const raf = window.requestAnimationFrame(updatePosition);
        const container = containerRef.current;
        const scroller = editorView?.scrollDOM;
        const onScrollOrResize = () => updatePosition();

        scroller?.addEventListener("scroll", onScrollOrResize, { passive: true });
        container?.addEventListener("scroll", onScrollOrResize, { passive: true });
        window.addEventListener("resize", onScrollOrResize);
        return () => {
            window.cancelAnimationFrame(raf);
            scroller?.removeEventListener("scroll", onScrollOrResize);
            container?.removeEventListener("scroll", onScrollOrResize);
            window.removeEventListener("resize", onScrollOrResize);
        };
    }, [updatePosition, containerRef, editorView]);

    const startRepeat = (dir: 1 | -1, big: boolean) => {
        stopRepeat();
        onStepRef.current(dir, big);
        repeatDelayRef.current = window.setTimeout(() => {
            repeatIntervalRef.current = window.setInterval(() => {
                onStepRef.current(dir, big);
            }, 80);
        }, 400);
    };

    const formatted = formatEditedNumber(target.value, target.isDecimal);
    const bounds = sliderBounds(target.value, target.startValue, target.isDecimal);

    return (
        <div
            ref={pillRef}
            role="group"
            aria-label={`Adjust ${target.varName}, currently ${formatted}`}
            data-alea-adjust-pill={target.varName}
            style={{
                top: `${pos.top}px`,
                left: `${pos.left}px`,
                visibility: pos.visible ? "visible" : "hidden",
            }}
            className="alea-adjust-pill absolute z-30 inline-flex items-center overflow-hidden rounded-lg border border-alea-600/70 bg-card-background text-foreground shadow-lg"
        >
            <button
                type="button"
                tabIndex={-1}
                aria-label={`Decrease ${target.varName}`}
                onMouseDown={(e) => e.preventDefault()}
                onPointerDown={(e) => {
                    if (e.pointerType === "mouse" && e.button !== 0) return;
                    e.preventDefault();
                    startRepeat(-1, e.shiftKey);
                }}
                onPointerUp={stopRepeat}
                onPointerCancel={stopRepeat}
                onPointerLeave={stopRepeat}
                onClick={(e) => {
                    // Keyboard activation only; pointer already stepped on pointerdown.
                    if (e.detail === 0) onStep(-1, e.shiftKey);
                }}
                className="alea-adjust-pill-btn inline-flex h-8 w-8 items-center justify-center border-r border-border text-sm font-semibold text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-alea-600"
            >
                <span aria-hidden="true">−</span>
            </button>

            <div
                ref={stripRef}
                role="slider"
                tabIndex={-1}
                aria-label={target.varName}
                aria-valuemin={bounds.min}
                aria-valuemax={bounds.max}
                aria-valuenow={target.value}
                aria-valuetext={formatted}
                data-alea-adjust-strip="1"
                onMouseDown={(e) => e.preventDefault()}
                onPointerDown={(e) => {
                    if (e.pointerType === "mouse" && e.button !== 0) return;
                    e.preventDefault();
                    if (e.pointerType === "touch") {
                        activeTouchPointersRef.current.add(e.pointerId);
                    }
                    if (!dragRef.current) {
                        const cur = targetRef.current;
                        dragRef.current = {
                            pointerId: e.pointerId,
                            startX: e.clientX,
                            startVal: cur.value,
                            floorStartVal: cur.startValue,
                            isDecimal: cur.isDecimal,
                            dragging: false,
                        };
                        try {
                            e.currentTarget.setPointerCapture(e.pointerId);
                        } catch {
                            // Ignore synthetic events without capture.
                        }
                    }
                }}
                onPointerMove={(e) => {
                    const drag = dragRef.current;
                    if (!drag || e.pointerId !== drag.pointerId) return;
                    const dx = e.clientX - drag.startX;
                    if (!drag.dragging) {
                        if (Math.abs(dx) < 3) return;
                        drag.dragging = true;
                        onDragStateChange?.(true);
                    }
                    e.preventDefault();
                    const big = e.shiftKey || activeTouchPointersRef.current.size >= 2;
                    const step = drag.isDecimal ? (big ? 0.1 : 0.01) : big ? 10 : 1;
                    const deltaSteps = Math.round(dx / 6);
                    const nextVal = clampDraggedNumber(
                        drag.floorStartVal,
                        drag.startVal + deltaSteps * step,
                    );
                    onSetValueRef.current(nextVal);
                }}
                onPointerUp={(e) => {
                    activeTouchPointersRef.current.delete(e.pointerId);
                    const drag = dragRef.current;
                    if (!drag || e.pointerId !== drag.pointerId) return;
                    const wasDragging = drag.dragging;
                    dragRef.current = null;
                    if (wasDragging) {
                        onDragStateChange?.(false);
                    } else {
                        // Plain click/tap on the strip focuses it so arrow keys can adjust it.
                        stripRef.current?.focus();
                    }
                    try {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {
                        // Ignore when not captured.
                    }
                }}
                onPointerCancel={(e) => {
                    activeTouchPointersRef.current.delete(e.pointerId);
                    const drag = dragRef.current;
                    if (!drag || e.pointerId !== drag.pointerId) return;
                    const wasDragging = drag.dragging;
                    dragRef.current = null;
                    if (wasDragging) onDragStateChange?.(false);
                }}
                onKeyDown={(e) => {
                    if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                        onDismiss();
                        return;
                    }
                    if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                        e.preventDefault();
                        const cur = targetRef.current;
                        onSetValue(
                            stepNumericValue(
                                cur.startValue,
                                cur.value,
                                -1,
                                cur.isDecimal,
                                e.shiftKey,
                            ),
                        );
                    } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                        e.preventDefault();
                        const cur = targetRef.current;
                        onSetValue(
                            stepNumericValue(
                                cur.startValue,
                                cur.value,
                                1,
                                cur.isDecimal,
                                e.shiftKey,
                            ),
                        );
                    }
                }}
                className="alea-adjust-pill-strip inline-flex h-8 min-w-[52px] cursor-ew-resize select-none items-center justify-center px-2.5 text-xs font-medium tracking-widest text-foreground transition-colors hover:bg-accent/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-alea-600"
            >
                <span aria-hidden="true">◂ ▸</span>
            </div>

            <button
                type="button"
                tabIndex={-1}
                aria-label={`Increase ${target.varName}`}
                onMouseDown={(e) => e.preventDefault()}
                onPointerDown={(e) => {
                    if (e.pointerType === "mouse" && e.button !== 0) return;
                    e.preventDefault();
                    startRepeat(1, e.shiftKey);
                }}
                onPointerUp={stopRepeat}
                onPointerCancel={stopRepeat}
                onPointerLeave={stopRepeat}
                onClick={(e) => {
                    if (e.detail === 0) onStep(1, e.shiftKey);
                }}
                className="alea-adjust-pill-btn inline-flex h-8 w-8 items-center justify-center border-l border-border text-sm font-semibold text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-alea-600"
            >
                <span aria-hidden="true">+</span>
            </button>
        </div>
    );
}
