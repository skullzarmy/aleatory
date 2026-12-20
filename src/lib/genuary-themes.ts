/**
 * Pure reader for the versioned Genuary 2027 themes file.
 * Kept separate from `genuary-store.ts` so callers like `home.ts` never pull
 * `@upstash/redis` into client bundles.
 */
import { GENUARY_DAYS } from "./genuary";
import themesJson from "./genuary-themes.json";

export interface StoredPrompt {
    readonly title: string;
    readonly credit?: string;
    /** Whose memory the day's theme honors (Day 1: Piero, whose prompt it is). */
    readonly inMemoryOf?: string;
    /** A second theme that also counts in full for the day. */
    readonly alsoAccepted?: string;
}

let themesPublishedOverride: boolean | null = null;

/** Test hook to override the `published` flag from `genuary-themes.json`. */
export function setThemesPublishedForTesting(published: boolean | null): void {
    themesPublishedOverride = published;
}

export function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function parseDayKey(raw: string): number | null {
    if (!/^\d{1,2}$/.test(raw)) return null;
    const n = Number.parseInt(raw, 10);
    return n >= 1 && n <= GENUARY_DAYS ? n : null;
}

export function parsePromptValue(v: unknown): StoredPrompt | null {
    if (!isRecord(v) || typeof v.title !== "string" || !v.title.trim()) return null;
    const credit = typeof v.credit === "string" && v.credit.trim() ? v.credit.trim() : undefined;
    const inMemoryOf =
        typeof v.inMemoryOf === "string" && v.inMemoryOf.trim() ? v.inMemoryOf.trim() : undefined;
    const alsoAccepted =
        typeof v.alsoAccepted === "string" && v.alsoAccepted.trim()
            ? v.alsoAccepted.trim()
            : undefined;
    return {
        title: v.title.trim(),
        ...(credit ? { credit } : {}),
        ...(inMemoryOf ? { inMemoryOf } : {}),
        ...(alsoAccepted ? { alsoAccepted } : {}),
    };
}

export function readThemesFromFile(): Record<number, StoredPrompt> {
    const out: Record<number, StoredPrompt> = {};
    const days = Array.isArray(themesJson.days) ? themesJson.days : [];
    for (const item of days) {
        if (!isRecord(item)) continue;
        const day = parseDayKey(String(item.day));
        const parsed = day ? parsePromptValue(item) : null;
        if (day && parsed) out[day] = parsed;
    }
    return out;
}

export function getThemesPublished(): boolean {
    return themesPublishedOverride ?? Boolean(themesJson.published);
}

export function getRevealedThemeTitles(): Readonly<Record<number, string>> {
    if (!getThemesPublished()) return {};
    const out: Record<number, string> = {};
    for (const [day, prompt] of Object.entries(readThemesFromFile())) {
        out[Number(day)] = prompt.title;
    }
    return out;
}

/** Whose memory each day's theme honors, once themes are published (Day 1: Piero). */
export function getRevealedMemorials(): Readonly<Record<number, string>> {
    if (!getThemesPublished()) return {};
    const out: Record<number, string> = {};
    for (const [day, prompt] of Object.entries(readThemesFromFile())) {
        if (prompt.inMemoryOf) out[Number(day)] = prompt.inMemoryOf;
    }
    return out;
}
