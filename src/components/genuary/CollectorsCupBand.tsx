import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import {
    activeCupWinner,
    type CupCountResult,
    type CupFinalResult,
} from "@/lib/genuary-cup-core.mjs";
import { formatTez } from "@/lib/utils";
import { CupAddressDisplay } from "./CupAddressDisplay";
import { CupPodium, type CupPodiumEntry } from "./CupPodium";

const HOW_TO_WIN = [
    "Mint Genuary pieces from other artists.",
    "Buy them on Aleatory's marketplace, or have your offers accepted.",
    "Top the leaderboard when January ends.",
] as const;

/**
 * Headline Collector's Cup feature band on `/genuary`, placed directly after
 * the Art on Tezos prizes section and gated by `isCupVisible()`.
 */
export function CollectorsCupBand({
    count,
    finalResult,
    nameMap,
}: {
    count: CupCountResult;
    finalResult: CupFinalResult | null;
    nameMap: ReadonlyMap<string, string>;
}) {
    const winner = finalResult ? activeCupWinner(finalResult) : null;
    const podiumEntries: CupPodiumEntry[] = count.standings.slice(0, 3).map((row, idx) => ({
        rank: (idx + 1) as 1 | 2 | 3,
        wallet: row.wallet,
        name: nameMap.get(row.wallet) ?? null,
        totalFormatted: formatTez(Number(row.totalMutez)),
    }));

    return (
        <section
            id="collectors-cup"
            aria-labelledby="genuary-cup-heading"
            className="mx-auto max-w-7xl scroll-mt-24 px-4 pt-16 sm:pt-20"
        >
            <div className="rounded-2xl border border-genuary/30 bg-genuary-soft p-6 text-genuary-soft-foreground sm:p-10 lg:p-12">
                <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center lg:gap-10">
                    {/* Left column */}
                    <div className="space-y-5 lg:col-span-7">
                        <div>
                            <p className="text-xs font-semibold uppercase tracking-wider text-genuary-soft-foreground">
                                Collector&apos;s Cup
                            </p>
                            <p className="mt-2 text-4xl font-bold leading-none tracking-tight text-genuary sm:text-5xl">
                                400 tez
                            </p>
                            <h2
                                id="genuary-cup-heading"
                                className="mt-3 text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                            >
                                For the biggest collector of Genuary art.
                            </h2>
                        </div>

                        <p className="max-w-2xl text-sm leading-relaxed text-genuary-soft-foreground sm:text-base">
                            Every tez you spend collecting Genuary 2027 pieces on Aleatory in
                            January counts. The wallet with the highest total takes 400 tez. The
                            chain keeps score, and every wallet is counted automatically.
                        </p>
                        <p className="max-w-2xl text-sm leading-relaxed text-genuary-soft-foreground sm:text-base">
                            The Cup winner also earns a permanent Collector&apos;s Cup 2027 badge on
                            their profile, on Aleatory and on hack.tez. The hack.tez badge appears
                            once the winner has claimed a free hack.tez subdomain.
                        </p>

                        <ol className="space-y-2 text-sm leading-relaxed text-genuary-soft-foreground sm:text-base">
                            {HOW_TO_WIN.map((step, idx) => (
                                <li key={step} className="flex items-baseline gap-2.5">
                                    <span className="font-mono text-xs font-bold text-foreground">
                                        {idx + 1}.
                                    </span>
                                    <span>{step}</span>
                                </li>
                            ))}
                        </ol>

                        <p className="text-sm text-genuary-soft-foreground">
                            Sponsored by{" "}
                            <a
                                href="https://fafolab.xyz"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 rounded font-semibold text-foreground underline decoration-genuary/60 underline-offset-4 hover:text-genuary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                            >
                                FAFOlab
                                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                        </p>

                        <div className="flex flex-wrap items-center gap-3 pt-1">
                            <Link
                                href="/genuary/cup"
                                className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-genuary px-5 py-2.5 text-sm font-semibold text-genuary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                            >
                                See the leaderboard
                            </Link>
                            <Link
                                href="/genuary/cup/rules"
                                className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-genuary/45 bg-background/85 px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                            >
                                Cup rules
                            </Link>
                        </div>
                    </div>

                    {/* Right column: Top collectors podium */}
                    <div className="rounded-xl border border-genuary/25 bg-card-background p-5 text-foreground sm:p-6 lg:col-span-5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-genuary">
                            Top collectors
                        </h3>
                        {finalResult && winner && (
                            <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm font-semibold text-foreground">
                                <CupAddressDisplay
                                    address={winner.wallet}
                                    name={nameMap.get(winner.wallet) ?? null}
                                    linkTarget="cup-wallet"
                                    withAvatar
                                />
                                <span>won the Collector&apos;s Cup.</span>
                            </p>
                        )}
                        <CupPodium
                            entries={podiumEntries}
                            winnerWallet={winner?.wallet ?? null}
                            className="mt-4"
                        />
                    </div>
                </div>
            </div>
        </section>
    );
}
