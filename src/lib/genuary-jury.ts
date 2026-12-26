/**
 * The jury's side of the site: who is let in, what they see, and taking their
 * votes and saves. Everything is written to the store the console reads, which is
 * where votes are counted and picks are published.
 */
import { createHash, randomBytes } from "node:crypto";
import { fetchGenuaryEntries } from "./genuary-chain";
import { getGenuaryAwardsForWindow, type GenuaryAwardSchedule } from "./genuary";
import { eventWindowEndIso } from "./genuary-draw-core.mjs";
import {
    ballotMessage,
    countedSaves,
    filterEligibleAwardEntries,
    formatSignedMessage,
    grandShortlist,
    SAVES_PER_JUROR,
    weeklyWinners,
} from "./genuary-jury-core";
import { awardPhase, type CastBallot, type JuryCall, type JuryDesk } from "./genuary-jury-desk";
import { theaterPlaylist } from "./genuary-playlist";
import {
    appendAuditLog,
    claimTurn,
    getAllBallots,
    getAllPicks,
    getAllSaves,
    getEffectiveBlocklist,
    getEffectiveIneligibleSet,
    getGenuaryNow,
    getGenuaryStorePrefix,
    getGenuaryWindowStartIso,
    getJurors,
    hdelField,
    hgetField,
    hsetMissing,
    mutateSaves,
    setBallot,
    type StoredBallot,
} from "./genuary-store";
import { isMessageSignedBy } from "./message-signature";

export const JURY_COOKIE = "aleatory_jury";
export const JURY_SESSION_SECONDS = 8 * 60 * 60;
const NONCE_SECONDS = 10 * 60;

/** The answer to everybody who is not a signed-in juror, seated or not. */
export const JURY_ONLY = "This page is for the Genuary jury. Connect your jury wallet to vote.";

/** A refusal in words the juror can act on. */
export class JuryRefusal extends Error {
    constructor(
        message: string,
        readonly status: number,
    ) {
        super(message);
    }
}

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const nonceKey = (nonce: string) => `${getGenuaryStorePrefix()}jury:nonce:${nonce}`;
/** Only a hash of the cookie is kept, so reading the store lets nobody in. */
const sessionKey = (token: string) => `${getGenuaryStorePrefix()}jury:session:${sha256(token)}`;

/** A message for a wallet to sign once, to open its ballot. */
export async function openSignIn(): Promise<{ nonce: string; message: string }> {
    const nonce = randomBytes(16).toString("hex");
    const issuedAt = new Date().toISOString();
    await hsetMissing(
        [{ key: nonceKey(nonce), field: "asked", value: { issuedAt } }],
        NONCE_SECONDS,
    );
    return { nonce, message: signInMessage(issuedAt, nonce) };
}

function signInMessage(issuedAt: string, nonce: string): string {
    return formatSignedMessage(issuedAt, `Genuary jury sign-in ${nonce}`);
}

/** Lets a seated juror in. Answers the token for their cookie. */
export async function signIn(input: {
    readonly wallet: string;
    readonly nonce: string;
    readonly publicKey: string;
    readonly signature: string;
}): Promise<string> {
    const { wallet, nonce, publicKey, signature } = input;
    const asked = /^[a-f0-9]{32}$/.test(nonce)
        ? ((await hgetField(nonceKey(nonce), "asked")) as { issuedAt?: unknown } | null)
        : null;
    const issuedAt = asked?.issuedAt;
    const fresh =
        typeof issuedAt === "string" &&
        Date.now() - Date.parse(issuedAt) < NONCE_SECONDS * 1000 &&
        // One caller gets it, however many send it.
        (await claimTurn(`${nonceKey(nonce)}:used`, NONCE_SECONDS));
    if (!fresh) throw new JuryRefusal("That took a while. Press the button to sign again.", 401);

    const message = signInMessage(issuedAt, nonce);
    if (!isMessageSignedBy(wallet, message, { publicKey, signature })) {
        throw new JuryRefusal("That signature didn't work. Press the button to sign again.", 401);
    }
    if (!(await getJurors()).includes(wallet)) throw new JuryRefusal(JURY_ONLY, 403);

    const token = randomBytes(32).toString("base64url");
    const until = Date.now() + JURY_SESSION_SECONDS * 1000;
    await hsetMissing(
        [{ key: sessionKey(token), field: "juror", value: { wallet, until } }],
        JURY_SESSION_SECONDS,
    );
    return token;
}

