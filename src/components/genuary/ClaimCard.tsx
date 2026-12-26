"use client";

import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import { useLive } from "@/components/LiveRefresh";
import { useWallet } from "@/context/WalletContext";
import { NETWORK, OBJKT_URL, TZKT_UI } from "@/lib/config";
import {
    cardName,
    cardTally,
    cardTitle,
    NAME_RULE,
    readCardRecord,
    renderCard,
    type ClaimedCard,
} from "@/lib/genuary-card-art";
import { claimMessage, type SignedName } from "@/lib/genuary-claim-message";
import type { ClaimState } from "@/lib/genuary-claim-state";
import { StampArt } from "./StampArt";
import { StampsNeeded } from "./StampsNeeded";

const FOCUS =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#15171b]";
const BUTTON = `inline-flex min-h-[52px] w-full items-center justify-center rounded-md px-7 py-3 text-base font-semibold sm:w-auto ${FOCUS}`;
const PRIMARY = `${BUTTON} bg-[#ff6b47] text-[#17181c] transition-opacity hover:opacity-90 disabled:bg-[#3a3f4a] disabled:text-white disabled:opacity-100`;
const LINK = `rounded font-semibold underline underline-offset-4 hover:text-[#ffb7a4] ${FOCUS}`;

/** Seconds between looks at a claim on its way: close at first, then easing off. */
const LOOKS = [
    { untilMs: 60_000, seconds: 3 },
    { untilMs: 300_000, seconds: 10 },
    { untilMs: Number.POSITIVE_INFINITY, seconds: 30 },
] as const;
/** When a wait has gone on long enough to say that the page can be closed. */
const SLOW_MS = 45_000;
/** Seconds until a claim the chain is not ready for is put in again. */
const AGAIN = { settling: 15, draw: 60 } as const;

const STEPS = ["Claimed", "Minting", "Yours"] as const;
const stepOf = ({ state }: ClaimState) =>
    state === "minted" ? 2 : state === "minting" ? 1 : state === "queued" ? 0 : -1;
const onItsWay = ({ state }: ClaimState) => state === "queued" || state === "minting";

/** Runs `run` every `seconds`, while it is on the page. */
function Every({ seconds, run }: { seconds: number; run: () => void }) {
    useLive(run, seconds);
    return null;
}

/**
 * The end of the month: the finished card, the name its owner puts on it, and
 * the way it takes to the wallet. Anybody's visit shows where a card stands, and
 * only its owner is offered the claim.
 */
