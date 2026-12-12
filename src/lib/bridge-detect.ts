/**
 * Pure variable parser and step completion evaluator for Bridge spans 1 to 8.
 */

import { findClosingTagIndex } from "./bridge-html";

export const BRIDGE_SETUP_MARKER = "// --- Your art starts here ---";

export interface BridgeInteractionFlags {
    openedShowMore: boolean;
    showMoreCount: number;
    sizesMatchedEqual: boolean;
    goldChanceHitHigh: boolean;
    goldChanceChangedAfterHigh: boolean;
    changedAfterShowMore: boolean;
    openedCodeParts: string[];
    sawDeterminismFail: boolean;
    determinismPassingNow: boolean;
    sawCaptureFail: boolean;
    capturePassingNow: boolean;
    workspaceDraftCreated: boolean;
    tourCompleted: boolean;
    downloadedStarterKit: boolean;
    runningLocally: boolean;
}

export const EMPTY_INTERACTION_FLAGS: BridgeInteractionFlags = {
    openedShowMore: false,
    showMoreCount: 0,
    sizesMatchedEqual: false,
    goldChanceHitHigh: false,
    goldChanceChangedAfterHigh: false,
    changedAfterShowMore: false,
    openedCodeParts: [],
    sawDeterminismFail: false,
    determinismPassingNow: true,
    sawCaptureFail: false,
    capturePassingNow: true,
    workspaceDraftCreated: false,
    tourCompleted: false,
    downloadedStarterKit: false,
    runningLocally: false,
};

function editableBody(html: string): string {
    const markerIdx = html.indexOf(BRIDGE_SETUP_MARKER);
    const start = markerIdx === -1 ? 0 : markerIdx + BRIDGE_SETUP_MARKER.length;
    const scriptClose = findClosingTagIndex(html, "script", start);
    return scriptClose === -1 ? html.slice(start) : html.slice(start, scriptClose);
}

/**
 * Extracts normalized top-level variable expressions (`const name = ...;`) from
 * the editable region of a Bridge sketch. Supports strings, numbers, and multi-line arrays.
 */
export function parseSketchVariables(html: string): Record<string, string> {
    const body = editableBody(html);
    const vars: Record<string, string> = {};
    const declRe = /(?:^|\n)\s*(?:const|let|var)\s+([a-zA-Z_$][\w$]*)\s*=\s*/g;
    let match: RegExpExecArray | null = declRe.exec(body);

    while (match !== null) {
        const name = match[1];
        const exprStart = match.index + match[0].length;
        const exprEnd = findExpressionEnd(body, exprStart);
        const raw = body.slice(exprStart, exprEnd).trim();
        vars[name] = normalizeExpr(raw);
        declRe.lastIndex = Math.max(declRe.lastIndex, exprEnd);
        match = declRe.exec(body);
    }

    return vars;
}

function findExpressionEnd(src: string, start: number): number {
    let depth = 0;
    let quote: string | null = null;
    for (let i = start; i < src.length; i++) {
        const ch = src[i];
        if (quote) {
            if (ch === "\\" && i + 1 < src.length) {
                i++;
                continue;
            }
            if (ch === quote) quote = null;
            continue;
        }
        if (ch === "/" && src[i + 1] === "/") {
            const nl = src.indexOf("\n", i);
            if (nl === -1) return src.length;
            i = nl;
            continue;
        }
        if (ch === '"' || ch === "'" || ch === "`") {
            quote = ch;
            continue;
        }
        if (ch === "[" || ch === "{" || ch === "(") {
            depth++;
            continue;
        }
        if (ch === "]" || ch === "}" || ch === ")") {
            depth = Math.max(0, depth - 1);
            continue;
        }
        if (depth === 0 && (ch === ";" || ch === "\n")) {
            return i;
        }
    }
    return src.length;
}

function normalizeExpr(raw: string): string {
    const withoutLineComments = raw.replace(/\/\/[^\n]*/g, "");
    const singleQuotedToDouble = withoutLineComments.replace(/'/g, '"');
    return singleQuotedToDouble.replace(/\s+/g, "").toLowerCase();
}

export function numericVar(vars: Record<string, string>, name: string): number | null {
    const raw = vars[name];
    if (raw === undefined) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
}

function changed(
    current: Record<string, string>,
    initial: Record<string, string>,
    name: string,
): boolean {
    if (current[name] === undefined || initial[name] === undefined) return false;
    return current[name] !== initial[name];
}

/**
 * Evaluates which step/goal IDs are satisfied for a given span.
 * Returns a map from step/goal ID to boolean.
 */
export function evaluateSpanCompletion({
    spanNumber,
    currentHtml,
    startingHtml,
    flags,
}: {
    spanNumber: number;
    currentHtml: string;
    startingHtml: string;
    flags: BridgeInteractionFlags;
}): Record<string, boolean> {
    const cur = parseSketchVariables(currentHtml);
    const init = parseSketchVariables(startingHtml);

    switch (spanNumber) {
        case 1:
            return {
                "s1-color": changed(cur, init, "color"),
                "s1-size": changed(cur, init, "size"),
                "s1-pos": changed(cur, init, "x") || changed(cur, init, "y"),
            };

        case 2: {
            const cols = numericVar(cur, "columns");
            const rows = numericVar(cur, "rows");
            return {
                "s2-grid": cols !== null && rows !== null && cols >= 12 && rows >= 12,
                "s2-spacing": changed(cur, init, "spacing"),
                "s2-size": changed(cur, init, "size"),
            };
        }

        case 3: {
            const wobble = numericVar(cur, "wobble");
            const minSize = numericVar(cur, "minSize");
            const maxSize = numericVar(cur, "maxSize");
            const matchedNow = minSize !== null && maxSize !== null && minSize === maxSize;
            return {
                "s3-wobble": wobble !== null && wobble >= 10,
                "s3-sizes": changed(cur, init, "minSize") && changed(cur, init, "maxSize"),
                "s3-match": flags.sizesMatchedEqual || matchedNow,
            };
        }

        case 4: {
            const gold = numericVar(cur, "goldChance");
            const lowered = flags.goldChanceHitHigh && flags.goldChanceChangedAfterHigh;
            return {
                "s4-more": flags.openedShowMore,
                "s4-gold-try": lowered,
                "s4-gold-rare": flags.goldChanceHitHigh && gold !== null && gold <= 0.1,
            };
        }

        case 5: {
            const tunable = ["minCount", "maxCount", "minSize", "maxSize", "squareChance"];
            const changedCount = tunable.filter((k) => changed(cur, init, k)).length;
            return {
                "s5-palettes": changed(cur, init, "palettes"),
                "s5-limits": changedCount >= 2,
                "s5-curate": flags.showMoreCount >= 3 && flags.changedAfterShowMore,
            };
        }

        case 6: {
            const uniqueParts = new Set(flags.openedCodeParts);
            return {
                "s6-parts": uniqueParts.size >= 4,
                "s6-break-det": flags.sawDeterminismFail && flags.determinismPassingNow,
                "s6-break-cap": flags.sawCaptureFail && flags.capturePassingNow,
            };
        }

        case 7:
            return {
                "s7-create": flags.workspaceDraftCreated,
                "s7-tour": flags.tourCompleted,
            };

        case 8:
            return {
                "s8-download": flags.downloadedStarterKit,
                "s8-running": flags.runningLocally,
            };

        default:
            return {};
    }
}
