/** Server read behind a wallet's stamp card. */
import { after } from "next/server";
import { fetchGenuaryEntries } from "./genuary-chain";
import { foldCollects, foldIsDue, walletCollects } from "./genuary-stamp-ledger";
import { stampCard, type StampCard } from "./genuary-stamps";
import {
    getAllDrawResults,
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