export function ClaimCard({
    wallet,
    name,
    suggested,
    contract,
    needed,
    record,
    claim,
    share,
}: {
    wallet: string;
    /** Who the card belongs to, for everybody else. */
    name: string;
    /** The wallet's .tez name if a card can carry it, or empty. */
    suggested: string;
    contract: string;
    /** Stamps a claim takes. */
    needed: number;
    /** The card's record as it stands, which the claim fixes. */
    record: string;
    claim: ClaimState;
    /** Offered to the owner once the card is theirs. */
    share: React.ReactNode;
}) {
    const { address, connect, restoring, signMessage } = useWallet();
    const [heard, setHeard] = useState<ClaimState>(claim);
    const [busy, setBusy] = useState<"signing" | "claiming" | null>(null);
    const [asked, setAsked] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [celebrate, setCelebrate] = useState(false);
    const [waited, setWaited] = useState(0);
    const [typed, setTyped] = useState(suggested);
    /** The last thing typed that a card can carry, which is what the picture shows. */
    const [chosen, setChosen] = useState(suggested);
    const field = useRef<HTMLInputElement>(null);
    /** What the wallet signed, for as long as the site has not taken the claim. */
    const signed = useRef<SignedName | null>(null);
    const top = useRef<HTMLElement>(null);
    const status = useRef<HTMLDivElement>(null);
    const pressed = useRef(false);

    // The page refreshes on its own too, and the further of the two is right.
    const now = stepOf(claim) > stepOf(heard) ? claim : heard;
    const step = stepOf(now);
    const mine = address === wallet;
    const again = mine && (now.state === "settling" || now.state === "draw") ? now.state : null;

    const hear = useCallback((next: ClaimState) => {
        setHeard((last) => (stepOf(next) >= stepOf(last) ? next : last));
    }, []);

    const send = useCallback(async () => {
        setBusy("claiming");
        setError(null);
        try {
            const res = await fetch("/api/genuary/claims", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ wallet, ...signed.current }),
            });
            const body = (await res.json()) as ClaimState & { error?: string };
            if (res.status === 401) {
                signed.current = null;
                setHeard({ state: "none" });
            }
            if (!res.ok) throw new Error(body.error);
            hear(body);
            pressed.current = true;
        } catch (e) {
            const said = e instanceof Error && !(e instanceof TypeError) ? e.message : "";
            setError(said || "Something went wrong. Try again.");
        } finally {
            setBusy(null);
        }
    }, [wallet, hear]);

    const press = async () => {
        if (cardName(typed) === null) {
            field.current?.focus();
            return;
        }
        if (signed.current?.name !== chosen) {
            setBusy("signing");
            setError(null);
            try {
                const signedAt = new Date().toISOString();
                const { address: signer, ...proof } = await signMessage(
                    claimMessage({ wallet, name: chosen, contract, signedAt }),
                );
                // Another account answered, and the page is already saying so.
                if (signer !== wallet) return;
                signed.current = { name: chosen, signedAt, ...proof };
            } catch (e) {
                console.warn("[claim] nothing was signed:", e);
                setError("Nothing was claimed. Press Claim my card to try again.");
                return;
            } finally {
                setBusy(null);
            }
        }
        await send();
    };

    const look = useCallback(async () => {
        try {
            const res = await fetch(`/api/genuary/claims?wallet=${wallet}`);
            if (res.ok) hear((await res.json()) as ClaimState);
        } catch {
            // The next look asks again.
        }
    }, [wallet, hear]);

    // Connecting from here is asking for the card, so the next thing to do has the focus.
    useEffect(() => {
        if (!asked) return;
        setAsked(false);
        if (address === wallet) field.current?.focus();
    }, [asked, address, wallet]);

    // The button that was pressed is gone, so the focus moves to what replaced it,
    // and a phone goes back up to the card that is about to land.
    useEffect(() => {
        if (step >= 0 && pressed.current) {
            status.current?.focus({ preventScroll: true });
            top.current?.scrollIntoView({ block: "start" });
        }
        pressed.current = false;
    }, [step]);

    // Only for a card that lands while somebody is watching.
    const before = useRef(now.state);
    useEffect(() => {
        if (now.state === "minted" && before.current !== "minted") setCelebrate(true);
        before.current = now.state;
    }, [now.state]);

    const waiting = onItsWay(now);
    useEffect(() => {
        if (!waiting) return;
        const since = Date.now();
        const timer = window.setInterval(() => setWaited(Date.now() - since), 5_000);
        return () => window.clearInterval(timer);
    }, [waiting]);

    const claimed = "stamps" in now ? now.stamps : null;
    const put = useDeferredValue(mine ? chosen : "");
    const card = useMemo(
        () => (claimed ? readCardRecord(claimed) : { ...readCardRecord(record), name: put }),
        [claimed, record, put],
    );
    const tokenNumber = now.state === "minted" ? Number(now.tokenId) + 1 : null;

    const almost = now.state === "settling" || now.state === "draw";
    let heading = mine ? "Put your name on it!" : `${name}'s card is ready to claim`;
    if (now.state === "minted") {
        // A card can be sold on, so somebody else's page says who claimed it.
        heading = mine
            ? `Card #${tokenNumber} is all yours!`
            : `${name} claimed card #${tokenNumber}`;
    } else if (waiting) {
        heading = mine ? "Your card is minting" : `${name}'s card is minting`;
    } else if (now.state === "short") heading = "That's a wrap on January";
    else if (almost) heading = "Almost there";

    const offered = step < 0 && now.state !== "short";
    const naming = offered && mine && !almost;

    return (
        <section
            ref={top}
            aria-labelledby="claim-heading"
            className="relative scroll-mt-8 grid gap-7 overflow-hidden rounded-2xl border border-white/20 bg-[#15171b] bg-[radial-gradient(38rem_30rem_at_50%_78%,#7a2c1a,transparent)] p-5 text-white sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center lg:gap-x-12 lg:gap-y-5 lg:bg-[radial-gradient(44rem_34rem_at_76%_50%,#7a2c1a,transparent)] lg:p-12"
        >
            <div className="min-w-0 space-y-5 lg:self-end">
                <h2
                    id="claim-heading"
                    className="text-balance text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl lg:leading-[1.08]"
                >
                    {heading}
                </h2>

                {offered && !almost && (
                    <p className="text-pretty text-base leading-relaxed text-[#d5d9e2] sm:text-lg">
                        {mine
                            ? "Your whole January in one NFT, and it's free to claim."
                            : `${card.stamps.length} stamps from ${name}'s Genuary, all in one NFT.`}
                    </p>
                )}
            </div>

            {/* Between the two on a phone, so the name goes on in sight of whoever types it. */}
            <Picture
                card={card}
                owner={name}
                working={waiting}
                landed={celebrate}
                resting={naming || now.state === "minted"}
            />

            <div className="min-w-0 space-y-5 lg:self-start">
                {step >= 0 && (
                    <ol className="flex max-w-md items-start">
                        {STEPS.map((label, i) => {
                            const done = i < step || now.state === "minted";
                            const current = i === step && !done;
                            return (
                                <li
                                    key={label}
                                    aria-current={current ? "step" : undefined}
                                    className={`relative flex-1 text-sm font-semibold last:flex-none ${done || current ? "text-white" : "text-[#bcc3d0]"}`}
                                >
                                    {i < STEPS.length - 1 && (
                                        <span
                                            aria-hidden
                                            className={`absolute left-9 right-1.5 top-[15px] h-0.5 rounded-full transition-colors duration-500 ${i < step ? "bg-[#ff6b47]" : "bg-white/25"}`}
                                        />
                                    )}
                                    <span
                                        aria-hidden
                                        className={`mb-2 flex h-8 w-8 items-center justify-center rounded-full border-2 transition-colors duration-500 ${done ? "border-[#ff6b47] bg-[#ff6b47] text-[#17181c]" : current ? "border-[#ff6b47] text-[#ff6b47]" : "border-white/40 text-[#bcc3d0]"}`}
                                    >
                                        {done ? (
                                            <Check className="h-4 w-4" strokeWidth={3} />
                                        ) : (
                                            <span
                                                className={`h-2.5 w-2.5 rounded-full bg-current ${current ? "motion-safe:animate-pulse" : ""}`}
                                            />
                                        )}
                                    </span>
                                    {label === "Yours" && !mine ? "Minted" : label}
                                    {done && <span className="sr-only">, done</span>}
                                </li>
                            );
                        })}
                    </ol>
                )}

                <div
                    ref={status}
                    tabIndex={-1}
                    role="status"
                    className="max-w-xl space-y-2 text-pretty text-base leading-relaxed text-[#d5d9e2] outline-none empty:hidden"
                >
                    <Status
                        state={now}
                        mine={mine}
                        name={name}
                        needed={needed}
                        slow={waited >= SLOW_MS}
                    />
                </div>

                {naming && (
                    <NameForm
                        field={field}
                        typed={typed}
                        suggested={suggested}
                        busy={busy}
                        onType={(next) => {
                            setTyped(next);
                            const name = cardName(next);
                            // Left empty, the card carries the name the wallet goes by.
                            if (name !== null) setChosen(name || suggested);
                        }}
                        onSubmit={() => void press()}
                    />
                )}
                {again && (
                    <button type="button" disabled className={PRIMARY}>
                        Almost ready…
                    </button>
                )}
                {offered && !mine && !almost && (
                    <Visitor
                        connected={Boolean(address)}
                        name={name}
                        restoring={restoring}
                        onConnect={() => void connect().then(() => setAsked(true))}
                    />
                )}
                {error && (
                    <p role="alert" className="text-base font-semibold text-[#ffb7a4]">
                        {error}
                    </p>
                )}

                {now.state === "minted" && (
                    <div className="flex flex-col gap-x-6 gap-y-4 sm:flex-row sm:items-center">
                        <a
                            href={`${OBJKT_URL[NETWORK]}/tokens/${contract}/${now.tokenId}`}
                            target="_blank"
                            rel="noreferrer"
                            className={PRIMARY}
                        >
                            View on objkt
                        </a>
                        <a
                            href={
                                now.opHash
                                    ? `${TZKT_UI[NETWORK]}/${now.opHash}`
                                    : `${TZKT_UI[NETWORK]}/${contract}/tokens/${now.tokenId}`
                            }
                            target="_blank"
                            rel="noreferrer"
                            className={`inline-flex min-h-[44px] items-center self-start ${LINK}`}
                        >
                            View on TzKT
                        </a>
                    </div>
                )}
                {/* The card is dark in both themes, and so is what stands on it. */}
                {now.state === "minted" && mine && <div className="dark max-w-md">{share}</div>}
            </div>

            {waiting && (
                <Every
                    seconds={(LOOKS.find((l) => waited < l.untilMs) ?? LOOKS[2]).seconds}
                    run={() => void look()}
                />
            )}
            {again && !busy && <Every seconds={AGAIN[again]} run={() => void send()} />}
        </section>
    );
}

