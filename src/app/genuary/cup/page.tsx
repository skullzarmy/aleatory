import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowUpRight, Handshake, ShoppingBag, Sparkles } from "lucide-react";
import { CopyCommandButton } from "@/components/genuary/CopyCommandButton";
import { CupAddressDisplay } from "@/components/genuary/CupAddressDisplay";
import {
    CupLeaderboardClient,
    type CupLeaderboardRowView,
} from "@/components/genuary/CupLeaderboardClient";
import { BRAND, tzktLink } from "@/lib/config";
import { getCachedCupStandings } from "@/lib/genuary-cup-chain";
import { activeCupWinner } from "@/lib/genuary-cup-core.mjs";
import { formatUtcLongDate, getCupWindowDates, isCupVisible } from "@/lib/genuary-cup-visibility";
import {
    getAllPayouts,
    getGenuaryNow,
    getGenuaryWindowStartIso,
    getPublishedCupPayoutWallet,
    safePublicRead,
} from "@/lib/genuary-store";
import { resolveNames } from "@/lib/identity";
import { formatTez, shortAddress } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    alternates: { canonical: "/genuary/cup" },
    title: "Collector's Cup · Genuary 2027",
    description:
        "Win 400 tez in the Genuary 2027 Collector's Cup on Aleatory. Collect Genuary art in January; the top collector takes the prize.",
    openGraph: {
        type: "website",
        title: "Collector's Cup · Genuary 2027",
        description:
            "Win 400 tez in the Genuary 2027 Collector's Cup on Aleatory. Collect Genuary art in January; the top collector takes the prize.",
        url: `${BRAND.url}/genuary/cup`,
    },
};

function formatUtcTimestamp(iso: string): string {
    return iso.replace("T", " ").slice(0, 16);
}

