/** Server read behind a wallet's stamp card. */
import { after } from "next/server";
import { GENUARY_DAYS } from "./genuary";
import { fetchCutoffBlock, fetchGenuaryEntries } from "./genuary-chain";
import { FINALITY } from "./genuary-cup-chain";
import { foldCollects, foldIsDue, recordedThrough, walletCollects } from "./genuary-stamp-ledger";
import { stampCard, type StampCard } from "./genuary-stamps";
import {
    getAllDrawResults,
    getEffectiveBlocklist,
    getGenuaryNow,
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
    const [snapshot, results, collects] = await Promise.all([
        fetchGenuaryEntries(),
        safePublicRead("stamps:results", () => getAllDrawResults(), {}),
        safePublicRead(`stamps:${wallet}`, () => walletCollects(wallet, windowStartIso), {}),
    ]);
    const maxDay = revealedThroughDay(getGenuaryNow());
    return {
        card: stampCard({
            wallet,
            windowStartIso,
            entries: snapshot.entries.filter((e) => e.day <= maxDay),
            emailedDays: drawEntrantDays(wallet, results.data),
            collects: collects.data,
        }),
        degraded: Boolean(snapshot.partial) || results.degraded || collects.degraded,
    };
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
