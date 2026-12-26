/**
 * Server reads behind the Cup line on the mint panel and on a piece just
 * minted. Both answer null when the Cup is closed or the count is not current,
 * because a wrong place is worse than none.
 */
import { cacheWrap } from "./cache";
import { fetchGenerator } from "./generator";
import { fetchGenuaryEntries } from "./genuary-chain";
import {
    fetchMintTransaction,
    fetchWindowAdmins,
    getCachedCupStandings,
} from "./genuary-cup-chain";
import type {
    CupConsoleInputs,
    CupCountResult,
    CupGeneratorInput,
    CupRawTransaction,
} from "./genuary-cup-core.mjs";
import { countedMint, cupMintEffect, type CupMintEffect } from "./genuary-cup-projection";
import { getCupConsoleInputs, getGenuaryNow, safePublicRead } from "./genuary-store";

interface CupContext {
    readonly count: CupCountResult;
    readonly consoleInputs: CupConsoleInputs;
    readonly entries: readonly CupGeneratorInput[];
    readonly entry: CupGeneratorInput;
}

async function cupContext(generator: string): Promise<CupContext | null> {
    const [cup, inputs, snapshot] = await Promise.all([
        getCachedCupStandings(),
        safePublicRead("cup:mint-inputs", () => getCupConsoleInputs(), {}),
        fetchGenuaryEntries(),
    ]);
    if (cup.finalResult || cup.degraded || inputs.degraded || snapshot.partial) return null;
    const entry = snapshot.entries.find((e) => e.address === generator);
    if (!entry) return null;
    const nowMs = getGenuaryNow().getTime();
    const { windowStartIso, windowEndIso } = cup.data;
    if (nowMs < Date.parse(windowStartIso) || nowMs >= Date.parse(windowEndIso)) return null;
    return { count: cup.data, consoleInputs: inputs.data, entries: snapshot.entries, entry };
}

/** The wallets that held the generator's admin role in the window. */
async function adminsOf({ count, entry }: CupContext): Promise<string[]> {
    const { windowStartIso } = count;
    return cacheWrap(
        `genuary:cup:admins:${windowStartIso}:${entry.address}`,
        async () =>
            (await fetchWindowAdmins([entry.address], windowStartIso, null)).get(entry.address) ??
            [],
        { freshMs: 60_000, l1Ms: 30_000, redisTtlSec: 300 },
    );
}

async function effectOf(
    context: CupContext,
    mint: CupRawTransaction,
): Promise<CupMintEffect | null> {
    return cupMintEffect({
        ...context,
        generator: { ...context.entry, windowAdmins: await adminsOf(context) },
        mint,
    });
}

/**
 * What minting here now would do for a collector, or for somebody new to the
 * board when `wallet` is null. It counts the price and the render fee the page
 * shows; the network fees are known once the mint is on chain and only add.
 */
export async function previewCupMint(
    generator: string,
    wallet: string | null,
): Promise<CupMintEffect | null> {
    const [context, live] = await Promise.all([cupContext(generator), fetchGenerator(generator)]);
    if (!context || !live) return null;
    return effectOf(context, {
        wallet: wallet ?? "",
        generator,
        tokenId: "next",
        kind: "mint",
        amountMutez: live.totalMutez,
        feesMutez: 0,
        opHash: "",
        opId: Number.MAX_SAFE_INTEGER,
        timestamp: getGenuaryNow().toISOString(),
        level: 0,
    });
}

/** What a mint that landed did for its collector. Null until TzKT has indexed it. */
export async function settledCupMint(
    generator: string,
    tokenId: string,
): Promise<CupMintEffect | null> {
    const context = await cupContext(generator);
    if (!context) return null;
    const mint =
        countedMint(context.count, generator, tokenId) ??
        (await fetchMintTransaction(generator, tokenId));
    return mint ? effectOf(context, mint) : null;
}
