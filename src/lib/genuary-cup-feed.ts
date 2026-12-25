/**
 * The Collector's Cup as it was played: every counted collect in chain order,
 * with the place it moved its collector to and the lead when it changed hands.
 */
import type { CupCountResult, CupTransactionKind } from "./genuary-cup-core.mjs";
import { resolveNames } from "./identity";

export interface CupFeedEvent {
    /** Unique per counted transaction, for list keys and spotting what is new. */
    readonly id: string;
    readonly kind: CupTransactionKind;
    readonly wallet: string;
    readonly generator: string;
    readonly generatorName: string;
    readonly tokenId: string;
    readonly totalMutez: string;
    readonly timestamp: string;
    /** Null when this was the collector's first counted piece. */
    readonly rankBefore: number | null;
    readonly rankAfter: number;
    /** What is left to the place above after this collect. Null in 1st. */
    readonly behindMutez: string | null;
    /** Set on the collect that put its collector in 1st. */
    readonly tookLead: { readonly from: string | null; readonly byMutez: string } | null;
}

interface Running {
    readonly wallet: string;
    total: bigint;
    /** Position in chain order of the collect that reached `total`. */
    reached: number;
}

/**
 * Newest first. Linked wallets play as the one participant the standings make
 * of them, and equal totals rank by who got there first, so the board after the
 * last event is the board the count publishes.
 */
export function cupFeed(count: CupCountResult): CupFeedEvent[] {
    const leadWallet = new Map<string, string>();
    for (const row of count.standings) {
        for (const linked of row.linkedWallets ?? []) leadWallet.set(linked, row.wallet);
    }

    const rows = [...count.counted].sort(
        (a, b) =>
            Date.parse(a.timestamp) - Date.parse(b.timestamp) ||
            a.opId - b.opId ||
            a.contentIndex - b.contentIndex,
    );
    const board: Running[] = [];
    const events: CupFeedEvent[] = [];

    rows.forEach((row, index) => {
        const participant = leadWallet.get(row.wallet) ?? row.wallet;
        const from = board.findIndex((r) => r.wallet === participant);
        const leaderBefore = board[0]?.wallet ?? null;
        const mine: Running =
            from === -1
                ? { wallet: participant, total: 0n, reached: index }
                : board.splice(from, 1)[0];
        mine.total += BigInt(row.totalMutez);
        mine.reached = index;
        // Everybody else got to their total earlier, so an equal one stays ahead.
        let to = board.findIndex((r) => r.total < mine.total);
        if (to === -1) to = board.length;
        board.splice(to, 0, mine);

        events.push({
            id: `${row.opHash}:${row.contentIndex}:${row.tokenId}`,
            kind: row.kind,
            wallet: row.wallet,
            generator: row.generator,
            generatorName: row.generatorName,
            tokenId: row.tokenId,
            totalMutez: row.totalMutez,
            timestamp: row.timestamp,
            rankBefore: from === -1 ? null : from + 1,
            rankAfter: to + 1,
            behindMutez: to === 0 ? null : (board[to - 1].total - mine.total).toString(),
            tookLead:
                to === 0 && leaderBefore !== participant
                    ? {
                          from: leaderBefore,
                          byMutez: (mine.total - (board[1]?.total ?? 0n)).toString(),
                      }
                    : null,
        });
    });

    return events.reverse();
}

/** An event with the names a reader sees, ready to cross to the browser. */
export interface CupFeedItem extends CupFeedEvent {
    readonly walletName: string | null;
    readonly leadFromName: string | null;
}

/** How much of the feed a page holds. The wallet pages carry the rest. */
const FEED_ITEMS = 50;

export async function latestCupFeed(count: CupCountResult): Promise<CupFeedItem[]> {
    const events = cupFeed(count).slice(0, FEED_ITEMS);
    const names = await resolveNames(
        events.flatMap((e) => [e.wallet, e.tookLead?.from ?? ""]),
    ).catch(() => new Map<string, string>());
    return events.map((e) => ({
        ...e,
        walletName: names.get(e.wallet) ?? null,
        leadFromName: names.get(e.tookLead?.from ?? "") ?? null,
    }));
}
