"use client";

import { useState } from "react";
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
    const [notice, setNotice] = useState<string | null>(null);

    async function handleExecutePayout(awardId: GenuaryAwardId) {
        setError(null);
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
            const body = (await res.json()) as { error?: string };
            if (!res.ok) {
                setError(body.error ?? `Transaction sent (${opHash}) but failed to save record.`);
                return;
            }
            setNotice(`Payout recorded for ${awardId}: ${opHash}`);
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
                <p role="alert" className="card border-bad/60 text-sm font-medium text-bad">
                    {error}
                </p>
            )}
            {notice && (
                <p role="status" className="card border-ok/60 text-sm font-medium text-ok">
                    {notice}
                </p>
            )}

            {state.awards.map((award) => {
                const paid = state.payouts?.[award.id];
                const transfers = paid ? paid.transfers : (state.plannedPayouts?.[award.id] ?? []);
                const totalTez = transfers.reduce((s, t) => s + t.amountMutez, 0) / 1_000_000;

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
                            {paid ? (
                                <a
                                    href={tzktLink(paid.opHash)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="rounded border border-ok/60 bg-ok/10 px-2.5 py-1 font-mono text-xs font-semibold text-ok underline"
                                >
                                    Paid · {paid.opHash.slice(0, 12)}…
                                </a>
                            ) : (
                                <button
                                    type="button"
                                    disabled={busy || transfers.length === 0}
                                    onClick={() => setConfirmAward(award.id)}
                                    className="btn btn-go"
                                >
                                    Review and sign
                                </button>
                            )}
                        </div>

                        {transfers.length === 0 ? (
                            <p className="text-sm text-dim">
                                No transfers ready yet (close daily draws or publish pick first).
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
