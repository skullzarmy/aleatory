/**
 * Case-insensitive, attribute-aware HTML tag helpers and strict HTTPS host
 * validation used across Bridge static checks, sketch tooling, and tests.
 *
 * Avoids brittle tag-filtering regexes (uppercase tags, closing-tag whitespace,
 * intermediate attributes) and substring URL prefix checks (host suffix bypasses).
 */

function isTagNameBoundary(ch: string | undefined): boolean {
    return (
        ch === undefined ||
        ch === ">" ||
        ch === "/" ||
        ch === " " ||
        ch === "\t" ||
        ch === "\n" ||
        ch === "\r" ||
        ch === "\f"
    );
}

/**
 * Finds the index of the next opening tag `<tagName` (ASCII case-insensitive)
 * followed by a valid HTML tag-name boundary, starting from `fromIndex`.
 */
export function findOpeningTagIndex(html: string, tagName: string, fromIndex = 0): number {
    const lower = html.toLowerCase();
    const needle = `<${tagName.toLowerCase()}`;
    let idx = lower.indexOf(needle, fromIndex);
    while (idx !== -1) {
        const after = lower[idx + needle.length];
        if (isTagNameBoundary(after)) return idx;
        idx = lower.indexOf(needle, idx + needle.length);
    }
    return -1;
}

/**
 * Finds the index of the next closing tag `</tagName` (ASCII case-insensitive)
 * followed by optional whitespace and `>`, starting from `fromIndex`.
 */
export function findClosingTagIndex(html: string, tagName: string, fromIndex = 0): number {
    const lower = html.toLowerCase();
    const needle = `</${tagName.toLowerCase()}`;
    let idx = lower.indexOf(needle, fromIndex);
    while (idx !== -1) {
        let cursor = idx + needle.length;
        while (
            cursor < lower.length &&
            (lower[cursor] === " " ||
                lower[cursor] === "\t" ||
                lower[cursor] === "\n" ||
                lower[cursor] === "\r" ||
                lower[cursor] === "\f")
        ) {
            cursor++;
        }
        if (lower[cursor] === ">") return idx;
        idx = lower.indexOf(needle, idx + needle.length);
    }
    return -1;
}

/**
 * Extracts the body of the first `<script>` element regardless of tag casing,
 * opening-tag attributes, or whitespace before `>` in the closing tag.
 */
export function extractInlineScript(html: string): string | null {
    const openStart = findOpeningTagIndex(html, "script", 0);
    if (openStart === -1) return null;
    const openEnd = html.indexOf(">", openStart);
    if (openEnd === -1) return null;
    const closeStart = findClosingTagIndex(html, "script", openEnd + 1);
    if (closeStart === -1) return null;
    return html.slice(openEnd + 1, closeStart);
}

/**
 * Returns true if `html` contains any `<tagName ...>` opening tag (case-insensitive,
 * honoring tag-name boundaries so `<link>` matches `<LINK\trel=...>` but not `<linker>`).
 */
export function hasOpeningTag(html: string, tagName: string): boolean {
    return findOpeningTagIndex(html, tagName, 0) !== -1;
}

/**
 * Returns true if `html` contains a `<script ... src=...>` tag regardless of tag
 * casing, newlines/tabs, or attributes appearing before `src`.
 */
export function hasScriptSrcTag(html: string): boolean {
    const lower = html.toLowerCase();
    let idx = findOpeningTagIndex(lower, "script", 0);
    while (idx !== -1) {
        const closeBracket = lower.indexOf(">", idx);
        const attrSlice =
            closeBracket === -1 ? lower.slice(idx + 7) : lower.slice(idx + 7, closeBracket);
        if (/(?:^|[\s/])src(?:\s*=|\s|$)/.test(attrSlice)) {
            return true;
        }
        idx = findOpeningTagIndex(lower, "script", idx + 7);
    }
    return false;
}

/**
 * Strict URL allowlist check: requires `https:` (no credentials) and exact hostname
 * membership in `allowedHosts`, rejecting host-suffix tricks like `aleatory.art.evil.com`.
 */
export function isAllowedHttpsUrl(raw: string, allowedHosts: ReadonlySet<string>): boolean {
    try {
        const parsed = new URL(raw);
        if (parsed.protocol !== "https:") return false;
        if (parsed.username || parsed.password) return false;
        return allowedHosts.has(parsed.hostname.toLowerCase());
    } catch {
        return false;
    }
}
