/**
 * Home page ("the grand thoroughfare") content, seasonal Genuary strip logic,
 * hero/plaza selection, returning-visitor resolution, and redirect helpers.
 */
import { BRAND } from "./config";
import { GENUARY } from "./genuary";
import { BRIDGE_SETUP_MARKER } from "./bridge-detect";
import { BRIDGE_SPANS, BRIDGE_TOTAL_SPANS } from "./bridge-content";
import { getResumeSpan, getSpanStatus, type BridgeProgressState } from "./bridge-progress";
import type { Draft } from "./draft";
import type { FeedPiece } from "./feed";
import type { GeneratorSummary } from "./generator";

export const HOME_COPY = {
    meta: {
        title: `${BRAND.name}: Art written in code. Drawn by chance.`,
        description:
            "Stored on Tezos, rendering forever. Collect a one-of-a-kind piece drawn just for you, or make generative art of your own.",
    },
    skipToDoors: "Skip to Collect and Make",
    hero: {
        headline: "Art written in code. Drawn by chance.",
        subline: "Stored on Tezos, rendering forever.",
        newSeedLabel: "New seed",
        fallbackTitle: "The Bridge: Wobble Grid",
        fallbackArtist: BRAND.name,
    },
    doors: {
        collect: {
            title: "Collect",
            line: "Own a one-of-a-kind piece, drawn just for you when you mint.",
            primary: { label: "Browse generators", href: "/explore" },
            secondary: { label: "New to Tezos? Start here", href: "/tezos" },
            returningSecondary: { label: "Your pieces", href: "/mine" },
        },
        make: {
            title: "Make",
            line: "Write the rules. Every collector gets a new original.",
            primary: { label: "Open Studio", href: "/studio" },
            secondary: { label: "New to code? Take the Bridge", href: "/bridge" },
            returningFinishedSecondary: { label: "Starter kits", href: "/templates" },
            previewCaption: "Code on the left changes the drawing on the right.",
        },
    },
    plaza: {
        heading: "Live now",
        browseAll: { label: "Browse all generators", href: "/explore" },
    },
    howItWorks: {
        heading: "How Aleatory works",
        steps: [
            { caption: "An artist writes the rules." },
            { caption: "Every mint brings its own seed." },
            { caption: "Together they draw a piece that's yours alone." },
        ] as const,
    },
    trust: [
        {
            id: "on-chain",
            title: "Fully on-chain.",
            body: "Every generator's code lives on Tezos itself.",
        },
        {
            id: "redrawn",
            title: "Redrawn forever.",
            body: "Anyone can redraw any piece from its seed.",
        },
        {
            id: "permanent",
            title: "Nothing to go dark.",
            body: "Pieces render from the chain, with no servers to keep alive.",
        },
        {
            id: "open-source",
            title: "Open source.",
            body: "Aleatory's own code is public domain.",
        },
    ] as const,
} as const;

export interface GenuaryStripData {
    readonly season: "december" | "january";
    readonly day?: number;
    readonly text: string;
    readonly href: string;
}

/**
 * Seasonal Genuary strip shown above the hero from Dec 1 through Jan 31 (UTC).
 * Returns null from February through November.
 */
export function getGenuaryStrip(
    now: Date = new Date(),
    prompts: Readonly<Record<number, string>> = GENUARY.prompts,
): GenuaryStripData | null {
    const month = now.getUTCMonth(); // 0 = Jan, 11 = Dec
    if (month === 11) {
        return {
            season: "december",
            text: `Genuary ${GENUARY.year} on ${BRAND.name} starts January 1. See how to take part.`,
            href: GENUARY.route,
        };
    }
    if (month === 0) {
        const day = now.getUTCDate();
        const prompt = prompts[day]?.trim();
        return {
            season: "january",
            day,
            text: prompt
                ? `Genuary day ${day}: ${prompt}. Make something today.`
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
const THIRTY_DAYS_MS = 30 * MS_PER_DAY;

function hasUsableCover(g: GeneratorSummary): boolean {
    return Boolean(g.coverUrl) && g.coverOk !== false;
}

/**
 * Selects the hero generator: uses `configuredAddress` when live, otherwise picks
 * the live generator with a cover that had the most mints in the last 30 days.
 */
export function pickHeroGenerator(
    generators: readonly GeneratorSummary[],
    recentPieces: readonly FeedPiece[],
    configuredAddress: string,
    nowMs: number = Date.now(),
): GeneratorSummary | null {
    const live = generators.filter((g) => !g.paused && g.sealed);
    if (live.length === 0) return null;

    const configured = configuredAddress.trim();
    if (configured) {
        const exact = live.find((g) => g.address === configured);
        if (exact) return exact;
    }

    const withCovers = live.filter(hasUsableCover);
    const verifiedCovers = withCovers.filter((g) => g.coverOk === true);
    const pool =
        verifiedCovers.length > 0 ? verifiedCovers : withCovers.length > 0 ? withCovers : live;

    const mints30d = new Map<string, number>();
    for (const p of recentPieces) {
        if (!p.mintedAt) continue;
        const ts = Date.parse(p.mintedAt);
        if (!Number.isFinite(ts) || nowMs - ts > THIRTY_DAYS_MS || ts > nowMs + MS_PER_DAY) {
            continue;
        }
        mints30d.set(p.contract, (mints30d.get(p.contract) ?? 0) + 1);
    }

    return [...pool].sort((a, b) => {
        const recentDiff = (mints30d.get(b.address) ?? 0) - (mints30d.get(a.address) ?? 0);
        if (recentDiff !== 0) return recentDiff;
        const totalDiff = b.minted - a.minted;
        if (totalDiff !== 0) return totalDiff;
        return (b.firstActivity ?? "").localeCompare(a.firstActivity ?? "");
    })[0];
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

/** Truncates a seed cleanly for compact UI labels (`oo7a3f…8b2c`). */
export function shortSeed(seed: string): string {
    if (!seed) return "";
    if (seed.length <= 14) return seed;
    return `${seed.slice(0, 8)}…${seed.slice(-4)}`;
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

export interface DoorBranch {
    readonly label: string;
    readonly href: string;
}

export interface ResolvedDoorBranches {
    readonly collectPrimary: DoorBranch;
    readonly collectSecondary: DoorBranch;
    readonly makePrimary: DoorBranch;
    readonly makeSecondary: DoorBranch;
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
