"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CodeMirror, { type ReactCodeMirrorRef } from "@uiw/react-codemirror";
import { html as htmlLang } from "@codemirror/lang-html";
import { oneDark } from "@codemirror/theme-one-dark";
import { EditorView } from "@codemirror/view";
import { Upload, X } from "lucide-react";
import { useTheme } from "next-themes";
import { packageFromFile } from "@/lib/project";
import {
    buildBridgeEditorExtensions,
    dismissNumberPillEffect,
    findTargetLineOffset,
    formatEditedNumber,
    stepNumericValue,
    type ActiveNumberTarget,
    type EditorGutterBadge,
} from "./editorExtensions";
import { NumberAdjustPill } from "./NumberAdjustPill";

export interface EditorTipBanner {
    id: "swatch" | "number";
    label: string;
    body: string;
    onDismiss: () => void;
}

/**
 * The generator, open, on the left. Typing in it redraws the piece.
 *
 * Edits are debounced, because a generator is a whole document and half-typed
 * HTML is not valid HTML, so redrawing per keystroke shows the preview mostly
 * unfinished tags. Direct swatch picks and number drags commit live.
 */
const lightContrastTheme = EditorView.theme({
    "&": {
        backgroundColor: "#ffffff",
        color: "#17191c",
    },
    ".cm-gutters": {
        backgroundColor: "#f4f5f7",
        color: "#4b5263",
        borderRight: "1px solid #d4d7de",
    },
    ".cm-activeLine": {
        backgroundColor: "#f0f4ff",
    },
    ".cm-activeLineGutter": {
        backgroundColor: "#e6ecfc",
        color: "#17191c",
    },
});

const darkContrastTheme = EditorView.theme(
    {
        "&": {
            backgroundColor: "#16181e",
            color: "#f4f4f6",
        },
        ".cm-gutters": {
            backgroundColor: "#13151a",
            color: "#9aa5b8",
            borderRight: "1px solid #2b2f3a",
        },
        ".cm-activeLine": {
            backgroundColor: "#191c23",
        },
        ".cm-activeLineGutter": {
            backgroundColor: "#191c23",
            color: "#f4f4f6",
        },
    },
    { dark: true },
);

