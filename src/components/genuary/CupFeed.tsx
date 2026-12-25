"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowUp, Pause, Play, Trophy } from "lucide-react";
import { Avatar } from "@/components/account/Avatar";
import { AutoList } from "@/components/feed/AutoGrid";
import { useLive } from "@/components/LiveRefresh";
import { TimeAgo } from "@/components/TimeAgo";
import { behindText, ordinal, tez } from "@/lib/genuary-cup-copy";
import type { CupFeedItem } from "@/lib/genuary-cup-feed";
import { formatTezFixed, shortAddress } from "@/lib/utils";

const FIRST_ROWS = 6;
const POLL_SECONDS = 30;

const FOCUS =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const VERB: Record<CupFeedItem["kind"], string> = {
    mint: "minted",
    buy: "bought",
    offer: "won an offer on",
};

/** What the collect did to the board, in one short sentence. */
function moveText(item: CupFeedItem): string {
    const place = ordinal(item.rankAfter);
    if (item.tookLead) {
        const from = item.tookLead.from;
        if (from === null) return "First on the board!";
        const lead = tez(item.tookLead.byMutez);
        const by = lead ? `, up by ${lead}` : "";
        return `Took 1st place from ${item.leadFromName ?? shortAddress(from)}${by}!`;
    }
    const gap = behindText(item.rankAfter, item.behindMutez);
    if (item.rankBefore === null) return `Joined in ${place}${gap}.`;
    if (item.rankAfter < item.rankBefore) {
        return `Climbed from ${ordinal(item.rankBefore)} to ${place}${gap}.`;
    }
    return item.rankAfter === 1 ? "Pulling further ahead." : `Still in ${place}${gap}.`;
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
                <p className="break-words text-sm leading-relaxed text-foreground">
                    <Link
                        href={`/genuary/cup/wallet/${item.wallet}`}
                        title={item.wallet}
                        className={`rounded font-semibold underline decoration-border underline-offset-4 hover:text-genuary ${FOCUS}`}
                    >
                        {item.walletName ?? shortAddress(item.wallet)}
                    </Link>{" "}
                    {VERB[item.kind]}{" "}
                    <Link
                        href={`/piece/${item.generator}/${item.tokenId}`}
                        className={`rounded underline decoration-border underline-offset-4 hover:text-genuary ${FOCUS}`}
                    >
                        {item.generatorName} #{Number(item.tokenId) + 1}
                    </Link>{" "}
                    for{" "}
                    <span className="whitespace-nowrap font-mono tabular-nums">
                        {formatTezFixed(item.totalMutez)} ꜩ
                    </span>
                </p>
                <p
                    className={`flex items-center gap-1.5 text-sm ${
                        lead ? "font-semibold text-foreground" : "text-muted-foreground"
                    }`}
                >
                    {lead && <Trophy className="h-4 w-4 shrink-0 text-genuary" aria-hidden />}
                    {moveText(item)}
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
export function CupFeed({ initial, live }: { initial: readonly CupFeedItem[]; live: boolean }) {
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
            if (body.degraded || body.items.length === 0) return;
            if (body.items[0].id !== items[0]?.id) router.refresh();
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
                    Live from the Cup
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
                    The race starts with the first Genuary piece collected. It could be yours.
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
