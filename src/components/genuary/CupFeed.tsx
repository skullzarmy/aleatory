"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { ArrowUp, Pause, Play, Trophy } from "lucide-react";
import { Avatar } from "@/components/account/Avatar";
import { AutoList } from "@/components/feed/AutoGrid";
import { useLive } from "@/components/LiveRefresh";
import { TimeAgo } from "@/components/TimeAgo";
import { CUP_PRIZE, CUP_SLOW, ordinal } from "@/lib/genuary-cup-copy";
import type { CupFeedItem } from "@/lib/genuary-cup-feed";
import { formatTezFixed, shortAddress } from "@/lib/utils";

const FIRST_ROWS = 6;
const POLL_SECONDS = 30;

const FOCUS =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** What the collect did to the board, after the collector's name. */
function moveText(item: CupFeedItem): ReactNode {
    if (item.tookLead) return "took the lead!";
    const place = ordinal(item.rankAfter);
    if (item.rankBefore === null) return `joined the race at ${place}`;
    if (item.rankAfter < item.rankBefore) return `stole ${place} place`;
    return (
        <>
            spent {formatTezFixed(item.totalMutez)}
            <span className="xtz">&nbsp;XTZ</span>
        </>
    );
}

/** The place at a glance. The sentence beside it says the same in words. */
function Place({ item }: { item: CupFeedItem }) {
    const rose = item.rankBefore === null || item.rankAfter < item.rankBefore;
    return (
        <span
            aria-hidden
            className={`inline-flex items-center gap-0.5 font-mono text-lg font-bold leading-none tabular-nums ${
                rose ? "text-genuary" : "text-foreground"
            }`}
        >
            {rose && <ArrowUp className="h-4 w-4" strokeWidth={2.75} />}
            {ordinal(item.rankAfter)}
        </span>
    );
}

function FeedRow({ item }: { item: CupFeedItem }) {
    const lead = item.tookLead !== null;
    return (
        <li
            className={`flex items-start gap-3 rounded-xl border p-3.5 sm:p-4 ${
                lead ? "border-genuary/50 bg-genuary-soft/45" : "border-border bg-card-background"
            }`}
        >
            <Avatar address={item.wallet} size={32} fallback={item.walletName ?? undefined} />
            <div className="min-w-0 flex-1 space-y-0.5">
                <p className="flex items-center gap-1.5 text-base font-semibold text-foreground sm:text-lg">
                    {lead && <Trophy className="h-5 w-5 shrink-0 text-genuary" aria-hidden />}
                    <span className="min-w-0 break-words">
                        <Link
                            href={`/genuary/cup/wallet/${item.wallet}`}
                            title={item.wallet}
                            className={`rounded underline decoration-border underline-offset-4 hover:text-genuary ${FOCUS}`}
                        >
                            {item.walletName ?? shortAddress(item.wallet)}
                        </Link>{" "}
                        {moveText(item)}
                    </span>
                </p>
                <p className="break-words text-sm text-muted-foreground">
                    <Link
                        href={`/piece/${item.generator}/${item.tokenId}`}
                        className={`rounded underline decoration-border underline-offset-4 hover:text-genuary ${FOCUS}`}
                    >
                        {item.generatorName} #{Number(item.tokenId) + 1}
                    </Link>
                    {/* A row that led with the amount has said it. */}
                    {(lead || item.rankBefore === null || item.rankAfter < item.rankBefore) && (
                        <>
                            {" "}
                            for {formatTezFixed(item.totalMutez)}
                            <span className="xtz">&nbsp;XTZ</span>
                        </>
                    )}
                </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-0.5">
                <Place item={item} />
                <TimeAgo iso={item.timestamp} short className="text-xs text-muted-foreground" />
            </div>
        </li>
    );
}

/**
 * The Cup's play-by-play. It keeps itself current while the Cup is open, and
 * refreshes the leaderboard beside it when something new lands. Anything that
 * updates on its own needs a way to hold it still (WCAG 2.2.2).
 */
export function CupFeed({
    initial,
    live,
    unread,
}: {
    initial: readonly CupFeedItem[];
    live: boolean;
    /** Nothing to show, because it could not be read. */
    unread: boolean;
}) {
    const router = useRouter();
    const [items, setItems] = useState(initial);
    const [paused, setPaused] = useState(false);
    const [showAll, setShowAll] = useState(false);

    async function poll() {
        if (!live || paused) return;
        try {
            const res = await fetch("/genuary/cup/feed.json");
            if (!res.ok) return;
            const body = (await res.json()) as { items: CupFeedItem[]; degraded: boolean };
            if (body.degraded) return;
            // A collect can leave as well as land, when its wallet is taken out of the running.
            const ids = (list: readonly CupFeedItem[]) => list.map((i) => i.id).join();
            if (ids(body.items) !== ids(items)) router.refresh();
            setItems(body.items);
        } catch {
            /* the next poll tries again */
        }
    }
    useLive(() => void poll(), POLL_SECONDS);

    const rows = showAll ? items : items.slice(0, FIRST_ROWS);

    return (
        <section aria-labelledby="cup-feed-heading">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2
                    id="cup-feed-heading"
                    className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                    The race for {CUP_PRIZE}
                    <span className="xtz">&nbsp;XTZ</span>
                </h2>
                {live && (
                    <button
                        type="button"
                        aria-label={paused ? "Resume live updates" : "Pause live updates"}
                        onClick={() => setPaused(!paused)}
                        className={`inline-flex min-h-[44px] items-center gap-2 rounded-md border border-border bg-card-background px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent ${FOCUS}`}
                    >
                        {paused ? (
                            <Play className="h-4 w-4" aria-hidden />
                        ) : (
                            <Pause className="h-4 w-4" aria-hidden />
                        )}
                        {paused ? "Resume" : "Pause"}
                    </button>
                )}
            </div>

            {items.length === 0 ? (
                <p className="mt-4 rounded-xl border border-dashed border-border bg-card-background p-6 text-sm text-muted-foreground">
                    {unread
                        ? CUP_SLOW
                        : "The race starts with the first Genuary piece collected. It could be yours."}
                </p>
            ) : (
                <AutoList className="mt-4 space-y-2.5">
                    {rows.map((item) => (
                        <FeedRow key={item.id} item={item} />
                    ))}
                </AutoList>
            )}

            {items.length > FIRST_ROWS && !showAll && (
                <button
                    type="button"
                    onClick={() => setShowAll(true)}
                    className={`mt-4 inline-flex min-h-[44px] items-center rounded-md border border-border bg-card-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent ${FOCUS}`}
                >
                    Show more
                </button>
            )}
        </section>
    );
}
