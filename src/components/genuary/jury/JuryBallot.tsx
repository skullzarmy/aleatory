"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useWallet } from "@/context/WalletContext";
import { UTC_MONTHS, type GenuaryAwardId, type GenuaryAwardSchedule } from "@/lib/genuary";
import { ballotJson, ballotMessage } from "@/lib/genuary-jury-core";
import {
    awardPhase,
    currentAward,
    timeLeft,
    type CastBallot,
    type JuryDesk,
} from "@/lib/genuary-jury-desk";
import { isNarrowed } from "@/lib/genuary-jury-list";
import type { TheaterEntry } from "@/lib/genuary-theater";
import { BallotBar } from "./BallotBar";
import { JuryStage } from "./JuryStage";
import { PLACES, type Acts, type Place } from "./PieceActions";
import { Cover, PieceCard } from "./PieceCard";
import { FOCUS, GOLD_EDGE, GOLD_TEXT, LINK, PRIMARY } from "./style";
import { useBallotView } from "./useBallotView";
import { useJuryDraft, type Draft, type Slots } from "./useJuryDraft";

const NO_SLOTS: Slots = [null, null, null];

/** "January 8", in UTC. */
function utcDay(iso: string): string {
    const d = new Date(iso);
    return `${UTC_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** "January 8 at 14:05 UTC". */
function utcMinute(iso: string): string {
    return `${utcDay(iso)} at ${new Date(iso).toISOString().slice(11, 16)} UTC`;
}

/** The server's clock, which is the one the vote opens and closes by. */
function useServerNow(nowIso: string): number {
    const [now, setNow] = useState(() => Date.parse(nowIso));
    useEffect(() => {
        const offset = Date.parse(nowIso) - Date.now();
        const tick = () => setNow(Date.now() + offset);
        tick();
        const timer = window.setInterval(tick, 5_000);
        return () => window.clearInterval(timer);
    }, [nowIso]);
    return now;
}

async function sha256Hex(text: string): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    const said = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(said.error);
    return said;
}

const inWords = (e: unknown) =>
    (e instanceof Error && !(e instanceof TypeError) && e.message) ||
    "Something went wrong. Try again.";

/** One juror's month: a ballot a week, and the grand prize. */
export function JuryBallot({
    desk: read,
    onRefresh,
}: {
    desk: JuryDesk;
    onRefresh: () => Promise<void>;
}) {
    const { signMessage } = useWallet();
    // What this juror has just done is on screen before the next read brings it back.
    const [desk, setDesk] = useState(read);
    useEffect(() => setDesk(read), [read]);

    const now = useServerNow(read.nowIso);
    const notes = useJuryDraft(desk.juror);
    const [awardId, setAwardId] = useState<GenuaryAwardId>(
        () => currentAward(read.awards, Date.parse(read.nowIso)).id,
    );
    const [watching, setWatching] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    /** The last thing that happened, for a screen reader, and beside the piece that is running. */
    const [said, setSaid] = useState<{ text: string; shown: boolean } | null>(null);
    const voted = useRef<HTMLDivElement>(null);

    const award = desk.awards.find((a) => a.id === awardId) ?? desk.awards[0];
    const phase = awardPhase(award, now);
    const pieces = useMemo(
        () => desk.pieces.filter((p) => p.day >= award.startDay && p.day <= award.endDay),
        [desk.pieces, award],
    );
    const byAddress = useMemo(() => new Map(pieces.map((p) => [p.address, p])), [pieces]);

    const signed = desk.ballots[award.id];
    const draft = useMemo(() => {
        const kept = notes.drafts[award.id];
        const from = kept && kept.base === (signed?.signedAt ?? null) ? kept : null;
        const here = (address: string | null | undefined) =>
            address && byAddress.has(address) ? address : null;
        // A piece a juror sat out in its week stays that way for the grand prize.
        const sitting =
            award.id === "grand"
                ? Object.values(desk.ballots).flatMap((b) => b?.conflicts ?? [])
                : [];
        const conflicts = from?.conflicts ?? signed?.conflicts ?? sitting;
        const slots = from?.slots ?? signed?.ranking ?? NO_SLOTS;
        return {
            slots: [here(slots[0]), here(slots[1]), here(slots[2])] as Slots,
            conflicts: [...new Set(conflicts)].filter(here),
            base: signed?.signedAt ?? null,
        } satisfies Draft;
    }, [notes.drafts, award.id, signed, byAddress, desk.ballots]);

    // The page moves on by itself when a vote opens or closes.
    const lastPhase = useRef(phase);
    useEffect(() => {
        if (lastPhase.current !== phase) void onRefresh();
        lastPhase.current = phase;
    }, [phase, onRefresh]);

    const canPick = phase !== "closed";
    const canSave = desk.awards.some((a) => a.id === "grand" && awardPhase(a, now) !== "closed");

    // Held in a ref, so the cards get the same functions on every render.
    const act = useRef<Acts>(null as unknown as Acts);
    act.current = {
        onPick: (piece, place) => {
            const off = draft.slots[place] === piece.address;
            const slots = draft.slots.map((s, i) =>
                i === place ? (off ? null : piece.address) : s === piece.address ? null : s,
            ) as unknown as Slots;
            notes.setDraft(award.id, { ...draft, slots });
            setError(null);
            setSaid({
                text: off
                    ? `${piece.name} is out of ${PLACES[place]}`
                    : `${piece.name} is your ${PLACES[place]}`,
                shown: false,
            });
        },
        onConflict: (piece, conflicted) => {
            const conflicts = conflicted
                ? [...draft.conflicts, piece.address]
                : draft.conflicts.filter((a) => a !== piece.address);
            const slots = draft.slots.map((s) =>
                s === piece.address ? null : s,
            ) as unknown as Slots;
            notes.setDraft(award.id, { ...draft, slots, conflicts });
            setSaid({
                text: conflicted
                    ? `You're sitting ${piece.name} out. The other jurors score it.`
                    : `${piece.name} is back on your ballot`,
                shown: false,
            });
        },
        onSave: (piece, saved) => {
            const star = (on: boolean) =>
                setDesk((d) => {
                    const others = d.saves.filter((a) => a !== piece.address);
                    return { ...d, saves: on ? [...others, piece.address] : others };
                });
            star(saved);
            setSaid({
                text: saved ? `${piece.name} is saved` : `${piece.name} is off your saved pieces`,
                shown: false,
            });
            void post("/api/genuary/jury/saves", {
                generator: piece.address,
                saved,
            }).catch((e) => {
                star(!saved);
                setSaid({ text: inWords(e), shown: true });
            });
        },
    };
    const acts = useMemo<Acts>(
        () => ({
            onPick: (...a) => act.current.onPick(...a),
            onSave: (...a) => act.current.onSave(...a),
            onConflict: (...a) => act.current.onConflict(...a),
        }),
        [],
    );

    const { markWatched } = notes;
    const watch = useCallback((piece: TheaterEntry) => {
        setSaid(null);
        setWatching(piece.address);
    }, []);
    const watched = useMemo(() => new Set(notes.watched), [notes.watched]);
    const saves = useMemo(() => new Set(desk.saves), [desk.saves]);

    const conflicted = useMemo(() => new Set(draft.conflicts), [draft.conflicts]);
    const marks = useMemo(
        () => ({
            watched,
            saved: saves,
            picked: new Set(draft.slots.filter((s): s is string => s !== null)),
            out: conflicted,
            weekWon: desk.weekWon,
        }),
        [watched, saves, draft.slots, conflicted, desk.weekWon],
    );
    const { view, settled, filters, days, shown, change, clear } = useBallotView(
        pieces,
        award,
        desk.awards,
        marks,
    );
    const search = useRef<HTMLInputElement>(null);
    const narrowed = isNarrowed(settled);
    const countLine = narrowed
        ? `${shown.length} of ${pieces.length} pieces`
        : pieces.length === 1
          ? "1 piece"
          : `All ${pieces.length} pieces`;

    // A top three, or as many places as there are pieces to put in them.
    const places = Math.min(3, pieces.length - conflicted.size);
    const empty = PLACES.slice(0, places).filter((_, i) => !draft.slots[i]);
    const ranking = draft.slots.filter((s): s is string => s !== null);
    const ready = places > 0 && empty.length === 0 && ranking.length === places;
    const conflicts = [...draft.conflicts].sort();
    const isSigned =
        signed !== undefined &&
        JSON.stringify([ranking, conflicts]) ===
            JSON.stringify([signed.ranking, [...signed.conflicts].sort()]);

    async function vote() {
        setBusy(true);
        setError(null);
        try {
            const signedAt = new Date().toISOString();
            const json = ballotJson({
                award: award.id,
                juror: desk.juror,
                ranking,
                conflicts,
                signedAt,
            });
            const message = ballotMessage(signedAt, award.id, await sha256Hex(json));
            const { address, publicKey, signature } = await signMessage(message).catch(() => {
                throw new Error("Nothing was signed. Press Sign my vote to try again.");
            });
            if (address !== desk.juror) {
                throw new Error("Another wallet answered. Connect your jury wallet and try again.");
            }
            const { ballot } = await post<{ ballot: CastBallot }>("/api/genuary/jury/ballots", {
                award: award.id,
                ranking,
                conflicts,
                signedAt,
                publicKey,
                signature,
                ballotJson: json,
            });
            setDesk((d) => ({ ...d, ballots: { ...d.ballots, [award.id]: ballot } }));
            notes.setDraft(award.id, undefined);
            requestAnimationFrame(() => voted.current?.focus());
        } catch (e) {
            setError(inWords(e));
        } finally {
            setBusy(false);
        }
    }

    const current = watching ? (byAddress.get(watching) ?? null) : null;
    const standingOf = (address: string) => {
        const at = draft.slots.indexOf(address);
        return {
            place: at < 0 ? null : (at as Place),
            saved: saves.has(address),
            conflicted: conflicted.has(address),
        };
    };

    const grand = award.id === "grand";
    const alone = settled.day === null && settled.query.trim() === "";
    const emptyLine =
        alone && settled.filter === "saved"
            ? "Star a piece to find it here."
            : alone && settled.filter === "winners"
              ? "The weekly winners land here."
              : "Nothing matches.";
    return (
        <div className="mx-auto max-w-7xl px-4 pb-28 pt-6 sm:pb-20 sm:pt-8">
            <AwardTabs
                awards={desk.awards}
                chosen={award.id}
                now={now}
                onChoose={(id) => {
                    setAwardId(id);
                    clear();
                    setError(null);
                    setSaid(null);
                }}
            />

            <header className="mt-7">
                <p className="text-balance font-mono text-sm font-semibold uppercase tracking-wider text-genuary">
                    {award.label} ·{" "}
                    {phase === "open"
                        ? `Voting closes in ${timeLeft(Date.parse(award.votingEndIso) - now)}`
                        : phase === "before"
                          ? `Voting opens in ${timeLeft(Date.parse(award.votingStartIso) - now)}`
                          : `Voting closed ${utcDay(award.votingEndIso)}`}
                </p>
                <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-foreground sm:text-5xl">
                    {grand ? "Pick the grand prize" : "Pick your top three"}
                </h1>
                <p className="mt-3 max-w-5xl text-pretty text-base text-foreground sm:text-lg">
                    Tap a piece to watch it run. Judge the theme, the originality, the craft and the
                    impact, all equally.
                </p>
            </header>

            <section
                aria-label="Your top three"
                className="z-20 mt-6 grid gap-4 bg-background py-2 lg:sticky lg:top-[131px] lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-6"
            >
                <ol className="grid grid-cols-3 gap-2 sm:gap-4">
                    {PLACES.map((label, i) => (
                        <Slot
                            key={label}
                            label={label}
                            piece={byAddress.get(draft.slots[i] ?? "") ?? null}
                            onWatch={watch}
                        />
                    ))}
                </ol>
                <div className="lg:w-60 lg:text-center">
                    {phase === "before" ? (
                        <p className="text-lg font-bold text-foreground">
                            Voting opens{" "}
                            <span className="whitespace-nowrap">
                                {utcDay(award.votingStartIso)}
                            </span>
                        </p>
                    ) : isSigned ? (
                        <div ref={voted} tabIndex={-1} role="status" className="outline-none">
                            <p className="text-lg font-bold text-foreground">Your vote is in!</p>
                            <p className="text-sm text-muted-foreground">
                                Signed {utcMinute(signed.signedAt)}
                            </p>
                            {phase === "open" && (
                                <p className="text-sm text-muted-foreground">
                                    Change it until voting closes
                                </p>
                            )}
                        </div>
                    ) : phase === "open" ? (
                        <>
                            <button
                                type="button"
                                disabled={!ready || busy}
                                onClick={() => void vote()}
                                className={`w-full sm:w-auto ${PRIMARY}`}
                            >
                                {busy ? "Check your wallet" : "Sign my vote"}
                            </button>
                            <p className="mt-1.5 text-sm text-muted-foreground">
                                {empty.length > 0
                                    ? `Pick your ${places === 3 ? "top three" : empty.join(" and ")} to sign`
                                    : "Change it until voting closes"}
                            </p>
                        </>
                    ) : (
                        <p className="text-lg font-bold text-foreground">
                            Voting closed{" "}
                            <span className="whitespace-nowrap">{utcDay(award.votingEndIso)}</span>
                        </p>
                    )}
                    {error && (
                        <p role="alert" className="mt-2 text-sm font-medium text-genuary">
                            {error}
                        </p>
                    )}
                </div>
            </section>

            {pieces.length > 0 && (
                <BallotBar
                    key={award.id}
                    view={view}
                    filters={filters}
                    days={days}
                    search={search}
                    onChange={change}
                />
            )}

            <h2
                id="jury-pieces"
                tabIndex={-1}
                className="mt-6 text-lg font-bold text-foreground outline-none sm:text-xl"
            >
                {pieces.length === 0 ? "No pieces yet" : countLine}
            </h2>
            {pieces.length > 0 && (
                <p role="status" className="sr-only">
                    {countLine}
                </p>
            )}
            {canPick && pieces.length > 0 && (
                <p className="mt-1.5 text-pretty text-sm text-foreground sm:text-base">
                    Know the artist well, or helped make a piece? Sit it out and the other two score
                    it.
                </p>
            )}
            {said?.shown && !current && (
                <p className="mt-2 text-sm font-medium text-genuary">{said.text}</p>
            )}
            <p className="sr-only" aria-live="polite">
                {said?.text}
            </p>

            {shown.length > 0 ? (
                <ul className="-mx-1 mt-4 grid grid-cols-2 gap-x-1 gap-y-2 md:grid-cols-3 md:gap-x-2 lg:grid-cols-4">
                    {shown.map((p) => {
                        const { place, saved, conflicted: out } = standingOf(p.address);
                        return (
                            <PieceCard
                                key={p.address}
                                piece={p}
                                place={place}
                                saved={saved}
                                conflicted={out}
                                watched={watched.has(p.address)}
                                won={desk.weekWon[p.address] ?? null}
                                canPick={canPick}
                                canSave={canSave}
                                acts={acts}
                                onWatch={watch}
                            />
                        );
                    })}
                </ul>
            ) : (
                <div className="mt-4 rounded-xl border border-dashed border-border p-8 text-center text-base text-muted-foreground">
                    {pieces.length === 0 ? (
                        <p>
                            {grand ? "The month" : award.label}&apos;s pieces land here as they
                            arrive.
                        </p>
                    ) : (
                        <>
                            <p>{emptyLine}</p>
                            <button
                                type="button"
                                onClick={() => {
                                    clear();
                                    search.current?.focus();
                                }}
                                className={`${LINK} mt-2 min-h-[44px] font-semibold text-foreground`}
                            >
                                Clear filters
                            </button>
                        </>
                    )}
                </div>
            )}

            <JuryStage
                // One of the top three can be opened while a filter hides its card.
                pieces={current && !shown.includes(current) ? pieces : shown}
                piece={current}
                standing={current ? standingOf(current.address) : NOTHING}
                can={{ pick: canPick, save: canSave }}
                acts={acts}
                notice={said?.shown ? said.text : null}
                onMove={watch}
                onWatched={markWatched}
                onClose={() => setWatching(null)}
            />
        </div>
    );
}