/** The juror a cookie stands for. Their seat is read again every time, so losing it ends the session. */
export async function jurorOf(token: string | undefined): Promise<string | null> {
    if (!token) return null;
    const session = (await hgetField(sessionKey(token), "juror")) as {
        wallet?: unknown;
        until?: unknown;
    } | null;
    if (!session || typeof session.wallet !== "string") return null;
    if (!(Number(session.until) > Date.now())) return null;
    return (await getJurors()).includes(session.wallet) ? session.wallet : null;
}

export async function signOut(token: string | undefined): Promise<void> {
    if (token) await hdelField(sessionKey(token), "juror");
}

/** What /genuary asks of a wallet. */
export async function juryCall(wallet: string): Promise<JuryCall> {
    if (!(await getJurors()).includes(wallet)) return null;
    const now = getGenuaryNow().getTime();
    const phases = getGenuaryAwardsForWindow(getGenuaryWindowStartIso()).map((a) =>
        awardPhase(a, now),
    );
    if (phases.includes("open")) return "vote";
    return phases.includes("before") ? "watch" : null;
}

/** The entries an award's ballot may name, as they stand now. */
async function eligibleFor(award: GenuaryAwardSchedule, shortlist: ReadonlySet<string>) {
    const [scan, blocked, ineligible] = await Promise.all([
        fetchGenuaryEntries(),
        getEffectiveBlocklist(),
        getEffectiveIneligibleSet(),
    ]);
    if (scan.partial) throw new Error("the list of entries is incomplete");
    return filterEligibleAwardEntries(scan.entries, award, blocked, ineligible, shortlist);
}

function theAwards(): readonly GenuaryAwardSchedule[] {
    return getGenuaryAwardsForWindow(getGenuaryWindowStartIso());
}

/** Every eligible entry of the month, whichever week it is in. */
const WHOLE_MONTH = { startDay: 1, endDay: 31 } as const;

/** The ballot page of one juror. */
export async function readDesk(juror: string): Promise<JuryDesk> {
    const now = getGenuaryNow();
    const awards = theAwards();
    const [playlist, picks, saves, ballots, jurors, eligible] = await Promise.all([
        theaterPlaylist(),
        getAllPicks(),
        getAllSaves(),
        getAllBallots(),
        getJurors(),
        eligibleFor({ ...awards[0], ...WHOLE_MONTH }, new Set()),
    ]);
    const allowed = new Set(eligible.map((e) => e.address));
    const pieces = playlist.filter((p) => allowed.has(p.address)).sort((a, b) => a.day - b.day);

    const grand = awards.find((a) => a.id === "grand");
    const grandOpened = grand && awardPhase(grand, now.getTime()) !== "before";
    const shortlist = grandShortlist({ picks, saves, jurors: grandOpened ? jurors : [juror] });

    const own: Partial<Record<GenuaryAwardSchedule["id"], CastBallot>> = {};
    for (const { id } of awards) {
        const mine = ballots[id]?.[juror];
        if (mine) {
            const { ranking, conflicts, signedAt } = mine;
            own[id] = { ranking, conflicts, signedAt };
        }
    }

    return {
        juror,
        nowIso: now.toISOString(),
        savesEndIso: eventWindowEndIso(getGenuaryWindowStartIso()),
        awards,
        pieces,
        shortlist: pieces.filter((p) => shortlist.has(p.address)).map((p) => p.address),
        weeklyWinners: [...weeklyWinners(picks)],
        saves: (saves[juror] ?? []).filter((address) => allowed.has(address)),
        ballots: own,
    };
}

