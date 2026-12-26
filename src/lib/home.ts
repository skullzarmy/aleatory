/**
 * Home page ("the grand thoroughfare") content, seasonal Genuary strip logic,
 * hero/plaza selection, returning-visitor resolution, and redirect helpers.
 */
import { BRAND } from "./config";
import { GENUARY, genuaryDayDate, getGenuaryClockState } from "./genuary";
import { getRevealedMemorials, getRevealedThemeTitles } from "./genuary-themes";
import { BRIDGE_SETUP_MARKER } from "./bridge-detect";
import { BRIDGE_SPANS, BRIDGE_TOTAL_SPANS } from "./bridge-content";
import { getResumeSpan, getSpanStatus, type BridgeProgressState } from "./bridge-progress";
import type { Draft } from "./draft";
import type { FeedPiece } from "./feed";
import type { GeneratorSummary } from "./generator";
import { HOME_COPY, shortSeed, type DoorBranch, type ResolvedDoorBranches } from "./home-copy";

export { HOME_COPY, shortSeed, type DoorBranch, type ResolvedDoorBranches };

/** The 31 days before Day 1. */
const DECEMBER_MS = 31 * 86_400_000;

export interface GenuaryStripData {
    readonly season: "december" | "january";
    readonly day?: number;
    readonly text: string;
    readonly href: string;
}

/**
 * Seasonal Genuary strip shown above the hero from a month before the event
 * (December 1) through its last day. Returns null the rest of the year.
 */
export function getGenuaryStrip(
    now: Date = new Date(),
    prompts: Readonly<Record<number, string>> = getRevealedThemeTitles(),
    memorials: Readonly<Record<number, string>> = getRevealedMemorials(),
    windowStartIso: string = GENUARY.startsAtIso,
): GenuaryStripData | null {
    const clock = getGenuaryClockState(now.getTime(), windowStartIso);
    if (clock.phase === "before") {
        if (Date.parse(windowStartIso) - now.getTime() > DECEMBER_MS) return null;
        const { month, date } = genuaryDayDate(1, windowStartIso);
        return {
            season: "december",
            text: `Genuary ${GENUARY.year} on ${BRAND.name} starts ${month} ${date}. See how to take part.`,
            href: GENUARY.route,
        };
    }
    if (clock.phase === "live") {
        const { day } = clock;
        const prompt = prompts[day]?.trim();
        const memorial = prompt ? memorials[day] : undefined;
        const honorary = memorial ? `, in memory of ${memorial}` : "";
        return {
            season: "january",
            day,
            text: prompt
                ? `Genuary day ${day}: ${prompt}${honorary}. Make something today.`
                : `Genuary day ${day} is live. Make something today.`,
            href: GENUARY.route,
        };
    }
    return null;
}

/**
 * Builds a permanent redirect target to `/explore` when a request to `/` carries
 * legacy catalog query parameters (`sort`, `soldOut`, or `covers`).
 */
export function exploreRedirectUrl(
    query: { sort?: string; soldOut?: string; covers?: string } | undefined,
): string | null {
    if (!query) return null;
    const hasCatalogParam =
        query.sort !== undefined || query.soldOut !== undefined || query.covers !== undefined;
    if (!hasCatalogParam) return null;

    const params = new URLSearchParams();
    if (query.sort !== undefined) params.set("sort", query.sort);
    if (query.soldOut !== undefined) params.set("soldOut", query.soldOut);
    if (query.covers !== undefined) params.set("covers", query.covers);
    const qs = params.toString();
    return qs ? `/explore?${qs}` : "/explore";
}

const MS_PER_DAY = 86_400_000;

function hasUsableCover(g: GeneratorSummary): boolean {
    return Boolean(g.coverUrl) && g.coverOk !== false;
}

/**
 * Resolves an explicitly configured hero generator when live and sealed.
 * Returns null when `configuredAddress` is empty so the home hero renders
 * Aleatory's own showcase generator without appropriating third-party work.
 */
export function pickHeroGenerator(
    generators: readonly GeneratorSummary[],
    configuredAddress: string,
): GeneratorSummary | null {
    const configured = configuredAddress.trim();
    if (!configured) return null;
    return generators.find((g) => !g.paused && g.sealed && g.address === configured) ?? null;
}

/** Picks the N most recently published live generators that have working covers. */
export function pickPlazaGenerators(
    generators: readonly GeneratorSummary[],
    limit = 8,
): GeneratorSummary[] {
    return generators
        .filter((g) => !g.paused && g.sealed && hasUsableCover(g))
        .sort((a, b) => (b.firstActivity ?? "").localeCompare(a.firstActivity ?? ""))
        .slice(0, limit);
}

/** Counts pieces minted in the last 24 hours. */
export function countMintsLast24h(
    pieces: readonly FeedPiece[],
    nowMs: number = Date.now(),
): number {
    let count = 0;
    for (const p of pieces) {
        if (!p.mintedAt) continue;
        const ts = Date.parse(p.mintedAt);
        if (!Number.isFinite(ts)) continue;
        const age = nowMs - ts;
        if (age >= -60_000 && age <= MS_PER_DAY) {
            count++;
        }
    }
    return count;
}

