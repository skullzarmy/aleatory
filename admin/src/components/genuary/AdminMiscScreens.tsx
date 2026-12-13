"use client";

import { useState, type FormEvent } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import type { GenuaryConsoleState } from "./types";

export function TodayScreen({ state }: { state: GenuaryConsoleState }) {
    const todayDay = state.todayDay;
    const prompt = todayDay ? state.prompts?.[todayDay] : undefined;
    const todayEntries = todayDay ? state.entries.filter((e) => e.day === todayDay).length : 0;

    return (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="card">
                <p className="label">Current UTC day</p>
                <p className="num mt-1">{todayDay ? `Day ${todayDay}` : "Outside Jan 1–31"}</p>
                <p className="mt-1 font-mono text-xs text-dim">{state.nowIso}</p>
            </div>
            <div className="card">
                <p className="label">Today&apos;s prompt</p>
                <p className="mt-1 text-base font-semibold text-fg">{prompt?.title ?? "Not set"}</p>
                {prompt?.credit && <p className="mt-0.5 text-xs text-dim">by {prompt.credit}</p>}
            </div>
            <div className="card">
                <p className="label">Today&apos;s entries</p>
                <p className="num mt-1">{todayEntries}</p>
                <p className="mt-1 text-xs text-dim">{state.entries.length} total this month</p>
            </div>
            <div className="card">
                <p className="label">Next action due</p>
                <p className="mt-1 text-base font-semibold text-warn">
                    {state.nextAction ?? "None"}
                </p>
            </div>
        </div>
    );
}

