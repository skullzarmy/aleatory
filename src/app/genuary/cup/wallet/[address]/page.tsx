import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { CupAddressDisplay } from "@/components/genuary/CupAddressDisplay";
import { tzktLink } from "@/lib/config";
import { getCachedCupStandings } from "@/lib/genuary-cup-chain";
import { isEntryActiveDuringWindow } from "@/lib/genuary-cup-core.mjs";
import { isCupVisible } from "@/lib/genuary-cup-visibility";
import { getCupConsoleInputs, safePublicRead } from "@/lib/genuary-store";
import { resolveName } from "@/lib/identity";
import { isAddress } from "@/lib/tzkt";
import { formatTezFixed, shortAddress } from "@/lib/utils";

export const dynamic = "force-dynamic";

type Params = Promise<{ address: string }>;

function formatUtcTimestamp(iso: string): string {
    return iso.replace("T", " ").slice(0, 16);
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { address } = await params;
    if (!isCupVisible() || !isAddress(address)) {
        return { title: "Collector not found" };
    }
    const name = await resolveName(address).catch(() => null);
    const label = name || shortAddress(address);
    return {
        title: `${label} in the Collector's Cup`,
        description: `Counted and excluded Genuary 2027 Collector's Cup transactions for ${label}.`,
        alternates: { canonical: `/genuary/cup/wallet/${address}` },
    };
}

