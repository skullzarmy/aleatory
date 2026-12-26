/** Finding a way around a ballot: what is on show, and in which order. Free of React so it is testable. */
import type { GenuaryAwardId } from "./genuary";
import type { JuryPiece } from "./genuary-jury-desk";

export type FilterId =
    "all" | "unwatched" | "saved" | "picks" | "out" | "winners" | Exclude<GenuaryAwardId, "grand">;

export const SORTS = [
    { id: "day", label: "Day" },
    { id: "newest", label: "Newest" },
    { id: "title", label: "Title A to Z" },
    { id: "artist", label: "Artist A to Z" },
    { id: "shuffle", label: "Shuffle" },
] as const;
export type SortId = (typeof SORTS)[number]["id"];

/** What a juror has asked to see. */
export interface View {
    readonly query: string;
    readonly filter: FilterId;
    readonly day: number | null;
    readonly sort: SortId;
    /** Which shuffle. The same number always gives the same order. */
    readonly seed: number;
}

export const EVERYTHING: View = { query: "", filter: "all", day: null, sort: "day", seed: 0 };

/** Everything back on show, in the order it was in. */
export const cleared = (view: View): View => ({ ...EVERYTHING, sort: view.sort, seed: view.seed });

export const isNarrowed = (view: View) =>
    words(view.query).length > 0 || view.filter !== "all" || view.day !== null;

const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** The words of a search. A handle can be typed with its @. */
const words = (query: string) =>
    fold(query)
        .split(/\s+/)
        .map((word) => word.replace(/^@/, ""))
        .filter(Boolean);

/** Everything a piece can be found by, folded once for a whole visit. */
export function searchText(piece: JuryPiece): string {
    return fold([piece.name, ...piece.artists, ...piece.wallets, piece.theme ?? ""].join("\n"));
}

const byText = new Intl.Collator("en", { sensitivity: "base", numeric: true }).compare;

/** A piece's place in a shuffle. It hangs on the piece alone, so a new arrival moves nobody else. */
function shuffleRank(address: string, seed: number): number {
    let h = 0x811c9dc5 ^ seed;
    for (let i = 0; i < address.length; i++) {
        h = Math.imul(h ^ address.charCodeAt(i), 0x01000193);
    }
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    return (h ^ (h >>> 16)) >>> 0;
}

export function sortPieces(
    pieces: readonly JuryPiece[],
    { sort, seed }: Pick<View, "sort" | "seed">,
): JuryPiece[] {
    const oldest = (a: JuryPiece, b: JuryPiece) => a.publishedIso.localeCompare(b.publishedIso);
    const order: Record<SortId, (a: JuryPiece, b: JuryPiece) => number> = {
        day: (a, b) => a.day - b.day || oldest(a, b),
        newest: (a, b) => oldest(b, a),
        title: (a, b) => byText(a.name, b.name) || oldest(a, b),
        artist: (a, b) => byText(a.artists.join(" "), b.artists.join(" ")) || oldest(a, b),
        shuffle: (a, b) => shuffleRank(a.address, seed) - shuffleRank(b.address, seed),
    };
    return [...pieces].sort(order[sort]);
}

/** The pieces a view shows, in its order. `passes` answers for its filter. */
export function viewPieces(
    pieces: readonly JuryPiece[],
    view: View,
    passes: (piece: JuryPiece) => boolean,
    textOf: (piece: JuryPiece) => string = searchText,
): JuryPiece[] {
    const asked = words(view.query);
    return sortPieces(
        pieces.filter((p) => {
            if (view.day !== null && p.day !== view.day) return false;
            if (!passes(p)) return false;
            if (asked.length === 0) return true;
            const text = textOf(p);
            return asked.every((word) => text.includes(word));
        }),
        view,
    );
}

/** The days a ballot has pieces for, with their themes. */
export function daysOf(pieces: readonly JuryPiece[]): { day: number; theme: string | null }[] {
    const days = new Map(pieces.map((p) => [p.day, p.theme]));
    return [...days].map(([day, theme]) => ({ day, theme })).sort((a, b) => a.day - b.day);
}
