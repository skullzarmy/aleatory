/** Server read behind a wallet's Genuary Wrapped. */
import { fetchGenuaryEntries } from "./genuary-chain";
import { getCachedCupStandings } from "./genuary-cup-chain";
import { getCupWindowDates } from "./genuary-cup-visibility";
import { readStampCard } from "./genuary-stamp-card";
import { getGenuaryWindowStartIso } from "./genuary-store";
import {
    wrapped,
    wrappedFacts,
    wrappedHeadline,
    type Wrapped,
    type WrappedFact,
    type WrappedHeadline,
} from "./genuary-wrapped";
import { resolveNames } from "./identity";
import { shortAddress } from "./utils";

export interface WrappedStory {
    readonly name: string | null;
    readonly label: string;
    readonly month: Wrapped;
    /** Null for a wallet that sat the event out. */
    readonly headline: WrappedHeadline | null;
    readonly facts: readonly WrappedFact[];
    readonly degraded: boolean;
}

export async function readWrapped(wallet: string): Promise<WrappedStory> {
    const windowStartIso = getGenuaryWindowStartIso();
    const [{ card, degraded }, snapshot, cup] = await Promise.all([
        readStampCard(wallet),
        fetchGenuaryEntries(),
        getCachedCupStandings(),
    ]);
    const month = wrapped({
        card,
        windowStartIso,
        entries: snapshot.entries,
        count: cup.data,
        countIsFinal: cup.finalResult !== null,
    });
    const artist = month.favorite?.artist;
    const names = await resolveNames([wallet, ...(artist ? [artist] : [])]).catch(
        () => new Map<string, string>(),
    );
    const name = names.get(wallet) ?? null;
    return {
        name,
        label: name ?? shortAddress(wallet),
        month,
        headline: wrappedHeadline(month),
        facts: wrappedFacts(month, {
            favoriteName: artist ? (names.get(artist) ?? shortAddress(artist)) : null,
            finalCountDate: getCupWindowDates(windowStartIso).publishDate,
        }),
        degraded: degraded || cup.degraded,
    };
}