function Status({
    state,
    mine,
    name,
    needed,
    slow,
}: {
    state: ClaimState;
    mine: boolean;
    name: string;
    needed: number;
    slow: boolean;
}) {
    switch (state.state) {
        case "queued":
        case "minting":
            if (slow) {
                return mine ? (
                    <p>
                        This is taking longer than usual, but your card is still coming. You can
                        close this page.
                    </p>
                ) : (
                    <p>This is taking longer than usual, but the card is still coming.</p>
                );
            }
            return (
                <p>
                    {mine
                        ? "Hang tight, it's on its way to your wallet."
                        : `It's on its way to ${name}.`}
                </p>
            );
        case "minted":
            return (
                <p>
                    {mine
                        ? "Your Genuary 2027, on Tezos forever. Now go show it off."
                        : `${name}'s Genuary 2027, on Tezos forever.`}
                </p>
            );
        case "settling":
            return (
                <p>
                    {mine
                        ? "We're adding your last January stamps. Stay here and we'll claim it for you."
                        : "The last January stamps are going on. Claiming opens right after."}
                </p>
            );
        case "draw":
            return (
                <p>
                    {mine
                        ? "We're waiting on the Day 31 draw. Stay here and we'll claim your card as soon as it's done."
                        : "Claiming opens right after the Day 31 draw."}
                </p>
            );
        case "short":
            return (
                <p>
                    Cards with <StampsNeeded stamps={needed} /> stamps can be claimed as NFTs.
                    Thanks for playing.
                </p>
            );
        default:
            return null;
    }
}

