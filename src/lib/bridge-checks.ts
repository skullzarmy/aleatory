/**
 * Instant static code checks for Bridge span pages.
 * Reads only the editable region after BRIDGE_SETUP_MARKER and ignores comments.
 */
import { BRIDGE_PLAIN_CHECKS } from "./bridge-content";
import { BRIDGE_SETUP_MARKER } from "./bridge-detect";
import { hasOpeningTag, hasScriptSrcTag } from "./bridge-html";

export type BridgeCheckId = "determinism" | "network" | "capture";

export interface BridgeCheckResult {
    readonly id: BridgeCheckId;
    readonly label: string;
    readonly status: "pass" | "fail";
    readonly detail: string;
    readonly found?: string;
}

export const BRIDGE_QUICK_CHECKS_NOTE =
    "These checks read your code instantly. Studio's checks go further, drawing your piece twice to make sure it comes out the same.";

function extractEditableRegion(html: string): string {
    const markerIdx = html.indexOf(BRIDGE_SETUP_MARKER);
    if (markerIdx === -1) return html;
    const afterMarker = html.indexOf("\n", markerIdx);
    const start = afterMarker === -1 ? markerIdx + BRIDGE_SETUP_MARKER.length : afterMarker + 1;
    return html.slice(start);
}

/**
 * Strips single-line (`//`), block (`/* *\/`), and HTML (`<!-- -->`) comments.
 * When `blankStrings` is true, string literal contents are also blanked so
 * API-name checks (Determinism, Capture) ignore text inside strings.
 */
function stripComments(src: string, blankStrings: boolean): string {
    const out: string[] = [];
    let i = 0;
    const len = src.length;

    while (i < len) {
        const ch = src[i];
        const next = i + 1 < len ? src[i + 1] : "";

        // String literals ('...', "...", `...`)
        if (ch === "'" || ch === '"' || ch === "`") {
            const quote = ch;
            out.push(blankStrings ? " " : ch);
            i++;
            while (i < len) {
                const c = src[i];
                if (c === "\\" && i + 1 < len) {
                    out.push(blankStrings ? "  " : c + src[i + 1]);
                    i += 2;
                    continue;
                }
                if (c === quote) {
                    out.push(blankStrings ? " " : c);
                    i++;
                    break;
                }
                out.push(blankStrings ? (c === "\n" ? "\n" : " ") : c);
                i++;
            }
            continue;
        }

        // Single-line JS comment
        if (ch === "/" && next === "/") {
            i += 2;
            while (i < len && src[i] !== "\n") i++;
            out.push(" ");
            continue;
        }

        // Block JS comment
        if (ch === "/" && next === "*") {
            i += 2;
            while (i < len && !(src[i] === "*" && src[i + 1] === "/")) {
                if (src[i] === "\n") out.push("\n");
                i++;
            }
            if (i < len) i += 2;
            out.push(" ");
            continue;
        }

        // HTML comment (supports both standard --> and HTML5 --!> terminators)
        if (ch === "<" && src.startsWith("<!--", i)) {
            const stdEnd = src.indexOf("-->", i + 4);
            const bangEnd = src.indexOf("--!>", i + 4);
            if (stdEnd === -1 && bangEnd === -1) break;
            if (bangEnd !== -1 && (stdEnd === -1 || bangEnd < stdEnd)) {
                i = bangEnd + 4;
            } else {
                i = stdEnd + 3;
            }
            out.push(" ");
            continue;
        }

        out.push(ch);
        i++;
    }

    return out.join("");
}

const DETERMINISM_RULES: readonly { label: string; test: (code: string) => boolean }[] = [
    { label: "Math.random", test: (c) => /\bMath\.random\b/.test(c) },
    { label: "Date", test: (c) => /\bDate\b/.test(c) },
    { label: "performance.now", test: (c) => /\bperformance\.now\b/.test(c) },
    { label: "crypto.getRandomValues", test: (c) => /\bcrypto\.getRandomValues\b/.test(c) },
    { label: "innerWidth", test: (c) => /\binnerWidth\b/.test(c) },
    { label: "innerHeight", test: (c) => /\binnerHeight\b/.test(c) },
    { label: "devicePixelRatio", test: (c) => /\bdevicePixelRatio\b/.test(c) },
    { label: "screen.", test: (c) => /\bscreen\./.test(c) },
];

