import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { AccountLink } from "@/components/account/AccountLink";
import { GeneratorCard } from "@/components/generator/GeneratorCard";
import { tzktLink } from "@/lib/config";
import type { GenuaryAwardId, GenuaryAwardSchedule } from "@/lib/genuary";
import type { GenuaryChainEntry } from "@/lib/genuary-chain";
import type { getAllPayouts, getAllPicks } from "@/lib/genuary-store";
import { shortAddress } from "@/lib/utils";

type Picks = Awaited<ReturnType<typeof getAllPicks>>;
type Payouts = Awaited<ReturnType<typeof getAllPayouts>>;

/** What the jury chose, and when it says so for the awards still to come. */
export function JuryPicks({
    awards,
    nowMs,
    picks,
    payouts,
    entryByAddress,
}: {
    awards: readonly GenuaryAwardSchedule[];
    nowMs: number;
    picks: Picks;
    payouts: Payouts;
    entryByAddress: ReadonlyMap<string, GenuaryChainEntry>;
}) {
    const announced = awards.filter((award) => picks[award.id]);
    const waiting = awards.filter((award) => !picks[award.id]);
    return (
        <div className="mt-8">
            <h3 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                Their picks
            </h3>
            {announced.length > 0 && (
                <ul className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {announced.map(({ id, label }) => (
                        <li
                            key={id}
                            className="rounded-xl border border-border bg-card-background p-5"
                        >
                            <Pick
                                id={id}
                                label={label}
                                picks={picks}
                                payouts={payouts}
                                entryByAddress={entryByAddress}
                            />
                        </li>
                    ))}
                </ul>
            )}
            {waiting.length > 0 && (
                <ul className="mt-4 md:grid md:grid-cols-5 md:gap-4">
                    {waiting.map(({ id, label, announceDateLabel, votingEndIso }) => (
                        <li
                            key={id}
                            className="flex items-baseline justify-between gap-4 border-t border-border py-3 last:border-b md:block md:rounded-xl md:border md:bg-card-background md:px-4"
                        >
                            <h4 className="text-sm font-semibold text-genuary">{label}</h4>
                            <p className="text-sm text-muted-foreground md:mt-0.5">
                                {/* Voting closes at 00:00 UTC on the day the pick is announced. */}
                                {nowMs < Date.parse(votingEndIso)
                                    ? `Pick announced ${announceDateLabel}`
                                    : "Pick coming soon"}
                            </p>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

function Pick({
    id,
    label,
    picks,
    payouts,
    entryByAddress,
}: {
    id: GenuaryAwardId;
    label: string;
    picks: Picks;
    payouts: Payouts;
    entryByAddress: ReadonlyMap<string, GenuaryChainEntry>;
}) {
    const pick = picks[id];
    if (!pick) return null;
    const payout = payouts[id];
    // One winner, or everybody an even tie split the prize between.
    const winners = pick.declined
        ? []
        : pick.splitWinners && pick.splitWinners.length > 1
          ? pick.splitWinners
          : [pick];
    return (
        <>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold uppercase tracking-wider text-genuary">
                    {label}
                </h4>
                {payout?.status === "paid" && payout.opHash && (
                    <a
                        href={tzktLink(payout.opHash)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded border border-success/40 bg-success/10 px-2 py-0.5 text-xs font-semibold text-foreground hover:underline"
                    >
                        Paid
                        <ArrowUpRight className="h-3 w-3" aria-hidden />
                    </a>
                )}
            </div>

            <div className="mt-4 space-y-3">
                {winners.length > 1 && (
                    <p className="text-base font-semibold text-foreground">
                        It&apos;s a tie! They split the prize.
                    </p>
                )}
                {winners.length > 0 && (
                    <ul className={`grid gap-3 ${winners.length > 1 ? "grid-cols-2" : ""}`}>
                        {winners.map(({ generator, wallet }) => {
                            const entry = entryByAddress.get(generator);
                            return (
                                <li key={generator} className="min-w-0 space-y-3">
                                    {entry?.generatorSummary ? (
                                        <GeneratorCard
                                            generator={entry.generatorSummary}
                                            showGenuaryBadge={false}
                                        />
                                    ) : (
                                        <Link
                                            href={`/generator/${generator}`}
                                            className="block rounded-lg border border-border bg-muted/40 p-3 text-sm font-medium text-foreground hover:border-genuary"
                                        >
                                            {entry?.name ?? shortAddress(generator)}
                                        </Link>
                                    )}
                                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                                        {(entry?.creators.length ? entry.creators : [wallet]).map(
                                            (artist) => (
                                                <AccountLink
                                                    key={artist}
                                                    address={artist}
                                                    withAvatar
                                                />
                                            ),
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
                <div className="rounded-lg border border-border/70 bg-muted/30 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        From Aleatory
                    </p>
                    <p className="mt-1 text-sm leading-relaxed text-foreground">
                        {pick.announcement}
                    </p>
                </div>
            </div>
        </>
    );
}
