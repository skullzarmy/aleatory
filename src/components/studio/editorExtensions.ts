"use client";

import {
    EditorState,
    Prec,
    RangeSetBuilder,
    StateEffect,
    StateField,
    Transaction,
    type Extension,
} from "@codemirror/state";
import {
    Decoration,
    type DecorationSet,
    EditorView,
    GutterMarker,
    ViewPlugin,
    type ViewUpdate,
    WidgetType,
    gutter,
    keymap,
} from "@codemirror/view";

export interface ActiveNumberTarget {
    varName: string;
    value: number;
    isDecimal: boolean;
    from: number;
    to: number;
}

export interface EditorGutterBadge {
    patterns: readonly string[];
    label: string;
    ariaLabel: string;
}

export interface EditorExtensionOptions {
    /** Line marker that separates the read-only setup header from editable art code. */
    setupEndMarker?: string;
    /** Variable names highlighted for the active step. */
    highlightedVars?: readonly string[];
    /** Substring patterns for lines introduced in this step ("New" gutter marker). */
    newLinePatterns?: readonly string[];
    /** Custom section badges shown in the gutter (used on Step 6 anatomy). */
    gutterBadges?: readonly EditorGutterBadge[];
    /** Substring patterns for lines focused via "Inside the code". */
    focusedLinePatterns?: readonly string[];
    /** Called when a user taps/clicks a numeric literal to open the accessible stepper. */
    onOpenStepper?: (target: ActiveNumberTarget) => void;
    /** Called immediately on live color/number edits so the preview updates without typing delay. */
    onLiveCommit?: (docText: string) => void;
    /** Called when horizontal number dragging starts or ends so secondary thumbnails can defer updates. */
    onDragStateChange?: (dragging: boolean) => void;
    /** Called when Escape is pressed inside the editor so focus exits cleanly on Tab. */
    onEscapeEditor?: () => void;
    /** Accessible name for the CodeMirror contenteditable area. */
    ariaLabel?: string;
}

const toggleSetupFold = StateEffect.define<boolean>();

export function clampDraggedNumber(startVal: number, nextVal: number): number {
    return startVal >= 0 ? Math.max(0, nextVal) : nextVal;
}

/**
 * Allows setup-region modifications only when a transaction replaces the entire
 * document from outside user input (such as Start over or importing a file).
 */
export function isFullDocumentReplace(tr: Transaction): boolean {
    if (tr.annotation(Transaction.userEvent) !== undefined) return false;
    let rangeCount = 0;
    let coversAll = false;
    tr.changes.iterChangedRanges((fromA, toA) => {
        rangeCount++;
        if (fromA === 0 && toA === tr.startState.doc.length) {
            coversAll = true;
        }
    });
    return rangeCount === 1 && coversAll;
}

function findEditableStart(docText: string, marker?: string): number {
    if (!marker) return 0;
    const idx = docText.indexOf(marker);
    if (idx === -1) return 0;
    const lineEnd = docText.indexOf("\n", idx);
    return lineEnd === -1 ? docText.length : lineEnd + 1;
}

export function lineMatchesPatterns(lineText: string, patterns: readonly string[]): boolean {
    const trimmed = lineText.trim();
    if (!trimmed) return false;
    return patterns.some((p) => {
        if (trimmed.startsWith("//") && !p.trimStart().startsWith("//")) return false;
        return trimmed.includes(p);
    });
}

/**
 * Finds the 0-based character offset of the first line matching any pattern.
 * When setupEndMarker is omitted, searches the full document.
 */
export function findTargetLineOffset(
    docText: string,
    setupEndMarker: string | undefined,
    patterns: readonly string[],
): number {
    const editableStart = findEditableStart(docText, setupEndMarker);
    const scriptClose = setupEndMarker ? docText.indexOf("</script>", editableStart) : -1;
    const editableEnd = scriptClose === -1 ? docText.length : scriptClose;
    let offset = editableStart;
    let lastNonEmptyOffset = editableStart;

    while (offset < editableEnd) {
        const nl = docText.indexOf("\n", offset);
        const lineEnd = nl === -1 || nl > editableEnd ? editableEnd : nl;
        const text = docText.slice(offset, lineEnd);
        if (text.trim().length > 0) lastNonEmptyOffset = offset;
        if (lineMatchesPatterns(text, patterns)) {
            return offset;
        }
        if (nl === -1 || nl >= editableEnd) break;
        offset = nl + 1;
    }
    return lastNonEmptyOffset;
}

