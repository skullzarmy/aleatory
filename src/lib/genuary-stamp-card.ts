/** Server read behind a wallet's stamp card. */
import { after } from "next/server";
import { GENUARY_DAYS, getGenuaryClockState } from "./genuary";
import { fetchCutoffBlock, fetchGenuaryEntries, fetchPublished, noteEntry } from "./genuary-chain";
import { fetchMintTransaction, FINALITY } from "./genuary-cup-chain";
import { genuaryEntryDayCore } from "./genuary-draw-core.mjs";
import {
    type Collect,
    foldCollects,
    foldIsDue,
    latestCollects,
    newestCollects,
    noteCollect,
    recordedThrough,
    recordStarted,
    walletCollects,
} from "./genuary-stamp-ledger";
import { type CardNews, type MintedStamp, stampProgress } from "./genuary-stamp-progress";
import { stampCard, type StampCard } from "./genuary-stamps";
import { getCupWindowDates } from "./genuary-cup-visibility";
import {
    claimTurn,
    getAllDrawResults,
    getEffectiveBlocklist,
    getGenuaryNow,
    getGenuaryStorePrefix,
    getGenuaryWindowStartIso,
    revealedThroughDay,
    safePublicRead,
} from "./genuary-store";
import { drawEntrantDays } from "./genuary-streaks";

/** Catches the record up once the response is out, so nobody waits on the chain for it. */
function foldAfterResponse(): void {
    const work = async () => {
        try {
            if (await foldIsDue()) await foldCollects();
        } catch (err) {
            console.warn("[genuary-stamps] the next turn reads this stretch again:", err);
        }
    };
    try {
        after(work);
    } catch {
        // Outside a request, as in tests, there is no response to follow.
    }
}

export async function readStampCard(wallet: string): Promise<{
    readonly card: StampCard;
    /** True when a source was unreachable and the card may be behind. */
    readonly degraded: boolean;
}> {
    foldAfterResponse();
    const windowStartIso = getGenuaryWindowStartIso();
    const [snapshot, results, collects, started] = await Promise.all([
        fetchGenuaryEntries({ noted: true }),
        safePublicRead("stamps:results", () => getAllDrawResults(), {}),
        safePublicRead<Record<string, Collect> | null>(
            `stamps:${wallet}`,
            () => latestCollects(wallet, windowStartIso),
            null,
        ),
        safePublicRead("stamps:started", () => recordStarted(windowStartIso), false),
    ]);
    // A card with none of its collects on it reads as a card nobody filled.
    if (!collects.data) throw new Error("the record of collects is out of reach");
    const maxDay = revealedThroughDay(getGenuaryNow());
    return {
        card: stampCard({
            wallet,
            windowStartIso,
            entries: snapshot.entries.filter((e) => e.day <= maxDay),
            emailedDays: drawEntrantDays(wallet, results.data),
            collects: collects.data,
        }),
        // Before its first read the record is empty, which says nothing of the wallet.
        degraded:
            Boolean(snapshot.partial) ||
            results.degraded ||
            collects.degraded ||
            (!started.data && snapshot.entries.length > 0),
    };
}

/**
 * Puts a mint that just landed on its collector's card, and answers with the
 * card as it now stands. Null until the chain's indexer has the mint. The mint
 * is read from the chain, so all a caller can do is ask for what is true.
 */
export async function stampMint(generator: string, tokenId: string): Promise<MintedStamp | null> {
    const windowStartIso = getGenuaryWindowStartIso();
    const [mint, snapshot] = await Promise.all([
        fetchMintTransaction(generator, tokenId),
        fetchGenuaryEntries({ noted: true }),
    ]);
    if (!mint) return null;
    const { wallet, opHash: seed, timestamp: at } = mint;
    if (
        !wallet.startsWith("KT1") &&
        genuaryEntryDayCore(at, windowStartIso) !== null &&
        snapshot.entries.some((e) => e.address === generator)
    ) {
        await noteCollect({ wallet, generator, tokenId, seed, at }, windowStartIso);
    }
    const { card, degraded } = await readStampCard(wallet);
    const earned = card.days.find(
        ({ collected }) => collected?.generator === generator && collected.tokenId === tokenId,
    );
    return { wallet, earned: earned !== undefined, progress: stampProgress(card), degraded };
}