export default async function GenuaryCupPage() {
    if (!isCupVisible()) notFound();

    const now = getGenuaryNow();
    const windowStartIso = getGenuaryWindowStartIso();
    const dates = getCupWindowDates(windowStartIso);

    const [cupState, payoutsRead, payoutWallet] = await Promise.all([
        getCachedCupStandings(),
        safePublicRead("cup:payouts", () => getAllPayouts(), {}),
        getPublishedCupPayoutWallet().catch(() => ""),
    ]);

    const { data, finalResult, degraded } = cupState;
    const cupPayout = payoutsRead.data.cup;
    const winner = finalResult ? activeCupWinner(finalResult) : null;

    // Resolve .tez names for top collectors, winner, and excluded-row collectors.
    const addressesToResolve = [
        ...new Set(
            [
                ...(winner ? [winner.wallet] : []),
                ...data.standings.slice(0, 50).map((s) => s.wallet),
                ...data.excluded.slice(0, 50).map((e) => e.wallet),
            ].filter(Boolean),
        ),
    ];
    const nameMap = await resolveNames(addressesToResolve).catch(() => new Map<string, string>());

    const nowMs = now.getTime();
    const windowStartMs = Date.parse(dates.windowStartIso);
    const windowEndMs = Date.parse(dates.windowEndIso);

    let statusLine: string | null = null;
    if (finalResult) {
        statusLine = `Final result, published ${formatUtcLongDate(finalResult.finalizedAt)}.`;
    } else if (nowMs < windowStartMs) {
        statusLine = `The Cup opens with Genuary on ${dates.startDate} at 00:00 UTC.`;
    } else if (nowMs >= windowEndMs) {
        statusLine = `January is closed. The official count is made from finalized chain state and published on ${dates.publishDate}.`;
    }

    const leaderboardRows: CupLeaderboardRowView[] = data.standings.map((row) => ({
        rank: row.rank,
        wallet: row.wallet,
        name: nameMap.get(row.wallet) ?? null,
        totalFormatted: formatTez(Number(row.totalMutez)),
        countedCount: row.countedCount,
    }));

    const effectivePayoutWallet = payoutWallet || finalResult?.payoutWallet || "";

    return (
        <div className="mx-auto max-w-5xl space-y-12 px-4 py-10 sm:py-14">
            {/* Header */}
            <header className="space-y-4 border-b border-border pb-8">
                <p className="font-mono text-xs font-semibold uppercase tracking-widest text-genuary">
                    Genuary 2027 · Collector&apos;s Cup
                </p>
                <p className="text-[clamp(2.75rem,7.5vw,5.25rem)] font-bold leading-[0.92] tracking-[-0.035em] text-genuary">
                    400 tez
                </p>
                <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-5xl">
                    Collector&apos;s Cup
                </h1>
                <p className="max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                    The collector who spends the most tez on Genuary 2027 art on Aleatory in January
                    wins 400 tez. Sponsored by FAFOlab, run by Aleatory.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                    <a
                        href="#check-wallet"
                        className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-genuary px-5 py-2.5 text-sm font-semibold text-genuary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                    >
                        Check your wallet
                    </a>
                    <Link
                        href="/genuary/cup/rules"
                        className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-border bg-card-background px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                    >
                        Read the rules
                    </Link>
                </div>

                {statusLine && (
                    <div className="rounded-xl border border-genuary/40 bg-genuary-soft/45 px-4 py-3 text-sm text-foreground">
                        <p className="font-medium">{statusLine}</p>
                        {finalResult && winner && (
                            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                                <span className="font-semibold text-genuary">Winner:</span>
                                <CupAddressDisplay
                                    address={winner.wallet}
                                    name={nameMap.get(winner.wallet) ?? null}
                                    linkTarget="cup-wallet"
                                />
                                <span className="font-mono text-xs text-muted-foreground">
                                    {formatTez(Number(winner.totalMutez))} ꜩ counted
                                </span>
                                <a
                                    href="/genuary/cup/result.json"
                                    className="text-xs font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                                >
                                    Result file (JSON)
                                </a>
                                {cupPayout?.status === "paid" && cupPayout.opHash && (
                                    <a
                                        href={tzktLink(cupPayout.opHash)}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 font-mono text-xs text-genuary underline underline-offset-4 hover:opacity-80"
                                    >
                                        Payout op: {cupPayout.opHash.slice(0, 12)}…
                                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                                    </a>
                                )}
                            </div>
                        )}
                        {finalResult && (finalResult.forfeits?.length ?? 0) > 0 && (
                            <ul className="mt-2 space-y-1 border-t border-genuary/25 pt-2 text-xs text-muted-foreground">
                                {finalResult.forfeits?.map((f, i) => (
                                    <li key={`${f.wallet}-${i}`}>
                                        Forfeited by{" "}
                                        <span className="font-mono text-foreground">
                                            {shortAddress(f.wallet)}
                                        </span>
                                        : {f.reason}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                )}

                {degraded && (
                    <p
                        role="status"
                        className="rounded-xl border border-border bg-card-background px-4 py-3 text-sm text-muted-foreground"
                    >
                        Live Collector&apos;s Cup data is temporarily degraded. Showing the last
                        available snapshot.
                    </p>
                )}
            </header>

            {/* How it counts */}
            <section aria-labelledby="cup-how-heading" className="space-y-4">
                <h2
                    id="cup-how-heading"
                    className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                    How it counts
                </h2>
                <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <li className="flex items-start gap-3 rounded-xl border border-border bg-card-background p-4">
                        <Sparkles
                            className="mt-0.5 h-5 w-5 shrink-0 text-genuary"
                            aria-hidden="true"
                        />
                        <p className="text-sm leading-relaxed text-foreground">
                            Mint a Genuary piece: the price, render fee and network fees count.
                        </p>
                    </li>
                    <li className="flex items-start gap-3 rounded-xl border border-border bg-card-background p-4">
                        <ShoppingBag
                            className="mt-0.5 h-5 w-5 shrink-0 text-genuary"
                            aria-hidden="true"
                        />
                        <p className="text-sm leading-relaxed text-foreground">
                            Buy one on Aleatory&apos;s marketplace: the price and network fees
                            count.
                        </p>
                    </li>
                    <li className="flex items-start gap-3 rounded-xl border border-border bg-card-background p-4">
                        <Handshake
                            className="mt-0.5 h-5 w-5 shrink-0 text-genuary"
                            aria-hidden="true"
                        />
                        <p className="text-sm leading-relaxed text-foreground">
                            Have an offer accepted: the offer and the fees of placing it count.
                        </p>
                    </li>
                </ul>
                <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
                    Your Cup total covers pieces by other artists, bought from independent wallets.
                    Every wallet is counted automatically from the chain.
                </p>
            </section>

            {/* Leaderboard + Check a wallet */}
            <CupLeaderboardClient
                rows={leaderboardRows}
                winnerWallet={winner?.wallet ?? null}
                finalized={Boolean(finalResult)}
            />

            {/* Removed transactions */}
            <section aria-labelledby="cup-excluded-heading" className="space-y-3">
                <h2
                    id="cup-excluded-heading"
                    className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                    Removed transactions
                </h2>
                <p className="text-sm text-muted-foreground">
                    Every transaction removed from a Cup total, with its reason.
                </p>

                {data.excluded.length === 0 ? (
                    <p className="rounded-xl border border-border bg-card-background p-6 text-sm text-muted-foreground">
                        The list is empty so far.
                    </p>
                ) : (
                    <>
                        <div className="hidden overflow-x-auto rounded-xl border border-border bg-card-background md:block">
                            <table className="w-full text-left text-sm">
                                <thead>
                                    <tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                                        <th scope="col" className="px-4 py-3">
                                            When (UTC)
                                        </th>
                                        <th scope="col" className="px-4 py-3">
                                            Collector
                                        </th>
                                        <th scope="col" className="px-4 py-3">
                                            Piece
                                        </th>
                                        <th scope="col" className="px-4 py-3 text-right">
                                            Amount
                                        </th>
                                        <th scope="col" className="px-4 py-3">
                                            Reason
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border/70">
                                    {data.excluded.map((ex, i) => (
                                        <tr key={`${ex.opHash}-${ex.contentIndex}-${i}`}>
                                            <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-muted-foreground">
                                                <a
                                                    href={tzktLink(ex.opHash)}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="inline-flex items-center gap-1 underline underline-offset-4 hover:text-genuary"
                                                >
                                                    {formatUtcTimestamp(ex.timestamp)}
                                                    <ArrowUpRight
                                                        className="h-3 w-3"
                                                        aria-hidden="true"
                                                    />
                                                </a>
                                            </td>
                                            <td className="px-4 py-3">
                                                <CupAddressDisplay
                                                    address={ex.wallet}
                                                    name={nameMap.get(ex.wallet) ?? null}
                                                    linkTarget="cup-wallet"
                                                />
                                            </td>
                                            <td className="px-4 py-3 text-xs text-foreground">
                                                <Link
                                                    href={`/generator/${encodeURIComponent(ex.generator)}`}
                                                    className="underline underline-offset-4 hover:text-genuary"
                                                >
                                                    {ex.generatorName} #{ex.tokenId}
                                                </Link>
                                            </td>
                                            <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums text-foreground">
                                                {formatTez(Number(ex.totalMutez))} ꜩ
                                            </td>
                                            <td className="px-4 py-3 text-xs text-muted-foreground">
                                                {ex.reason}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        <ul className="space-y-2.5 md:hidden">
                            {data.excluded.map((ex, i) => (
                                <li
                                    key={`${ex.opHash}-${ex.contentIndex}-${i}`}
                                    className="space-y-1.5 rounded-xl border border-border bg-card-background p-4 text-xs"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <a
                                            href={tzktLink(ex.opHash)}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 font-mono text-muted-foreground underline underline-offset-4 hover:text-genuary"
                                        >
                                            {formatUtcTimestamp(ex.timestamp)} UTC
                                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                                        </a>
                                        <span className="font-mono font-semibold text-foreground">
                                            {formatTez(Number(ex.totalMutez))} ꜩ
                                        </span>
                                    </div>
                                    <div>
                                        <CupAddressDisplay
                                            address={ex.wallet}
                                            name={nameMap.get(ex.wallet) ?? null}
                                            linkTarget="cup-wallet"
                                        />
                                    </div>
                                    <p className="text-foreground">
                                        <Link
                                            href={`/generator/${encodeURIComponent(ex.generator)}`}
                                            className="underline underline-offset-4 hover:text-genuary"
                                        >
                                            {ex.generatorName} #{ex.tokenId}
                                        </Link>
                                    </p>
                                    <p className="text-muted-foreground">{ex.reason}</p>
                                </li>
                            ))}
                        </ul>
                    </>
                )}
            </section>

            {/* Check it yourself */}
            <section
                aria-labelledby="cup-verify-heading"
                className="space-y-3 rounded-xl border border-border bg-card-background p-6"
            >
                <h2 id="cup-verify-heading" className="text-lg font-semibold text-foreground">
                    Check it yourself
                </h2>
                <p className="text-sm leading-relaxed text-muted-foreground">
                    The final count comes from a script anyone can run against the chain. It reads
                    the same rules and should match this page to the mutez.
                </p>
                <CopyCommandButton command="node scripts/genuary-cup.mjs" />
                <p className="text-xs text-muted-foreground">
                    The full counting method is in the{" "}
                    <Link
                        href="/docs/genuary-cup"
                        className="font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                    >
                        Collector&apos;s Cup counting method
                    </Link>
                    .
                </p>
            </section>

            {/* Payout and safety */}
            <section
                aria-labelledby="cup-payout-heading"
                className="space-y-3 rounded-xl border border-border bg-card-background p-6"
            >
                <h2 id="cup-payout-heading" className="text-lg font-semibold text-foreground">
                    Payout and safety
                </h2>
                <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                    <span>The prize is paid from Aleatory&apos;s wallet:</span>
                    {effectivePayoutWallet ? (
                        <CupAddressDisplay address={effectivePayoutWallet} />
                    ) : (
                        <span className="font-mono text-foreground">(published before payout)</span>
                    )}
                </div>
                <p className="text-sm font-bold leading-relaxed text-foreground">
                    Prize payouts require only the winning wallet address. Any request to log in,
                    connect a wallet, pay a fee or share a recovery phrase in connection with a
                    prize comes from an impostor.
                </p>
            </section>

            {/* Fine print & sponsor invite */}
            <section className="space-y-4 border-t border-border pt-6 text-sm leading-relaxed text-muted-foreground">
                <p>
                    The live leaderboard updates as new transactions are indexed. The official
                    Collector&apos;s Cup result is the final count from finalized Tezos chain state
                    after the event closes on {dates.lastDayDate}, published on {dates.publishDate}.
                </p>
                <p>
                    Want to add to the Cup or sponsor a prize of your own? Reach out on X at{" "}
                    <a
                        href="https://x.com/AleatoryArt"
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                    >
                        @AleatoryArt
                    </a>{" "}
                    or at{" "}
                    <a
                        href="mailto:hello@aleatory.art"
                        className="font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                    >
                        hello@aleatory.art
                    </a>
                    .
                </p>
            </section>

            {/* Footer links */}
            <footer className="flex flex-wrap items-center gap-6 border-t border-border pt-6 text-sm font-medium">
                <Link
                    href="/genuary/cup/rules"
                    className="text-foreground underline underline-offset-4 hover:text-genuary"
                >
                    Collector&apos;s Cup rules
                </Link>
                <Link
                    href="/genuary"
                    className="text-foreground underline underline-offset-4 hover:text-genuary"
                >
                    Genuary 2027
                </Link>
            </footer>
        </div>
    );
}
