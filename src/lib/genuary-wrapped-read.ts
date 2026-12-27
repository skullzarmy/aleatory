/** Server read behind a wallet's Genuary Wrapped. */
import { piecesFor } from "./feed";
import { fetchGenuaryEntries } from "./genuary-chain";
import { getCachedCupStandings } from "./genuary-cup-chain";
import { activeCupWinner } from "./genuary-cup-core.mjs";
import { getCupWindowDates } from "./genuary-cup-visibility";
import { readStampCard } from "./genuary-stamp-card";
import { getGenuaryWindowStartIso } from "./genuary-store";
import { spread } from "./genuary-wall";
import {
    bestLine,
    wrapped,
    wrappedScenes,
    type WrappedPiece,
    type WrappedScene,
} from "./genuary-wrapped";
import { resolveNames } from "./identity";
import { shortAddress } from "./utils";

/** A piece as the page and the story show it. */
export interface StoryPiece extends Omit<WrappedPiece, "coverUrl"> {
    /** Names, in the order of `creators`. */
    readonly artists: readonly string[];
    readonly imageUrl: string | null;
}
export interface StoryScene extends Omit<WrappedScene, "pieces"> {
    readonly pieces: readonly StoryPiece[];
}

export interface WrappedStory {
    readonly wallet: string;
    readonly name: string | null;
    readonly label: string;
    /** Null for a wallet with no art in its month. */
    readonly best: string | null;
    readonly scenes: readonly StoryScene[];
    /** Pieces from across the month, for a wall of them. */
    readonly wall: readonly StoryPiece[];
    readonly degraded: boolean;
}

const WALL = 24;

export async function readWrapped(wallet: string): Promise<WrappedStory> {
    const [{ card, degraded }, snapshot, cup] = await Promise.all([
        readStampCard(wallet),
        fetchGenuaryEntries(),
        getCachedCupStandings(),
    ]);
    const month = wrapped({
        card,
        entries: snapshot.entries,
        count: cup.data,
        countIsFinal: cup.finalResult !== null,
        winner: activeCupWinner(cup.finalResult)?.wallet ?? null,
    });

    const wall = spread(month.art, WALL);
    const wallets = [
        wallet,
        ...(month.fan ? [month.fan.wallet] : []),
        ...[...month.art, ...(month.fan?.pieces ?? [])].flatMap((p) => p.creators),
    ];
    const names = await resolveNames([...new Set(wallets)]).catch(() => new Map<string, string>());
    const nameOf = (w: string) => names.get(w) ?? shortAddress(w);
    const scenes = wrappedScenes(month, {
        label: nameOf(wallet),
        nameOf,
        finalCountDate: getCupWindowDates(getGenuaryWindowStartIso()).publishDate,
    });

    const tokens = new Map(
        [...wall, ...scenes.flatMap((s) => s.pieces)].flatMap((p) =>
            p.tokenId === null ? [] : [[p.key, { generator: p.generator, tokenId: p.tokenId }]],
        ),
    );
    const rendered = await piecesFor([...tokens.values()]).catch(() => null);
    const show = ({ coverUrl, ...piece }: WrappedPiece): StoryPiece => {
        const still = rendered?.get(piece.key);
        return {
            ...piece,
            artists: piece.creators.map(nameOf),
            imageUrl: (still && !still.pending && still.imageUrl) || coverUrl,
        };
    };
    return {
        wallet,
        name: names.get(wallet) ?? null,
        label: nameOf(wallet),
        best: bestLine(month, nameOf),
        scenes: scenes.map((s) => ({ ...s, pieces: s.pieces.map(show) })),
        wall: wall.map(show),
        degraded: degraded || cup.degraded,
    };
}
