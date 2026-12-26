/**
 * What one mint does to the Collector's Cup standings. It runs the counting core
 * over the rows an existing count already holds, with the mint in question
 * taken out and put back, so every rule in docs/genuary/cup.md decides a
 * preview the way it decides the count.
 */
import {
    computeCollectorsCup,
    type CupChainTransfer,
    type CupConsoleInputs,
    type CupCountResult,
    type CupExclusionCode,
    type CupGeneratorInput,
    type CupRawTransaction,
    type CupStandingRow,
    type CupTransactionRow,
} from "./genuary-cup-core.mjs";

/** Where a collector stands, with the distance to the neighbours that matter. */
export interface CupPlace {
    readonly rank: number;
    readonly totalMutez: string;
    /** In 1st, how far ahead of 2nd. Null with nobody behind, or below 1st. */
    readonly leadMutez: string | null;
    /** Below 1st, how far behind the place above. Null in 1st. */
    readonly behindMutez: string | null;
}

export type CupMintEffect =
    | {
          readonly counts: true;
          readonly addedMutez: string;
          /** Null for a collector whose first counted piece this is. */
          readonly before: CupPlace | null;
          readonly after: CupPlace;
      }
    | { readonly counts: false; readonly code: CupExclusionCode };

export function cupPlace(standings: readonly CupStandingRow[], wallet: string): CupPlace | null {
    const index = standings.findIndex(
        (s) => s.wallet === wallet || s.linkedWallets?.includes(wallet),
    );
    if (index === -1) return null;
    const total = BigInt(standings[index].totalMutez);
    const above = standings[index - 1];
    const second = index === 0 ? standings[1] : undefined;
    return {
        rank: standings[index].rank,
        totalMutez: total.toString(),
        leadMutez: second ? (total - BigInt(second.totalMutez)).toString() : null,
        behindMutez: above ? (BigInt(above.totalMutez) - total).toString() : null,
    };
}

/** The mint of one token, wherever a count put it. */
export function countedMint(
    count: CupCountResult,
    generator: string,
    tokenId: string,
): CupTransactionRow | null {
    const isIt = (r: CupTransactionRow) =>
        r.kind === "mint" && r.generator === generator && r.tokenId === tokenId;
    return count.counted.find(isIt) ?? count.excluded.find(isIt) ?? null;
}

/**
 * The generators behind a count's rows. A count carries no creators, so those
 * come from the entry list. A wallet the count placed among a generator's own
 * without the list naming it held the generator's admin role in the window, and
 * its exclusions are the record of that.
 */
function generatorsOf(
    count: CupCountResult,
    entries: readonly CupGeneratorInput[],
): Map<string, CupGeneratorInput> {
    const generators = new Map(entries.map((g) => [g.address, g]));
    for (const row of count.excluded) {
        const known = generators.get(row.generator) ?? { address: row.generator, creators: [] };
        const linkedTo = row.evidence.linkedTo;
        const own =
            row.code === "own-generator"
                ? row.wallet
                : row.code === "linked-wallet" &&
                    row.kind === "mint" &&
                    typeof linkedTo === "string"
                  ? linkedTo
                  : null;
        generators.set(row.generator, {
            ...known,
            windowAdmins: own ? [...(known.windowAdmins ?? []), own] : known.windowAdmins,
            blocklisted: known.blocklisted || row.code === "blocklisted",
        });
    }
    for (const row of count.counted) {
        if (!generators.has(row.generator)) {
            generators.set(row.generator, { address: row.generator, creators: [] });
        }
    }
    return generators;
}

/** A count's own rows, counted again under the console's inputs as they are now. */
export function recount(count: CupCountResult, consoleInputs: CupConsoleInputs): CupCountResult {
    return computeCollectorsCup({
        windowStartIso: count.windowStartIso,
        stateLevel: count.stateLevel,
        generators: [...generatorsOf(count, []).values()],
        transactions: [...count.counted, ...count.excluded],
        chainTransfers: [...count.chainLinks],
        consoleInputs,
    });
}

export function cupMintEffect(input: {
    readonly count: CupCountResult;
    readonly entries: readonly CupGeneratorInput[];
    readonly consoleInputs: CupConsoleInputs;
    /** The minted generator, with the wallets that held its admin role in the window. */
    readonly generator: CupGeneratorInput;
    readonly mint: CupRawTransaction;
    /** Transfers between the collector and the generator's creators the count may predate. */
    readonly transfers?: readonly CupChainTransfer[];
}): CupMintEffect | null {
    const { count, generator, mint } = input;
    const tokenId = String(mint.tokenId);
    const generators = generatorsOf(count, input.entries);
    const known = generators.get(generator.address);
    generators.set(generator.address, {
        ...generator,
        blocklisted: known?.blocklisted || generator.blocklisted,
        windowAdmins: [...(known?.windowAdmins ?? []), ...(generator.windowAdmins ?? [])],
    });

    const present = countedMint(count, generator.address, tokenId);
    const others = [...count.counted, ...count.excluded].filter((row) => row !== present);
    const run = (transactions: readonly CupRawTransaction[]) =>
        computeCollectorsCup({
            windowStartIso: count.windowStartIso,
            generators: [...generators.values()],
            transactions,
            chainTransfers: [...count.chainLinks, ...(input.transfers ?? [])],
            consoleInputs: input.consoleInputs,
        });

    const after = run([...others, mint]);
    const row = countedMint(after, generator.address, tokenId);
    if (!row) return null;
    const excluded = after.excluded.find((r) => r === row);
    if (excluded) return { counts: false, code: excluded.code };

    const place = cupPlace(after.standings, row.wallet);
    if (!place) return null;
    return {
        counts: true,
        addedMutez: row.totalMutez,
        before: cupPlace(run(others).standings, row.wallet),
        after: place,
    };
}
