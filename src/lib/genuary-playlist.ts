/** Server read behind `/genuary/theater`: every revealed entry on show, newest first. */
import { fetchGenuaryEntries, onShow } from "./genuary-chain";
import {
    getGenuaryNow,
    getRevealedPrompts,
    revealedThroughDay,
    safePublicRead,
} from "./genuary-store";
import type { TheaterEntry } from "./genuary-theater";
import { resolveNames } from "./identity";
import { shortAddress } from "./utils";

/** `hidden` adds the entries their artists have paused, for the jury. */
export async function theaterPlaylist({
    hidden = false,
}: {
    readonly hidden?: boolean;
} = {}): Promise<TheaterEntry[]> {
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
    const entries = (hidden ? snapshot.entries : onShow(snapshot.entries)).filter(
        (e) => e.day <= maxDay,
    );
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