const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Takes a juror's signed ballot. The last one before voting closes is the one that counts. */
export async function castVote(
    juror: string,
    body: Readonly<Record<string, unknown>>,
): Promise<CastBallot> {
    const award = theAwards().find((a) => a.id === body.award);
    if (!award) throw new JuryRefusal("That isn't one of the jury's awards.", 400);
    const phase = awardPhase(award, getGenuaryNow().getTime());
    if (phase !== "open") {
        const when = phase === "before" ? "opens soon" : "is closed";
        throw new JuryRefusal(`Voting for ${award.label} ${when}.`, 409);
    }

    const ranking = strings(body.ranking);
    const conflicts = [...new Set(strings(body.conflicts))];
    if (ranking.length === 0 || ranking.length > 3 || new Set(ranking).size !== ranking.length) {
        throw new JuryRefusal("Pick up to three different pieces.", 400);
    }
    if (ranking.some((address) => conflicts.includes(address))) {
        throw new JuryRefusal("A piece you're sitting out can't be one of your picks.", 400);
    }

    const signedAt = text(body.signedAt).trim();
    const publicKey = text(body.publicKey).trim();
    const signature = text(body.signature).trim();
    const ballotJson = text(body.ballotJson);
    const badSignature = new JuryRefusal("That signature didn't work. Sign your vote again.", 401);
    if (!publicKey || !signature || !ballotJson || !Number.isFinite(Date.parse(signedAt))) {
        throw badSignature;
    }

    const [picks, saves, jurors] = await Promise.all([getAllPicks(), getAllSaves(), getJurors()]);
    const eligible = await eligibleFor(award, grandShortlist({ picks, saves, jurors }));
    const allowed = new Set(eligible.map((e) => e.address));
    if ([...ranking, ...conflicts].some((address) => !allowed.has(address))) {
        throw new JuryRefusal(
            `One of those pieces has left the ${award.label} ballot. Reload and pick again.`,
            409,
        );
    }

    let signed: Record<string, unknown>;
    try {
        signed = Object(JSON.parse(ballotJson)) as Record<string, unknown>;
    } catch {
        throw badSignature;
    }
    if (
        signed.award !== award.id ||
        signed.juror !== juror ||
        signed.signedAt !== signedAt ||
        !same(signed.ranking, ranking) ||
        !same(signed.conflicts, conflicts)
    ) {
        throw badSignature;
    }
    const message = ballotMessage(signedAt, award.id, sha256(ballotJson));
    if (!isMessageSignedBy(juror, message, { publicKey, signature })) throw badSignature;

    const before = (await getAllBallots())[award.id]?.[juror] ?? null;
    const ballot: StoredBallot = {
        ranking,
        conflicts,
        signature,
        publicKey,
        ballotJson,
        signedMessage: message,
        signedAt,
    };
    await setBallot(award.id, juror, ballot);
    await appendAuditLog({
        actor: juror,
        action: "ballot.submit",
        target: award.label,
        before,
        after: ballot,
    });
    return { ranking, conflicts, signedAt };
}

/** Puts an entry on the grand prize ballot for a juror, or takes it back. Rules 7.4. */
export async function saveForGrand(
    juror: string,
    generator: string,
    saved: boolean,
): Promise<string[]> {
    if (getGenuaryNow().getTime() >= Date.parse(eventWindowEndIso(getGenuaryWindowStartIso()))) {
        throw new JuryRefusal("Saving for the grand prize ended with the month.", 409);
    }
    const [picks, ballots, eligible] = await Promise.all([
        getAllPicks(),
        getAllBallots(),
        eligibleFor({ ...theAwards()[0], ...WHOLE_MONTH }, new Set()),
    ]);
    if (saved) {
        if (!eligible.some((e) => e.address === generator)) {
            throw new JuryRefusal("That piece isn't in the running.", 409);
        }
        if (Object.values(ballots).some((b) => b[juror]?.conflicts.includes(generator))) {
            throw new JuryRefusal("You're sitting this piece out.", 409);
        }
    }

    const winners = weeklyWinners(picks);
    const { before, after } = await mutateSaves(juror, (current) => {
        if (current.includes(generator) === saved) return null;
        const next = saved
            ? [...current, generator]
            : current.filter((address) => address !== generator);
        if (saved && countedSaves(next, winners).length > SAVES_PER_JUROR) {
            throw new JuryRefusal(
                `You've saved ${SAVES_PER_JUROR}. Take one back to save another.`,
                409,
            );
        }
        return next;
    });
    if (before !== after) {
        await appendAuditLog({
            actor: juror,
            action: saved ? "grand.save" : "grand.unsave",
            target: generator,
            before,
            after,
        });
    }
    return after;
}