class TextGutterMarker extends GutterMarker {
    constructor(
        readonly label: string,
        readonly ariaLabel: string,
    ) {
        super();
    }

    eq(other: TextGutterMarker) {
        return this.label === other.label && this.ariaLabel === other.ariaLabel;
    }

    toDOM() {
        const badge = document.createElement("span");
        badge.className = "cm-alea-new-badge";
        badge.textContent = this.label;
        badge.setAttribute("aria-label", this.ariaLabel);
        badge.setAttribute("title", this.ariaLabel);
        return badge;
    }
}

const NEW_LINE_MARKER = new TextGutterMarker("New", "New in this step");

export function formatEditedNumber(value: number, isDecimal: boolean): string {
    if (!isDecimal) return String(Math.round(value));
    const fixed = Number(value.toFixed(2));
    return Number.isInteger(fixed) ? fixed.toFixed(2) : String(fixed);
}

/** Extracts the variable identifier declared on the same line, or "value" as fallback. */
function inferVarName(lineText: string, offsetInLine: number): string {
    const before = lineText.slice(0, offsetInLine);
    const assign = /(?:const|let|var)\s+([a-zA-Z_$][\w$]*)\s*=/.exec(before);
    if (assign) return assign[1];
    const prop = /([a-zA-Z_$][\w$]*)\s*[:=]\s*$/.exec(before);
    if (prop) return prop[1];
    return "value";
}

function isInsideStringOrComment(lineText: string, posInLine: number): boolean {
    let quote: string | null = null;
    for (let i = 0; i < posInLine; i++) {
        const ch = lineText[i];
        if (quote) {
            if (ch === "\\" && i + 1 < posInLine) {
                i++;
                continue;
            }
            if (ch === quote) quote = null;
        } else {
            if (ch === "/" && lineText[i + 1] === "/") return true;
            if (ch === '"' || ch === "'" || ch === "`") quote = ch;
        }
    }
    return quote !== null;
}

class ColorSwatchWidget extends WidgetType {
    constructor(
        readonly hex: string,
        readonly from: number,
        readonly to: number,
        readonly onLiveCommit?: (doc: string) => void,
    ) {
        super();
    }

    eq(other: ColorSwatchWidget) {
        return this.hex === other.hex && this.from === other.from && this.to === other.to;
    }

    toDOM(view: EditorView) {
        const wrap = document.createElement("span");
        wrap.className = "cm-alea-swatch-wrap";

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cm-alea-swatch";
        btn.setAttribute("aria-label", `Change color, currently ${this.hex}`);
        btn.dataset.aleaSwatch = this.hex;

        const chip = document.createElement("span");
        chip.className = "cm-alea-swatch-chip";
        chip.style.backgroundColor = this.hex;
        chip.setAttribute("aria-hidden", "true");
        btn.append(chip);

        const picker = document.createElement("input");
        picker.type = "color";
        picker.value = this.hex;
        picker.tabIndex = -1;
        picker.setAttribute("aria-hidden", "true");
        picker.className = "cm-alea-swatch-input";

        let currentFrom = this.from;
        let currentTo = this.to;

        const applyColor = (nextHex: string) => {
            const normalized = nextHex.toLowerCase();
            if (!/^#[0-9a-f]{6}$/.test(normalized)) return;
            const currentSlice = view.state.doc.sliceString(currentFrom, currentTo);
            if (currentSlice.toLowerCase() === normalized) return;
            view.dispatch({
                changes: { from: currentFrom, to: currentTo, insert: normalized },
            });
            currentTo = currentFrom + normalized.length;
            chip.style.backgroundColor = normalized;
            btn.setAttribute("aria-label", `Change color, currently ${normalized}`);
            btn.dataset.aleaSwatch = normalized;
            this.onLiveCommit?.(view.state.doc.toString());
        };

        picker.addEventListener("input", () => applyColor(picker.value));
        picker.addEventListener("change", () => applyColor(picker.value));

        btn.addEventListener("mousedown", (e) => {
            e.preventDefault();
            e.stopPropagation();
        });
        btn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const pickerWithShow = picker as HTMLInputElement & { showPicker?: () => void };
            try {
                if (typeof pickerWithShow.showPicker === "function") {
                    pickerWithShow.showPicker();
                } else {
                    picker.click();
                }
            } catch {
                picker.click();
            }
        });