/**
 * Extracts the first `maxLines` lines of art code from a generator HTML document
 * for the "How it works" panel.
 */
export function extractHeroArtLines(code: string, maxLines = 10): string[] {
    if (!code) return [];

    let body = code;
    const markerIdx = code.indexOf(BRIDGE_SETUP_MARKER);
    if (markerIdx !== -1) {
        body = code.slice(markerIdx + BRIDGE_SETUP_MARKER.length);
        const closeScript = body.toLowerCase().indexOf("</script");
        if (closeScript !== -1) body = body.slice(0, closeScript);
    } else {
        // Extract the largest inline script block (skipping JSON/importmap script tags).
        const lower = code.toLowerCase();
        let pos = 0;
        let best = "";
        while (pos < code.length) {
            const openStart = lower.indexOf("<script", pos);
            if (openStart === -1) break;
            const openEnd = lower.indexOf(">", openStart);
            if (openEnd === -1) break;
            const closeStart = lower.indexOf("</script", openEnd + 1);
            if (closeStart === -1) break;
            const openTag = lower.slice(openStart, openEnd + 1);
            const content = code.slice(openEnd + 1, closeStart);
            if (
                !openTag.includes("application/json") &&
                !openTag.includes("importmap") &&
                content.trim().length > best.length
            ) {
                best = content;
            }
            pos = closeStart + 9;
        }
        if (best) body = best;
    }

    // Skip local dev-harness shims (`if (!window.$alea) { ... }`) so the excerpt shows the artist's rules.
    const harnessMatch = /if\s*\(\s*!\s*window\.\$alea\s*\)/.exec(body);
    if (harnessMatch) {
        const openBrace = body.indexOf("{", harnessMatch.index);
        if (openBrace !== -1) {
            let depth = 0;
            let endIdx = -1;
            for (let i = openBrace; i < body.length; i++) {
                if (body[i] === "{") depth++;
                else if (body[i] === "}") {
                    depth--;
                    if (depth === 0) {
                        endIdx = i + 1;
                        break;
                    }
                }
            }
            if (endIdx !== -1 && body.slice(endIdx).trim().length > 0) {
                body = body.slice(endIdx);
            }
        }
    }

    const rawLines = body.replace(/\r\n/g, "\n").split("\n");
    // Drop leading empty lines and HTML comment wrappers.
    let start = 0;
    while (start < rawLines.length && rawLines[start].trim() === "") start++;
    const slice = rawLines.slice(start, start + maxLines);

    // Strip shared leading indentation so snippets sit cleanly flush-left.
    const nonBlank = slice.filter((l) => l.trim().length > 0);
    const minIndent = nonBlank.reduce((min, l) => {
        const m = /^(\s*)/.exec(l);
        return Math.min(min, m ? m[1].length : 0);
    }, Number.POSITIVE_INFINITY);
    const trimBy = Number.isFinite(minIndent) ? minIndent : 0;

    return slice.map((l) => (trimBy > 0 ? l.slice(trimBy) : l));
}

export function requiredStepIdsBySpan(): Record<number, readonly string[]> {
    const map: Record<number, readonly string[]> = {};
    for (const span of BRIDGE_SPANS) {
        map[span.number] =
            span.mode === "steps"
                ? (span.steps ?? []).filter((s) => !s.informational).map((s) => s.id)
                : span.goal
                  ? [span.goal.id]
                  : [];
    }
    return map;
}

/**
 * Resolves returning-visitor branch labels and targets from browser-local state.
 */
export function resolveReturningBranches(input: {
    latestDraft?: Pick<Draft, "id" | "name"> | null;
    bridgeProgress?: BridgeProgressState | null;
    walletAddress?: string | null;
}): ResolvedDoorBranches {
    const collectPrimary: DoorBranch = HOME_COPY.doors.collect.primary;
    const collectSecondary: DoorBranch = input.walletAddress
        ? HOME_COPY.doors.collect.returningSecondary
        : HOME_COPY.doors.collect.secondary;

    const draftName = input.latestDraft?.name?.trim() || "Untitled";
    const makePrimary: DoorBranch = input.latestDraft
        ? { label: `Continue ${draftName}`, href: `/studio/${input.latestDraft.id}` }
        : HOME_COPY.doors.make.primary;

    let makeSecondary: DoorBranch = HOME_COPY.doors.make.secondary;
    if (input.bridgeProgress) {
        const required = requiredStepIdsBySpan();
        const completedCount = BRIDGE_SPANS.filter(
            (s) =>
                getSpanStatus(
                    input.bridgeProgress as BridgeProgressState,
                    s.number,
                    required[s.number],
                ) === "Done",
        ).length;
        const resume = getResumeSpan(input.bridgeProgress, required);
        if (completedCount >= BRIDGE_TOTAL_SPANS) {
            makeSecondary = HOME_COPY.doors.make.returningFinishedSecondary;
        } else if (resume.started) {
            makeSecondary = {
                label: `Continue the Bridge, step ${resume.nextStep}`,
                href: `/bridge/${resume.nextStep}`,
            };
        }
    }

    return { collectPrimary, collectSecondary, makePrimary, makeSecondary };
}
