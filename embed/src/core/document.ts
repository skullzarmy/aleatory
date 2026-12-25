import { buildHarnessScript } from "./harness.js";
import type { DocumentOptions } from "./types.js";

/** Default CSP blocking network while allowing inline execution. */
export const DEFAULT_CSP = [
    "default-src 'none'",
    "script-src 'unsafe-inline' 'unsafe-eval'",
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "media-src data: blob:",
    "font-src data:",
    "connect-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
].join("; ");

/** Default reset style for full-bleed rendering. */
export const DEFAULT_FRAME_STYLE =
    "html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#000}" +
    "canvas{display:block}svg{display:block;width:100%;height:100%}";

/** Whether the source has this opening tag. `<header>` is not `<head>`. */
function hasOpenTag(html: string, name: string): boolean {
    const lower = html.toLowerCase();
    const tag = `<${name}`;
    let at = lower.indexOf(tag);
    while (at !== -1) {
        if (" \t\n\f\r/>".includes(lower[at + tag.length] ?? "x")) return true;
        at = lower.indexOf(tag, at + 1);
    }
    return false;
}

/** The doctype a source opens with, past whitespace and comments, or "". */
function leadingDoctype(html: string): string {
    let at = 0;
    for (;;) {
        while (at < html.length && html[at].trim() === "") at++;
        if (!html.startsWith("<!--", at)) break;
        const end = html.indexOf("-->", at + 4);
        if (end === -1) return "";
        at = end + 3;
    }
    if (html.slice(at, at + 9).toLowerCase() !== "<!doctype") return "";
    const close = html.indexOf(">", at);
    return close === -1 ? "" : html.slice(at, close + 1);
}

/**
 * Assembles a self-contained HTML document with canonical harness and dependencies.
 *
 * The policy, harness and libraries come ahead of every byte of the source,
 * which follows whole and unmodified. A source with its own `<html>` or `<head>`
 * goes inside our open head, where the parser merges it into the tree the
 * artist wrote. The rules are `src/lib/document-core.js` in the Aleatory
 * repository, which its own renderers share.
 */
export function buildDocument(options: DocumentOptions): string {
    const harness = buildHarnessScript(options);
    const libs = (options.deps ?? [])
        .map((src) => `<script>${String(src).replace(/<\/script/gi, "<\\/script")}<\/script>`)
        .join("\n");

    const injected =
        `<meta charset="utf-8">\n` +
        `<meta http-equiv="Content-Security-Policy" content="${DEFAULT_CSP}">\n` +
        `<meta name="viewport" content="width=device-width,initial-scale=1">\n` +
        `<style id="alea-frame">${DEFAULT_FRAME_STYLE}</style>\n` +
        `<script>${harness}<\/script>\n` +
        (libs ? `${libs}\n` : "");

    const code = options.code;
    if (hasOpenTag(code, "head") || hasOpenTag(code, "html")) {
        return `${leadingDoctype(code)}<html><head>\n${injected}\n${code}`;
    }
    return `<!doctype html><html><head>\n${injected}\n</head><body>\n${code}\n</body></html>`;
}
