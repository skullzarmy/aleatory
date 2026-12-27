/**
 * Genuary Wrapped: one wallet's month, told in the art it made and collected.
 * It reads what the event already keeps, the entries, the stamp card's days and
 * the Collector's Cup count, and saves nothing of its own.
 */
import { GENUARY_DAYS } from "./genuary";
import type { CupCountResult } from "./genuary-cup-core.mjs";
import { CUP_PRIZE, ordinal } from "./genuary-cup-copy";
import type { StampCard, StampEntry } from "./genuary-stamps";
import { spread } from "./genuary-wall";
import { plural } from "./utils";

export type WrappedEntry = StampEntry & { readonly coverUrl?: string };

/** Something the wallet made, or a piece it or somebody else collected. */
export interface WrappedPiece {
    readonly key: string;
    readonly generator: string;
    /** Null for an entry itself, which every run draws anew. */
    readonly tokenId: string | null;
    readonly name: string;
    /** Wallets, in credit order. */
    readonly creators: readonly string[];
    readonly day: number;
    readonly coverUrl: string | null;
}

export interface Wrapped {
    readonly wallet: string;
    readonly made: {
        readonly entries: readonly WrappedPiece[];
        /** What other wallets collected from them. */
        readonly pieces: number;
        readonly collectors: number;
    };
    readonly collected: { readonly pieces: readonly WrappedPiece[]; readonly artists: number };
    /** Everything above in the order it happened. */
    readonly art: readonly WrappedPiece[];
    /** Whoever collected most from this wallet. Null below two pieces. */
    readonly fan: { readonly wallet: string; readonly pieces: readonly WrappedPiece[] } | null;
    /** The artist this wallet collected most from. Null below two pieces. */
    readonly favorite: { readonly artist: string; readonly pieces: readonly WrappedPiece[] } | null;
    /** Most days in a row with something made, or collected on the day itself. */
    readonly streak: {
        readonly days: number;
        readonly from: number;
        readonly pieces: readonly WrappedPiece[];
    };
    /** Something made on every day of the month. */
    readonly everyDay: boolean;
    readonly cup: {
        readonly rank: number;
        readonly of: number;
        readonly final: boolean;
        readonly won: boolean;
    } | null;
}

type Collects = Pick<CupCountResult, "counted" | "excluded">;

/** What the count read as collected. A wallet the Cup leaves out still collected its month. */
const collectsIn = (count: Collects) => [
    ...count.counted,
    ...count.excluded.filter((r) => r.code === "ineligible"),
];

/** What the whole month came to. */
export interface MonthTotals {
    readonly pieces: number;
    readonly artists: number;
    /** Wallets that collected another artist's entry. */
    readonly collectors: number;
}

export function monthTotals(entries: readonly WrappedEntry[], count: Collects): MonthTotals {
    const creatorsOf = new Map(entries.map((e) => [e.address, e.creators]));
    const collected = collectsIn(count).filter(
        (r) => creatorsOf.get(r.generator)?.includes(r.wallet) === false,
    );
    return {
        pieces: entries.length,
        artists: new Set(entries.flatMap((e) => e.creators)).size,
        collectors: new Set(collected.map((r) => r.wallet)).size,
    };
}

/** The one with the most pieces, and at least two. A tie goes to whoever came first. */
function most(by: ReadonlyMap<string, ReadonlyMap<string, WrappedPiece>>) {
    let top: { wallet: string; pieces: WrappedPiece[] } | null = null;
    for (const [wallet, pieces] of by) {
        if (pieces.size > Math.max(1, top?.pieces.length ?? 0)) {
            top = { wallet, pieces: [...pieces.values()] };
        }
    }
    return top;
}