const NETWORK_RULES: readonly { label: string; test: (code: string, lower: string) => boolean }[] =
    [
        { label: "fetch", test: (c) => /\bfetch\b/.test(c) },
        { label: "XMLHttpRequest", test: (c) => /\bXMLHttpRequest\b/.test(c) },
        { label: "WebSocket", test: (c) => /\bWebSocket\b/.test(c) },
        { label: "EventSource", test: (c) => /\bEventSource\b/.test(c) },
        { label: "import(", test: (c) => /\bimport\s*\(/.test(c) },
        { label: "http://", test: (_c, l) => l.includes("http://") },
        { label: "https://", test: (_c, l) => l.includes("https://") },
        { label: "<script src", test: (_c, l) => hasScriptSrcTag(l) },
        { label: "<link", test: (_c, l) => hasOpeningTag(l, "link") },
        { label: "<img", test: (_c, l) => hasOpeningTag(l, "img") },
        { label: "url(", test: (c) => /\burl\s*\(/i.test(c) },
    ];

function lastMatchIndex(code: string, re: RegExp): number {
    let last = -1;
    let m: RegExpExecArray | null = re.exec(code);
    while (m !== null) {
        last = m.index;
        m = re.exec(code);
    }
    return last;
}

/**
 * Evaluates Determinism, Network, and Capture checks purely from the sketch source.
 */
export function evaluateBridgeChecks(html: string): BridgeCheckResult[] {
    const editable = extractEditableRegion(html);
    const codeWithStrings = stripComments(editable, false);
    const codeOnly = stripComments(editable, true);
    const lowerWithStrings = codeWithStrings.toLowerCase();

    // 1. Determinism
    const detHit = DETERMINISM_RULES.find((r) => r.test(codeOnly));
    const determinism: BridgeCheckResult = detHit
        ? {
              id: "determinism",
              label: BRIDGE_PLAIN_CHECKS.determinism.label,
              status: "fail",
              found: detHit.label,
              detail: `It uses ${detHit.label}. Every random choice needs to come from alea, never from the time or the screen size.`,
          }
        : {
              id: "determinism",
              label: BRIDGE_PLAIN_CHECKS.determinism.label,
              status: "pass",
              detail: BRIDGE_PLAIN_CHECKS.determinism.passing,
          };

    // 2. Network
    const netHit = NETWORK_RULES.find((r) => r.test(codeWithStrings, lowerWithStrings));
    const network: BridgeCheckResult = netHit
        ? {
              id: "network",
              label: BRIDGE_PLAIN_CHECKS.network.label,
              status: "fail",
              found: netHit.label,
              detail: `It uses ${netHit.label}, which reaches out to the internet. Everything your piece needs has to be inside the file.`,
          }
        : {
              id: "network",
              label: BRIDGE_PLAIN_CHECKS.network.label,
              status: "pass",
              detail: BRIDGE_PLAIN_CHECKS.network.passing,
          };

    // 3. Capture: alea.ready() must appear after the last fillBackground, circle, or square call.
    const lastReady = lastMatchIndex(codeOnly, /\b(?:\$?alea)\.ready\s*\(\s*\)/g);
    const lastDraw = lastMatchIndex(codeOnly, /\b(?:fillBackground|circle|square)\s*\(/g);
    const captureOk = lastReady !== -1 && lastReady > lastDraw;
    const capture: BridgeCheckResult = captureOk
        ? {
              id: "capture",
              label: BRIDGE_PLAIN_CHECKS.capture.label,
              status: "pass",
              detail: BRIDGE_PLAIN_CHECKS.capture.passing,
          }
        : {
              id: "capture",
              label: BRIDGE_PLAIN_CHECKS.capture.label,
              status: "fail",
              detail: BRIDGE_PLAIN_CHECKS.capture.failing,
          };

    return [determinism, network, capture];
}
