/** Server read behind `/genuary/theater`: every revealed entry, newest first. */
import { fetchGenuaryEntries } from "./genuary-chain";
import {
    getGenuaryNow,
    getRevealedPrompts,
    revealedThroughDay,
    safePublicRead,
} from "./genuary-store";
import type { TheaterEntry } from "./genuary-theater";
import { resolveNames } from "./identity";
import { shortAddress } from "./utils";

export async function theaterPlaylist(): Promise<TheaterEntry[]> {
    const now = getGenuaryNow();
    const maxDay = revealedThroughDay(now);
    if (maxDay === 0) return [];
    const [snapshot, { data: prompts }] = await Promise.all([
        fetchGenuaryEntries(),
        safePublicRead("theater:prompts", () => getRevealedPrompts(now), {}),
    ]);
    if (snapshot.partial && snapshot.entries.length === 0) {
        throw new Error("the entries are out of reach");
    }
    const entries = snapshot.entries.filter((e) => e.day <= maxDay);
    const names = await resolveNames(entries.flatMap((e) => e.creators)).catch(
        () => new Map<string, string>(),
    );
    return entries.map((e) => ({
        address: e.address,
        name: e.name,
        artists: e.creators.map((c) => names.get(c) ?? shortAddress(c)),
        day: e.day,
        theme: prompts[e.day]?.title ?? null,
        coverUrl: e.coverUrl ?? null,
    }));
}
