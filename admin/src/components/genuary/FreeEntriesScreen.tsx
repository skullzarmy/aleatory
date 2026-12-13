"use client";

import { useState, type FormEvent } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import type { GenuaryAwardId } from "@/lib/genuary-store";
import type { GenuaryConsoleState } from "./types";

function awardForDay(day: number): GenuaryAwardId {
    if (day <= 7) return "week-1";
    if (day <= 14) return "week-2";
    if (day <= 21) return "week-3";
    return "week-4";
}

export function FreeEntriesScreen({
    state,
    onRefresh,
}: {
    state: GenuaryConsoleState;
    onRefresh: () => Promise<void>;
}) {
    const defaultDay = state.todayDay ?? 1;
    const [address, setAddress] = useState("");
    const [day, setDay] = useState(defaultDay);
    const [workUrl, setWorkUrl] = useState("");
    const [receivedAt, setReceivedAt] = useState(() => state.nowIso.slice(0, 16));
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [closeConfirmDay, setCloseConfirmDay] = useState<number | null>(null);
    const [reopenConfirmDay, setReopenConfirmDay] = useState<number | null>(null);
    const [reopenReason, setReopenReason] = useState("");

    const nowMs = Date.parse(state.nowIso);
    const freeByDay = state.freeEntries ?? {};
    const resultsByDay = state.results ?? {};
    const payoutsByAward = state.payouts ?? {};

    async function handleAdd(e: FormEvent) {
        e.preventDefault();
        setError(null);
        setNotice(null);
        setBusy(true);
        try {
            const iso = receivedAt.endsWith("Z") ? receivedAt : `${receivedAt}:00Z`;
            const res = await fetch("/api/genuary/free-entries", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ address, day, workUrl, receivedAt: iso }),
            });
            const body = (await res.json()) as { error?: string };
            if (!res.ok) {
                setError(body.error ?? "Could not add free entry.");
                return;
            }
            setAddress("");
            setWorkUrl("");
            setNotice(`Added free entry for Day ${day}.`);
            await onRefresh();
        } catch {
            setError("Request failed.");
        } finally {
            setBusy(false);
        }
    }

    async function handleRemove(targetDay: number, targetAddress: string) {
        setError(null);
        setNotice(null);
        setBusy(true);
        try {
            const res = await fetch("/api/genuary/free-entries", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ day: targetDay, address: targetAddress }),
            });
            const body = (await res.json()) as { error?: string };
            if (!res.ok) {
                setError(body.error ?? "Could not remove entry.");
                return;
            }
            setNotice(`Removed free entry from Day ${targetDay}.`);
            await onRefresh();
        } finally {
            setBusy(false);
        }
    }

    async function handleCloseDay(targetDay: number) {
        setError(null);
        setNotice(null);
        setBusy(true);
        try {
            const res = await fetch("/api/genuary/close-day", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ day: targetDay }),
            });
            const body = (await res.json()) as { error?: string };
            if (!res.ok) {
                setError(body.error ?? `Could not close Day ${targetDay}.`);
                return;
            }
            setNotice(`Day ${targetDay} closed and draw result published.`);
            await onRefresh();
        } finally {
            setBusy(false);
            setCloseConfirmDay(null);
        }
    }

    async function handleReopenDay(targetDay: number) {
        setError(null);
        setNotice(null);
        if (!reopenReason.trim()) {
            setError("A reason is required to reopen a day.");
            return;
        }
        setBusy(true);
        try {
            const res = await fetch("/api/genuary/reopen-day", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ day: targetDay, reason: reopenReason.trim() }),
            });
            const body = (await res.json()) as { error?: string };
            if (!res.ok) {
                setError(body.error ?? `Could not reopen Day ${targetDay}.`);
                return;
            }
            setReopenReason("");
            setNotice(`Day ${targetDay} reopened.`);
            await onRefresh();
        } finally {
            setBusy(false);
            setReopenConfirmDay(null);
        }
    }

    const activeDayData = freeByDay[day] ?? { entries: [] };
    const windowStartMs = Date.parse(state.windowStartIso || "2027-01-01T00:00:00.000Z");
    const cutoffMs = windowStartMs + day * 86_400_000;
    const cutoffReached = nowMs >= cutoffMs;
    const isClosed = Boolean(activeDayData.closedAt || resultsByDay[day]);
    const dayAwardId = awardForDay(day);
    const awardPaid =
        Boolean(payoutsByAward[dayAwardId] && payoutsByAward[dayAwardId]?.status !== "cancelled") ||
        (day === 31 &&
            Boolean(payoutsByAward.grand && payoutsByAward.grand.status !== "cancelled"));
    const nextDayClosed = day < 31 && Boolean(resultsByDay[day + 1]);
    const canReopen = isClosed && !awardPaid && !nextDayClosed;

    return (
        <div className="space-y-6">
            <section className="card space-y-4">
                <h2 className="text-lg font-semibold tracking-tight text-fg">Free entries</h2>
                <form onSubmit={(e) => void handleAdd(e)} className="grid gap-4 sm:grid-cols-2">
                    <div>
                        <label htmlFor="fe-address" className="label block">
                            Wallet address
                        </label>
                        <input
                            id="fe-address"
                            type="text"
                            required
                            value={address}
                            onChange={(e) => setAddress(e.target.value)}
                            placeholder="tz1…"
                            className="field mt-1 font-mono"
                        />
                    </div>
                    <div>
                        <label htmlFor="fe-day" className="label block">
                            Day
                        </label>
                        <select
                            id="fe-day"
                            value={day}
                            onChange={(e) => setDay(Number(e.target.value))}
                            className="field mt-1"
                        >
                            {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => {
                                const dayDate = new Date(windowStartMs + (d - 1) * 86_400_000)
                                    .toISOString()
                                    .slice(0, 10);
                                return (
                                    <option key={d} value={d}>
                                        Day {d} ({dayDate})
                                    </option>
                                );
                            })}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="fe-work" className="label block">
                            Link to work
                        </label>
                        <input
                            id="fe-work"
                            type="url"
                            required
                            value={workUrl}
                            onChange={(e) => setWorkUrl(e.target.value)}
                            placeholder="https://…"
                            className="field mt-1"
                        />
                    </div>
                    <div>
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <label htmlFor="fe-received" className="label block">
                                Received (UTC)
                            </label>
                            <span className="font-mono text-[11px] text-dim">
                                Cutoff:{" "}
                                {new Date(cutoffMs).toISOString().slice(0, 16).replace("T", " ")}{" "}
                                UTC
                            </span>
                        </div>
                        <input
                            id="fe-received"
                            type="datetime-local"
                            required
                            value={receivedAt}
                            onChange={(e) => setReceivedAt(e.target.value)}
                            className="field mt-1 font-mono"
                        />
                    </div>
                    <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                        <button type="submit" disabled={busy || isClosed} className="btn btn-go">
                            Add entry
                        </button>
                        {cutoffReached && !isClosed && (
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => setCloseConfirmDay(day)}
                                className="btn"
                            >
                                Close Day {day}
                            </button>
                        )}
                        {isClosed && (
                            <span className="rounded border border-ok/50 bg-ok/10 px-2.5 py-1 text-xs font-semibold text-ok">
                                Day {day} closed
                            </span>
                        )}
                        {canReopen && (
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                    setReopenReason("");
                                    setReopenConfirmDay(day);
                                }}
                                className="btn text-xs"
                            >
                                Reopen Day {day}
                            </button>
                        )}
                    </div>
                </form>

                {error && (
                    <p role="alert" className="text-sm font-medium text-bad">
                        {error}
                    </p>
                )}
                {notice && (
                    <p role="status" className="text-sm font-medium text-ok">
                        {notice}
                    </p>
                )}
            </section>

            <section className="card space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-fg">
                        Day {day} free entries ({activeDayData.entries.length})
                    </h3>
                    {!cutoffReached && (
                        <span className="font-mono text-xs text-dim">
                            Close available after Jan {day < 31 ? day + 1 : "31"} cutoff (00:00 UTC)
                        </span>
                    )}
                </div>

                {activeDayData.entries.length === 0 ? (
                    <p className="text-sm text-dim">No free entries recorded for Day {day}.</p>
                ) : (
                    <ul className="divide-y divide-line/60">
                        {activeDayData.entries.map((item) => (
                            <li
                                key={item.address}
                                className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                            >
                                <div className="min-w-0 space-y-0.5">
                                    <p className="truncate font-mono text-xs text-fg">
                                        {item.address}
                                    </p>
                                    <p className="truncate text-xs text-dim">
                                        <a
                                            href={item.workUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="underline hover:text-fg"
                                        >
                                            {item.workUrl}
                                        </a>{" "}
                                        · {item.receivedAt}
                                    </p>
                                </div>
                                {!isClosed && (
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void handleRemove(day, item.address)}
                                        className="btn text-xs"
                                    >
                                        Remove
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            <ConfirmDialog
                open={closeConfirmDay !== null}
                title={`Close Day ${closeConfirmDay ?? ""}?`}
                message={`Close Day ${closeConfirmDay ?? ""}? Its free entries lock and the draw result publishes.`}
                confirmLabel={`Close Day ${closeConfirmDay ?? ""}`}
                busy={busy}
                onCancel={() => setCloseConfirmDay(null)}
                onConfirm={() => {
                    if (closeConfirmDay !== null) return handleCloseDay(closeConfirmDay);
                }}
            />

            <ConfirmDialog
                open={reopenConfirmDay !== null}
                title={`Reopen Day ${reopenConfirmDay ?? ""}?`}
                message={`Reopening Day ${reopenConfirmDay ?? ""} removes its frozen draw result and unlocks its free entries. This action is logged publicly on /genuary/changes.`}
                confirmLabel={`Reopen Day ${reopenConfirmDay ?? ""}`}
                busy={busy}
                confirmDisabled={!reopenReason.trim()}
                onCancel={() => setReopenConfirmDay(null)}
                onConfirm={() => {
                    if (reopenConfirmDay !== null) return handleReopenDay(reopenConfirmDay);
                }}
            >
                <label htmlFor="reopen-reason" className="label block">
                    Reason (required)
                </label>
                <input
                    id="reopen-reason"
                    type="text"
                    required
                    value={reopenReason}
                    onChange={(e) => setReopenReason(e.target.value)}
                    placeholder="Late free entry verification, etc."
                    className="field mt-1"
                />
            </ConfirmDialog>
        </div>
    );
}
