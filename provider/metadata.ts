/**
 * The two documents that get pinned and pointed at from chain: a generator's
 * pending document, which every piece carries until a provider publishes its
 * own, and a piece's own document once it is rendered.
 *
 * The deploy form works in relative royalty terms, a total and who splits it,
 * and the objkt convention stores absolute shares against the sale price with
 * `decimals` as the divisor. 25% split evenly between two wallets is
 * `decimals: 4` with shares of 1250 each.
 */
import { cardTitle } from "../src/lib/genuary-card-art";

/**
 * objkt's `fa` type, their collection, has no `symbol` field at all.
 * `symbol` lives on the token. Every piece carries the same one, the way
 * fxhash's GENTK tokens all carry `symbol: "GENTK"`.
 */
export const GENERATOR_SYMBOL = "ALEA";

export const ROYALTY_DECIMALS = 4;
const SCALE = 10 ** ROYALTY_DECIMALS;

export interface RoyaltyRecipient {
    address: string;
    /** Share of the royalty total, in percent. All rows sum to 100. */
    percent: number;
}

export interface RoyaltySplit {
    /** Total royalty on each sale, in percent. */
    totalPercent: number;
    recipients: RoyaltyRecipient[];
}

/**
 * Absolute shares against the sale price, in the shape objkt and Teia read.
 * Every share is floored and the remainder goes to the first recipient, so the
 * shares sum to exactly the declared total.
 */
export function encodeRoyalties(split: RoyaltySplit): {
    decimals: number;
    shares: Record<string, number>;
} {
    const total = Math.round((split.totalPercent / 100) * SCALE);
    const shares: Record<string, number> = {};
    if (total === 0 || split.recipients.length === 0) {
        return { decimals: ROYALTY_DECIMALS, shares };
    }

    let assigned = 0;
    for (const r of split.recipients) {
        const share = Math.floor((total * r.percent) / 100);
        shares[r.address] = (shares[r.address] ?? 0) + share;
        assigned += share;
    }

    const first = split.recipients[0].address;
    shares[first] += total - assigned;

    return { decimals: ROYALTY_DECIMALS, shares };
}

/** Basis points per recipient, which is what the generator stores on chain. */
export function royaltiesToBps(split: RoyaltySplit): Record<string, number> {
    const { shares } = encodeRoyalties(split);
    // decimals 4 means the share is already in basis points.
    return shares;
}

/** What a recipient actually receives on a sale, for the deploy preview. */
export function royaltyPreview(split: RoyaltySplit): { address: string; percentOfSale: number }[] {
    const { shares } = encodeRoyalties(split);
    return Object.entries(shares).map(([address, share]) => ({
        address,
        percentOfSale: (share / SCALE) * 100,
    }));
}

/** What a stamp card's token says of itself, for wallets and marketplaces. */
export interface CardDocInput {
    /** What its owner put on it, or empty. */
    name: string;
    days: number;
    made: number;
    collected: number;
    gold: number;
    /** The drawing, as SVG. */
    artifactUri: string;
    /** The same drawing as a PNG, for whatever shows no SVG. */
    imageUri: string;
    /** The wallet that administers the card contract, which stands for Aleatory. */
    creator: string;
    /** The card's own page. */
    pageUrl: string;
    /** When the card was claimed, as an ISO time. */
    date: string;
}

/** Pixels along each side of the PNG. */
export const CARD_IMAGE_SIZE = 1200;

/** "8 days making art. 1 day collecting it. 1 gold stamp.", without the parts at zero. */
function cardCounts({ made, collected, gold }: CardDocInput): string {
    const daysOf = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
    const parts = [
        made > 0 && `${daysOf(made)} making art.`,
        collected > 0 && `${daysOf(collected)} collecting ${made > 0 ? "it" : "art"}.`,
        gold > 0 && `${gold} gold ${gold === 1 ? "stamp" : "stamps"}.`,
    ];
    return parts.filter(Boolean).join(" ");
}