export function wrapped(input: {
    readonly card: StampCard;
    readonly entries: readonly WrappedEntry[];
    readonly count: Pick<CupCountResult, "counted" | "excluded" | "standings">;
    readonly countIsFinal: boolean;
    /** Who the prize goes to, once the count is final. */
    readonly winner: string | null;
}): Wrapped {
    const { card, count } = input;
    const { wallet } = card;
    const entryOf = new Map(input.entries.map((e) => [e.address, e]));
    const pieceOf = (e: WrappedEntry, tokenId: string | null): WrappedPiece => ({
        key: tokenId === null ? e.address : `${e.address}:${tokenId}`,
        generator: e.address,
        tokenId,
        name: tokenId === null ? e.name : `${e.name} #${Number(tokenId) + 1}`,
        creators: e.creators,
        day: e.day,
        coverUrl: e.coverUrl ?? null,
    });

    const mine = new Map<string, { piece: WrappedPiece; at: number }>();
    const fromMe = new Set<string>();
    const byCollector = new Map<string, Map<string, WrappedPiece>>();
    const byArtist = new Map<string, Map<string, WrappedPiece>>();
    const add = (
        to: Map<string, Map<string, WrappedPiece>>,
        whose: string,
        piece: WrappedPiece,
    ) => {
        to.set(whose, (to.get(whose) ?? new Map<string, WrappedPiece>()).set(piece.key, piece));
    };
    const collects = collectsIn(count).sort(
        (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.opId - b.opId,
    );
    for (const row of collects) {
        const entry = entryOf.get(row.generator);
        if (!entry || entry.creators.includes(row.wallet)) continue;
        const piece = pieceOf(entry, row.tokenId);
        if (entry.creators.includes(wallet)) {
            fromMe.add(piece.key);
            add(byCollector, row.wallet, piece);
        }
        if (row.wallet !== wallet || mine.has(piece.key)) continue;
        mine.set(piece.key, { piece, at: Date.parse(row.timestamp) });
        for (const artist of entry.creators) add(byArtist, artist, piece);
    }

    const entries = input.entries
        .filter((e) => e.creators.includes(wallet))
        .map((e) => ({ piece: pieceOf(e, null), at: Date.parse(e.sealedAt) }))
        .sort((a, b) => a.at - b.at);
    const art = [...entries, ...mine.values()].sort((a, b) => a.at - b.at).map((x) => x.piece);

    const shown = card.days.filter((d) => d.made || d.collected?.gold);
    let run: typeof shown = [];
    let longest: typeof shown = [];
    for (const day of shown) {
        run = run.at(-1)?.day === day.day - 1 ? [...run, day] : [day];
        if (run.length > longest.length) longest = run;
    }
    const streakPieces = longest.flatMap(({ made, collected }) => {
        const entry = entryOf.get(made?.generator ?? collected?.generator ?? "");
        return entry ? [pieceOf(entry, made?.generator ? null : (collected?.tokenId ?? null))] : [];
    });

    const favorite = most(byArtist);
    const standing = count.standings.find((s) => s.wallet === wallet);
    const won = input.countIsFinal && input.winner === wallet;
    return {
        wallet,
        made: {
            entries: entries.map((e) => e.piece),
            pieces: fromMe.size,
            collectors: byCollector.size,
        },
        collected: { pieces: [...mine.values()].map((x) => x.piece), artists: byArtist.size },
        art,
        fan: most(byCollector),
        favorite: favorite && { artist: favorite.wallet, pieces: favorite.pieces },
        streak: { days: longest.length, from: longest[0]?.day ?? 0, pieces: streakPieces },
        everyDay: card.madeCount === GENUARY_DAYS,
        // A first place that was given up belongs to the next in line.
        cup:
            standing && (won || !input.countIsFinal || standing.rank > 1)
                ? {
                      rank: standing.rank,
                      of: count.standings.length,
                      final: input.countIsFinal,
                      won,
                  }
                : null,
    };
}

/** A line as its owner reads it, and as everybody else does. */
export interface Said {
    readonly own: string;
    readonly others: string;
}

export type WrappedSceneKind = "first" | "made" | "fan" | "collected" | "artist" | "streak" | "cup";

/** One screen of the story: a line, a smaller one, and the art behind them. */
export interface WrappedScene {
    readonly kind: WrappedSceneKind;
    readonly line: Said;
    /** Empty where the line says it all. */
    readonly small: Said;
    readonly pieces: readonly WrappedPiece[];
    /** The wallet the line is about, when it is somebody else. */
    readonly about: { readonly wallet: string; readonly name: string } | null;
}

const same = (line: string): Said => ({ own: line, others: line });
const EVERY_DAY = `${GENUARY_DAYS} days. ${GENUARY_DAYS} pieces. Every single one.`;

/** Live pieces one screen plays, and stills one wall holds. */
const PLAYED = 3;
export const WALL_MOST = 48;

/** Every screen that is true of this month and worth its place, in order. */
export function wrappedScenes(
    w: Wrapped,
    {
        label,
        nameOf,
        finalCountDate,
    }: { label: string; nameOf: (wallet: string) => string; finalCountDate: string },
): WrappedScene[] {
    const { made, collected, fan, favorite, streak, cup, art } = w;
    const scenes: WrappedScene[] = [];
    const add = (scene: Omit<WrappedScene, "about">, about?: string) =>
        scenes.push({ ...scene, about: about ? { wallet: about, name: nameOf(about) } : null });

    if (art.length === 0) return [];
    const [first] = art;
    const by = first.tokenId === null ? "" : ` by ${first.creators.map(nameOf).join(" and ")}`;
    add({
        kind: "first",
        line: same("It started here."),
        small: same(`${first.name}${by}, Day ${first.day}`),
        pieces: [first],
    });

    const n = made.entries.length;
    if (n > 0) {
        add({
            kind: "made",
            line:
                w.everyDay && n === GENUARY_DAYS
                    ? same(EVERY_DAY)
                    : n === 1
                      ? { own: "You made this.", others: `${label} made this.` }
                      : { own: `You made ${n} pieces.`, others: `${label} made ${n} pieces.` },
            small: same(
                made.pieces > 0
                    ? `${made.pieces} collected by ${plural(made.collectors, "wallet")}`
                    : "On Tezos forever.",
            ),
            // From the latest back, since the story has just shown where it began.
            pieces: spread([...made.entries].reverse(), PLAYED),
        });
    }
    if (fan) {
        const name = nameOf(fan.wallet);
        add(
            {
                kind: "fan",
                line: {
                    own: `${name} is your biggest fan.`,
                    others: `${name} is ${label}'s biggest fan.`,
                },
                small: {
                    own: `${fan.pieces.length} of your pieces`,
                    others: `${fan.pieces.length} pieces collected`,
                },
                pieces: spread(fan.pieces, 2),
            },
            fan.wallet,
        );
    }
    const c = collected.pieces.length;
    if (c >= 2) {
        add({
            kind: "collected",
            line: { own: `You collected ${c} pieces.`, others: `${label} collected ${c} pieces.` },
            small: same(`By ${plural(collected.artists, "artist")}`),
            pieces: spread(collected.pieces, WALL_MOST),
        });
    }
    if (favorite) {
        const name = nameOf(favorite.artist);
        add(
            {
                kind: "artist",
                line: {
                    own: `You couldn't get enough of ${name}.`,
                    others: `${label} couldn't get enough of ${name}.`,
                },
                small: same(`${favorite.pieces.length} pieces collected`),
                pieces: spread([...favorite.pieces].reverse(), PLAYED),
            },
            favorite.artist,
        );
    }
    if (streak.days >= 3 && streak.pieces.length > 0) {
        add({
            kind: "streak",
            line: same(`${streak.days} days straight.`),
            small: same(`Day ${streak.from} to Day ${streak.from + streak.days - 1}`),
            pieces: streak.pieces,
        });
    }
    if (cup) {
        add({
            kind: "cup",
            line: cup.won
                ? {
                      own: "You won the Collector's Cup.",
                      others: `${label} won the Collector's Cup.`,
                  }
                : same(`${ordinal(cup.rank)} in the Collector's Cup.`),
            small: same(
                cup.won
                    ? `${CUP_PRIZE} XTZ. Winner take all.`
                    : [
                          // The size of the field flatters the top half of it.
                          ...(cup.rank * 2 <= cup.of
                              ? [`Out of ${plural(cup.of, "collector")}`]
                              : []),
                          ...(cup.final ? [] : [`Final count on ${finalCountDate}`]),
                      ].join(". "),
            ),
            pieces: spread(collected.pieces.length > 0 ? collected.pieces : art, 24),
        });
    }
    return scenes;
}

/** The one line a month comes down to. Null for a wallet with no art in it. */
export function bestLine(w: Wrapped, nameOf: (wallet: string) => string): string | null {
    const { cup, made, collected, favorite, streak } = w;
    if (w.art.length === 0) return null;
    const entries = made.entries.length;
    const pieces = collected.pieces.length;
    if (cup?.won) return "Won the Collector's Cup.";
    if (w.everyDay) {
        return entries === GENUARY_DAYS ? EVERY_DAY : `${GENUARY_DAYS} days. Every single one.`;
    }
    if (cup && cup.rank <= 3) {
        return `${ordinal(cup.rank)} in the Collector's Cup${cup.final ? "" : " so far"}.`;
    }
    if (streak.days >= 7) return `${streak.days} days straight.`;
    if (entries >= 5) return `Made ${entries} pieces.`;
    if (pieces >= 5) return `Collected ${pieces} pieces.`;
    if (favorite) return `Couldn't get enough of ${nameOf(favorite.artist)}.`;
    return entries > 0
        ? `Made ${plural(entries, "piece")}.`
        : `Collected ${plural(pieces, "piece")}.`;
}
