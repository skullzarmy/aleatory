/**
 * Genuary Wrapped: one wallet's month, summed up once the event is over. It
 * reads what the event already keeps, the stamp card and the Collector's Cup
 * count, and saves nothing of its own.
 */
import { GENUARY_DAYS } from "./genuary";
import type { CupCountResult, CupExclusionCode } from "./genuary-cup-core.mjs";
import { ordinal } from "./genuary-cup-copy";
import { hashSeed } from "./genuary-art";
import { renderStamp, tiltOf } from "./genuary-stamp-art";
import { earnedStamps, type EarnedStamp, type StampCard, type StampEntry } from "./genuary-stamps";
import { computeParticipation } from "./genuary-streaks";

export interface Wrapped {
    readonly wallet: string;
    readonly card: StampCard;
    /** Most days in a row with something made, or collected on the day itself. */
    readonly streak: number;
    /** Entries published, and what other wallets collected from them. */
    readonly made: {
        readonly entries: number;
        readonly pieces: number;
        readonly collectors: number;
    };
    readonly collected: { readonly pieces: number; readonly artists: number };
    /** The artist this wallet collected most from. Null below two pieces. */
    readonly favorite: { readonly artist: string; readonly pieces: number } | null;
    readonly cup: { readonly rank: number; readonly of: number; readonly final: boolean } | null;
}

/** Collects the Cup leaves out of its prize count and a month's story keeps. */
const STILL_COLLECTED = new Set<CupExclusionCode>(["ineligible", "linked-wallet"]);

