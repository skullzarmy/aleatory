"use client";

import { useEffect, useState } from "react";
import { useWallet } from "@/context/WalletContext";
import type { GenuaryAwardId } from "@/lib/genuary-store";
import type { GenuaryConsoleState } from "./types";

const SITE_BASE =
    process.env.NEXT_PUBLIC_TEZOS_NETWORK === "mainnet"
        ? "https://aleatory.art"
        : "https://shadownet.aleatory.art";

async function sha256HexClient(text: string): Promise<string> {
    const data = new TextEncoder().encode(text);
    const hash = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(hash))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
}

export function BallotScreen({
    state,
    onRefresh,
}: {
    state: GenuaryConsoleState;
    onRefresh: () => Promise<void>;
}) {
    const { signText } = useWallet();
    const initialAward =
        state.awards.find((a) => a.votingOpen)?.id ?? state.awards[0]?.id ?? "week-1";
    const [selectedAwardId, setSelectedAwardId] = useState<GenuaryAwardId>(initialAward);
    const [slots, setSlots] = useState<[string, string, string]>(["", "", ""]);
    const [conflicts, setConflicts] = useState<Set<string>>(new Set());
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const award = state.awards.find((a) => a.id === selectedAwardId) ?? state.awards[0];
    const awardEntries = state.entries.filter(
        (e) => e.day >= award.startDay && e.day <= award.endDay,
    );

    const existingBallot =
        state.myBallots?.[award.id] ?? state.ballots?.[award.id]?.[state.session.address];

    useEffect(() => {
        if (existingBallot) {
            setSlots([
                existingBallot.ranking[0] ?? "",
                existingBallot.ranking[1] ?? "",
                existingBallot.ranking[2] ?? "",
            ]);
            setConflicts(new Set(existingBallot.conflicts ?? []));
        } else {
            setSlots(["", "", ""]);
            setConflicts(new Set());
        }
        setError(null);
        setNotice(null);
    }, [award.id, existingBallot]);

    function toggleConflict(entryAddress: string, checked: boolean) {
        setConflicts((prev) => {
            const next = new Set(prev);
            if (checked) {
                next.add(entryAddress);
            } else {
                next.delete(entryAddress);
            }
            return next;
        });
        if (checked) {
            setSlots((prev) => [
                prev[0] === entryAddress ? "" : prev[0],
                prev[1] === entryAddress ? "" : prev[1],
                prev[2] === entryAddress ? "" : prev[2],
            ]);
        }
    }

    function setSlot(index: 0 | 1 | 2, value: string) {
        setSlots((prev) => {
            const next: [string, string, string] = [...prev] as [string, string, string];
            // Clear any duplicate assignment in another slot.
            for (let i = 0; i < 3; i++) {
                if (i !== index && value && next[i] === value) next[i] = "";
            }
            next[index] = value;
            return next;
        });
    }

    async function handleSubmit() {
        setError(null);
        setNotice(null);
        const ranking = slots.filter(Boolean);
        if (ranking.length === 0) {
            setError("Choose at least one entry for your top 3.");
            return;
        }
        setBusy(true);
        try {
            const signedAt = new Date().toISOString();
            const conflictList = [...conflicts].sort();
            const ballotJson = JSON.stringify({
                award: award.id,
                juror: state.session.address,
                ranking,
                conflicts: conflictList,
                signedAt,
            });
            const ballotHash = await sha256HexClient(ballotJson);
            const messageToSign = `Tezos Signed Message: aleatory.art ${signedAt} Genuary ballot ${award.id} ${ballotHash}`;
            const signed = await signText(messageToSign);
            const res = await fetch("/api/genuary/ballots", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    award: award.id,
                    ranking,
                    conflicts: conflictList,
                    signedAt,
                    publicKey: signed.publicKey,
                    signature: signed.signature,
                    ballotJson,
                }),
            });
            const body = (await res.json()) as { error?: string };
            if (!res.ok) {
                setError(body.error ?? "Could not submit ballot.");
                return;
            }
            setNotice(`Signed ballot submitted for ${award.label}.`);
            await onRefresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not sign ballot.");
        } finally {
            setBusy(false);
        }
    }

    const selectableEntries = awardEntries.filter((e) => !conflicts.has(e.address));

    return (
        <div className="space-y-6">
            <section className="card space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-lg font-semibold tracking-tight text-fg">
                        Your top 3 for {award.label}
                    </h2>
                    <div className="flex items-center gap-2">
                        <label htmlFor="ballot-award" className="label">
                            Award
                        </label>
                        <select
                            id="ballot-award"
                            value={selectedAwardId}
                            onChange={(e) => setSelectedAwardId(e.target.value as GenuaryAwardId)}
                            className="field w-auto"
                        >
                            {state.awards.map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.label} ({a.votingOpen ? "open" : "closed"})
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                <p className="text-xs text-dim">
                    Voting window: {award.votingStartIso} to {award.votingEndIso} ·{" "}
                    <span className={award.votingOpen ? "font-semibold text-ok" : "text-dim"}>
                        {award.votingOpen ? "Voting open" : "Voting closed"}
                    </span>
                </p>

                <div className="grid gap-3 sm:grid-cols-3">
                    {([0, 1, 2] as const).map((idx) => {
                        const points = 3 - idx;
                        const ordinal = idx === 0 ? "1st" : idx === 1 ? "2nd" : "3rd";
                        return (
                            <div key={idx}>
                                <label htmlFor={`ballot-slot-${idx}`} className="label block">
                                    {ordinal} ({points} {points === 1 ? "point" : "points"})
                                </label>
                                <select
                                    id={`ballot-slot-${idx}`}
                                    disabled={!award.votingOpen || busy}
                                    value={slots[idx]}
                                    onChange={(e) => setSlot(idx, e.target.value)}
                                    className="field mt-1"
                                >
                                    <option value="">Select an entry…</option>
                                    {selectableEntries.map((entry) => (
                                        <option key={entry.address} value={entry.address}>
                                            Day {entry.day} · {entry.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        );
                    })}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    <button
                        type="button"
                        disabled={!award.votingOpen || busy || awardEntries.length === 0}
                        onClick={() => void handleSubmit()}
                        className="btn btn-go"
                    >
                        {busy ? "Signing…" : "Sign and submit ballot"}
                    </button>
                    {existingBallot && (
                        <span className="text-xs text-ok">
                            Submitted {existingBallot.signedAt} (you can resubmit until voting
                            closes)
                        </span>
                    )}
                </div>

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

            <section className="space-y-3">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-dim">
                    Entries for {award.label} ({awardEntries.length})
                </h3>
                {awardEntries.length === 0 ? (
                    <p className="card text-sm text-dim">
                        No eligible entries recorded for {award.label} yet.
                    </p>
                ) : (
                    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {awardEntries.map((entry) => {
                            const hasConflict = conflicts.has(entry.address);
                            const rankIdx = slots.indexOf(entry.address);
                            return (
                                <li
                                    key={entry.address}
                                    className="card flex flex-col justify-between gap-3"
                                >
                                    <div className="space-y-1">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="font-mono text-xs text-dim">
                                                Day {entry.day}
                                            </span>
                                            {rankIdx !== -1 && (
                                                <span className="rounded border border-warn/60 bg-warn/15 px-2 py-0.5 text-xs font-semibold text-warn">
                                                    #{rankIdx + 1} ({3 - rankIdx} pts)
                                                </span>
                                            )}
                                        </div>
                                        <a
                                            href={`${SITE_BASE}/generator/${entry.address}`}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="block font-medium text-fg underline underline-offset-4 hover:text-warn"
                                        >
                                            {entry.name}
                                        </a>
                                        <p className="truncate font-mono text-xs text-dim">
                                            {entry.address}
                                        </p>
                                    </div>

                                    <label className="flex cursor-pointer items-center gap-2 text-xs text-fg">
                                        <input
                                            type="checkbox"
                                            checked={hasConflict}
                                            disabled={!award.votingOpen || busy}
                                            onChange={(e) =>
                                                toggleConflict(entry.address, e.target.checked)
                                            }
                                            className="h-4 w-4 rounded border-line"
                                        />
                                        <span>I have a conflict with this entry</span>
                                    </label>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </section>
        </div>
    );
}
