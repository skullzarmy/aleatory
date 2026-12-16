"use client";

import { useCallback, useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useWallet } from "@/context/WalletContext";
import { NETWORK, tzktLink } from "@/lib/config";
import type { PayoutTransfer } from "@/lib/genuary-draw-core.mjs";
import type { GenuaryPayoutKey } from "@/lib/genuary-store";
import type { GenuaryConsoleState } from "./types";

function minutesRemaining(expiresAt?: string): number {
    if (!expiresAt) return 0;
    const ms = Date.parse(expiresAt) - Date.now();
    return Math.max(0, Math.ceil(ms / 60_000));
}

function downloadJsonFile(filename: string, data: unknown) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

export function PayoutsScreen({
    state,
    onRefresh,
}: {
    state: GenuaryConsoleState;
    onRefresh: () => Promise<void>;
}) {
    const { sendBatchTransfers, address, connect } = useWallet();
    const [confirmAward, setConfirmAward] = useState<GenuaryPayoutKey | null>(null);
    const [replaceAward, setReplaceAward] = useState<GenuaryPayoutKey | null>(null);
    const [cancelAward, setCancelAward] = useState<GenuaryPayoutKey | null>(null);
    const [cancelReason, setCancelReason] = useState("");
    const [resolveAward, setResolveAward] = useState<GenuaryPayoutKey | null>(null);
    const [resolveOutcome, setResolveOutcome] = useState<"paid" | "clear">("paid");
    const [resolveReason, setResolveReason] = useState("");
    const [opHashByAward, setOpHashByAward] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [errorDetails, setErrorDetails] = useState<string[]>([]);
    const [notice, setNotice] = useState<string | null>(null);

    const payoutWalletError = state.payoutWalletError ?? null;
    const configuredPayoutWallet = payoutWalletError
        ? ""
        : state.payoutWallet || state.session.address;
    const canDirectSign = Boolean(
        !payoutWalletError &&
            configuredPayoutWallet &&
            state.session.address === configuredPayoutWallet,
    );

    const cupPayoutWalletError = state.cupPayoutWalletError ?? null;
    const configuredCupPayoutWallet = cupPayoutWalletError
        ? ""
        : state.cupPayoutWallet || state.session.address;
    const canDirectSignCup = Boolean(
        !cupPayoutWalletError &&
            configuredCupPayoutWallet &&
            state.session.address === configuredCupPayoutWallet,
    );

    const checkConfirming = useCallback(
        async (awardId: GenuaryPayoutKey) => {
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
                    setNotice(`Paid: ${body.payout.opHash ?? ""}`);
                    await onRefresh();
                }
            } catch {
                // Retry on next poll.
            }
        },
        [onRefresh],
    );

    const confirmingAwards: GenuaryPayoutKey[] = [
        ...state.awards
            .filter((a) => state.payouts?.[a.id]?.status === "confirming")
            .map((a) => a.id),
        ...(state.payouts?.cup?.status === "confirming" ? (["cup"] as const) : []),
    ];

    useEffect(() => {
        if (confirmingAwards.length === 0) return;
        const timer = setInterval(() => {
            for (const id of confirmingAwards) {
                void checkConfirming(id);
            }
        }, 4_000);
        return () => clearInterval(timer);
    }, [confirmingAwards.join(","), checkConfirming]);

    async function handlePrepareExport(awardId: GenuaryPayoutKey, replace = false) {
        setError(null);
        setErrorDetails([]);
        setNotice(null);
        setBusy(true);
        try {
            const prepRes = await fetch("/api/genuary/payouts/prepare", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ award: awardId, ...(replace ? { replace: true } : {}) }),
            });
            const prepBody = (await prepRes.json()) as {
                error?: string;
                foundOnChain?: boolean;
                payout?: { opHash?: string; status?: string };
                exportBatch?: unknown;
            };
            if (!prepRes.ok) {
                setError(prepBody.error ?? "Could not prepare payout batch.");
                await onRefresh();
                return;
            }
            if (prepBody.foundOnChain) {
                setNotice(
                    `Found matching payout already on chain (${prepBody.payout?.opHash ?? ""}) and recorded it as ${prepBody.payout?.status ?? "confirming"}.`,
                );
                await onRefresh();
                return;
            }
            if (!prepBody.exportBatch) {
                setError("Could not prepare payout batch.");
                await onRefresh();
                return;
            }
            const walletLabel =
                awardId === "cup" ? configuredCupPayoutWallet : configuredPayoutWallet;
            downloadJsonFile(`genuary27-${awardId}-payout.json`, prepBody.exportBatch);
            setNotice(
                `Prepared and exported ${awardId} batch for ${walletLabel}. Sign from that wallet and paste the operation hash below to confirm.`,
            );
            await onRefresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not prepare payout batch.");
        } finally {
            setBusy(false);
            setReplaceAward(null);
        }
    }

    async function handleCancelBatch(awardId: GenuaryPayoutKey) {
        setError(null);
        setErrorDetails([]);
        setNotice(null);
        setBusy(true);
        try {
            const res = await fetch("/api/genuary/payouts/cancel", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ award: awardId, reason: cancelReason.trim() }),
            });
            const body = (await res.json()) as {
                error?: string;
                foundOnChain?: boolean;
                payout?: { opHash?: string; status?: string };
            };
            if (!res.ok) {
                setError(body.error ?? "Could not cancel payout batch.");
                return;
            }
            setCancelReason("");
            if (body.foundOnChain) {
                setNotice(
                    `Found matching payout already on chain (${body.payout?.opHash ?? ""}) and recorded it as ${body.payout?.status ?? "confirming"}.`,
                );
            } else {
                setNotice(
                    `Cancelled open payout batch for ${awardId} and preserved it in history.`,
                );
            }
            await onRefresh();
        } finally {
            setBusy(false);
            setCancelAward(null);
        }
    }

    async function handleConfirmOpHash(awardId: GenuaryPayoutKey) {
        const opHash = (opHashByAward[awardId] ?? "").trim();
        if (!opHash) {
            setError("Enter the operation hash signed by the payout wallet.");
            return;
        }
        setError(null);
        setErrorDetails([]);
        setNotice(null);
        setBusy(true);
        try {
            const res = await fetch("/api/genuary/payouts", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ award: awardId, opHash }),
            });
            const body = (await res.json()) as {
                error?: string;
                details?: string[];
                payout?: { status?: string };
            };
            if (!res.ok) {
                setError(body.error ?? `Verification failed for ${opHash}.`);
                setErrorDetails(Array.isArray(body.details) ? body.details : []);
                await onRefresh();
                return;
            }
            setOpHashByAward((prev) => ({ ...prev, [awardId]: "" }));
            setNotice(
                body.payout?.status === "paid"
                    ? `Paid for ${awardId}: ${opHash}`
                    : `Confirming on chain: ${opHash}`,
            );
            await onRefresh();
        } finally {
            setBusy(false);
        }
    }

    async function handleExecutePayout(awardId: GenuaryPayoutKey) {
        setError(null);
        setErrorDetails([]);
        setNotice(null);
        setBusy(true);
        try {
            // 1. Server locks the batch as "awaiting-signature" and returns the exact list to sign.
            const prepRes = await fetch("/api/genuary/payouts/prepare", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ award: awardId }),
            });
            const prepBody = (await prepRes.json()) as {
                error?: string;
                transfers?: PayoutTransfer[];
            };
            if (!prepRes.ok || !Array.isArray(prepBody.transfers)) {
                setError(prepBody.error ?? "Could not prepare payout batch.");
                await onRefresh();
                return;
            }
            const lockedTransfers = prepBody.transfers;

            // 2. Sign the exact server-returned transfer list.
            if (!address) {
                await connect();
            }
            const opHash = await sendBatchTransfers(
                lockedTransfers.map((t) => ({ to: t.recipient, amountMutez: t.amountMutez })),
            );

            // 3. Record the opHash against the awaiting-signature record.
            const res = await fetch("/api/genuary/payouts", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ award: awardId, opHash }),
            });
            const body = (await res.json()) as {
                error?: string;
                details?: string[];
                payout?: { status?: string };
            };
            if (!res.ok) {
                setError(body.error ?? `Transaction sent (${opHash}) but verification failed.`);
                setErrorDetails(Array.isArray(body.details) ? body.details : []);
                await onRefresh();
                return;
            }
            if (body.payout?.status === "paid") {
                setNotice(`Paid for ${awardId}: ${opHash}`);
            } else {
                setNotice(`Confirming on chain: ${opHash}`);
            }
            await onRefresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Payout batch failed.");
            await onRefresh();
        } finally {
            setBusy(false);
            setConfirmAward(null);
        }
    }

    async function handleResolve(awardId: GenuaryPayoutKey) {
        setError(null);
        setErrorDetails([]);
        setNotice(null);
        if (!resolveReason.trim()) {
            setError("A reason is required to resolve a payout.");
            return;
        }
        setBusy(true);
        try {
            const res = await fetch("/api/genuary/payouts/resolve", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    award: awardId,
                    outcome: resolveOutcome,
                    reason: resolveReason.trim(),
                }),
            });
            const body = (await res.json()) as { error?: string };
            if (!res.ok) {
                setError(body.error ?? "Could not resolve payout.");
                return;
            }
            setResolveReason("");
            setNotice(
                resolveOutcome === "paid"
                    ? `Marked ${awardId} payout as Paid.`
                    : `Cleared ${awardId} payout record.`,
            );
            await onRefresh();
        } finally {
            setBusy(false);
            setResolveAward(null);
        }
    }

    function labelForKey(key: GenuaryPayoutKey | null): string {
        if (!key) return "";
        if (key === "cup") return "Collector's Cup (FAFOlab)";
        return state.awards.find((a) => a.id === key)?.label ?? key;
    }

    const activeTransfers = confirmAward ? (state.plannedPayouts?.[confirmAward] ?? []) : [];
    const activeTotalTez = activeTransfers.reduce((s, t) => s + t.amountMutez, 0) / 1_000_000;

    function renderPayoutCard(opts: {
        keyId: GenuaryPayoutKey;
        label: string;
        readiness: { readonly ready: boolean; readonly message: string | null } | undefined;
        walletAddress: string;
        walletError: string | null;
        directSign: boolean;
    }) {
        const { keyId, label, readiness, walletAddress, walletError, directSign } = opts;
        const record = state.payouts?.[keyId];
        const isPaid = record?.status === "paid";
        const isConfirming = record?.status === "confirming";
        const isNeedsReview = record?.status === "needs-review";
        const isCancelled = record?.status === "cancelled";
        const isAwaiting = record?.status === "awaiting-signature";
        const isExternalOpen = isAwaiting && Boolean(record?.externalSigning || !record?.expiresAt);
        const minsLeft = isAwaiting && !isExternalOpen ? minutesRemaining(record?.expiresAt) : 0;
        const awaitingExpired = isAwaiting && !isExternalOpen && minsLeft <= 0;
        const transfers =
            record && !isCancelled ? record.transfers : (state.plannedPayouts?.[keyId] ?? []);
        const totalTez = transfers.reduce((s, t) => s + t.amountMutez, 0) / 1_000_000;
        const canPrepare =
            !walletError &&
            (!record || isCancelled || awaitingExpired) &&
            Boolean(readiness?.ready) &&
            transfers.length > 0;
        const cancelledHistory = record?.history ?? [];

        return (
            <section key={keyId} className="card space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h3 className="text-base font-semibold text-fg">{label}</h3>
                        <p className="text-xs text-dim">
                            Total: {totalTez.toFixed(6).replace(/\.?0+$/, "")} tez (
                            {transfers.length} transfer{transfers.length === 1 ? "" : "s"})
                        </p>
                    </div>
                    {isPaid && record ? (
                        record.opHash ? (
                            <a
                                href={tzktLink(record.opHash)}
                                target="_blank"
                                rel="noreferrer"
                                className="rounded border border-ok/60 bg-ok/10 px-2.5 py-1 font-mono text-xs font-semibold text-ok underline"
                            >
                                Paid · {record.opHash.slice(0, 12)}…
                            </a>
                        ) : (
                            <span className="rounded border border-ok/60 bg-ok/10 px-2.5 py-1 text-xs font-semibold text-ok">
                                Paid
                            </span>
                        )
                    ) : isConfirming && record ? (
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded border border-warn/60 bg-warn/10 px-2.5 py-1 text-xs font-semibold text-warn">
                                Confirming on chain
                            </span>
                            {record.opHash && (
                                <a
                                    href={tzktLink(record.opHash)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="font-mono text-xs text-dim underline hover:text-fg"
                                >
                                    {record.opHash.slice(0, 12)}…
                                </a>
                            )}
                            <button
                                type="button"
                                onClick={() => void checkConfirming(keyId)}
                                className="btn text-xs"
                            >
                                Check now
                            </button>
                        </div>
                    ) : isNeedsReview && record ? (
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                                setResolveOutcome("paid");
                                setResolveReason("");
                                setResolveAward(keyId);
                            }}
                            className="btn btn-go text-xs"
                        >
                            Mark resolved
                        </button>
                    ) : isAwaiting && !awaitingExpired ? (
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded border border-warn/60 bg-warn/10 px-2.5 py-1 text-xs font-semibold text-warn">
                                {isExternalOpen
                                    ? "Exported for signing (no expiry)"
                                    : `Awaiting signature (expires in ${minsLeft} min)`}
                            </span>
                            <button
                                type="button"
                                onClick={() =>
                                    downloadJsonFile(`genuary27-${keyId}-payout.json`, {
                                        award: keyId,
                                        network: NETWORK,
                                        payoutWallet: record?.payoutWallet || walletAddress,
                                        preparedAt: record?.preparedAt,
                                        expiresAt: record?.expiresAt ?? null,
                                        totalMutez: transfers.reduce(
                                            (s, t) => s + t.amountMutez,
                                            0,
                                        ),
                                        totalTez,
                                        transfers,
                                    })
                                }
                                className="btn text-xs"
                            >
                                Download batch JSON
                            </button>
                            {isExternalOpen && !walletError && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setReplaceAward(keyId)}
                                    className="btn text-xs"
                                >
                                    Prepare new batch
                                </button>
                            )}
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                    setCancelReason("");
                                    setCancelAward(keyId);
                                }}
                                className="btn text-xs"
                            >
                                Cancel batch
                            </button>
                        </div>
                    ) : canPrepare ? (
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handlePrepareExport(keyId)}
                                className={directSign ? "btn text-xs" : "btn btn-go"}
                            >
                                Prepare and export batch
                            </button>
                            {directSign && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setConfirmAward(keyId)}
                                    className="btn btn-go"
                                >
                                    Review and sign
                                </button>
                            )}
                        </div>
                    ) : null}
                </div>

                {isAwaiting && !awaitingExpired && (
                    <div className="flex flex-col gap-2 rounded-lg border border-line/70 bg-base/60 p-3 sm:flex-row sm:items-end">
                        <div className="flex-1">
                            <label htmlFor={`op-hash-${keyId}`} className="label block">
                                Confirm signed operation hash (from{" "}
                                <span className="font-mono normal-case">
                                    {record?.payoutWallet || walletAddress}
                                </span>
                                )
                            </label>
                            <input
                                id={`op-hash-${keyId}`}
                                type="text"
                                value={opHashByAward[keyId] ?? ""}
                                onChange={(e) =>
                                    setOpHashByAward((prev) => ({
                                        ...prev,
                                        [keyId]: e.target.value,
                                    }))
                                }
                                placeholder="oo…"
                                className="field mt-1 font-mono text-xs"
                            />
                        </div>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleConfirmOpHash(keyId)}
                            className="btn btn-go text-xs"
                        >
                            Confirm on chain
                        </button>
                    </div>
                )}

                {isNeedsReview && record && (
                    <div
                        role="alert"
                        className="rounded-lg border border-bad/60 bg-bad/10 p-3 text-xs text-bad"
                    >
                        <p className="font-semibold">
                            Needs review:{" "}
                            {(record.mismatchDetails ?? ["Operation mismatch"]).join(" ")}
                        </p>
                        {record.opHash && (
                            <p className="mt-1 font-mono">
                                Op:{" "}
                                <a
                                    href={tzktLink(record.opHash)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="underline"
                                >
                                    {record.opHash}
                                </a>
                            </p>
                        )}
                    </div>
                )}

                {(!record || isCancelled) && readiness && !readiness.ready ? (
                    <p className="text-sm text-dim">{readiness.message}</p>
                ) : transfers.length === 0 ? (
                    <p className="text-sm text-dim">No transfers queued for {label}.</p>
                ) : (
                    <div
                        className="overflow-x-auto"
                        tabIndex={0}
                        role="region"
                        aria-label={`${label} payout transfers`}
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

                {cancelledHistory.length > 0 && (
                    <details className="rounded-lg border border-line/60 bg-base/40 p-3 text-xs">
                        <summary className="cursor-pointer font-medium text-dim hover:text-fg">
                            Cancelled exported batches ({cancelledHistory.length})
                        </summary>
                        <ul className="mt-2 space-y-2">
                            {cancelledHistory.map((h, i) => {
                                const histTez =
                                    h.transfers.reduce((s, t) => s + t.amountMutez, 0) / 1_000_000;
                                return (
                                    <li
                                        key={`${h.cancelledAt}-${i}`}
                                        className="border-t border-line/40 pt-2 text-dim"
                                    >
                                        <p className="font-mono text-fg">
                                            {histTez.toFixed(6).replace(/\.?0+$/, "")} tez (
                                            {h.transfers.length} transfer
                                            {h.transfers.length === 1 ? "" : "s"}) · wallet{" "}
                                            {h.payoutWallet || "n/a"}
                                        </p>
                                        <p className="mt-0.5">
                                            Exported {h.preparedAt || "n/a"} · Cancelled{" "}
                                            {h.cancelledAt}: {h.cancelledReason}
                                        </p>
                                    </li>
                                );
                            })}
                        </ul>
                    </details>
                )}
            </section>
        );
    }

    return (
        <div className="space-y-8">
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

            <div className="space-y-4">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-dim">
                    Art on Tezos prize pool
                </h2>
                {payoutWalletError ? (
                    <div
                        role="alert"
                        className="card space-y-1 border-bad/60 bg-bad/10 text-sm text-bad"
                    >
                        <p className="font-semibold">Payout wallet configuration error</p>
                        <p>{payoutWalletError}</p>
                    </div>
                ) : (
                    <section className="card space-y-2 text-sm">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <div>
                                <p className="label">Configured Genuary payout wallet</p>
                                <p className="mt-0.5 font-mono text-xs text-fg">
                                    {configuredPayoutWallet}
                                </p>
                            </div>
                            <span className="rounded border border-line px-2 py-0.5 text-xs text-dim">
                                {canDirectSign
                                    ? "Matches signed-in admin (one-step sign or export)"
                                    : "External payout wallet (export batch and confirm by hash)"}
                            </span>
                        </div>
                        {(state.pendingGrandCarryoverTez ?? 0) > 0 && (
                            <p className="text-xs text-warn">
                                Kept Day 31 rollover ({state.pendingGrandCarryoverTez} tez from
                                declined grand prize) will carry into the next payout recorded by
                                the console.
                            </p>
                        )}
                    </section>
                )}

                {state.awards.map((award) =>
                    renderPayoutCard({
                        keyId: award.id,
                        label: award.label,
                        readiness: state.payoutReadiness?.[award.id],
                        walletAddress: configuredPayoutWallet,
                        walletError: payoutWalletError,
                        directSign: canDirectSign,
                    }),
                )}
            </div>

            <div className="space-y-4 border-t border-line pt-6">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-dim">
                    Collector&apos;s Cup (FAFOlab)
                </h2>
                {cupPayoutWalletError ? (
                    <div
                        role="alert"
                        className="card space-y-1 border-bad/60 bg-bad/10 text-sm text-bad"
                    >
                        <p className="font-semibold">Cup payout wallet configuration error</p>
                        <p>{cupPayoutWalletError}</p>
                    </div>
                ) : (
                    <section className="card space-y-2 text-sm">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <div>
                                <p className="label">
                                    Configured Collector&apos;s Cup payout wallet (Aleatory)
                                </p>
                                <p className="mt-0.5 font-mono text-xs text-fg">
                                    {configuredCupPayoutWallet}
                                </p>
                            </div>
                            <span className="rounded border border-line px-2 py-0.5 text-xs text-dim">
                                {canDirectSignCup
                                    ? "Matches signed-in admin (one-step sign or export)"
                                    : "External Cup payout wallet (export batch and confirm by hash)"}
                            </span>
                        </div>
                    </section>
                )}

                {renderPayoutCard({
                    keyId: "cup",
                    label: "Collector's Cup (FAFOlab)",
                    readiness: state.cup?.payoutReadiness,
                    walletAddress: configuredCupPayoutWallet,
                    walletError: cupPayoutWalletError,
                    directSign: canDirectSignCup,
                })}
            </div>

            <ConfirmDialog
                open={confirmAward !== null}
                title={`Prepare and sign ${labelForKey(confirmAward)} payout?`}
                message={`Lock ${activeTransfers.length} transfer(s) totaling ${activeTotalTez.toFixed(6).replace(/\.?0+$/, "")} tez on the server and sign one batch transaction from your connected wallet?`}
                confirmLabel="Review and sign"
                busy={busy}
                onCancel={() => setConfirmAward(null)}
                onConfirm={() => {
                    if (confirmAward) return handleExecutePayout(confirmAward);
                }}
            />

            <ConfirmDialog
                open={replaceAward !== null}
                title={`Prepare a fresh ${labelForKey(replaceAward)} batch?`}
                message="Only replace this exported batch if the previous export has not been signed or broadcast. Replacing it discards the previous lock."
                confirmLabel="Prepare new batch"
                busy={busy}
                onCancel={() => setReplaceAward(null)}
                onConfirm={() => {
                    if (replaceAward) return handlePrepareExport(replaceAward, true);
                }}
            />

            <ConfirmDialog
                open={cancelAward !== null}
                title={`Cancel open ${labelForKey(cancelAward)} batch?`}
                message="Cancel this awaiting-signature batch only if it has not been signed or broadcast. This is recorded in the audit log."
                confirmLabel="Cancel batch"
                busy={busy}
                onCancel={() => setCancelAward(null)}
                onConfirm={() => {
                    if (cancelAward) return handleCancelBatch(cancelAward);
                }}
            >
                <div>
                    <label htmlFor="cancel-payout-reason" className="label block">
                        Reason (optional)
                    </label>
                    <input
                        id="cancel-payout-reason"
                        type="text"
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        placeholder="Rebuilding batch after forfeit update"
                        className="field mt-1"
                    />
                </div>
            </ConfirmDialog>

            <ConfirmDialog
                open={resolveAward !== null}
                title={`Mark ${labelForKey(resolveAward)} payout resolved?`}
                message="Choose how to resolve this flagged payout and record a reason in the audit log."
                confirmLabel="Mark resolved"
                busy={busy}
                confirmDisabled={!resolveReason.trim()}
                onCancel={() => setResolveAward(null)}
                onConfirm={() => {
                    if (resolveAward) return handleResolve(resolveAward);
                }}
            >
                <div className="space-y-3">
                    <fieldset className="space-y-2">
                        <legend className="label">Resolution</legend>
                        <label className="flex items-center gap-2 text-sm text-fg">
                            <input
                                type="radio"
                                name="resolve-outcome"
                                value="paid"
                                checked={resolveOutcome === "paid"}
                                onChange={() => setResolveOutcome("paid")}
                            />
                            Mark as Paid (transfer went out or was fixed by hand)
                        </label>
                        <label className="flex items-center gap-2 text-sm text-fg">
                            <input
                                type="radio"
                                name="resolve-outcome"
                                value="clear"
                                checked={resolveOutcome === "clear"}
                                onChange={() => setResolveOutcome("clear")}
                            />
                            Clear record (nothing was sent; allow a fresh payout)
                        </label>
                    </fieldset>
                    <div>
                        <label htmlFor="resolve-reason" className="label block">
                            Reason (required)
                        </label>
                        <input
                            id="resolve-reason"
                            type="text"
                            required
                            value={resolveReason}
                            onChange={(e) => setResolveReason(e.target.value)}
                            placeholder="Verified manual top-up opHash…"
                            className="field mt-1"
                        />
                    </div>
                </div>
            </ConfirmDialog>
        </div>
    );
}
