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
import { findClosingTagIndex } from "@/lib/bridge-html";

export interface ActiveNumberTarget {
    varName: string;
    value: number;
    /** Value when the cursor first entered this number, used for the zero floor. */
    startValue: number;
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
    /** Called when the active cursor number changes (for the floating adjust pill). */
    onActiveNumberChange?: (target: ActiveNumberTarget | null) => void;
    /** Called when Alt+Up/Down steps a number so the new value can be announced politely. */
    onKeyboardNumberStep?: (varName: string, formatted: string) => void;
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
export const dismissNumberPillEffect = StateEffect.define<void>();

export function clampDraggedNumber(startVal: number, nextVal: number): number {
    return startVal >= 0 ? Math.max(0, nextVal) : nextVal;
}

export function stepNumericValue(
    startVal: number,
    currentVal: number,
    dir: 1 | -1,
    isDecimal: boolean,
    big: boolean,
): number {
    const step = isDecimal ? (big ? 0.1 : 0.01) : big ? 10 : 1;
    const clamped = clampDraggedNumber(startVal, currentVal + dir * step);
    return isDecimal ? Number(clamped.toFixed(2)) : Math.round(clamped);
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
    const scriptClose = setupEndMarker ? findClosingTagIndex(docText, "script", editableStart) : -1;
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

/**
 * Finds the editable numeric literal containing `pos` (only for a collapsed cursor
 * inside the editable region, outside strings and comments).
 */
export function findNumberAtPosition(
    state: EditorState,
    pos: number,
    setupEndMarker?: string,
    prevTarget?: ActiveNumberTarget | null,
): ActiveNumberTarget | null {
    const docText = state.doc.toString();
    const editableStart = findEditableStart(docText, setupEndMarker);
    if (pos < editableStart) return null;

    const line = state.doc.lineAt(pos);
    const offset = pos - line.from;
    const numRe = /(?<![a-zA-Z0-9_$#])-?\d+(?:\.\d+)?(?![a-zA-Z0-9_$])/g;
    let match: RegExpExecArray | null = numRe.exec(line.text);
    while (match !== null) {
        const start = match.index;
        const end = start + match[0].length;
        if (offset >= start && offset <= end && !isInsideStringOrComment(line.text, start)) {
            const raw = match[0];
            const parsed = Number(raw);
            if (!Number.isFinite(parsed)) return null;
            const from = line.from + start;
            const to = line.from + end;
            const varName = inferVarName(line.text, start);
            const sameToken =
                prevTarget && prevTarget.from === from && prevTarget.varName === varName;
            return {
                varName,
                value: parsed,
                startValue: sameToken ? prevTarget.startValue : parsed,
                isDecimal: raw.includes("."),
                from,
                to,
            };
        }
        match = numRe.exec(line.text);
    }
    return null;
}

function transactionInsertedNonNumeric(tr: Transaction): boolean {
    let found = false;
    tr.changes.iterChanges((_fromA, _toA, _fromB, _toB, inserted) => {
        const text = inserted.toString();
        if (text.length > 0 && /[^0-9.\-]/.test(text)) {
            found = true;
        }
    });
    return found;
}

export function createActiveNumberField(setupEndMarker?: string) {
    return StateField.define<ActiveNumberTarget | null>({
        create() {
            return null;
        },
        update(prev, tr) {
            for (const effect of tr.effects) {
                if (effect.is(dismissNumberPillEffect)) return null;
            }
            if (!tr.selection && !tr.docChanged) return prev;

            const sel = tr.state.selection.main;
            if (!sel.empty) return null;

            if (tr.docChanged && prev && transactionInsertedNonNumeric(tr)) {
                return null;
            }

            if (tr.docChanged && !prev) {
                // Keep hidden after a non-numeric edit until the learner moves the cursor or types numeric text.
                if (transactionInsertedNonNumeric(tr)) return null;
            }

            return findNumberAtPosition(tr.state, sel.head, setupEndMarker, prev);
        },
    });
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

function sameActiveTarget(a: ActiveNumberTarget | null, b: ActiveNumberTarget | null): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    return (
        a.varName === b.varName &&
        a.value === b.value &&
        a.startValue === b.startValue &&
        a.isDecimal === b.isDecimal &&
        a.from === b.from &&
        a.to === b.to
    );
}

/**
 * Decorates editable hex colors with clickable swatches, tracks the active cursor
 * number for the floating adjust pill, and enables Alt-drag and Alt+Arrow stepping
 * while leaving plain clicks and typing untouched.
 */
export function buildBridgeEditorExtensions(options: EditorExtensionOptions = {}): Extension[] {
    const {
        setupEndMarker,
        highlightedVars = [],
        newLinePatterns = [],
        gutterBadges = [],
        focusedLinePatterns = [],
        onActiveNumberChange,
        onKeyboardNumberStep,
        onLiveCommit,
        onDragStateChange,
        onEscapeEditor,
        ariaLabel,
    } = options;

    const extensions: Extension[] = [];
    const activeNumberField = createActiveNumberField(setupEndMarker);
    extensions.push(activeNumberField);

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

    // Swatch + number mark + variable highlight decorations + active number sync + Alt cursor cue.
    const interactivePlugin = ViewPlugin.fromClass(
        class {
            decorations: DecorationSet;
            lastActive: ActiveNumberTarget | null = null;
            onKeyDown: (e: KeyboardEvent) => void;
            onKeyUp: (e: KeyboardEvent) => void;
            onBlur: () => void;

            constructor(readonly view: EditorView) {
                this.decorations = buildInteractiveDecorations(
                    view,
                    setupEndMarker,
                    highlightedVars,
                    focusedLinePatterns,
                    onLiveCommit,
                );
                this.onKeyDown = (e: KeyboardEvent) => {
                    if (e.key === "Alt") {
                        view.dom.classList.add("cm-alea-alt-held");
                    }
                };
                this.onKeyUp = (e: KeyboardEvent) => {
                    if (e.key === "Alt" || !e.altKey) {
                        view.dom.classList.remove("cm-alea-alt-held");
                    }
                };
                this.onBlur = () => {
                    view.dom.classList.remove("cm-alea-alt-held");
                };
                if (typeof window !== "undefined") {
                    window.addEventListener("keydown", this.onKeyDown);
                    window.addEventListener("keyup", this.onKeyUp);
                    window.addEventListener("blur", this.onBlur);
                }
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
                if (onActiveNumberChange) {
                    const next = update.state.field(activeNumberField);
                    if (!sameActiveTarget(this.lastActive, next)) {
                        this.lastActive = next;
                        onActiveNumberChange(next);
                    }
                }
            }

            destroy() {
                if (typeof window !== "undefined") {
                    window.removeEventListener("keydown", this.onKeyDown);
                    window.removeEventListener("keyup", this.onKeyUp);
                    window.removeEventListener("blur", this.onBlur);
                }
                this.view.dom.classList.remove("cm-alea-alt-held");
                if (this.lastActive !== null) {
                    this.lastActive = null;
                    onActiveNumberChange?.(null);
                }
            }
        },
        {
            decorations: (v) => v.decorations,
        },
    );
    extensions.push(interactivePlugin);

    // Alt-drag scrubbing on fine pointers only. Plain clicks and presses pass through untouched.
    let altDrag: {
        pointerId: number;
        startX: number;
        startVal: number;
        isDecimal: boolean;
        from: number;
        to: number;
        dragging: boolean;
    } | null = null;

    const pointerHandlers = EditorView.domEventHandlers({
        pointerdown(event, view) {
            if (!event.altKey || event.pointerType === "touch") return false;
            if (event.pointerType === "mouse" && event.button !== 0) return false;
            const target = (event.target as HTMLElement | null)?.closest<HTMLElement>(
                "[data-alea-num='1']",
            );
            if (!target) return false;

            const from = Number(target.dataset.aleaFrom);
            const to = Number(target.dataset.aleaTo);
            if (!Number.isFinite(from) || !Number.isFinite(to)) return false;

            const raw = view.state.doc.sliceString(from, to);
            const parsed = Number(raw);
            if (!Number.isFinite(parsed)) return false;

            event.preventDefault();
            altDrag = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startVal: parsed,
                isDecimal: raw.includes("."),
                from,
                to,
                dragging: false,
            };
            try {
                view.dom.setPointerCapture(event.pointerId);
            } catch {
                // Pointer capture unavailable in synthetic test events.
            }
            return true;
        },
        pointermove(event, view) {
            if (!altDrag || event.pointerId !== altDrag.pointerId) return false;
            const dx = event.clientX - altDrag.startX;
            if (!altDrag.dragging) {
                if (Math.abs(dx) < 3) return true;
                altDrag.dragging = true;
                onDragStateChange?.(true);
            }
            event.preventDefault();
            const step = altDrag.isDecimal
                ? event.shiftKey
                    ? 0.1
                    : 0.01
                : event.shiftKey
                  ? 10
                  : 1;
            const deltaSteps = Math.round(dx / 8);
            const nextVal = clampDraggedNumber(
                altDrag.startVal,
                altDrag.startVal + deltaSteps * step,
            );
            const formatted = formatEditedNumber(nextVal, altDrag.isDecimal);
            const currentSlice = view.state.doc.sliceString(altDrag.from, altDrag.to);
            if (currentSlice !== formatted) {
                view.dispatch({
                    changes: { from: altDrag.from, to: altDrag.to, insert: formatted },
                    selection: { anchor: altDrag.from + formatted.length },
                });
                altDrag.to = altDrag.from + formatted.length;
                onLiveCommit?.(view.state.doc.toString());
            }
            return true;
        },
        pointerup(event, view) {
            if (!altDrag || event.pointerId !== altDrag.pointerId) return false;
            const wasDragging = altDrag.dragging;
            altDrag = null;
            if (wasDragging) onDragStateChange?.(false);
            try {
                view.dom.releasePointerCapture(event.pointerId);
            } catch {
                // Ignore when not captured.
            }
            return true;
        },
        pointercancel() {
            const wasDragging = Boolean(altDrag?.dragging);
            altDrag = null;
            if (wasDragging) onDragStateChange?.(false);
            return false;
        },
    });
    extensions.push(pointerHandlers);

    // Keyboard number adjustment (Alt+Up / Alt+Down, with Shift for 10x) + Escape hides pill & exits editor.
    const adjustAtCursor = (view: EditorView, dir: 1 | -1, big: boolean): boolean => {
        const active =
            view.state.field(activeNumberField) ??
            findNumberAtPosition(view.state, view.state.selection.main.head, setupEndMarker);
        if (!active) return false;

        const nextVal = stepNumericValue(
            active.startValue,
            active.value,
            dir,
            active.isDecimal,
            big,
        );
        const formatted = formatEditedNumber(nextVal, active.isDecimal);
        const currentSlice = view.state.doc.sliceString(active.from, active.to);
        if (currentSlice !== formatted) {
            view.dispatch({
                changes: { from: active.from, to: active.to, insert: formatted },
                selection: { anchor: active.from + formatted.length },
            });
            onLiveCommit?.(view.state.doc.toString());
        }
        onKeyboardNumberStep?.(active.varName, formatted);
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
                    if (v.state.field(activeNumberField)) {
                        v.dispatch({ effects: dismissNumberPillEffect.of() });
                    }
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

            // Editable numeric literals outside strings and comments (plain text cursor; Alt-drag on fine pointer).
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
