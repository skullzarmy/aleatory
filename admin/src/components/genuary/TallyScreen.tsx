"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import type { GenuaryAwardId } from "@/lib/genuary-store";
import type { GenuaryConsoleState } from "./types";

export function TallyScreen({
    state,
    onRefresh,
}: {
    state: GenuaryConsoleState;
    onRefresh: () => Promise<void>;
}) {
    const [awardId, setAwardId] = useState<GenuaryAwardId>("week-1");
    const [chosenGenerator, setChosenGenerator] = useState<string>("");
    const [splitTie, setSplitTie] = useState(false);
    const [note, setNote] = useState("");
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const award = state.awards.find((a) => a.id === awardId) ?? state.awards[0];
    const tally = state.tallies?.[award.id];
    const published = state.picks?.[award.id];
    const rows = tally?.rows ?? [];
    const topRow = rows[0];
    const effectiveGenerator = chosenGenerator || topRow?.address || "";
    const selectedRow = rows.find((r) => r.address === effectiveGenerator) ?? topRow;

    async function handlePublish() {
        setError(null);
        setNotice(null);
        if (!note.trim()) {
            setError("Aleatory's note is required.");
            setConfirmOpen(false);
            return;
        }
        if (!selectedRow) {
            setError("Select an entry to publish.");
            setConfirmOpen(false);
            return;
        }
        setBusy(true);
        try {
            const splitWinners =
                splitTie && tally?.tied
                    ? tally.tiedEntries.map((addr) => {
                          const row = rows.find((r) => r.address === addr);
                          return { generator: addr, wallet: row?.creators[0] ?? addr };
                      })
                    : undefined;

            const res = await fetch("/api/genuary/picks", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    award: award.id,
                    generator: selectedRow.address,
                    wallet: selectedRow.creators[0] ?? selectedRow.address,
                    announcement: note.trim(),
                    splitWinners,
                }),
            });
            const body = (await res.json()) as { error?: string };
            if (!res.ok) {
                setError(body.error ?? "Could not publish pick.");
                return;
            }
            setNotice(`Published ${award.label} pick.`);
            await onRefresh();
        } finally {
            setBusy(false);
            setConfirmOpen(false);
        }
    }

    return (
        <div className="space-y-6">
            <section className="card space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-lg font-semibold tracking-tight text-fg">Jury tally</h2>
                    <div className="flex items-center gap-2">
                        <label htmlFor="tally-award" className="label">
                            Award
                        </label>
                        <select
                            id="tally-award"
                            value={awardId}
                            onChange={(e) => {
                                setAwardId(e.target.value as GenuaryAwardId);
                                setChosenGenerator("");
                                setSplitTie(false);
                                setError(null);
                                setNotice(null);
                            }}
                            className="field w-auto"
                        >
                            {state.awards.map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.label}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                <p className="text-xs text-dim">
                    {tally?.totalJurors ?? 0} signed ballot(s) cast · Conflicted votes excluded and
                    remaining scores scaled by (jurors / non-conflicted jurors).
                </p>

                {tally?.tied && (
                    <div
                        role="status"
                        className="rounded-lg border border-warn/60 bg-warn/10 p-4 text-sm text-fg"
                    >
                        <p className="font-semibold text-warn">Tied: jury to decide</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                            {tally.tiedEntries.map((addr) => {
                                const r = rows.find((x) => x.address === addr);
                                return (
                                    <button
                                        key={addr}
                                        type="button"
                                        onClick={() => {
                                            setChosenGenerator(addr);
                                            setSplitTie(false);
                                        }}
                                        className={`btn text-xs ${
                                            !splitTie && effectiveGenerator === addr ? "btn-go" : ""
                                        }`}
                                    >
                                        Pick {r?.name ?? addr}
                                    </button>
                                );
                            })}
                            <button
                                type="button"
                                onClick={() => setSplitTie(true)}
                                className={`btn text-xs ${splitTie ? "btn-go" : ""}`}
                            >
                                Split the prize
                            </button>
                        </div>
                    </div>
                )}

                {rows.length === 0 ? (
                    <p className="text-sm text-dim">No tally rows for {award.label} yet.</p>
                ) : (
                    <div
                        className="overflow-x-auto"
                        tabIndex={0}
                        role="region"
                        aria-label={`${award.label} tally table`}
                    >
                        <table className="w-full text-left text-sm">
                            <thead>
                                <tr className="border-b border-line text-xs uppercase text-dim">
                                    <th className="py-2 pr-3">Entry</th>
                                    <th className="py-2 pr-3">Scaled pts</th>
                                    <th className="py-2 pr-3">Raw pts</th>
                                    <th className="py-2 pr-3">1st votes</th>
                                    <th className="py-2">Conflicts</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-line/60">
                                {rows.map((r) => (
                                    <tr key={r.address}>
                                        <td className="py-2 pr-3">
                                            <div className="font-medium text-fg">{r.name}</div>
                                            <div className="font-mono text-xs text-dim">
                                                {r.address}
                                            </div>
                                        </td>
                                        <td className="py-2 pr-3 font-mono font-semibold text-fg">
                                            {r.scaledPoints}
                                        </td>
                                        <td className="py-2 pr-3 font-mono text-dim">
                                            {r.rawPoints}
                                        </td>
                                        <td className="py-2 pr-3 font-mono text-dim">
                                            {r.firstPlaceVotes}
                                        </td>
                                        <td className="py-2 font-mono text-dim">
                                            {r.conflictCount}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                <div className="space-y-3 border-t border-line/60 pt-4">
                    <div>
                        <label htmlFor="aleatory-note" className="label block">
                            Aleatory&apos;s note
                        </label>
                        <textarea
                            id="aleatory-note"
                            rows={3}
                            required
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="Why this piece stood out…"
                            className="field mt-1"
                        />
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <button
                            type="button"
                            disabled={busy || !selectedRow}
                            onClick={() => {
                                if (!note.trim()) {
                                    setError("Aleatory's note is required.");
                                    return;
                                }
                                setError(null);
                                setConfirmOpen(true);
                            }}
                            className="btn btn-go"
                        >
                            Publish pick
                        </button>
                        {published && (
                            <span className="text-xs text-ok">
                                Published {published.publishedAt} ({published.generator})
                            </span>
                        )}
                    </div>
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

            <ConfirmDialog
                open={confirmOpen}
                title={`Publish ${award.label} pick?`}
                message={
                    splitTie
                        ? `Publish a split prize for ${award.label} with Aleatory's note?`
                        : `Publish ${selectedRow?.name ?? effectiveGenerator} as the ${award.label} pick?`
                }
                confirmLabel="Publish pick"
                busy={busy}
                onCancel={() => setConfirmOpen(false)}
                onConfirm={() => handlePublish()}
            />
        </div>
    );
}