/** The name that goes on the card, and the press that signs for it and claims. */
function NameForm({
    field,
    typed,
    suggested,
    busy,
    onType,
    onSubmit,
}: {
    field: React.RefObject<HTMLInputElement | null>;
    typed: string;
    suggested: string;
    busy: "signing" | "claiming" | null;
    onType: (typed: string) => void;
    onSubmit: () => void;
}) {
    const id = useId();
    const wrong = cardName(typed) === null;
    return (
        <form
            className="max-w-xl space-y-5"
            onSubmit={(e) => {
                e.preventDefault();
                onSubmit();
            }}
        >
            <div className="space-y-2">
                <label htmlFor={id} className="block text-base font-semibold text-white">
                    Name on your card
                </label>
                <input
                    ref={field}
                    id={id}
                    type="text"
                    value={typed}
                    onChange={(e) => onType(e.target.value)}
                    placeholder={suggested}
                    readOnly={busy !== null}
                    autoComplete="nickname"
                    autoCapitalize="off"
                    spellCheck={false}
                    enterKeyHint="go"
                    aria-invalid={wrong}
                    aria-describedby={`${wrong ? `${id}-wrong ` : ""}${id}-hint`}
                    className={`block min-h-[52px] w-full rounded-md border bg-[#0d0e11] px-4 text-lg text-white placeholder:text-[#9aa2b1] ${wrong ? "border-[#ffb7a4]" : "border-white/60"} ${FOCUS}`}
                />
                {wrong && (
                    <p
                        id={`${id}-wrong`}
                        role="alert"
                        className="text-base font-semibold text-[#ffb7a4]"
                    >
                        {NAME_RULE}
                    </p>
                )}
                <p id={`${id}-hint`} className="text-pretty text-sm text-[#d5d9e2]">
                    This goes on your NFT for good, so make it the one you want.
                </p>
            </div>
            <button type="submit" disabled={busy !== null} className={PRIMARY}>
                {busy === "signing"
                    ? "Sign in your wallet…"
                    : busy === "claiming"
                      ? "Claiming…"
                      : "Claim my card"}
            </button>
        </form>
    );
}