export default async function GenuaryCupWalletPage({ params }: { params: Params }) {
    const { address } = await params;
    if (!isCupVisible() || !isAddress(address)) notFound();

    const [name, cupState, inputsRead] = await Promise.all([
        resolveName(address).catch(() => null),
        getCachedCupStandings(),
        safePublicRead("cup:wallet-inputs", () => getCupConsoleInputs(), {}),
    ]);

    const { data, degraded } = cupState;
    const inputs = inputsRead.data;
    const label = name || shortAddress(address);

    const standing = data.standings.find((s) => s.wallet === address) ?? null;
    const countedTxs = data.counted.filter((t) => t.wallet === address);
    const excludedTxs = data.excluded.filter((t) => t.wallet === address);

    const windowStartMs = Date.parse(data.windowStartIso);
    const windowEndMs = Date.parse(data.windowEndIso);

    const activeDisq = (inputs.disqualified ?? []).find(
        (d) => d.address === address && !d.removedAt,
    );
    const isIneligible =
        (inputs.genuaryIneligible ?? []).some(
            (e) =>
                e.address === address && isEntryActiveDuringWindow(e, windowStartMs, windowEndMs),
        ) ||
        (inputs.cupIneligible ?? []).some(
            (e) =>
                e.address === address && isEntryActiveDuringWindow(e, windowStartMs, windowEndMs),
        );

    let summaryLine: string;
    if (activeDisq) {
        summaryLine = `Disqualified: ${activeDisq.reason}`;
    } else if (isIneligible) {
        summaryLine = "Not eligible for the Cup";
    } else if (standing) {
        summaryLine = `Rank ${standing.rank} of ${data.standings.length} · ${formatTezFixed(Number(standing.totalMutez))} XTZ counted`;
    } else {
        summaryLine = "No counted collecting for this wallet yet.";
    }

    return (
        <div className="mx-auto max-w-5xl space-y-10 px-4 py-10 sm:py-12">
            <div>
                <Link
                    href="/genuary/cup"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-genuary"
                >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Back to the leaderboard
                </Link>
            </div>

            <header className="space-y-3 border-b border-border pb-6">
                <p className="font-mono text-xs font-semibold uppercase tracking-widest text-genuary">
                    Genuary 2027 · Collector&apos;s Cup
                </p>
                <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-4xl">
                    {label} in the Collector&apos;s Cup
                </h1>
                <div className="flex flex-wrap items-center gap-3">
                    <CupAddressDisplay
                        address={address}
                        name={name}
                        linkTarget="wallet"
                        withAvatar
                        avatarSize={28}
                    />
                </div>
                <p className="text-base font-medium text-foreground">{summaryLine}</p>
                {degraded && (
                    <p role="status" className="text-xs text-muted-foreground">
                        Tezos is running slow. Standings will be back soon.
                    </p>
                )}
            </header>

            {/* Counted */}
            <section aria-labelledby="cup-wallet-counted-heading" className="space-y-4">
                <h2
                    id="cup-wallet-counted-heading"
                    className="text-xl font-semibold tracking-tight text-foreground"
                >
                    Counted ({countedTxs.length})
                </h2>

                {countedTxs.length === 0 ? (
                    <p className="rounded-xl border border-border bg-card-background p-5 text-sm text-muted-foreground">
                        No counted transactions.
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
                                        <th scope="col" className="px-4 py-3 text-right">
                                            Fees
                                        </th>
                                        <th scope="col" className="px-4 py-3">
                                            Type
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border/70">
                                    {countedTxs.map((tx, i) => (
                                        <tr key={`${tx.opHash}-${tx.contentIndex}-${i}`}>
                                            <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-muted-foreground">
                                                <a
                                                    href={tzktLink(tx.opHash)}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="inline-flex items-center gap-1 underline underline-offset-4 hover:text-genuary"
                                                >
                                                    {formatUtcTimestamp(tx.timestamp)}
                                                    <ArrowUpRight
                                                        className="h-3 w-3"
                                                        aria-hidden="true"
                                                    />
                                                </a>
                                            </td>
                                            <td className="px-4 py-3 font-mono text-xs text-foreground">
                                                {label}
                                            </td>
                                            <td className="px-4 py-3 text-xs text-foreground">
                                                <Link
                                                    href={`/generator/${encodeURIComponent(tx.generator)}`}
                                                    className="underline underline-offset-4 hover:text-genuary"
                                                >
                                                    {tx.generatorName} #{Number(tx.tokenId) + 1}
                                                </Link>
                                            </td>
                                            <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums text-foreground">
                                                {formatTezFixed(Number(tx.amountMutez))}
                                                <span className="xtz">&nbsp;XTZ</span>
                                            </td>
                                            <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums text-muted-foreground">
                                                {formatTezFixed(Number(tx.feesMutez))}
                                                <span className="xtz">&nbsp;XTZ</span>
                                            </td>
                                            <td className="px-4 py-3 text-xs capitalize text-muted-foreground">
                                                {tx.kind}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        <ul className="space-y-2.5 md:hidden">
                            {countedTxs.map((tx, i) => (
                                <li
                                    key={`${tx.opHash}-${tx.contentIndex}-${i}`}
                                    className="space-y-1.5 rounded-xl border border-border bg-card-background p-4 text-xs"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <a
                                            href={tzktLink(tx.opHash)}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 font-mono text-muted-foreground underline underline-offset-4 hover:text-genuary"
                                        >
                                            {formatUtcTimestamp(tx.timestamp)} UTC
                                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                                        </a>
                                        <span className="capitalize text-muted-foreground">
                                            {tx.kind}
                                        </span>
                                    </div>
                                    <p className="text-foreground">
                                        <Link
                                            href={`/generator/${encodeURIComponent(tx.generator)}`}
                                            className="underline underline-offset-4 hover:text-genuary"
                                        >
                                            {tx.generatorName} #{Number(tx.tokenId) + 1}
                                        </Link>
                                    </p>
                                    <p className="font-mono text-foreground">
                                        Amount: {formatTezFixed(Number(tx.amountMutez))}
                                        <span className="xtz">&nbsp;XTZ</span> · Fees:{" "}
                                        {formatTezFixed(Number(tx.feesMutez))}
                                        <span className="xtz">&nbsp;XTZ</span>
                                    </p>
                                </li>
                            ))}
                        </ul>
                    </>
                )}
            </section>

            {/* Not counted */}
            <section aria-labelledby="cup-wallet-excluded-heading" className="space-y-4">
                <h2
                    id="cup-wallet-excluded-heading"
                    className="text-xl font-semibold tracking-tight text-foreground"
                >
                    Not counted ({excludedTxs.length})
                </h2>

                {excludedTxs.length === 0 ? (
                    <p className="rounded-xl border border-border bg-card-background p-5 text-sm text-muted-foreground">
                        No excluded transactions.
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
                                        <th scope="col" className="px-4 py-3 text-right">
                                            Fees
                                        </th>
                                        <th scope="col" className="px-4 py-3">
                                            Reason
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border/70">
                                    {excludedTxs.map((ex, i) => (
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
                                            <td className="px-4 py-3 font-mono text-xs text-foreground">
                                                {label}
                                            </td>
                                            <td className="px-4 py-3 text-xs text-foreground">
                                                <Link
                                                    href={`/generator/${encodeURIComponent(ex.generator)}`}
                                                    className="underline underline-offset-4 hover:text-genuary"
                                                >
                                                    {ex.generatorName} #{Number(ex.tokenId) + 1}
                                                </Link>
                                            </td>
                                            <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums text-foreground">
                                                {formatTezFixed(Number(ex.amountMutez))}
                                                <span className="xtz">&nbsp;XTZ</span>
                                            </td>
                                            <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums text-muted-foreground">
                                                {formatTezFixed(Number(ex.feesMutez))}
                                                <span className="xtz">&nbsp;XTZ</span>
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
                            {excludedTxs.map((ex, i) => (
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
                                        <span className="font-mono text-foreground">
                                            {formatTezFixed(Number(ex.amountMutez))}
                                            <span className="xtz">&nbsp;XTZ</span>
                                        </span>
                                    </div>
                                    <p className="text-foreground">
                                        <Link
                                            href={`/generator/${encodeURIComponent(ex.generator)}`}
                                            className="underline underline-offset-4 hover:text-genuary"
                                        >
                                            {ex.generatorName} #{Number(ex.tokenId) + 1}
                                        </Link>
                                    </p>
                                    <p className="font-mono text-muted-foreground">
                                        Fees: {formatTezFixed(Number(ex.feesMutez))}
                                        <span className="xtz">&nbsp;XTZ</span>
                                    </p>
                                    <p className="text-muted-foreground">{ex.reason}</p>
                                </li>
                            ))}
                        </ul>
                    </>
                )}
            </section>
        </div>
    );
}
