"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { tzktLink } from "@/lib/config";
import { activeCupWinner, type CupCountResult } from "@/lib/genuary-cup-core.mjs";
import type { GenuaryConsoleState } from "./types";

function formatMutezAsTez(mutezStr: string): string {
    const val = Number(mutezStr) / 1_000_000;
    if (!Number.isFinite(val)) return "0 tez";
    return `${val.toFixed(6).replace(/\.?0+$/, "")} tez`;
}

interface PendingConfirm {
    readonly title: string;
    readonly message: string;
    readonly confirmLabel: string;
    readonly needsReason?: boolean;
    readonly reasonLabel?: string;
    readonly reasonPlaceholder?: string;
    readonly run: (reason: string) => Promise<void>;
}

export function CupScreen({
    state,
    onRefresh,
    onOpenPayouts,
}: {
    state: GenuaryConsoleState;
    onRefresh: () => Promise<void>;
    onOpenPayouts: () => void;
}) {
    const cup = state.cup;
    const finalResult = cup?.finalResult ?? null;
    const live = cup?.live ?? null;
    const displayCount = finalResult ?? live;
    const activeWinner = finalResult ? activeCupWinner(finalResult) : (live?.standings[0] ?? null);
    const cupPayout = state.payouts?.cup;
    const hasActiveCupPayout = Boolean(cupPayout && cupPayout.status !== "cancelled");

    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [pending, setPending] = useState<PendingConfirm | null>(null);
    const [dialogReason, setDialogReason] = useState("");
    const [finalPreview, setFinalPreview] = useState<{
        stateLevel: number;
        count: CupCountResult;
    } | null>(null);

    // Form inputs
    const [ineligAddr, setIneligAddr] = useState("");
    const [ineligReason, setIneligReason] = useState("");
    const [linkA, setLinkA] = useState("");
    const [linkB, setLinkB] = useState("");
    const [linkReason, setLinkReason] = useState("");
    const [dqAddr, setDqAddr] = useState("");
    const [dqReason, setDqReason] = useState("");
    const [exclOpHash, setExclOpHash] = useState("");
    const [exclIdx, setExclIdx] = useState("");
    const [exclReason, setExclReason] = useState("");
    const [eligNote, setEligNote] = useState("");

    async function callApi(url: string, method: "POST" | "DELETE", body?: unknown) {
        setError(null);
        setNotice(null);
        setBusy(true);
        try {
            const res = await fetch(url, {
                method,
                headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
                body: body !== undefined ? JSON.stringify(body) : undefined,
            });
            const data = (await res.json().catch(() => ({}))) as {
                error?: string;
                [k: string]: unknown;
            };
            if (!res.ok) {
                setError(data.error ?? "Request failed.");
                return null;
            }
            return data;
        } catch (err) {
            setError(err instanceof Error ? err.message : "Network error.");
            return null;
        } finally {
            setBusy(false);
        }
    }

    async function handleRefreshLive() {
        const res = await callApi("/api/genuary/cup/refresh", "POST");
        if (res) {
            setNotice("Refreshed live Collector's Cup standings from chain.");
            await onRefresh();
        }
    }

    async function handlePreviewFinal() {
        const res = await callApi("/api/genuary/cup/finalize", "POST", { action: "preview" });
        if (res?.preview && typeof res.preview === "object") {
            const p = res.preview as { stateLevel: number; count: CupCountResult };
            setFinalPreview({ stateLevel: p.stateLevel, count: p.count });
            setNotice(`Computed final preview at finalized state level ${p.stateLevel}.`);
        }
    }

    function openConfirm(spec: PendingConfirm) {
        setDialogReason("");
        setPending(spec);
    }

    const cupIneligibleEntries = Object.entries(cup?.ineligible ?? {});
    const activeCupIneligible = cupIneligibleEntries.filter(([, e]) => !e.removedAt);
    const removedCupIneligible = cupIneligibleEntries.filter(([, e]) => Boolean(e.removedAt));

    const mainIneligibleReadOnly = (state.effectiveIneligible ?? []).filter((e) => !e.removedAt);

    const cupLinksList = Object.values(cup?.links ?? {});
    const activeLinks = cupLinksList.filter((l) => !l.removedAt);
    const removedLinks = cupLinksList.filter((l) => Boolean(l.removedAt));
    const chainLinks = displayCount?.chainLinks ?? [];

    const dqEntries = Object.values(cup?.disqualified ?? {});
    const activeDq = dqEntries.filter((d) => !d.removedAt);
    const removedDq = dqEntries.filter((d) => Boolean(d.removedAt));

    const exclEntries = Object.values(cup?.excluded ?? {});
    const activeExcl = exclEntries.filter((e) => !e.removedAt);
    const removedExcl = exclEntries.filter((e) => Boolean(e.removedAt));

    return (
        <div className="space-y-6">
            {error && (
                <p role="alert" className="card border-bad/60 text-sm font-medium text-bad">
                    {error}
                </p>
            )}
            {notice && (
                <p role="status" className="card border-ok/60 text-sm font-medium text-ok">
                    {notice}
                </p>
            )}

            {/* 1. Standings summary */}
            <section className="card space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-base font-semibold text-fg">
                            Collector&apos;s Cup standings (400 tez, FAFOlab)
                        </h2>
                        <p className="mt-0.5 text-xs text-dim">
                            {finalResult
                                ? `Finalized at state level ${finalResult.stateLevel} (${finalResult.finalizedAt})`
                                : "Live courtesy count from chain state"}
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRefreshLive()}
                            className="btn text-xs"
                        >
                            Refresh
                        </button>
                        <button type="button" onClick={onOpenPayouts} className="btn text-xs">
                            Open Payouts
                        </button>
                    </div>
                </div>

                {displayCount ? (
                    <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-4">
                        <div className="rounded-lg border border-line bg-base/40 p-3">
                            <p className="label">Counted txs</p>
                            <p className="mt-1 font-mono text-base font-semibold text-fg">
                                {displayCount.counted.length}
                            </p>
                        </div>
                        <div className="rounded-lg border border-line bg-base/40 p-3">
                            <p className="label">Excluded txs</p>
                            <p className="mt-1 font-mono text-base font-semibold text-fg">
                                {displayCount.excluded.length}
                            </p>
                        </div>
                        <div className="rounded-lg border border-line bg-base/40 p-3">
                            <p className="label">Ranked collectors</p>
                            <p className="mt-1 font-mono text-base font-semibold text-fg">
                                {displayCount.standings.length}
                            </p>
                        </div>
                        <div className="rounded-lg border border-line bg-base/40 p-3">
                            <p className="label">Inputs hash</p>
                            <p className="mt-1 break-all font-mono text-[11px] text-fg">
                                {displayCount.inputsHash.slice(0, 16)}…
                            </p>
                        </div>
                    </div>
                ) : (
                    <p className="text-sm text-dim">Could not load live Cup standings.</p>
                )}

                {displayCount && displayCount.standings.length > 0 && (
                    <div
                        className="overflow-x-auto"
                        tabIndex={0}
                        role="region"
                        aria-label="Collector's Cup standings"
                    >
                        <table className="w-full text-left text-sm">
                            <thead>
                                <tr className="border-b border-line text-xs uppercase text-dim">
                                    <th className="py-2 pr-3">Rank</th>
                                    <th className="py-2 pr-3">Collector</th>
                                    <th className="py-2 pr-3">Total</th>
                                    <th className="py-2 pr-3">Counted</th>
                                    <th className="py-2">Reached (UTC)</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-line/60">
                                {displayCount.standings.slice(0, 25).map((row) => (
                                    <tr key={row.wallet}>
                                        <td className="py-2 pr-3 font-mono text-fg">#{row.rank}</td>
                                        <td className="py-2 pr-3 font-mono text-xs text-fg">
                                            {row.wallet}
                                        </td>
                                        <td className="py-2 pr-3 font-mono text-fg">
                                            {formatMutezAsTez(row.totalMutez)}
                                        </td>
                                        <td className="py-2 pr-3 font-mono text-dim">
                                            {row.countedCount}
                                        </td>
                                        <td className="py-2 font-mono text-xs text-dim">
                                            {row.reachedAt}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            {/* 2. Final count and winner */}
            <section className="card space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h3 className="text-sm font-semibold text-fg">Final count & winner</h3>
                        <p className="mt-0.5 text-xs text-dim">
                            {cup?.finality && cup.finality.settled
                                ? `Window end block settled (level ${cup.finality.seedBlock.level}).`
                                : cup?.finality && !cup.finality.settled
                                  ? cup.finality.reason
                                  : "Waiting for window end block."}
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {!finalResult ? (
                            <>
                                <button
                                    type="button"
                                    disabled={busy || !cup?.finality.settled}
                                    onClick={() => void handlePreviewFinal()}
                                    className="btn text-xs"
                                >
                                    Run final preview
                                </button>
                                <button
                                    type="button"
                                    disabled={busy || !cup?.finality.settled}
                                    onClick={() =>
                                        openConfirm({
                                            title: "Finalize the Collector's Cup count?",
                                            message:
                                                "This freezes the official Collector's Cup count at the finalized end-of-window block and publishes /genuary/cup/result.json.",
                                            confirmLabel: "Finalize",
                                            run: async () => {
                                                const res = await callApi(
                                                    "/api/genuary/cup/finalize",
                                                    "POST",
                                                    { action: "finalize" },
                                                );
                                                if (res) {
                                                    setFinalPreview(null);
                                                    setNotice(
                                                        "Finalized the Collector's Cup count.",
                                                    );
                                                    await onRefresh();
                                                }
                                            },
                                        })
                                    }
                                    className="btn btn-go text-xs"
                                >
                                    Finalize
                                </button>
                            </>
                        ) : (
                            <button
                                type="button"
                                disabled={busy || hasActiveCupPayout}
                                title={
                                    hasActiveCupPayout
                                        ? "Unavailable once a Cup payout is prepared."
                                        : undefined
                                }
                                onClick={() =>
                                    openConfirm({
                                        title: "Reopen the Collector's Cup count?",
                                        message:
                                            "Removes the frozen result so exclusions can be adjusted and finalized again. Recorded in the public changes log.",
                                        confirmLabel: "Reopen",
                                        needsReason: true,
                                        reasonLabel: "Reason (required)",
                                        reasonPlaceholder: "Adding newly confirmed linked wallet",
                                        run: async (reason) => {
                                            const res = await callApi(
                                                "/api/genuary/cup/finalize",
                                                "POST",
                                                { action: "reopen", reason },
                                            );
                                            if (res) {
                                                setNotice("Reopened the Collector's Cup count.");
                                                await onRefresh();
                                            }
                                        },
                                    })
                                }
                                className="btn text-xs"
                            >
                                Reopen
                            </button>
                        )}
                    </div>
                </div>

                {finalPreview && !finalResult && (
                    <div className="space-y-2 rounded-lg border border-line bg-base/40 p-3 text-xs">
                        <p className="font-semibold text-fg">
                            Final preview at state level {finalPreview.stateLevel}
                        </p>
                        <p className="font-mono text-dim">
                            Winner: {finalPreview.count.standings[0]?.wallet ?? "None"} · Inputs
                            hash: {finalPreview.count.inputsHash}
                        </p>
                        <p className="font-mono text-fg">
                            Compare with: <code>node scripts/genuary-cup.mjs</code>
                        </p>
                    </div>
                )}

                {finalResult && (
                    <div className="space-y-3 rounded-lg border border-line bg-base/40 p-4 text-sm">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <div className="min-w-0">
                                <p className="label">Current winner</p>
                                <p className="mt-0.5 break-all font-mono text-xs text-fg">
                                    {activeWinner
                                        ? `${activeWinner.wallet} (Rank #${activeWinner.rank}, ${formatMutezAsTez(activeWinner.totalMutez)})`
                                        : "No eligible winner"}
                                </p>
                            </div>
                            <span
                                className={`rounded border px-2 py-0.5 text-xs font-medium ${
                                    finalResult.eligibilityConfirmedAt
                                        ? "border-ok/60 bg-ok/10 text-ok"
                                        : "border-warn/60 bg-warn/10 text-warn"
                                }`}
                            >
                                {finalResult.eligibilityConfirmedAt
                                    ? `Eligibility confirmed (${finalResult.eligibilityConfirmedAt.slice(0, 10)})`
                                    : "Awaiting eligibility confirmation"}
                            </span>
                        </div>
                        <p className="break-all font-mono text-xs text-dim">
                            Compare with: <code>node scripts/genuary-cup.mjs</code> · Inputs hash:{" "}
                            {finalResult.inputsHash}
                        </p>

                        {activeWinner && (
                            <div className="flex flex-wrap items-end gap-3 border-t border-line/60 pt-3">
                                {!finalResult.eligibilityConfirmedAt && (
                                    <div className="flex flex-wrap items-end gap-2">
                                        <div>
                                            <label htmlFor="cup-elig-note" className="label block">
                                                Confirmation note
                                            </label>
                                            <input
                                                id="cup-elig-note"
                                                type="text"
                                                value={eligNote}
                                                onChange={(e) => setEligNote(e.target.value)}
                                                placeholder="Confirmed age and residence via email"
                                                className="field mt-1 text-xs"
                                            />
                                        </div>
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() =>
                                                openConfirm({
                                                    title: "Mark eligibility confirmed?",
                                                    message: `Mark ${activeWinner.wallet} as eligibility confirmed so the 400 tez Collector's Cup payout can be prepared.`,
                                                    confirmLabel: "Mark eligibility confirmed",
                                                    run: async () => {
                                                        const res = await callApi(
                                                            "/api/genuary/cup/winner",
                                                            "POST",
                                                            {
                                                                action: "confirm-eligibility",
                                                                note: eligNote.trim(),
                                                            },
                                                        );
                                                        if (res) {
                                                            setEligNote("");
                                                            setNotice(
                                                                "Marked winner eligibility confirmed.",
                                                            );
                                                            await onRefresh();
                                                        }
                                                    },
                                                })
                                            }
                                            className="btn btn-go text-xs"
                                        >
                                            Mark eligibility confirmed
                                        </button>
                                    </div>
                                )}

                                <button
                                    type="button"
                                    disabled={busy || hasActiveCupPayout}
                                    onClick={() =>
                                        openConfirm({
                                            title: `Pass Collector's Cup from ${activeWinner.wallet}?`,
                                            message:
                                                "Records the forfeit and moves the 400 tez prize to the next eligible wallet in the frozen standings. Published on the Cup page and /genuary/cup/result.json.",
                                            confirmLabel: "Pass to next wallet",
                                            needsReason: true,
                                            reasonLabel: "Reason (required)",
                                            reasonPlaceholder:
                                                "No response to eligibility check within 14 days",
                                            run: async (reason) => {
                                                const res = await callApi(
                                                    "/api/genuary/cup/winner",
                                                    "POST",
                                                    { action: "forfeit", reason },
                                                );
                                                if (res) {
                                                    setNotice(
                                                        "Passed the Collector's Cup to the next eligible wallet.",
                                                    );
                                                    await onRefresh();
                                                }
                                            },
                                        })
                                    }
                                    className="btn text-xs"
                                >
                                    Pass to next wallet
                                </button>
                            </div>
                        )}

                        {(finalResult.forfeits?.length ?? 0) > 0 && (
                            <div className="border-t border-line/60 pt-2 text-xs text-dim">
                                <p className="font-medium text-fg">Forfeits</p>
                                <ul className="mt-1 space-y-1">
                                    {finalResult.forfeits?.map((f, idx) => (
                                        <li key={`${f.wallet}-${idx}`} className="break-all">
                                            <span className="font-mono text-fg">{f.wallet}</span>:{" "}
                                            {f.reason} ({f.forfeitedAt})
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>
                )}
            </section>

            {/* 3. Ineligible wallets */}
            <section className="card space-y-4">
                <h3 className="text-sm font-semibold text-fg">Ineligible wallets</h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
                    <input
                        type="text"
                        aria-label="Cup ineligible wallet address"
                        value={ineligAddr}
                        onChange={(e) => setIneligAddr(e.target.value)}
                        placeholder="tz1…"
                        className="field font-mono text-xs"
                    />
                    <input
                        type="text"
                        aria-label="Cup ineligible reason"
                        value={ineligReason}
                        onChange={(e) => setIneligReason(e.target.value)}
                        placeholder="Reason (required)"
                        className="field text-xs"
                    />
                    <button
                        type="button"
                        disabled={busy || !ineligAddr.trim() || !ineligReason.trim()}
                        onClick={() =>
                            openConfirm({
                                title: "Add wallet to Collector's Cup ineligible list?",
                                message: `Mark ${ineligAddr.trim()} ineligible for the Collector's Cup. Reason: ${ineligReason.trim()}`,
                                confirmLabel: "Add wallet",
                                run: async () => {
                                    const res = await callApi(
                                        "/api/genuary/cup/ineligible",
                                        "POST",
                                        {
                                            address: ineligAddr.trim(),
                                            reason: ineligReason.trim(),
                                        },
                                    );
                                    if (res) {
                                        setIneligAddr("");
                                        setIneligReason("");
                                        setNotice(
                                            "Added wallet to Collector's Cup ineligible list.",
                                        );
                                        await onRefresh();
                                    }
                                },
                            })
                        }
                        className="btn btn-go text-xs"
                    >
                        Add
                    </button>
                </div>

                <div className="space-y-2 text-xs">
                    {activeCupIneligible.map(([addr, entry]) => (
                        <div
                            key={addr}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-base/40 px-3 py-2"
                        >
                            <div className="min-w-0">
                                <span className="break-all font-mono text-fg">{addr}</span>
                                <span className="ml-2 rounded border border-line px-1.5 py-0.5 text-[11px] text-dim">
                                    Cup list
                                </span>
                                <p className="mt-0.5 text-dim">{entry.reason}</p>
                            </div>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                    openConfirm({
                                        title: `Remove ${addr} from Cup ineligible list?`,
                                        message:
                                            "Keeps historical period record and records reason in the audit log.",
                                        confirmLabel: "Remove",
                                        needsReason: true,
                                        reasonLabel: "Reason (required)",
                                        reasonPlaceholder: "Added in error",
                                        run: async (reason) => {
                                            const res = await callApi(
                                                "/api/genuary/cup/ineligible",
                                                "DELETE",
                                                { address: addr, reason },
                                            );
                                            if (res) {
                                                setNotice(
                                                    "Removed wallet from Cup ineligible list.",
                                                );
                                                await onRefresh();
                                            }
                                        },
                                    })
                                }
                                className="btn text-xs"
                            >
                                Remove
                            </button>
                        </div>
                    ))}

                    {mainIneligibleReadOnly.map((entry, idx) => (
                        <div
                            key={`${entry.address}-${entry.source}-${idx}`}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line/60 bg-base/20 px-3 py-2"
                        >
                            <div className="min-w-0">
                                <span className="break-all font-mono text-fg">{entry.address}</span>
                                <span className="ml-2 rounded border border-line px-1.5 py-0.5 text-[11px] text-dim">
                                    {entry.source === "juror" ? "Juror" : "Genuary list"}
                                </span>
                                <p className="mt-0.5 text-dim">{entry.reason}</p>
                            </div>
                            <span className="text-[11px] text-dim">Read-only</span>
                        </div>
                    ))}

                    {removedCupIneligible.length > 0 && (
                        <details className="pt-2">
                            <summary className="cursor-pointer text-dim">
                                Removed ({removedCupIneligible.length})
                            </summary>
                            <ul className="mt-2 space-y-1">
                                {removedCupIneligible.map(([addr, entry]) => (
                                    <li key={addr} className="break-all text-dim">
                                        <span className="font-mono text-fg">{addr}</span> · removed{" "}
                                        {entry.removedAt}: {entry.removedReason}
                                    </li>
                                ))}
                            </ul>
                        </details>
                    )}
                </div>
            </section>

            {/* 4. Linked wallets */}
            <section className="card space-y-4">
                <h3 className="text-sm font-semibold text-fg">Linked wallets</h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
                    <input
                        type="text"
                        aria-label="First wallet address"
                        value={linkA}
                        onChange={(e) => setLinkA(e.target.value)}
                        placeholder="Wallet A (tz1…)"
                        className="field font-mono text-xs"
                    />
                    <input
                        type="text"
                        aria-label="Second wallet address"
                        value={linkB}
                        onChange={(e) => setLinkB(e.target.value)}
                        placeholder="Wallet B (tz1…)"
                        className="field font-mono text-xs"
                    />
                    <input
                        type="text"
                        aria-label="Link reason"
                        value={linkReason}
                        onChange={(e) => setLinkReason(e.target.value)}
                        placeholder="Reason (required)"
                        className="field text-xs"
                    />
                    <button
                        type="button"
                        disabled={busy || !linkA.trim() || !linkB.trim() || !linkReason.trim()}
                        onClick={() =>
                            openConfirm({
                                title: "Link these two wallets?",
                                message: `Transactions between ${linkA.trim()} and ${linkB.trim()} will be excluded as linked wallets. Reason: ${linkReason.trim()}`,
                                confirmLabel: "Link wallets",
                                run: async () => {
                                    const res = await callApi("/api/genuary/cup/links", "POST", {
                                        walletA: linkA.trim(),
                                        walletB: linkB.trim(),
                                        reason: linkReason.trim(),
                                    });
                                    if (res) {
                                        setLinkA("");
                                        setLinkB("");
                                        setLinkReason("");
                                        setNotice("Linked wallets for the Collector's Cup.");
                                        await onRefresh();
                                    }
                                },
                            })
                        }
                        className="btn btn-go text-xs"
                    >
                        Link
                    </button>
                </div>

                <div className="space-y-2 text-xs">
                    {activeLinks.map((link) => (
                        <div
                            key={`${link.walletA}|${link.walletB}`}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-base/40 px-3 py-2"
                        >
                            <div className="min-w-0">
                                <span className="break-all font-mono text-fg">
                                    {link.walletA} ↔ {link.walletB}
                                </span>
                                <p className="mt-0.5 text-dim">{link.reason}</p>
                            </div>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                    openConfirm({
                                        title: "Unlink these two wallets?",
                                        message: `Unlink ${link.walletA} and ${link.walletB}.`,
                                        confirmLabel: "Unlink",
                                        needsReason: true,
                                        reasonLabel: "Reason (required)",
                                        reasonPlaceholder: "Confirmed distinct collectors",
                                        run: async (reason) => {
                                            const res = await callApi(
                                                "/api/genuary/cup/links",
                                                "DELETE",
                                                {
                                                    walletA: link.walletA,
                                                    walletB: link.walletB,
                                                    reason,
                                                },
                                            );
                                            if (res) {
                                                setNotice("Unlinked wallets.");
                                                await onRefresh();
                                            }
                                        },
                                    })
                                }
                                className="btn text-xs"
                            >
                                Unlink
                            </button>
                        </div>
                    ))}

                    {chainLinks.map((cl) => (
                        <div
                            key={`${cl.walletA}|${cl.walletB}-${cl.opHash}`}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line/60 bg-base/20 px-3 py-2"
                        >
                            <div className="min-w-0">
                                <span className="break-all font-mono text-fg">
                                    {cl.walletA} ↔ {cl.walletB}
                                </span>
                                <span className="ml-2 rounded border border-line px-1.5 py-0.5 text-[11px] text-dim">
                                    On chain
                                </span>
                                <p className="mt-0.5 break-all text-dim">
                                    Transfer{" "}
                                    <a
                                        href={tzktLink(cl.opHash)}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="font-mono underline"
                                    >
                                        {cl.opHash}
                                    </a>
                                </p>
                            </div>
                            <span className="text-[11px] text-dim">Read-only</span>
                        </div>
                    ))}

                    {removedLinks.length > 0 && (
                        <details className="pt-2">
                            <summary className="cursor-pointer text-dim">
                                Unlinked ({removedLinks.length})
                            </summary>
                            <ul className="mt-2 space-y-1">
                                {removedLinks.map((l) => (
                                    <li
                                        key={`${l.walletA}|${l.walletB}`}
                                        className="break-all text-dim"
                                    >
                                        <span className="font-mono text-fg">
                                            {l.walletA} ↔ {l.walletB}
                                        </span>{" "}
                                        · unlinked {l.removedAt}: {l.removedReason}
                                    </li>
                                ))}
                            </ul>
                        </details>
                    )}
                </div>
            </section>

            {/* 5. Disqualify */}
            <section className="card space-y-4">
                <h3 className="text-sm font-semibold text-fg">Disqualified wallets</h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
                    <input
                        type="text"
                        aria-label="Wallet address to disqualify"
                        value={dqAddr}
                        onChange={(e) => setDqAddr(e.target.value)}
                        placeholder="tz1…"
                        className="field font-mono text-xs"
                    />
                    <input
                        type="text"
                        aria-label="Disqualification reason"
                        value={dqReason}
                        onChange={(e) => setDqReason(e.target.value)}
                        placeholder="Reason (required)"
                        className="field text-xs"
                    />
                    <button
                        type="button"
                        disabled={busy || !dqAddr.trim() || !dqReason.trim()}
                        onClick={() =>
                            openConfirm({
                                title: "Disqualify wallet from the Collector's Cup?",
                                message: `Disqualify ${dqAddr.trim()}. Reason: ${dqReason.trim()}`,
                                confirmLabel: "Disqualify",
                                run: async () => {
                                    const res = await callApi(
                                        "/api/genuary/cup/disqualified",
                                        "POST",
                                        {
                                            address: dqAddr.trim(),
                                            reason: dqReason.trim(),
                                        },
                                    );
                                    if (res) {
                                        setDqAddr("");
                                        setDqReason("");
                                        setNotice("Disqualified wallet from the Collector's Cup.");
                                        await onRefresh();
                                    }
                                },
                            })
                        }
                        className="btn btn-go text-xs"
                    >
                        Disqualify
                    </button>
                </div>

                <div className="space-y-2 text-xs">
                    {activeDq.map((d) => (
                        <div
                            key={d.address}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-base/40 px-3 py-2"
                        >
                            <div className="min-w-0">
                                <span className="break-all font-mono text-fg">{d.address}</span>
                                <p className="mt-0.5 text-dim">{d.reason}</p>
                            </div>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                    openConfirm({
                                        title: `Reinstate ${d.address}?`,
                                        message: "Reinstates this wallet in the Collector's Cup.",
                                        confirmLabel: "Reinstate",
                                        needsReason: true,
                                        reasonLabel: "Reason (required)",
                                        reasonPlaceholder: "Reviewed and cleared",
                                        run: async (reason) => {
                                            const res = await callApi(
                                                "/api/genuary/cup/disqualified",
                                                "DELETE",
                                                { address: d.address, reason },
                                            );
                                            if (res) {
                                                setNotice("Reinstated wallet.");
                                                await onRefresh();
                                            }
                                        },
                                    })
                                }
                                className="btn text-xs"
                            >
                                Reinstate
                            </button>
                        </div>
                    ))}
                    {removedDq.length > 0 && (
                        <details className="pt-2">
                            <summary className="cursor-pointer text-dim">
                                Reinstated ({removedDq.length})
                            </summary>
                            <ul className="mt-2 space-y-1">
                                {removedDq.map((d) => (
                                    <li key={d.address} className="break-all text-dim">
                                        <span className="font-mono text-fg">{d.address}</span> ·
                                        reinstated {d.removedAt}: {d.removedReason}
                                    </li>
                                ))}
                            </ul>
                        </details>
                    )}
                </div>
            </section>

            {/* 6. Exclude a transaction */}
            <section className="card space-y-4">
                <h3 className="text-sm font-semibold text-fg">Excluded transactions</h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1.5fr_0.5fr_1fr_auto]">
                    <input
                        type="text"
                        aria-label="Operation hash to exclude"
                        value={exclOpHash}
                        onChange={(e) => setExclOpHash(e.target.value)}
                        placeholder="Operation hash (oo…)"
                        className="field font-mono text-xs"
                    />
                    <input
                        type="text"
                        aria-label="Optional batch content index"
                        value={exclIdx}
                        onChange={(e) => setExclIdx(e.target.value)}
                        placeholder="Index (opt)"
                        className="field font-mono text-xs"
                    />
                    <input
                        type="text"
                        aria-label="Exclusion reason"
                        value={exclReason}
                        onChange={(e) => setExclReason(e.target.value)}
                        placeholder="Reason (required)"
                        className="field text-xs"
                    />
                    <button
                        type="button"
                        disabled={busy || !exclOpHash.trim() || !exclReason.trim()}
                        onClick={() =>
                            openConfirm({
                                title: "Exclude transaction from the Collector's Cup?",
                                message: `Exclude ${exclOpHash.trim()}${exclIdx.trim() ? ` (content #${exclIdx.trim()})` : ""}. Reason: ${exclReason.trim()}`,
                                confirmLabel: "Exclude",
                                run: async () => {
                                    const res = await callApi("/api/genuary/cup/excluded", "POST", {
                                        opHash: exclOpHash.trim(),
                                        contentIndex: exclIdx.trim()
                                            ? Number(exclIdx.trim())
                                            : null,
                                        reason: exclReason.trim(),
                                    });
                                    if (res) {
                                        setExclOpHash("");
                                        setExclIdx("");
                                        setExclReason("");
                                        setNotice("Excluded transaction from the Collector's Cup.");
                                        await onRefresh();
                                    }
                                },
                            })
                        }
                        className="btn btn-go text-xs"
                    >
                        Exclude
                    </button>
                </div>

                <div className="space-y-2 text-xs">
                    {activeExcl.map((e) => (
                        <div
                            key={e.key}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-base/40 px-3 py-2"
                        >
                            <div className="min-w-0">
                                <a
                                    href={tzktLink(e.opHash)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="break-all font-mono text-fg underline"
                                >
                                    {e.opHash}
                                </a>
                                {e.contentIndex !== null && e.contentIndex !== undefined && (
                                    <span className="ml-2 font-mono text-dim">
                                        content #{e.contentIndex}
                                    </span>
                                )}
                                <p className="mt-0.5 text-dim">{e.reason}</p>
                            </div>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                    openConfirm({
                                        title: "Restore this transaction?",
                                        message: `Restore ${e.key} to the Collector's Cup count.`,
                                        confirmLabel: "Restore",
                                        needsReason: true,
                                        reasonLabel: "Reason (required)",
                                        reasonPlaceholder: "Verified legitimate purchase",
                                        run: async (reason) => {
                                            const res = await callApi(
                                                "/api/genuary/cup/excluded",
                                                "DELETE",
                                                { key: e.key, reason },
                                            );
                                            if (res) {
                                                setNotice("Restored transaction.");
                                                await onRefresh();
                                            }
                                        },
                                    })
                                }
                                className="btn text-xs"
                            >
                                Restore
                            </button>
                        </div>
                    ))}
                    {removedExcl.length > 0 && (
                        <details className="pt-2">
                            <summary className="cursor-pointer text-dim">
                                Restored ({removedExcl.length})
                            </summary>
                            <ul className="mt-2 space-y-1">
                                {removedExcl.map((e) => (
                                    <li key={e.key} className="break-all text-dim">
                                        <span className="font-mono text-fg">{e.key}</span> ·
                                        restored {e.removedAt}: {e.removedReason}
                                    </li>
                                ))}
                            </ul>
                        </details>
                    )}
                </div>
            </section>

            <ConfirmDialog
                open={pending !== null}
                title={pending?.title ?? ""}
                message={pending?.message ?? ""}
                confirmLabel={pending?.confirmLabel ?? "Confirm"}
                busy={busy}
                confirmDisabled={Boolean(pending?.needsReason && !dialogReason.trim())}
                onCancel={() => setPending(null)}
                onConfirm={async () => {
                    if (!pending) return;
                    const fn = pending.run;
                    const r = dialogReason.trim();
                    setPending(null);
                    await fn(r);
                }}
            >
                {pending?.needsReason && (
                    <div>
                        <label htmlFor="cup-confirm-reason" className="label block">
                            {pending.reasonLabel ?? "Reason (required)"}
                        </label>
                        <input
                            id="cup-confirm-reason"
                            type="text"
                            required
                            value={dialogReason}
                            onChange={(e) => setDialogReason(e.target.value)}
                            placeholder={pending.reasonPlaceholder ?? ""}
                            className="field mt-1"
                        />
                    </div>
                )}
            </ConfirmDialog>
        </div>
    );
}