const NOTHING = { place: null, saved: false, conflicted: false } as const;

function AwardTabs({
    awards,
    chosen,
    now,
    onChoose,
}: {
    awards: readonly GenuaryAwardSchedule[];
    chosen: GenuaryAwardId;
    now: number;
    onChoose: (id: GenuaryAwardId) => void;
}) {
    return (
        <nav aria-label="Ballots">
            <ul className="flex flex-wrap gap-2">
                {awards.map((a) => (
                    <li key={a.id}>
                        <button
                            type="button"
                            aria-current={a.id === chosen ? "true" : undefined}
                            onClick={() => onChoose(a.id)}
                            className={`inline-flex min-h-[36px] items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors ${FOCUS} ${
                                a.id === chosen
                                    ? "border-foreground bg-foreground text-background"
                                    : "border-muted-foreground/60 text-foreground hover:border-foreground"
                            }`}
                        >
                            {a.label}
                            {awardPhase(a, now) === "open" && (
                                <>
                                    <span
                                        aria-hidden
                                        className="h-2 w-2 rounded-full bg-genuary ring-1 ring-background"
                                    />
                                    <span className="sr-only">, voting is open</span>
                                </>
                            )}
                        </button>
                    </li>
                ))}
            </ul>
        </nav>
    );
}

