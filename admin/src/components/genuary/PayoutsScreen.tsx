"use client";

import { useCallback, useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useWallet } from "@/context/WalletContext";
import { tzktLink } from "@/lib/config";
import type { GenuaryAwardId } from "@/lib/genuary-store";
import type { GenuaryConsoleState } from "./types";

export function PayoutsScreen({
    state,
    onRefresh,
}: {
    state: GenuaryConsoleState;
    onRefresh: () => Promise<void>;
}) {
    const { sendBatchTransfers, address, connect } = useWallet();
    const [confirmAward, setConfirmAward] = useState<GenuaryAwardId | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [errorDetails, setErrorDetails] = useState<string[]>([]);
    const [notice, setNotice] = useState<string | null>(null);

    const checkConfirming = useCallback(
        async (awardId: GenuaryAwardId) => {
            try {
                const res = await fetch("/api/genuary/payouts", {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ award: awardId }),
                });
                const body = (await res.json()) as {
                    error?: string;
                    details?: string[];
                    payout?: { status?: string; opHash?: string };
                };
                if (!res.ok) {
                    setError(body.error ?? "Payout verification failed.");
                    setErrorDetails(Array.isArray(body.details) ? body.details : []);
                    await onRefresh();
                    return;
                }
                if (body.payout?.status === "paid") {
                    setNotice(`Payout confirmed on chain: ${body.payout.opHash ?? ""}`);
                    await onRefresh();
                }
            } catch {
                // Retry on next poll.
            }
        },
        [onRefresh],
    );

    const confirmingAwards = state.awards
        .filter((a) => state.payouts?.[a.id]?.status === "confirming")
        .map((a) => a.id);

    useEffect(() => {
        if (confirmingAwards.length === 0) return;
        const timer = setInterval(() => {
            for (const id of confirmingAwards) {
                void checkConfirming(id);
            }
        }, 4_000);
        return () => clearInterval(timer);
    }, [confirmingAwards.join(","), checkConfirming]);

    async function handleExecutePayout(awardId: GenuaryAwardId) {
        setError(null);
        setErrorDetails([]);
        setNotice(null);
        const transfers = state.plannedPayouts?.[awardId] ?? [];
        if (transfers.length === 0) {
            setError("No transfers queued for this award.");
            setConfirmAward(null);
            return;
        }
        setBusy(true);
        try {
            if (!address) {
                await connect();
            }
            const opHash = await sendBatchTransfers(
                transfers.map((t) => ({ to: t.recipient, amountMutez: t.amountMutez })),
            );
            const res = await fetch("/api/genuary/payouts", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ award: awardId, transfers, opHash }),
            });
            const body = (await res.json()) as {
                error?: string;
                details?: string[];
                payout?: { status?: string };
            };
            if (!res.ok) {
                setError(body.error ?? `Transaction sent (${opHash}) but failed to save record.`);
                setErrorDetails(Array.isArray(body.details) ? body.details : []);
                return;
            }
            if (body.payout?.status === "paid") {
                setNotice(`Payout confirmed on chain for ${awardId}: ${opHash}`);
            } else {
                setNotice(`Payout submitted (${opHash}). Waiting for chain confirmation…`);
            }
            await onRefresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Payout batch failed.");
        } finally {
            setBusy(false);
            setConfirmAward(null);
        }
    }

    const activeAward = state.awards.find((a) => a.id === confirmAward);
    const activeTransfers = confirmAward ? (state.plannedPayouts?.[confirmAward] ?? []) : [];
    const activeTotalTez = activeTransfers.reduce((s, t) => s + t.amountMutez, 0) / 1_000_000;

    return (
        <div className="space-y-6">
            {error && (
                <div role="alert" className="card space-y-2 border-bad/60 text-sm text-bad">
                    <p className="font-medium">{error}</p>
                    {errorDetails.length > 0 && (
                        <ul className="list-disc pl-5 text-xs">
                            {errorDetails.map((d, i) => (
                                <li key={i}>{d}</li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
            {notice && (
                <p role="status" className="card border-ok/60 text-sm font-medium text-ok">
                    {notice}
                </p>
            )}

            {state.awards.map((award) => {
                const paid = state.payouts?.[award.id];
                const readiness = state.payoutReadiness?.[award.id];
                const transfers = paid ? paid.transfers : (state.plannedPayouts?.[award.id] ?? []);
                const totalTez = transfers.reduce((s, t) => s + t.amountMutez, 0) / 1_000_000;
                const isConfirming = paid?.status === "confirming";
                const isPaid = paid?.status === "paid";

                return (
                    <section key={award.id} className="card space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <h2 className="text-base font-semibold text-fg">{award.label}</h2>
                                <p className="text-xs text-dim">
                                    Total: {totalTez.toFixed(6).replace(/\.?0+$/, "")} tez (
                                    {transfers.length} transfer{transfers.length === 1 ? "" : "s"})
                                </p>
                            </div>
                            {isPaid && paid ? (
                                <a
                                    href={tzktLink(paid.opHash)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="rounded border border-ok/60 bg-ok/10 px-2.5 py-1 font-mono text-xs font-semibold text-ok underline"
                                >
                                    Paid · {paid.opHash.slice(0, 12)}…
                                </a>
                            ) : isConfirming && paid ? (
                                <div className="flex items-center gap-2">
                                    <a
                                        href={tzktLink(paid.opHash)}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="rounded border border-warn/60 bg-warn/10 px-2.5 py-1 font-mono text-xs font-semibold text-warn underline"
                                    >
                                        Confirming · {paid.opHash.slice(0, 12)}…
                                    </a>
                                    <button
                                        type="button"
                                        onClick={() => void checkConfirming(award.id)}
                                        className="btn text-xs"
                                    >
                                        Check now
                                    </button>
                                </div>
                            ) : readiness?.ready && transfers.length > 0 ? (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setConfirmAward(award.id)}
                                    className="btn btn-go"
                                >
                                    Review and sign
                                </button>
                            ) : null}
                        </div>

                        {!paid && readiness && !readiness.ready ? (
                            <p className="text-sm text-dim">{readiness.message}</p>
                        ) : transfers.length === 0 ? (
                            <p className="text-sm text-dim">
                                No transfers queued for {award.label}.
                            </p>
                        ) : (
                            <div
                                className="overflow-x-auto"
                                tabIndex={0}
                                role="region"
                                aria-label={`${award.label} payout transfers`}
                            >
                                <table className="w-full text-left text-sm">
                                    <thead>
                                        <tr className="border-b border-line text-xs uppercase text-dim">
                                            <th className="py-2 pr-3">Recipient</th>
                                            <th className="py-2 pr-3">Amount (tez)</th>
                                            <th className="py-2">Reason</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-line/60">
                                        {transfers.map((t, idx) => (
                                            <tr key={`${t.recipient}-${idx}`}>
                                                <td className="py-2 pr-3 font-mono text-xs text-fg">
                                                    {t.recipient}
                                                </td>
                                                <td className="py-2 pr-3 font-mono text-fg">
                                                    {(t.amountMutez / 1_000_000)
                                                        .toFixed(6)
                                                        .replace(/\.?0+$/, "")}{" "}
                                                    tez
                                                </td>
                                                <td className="py-2 text-dim">{t.reason}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </section>
                );
            })}

            <ConfirmDialog
                open={confirmAward !== null}
                title={`Sign ${activeAward?.label ?? ""} payout batch?`}
                message={`Send ${activeTransfers.length} transfer(s) totaling ${activeTotalTez.toFixed(6).replace(/\.?0+$/, "")} tez in one batch transaction from your connected wallet?`}
                confirmLabel="Review and sign"
                busy={busy}
                onCancel={() => setConfirmAward(null)}
                onConfirm={() => {
                    if (confirmAward) return handleExecutePayout(confirmAward);
                }}
            />
        </div>
    );
}
