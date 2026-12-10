"use client";

import { useEffect, useId, useRef, useState } from "react";
import { BRIDGE_GLOSSARY_MAP, type GlossaryTermId } from "@/lib/bridge-content";

/**
 * Interactive glossary term button that opens a hoverable, focusable,
 * Escape-dismissible definition popover (WCAG 1.4.13).
 */
export function GlossaryTerm({ termId, label }: { termId: GlossaryTermId; label: string }) {
    const entry = BRIDGE_GLOSSARY_MAP[termId];
    const [open, setOpen] = useState(false);
    const [pinned, setPinned] = useState(false);
    const wrapRef = useRef<HTMLSpanElement>(null);
    const popoverId = useId();
    const closeTimer = useRef<number | null>(null);

    const cancelClose = () => {
        if (closeTimer.current !== null) {
            window.clearTimeout(closeTimer.current);
            closeTimer.current = null;
        }
    };

    const scheduleClose = () => {
        if (pinned) return;
        cancelClose();
        closeTimer.current = window.setTimeout(() => setOpen(false), 140);
    };

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setOpen(false);
                setPinned(false);
            }
        };
        const onPointerDown = (e: PointerEvent) => {
            if (!wrapRef.current?.contains(e.target as Node)) {
                setOpen(false);
                setPinned(false);
            }
        };
        window.addEventListener("keydown", onKey);
        window.addEventListener("pointerdown", onPointerDown);
        return () => {
            window.removeEventListener("keydown", onKey);
            window.removeEventListener("pointerdown", onPointerDown);
        };
    }, [open]);

    useEffect(() => () => cancelClose(), []);

    return (
        <span
            ref={wrapRef}
            className="relative inline-block"
            onMouseEnter={() => {
                cancelClose();
                setOpen(true);
            }}
            onMouseLeave={scheduleClose}
        >
            <button
                type="button"
                aria-expanded={open}
                aria-controls={open ? popoverId : undefined}
                onClick={() => {
                    cancelClose();
                    setPinned((prev) => {
                        const next = !prev;
                        setOpen(next);
                        return next;
                    });
                }}
                onFocus={() => {
                    cancelClose();
                    setOpen(true);
                }}
                onBlur={(e) => {
                    if (!wrapRef.current?.contains(e.relatedTarget as Node)) {
                        setOpen(false);
                        setPinned(false);
                    }
                }}
                className="inline rounded-sm font-medium text-alea-700 underline decoration-dotted decoration-alea-600/80 underline-offset-4 hover:text-alea-600 dark:text-alea-300 dark:hover:text-alea-200"
            >
                {label}
            </button>

            {open && (
                <span
                    id={popoverId}
                    role="note"
                    onMouseEnter={cancelClose}
                    onMouseLeave={scheduleClose}
                    className="absolute left-0 top-full z-50 mt-1.5 block w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-card-background p-3 text-left text-xs leading-relaxed text-foreground shadow-lg"
                >
                    <strong className="block font-semibold text-foreground">{entry.term}:</strong>{" "}
                    <span className="text-muted-foreground">{entry.definition}</span>
                </span>
            )}
        </span>
    );
}
