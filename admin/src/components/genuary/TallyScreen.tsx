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
    const [confirmDecline, setConfirmDecline] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const award = state.awards.find((a) => a.id === awardId) ?? state.awards[0];
    const tally = state.tallies?.[award.id];
    const published = state.picks?.[award.id];
    const awardBallots = state.ballots?.[award.id] ?? {};
    const verifiedMap = state.ballotVerifications?.[award.id] ?? {};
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
            const splitGenerators = splitTie && tally?.tied ? [...tally.tiedEntries] : undefined;

            const res = await fetch("/api/genuary/picks", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    award: award.id,
                    generator: selectedRow.address,
                    announcement: note.trim(),
                    splitGenerators,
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

    async function handleDeclineGrand() {
        setError(null);
        setNotice(null);
        if (!note.trim()) {
            setError("Aleatory's note is required.");
            setConfirmDecline(false);
            return;
        }
        setBusy(true);
        try {
            const res = await fetch("/api/genuary/picks", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    award: "grand",
                    declined: true,
                    announcement: note.trim(),
                }),
            });
            const body = (await res.json()) as { error?: string };
            if (!res.ok) {
                setError(body.error ?? "Could not record declined grand prize.");
                return;
            }
            setNotice("Recorded jury decision not to award a grand prize.");
            await onRefresh();
        } finally {
            setBusy(false);
            setConfirmDecline(false);
        }
    }

    const ballotEntries = Object.entries(awardBallots);
    const seated = state.jurors ?? [];
    const nameOf = (juror: string) => state.jurorEntries?.[juror]?.name ?? juror;
    const coverOf = new Map(state.entries.map((e) => [e.address, e.coverUrl]));
    const sealed = state.sealed?.includes(award.id) ?? false;
    const voted = state.voted?.[award.id] ?? [];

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

                {sealed ? (
                    <div className="rounded-lg border border-line/60 bg-base/60 p-3">
                        <p className="text-sm text-fg">
                            The tally opens once you&apos;ve voted at /genuary/jury, or when voting
                            closes ({award.votingEndIso}).
                        </p>
                        <ul className="mt-2 text-sm">
                            {seated.map((juror) => (
                                <li key={juror} className="flex justify-between gap-3 py-1">
                                    <span className="break-all text-fg">{nameOf(juror)}</span>
                                    <span
                                        className={voted.includes(juror) ? "text-ok" : "text-dim"}
                                    >
                                        {voted.includes(juror) ? "Voted" : "Not yet"}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                ) : (
                    <p className="text-xs text-dim">
                        {tally?.totalJurors ?? 0} signed ballot(s) counted · Conflicted votes
                        excluded and remaining scores scaled by (jurors / non-conflicted jurors).
                    </p>
                )}

                {ballotEntries.length > 0 && (
                    <div className="space-y-2 rounded-lg border border-line/60 bg-base/60 p-3">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-dim">
                            Submitted ballots ({ballotEntries.length})
                        </h3>
                        <ul className="divide-y divide-line/50 text-xs">
                            {ballotEntries.map(([juror, ballot]) => {
                                const verified = verifiedMap[juror] === true;
                                return (
                                    <li
                                        key={juror}
                                        className="flex flex-wrap items-center justify-between gap-2 py-2"
                                    >
                                        <span className="break-all text-sm font-medium text-fg">
                                            {nameOf(juror)}
                                        </span>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="font-mono text-dim">
                                                {ballot.signedAt}
                                            </span>
                                            {!seated.includes(juror) && (
                                                <span className="rounded border border-warn/60 bg-warn/10 px-2 py-0.5 font-semibold text-warn">
                                                    Off the jury, not counted
                                                </span>
                                            )}
                                            <span
                                                className={`rounded border px-2 py-0.5 font-semibold ${
                                                    verified
                                                        ? "border-ok/60 bg-ok/10 text-ok"
                                                        : "border-bad/60 bg-bad/10 text-bad"
                                                }`}
                                            >
                                                {verified
                                                    ? "Signature verified"
                                                    : "Signature invalid"}
                                            </span>
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                )}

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

                {sealed ? null : rows.length === 0 ? (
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
                                            <div className="flex items-center gap-3">
                                                <Cover src={coverOf.get(r.address)} />
                                                <div>
                                                    <div className="font-medium text-fg">
                                                        {r.name}
                                                    </div>
                                                    <div className="font-mono text-xs text-dim">
                                                        {r.address}
                                                    </div>
                                                </div>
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
                    {!award.votingClosed && (
                        <p className="text-xs text-dim">
                            Voting closes {award.votingEndIso}. Picks can be published after voting
                            closes.
                        </p>
                    )}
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
                            disabled={busy || !selectedRow || !award.votingClosed}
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
                        {award.id === "grand" && (
                            <button
                                type="button"
                                disabled={busy || !award.votingClosed}
                                onClick={() => {
                                    if (!note.trim()) {
                                        setError("Aleatory's note is required.");
                                        return;
                                    }
                                    setError(null);
                                    setConfirmDecline(true);
                                }}
                                className="btn"
                            >
                                Decline grand prize
                            </button>
                        )}
                        {published && (
                            <span className="text-xs text-ok">
                                {published.declined
                                    ? `Declined ${published.publishedAt}`
                                    : `Published ${published.publishedAt} (${published.generator})`}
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

            <ConfirmDialog
                open={confirmDecline}
                title="Decline the grand prize?"
                message="Record that the jury declined to award a grand prize. Any Day 31 rollover will carry to the next payout the console records."
                confirmLabel="Decline grand prize"
                busy={busy}
                onCancel={() => setConfirmDecline(false)}
                onConfirm={() => handleDeclineGrand()}
            />
        </div>
    );
}

/** A piece's cover, or an empty tile while there is none. */
function Cover({ src }: { src: string | undefined }) {
    const box = "h-14 w-14 shrink-0 rounded border border-line/60 bg-base";
    if (!src) return <span aria-hidden className={box} />;
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" loading="lazy" className={`${box} object-cover`} />;
}