        wrap.append(btn, picker);
        return wrap;
    }

    ignoreEvent() {
        return true;
    }
}

class SetupCollapsedWidget extends WidgetType {
    constructor(readonly expanded: boolean) {
        super();
    }

    eq(other: SetupCollapsedWidget) {
        return this.expanded === other.expanded;
    }

    toDOM(view: EditorView) {
        const bar = document.createElement("div");
        bar.className = "cm-alea-setup-bar";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cm-alea-setup-toggle";
        btn.setAttribute("aria-expanded", String(this.expanded));
        btn.textContent = this.expanded
            ? "Setup: you can leave this alone (hide)"
            : "Setup: you can leave this alone";
        btn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            view.dispatch({ effects: toggleSetupFold.of(!this.expanded) });
        });
        bar.append(btn);
        return bar;
    }

    ignoreEvent() {
        return true;
    }
}

/**
 * Decorates editable hex colors with clickable swatches and editable numbers
 * with horizontal-drag scrubbing, tap stepper triggers, and Alt+Arrow support.
 */
export function buildBridgeEditorExtensions(options: EditorExtensionOptions = {}): Extension[] {
    const {
        setupEndMarker,
        highlightedVars = [],
        newLinePatterns = [],
        gutterBadges = [],
        focusedLinePatterns = [],
        onOpenStepper,
        onLiveCommit,
        onDragStateChange,
        onEscapeEditor,
        ariaLabel,
    } = options;

    const extensions: Extension[] = [];

    if (ariaLabel) {
        extensions.push(
            EditorView.contentAttributes.of({
                "aria-label": ariaLabel,
                role: "textbox",
                "aria-multiline": "true",
            }),
        );
    }

    // Read-only setup guard + collapsible header widget when setupEndMarker is used.
    if (setupEndMarker) {
        const setupExpandedField = StateField.define<boolean>({
            create: () => false,
            update(value, tr) {
                for (const effect of tr.effects) {
                    if (effect.is(toggleSetupFold)) return effect.value;
                }
                return value;
            },
        });

        const setupDecorationField = StateField.define<DecorationSet>({
            create(state) {
                return buildSetupDecorations(state, setupEndMarker, false);
            },
            update(deco, tr) {
                const expanded = tr.state.field(setupExpandedField);
                if (tr.docChanged || tr.effects.some((e) => e.is(toggleSetupFold))) {
                    return buildSetupDecorations(tr.state, setupEndMarker, expanded);
                }
                return deco;
            },
            provide: (f) => EditorView.decorations.from(f),
        });

        const setupGuard = EditorState.transactionFilter.of((tr) => {
            if (!tr.docChanged) return tr;
            if (isFullDocumentReplace(tr)) return tr;
            const editableStart = findEditableStart(tr.startState.doc.toString(), setupEndMarker);
            if (editableStart <= 0) return tr;
            let touchesLocked = false;
            tr.changes.iterChangedRanges((fromA) => {
                if (fromA < editableStart) touchesLocked = true;
            });
            return touchesLocked ? [] : tr;
        });

        extensions.push(setupExpandedField, setupDecorationField, setupGuard);
    }

    // Gutter marking lines that are new in the current step or labelled file sections.
    if (gutterBadges.length > 0) {
        const markers = gutterBadges.map((b) => ({
            patterns: b.patterns,
            marker: new TextGutterMarker(b.label, b.ariaLabel),
        }));
        extensions.push(
            gutter({
                class: "cm-alea-new-gutter",
                lineMarker(view, line) {
                    const text = view.state.doc.sliceString(line.from, line.to);
                    for (const entry of markers) {
                        if (lineMatchesPatterns(text, entry.patterns)) return entry.marker;
                    }
                    return null;
                },
            }),
        );
    } else if (newLinePatterns.length > 0) {
        extensions.push(
            gutter({
                class: "cm-alea-new-gutter",
                lineMarker(view, line) {
                    const editableStart = findEditableStart(
                        view.state.doc.toString(),
                        setupEndMarker,
                    );
                    if (line.from < editableStart) return null;
                    const text = view.state.doc.sliceString(line.from, line.to);
                    return lineMatchesPatterns(text, newLinePatterns) ? NEW_LINE_MARKER : null;
                },
            }),
        );
    }

    // Swatch + draggable number + variable highlight decorations.
    const interactivePlugin = ViewPlugin.fromClass(
        class {
            decorations: DecorationSet;
            constructor(view: EditorView) {
                this.decorations = buildInteractiveDecorations(
                    view,
                    setupEndMarker,
                    highlightedVars,
                    focusedLinePatterns,
                    onLiveCommit,
                );
            }
            update(update: ViewUpdate) {
                if (update.docChanged || update.viewportChanged) {
                    this.decorations = buildInteractiveDecorations(
                        update.view,
                        setupEndMarker,
                        highlightedVars,
                        focusedLinePatterns,
                        onLiveCommit,
                    );
                }
            }
        },
        {
            decorations: (v) => v.decorations,
        },
    );
    extensions.push(interactivePlugin);

    // Pointer scrubbing (horizontal drag with vertical scroll preserved) + tap stepper.
    let dragState: {
        pointerId: number;
        startX: number;
        startY: number;
        startVal: number;
        isDecimal: boolean;
        from: number;
        to: number;
        varName: string;
        dragging: boolean;
        el: HTMLElement;
    } | null = null;

    const pointerHandlers = EditorView.domEventHandlers({
        pointerdown(event, view) {
            const target = (event.target as HTMLElement | null)?.closest<HTMLElement>(
                "[data-alea-num='1']",
            );
            if (!target) return false;
            if (event.pointerType === "mouse" && event.button !== 0) return false;

            const from = Number(target.dataset.aleaFrom);
            const to = Number(target.dataset.aleaTo);
            if (!Number.isFinite(from) || !Number.isFinite(to)) return false;

            const raw = view.state.doc.sliceString(from, to);
            const parsed = Number(raw);
            if (!Number.isFinite(parsed)) return false;

            dragState = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                startVal: parsed,
                isDecimal: raw.includes("."),
                from,
                to,
                varName: target.dataset.aleaVar || "value",
                dragging: false,
                el: target,
            };
            return false;
        },
        pointermove(event, view) {
            if (!dragState || event.pointerId !== dragState.pointerId) return false;
            const dx = event.clientX - dragState.startX;
            const dy = event.clientY - dragState.startY;

            if (!dragState.dragging) {
                if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) {
                    // User is vertically scrolling on touch; release drag state.
                    dragState = null;
                    return false;
                }
                if (Math.abs(dx) < 6) return false;
                dragState.dragging = true;
                onDragStateChange?.(true);
                try {
                    view.dom.setPointerCapture(event.pointerId);
                } catch {
                    // Pointer capture unavailable in synthetic test events.
                }
            }

            event.preventDefault();
            const step = dragState.isDecimal
                ? event.shiftKey
                    ? 0.1
                    : 0.01
                : event.shiftKey
                  ? 10
                  : 1;
            const deltaSteps = Math.round(dx / 8);
            const nextVal = clampDraggedNumber(
                dragState.startVal,
                dragState.startVal + deltaSteps * step,
            );
            const formatted = formatEditedNumber(nextVal, dragState.isDecimal);
            const currentSlice = view.state.doc.sliceString(dragState.from, dragState.to);
            if (currentSlice !== formatted) {
                view.dispatch({
                    changes: { from: dragState.from, to: dragState.to, insert: formatted },
                });
                dragState.to = dragState.from + formatted.length;
                onLiveCommit?.(view.state.doc.toString());
            }
            return true;
        },
        pointerup(event, view) {
            if (!dragState || event.pointerId !== dragState.pointerId) return false;
            const finished = dragState;
            dragState = null;
            if (finished.dragging) {
                onDragStateChange?.(false);
                try {
                    view.dom.releasePointerCapture(event.pointerId);
                } catch {
                    // Ignore when not captured.
                }
                return true;
            }
            // Tap or click without drag opens the accessible stepper.
            const slice = view.state.doc.sliceString(finished.from, finished.to);
            const parsed = Number(slice);
            if (Number.isFinite(parsed)) {
                onOpenStepper?.({
                    varName: finished.varName,
                    value: parsed,
                    isDecimal: finished.isDecimal,
                    from: finished.from,
                    to: finished.to,
                });
            }
            return false;
        },
        pointercancel() {
            const wasDragging = Boolean(dragState?.dragging);
            dragState = null;
            if (wasDragging) onDragStateChange?.(false);
            return false;
        },
    });
    extensions.push(pointerHandlers);

    // Keyboard number adjustment (Alt+Up / Alt+Down, with Shift for 10x) + Escape out of editor.
    const adjustAtCursor = (view: EditorView, dir: 1 | -1, big: boolean): boolean => {
        const docText = view.state.doc.toString();
        const editableStart = findEditableStart(docText, setupEndMarker);
        const head = view.state.selection.main.head;
        if (head < editableStart) return false;

        const line = view.state.doc.lineAt(head);
        const offset = head - line.from;
        const numRe = /-?\d+(?:\.\d+)?/g;
        let match: RegExpExecArray | null = numRe.exec(line.text);
        let chosen: { from: number; to: number; raw: string } | null = null;
        while (match !== null) {
            const start = match.index;
            const end = start + match[0].length;
            if (offset >= start && offset <= end && !isInsideStringOrComment(line.text, start)) {
                chosen = { from: line.from + start, to: line.from + end, raw: match[0] };
                break;
            }
            match = numRe.exec(line.text);
        }
        if (!chosen) return false;

        const isDecimal = chosen.raw.includes(".");
        const step = isDecimal ? (big ? 0.1 : 0.01) : big ? 10 : 1;
        const nextVal = Number(chosen.raw) + dir * step;
        const formatted = formatEditedNumber(nextVal, isDecimal);
        view.dispatch({
            changes: { from: chosen.from, to: chosen.to, insert: formatted },
            selection: { anchor: chosen.from + formatted.length },
        });
        onLiveCommit?.(view.state.doc.toString());
        return true;
    };

    const keyExtensions = Prec.highest(
        keymap.of([
            { key: "Alt-ArrowUp", run: (v) => adjustAtCursor(v, 1, false) },
            { key: "Alt-ArrowDown", run: (v) => adjustAtCursor(v, -1, false) },
            { key: "Shift-Alt-ArrowUp", run: (v) => adjustAtCursor(v, 1, true) },
            { key: "Shift-Alt-ArrowDown", run: (v) => adjustAtCursor(v, -1, true) },
            {
                key: "Escape",
                run: (v) => {
                    onEscapeEditor?.();
                    v.contentDOM.blur();
                    return true;
                },
            },
        ]),
    );
    extensions.push(keyExtensions);

    return extensions;
}