export function DrawAuditScreen({
    state,
    onRefresh,
}: {
    state: GenuaryConsoleState;
    onRefresh: () => Promise<void>;
}) {
    const [forfeitDay, setForfeitDay] = useState<number | null>(null);
    const [forfeitCategory, setForfeitCategory] = useState<"unclaimed" | "ineligible">("unclaimed");
    const [forfeitReason, setForfeitReason] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const comparisons = state.drawComparisons ?? {};
    const days = Object.keys(comparisons)
        .map((k) => Number(k))
        .sort((a, b) => b - a);

    async function handleForfeit(day: number) {
        if (!forfeitReason.trim()) {
            setError("A reason is required to mark a prize forfeited.");
            return;
        }
        setBusy(true);
        setError(null);
        setNotice(null);
        try {
            const res = await fetch("/api/genuary/forfeits", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    day,
                    category: forfeitCategory,
                    reason: forfeitReason.trim(),
                }),
            });
            const body = (await res.json()) as { error?: string };
            if (!res.ok) {
                setError(body.error ?? `Could not mark Day ${day} forfeited.`);
                return;
            }
            setForfeitReason("");
            setNotice(`Marked Day ${day} prize forfeited.`);
            await onRefresh();
        } finally {
            setBusy(false);
            setForfeitDay(null);
        }
    }

    if (days.length === 0) {
        return (
            <section className="card">
                <h2 className="text-lg font-semibold text-fg">Draw recount</h2>
                <p className="mt-2 text-sm text-dim">No days have been closed yet.</p>
            </section>
        );
    }

    return (
        <div className="space-y-4">
            {error && (
                <p role="alert" className="card border-bad/60 text-sm text-bad">
                    {error}
                </p>
            )}
            {notice && (
                <p role="status" className="card border-ok/60 text-sm text-ok">
                    {notice}
                </p>
            )}
            {days.map((day) => {
                const c = comparisons[day];
                const forfeit = c.frozen.forfeit ?? state.forfeits?.[day];
                const canForfeit = Boolean(c.frozen.winner && c.frozen.prizeTez && !forfeit);
                return (
                    <section key={day} className="card space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h2 className="text-base font-semibold text-fg">Day {day}</h2>
                            <div className="flex flex-wrap items-center gap-2">
                                {c.matches ? (
                                    <span className="rounded border border-ok/50 bg-ok/10 px-2.5 py-0.5 text-xs font-semibold text-ok">
                                        Matches a fresh recount
                                    </span>
                                ) : (
                                    <span className="rounded border border-bad/60 bg-bad/10 px-2.5 py-0.5 text-xs font-semibold text-bad">
                                        Recount differs
                                    </span>
                                )}
                                {forfeit ? (
                                    <span className="rounded border border-warn/60 bg-warn/10 px-2.5 py-0.5 text-xs font-semibold text-warn">
                                        Forfeited (moved to{" "}
                                        {forfeit.destination.kind === "day"
                                            ? `Day ${forfeit.destination.day}`
                                            : "grand prize"}
                                        )
                                    </span>
                                ) : canForfeit ? (
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => {
                                            setForfeitCategory("unclaimed");
                                            setForfeitReason("");
                                            setForfeitDay(day);
                                        }}
                                        className="btn text-xs"
                                    >
                                        Mark forfeited
                                    </button>
                                ) : null}
                            </div>
                        </div>
                        {forfeit && (
                            <p className="rounded border border-warn/50 bg-warn/10 px-3 py-2 text-xs text-fg">
                                Forfeited (
                                {forfeit.category === "ineligible"
                                    ? "ineligible winner"
                                    : "unclaimed after 14 days"}
                                ): {forfeit.amountTez} tez moved to{" "}
                                {forfeit.destination.kind === "day"
                                    ? `Day ${forfeit.destination.day}`
                                    : "the grand prize"}
                                . Reason: {forfeit.reason}
                            </p>
                        )}
                        <div className="grid gap-3 text-xs sm:grid-cols-2">
                            <div className="rounded border border-line/60 p-3">
                                <p className="label">Frozen result</p>
                                <p className="mt-1 font-mono text-fg">
                                    Winner: {c.frozen.winner ?? "none (rollover)"}
                                </p>
                                <p className="mt-0.5 font-mono text-dim">
                                    Seed block: level {c.frozen.seedBlock.level} (
                                    {c.frozen.seedBlock.timestamp})
                                </p>
                                <p className="mt-0.5 break-all font-mono text-dim">
                                    Digest: {c.frozen.digest}
                                </p>
                                <p className="mt-0.5 font-mono text-dim">
                                    Eligible: {c.frozen.eligible.length}
                                </p>
                            </div>
                            <div className="rounded border border-line/60 p-3">
                                <p className="label">Live recomputation</p>
                                <p className="mt-1 font-mono text-fg">
                                    Winner: {c.live ? (c.live.winner ?? "none (rollover)") : "n/a"}
                                </p>
                                <p className="mt-0.5 font-mono text-dim">
                                    Seed block:{" "}
                                    {c.live
                                        ? `level ${c.live.seedBlock.level} (${c.live.seedBlock.timestamp})`
                                        : "n/a"}
                                </p>
                                <p className="mt-0.5 break-all font-mono text-dim">
                                    Digest: {c.live?.digest ?? "n/a"}
                                </p>
                                <p className="mt-0.5 font-mono text-dim">
                                    Eligible: {c.live ? c.live.eligible.length : "n/a"}
                                </p>
                            </div>
                        </div>
                        {!c.matches && (
                            <ul className="list-disc space-y-1 pl-5 text-xs text-bad">
                                {c.diffs.map((d, i) => (
                                    <li key={i}>{d}</li>
                                ))}
                            </ul>
                        )}
                    </section>
                );
            })}

            <ConfirmDialog
                open={forfeitDay !== null}
                title={`Mark Day ${forfeitDay ?? ""} prize forfeited?`}
                message="The prize will move to the next unclosed day's draw, or to the grand prize after Day 31, and the change will show on the public results."
                confirmLabel="Mark forfeited"
                busy={busy}
                confirmDisabled={!forfeitReason.trim()}
                onCancel={() => setForfeitDay(null)}
                onConfirm={() => {
                    if (forfeitDay !== null) return handleForfeit(forfeitDay);
                }}
            >
                <div className="space-y-3">
                    <fieldset className="space-y-2">
                        <legend className="label">Forfeit type</legend>
                        <label className="flex items-center gap-2 text-sm text-fg">
                            <input
                                type="radio"
                                name="forfeit-category"
                                value="unclaimed"
                                checked={forfeitCategory === "unclaimed"}
                                onChange={() => setForfeitCategory("unclaimed")}
                            />
                            Unclaimed after 14 days
                        </label>
                        <label className="flex items-center gap-2 text-sm text-fg">
                            <input
                                type="radio"
                                name="forfeit-category"
                                value="ineligible"
                                checked={forfeitCategory === "ineligible"}
                                onChange={() => setForfeitCategory("ineligible")}
                            />
                            Ineligible winner
                        </label>
                    </fieldset>
                    <div>
                        <label htmlFor="forfeit-reason" className="label block">
                            Reason (required)
                        </label>
                        <input
                            id="forfeit-reason"
                            type="text"
                            required
                            value={forfeitReason}
                            onChange={(e) => setForfeitReason(e.target.value)}
                            placeholder="Unclaimed after 14-day window / confirmed staff wallet"
                            className="field mt-1"
                        />
                    </div>
                </div>
            </ConfirmDialog>
        </div>
    );
}