export function CodePane({
    value,
    onChange,
    onReplace,
    onDragStateChange,
    showToolbar = true,
    fontSize = 13,
    lineWrapping = false,
    setupEndMarker,
    highlightedVars,
    newLinePatterns,
    gutterBadges,
    codeFocusRequest,
    ariaLabel = "Generator code editor. Press Escape, then Tab, to leave the editor.",
    tips,
}: {
    value: string;
    /** Debounced for typing; immediate for swatch/number gestures. */
    onChange: (html: string) => void;
    /** A whole new document, from a file or a paste. Resets the buffer. */
    onReplace: (html: string) => void;
    /** Signals active number dragging so secondary thumbnails can defer updates. */
    onDragStateChange?: (dragging: boolean) => void;
    showToolbar?: boolean;
    fontSize?: number;
    lineWrapping?: boolean;
    setupEndMarker?: string;
    highlightedVars?: readonly string[];
    newLinePatterns?: readonly string[];
    gutterBadges?: readonly EditorGutterBadge[];
    codeFocusRequest?: { patterns: readonly string[]; nonce: number } | null;
    ariaLabel?: string;
    tips?: readonly EditorTipBanner[];
}) {
    const { resolvedTheme } = useTheme();
    const [domIsDark, setDomIsDark] = useState(true);
    const [buffer, setBuffer] = useState(value);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [activeNumber, setActiveNumber] = useState<ActiveNumberTarget | null>(null);
    const [numberAnnouncement, setNumberAnnouncement] = useState("");
    const file = useRef<HTMLInputElement>(null);
    const cmRef = useRef<ReactCodeMirrorRef>(null);
    const editorContainerRef = useRef<HTMLDivElement>(null);
    const exitSentinelRef = useRef<HTMLSpanElement>(null);
    const lastAnnounceTimeRef = useRef(0);
    const announceTimerRef = useRef<number | null>(null);

    useEffect(() => {
        const read = () => setDomIsDark(document.documentElement.classList.contains("dark"));
        read();
        const obs = new MutationObserver(read);
        obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
        return () => obs.disconnect();
    }, [resolvedTheme]);

    const isDark = domIsDark;

    useEffect(() => {
        setBuffer((prev) => {
            if (prev !== value) setActiveNumber(null);
            return value;
        });
    }, [value]);

    useEffect(() => {
        return () => {
            if (announceTimerRef.current !== null) {
                window.clearTimeout(announceTimerRef.current);
            }
        };
    }, []);

    useEffect(() => {
        if (buffer === value) return;
        const t = setTimeout(() => onChange(buffer), 350);
        return () => clearTimeout(t);
    }, [buffer, value, onChange]);

    const handleLiveCommit = useCallback(
        (docText: string) => {
            setBuffer(docText);
            onChange(docText);
        },
        [onChange],
    );

    const handleEscapeEditor = useCallback(() => {
        exitSentinelRef.current?.focus();
    }, []);

    const handleKeyboardNumberStep = useCallback((varName: string, formatted: string) => {
        const msg = `${varName} ${formatted}`;
        const now = Date.now();
        const elapsed = now - lastAnnounceTimeRef.current;
        if (announceTimerRef.current !== null) {
            window.clearTimeout(announceTimerRef.current);
            announceTimerRef.current = null;
        }
        if (elapsed >= 500) {
            lastAnnounceTimeRef.current = now;
            setNumberAnnouncement("");
            window.setTimeout(() => setNumberAnnouncement(msg), 10);
        } else {
            announceTimerRef.current = window.setTimeout(() => {
                lastAnnounceTimeRef.current = Date.now();
                announceTimerRef.current = null;
                setNumberAnnouncement("");
                window.setTimeout(() => setNumberAnnouncement(msg), 10);
            }, 500 - elapsed);
        }
    }, []);

    const activeNumberRef = useRef<ActiveNumberTarget | null>(null);
    activeNumberRef.current = activeNumber;

    const handlePillSetValue = useCallback(
        (nextValue: number) => {
            const target = activeNumberRef.current;
            const view = cmRef.current?.view;
            if (!target || !view) return;
            const formatted = formatEditedNumber(nextValue, target.isDecimal);
            const currentSlice = view.state.doc.sliceString(target.from, target.to);
            if (currentSlice === formatted) return;
            const nextTo = target.from + formatted.length;
            const prevHead = view.state.selection.main.head;
            const nextAnchor =
                prevHead >= target.to ? nextTo : Math.max(target.from, Math.min(prevHead, nextTo));
            view.dispatch({
                changes: { from: target.from, to: target.to, insert: formatted },
                selection: { anchor: nextAnchor },
            });
            const updated: ActiveNumberTarget = { ...target, value: nextValue, to: nextTo };
            activeNumberRef.current = updated;
            setActiveNumber(updated);
            handleLiveCommit(view.state.doc.toString());
        },
        [handleLiveCommit],
    );

    const handlePillStep = useCallback(
        (dir: 1 | -1, big: boolean) => {
            const target = activeNumberRef.current;
            if (!target) return;
            const nextValue = stepNumericValue(
                target.startValue,
                target.value,
                dir,
                target.isDecimal,
                big,
            );
            handlePillSetValue(nextValue);
        },
        [handlePillSetValue],
    );

    const handleDismissPill = useCallback(() => {
        const view = cmRef.current?.view;
        if (view) {
            view.dispatch({ effects: dismissNumberPillEffect.of() });
            view.focus();
        }
        setActiveNumber(null);
    }, []);

    // Scroll editor to the requested "Inside the code" line (including after compact tab mount).
    useEffect(() => {
        if (!codeFocusRequest || codeFocusRequest.patterns.length === 0) return;
        let cancelled = false;
        let attempts = 0;

        const scrollToTarget = () => {
            if (cancelled) return;
            const view = cmRef.current?.view;
            if (!view) {
                if (attempts < 10) {
                    attempts++;
                    window.requestAnimationFrame(scrollToTarget);
                }
                return;
            }
            const docText = view.state.doc.toString();
            const offset = findTargetLineOffset(docText, setupEndMarker, codeFocusRequest.patterns);
            const line = view.state.doc.lineAt(Math.min(offset, view.state.doc.length));
            view.dispatch({
                selection: { anchor: line.from },
                effects: EditorView.scrollIntoView(line.from, { y: "center" }),
            });
        };

        const raf = window.requestAnimationFrame(scrollToTarget);
        return () => {
            cancelled = true;
            window.cancelAnimationFrame(raf);
        };
    }, [codeFocusRequest, setupEndMarker]);

    const extensions = useMemo(() => {
        const list = [
            htmlLang(),
            ...buildBridgeEditorExtensions({
                setupEndMarker,
                highlightedVars,
                newLinePatterns,
                gutterBadges,
                focusedLinePatterns: codeFocusRequest?.patterns,
                onActiveNumberChange: setActiveNumber,
                onKeyboardNumberStep: handleKeyboardNumberStep,
                onLiveCommit: handleLiveCommit,
                onDragStateChange,
                onEscapeEditor: handleEscapeEditor,
                ariaLabel,
            }),
        ];
        if (lineWrapping) {
            list.push(EditorView.lineWrapping);
        }
        return list;
    }, [
        setupEndMarker,
        highlightedVars,
        newLinePatterns,
        gutterBadges,
        codeFocusRequest,
        handleKeyboardNumberStep,
        handleLiveCommit,
        onDragStateChange,
        handleEscapeEditor,
        ariaLabel,
        lineWrapping,
    ]);

    const editorTheme = useMemo(
        () => (isDark ? [oneDark, darkContrastTheme] : lightContrastTheme),
        [isDark],
    );

    async function load(f: File) {
        setBusy(true);
        setError(null);
        try {
            const project = await packageFromFile(f);
            onReplace(project.html);
        } catch (e) {
            setError(e instanceof Error ? e.message : "That file could not be read");
        } finally {
            setBusy(false);
            if (file.current) file.current.value = "";
        }
    }

    const bytes = new TextEncoder().encode(buffer).length;

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            {showToolbar && (
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-3 py-2">
                    <span className="text-xs text-muted-foreground">
                        {buffer === value ? "index.html" : "index.html · unsaved"}
                    </span>
                    <div className="flex items-center gap-3">
                        <span className="tabular-nums text-xs text-muted-foreground">
                            {(bytes / 1024).toFixed(1)} KB
                        </span>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => file.current?.click()}
                            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs hover:bg-accent disabled:opacity-60 coarse-touch-target"
                        >
                            <Upload size={12} aria-hidden />
                            {busy ? "Reading" : "Replace"}
                        </button>
                        <input
                            ref={file}
                            type="file"
                            accept=".html,.htm,.zip"
                            className="hidden"
                            aria-label="Replace generator file"
                            onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) void load(f);
                            }}
                        />
                    </div>
                </div>
            )}

            {error && (
                <p
                    role="alert"
                    className="shrink-0 border-b border-destructive/40 bg-destructive/10 px-3 py-2 text-xs"
                >
                    {error}
                </p>
            )}

            {tips && tips.length > 0 && (
                <div className="shrink-0 space-y-1.5 border-b border-border bg-muted/40 px-3 py-2">
                    {tips.map((tip) => (
                        <div
                            key={tip.id}
                            role="note"
                            onKeyDown={(e) => {
                                if (e.key === "Escape") tip.onDismiss();
                            }}
                            className="flex items-start justify-between gap-2 rounded-md border border-alea-600/40 bg-card-background px-3 py-2 text-xs leading-relaxed text-foreground"
                        >
                            <p>
                                <strong className="font-semibold text-alea-700 dark:text-alea-300">
                                    {tip.label}:
                                </strong>{" "}
                                {tip.body}
                            </p>
                            <button
                                type="button"
                                onClick={tip.onDismiss}
                                aria-label={`Dismiss ${tip.label.toLowerCase()} tip`}
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground coarse-touch-target"
                            >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                        </div>
                    ))}
                </div>
            )}

            <div
                ref={editorContainerRef}
                className="relative min-h-0 flex-1 overflow-hidden"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files?.[0];
                    if (f) void load(f);
                }}
            >
                {activeNumber && (
                    <NumberAdjustPill
                        target={activeNumber}
                        editorView={cmRef.current?.view ?? null}
                        containerRef={editorContainerRef}
                        onStep={handlePillStep}
                        onSetValue={handlePillSetValue}
                        onDragStateChange={onDragStateChange}
                        onDismiss={handleDismissPill}
                    />
                )}
                <CodeMirror
                    ref={cmRef}
                    value={buffer}
                    onChange={setBuffer}
                    extensions={extensions}
                    theme={editorTheme}
                    height="100%"
                    style={{ height: "100%", fontSize }}
                    basicSetup={{
                        lineNumbers: true,
                        foldGutter: true,
                        highlightActiveLine: true,
                        autocompletion: false,
                    }}
                />
            </div>

            <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
                {numberAnnouncement}
            </div>

            {/* Focus target reached on Escape so pressing Tab exits the editor cleanly. */}
            <span ref={exitSentinelRef} tabIndex={-1} className="sr-only">
                Exited code editor. Press Tab to move to the next control.
            </span>
        </div>
    );
}