/** What somebody sees who is not connected as the card's owner. */
function Visitor({
    connected,
    name,
    restoring,
    onConnect,
}: {
    connected: boolean;
    name: string;
    /** Which wallet is here is not known yet, so the space is kept and nothing is said. */
    restoring: boolean;
    onConnect: () => void;
}) {
    if (connected) {
        return (
            <p className="text-base font-semibold text-white">
                Is this your card? Switch to {name} to claim it.
            </p>
        );
    }
    return (
        <button
            type="button"
            onClick={onConnect}
            className={`${PRIMARY} ${restoring ? "invisible" : ""}`}
        >
            Connect and claim
        </button>
    );
}

/** Where each stamp of the burst flies, in card widths from the middle. */
const BURST = Array.from({ length: 14 }, (_, i) => {
    const angle = (i / 14) * Math.PI * 2 + (i % 2 ? 0.22 : 0);
    const reach = i % 2 ? 0.62 : 0.8;
    return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach, turn: i % 2 ? 190 : -150 };
});

/** The card as it will be on its token. It lands with its own stamps flying off it. */
function Picture({
    card,
    owner,
    working,
    landed,
    resting,
}: {
    card: ClaimedCard;
    /** Whose it is, for a card with no name on it. */
    owner: string;
    working: boolean;
    landed: boolean;
    resting: boolean;
}) {
    // Drawn in the browser: a full card is 220 KB of shapes from 2 KB of record.
    const [src, setSrc] = useState<string | null>(null);
    useEffect(() => {
        setSrc(`data:image/svg+xml,${encodeURIComponent(renderCard(card))}`);
    }, [card]);
    const { days, made, collected, gold } = cardTally(card);

    return (
        <div className="relative mx-auto w-full max-w-md [container-type:inline-size] lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:max-w-lg">
            {landed && (
                <div aria-hidden className="pointer-events-none absolute inset-0">
                    {BURST.map(({ x, y, turn }, i) => {
                        const stamp = card.stamps[i % card.stamps.length];
                        return (
                            <span
                                key={i}
                                className="claim-burst absolute left-1/2 top-1/2 block w-[16cqw]"
                                style={
                                    {
                                        "--x": `${x * 100}cqw`,
                                        "--y": `${y * 100}cqw`,
                                        "--turn": `${turn}deg`,
                                    } as React.CSSProperties
                                }
                            >
                                <StampArt {...stamp} />
                            </span>
                        );
                    })}
                </div>
            )}
            <div
                className={`relative aspect-square overflow-hidden rounded-xl bg-[#15171b] shadow-2xl shadow-black/70 transition-transform duration-500 ${resting ? "" : "-rotate-2"} ${landed ? "claim-land" : ""} ${working ? "claim-working" : ""}`}
            >
                {src && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={src}
                        width={1200}
                        height={1200}
                        className="h-full w-full motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-500"
                        alt={`${cardTitle(card.name || owner)}: ${days} of 31 days, ${made} made, ${collected} collected, ${gold} of them on the day.`}
                    />
                )}
            </div>
        </div>
    );
}