export function BlocklistScreen({
    state,
    onRefresh,
}: {
    state: GenuaryConsoleState;
    onRefresh: () => Promise<void>;
}) {
    const [address, setAddress] = useState("");
    const [reason, setReason] = useState("");
    const [unblockAddr, setUnblockAddr] = useState<string | null>(null);
    const [unblockReason, setUnblockReason] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const activeBlocklist = (state.effectiveBlocklist ?? []).filter((e) => !e.removedAt);
    const removedBlocklist = (state.effectiveBlocklist ?? []).filter((e) => Boolean(e.removedAt));

    async function handleBlock(e: FormEvent) {
        e.preventDefault();
        setError(null);
        setNotice(null);
        setBusy(true);
        try {
            const res = await fetch("/api/genuary/blocklist", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ address, reason }),
            });
            const body = (await res.json()) as { error?: string };
            if (!res.ok) {
                setError(body.error ?? "Could not block generator.");
                return;
            }
            setAddress("");
            setReason("");
            setNotice("Generator blocked immediately.");
            await onRefresh();
        } finally {
            setBusy(false);
        }
    }

    async function handleUnblock(target: string) {
        setBusy(true);
        setError(null);
        try {
            const res = await fetch("/api/genuary/blocklist", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ address: target, reason: unblockReason.trim() }),
            });
            const body = (await res.json()) as { error?: string };
            if (!res.ok) {
                setError(body.error ?? "Could not unblock generator.");
                return;
            }
            setUnblockReason("");
            setNotice(`Unblocked ${target}.`);
            await onRefresh();
        } finally {
            setBusy(false);
            setUnblockAddr(null);
        }
    }

    return (
        <div className="space-y-6">
            <section className="card space-y-4">
                <h2 className="text-lg font-semibold text-fg">Block a generator</h2>
                <form onSubmit={(e) => void handleBlock(e)} className="grid gap-4 sm:grid-cols-2">
                    <div>
                        <label htmlFor="bl-addr" className="label block">
                            Generator address
                        </label>
                        <input
                            id="bl-addr"
                            type="text"
                            required
                            value={address}
                            onChange={(e) => setAddress(e.target.value)}
                            placeholder="KT1…"
                            className="field mt-1 font-mono"
                        />
                    </div>
                    <div>
                        <label htmlFor="bl-reason" className="label block">
                            Reason
                        </label>
                        <input
                            id="bl-reason"
                            type="text"
                            required
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder="Broken output, spam, etc."
                            className="field mt-1"
                        />
                    </div>
                    <div className="sm:col-span-2">
                        <button type="submit" disabled={busy} className="btn btn-go">
                            Block a generator
                        </button>
                    </div>
                </form>
                {error && (
                    <p role="alert" className="text-sm text-bad">
                        {error}
                    </p>
                )}
                {notice && (
                    <p role="status" className="text-sm text-ok">
                        {notice}
                    </p>
                )}
            </section>

            <section className="card space-y-4">
                <h3 className="text-base font-semibold text-fg">
                    Active blocklist ({activeBlocklist.length})
                </h3>
                {activeBlocklist.length === 0 ? (
                    <p className="text-sm text-dim">No active blocked generators.</p>
                ) : (
                    <ul className="divide-y divide-line/60">
                        {activeBlocklist.map((item) => (
                            <li
                                key={item.address}
                                className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                            >
                                <div>
                                    <p className="font-mono text-xs text-fg">{item.address}</p>
                                    <p className="text-xs text-dim">
                                        {item.reason} ·{" "}
                                        {item.source === "code"
                                            ? "Code blocklist"
                                            : (item.addedAt ?? "Console")}
                                    </p>
                                </div>
                                {item.source === "console" && (
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => {
                                            setUnblockReason("");
                                            setUnblockAddr(item.address);
                                        }}
                                        className="btn text-xs"
                                    >
                                        Unblock
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                )}

                {removedBlocklist.length > 0 && (
                    <div className="space-y-2 border-t border-line/60 pt-4">
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-dim">
                            Removed ({removedBlocklist.length})
                        </h4>
                        <ul className="divide-y divide-line/50">
                            {removedBlocklist.map((item) => (
                                <li key={item.address} className="py-2.5 text-xs text-dim">
                                    <p className="font-mono text-fg/80">{item.address}</p>
                                    <p>
                                        Added {item.addedAt} ({item.reason}) · Removed{" "}
                                        {item.removedAt}
                                        {item.removedReason ? ` (${item.removedReason})` : ""}
                                    </p>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </section>

            <ConfirmDialog
                open={unblockAddr !== null}
                title="Unblock generator?"
                message={`Record removal for ${unblockAddr ?? ""} on the Genuary blocklist? Historical draws before removal keep the block.`}
                confirmLabel="Unblock"
                busy={busy}
                confirmDisabled={!unblockReason.trim()}
                onCancel={() => setUnblockAddr(null)}
                onConfirm={() => {
                    if (unblockAddr) return handleUnblock(unblockAddr);
                }}
            >
                <label htmlFor="unblock-reason" className="label block">
                    Reason (required)
                </label>
                <input
                    id="unblock-reason"
                    type="text"
                    required
                    value={unblockReason}
                    onChange={(e) => setUnblockReason(e.target.value)}
                    placeholder="Verified output renders cleanly"
                    className="field mt-1"
                />
            </ConfirmDialog>
        </div>
    );
}

export function IneligibleScreen({
    state,
    onRefresh,
}: {
    state: GenuaryConsoleState;
    onRefresh: () => Promise<void>;
}) {
    const [address, setAddress] = useState("");
    const [reason, setReason] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [removeAddr, setRemoveAddr] = useState<string | null>(null);
    const [removeReason, setRemoveReason] = useState("");

    const list = state.effectiveIneligible ?? [];
    const activeIneligible = list.filter((e) => !e.removedAt);
    const removedIneligible = list.filter((e) => Boolean(e.removedAt));

    async function handleAdd(e: FormEvent) {
        e.preventDefault();
        setError(null);
        setNotice(null);
        setBusy(true);
        try {
            const res = await fetch("/api/genuary/ineligible", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ address, reason }),
            });
            const body = (await res.json()) as { error?: string };
            if (!res.ok) {
                setError(body.error ?? "Could not add ineligible wallet.");
                return;
            }
            setAddress("");
            setReason("");
            setNotice("Wallet marked ineligible for prizes.");
            await onRefresh();
        } finally {
            setBusy(false);
        }
    }

    async function handleRemove(target: string) {
        setError(null);
        setNotice(null);
        setBusy(true);
        try {
            const res = await fetch("/api/genuary/ineligible", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ address: target, reason: removeReason.trim() }),
            });
            const body = (await res.json()) as { error?: string };
            if (!res.ok) {
                setError(body.error ?? "Could not remove wallet.");
                return;
            }
            setRemoveReason("");
            setNotice(`Removed ${target} from ineligible list.`);
            await onRefresh();
        } finally {
            setBusy(false);
            setRemoveAddr(null);
        }
    }

    return (
        <div className="space-y-6">
            <section className="card space-y-4">
                <h2 className="text-lg font-semibold text-fg">Ineligible wallets</h2>
                <p className="text-xs text-dim">
                    Excluded from daily draws, ballots, tallies, and picks. Jurors are included
                    automatically.
                </p>
                <form onSubmit={(e) => void handleAdd(e)} className="grid gap-4 sm:grid-cols-2">
                    <div>
                        <label htmlFor="inel-addr" className="label block">
                            Wallet address
                        </label>
                        <input
                            id="inel-addr"
                            type="text"
                            required
                            value={address}
                            onChange={(e) => setAddress(e.target.value)}
                            placeholder="tz1…"
                            className="field mt-1 font-mono"
                        />
                    </div>
                    <div>
                        <label htmlFor="inel-reason" className="label block">
                            Reason
                        </label>
                        <input
                            id="inel-reason"
                            type="text"
                            required
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder="Aleatory staff, committee member, household, etc."
                            className="field mt-1"
                        />
                    </div>
                    <div className="sm:col-span-2">
                        <button type="submit" disabled={busy} className="btn btn-go">
                            Add ineligible wallet
                        </button>
                    </div>
                </form>
                {error && (
                    <p role="alert" className="text-sm text-bad">
                        {error}
                    </p>
                )}
                {notice && (
                    <p role="status" className="text-sm text-ok">
                        {notice}
                    </p>
                )}
            </section>

            <section className="card space-y-4">
                <h3 className="text-base font-semibold text-fg">
                    Active ineligible list ({activeIneligible.length})
                </h3>
                {activeIneligible.length === 0 ? (
                    <p className="text-sm text-dim">No active ineligible wallets recorded.</p>
                ) : (
                    <ul className="divide-y divide-line/60">
                        {activeIneligible.map((item) => (
                            <li
                                key={item.address}
                                className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                            >
                                <div>
                                    <p className="font-mono text-xs text-fg">{item.address}</p>
                                    <p className="text-xs text-dim">
                                        {item.reason} ·{" "}
                                        {item.source === "juror"
                                            ? "Juror (automatic)"
                                            : (item.addedAt ?? "Console")}
                                    </p>
                                </div>
                                {item.source === "console" && (
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => {
                                            setRemoveReason("");
                                            setRemoveAddr(item.address);
                                        }}
                                        className="btn text-xs"
                                    >
                                        Remove
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                )}

                {removedIneligible.length > 0 && (
                    <div className="space-y-2 border-t border-line/60 pt-4">
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-dim">
                            Removed ({removedIneligible.length})
                        </h4>
                        <ul className="divide-y divide-line/50">
                            {removedIneligible.map((item) => (
                                <li key={item.address} className="py-2.5 text-xs text-dim">
                                    <p className="font-mono text-fg/80">{item.address}</p>
                                    <p>
                                        Added {item.addedAt} ({item.reason}) · Removed{" "}
                                        {item.removedAt}
                                        {item.removedReason ? ` (${item.removedReason})` : ""}
                                    </p>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </section>

            <ConfirmDialog
                open={removeAddr !== null}
                title="Remove ineligible wallet?"
                message={`Record removal for ${removeAddr ?? ""} from the ineligible list? Historical draws before removal keep the record.`}
                confirmLabel="Remove"
                busy={busy}
                confirmDisabled={!removeReason.trim()}
                onCancel={() => setRemoveAddr(null)}
                onConfirm={() => {
                    if (removeAddr) return handleRemove(removeAddr);
                }}
            >
                <label htmlFor="inel-remove-reason" className="label block">
                    Reason (required)
                </label>
                <input
                    id="inel-remove-reason"
                    type="text"
                    required
                    value={removeReason}
                    onChange={(e) => setRemoveReason(e.target.value)}
                    placeholder="No longer affiliated"
                    className="field mt-1"
                />
            </ConfirmDialog>
        </div>
    );
}

export function PromptsScreen({
    state,
    onRefresh,
}: {
    state: GenuaryConsoleState;
    onRefresh: () => Promise<void>;
}) {
    const [drafts, setDrafts] = useState<Record<number, { title: string; credit: string }>>(() => {
        const init: Record<number, { title: string; credit: string }> = {};
        for (let d = 1; d <= 31; d++) {
            init[d] = {
                title: state.prompts?.[d]?.title ?? "",
                credit: state.prompts?.[d]?.credit ?? "",
            };
        }
        return init;
    });
    const [savingDay, setSavingDay] = useState<number | null>(null);
    const [publishing, setPublishing] = useState(false);
    const [confirmPublish, setConfirmPublish] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const savedCount = Array.from({ length: 31 }, (_, i) => i + 1).filter((d) =>
        Boolean(state.prompts?.[d]?.title?.trim()),
    ).length;
    const all31Titled = savedCount === 31;
    const publishedAt = state.promptsPublishedAt ?? null;

    async function handlePublishAll() {
        setPublishing(true);
        setError(null);
        setNotice(null);
        try {
            const res = await fetch("/api/genuary/prompts/publish", { method: "POST" });
            const body = (await res.json()) as { error?: string; publishedAt?: string };
            if (!res.ok) {
                setError(body.error ?? "Could not publish prompts.");
                return;
            }
            setNotice(`Published all 31 prompts (${body.publishedAt ?? ""}).`);
            await onRefresh();
        } finally {
            setPublishing(false);
            setConfirmPublish(false);
        }
    }

    async function handleSave(day: number) {
        setSavingDay(day);
        setError(null);
        setNotice(null);
        try {
            const res = await fetch("/api/genuary/prompts", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    day,
                    title: drafts[day]?.title ?? "",
                    credit: drafts[day]?.credit ?? "",
                }),
            });
            const body = (await res.json()) as { error?: string };
            if (!res.ok) {
                setError(body.error ?? `Could not save Day ${day}.`);
                return;
            }
            setNotice(`Saved Day ${day} prompt.`);
            await onRefresh();
        } finally {
            setSavingDay(null);
        }
    }

    return (
        <section className="card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-lg font-semibold text-fg">Prompts (31 days)</h2>
                    <p className="text-xs text-dim">
                        {savedCount} of 31 titled ·{" "}
                        {publishedAt
                            ? `Published ${publishedAt}`
                            : "Hidden from public site until all 31 are published"}
                    </p>
                </div>
                {publishedAt ? (
                    <span className="rounded border border-ok/60 bg-ok/10 px-2.5 py-1 text-xs font-semibold text-ok">
                        All 31 published
                    </span>
                ) : (
                    <button
                        type="button"
                        disabled={!all31Titled || publishing}
                        onClick={() => setConfirmPublish(true)}
                        className="btn btn-go"
                    >
                        Publish all prompts
                    </button>
                )}
            </div>
            {error && (
                <p role="alert" className="text-sm text-bad">
                    {error}
                </p>
            )}
            {notice && (
                <p role="status" className="text-sm text-ok">
                    {notice}
                </p>
            )}
            <div className="space-y-3">
                {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => {
                    return (
                        <div
                            key={day}
                            className="grid items-end gap-2 border-b border-line/50 pb-3 sm:grid-cols-[80px_1fr_180px_auto]"
                        >
                            <div>
                                <span className="font-mono text-sm font-semibold text-fg">
                                    Day {day}
                                </span>
                                {!publishedAt && (
                                    <p className="text-[11px] text-dim">Unpublished</p>
                                )}
                            </div>
                            <div>
                                <label htmlFor={`prompt-title-${day}`} className="label block">
                                    Title
                                </label>
                                <input
                                    id={`prompt-title-${day}`}
                                    type="text"
                                    value={drafts[day]?.title ?? ""}
                                    onChange={(e) =>
                                        setDrafts((p) => ({
                                            ...p,
                                            [day]: { ...p[day], title: e.target.value },
                                        }))
                                    }
                                    className="field mt-1"
                                />
                            </div>
                            <div>
                                <label htmlFor={`prompt-credit-${day}`} className="label block">
                                    Credit (optional)
                                </label>
                                <input
                                    id={`prompt-credit-${day}`}
                                    type="text"
                                    value={drafts[day]?.credit ?? ""}
                                    onChange={(e) =>
                                        setDrafts((p) => ({
                                            ...p,
                                            [day]: { ...p[day], credit: e.target.value },
                                        }))
                                    }
                                    className="field mt-1"
                                />
                            </div>
                            <button
                                type="button"
                                disabled={savingDay === day}
                                onClick={() => void handleSave(day)}
                                className="btn"
                            >
                                {savingDay === day ? "Saving…" : "Save"}
                            </button>
                        </div>
                    );
                })}
            </div>

            <ConfirmDialog
                open={confirmPublish}
                title="Publish all 31 prompts?"
                message="Publish all 31 prompts? They'll appear on aleatory.art/genuary right away."
                confirmLabel="Publish all prompts"
                busy={publishing}
                onCancel={() => setConfirmPublish(false)}
                onConfirm={() => handlePublishAll()}
            />
        </section>
    );
}

export function JurorsScreen({
    state,
    onRefresh,
}: {
    state: GenuaryConsoleState;
    onRefresh: () => Promise<void>;
}) {
    const [address, setAddress] = useState("");
    const [removeAddr, setRemoveAddr] = useState<string | null>(null);
    const [removeReason, setRemoveReason] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const jurorEntries = state.jurorEntries ?? {};
    const activeJurors = (state.jurors ?? []).map((addr) => ({
        address: addr,
        addedAt: jurorEntries[addr]?.addedAt ?? "",
    }));
    const removedJurors = Object.entries(jurorEntries)
        .filter(([, e]) => Boolean(e.removedAt))
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

    async function handleAdd(e: FormEvent) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        setNotice(null);
        try {
            const res = await fetch("/api/genuary/jurors", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ address }),
            });
            const body = (await res.json()) as { error?: string };
            if (!res.ok) {
                setError(body.error ?? "Could not add juror.");
                return;
            }
            setAddress("");
            setNotice("Juror added (dated exclusion starts now).");
            await onRefresh();
        } finally {
            setBusy(false);
        }
    }

    async function handleRemove(target: string) {
        setBusy(true);
        setError(null);
        try {
            const res = await fetch("/api/genuary/jurors", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    address: target,
                    reason: removeReason.trim() || "Removed as juror",
                }),
            });
            if (res.ok) {
                setRemoveReason("");
                setNotice(`Removed ${target} (historical exclusion preserved).`);
                await onRefresh();
            }
        } finally {
            setBusy(false);
            setRemoveAddr(null);
        }
    }

    return (
        <section className="card space-y-4">
            <h2 className="text-lg font-semibold text-fg">Jurors ({activeJurors.length})</h2>
            <p className="text-xs text-dim">
                Juror prize exclusions carry start and end dates so closed draws always reproduce
                their published results.
            </p>
            <form onSubmit={(e) => void handleAdd(e)} className="flex flex-col gap-3 sm:flex-row">
                <div className="flex-1">
                    <label htmlFor="juror-addr" className="label block">
                        Juror wallet address
                    </label>
                    <input
                        id="juror-addr"
                        type="text"
                        required
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="tz1…"
                        className="field mt-1 font-mono"
                    />
                </div>
                <div className="flex items-end">
                    <button type="submit" disabled={busy} className="btn btn-go">
                        Add juror
                    </button>
                </div>
            </form>
            {error && (
                <p role="alert" className="text-sm text-bad">
                    {error}
                </p>
            )}
            {notice && (
                <p role="status" className="text-sm text-ok">
                    {notice}
                </p>
            )}
            {activeJurors.length === 0 ? (
                <p className="text-sm text-dim">No active jurors configured yet.</p>
            ) : (
                <ul className="divide-y divide-line/60">
                    {activeJurors.map((j) => (
                        <li
                            key={j.address}
                            className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                        >
                            <div>
                                <p className="font-mono text-xs text-fg">{j.address}</p>
                                {j.addedAt && <p className="text-xs text-dim">Added {j.addedAt}</p>}
                            </div>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                    setRemoveReason("");
                                    setRemoveAddr(j.address);
                                }}
                                className="btn text-xs"
                            >
                                Remove
                            </button>
                        </li>
                    ))}
                </ul>
            )}

            {removedJurors.length > 0 && (
                <div className="space-y-2 border-t border-line/60 pt-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-dim">
                        Removed ({removedJurors.length})
                    </h3>
                    <ul className="divide-y divide-line/50">
                        {removedJurors.map(([addr, entry]) => (
                            <li key={addr} className="py-2.5 text-xs text-dim">
                                <p className="font-mono text-fg/80">{addr}</p>
                                <p>
                                    Added {entry.addedAt} · Removed {entry.removedAt}
                                    {entry.removedReason ? ` (${entry.removedReason})` : ""}
                                </p>
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            <ConfirmDialog
                open={removeAddr !== null}
                title="Remove juror?"
                message={`End juror access and exclusion for ${removeAddr ?? ""}? Historical draws before removal keep the exclusion.`}
                confirmLabel="Remove"
                busy={busy}
                onCancel={() => setRemoveAddr(null)}
                onConfirm={() => {
                    if (removeAddr) return handleRemove(removeAddr);
                }}
            >
                <label htmlFor="juror-remove-reason" className="label block">
                    Reason (optional)
                </label>
                <input
                    id="juror-remove-reason"
                    type="text"
                    value={removeReason}
                    onChange={(e) => setRemoveReason(e.target.value)}
                    placeholder="Stepped down from jury"
                    className="field mt-1"
                />
            </ConfirmDialog>
        </section>
    );
}

export function AuditLogScreen({ state }: { state: GenuaryConsoleState }) {
    const [filter, setFilter] = useState("all");
    const items = state.audit ?? [];
    const actions = [...new Set(items.map((i) => i.action))].sort();
    const visible = filter === "all" ? items : items.filter((i) => i.action === filter);

    return (
        <section className="card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-fg">Audit log ({visible.length})</h2>
                <div className="flex items-center gap-2">
                    <label htmlFor="audit-filter" className="label">
                        Action
                    </label>
                    <select
                        id="audit-filter"
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                        className="field w-auto"
                    >
                        <option value="all">All actions</option>
                        {actions.map((a) => (
                            <option key={a} value={a}>
                                {a}
                            </option>
                        ))}
                    </select>
                </div>
            </div>
            {visible.length === 0 ? (
                <p className="text-sm text-dim">No audit entries yet.</p>
            ) : (
                <ol className="divide-y divide-line/60">
                    {visible.map((entry, idx) => (
                        <li key={`${entry.at}-${idx}`} className="py-3 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono font-semibold text-warn">
                                    {entry.action}
                                </span>
                                <span className="font-mono text-dim">{entry.at}</span>
                            </div>
                            <p className="mt-1 text-fg">
                                Target: <span className="font-mono">{entry.target}</span> · Actor:{" "}
                                <span className="font-mono">{entry.actor}</span>
                            </p>
                        </li>
                    ))}
                </ol>
            )}
        </section>
    );
}