export function buildCardDocument(input: CardDocInput) {
    const { name, days, made, collected, gold, artifactUri, imageUri, creator, pageUrl, date } =
        input;
    const image = {
        uri: imageUri,
        mimeType: "image/png",
        dimensions: { value: `${CARD_IMAGE_SIZE}x${CARD_IMAGE_SIZE}`, unit: "px" },
    };
    return {
        name: cardTitle(name),
        description: `${cardCounts(input)} That's ${name || "one wallet"}'s Genuary 2027 on Aleatory, with every stamp drawn from the piece that earned it. The stamps and the code that draws them live on Tezos.`,
        decimals: 0,
        isBooleanAmount: true,
        symbol: "STAMPS",
        shouldPreferSymbol: false,
        creators: cleanCreators([creator]),
        date,
        language: "en",
        externalUri: pageUrl,
        artifactUri,
        displayUri: imageUri,
        thumbnailUri: imageUri,
        formats: [{ uri: artifactUri, mimeType: "image/svg+xml" }, image],
        royalties: { decimals: ROYALTY_DECIMALS, shares: {} },
        tags: ["genuary", "genuary2027", "aleatory", "stamp card"],
        attributes: [
            { name: "Days", value: String(days) },
            { name: "Made", value: String(made) },
            { name: "Collected", value: String(collected) },
            { name: "Gold", value: String(gold) },
        ],
    };
}

/** The generator's declared tags, bounded before any document ever sees them. */
const MAX_TAGS = 10;
const MAX_TAG_LENGTH = 32;
export function cleanTags(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const t of raw) {
        if (typeof t !== "string") continue;
        // Array.from, not .slice: a plain string index counts UTF-16 code
        // units, so a cap landing inside a surrogate pair (a tag ending in an
        // emoji, say) would cut a character in half and corrupt the output.
        // Trimmed again after the cut: a cap landing on a space inside the
        // original string leaves trailing whitespace the first trim never saw.
        const trimmed = Array.from(t.trim()).slice(0, MAX_TAG_LENGTH).join("").trim();
        const key = trimmed.toLowerCase();
        if (!trimmed || seen.has(key)) continue;
        seen.add(key);
        out.push(trimmed);
        if (out.length >= MAX_TAGS) break;
    }
    return out;
}

/**
 * Who made the generator: the collaborators who have confirmed being named
 * on it, which for a solo generator is the one artist.
 *
 * Bounded because this is pinned permanently and a document is fetched on
 * every card, but far above any real collaboration: the chain puts no limit
 * on how many people may be credited, and a cap that bites would drop
 * somebody's authorship silently.
 */
const MAX_CREATORS = 64;
export function cleanCreators(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const c of raw) {
        if (typeof c !== "string") continue;
        const trimmed = c.trim();
        if (!trimmed || seen.has(trimmed)) continue;
        seen.add(trimmed);
        out.push(trimmed);
        if (out.length >= MAX_CREATORS) break;
    }
    return out;
}

export interface PendingDocInput {
    generatorName: string;
    description?: string;
    /** The generator's declared tags, standard TZIP-21. */
    tags?: string[];
    /**
     * TZIP-21 `creators`. One address for a solo generator, several for a
     * collaboration, in the order the document should credit them.
     */
    creators: string[];
    placeholderImageUri: string;
    split: RoyaltySplit;
}

export function buildPendingDocument(input: PendingDocInput) {
    const tags = cleanTags(input.tags);
    return {
        name: `${input.generatorName}`,
        description:
            input.description ||
            "This piece is awaiting its render. It is owned and tradeable now.",
        decimals: 0,
        isBooleanAmount: false,
        symbol: GENERATOR_SYMBOL,
        shouldPreferSymbol: false,
        creators: cleanCreators(input.creators),
        // Same placeholder as displayUri/thumbnailUri. objkt reads a missing
        // artifactUri as no real content and excludes the token from the
        // grid, even though it is owned and tradeable now.
        artifactUri: input.placeholderImageUri,
        displayUri: input.placeholderImageUri,
        thumbnailUri: input.placeholderImageUri,
        royalties: encodeRoyalties(input.split),
        ...(tags.length > 0 ? { tags } : {}),
    };
}

