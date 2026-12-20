/**
 * Pure reader for the versioned Genuary 2027 themes file.
 * Kept separate from `genuary-store.ts` so callers like `home.ts` never pull
 * `@upstash/redis` into client bundles.
 */
import { GENUARY_DAYS } from "./genuary";
import themesJson from "./genuary-themes.json";

export interface StoredPromptTribute {
    readonly title: string;
    readonly note: string;
    /** Who the honorary theme remembers and credits, e.g. the prompt's author. */
    readonly credit?: string;
    /** Where the theme first ran, e.g. "Genuary 2026, Day 1". */
    readonly origin?: string;
}

export interface StoredPrompt {
    readonly title: string;
    readonly credit?: string;
    readonly tribute?: StoredPromptTribute;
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
    const tribute =
        isRecord(v.tribute) &&
        typeof v.tribute.title === "string" &&
        v.tribute.title.trim() &&
        typeof v.tribute.note === "string" &&
        v.tribute.note.trim()
            ? {
                  title: v.tribute.title.trim(),
                  note: v.tribute.note.trim(),
                  ...(typeof v.tribute.credit === "string" && v.tribute.credit.trim()
                      ? { credit: v.tribute.credit.trim() }
                      : {}),
                  ...(typeof v.tribute.origin === "string" && v.tribute.origin.trim()
                      ? { origin: v.tribute.origin.trim() }
                      : {}),
              }
            : undefined;
    return {
        title: v.title.trim(),
        ...(credit ? { credit } : {}),
        ...(tribute ? { tribute } : {}),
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

/** Honorary themes by day, once themes are published (Day 1: Piero's prompt). */
export function getRevealedTributes(): Readonly<Record<number, StoredPromptTribute>> {
    if (!getThemesPublished()) return {};
    const out: Record<number, StoredPromptTribute> = {};
    for (const [day, prompt] of Object.entries(readThemesFromFile())) {
        if (prompt.tribute) out[Number(day)] = prompt.tribute;
    }
    return out;
}