function Slot({
    label,
    piece,
    onWatch,
}: {
    label: string;
    piece: TheaterEntry | null;
    onWatch: (piece: TheaterEntry) => void;
}) {
    const place = `text-lg font-bold leading-tight sm:text-xl ${GOLD_TEXT}`;
    if (!piece) {
        return (
            <li className="flex min-h-[104px] items-center justify-center rounded-xl border-2 border-dashed border-muted-foreground/60 p-3 text-center text-sm font-medium text-muted-foreground sm:text-base">
                Pick your {label}
            </li>
        );
    }
    return (
        <li className={`rounded-xl border-2 bg-card-background ${GOLD_EDGE}`}>
            <button
                type="button"
                onClick={() => onWatch(piece)}
                className={`flex h-full w-full flex-col gap-2 rounded-xl p-2 text-left sm:flex-row sm:items-center sm:gap-3 ${FOCUS}`}
            >
                <span className="relative block aspect-square w-full shrink-0 overflow-hidden rounded-md bg-muted sm:w-20">
                    <Cover piece={piece} sizes="(max-width: 639px) 33vw, 5rem" />
                </span>
                <span className="block min-w-0">
                    <span className={`block ${place}`}>{label}</span>
                    <span className="line-clamp-2 break-words text-sm font-bold text-foreground">
                        {piece.name}
                    </span>
                    <span className="block text-xs text-muted-foreground sm:text-sm">
                        Day {piece.day}
                    </span>
                    <span className="sr-only">Watch it again</span>
                </span>
            </button>
        </li>
    );
}
