/**
 * The jury's rules, shared by the site, where jurors vote, and the console,
 * where votes are counted: what is on a ballot, and the exact text a juror signs.
 *
 * Pure. A byte-identical copy lives at `admin/src/lib/genuary-jury-core.ts`; CI
 * diffs the two.
 */

interface Pick {
    readonly generator: string;
    readonly declined?: boolean;
    readonly splitWinners?: readonly { readonly generator: string }[];
}

/** Every generator a published pick names: one, or all of them when the prize was split. */
export function pickedGenerators(pick: Pick | null | undefined): string[] {
    if (!pick || pick.declined) return [];
    const split = (pick.splitWinners ?? []).map((w) => w.generator);
    return [...new Set([pick.generator, ...split])].filter(Boolean);
}

/**
 * The entries an award's ballot, tally and pick may name: sealed inside its days,
 * off the blocklist, and by wallets that can win. The grand prize's days are the
 * whole month.
 */
export function filterEligibleAwardEntries<
    T extends {
        readonly address: string;
        readonly day: number;
        readonly creators: readonly string[];
    },
>(
    entries: readonly T[],
    award: { readonly startDay: number; readonly endDay: number },
    blocked: ReadonlySet<string>,
    ineligible: ReadonlySet<string>,
): T[] {
    return entries.filter(
        (e) =>
            e.day >= award.startDay &&
            e.day <= award.endDay &&
            !blocked.has(e.address) &&
            e.creators.length > 0 &&
            !e.creators.some((c) => ineligible.has(c)),
    );
}

/** What a juror's vote says. */
export interface Ballot {
    readonly award: string;
    readonly juror: string;
    readonly ranking: readonly string[];
    readonly conflicts: readonly string[];
    readonly signedAt: string;
}

/** The ballot as it is hashed, signed and stored. Its key order is part of the signature. */
export function ballotJson({ award, juror, ranking, conflicts, signedAt }: Ballot): string {
    return JSON.stringify({ award, juror, ranking, conflicts, signedAt });
}

/** The opening every Tezos wallet knows a message by, then what this one is for. */
export function formatSignedMessage(isoTimestamp: string, purpose: string): string {
    return `Tezos Signed Message: aleatory.art ${isoTimestamp} ${purpose}`;
}

/** What the wallet signs for a ballot, given the SHA-256 of `ballotJson`. */
export function ballotMessage(signedAt: string, award: string, ballotSha256: string): string {
    return formatSignedMessage(signedAt, `Genuary ballot ${award} ${ballotSha256}`);
}
