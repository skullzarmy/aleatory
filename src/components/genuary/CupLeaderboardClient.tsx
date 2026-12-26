"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CupAddressDisplay, TEZOS_ADDRESS_RE } from "./CupAddressDisplay";
import { CupPodium } from "./CupPodium";

export interface CupLeaderboardRowView {
    readonly rank: number;
    readonly wallet: string;
    readonly name: string | null;
    readonly totalFormatted: string;
    readonly countedCount: number;
    /** Linked wallets counted with this one as one participant. */
    readonly linkedCount?: number;
}

function linkedNote(count: number | undefined): string | null {
    if (!count) return null;
    return `with ${count} linked ${count === 1 ? "wallet" : "wallets"}`;
}

export function CupLeaderboardClient({
    rows,
    winnerWallet,
    finalized,
    unread,
}: {
    rows: readonly CupLeaderboardRowView[];
    winnerWallet?: string | null;
    finalized: boolean;
    /** No rows, because the board could not be read. */
    unread: boolean;
}) {
    const router = useRouter();
    const [showAll, setShowAll] = useState(false);
    const [query, setQuery] = useState("");
    const [checking, setChecking] = useState(false);
    const [checkMessage, setCheckMessage] = useState<string | null>(null);

    const visibleRows = showAll ? rows : rows.slice(0, 25);

    async function handleCheckWallet(e: FormEvent) {
        e.preventDefault();
        const trimmed = query.trim();
        if (!trimmed) {
            setCheckMessage("Enter a Tezos address or .tez name.");
            return;
        }
        setCheckMessage(null);

        // Fast-path match against already-resolved names or addresses on the board.
        const lower = trimmed.toLowerCase();
        const directMatch = rows.find(
            (r) => r.wallet.toLowerCase() === lower || (r.name && r.name.toLowerCase() === lower),
        );
        if (directMatch && TEZOS_ADDRESS_RE.test(directMatch.wallet)) {
            router.push(`/genuary/cup/wallet/${encodeURIComponent(directMatch.wallet)}`);
            return;
        }

        setChecking(true);
        try {
            const res = await fetch(`/api/genuary/cup/resolve?q=${encodeURIComponent(trimmed)}`, {
                cache: "no-store",
            });
            const body = (await res.json().catch(() => ({}))) as {
                address?: string;
                hasCounted?: boolean;
                hasActivity?: boolean;
                error?: string;
            };
            if (!res.ok || !body.address || !TEZOS_ADDRESS_RE.test(body.address)) {
                setCheckMessage(body.error ?? "No counted collecting for this wallet yet.");
                return;
            }
            if (!body.hasCounted && !body.hasActivity) {
                setCheckMessage("No counted collecting for this wallet yet.");
                return;
            }
            router.push(`/genuary/cup/wallet/${encodeURIComponent(body.address)}`);
        } catch {
            setCheckMessage("Could not look up that wallet right now. Try again.");
        } finally {
            setChecking(false);
        }
    }

    return (
        <div className="space-y-8">
            <section aria-labelledby="cup-leaderboard-heading">
                <h2
                    id="cup-leaderboard-heading"
                    className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                    Leaderboard
                </h2>

                {rows.length === 0 ? (
                    <div className="mt-4 rounded-xl border border-border bg-card-background p-5 sm:p-6">
                        <CupPodium entries={[]} unread={unread} />
                    </div>
                ) : (
                    <>
                        {/* Wide/medium table */}
                        <div className="mt-4 hidden overflow-x-auto rounded-xl border border-border bg-card-background sm:block">
                            <table className="w-full text-left text-sm">
                                <thead>
                                    <tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                                        <th scope="col" className="px-4 py-3">
                                            Rank
                                        </th>
                                        <th scope="col" className="px-4 py-3">
                                            Collector
                                        </th>
                                        <th scope="col" className="px-4 py-3 text-right">
                                            Total
                                        </th>
                                        <th scope="col" className="px-4 py-3 text-right">
                                            Counted
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border/70">
                                    {visibleRows.map((row) => {
                                        const isWinner = finalized && winnerWallet === row.wallet;
                                        return (
                                            <tr
                                                key={row.wallet}
                                                className={isWinner ? "bg-genuary-soft/45" : ""}
                                            >
                                                <td className="px-4 py-3 font-mono text-sm font-semibold text-foreground">
                                                    {row.rank}
                                                    {isWinner && (
                                                        <span className="ml-2 rounded border border-genuary/50 bg-genuary-soft px-1.5 py-0.5 font-sans text-[11px] font-semibold text-genuary-soft-foreground">
                                                            Winner
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3">
                                                    <CupAddressDisplay
                                                        address={row.wallet}
                                                        name={row.name}
                                                        linkTarget="cup-wallet"
                                                        withAvatar
                                                    />
                                                    {linkedNote(row.linkedCount) && (
                                                        <p className="mt-0.5 text-xs text-muted-foreground">
                                                            {linkedNote(row.linkedCount)}
                                                        </p>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-foreground">
                                                    {row.totalFormatted} ꜩ
                                                </td>
                                                <td className="px-4 py-3 text-right font-mono tabular-nums text-muted-foreground">
                                                    {row.countedCount}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>

                        {/* Narrow-screen stacked cards */}
                        <ol className="mt-4 space-y-2.5 sm:hidden">
                            {visibleRows.map((row) => {
                                const isWinner = finalized && winnerWallet === row.wallet;
                                return (
                                    <li
                                        key={row.wallet}
                                        className={`rounded-xl border p-4 ${
                                            isWinner
                                                ? "border-genuary/50 bg-genuary-soft/45"
                                                : "border-border bg-card-background"
                                        }`}
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="font-mono text-xs font-semibold text-muted-foreground">
                                                Rank #{row.rank}
                                                {isWinner ? " · Winner" : ""}
                                            </span>
                                            <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                                                {row.totalFormatted} ꜩ
                                            </span>
                                        </div>
                                        <div className="mt-2 flex items-center justify-between gap-2">
                                            <CupAddressDisplay
                                                address={row.wallet}
                                                name={row.name}
                                                linkTarget="cup-wallet"
                                                withAvatar
                                            />
                                            <span className="font-mono text-xs text-muted-foreground">
                                                {row.countedCount} counted
                                            </span>
                                        </div>
                                    </li>
                                );
                            })}
                        </ol>

                        {rows.length > 25 && !showAll && (
                            <div className="mt-4">
                                <button
                                    type="button"
                                    onClick={() => setShowAll(true)}
                                    className="inline-flex min-h-[44px] items-center rounded-md border border-border bg-card-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                                >
                                    Show all {rows.length}
                                </button>
                            </div>
                        )}
                    </>
                )}
            </section>

            {/* Check a wallet */}
            <section
                id="check-wallet"
                aria-labelledby="cup-check-wallet-heading"
                className="scroll-mt-24 rounded-xl border border-border bg-card-background p-5 sm:p-6"
            >
                <form onSubmit={(e) => void handleCheckWallet(e)} className="space-y-3">
                    <label
                        id="cup-check-wallet-heading"
                        htmlFor="cup-wallet-input"
                        className="block text-sm font-semibold text-foreground"
                    >
                        Check a wallet
                    </label>
                    <div className="flex flex-col gap-2.5 sm:flex-row">
                        <input
                            id="cup-wallet-input"
                            type="text"
                            value={query}
                            onChange={(e) => {
                                setQuery(e.target.value);
                                if (checkMessage) setCheckMessage(null);
                            }}
                            placeholder="tz1… or name.tez"
                            className="min-h-[44px] flex-1 rounded-md border border-border bg-background px-3.5 py-2 font-mono text-sm text-foreground placeholder:text-muted-foreground focus:border-genuary focus:outline-none focus:ring-1 focus:ring-genuary"
                        />
                        <button
                            type="submit"
                            disabled={checking}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-genuary px-5 py-2 text-sm font-semibold text-genuary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-60"
                        >
                            {checking ? "Checking…" : "Check"}
                        </button>
                    </div>
                    {checkMessage && (
                        <p role="status" className="text-sm text-muted-foreground">
                            {checkMessage}
                        </p>
                    )}
                </form>
            </section>
        </div>
    );
}
