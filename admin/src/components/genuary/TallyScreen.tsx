"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { utcMoment } from "@/lib/format";
import type { GenuaryAwardId } from "@/lib/genuary-store";
import { pickedGenerators } from "@/lib/genuary-jury-core";
import { pointsLabel, tallyView } from "@/lib/genuary-tally";
import { TallyTable } from "./TallyTable";
import type { GenuaryConsoleState } from "./types";

export function TallyScreen({
    state,
    onRefresh,
}: {
    state: GenuaryConsoleState;
    onRefresh: () => Promise<void>;
}) {
    const [awardId, setAwardId] = useState<GenuaryAwardId>("week-1");
    /** How a tie is settled: one of its pieces, or all of them. */
    const [settled, setSettled] = useState<string | "split" | null>(null);
    const [note, setNote] = useState("");
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [confirmDecline, setConfirmDecline] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const award = state.awards.find((a) => a.id === awardId) ?? state.awards[0];
    const tally = state.tallies?.[award.id];
    const published = state.picks?.[award.id];
    const seated = state.jurors ?? [];
    const nameOf = (juror: string) => state.jurorEntries?.[juror]?.name ?? juror;
    const pieces = new Map(state.entries.map((e) => [e.address, e]));
    const pieceName = (address: string) => pieces.get(address)?.name ?? address;
    const sealed = state.sealed?.includes(award.id) ?? false;
    const voted = state.voted?.[award.id] ?? [];

    const rows = tally?.rows ?? [];
    const tied = tally?.tied ?? false;
    const winners = pickedGenerators(published);
    const choice = settled ?? (winners.length > 1 ? "split" : (winners[0] ?? null));
    const splitTie = tied && choice === "split";
    const selected = !tied || splitTie ? rows[0] : rows.find((r) => r.address === choice);
    const view = tally
        ? tallyView({
              tally,
              ballots: state.ballots?.[award.id] ?? {},
              verified: state.ballotVerifications?.[award.id] ?? {},
              seated,
              nameOf,
              pieceName: (address) => pieces.get(address)?.name,
              votingClosed: award.votingClosed,
              published,
          })
        : null;

    /** What still stands between this page and publishing, if anything does. */
    function missing(): string | null {
        if (!selected) return tied ? "Pick one or split the prize first." : "There's no pick yet.";
        return note.trim() ? null : "Aleatory's note is required.";
    }

    async function handlePublish() {
        setError(null);
        setNotice(null);
        if (!selected || !note.trim()) {
            setError(missing());
            setConfirmOpen(false);
            return;
        }
        setBusy(true);
        try {
            const splitGenerators = splitTie && tally ? [...tally.tiedEntries] : undefined;

            const res = await fetch("/api/genuary/picks", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    award: award.id,
                    generator: selected.address,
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
                                setSettled(null);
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
                            closes {utcMoment(award.votingEndIso)}.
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
                    <p className="text-sm text-fg">
                        1st is worth 3 points, 2nd is worth 2, 3rd is worth 1. Most points wins.
                    </p>
                )}

                {tally?.tied && (
                    <div
                        role="status"
                        className="rounded-lg border border-warn/60 bg-warn/10 p-4 text-sm text-fg"
                    >
                        <p className="text-[1rem] font-semibold">
                            It&apos;s a tie at {pointsLabel(rows[0].scaledPoints)}
                            {!award.votingClosed
                                ? " so far."
                                : published
                                  ? "."
                                  : ". Talk it out, then pick one or split the prize."}
                        </p>
                        {award.votingClosed && (
                            <div className="mt-3 flex flex-wrap gap-2">
                                {[...tally.tiedEntries, "split"].map((option) => (
                                    <button
                                        key={option}
                                        type="button"
                                        aria-pressed={choice === option}
                                        onClick={() => {
                                            setSettled(option);
                                            setError(null);
                                        }}
                                        className={`btn ${choice === option ? "btn-go" : ""}`}
                                    >
                                        {option === "split"
                                            ? "Split the prize"
                                            : `Pick ${pieceName(option)}`}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {!sealed && view && (
                    <TallyTable
                        key={award.id}
                        label={award.label}
                        view={view}
                        coverOf={(address) => pieces.get(address)?.coverUrl}
                    />
                )}

                <div className="space-y-3 border-t border-line/60 pt-4">
                    {!award.votingClosed && (
                        <p className="text-sm text-dim">
                            Voting closes {utcMoment(award.votingEndIso)}. You can publish after
                            that.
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
                            disabled={busy || rows.length === 0 || !award.votingClosed}
                            onClick={() => {
                                const wait = missing();
                                setError(wait);
                                if (!wait) setConfirmOpen(true);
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
                            <span className="text-sm text-ok">
                                {published.declined
                                    ? `No grand prize this year. Published ${utcMoment(published.publishedAt)}.`
                                    : `Published ${winners.map(pieceName).join(" and ")}, ${utcMoment(published.publishedAt)}`}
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
                    splitTie && tally
                        ? `Split the ${award.label} prize between ${tally.tiedEntries.map(pieceName).join(" and ")}?`
                        : `Publish ${selected ? pieceName(selected.address) : ""} as the ${award.label} pick?`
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