function buildSetupDecorations(
    state: EditorState,
    marker: string,
    expanded: boolean,
): DecorationSet {
    const docText = state.doc.toString();
    const editableStart = findEditableStart(docText, marker);
    if (editableStart <= 0) return Decoration.none;

    const builder = new RangeSetBuilder<Decoration>();
    if (!expanded) {
        builder.add(
            0,
            Math.max(0, editableStart - 1),
            Decoration.replace({
                widget: new SetupCollapsedWidget(false),
                block: true,
            }),
        );
    } else {
        builder.add(
            0,
            0,
            Decoration.widget({
                widget: new SetupCollapsedWidget(true),
                block: true,
                side: -1,
            }),
        );
    }
    return builder.finish();
}

function buildInteractiveDecorations(
    view: EditorView,
    setupEndMarker: string | undefined,
    highlightedVars: readonly string[],
    focusedLinePatterns: readonly string[],
    onLiveCommit?: (doc: string) => void,
): DecorationSet {
    const docText = view.state.doc.toString();
    const editableStart = findEditableStart(docText, setupEndMarker);
    const items: { from: number; to: number; deco: Decoration }[] = [];
    const varSet = new Set(highlightedVars);

    for (const { from, to } of view.visibleRanges) {
        const startLine = view.state.doc.lineAt(Math.max(from, editableStart)).number;
        const endLine = view.state.doc.lineAt(to).number;

        for (let ln = startLine; ln <= endLine; ln++) {
            const line = view.state.doc.line(ln);
            if (line.to <= editableStart) continue;

            // Highlight lines explicitly focused from "Inside the code".
            if (
                focusedLinePatterns.length > 0 &&
                lineMatchesPatterns(line.text, focusedLinePatterns)
            ) {
                items.push({
                    from: line.from,
                    to: line.from,
                    deco: Decoration.line({ class: "cm-alea-focus-line" }),
                });
            }

            // Highlight lines declaring any of the current step's named variables.
            if (varSet.size > 0) {
                const decl = /^\s*(?:const|let|var)\s+([a-zA-Z_$][\w$]*)\s*=/.exec(line.text);
                if (decl && varSet.has(decl[1])) {
                    items.push({
                        from: line.from,
                        to: line.from,
                        deco: Decoration.line({ class: "cm-alea-step-line" }),
                    });
                }
            }

            // Color swatches before every hex literal (#rrggbb).
            const hexRe = /#[0-9a-fA-F]{6}\b/g;
            let hexMatch: RegExpExecArray | null = hexRe.exec(line.text);
            while (hexMatch !== null) {
                const absFrom = line.from + hexMatch.index;
                const absTo = absFrom + hexMatch[0].length;
                items.push({
                    from: absFrom,
                    to: absFrom,
                    deco: Decoration.widget({
                        widget: new ColorSwatchWidget(
                            hexMatch[0].toLowerCase(),
                            absFrom,
                            absTo,
                            onLiveCommit,
                        ),
                        side: -1,
                    }),
                });
                hexMatch = hexRe.exec(line.text);
            }

            // Draggable numeric literals outside strings and comments.
            const numRe = /(?<![a-zA-Z0-9_$#])-?\d+(?:\.\d+)?(?![a-zA-Z0-9_$])/g;
            let numMatch: RegExpExecArray | null = numRe.exec(line.text);
            while (numMatch !== null) {
                const idx = numMatch.index;
                if (!isInsideStringOrComment(line.text, idx)) {
                    const absFrom = line.from + idx;
                    const absTo = absFrom + numMatch[0].length;
                    const varName = inferVarName(line.text, idx);
                    items.push({
                        from: absFrom,
                        to: absTo,
                        deco: Decoration.mark({
                            class: "cm-alea-number",
                            attributes: {
                                "data-alea-num": "1",
                                "data-alea-var": varName,
                                "data-alea-from": String(absFrom),
                                "data-alea-to": String(absTo),
                            },
                        }),
                    });
                }
                numMatch = numRe.exec(line.text);
            }
        }
    }

    items.sort((a, b) => a.from - b.from || a.to - b.to);
    const builder = new RangeSetBuilder<Decoration>();
    for (const item of items) {
        builder.add(item.from, item.to, item.deco);
    }
    return builder.finish();
}