/** How far back a check looks for something published. The scan has long had the rest. */
const PUBLISHED_WITHIN_MS = 86_400_000;

/**
 * Reads the chain now for what `wallet` has just made and collected, puts it on
 * the card, and answers with the card as it stands. It notes only what the
 * chain says, for display, and the scan and the record replace the notes.
 */
export async function checkCard(wallet: string): Promise<CardNews> {
    const windowStartIso = getGenuaryWindowStartIso();
    const since = new Date(Date.now() - PUBLISHED_WITHIN_MS).toISOString();
    const [published, collects] = await Promise.all([
        fetchPublished(wallet, since),
        newestCollects(wallet),
    ]);
    // An entry that is minutes old can be collected before any scan has it.
    const settled = new Set<string>();
    for (const generator of new Set([
        ...published.map((p) => p.generator),
        ...collects.map((c) => c.generator),
    ])) {
        if (await noteEntry(generator)) settled.add(generator);
    }
    const entries = new Set(
        (await fetchGenuaryEntries({ noted: true })).entries.map((e) => e.address),
    );
    for (const row of collects) {
        if (entries.has(row.generator)) await noteCollect(row, windowStartIso);
    }

    const { card, degraded } = await readStampCard(wallet);
    return {
        wallet,
        published: published
            .filter((p) => settled.has(p.generator))
            .map((p) => ({
                ...p,
                day: card.days.find((d) => d.made?.generator === p.generator)?.day ?? null,
            })),
        collected: collects.filter((c) => entries.has(c.generator)).map((c) => c.generator),
        opens: getCupWindowDates(windowStartIso).windowEndDay,
        live: getGenuaryClockState(getGenuaryNow().getTime(), windowStartIso).phase === "live",
        progress: stampProgress(card),
        degraded,
    };
}

/** True once for each `what`, for the caller who then clears the pages drawn without it. */
export function isNews(what: string): Promise<boolean> {
    return claimTurn(`${getGenuaryStorePrefix()}stamps:news:${what}`, 3_600);
}

export type FinalCard =
    | { readonly state: "final"; readonly card: StampCard }
    /** The last blocks of the event are still being read. */
    | { readonly state: "settling" }
    /** The wallet enters by email, and Day 31's draw is what puts that stamp on. */
    | { readonly state: "draw" };

/**
 * A wallet's card once nothing on chain can change it, for the one read that is
 * written down for good. `readStampCard` shows what it can when a source is out
 * of reach. Here every source has to answer, or this throws or says what it is
 * waiting for:
 *
 * - the entry list was scanned after the event's last block was final, with
 *   every read answered
 * - the record of collects has been read past that block for every entry
 * - the blocklist and the draws came from the store itself
 */
export async function readFinalCard(wallet: string): Promise<FinalCard> {
    foldAfterResponse();
    const windowStartIso = getGenuaryWindowStartIso();
    const [end, snapshot] = await Promise.all([
        fetchCutoffBlock(GENUARY_DAYS),
        fetchGenuaryEntries(),
    ]);
    if (!end || snapshot.partial || snapshot.unsure) return { state: "settling" };
    if ((snapshot.headLevel ?? 0) < end.level + FINALITY) return { state: "settling" };

    const recorded = await recordedThrough(
        snapshot.entries.map((e) => e.address),
        windowStartIso,
    );
    if (recorded === null || recorded < end.level) return { state: "settling" };

    const [blocked, results, collects] = await Promise.all([
        getEffectiveBlocklist(),
        getAllDrawResults(),
        walletCollects(wallet, windowStartIso),
    ]);
    const emailedDays = drawEntrantDays(wallet, results);
    if (emailedDays.length > 0 && !results[GENUARY_DAYS]) return { state: "draw" };
    return {
        state: "final",
        card: stampCard({
            wallet,
            windowStartIso,
            entries: snapshot.entries.filter((e) => !blocked.has(e.address)),
            emailedDays,
            collects,
        }),
    };
}