export function wrapped(input: {
    readonly card: StampCard;
    readonly windowStartIso: string;
    readonly entries: readonly StampEntry[];
    readonly count: Pick<CupCountResult, "counted" | "excluded" | "standings">;
    readonly countIsFinal: boolean;
}): Wrapped {
    const { card, count, windowStartIso } = input;
    const { wallet } = card;
    const creatorsOf = new Map(input.entries.map((e) => [e.address, e.creators]));

    const mine = new Set<string>();
    const fromMe = new Set<string>();
    const myCollectors = new Set<string>();
    const byArtist = new Map<string, Set<string>>();
    for (const row of [
        ...count.counted,
        ...count.excluded.filter((r) => STILL_COLLECTED.has(r.code)),
    ]) {
        const creators = creatorsOf.get(row.generator);
        if (!creators || creators.includes(row.wallet)) continue;
        const piece = `${row.generator}:${row.tokenId}`;
        if (creators.includes(wallet)) {
            fromMe.add(piece);
            myCollectors.add(row.wallet);
        }
        if (row.wallet !== wallet) continue;
        mine.add(piece);
        for (const artist of creators) {
            byArtist.set(artist, (byArtist.get(artist) ?? new Set()).add(piece));
        }
    }

    // A tie goes to the artist collected first, which is the order rows arrive in.
    let favorite: Wrapped["favorite"] = null;
    for (const [artist, pieces] of byArtist) {
        if (pieces.size > Math.max(1, favorite?.pieces ?? 0)) {
            favorite = { artist, pieces: pieces.size };
        }
    }

    const showedUp = card.days.filter((d) => d.made || d.collected?.gold).map((d) => d.day);
    const standing = count.standings.find(
        (s) => s.wallet === wallet || s.linkedWallets?.includes(wallet),
    );
    return {
        wallet,
        card,
        streak: computeParticipation(
            wallet,
            showedUp,
            Date.parse(windowStartIso),
            undefined,
            windowStartIso,
        ).longestStreak,
        made: {
            entries: input.entries.filter((e) => e.creators.includes(wallet)).length,
            pieces: fromMe.size,
            collectors: myCollectors.size,
        },
        collected: { pieces: mine.size, artists: byArtist.size },
        favorite,
        cup: standing
            ? { rank: standing.rank, of: count.standings.length, final: input.countIsFinal }
            : null,
    };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export type WrappedFactKey = "days" | "streak" | "made" | "collected" | "favorite" | "cup";

/** The one line a month comes down to. */
export interface WrappedHeadline {
    readonly figure: string;
    readonly line: string;
    /** Facts the line already gives, which a picture need not repeat. */
    readonly saidBy: readonly WrappedFactKey[];
}

/** Null for a wallet that sat the event out. */
export function wrappedHeadline({ card, cup, made, streak }: Wrapped): WrappedHeadline | null {
    if (card.madeCount === GENUARY_DAYS) {
        return {
            figure: `${GENUARY_DAYS}`,
            line: `days.${made.entries === GENUARY_DAYS ? ` ${GENUARY_DAYS} pieces.` : ""} Every single one.`,
            saidBy: ["days", "streak", "made"],
        };
    }
    if (cup && cup.rank <= 3) {
        return {
            figure: ordinal(cup.rank),
            line: `in the Collector's Cup${cup.final ? "" : " so far"}`,
            saidBy: ["cup"],
        };
    }
    if (streak >= 5) return { figure: `${streak}`, line: "days in a row", saidBy: ["streak"] };
    if (card.stampedDays > 0) {
        return {
            figure: `${card.stampedDays}`,
            line: `of ${GENUARY_DAYS} days stamped`,
            saidBy: ["days"],
        };
    }
    return null;
}

export interface WrappedFact {
    readonly key: WrappedFactKey;
    readonly label: string;
    readonly value: string;
    readonly detail: string;
    /** The detail as the wallet's own page says it to its owner. */
    readonly ownDetail?: string;
}

/** Every fact worth its tile, in the order the page and the picture give them. */
export function wrappedFacts(
    w: Wrapped,
    { favoriteName, finalCountDate }: { favoriteName: string | null; finalCountDate: string },
): WrappedFact[] {
    const { card, made, collected, favorite, cup, streak } = w;
    const facts: WrappedFact[] = [];
    if (card.stampedDays > 0) {
        facts.push({
            key: "days",
            label: "Stamp card",
            value: `${card.stampedDays} of ${GENUARY_DAYS} days`,
            detail: `${card.madeCount} made, ${card.collectedCount} collected, ${card.goldCount} gold`,
        });
    }
    if (streak >= 2) {
        facts.push({
            key: "streak",
            label: "Longest streak",
            value: `${streak} days`,
            detail: "Showing up day after day",
        });
    }
    if (made.entries > 0) {
        facts.push({
            key: "made",
            label: "Made",
            value: plural(made.entries, "entry", "entries"),
            detail:
                made.pieces > 0
                    ? `${plural(made.pieces, "piece")} collected by ${plural(made.collectors, "wallet")}`
                    : "On Tezos forever",
        });
    }
    if (collected.pieces > 0) {
        facts.push({
            key: "collected",
            label: "Collected",
            value: plural(collected.pieces, "piece"),
            detail: `By ${plural(collected.artists, "artist")}`,
        });
    }
    if (favorite && favoriteName) {
        facts.push({
            key: "favorite",
            label: "Favorite artist",
            value: favoriteName,
            detail: `${plural(favorite.pieces, "piece")} collected`,
            ownDetail: `You collected ${favorite.pieces} of their pieces`,
        });
    }
    if (cup) {
        facts.push({
            key: "cup",
            label: "Collector's Cup",
            value: `${ordinal(cup.rank)} of ${cup.of}`,
            detail: cup.final ? "Final count" : `Final count on ${finalCountDate}`,
        });
    }
    return facts;
}

/**
 * All of a card's stamps thrown on the table, as one SVG: overlapping, each a
 * little off straight, gold on top. Seeds decide the scatter, so a wallet's
 * picture is the same everywhere it is drawn.
 */
export function stampPile(card: StampCard, width: number, height: number): string {
    const stamps = earnedStamps(card);
    const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;
    if (stamps.length === 0) return `${open}</svg>`;

    // The grid that leaves each stamp the most room.
    const roomIn = (c: number) => Math.min(width / c, height / Math.ceil(stamps.length / c));
    let columns = 1;
    for (let c = 2; c <= stamps.length; c++) if (roomIn(c) > roomIn(columns)) columns = c;
    const cell = { w: width / columns, h: height / Math.ceil(stamps.length / columns) };
    const room = roomIn(columns);
    // A big pile overlaps freely; in a small one every day and star can be read.
    const crowd = Math.min(1, stamps.length / 20);
    const placed = stamps.map((stamp, i) => {
        const row = Math.floor(i / columns);
        // A short last row is centered under the ones above it.
        const inRow = Math.min(columns, stamps.length - row * columns);
        const nudge = (salt: string) =>
            ((hashSeed(`${salt}:${stamp.kind}:${stamp.seed}`) % 1000) / 1000 - 0.5) *
            room *
            (0.05 + 0.11 * crowd);
        const size = room * (stamp.kind === "made" ? 0.92 : 0.94 + 0.16 * crowd);
        return {
            stamp,
            size,
            x: (width - inRow * cell.w) / 2 + ((i % columns) + 0.5) * cell.w + nudge("x"),
            y: (row + 0.5) * cell.h + nudge("y"),
        };
    });
    const layer = ({ gold, kind }: EarnedStamp) => (gold ? 2 : kind === "made" ? 1 : 0);
    placed.sort((a, b) => layer(a.stamp) - layer(b.stamp));

    const r = (n: number) => Math.round(n * 10) / 10;
    const drawn = placed.map(({ stamp, size, x, y }) => {
        // Kept inside the picture at any tilt, whose corners reach furthest.
        const reach = size * 0.57;
        const cx = Math.min(Math.max(x, reach), width - reach);
        const cy = Math.min(Math.max(y, reach), height - reach);
        const art = renderStamp(stamp).replace(
            "<svg ",
            `<svg x="${r(cx - size / 2)}" y="${r(cy - size / 2)}" width="${r(size)}" height="${r(size)}" `,
        );
        return `<g transform="rotate(${tiltOf(stamp.seed, 9)} ${r(cx)} ${r(cy)})">${art}</g>`;
    });
    return `${open}${drawn.join("")}</svg>`;
}