export interface PieceDocInput extends Omit<PendingDocInput, "split" | "placeholderImageUri"> {
    tokenId: number;
    /**
     * Already encoded, `{ decimals, shares }`. A generator stores its royalties
     * as basis points and TZIP-21 with `decimals: 4` is the same unit, so a
     * provider publishes what the contract holds.
     */
    royalties: { decimals: number; shares: Record<string, number> };
    imageUri: string;
    seed: string;
    params?: Record<string, unknown>;
    /** `$alea.features()`'s accumulated traits. Empty or absent when the piece reports none. */
    features?: Record<string, string>;
    /** The generator's declared tags, as of this piece's own publish time. */
    tags?: string[];
    /**
     * The generator's opt-in declaration (`aleatory:nameTrait`), naming which
     * feature key, if any, becomes part of each piece's name. Absent for
     * every generator that didn't ask for this — the overwhelming majority —
     * which get the plain name exactly as before.
     */
    nameTrait?: string;
    codeHash: string;
    /**
     * Where the source actually is, and how to decode it once fetched.
     *
     * `aleaCodeHash` alone says whether bytes you already have are the right
     * ones. It does not say where to get them, so a reader holding only this
     * document had to know our storage layout to find a generator that is
     * sitting on chain, and anything inspecting the token's URIs saw three
     * IPFS pointers to a PNG and concluded the art was off chain.
     *
     * `art.code` for a generator in storage, which is the normal case, and
     * the `ipfs://` pointer for one too large to carry there. A path rather
     * than a `tezos-storage:` URI on purpose: that scheme resolves against
     * the contract's metadata big_map, not an arbitrary storage path, and a
     * URI that looks standard while meaning something else is worse than a
     * field that is plainly ours.
     */
    codeStorage: string;
    codeEncoding: string;
}

/** `[collection name] #[n]`, the convention every indexer expects (docs/decisions.md §11). */
function plainName(generatorName: string, tokenId: number): string {
    return `${generatorName} #${tokenId + 1}`;
}

/**
 * The opt-in suffix: `[collection name] #[n] · [trait value]`. Never throws
 * and never produces a half-formed name — anything that isn't a clean,
 * present, reasonably-sized string value for the declared key falls all the
 * way back to the plain form, same as a generator that never opted in.
 */
function pieceName(input: PieceDocInput): string {
    const plain = plainName(input.generatorName, input.tokenId);
    const trait = input.nameTrait?.trim();
    if (!trait) return plain;

    const raw = input.features?.[trait];
    if (raw === undefined || raw === null) return plain;

    const value = String(raw).trim();
    if (!value) return plain;

    // A trait value is free text from the artist's own code, not a declared,
    // bounded param — cap it so one piece's name cannot dwarf every other
    // field in the document it shares an operation with.
    const MAX_SUFFIX = 60;
    const suffix = value.length > MAX_SUFFIX ? `${value.slice(0, MAX_SUFFIX)}…` : value;
    return `${plain} · ${suffix}`;
}

/**
 * The document a provider publishes for one piece. The only builder, so no
 * provider assembles its own and drifts from the name and royalties every other
 * piece carries.
 */
export function buildPieceDocument(input: PieceDocInput) {
    const tags = cleanTags(input.tags);
    return {
        name: pieceName(input),
        description: input.description || "",
        decimals: 0,
        isBooleanAmount: false,
        symbol: GENERATOR_SYMBOL,
        shouldPreferSymbol: false,
        creators: cleanCreators(input.creators),
        // No separate pinned artifact exists per piece, so the rendered
        // image is what objkt and other marketplaces get for both fields.
        artifactUri: input.imageUri,
        displayUri: input.imageUri,
        thumbnailUri: input.imageUri,
        royalties: input.royalties,
        ...(tags.length > 0 ? { tags } : {}),
        aleaSeed: input.seed,
        aleaCodeHash: input.codeHash,
        // Resolved against this token's own contract when it is a path.
        aleaCode: input.codeStorage,
        aleaCodeEncoding: input.codeEncoding,
        aleaParams: input.params ? JSON.stringify(input.params) : "",
        // Traits first, then params: declared features are what the artist
        // meant to be shown to a collector, params are inputs that happen to
        // also be readable. Order is not spec-mandated, just a pick.
        attributes: [
            ...Object.entries(input.features ?? {}).map(([name, value]) => ({
                name,
                value: String(value),
            })),
            ...Object.entries(input.params ?? {}).map(([name, value]) => ({
                name,
                value: String(value),
            })),
        ],
    };
}
