/**
 * The jury's vote on the site: who gets in, what a ballot has to be to count, what
 * the grand prize can go to, what a juror can see, and finding a way around it all.
 *
 * Run: npx tsx src/lib/genuary-jury.test.ts
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { InMemorySigner } from "@taquito/signer";
import { b58Encode, PrefixV2 } from "@taquito/utils";
import { NextRequest } from "next/server";
import { resetRedisClientForTesting } from "./cache";
import { CONTRACTS } from "./config";
import { computeJuryTally, GENUARY_START_ISO } from "./genuary-draw-core.mjs";
import {
    ballotJson,
    ballotMessage,
    filterEligibleAwardEntries,
    formatSignedMessage,
    pickedGenerators,
} from "./genuary-jury-core";
import {
    awardPhase,
    currentAward,
    timeLeft,
    type JuryDesk,
    type JuryPiece,
} from "./genuary-jury-desk";
import {
    cleared,
    daysOf,
    EVERYTHING,
    isNarrowed,
    viewPieces,
    type View,
} from "./genuary-jury-list";
import { GENUARY_AWARDS } from "./genuary";
import {
    addBlockedGenerator,
    addJuror,
    getAllSaves,
    getAuditLog,
    getAwardBallots,
    hsetFields,
    ballotsKeyForAward,
    GENUARY_STORE_KEYS,
    removeJuror,
    resetGenuaryStoreForTesting,
} from "./genuary-store";
import { messageBytes } from "./signed-message";

const hash = (seed: string, n: number) => createHash("sha256").update(seed).digest().subarray(0, n);
const generatorOf = (day: number) => b58Encode(hash(`piece ${day}`, 20), PrefixV2.ContractHash);
const ARTIST = b58Encode(hash("artist", 20), PrefixV2.Ed25519PublicKeyHash);

const DAY = 86_400_000;
const START = Date.parse(GENUARY_START_ISO);
const at = (day: number, hour = 12) => START + (day - 1) * DAY + hour * 3_600_000;
const noon = (day: number) => new Date(at(day)).toISOString();

/** Time runs on from where a test puts it, fast enough that the indexer's pacing is over at once. */
const PACE = 50;
const RealDate = Date;
const realTimeout = globalThis.setTimeout;
let clock = at(8);
let set = { clock, since: RealDate.now() };
function now() {
    if (set.clock !== clock) set = { clock, since: RealDate.now() };
    return clock + (RealDate.now() - set.since) * PACE;
}
globalThis.Date = class extends RealDate {
    constructor(...args: unknown[]) {
        super(...((args.length ? args : [now()]) as [number]));
    }
    static now = now;
} as DateConstructor;
globalThis.setTimeout = ((fn: () => void, ms = 0) =>
    realTimeout(fn, ms / PACE)) as typeof setTimeout;

const ROUTER = "KT1LWD8kiuyVzkSUAHKVovw6ymsjHcKykADc";
const FACTORY = "KT1H3z4fA7vB9qxeMXWEhtrr9SNdpg6jejf4";
Object.assign(CONTRACTS, { router: ROUTER });
const PIECES = Array.from({ length: 31 }, (_, i) => ({ day: i + 1, address: generatorOf(i + 1) }));
/** Who made a piece, where it isn't ARTIST. */
const makers = new Map<string, string>();

/** TzKT for an event with a piece a day. */
globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const { pathname: path, searchParams: q } = url;
    const of = PIECES.find((p) => path.includes(p.address));
    const doc = (day: number) =>
        Buffer.from(JSON.stringify({ name: `Piece ${day}`, tags: ["genuary27"] })).toString("hex");
    if (path === "/v1/head") return Response.json({ level: 1_000_000 });
    if (path === `/v1/contracts/${ROUTER}/storage`) return Response.json({ factories: [FACTORY] });
    if (path === "/v1/contracts" && q.get("creator") === FACTORY && q.get("offset") !== "200") {
        return Response.json(
            PIECES.filter((p) => at(p.day) <= clock).map((p) => ({
                address: p.address,
                firstActivityTime: noon(p.day),
                lastActivityTime: noon(p.day),
            })),
        );
    }
    if (path === "/v1/blocks") {
        const from = Date.parse(q.get("timestamp.ge") ?? "");
        return Response.json(
            from <= clock ? [{ level: from / 6000, hash: "B", timestamp: "" }] : [],
        );
    }
    if (of && path.includes("/bigmaps/metadata/")) return Response.json({ value: doc(of.day) });
    if (of && q.get("path") === "administrator") {
        return Response.json(makers.get(of.address) ?? ARTIST);
    }
    if (of && q.get("path") === "art.code_sealed") return Response.json(true);
    if (of) return new Response(null, { status: 204 });
    return Response.json([]);
}) as typeof fetch;

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
    resetGenuaryStoreForTesting();
    resetRedisClientForTesting();
    makers.clear();
    // The queue for the indexer empties before time goes back.
    await new Promise((r) => realTimeout(r, 10));
    clock = at(8);
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
}

interface Wallet {
    readonly address: string;
    readonly publicKey: string;
    readonly sign: (message: string) => Promise<string>;
}

async function wallet(seed: string): Promise<Wallet> {
    const signer = new InMemorySigner(b58Encode(hash(seed, 32), PrefixV2.Ed25519Seed));
    return {
        address: await signer.publicKeyHash(),
        publicKey: await signer.publicKey(),
        sign: async (message) => (await signer.sign(messageBytes(message))).prefixSig,
    };
}

async function main() {
    const session = await import("../app/api/genuary/jury/session/route");
    const desk = await import("../app/api/genuary/jury/route");
    const ballots = await import("../app/api/genuary/jury/ballots/route");
    const saves = await import("../app/api/genuary/jury/saves/route");
    const call = await import("../app/api/genuary/jury/call/route");

    const [ANN, BEN, CAT, EVE] = await Promise.all(["ann", "ben", "cat", "eve"].map(wallet));

    function ask(path: string, body?: unknown, cookie?: string) {
        return new NextRequest(`https://aleatory.test/api/genuary/jury${path}`, {
            method: body === undefined ? "GET" : "POST",
            headers: { ...(cookie ? { cookie } : {}), "Content-Type": "application/json" },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
    }

    /** Signs a wallet in the way the page does. The cookie, or what was refused. */
    async function enter(who: Wallet, as: Wallet = who) {
        const { nonce, message } = await (await session.GET(ask("/session"))).json();
        const res = await session.POST(
            ask("/session", {
                wallet: as.address,
                nonce,
                publicKey: who.publicKey,
                signature: await who.sign(message),
            }),
        );
        const set = res.headers.get("set-cookie") ?? "";
        return { status: res.status, cookie: set.split(";")[0], set, nonce, message };
    }

    const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

    /** A signed ballot, as the page posts it. */
    async function ballot(who: Wallet, award: string, days: number[]) {
        const ranking = days.map(generatorOf);
        const signedAt = new Date().toISOString();
        const json = ballotJson({ award, juror: who.address, ranking, signedAt });
        const signature = await who.sign(ballotMessage(signedAt, award, sha(json)));
        const { publicKey } = who;
        return { award, ranking, signedAt, publicKey, signature, ballotJson: json };
    }

    const cast = (cookie: string, body: unknown) => ballots.POST(ask("/ballots", body, cookie));
    const save = (cookie: string, day: number, saved = true) =>
        saves.POST(ask("/saves", { generator: generatorOf(day), saved }, cookie));
    const read = async (cookie: string): Promise<JuryDesk> =>
        (await desk.GET(ask("", undefined, cookie))).json();

    /** A published pick, as the console writes one. */
    const publish = (award: string, day: number, also: number[] = []) =>
        hsetFields(GENUARY_STORE_KEYS.picks, {
            [award]: {
                generator: generatorOf(day),
                wallet: ARTIST,
                announcement: "Note",
                publishedAt: new Date().toISOString(),
                ...(also.length
                    ? {
                          splitWinners: [day, ...also].map((d) => ({
                              generator: generatorOf(d),
                              wallet: ARTIST,
                          })),
                      }
                    : {}),
            },
        });

    console.log("\nGenuary jury\n");

    await test("a ballot's text and its message are exactly what the console checks", () => {
        const signedAt = "2027-01-09T12:00:00.000Z";
        const json = ballotJson({
            award: "week-1",
            juror: "tz1",
            ranking: ["KT1"],
            signedAt,
        });
        assert.equal(
            json,
            '{"award":"week-1","juror":"tz1","ranking":["KT1"],"signedAt":"2027-01-09T12:00:00.000Z"}',
        );
        assert.equal(
            ballotMessage(signedAt, "week-1", "abc"),
            "Tezos Signed Message: aleatory.art 2027-01-09T12:00:00.000Z Genuary ballot week-1 abc",
        );
        assert.match(formatSignedMessage(signedAt, "x"), /^Tezos Signed Message: aleatory\.art /);
    });

    await test("one signature opens the page for a seated juror, and only for them", async () => {
        await addJuror(ANN.address);
        const ann = await enter(ANN);
        assert.equal(ann.status, 200);
        assert.match(ann.set, /HttpOnly/i);
        assert.match(ann.set, /SameSite=strict/i);
        assert.match(ann.set, /Path=\/api\/genuary\/jury/);
        assert.equal((await read(ann.cookie)).juror, ANN.address);

        const eve = await enter(EVE);
        assert.equal(eve.status, 403, "not on the jury");
        assert.equal(eve.cookie, "");
        assert.equal((await enter(EVE, ANN)).status, 401, "somebody else's signature");

        const nobody = await desk.GET(ask(""));
        assert.equal(nobody.status, 401);
        assert.deepEqual(await nobody.json(), {
            error: "This page is for the Genuary jury. Connect your jury wallet to vote.",
        });
    });

    await test("a sign-in message works once, for ten minutes", async () => {
        await addJuror(ANN.address);
        const { nonce, message } = await enter(ANN);
        const again = async (n: string, m: string) =>
            session.POST(
                ask("/session", {
                    wallet: ANN.address,
                    nonce: n,
                    publicKey: ANN.publicKey,
                    signature: await ANN.sign(m),
                }),
            );
        assert.equal((await again(nonce, message)).status, 401, "used");
        const late = await (await session.GET(ask("/session"))).json();
        clock = now() + 11 * 60_000;
        assert.equal((await again(late.nonce, late.message)).status, 401, "expired");
    });

    await test("a session ends after eight hours, on signing out, and with the seat", async () => {
        await addJuror(ANN.address);
        const status = async (cookie: string) =>
            (await desk.GET(ask("", undefined, cookie))).status;
        const first = await enter(ANN);
        clock = now() + 8 * 3_600_000 + 600_000;
        assert.equal(await status(first.cookie), 401);

        const second = await enter(ANN);
        assert.equal(await status(second.cookie), 200);
        await session.DELETE(ask("/session", {}, second.cookie));
        assert.equal(await status(second.cookie), 401);

        const third = await enter(ANN);
        await removeJuror(ANN.address);
        assert.equal(await status(third.cookie), 401);
        assert.equal((await cast(third.cookie, await ballot(ANN, "week-1", [1]))).status, 401);
        assert.deepEqual(await getAwardBallots("week-1"), {});
    });

    await test("three jurors vote, one changes it, and the last signed ballot is the one kept", async () => {
        for (const j of [ANN, BEN, CAT]) await addJuror(j.address);
        const [a, b, c] = await Promise.all([ANN, BEN, CAT].map((j) => enter(j)));
        assert.equal((await cast(a.cookie, await ballot(ANN, "week-1", [1, 2, 3]))).status, 200);
        assert.equal((await cast(b.cookie, await ballot(BEN, "week-1", [2, 1, 4]))).status, 200);
        assert.equal((await cast(c.cookie, await ballot(CAT, "week-1", [5, 6, 7]))).status, 200);
        clock = now() + 60_000;
        assert.equal((await cast(c.cookie, await ballot(CAT, "week-1", [4, 6, 7]))).status, 200);

        const kept = await getAwardBallots("week-1");
        assert.deepEqual(kept[CAT.address].ranking, [4, 6, 7].map(generatorOf));
        const tally = computeJuryTally({
            ballots: Object.values(kept),
            entries: PIECES.slice(0, 7).map((p) => ({
                address: p.address,
                name: "",
                creators: [ARTIST],
            })),
        });
        assert.deepEqual(tally.tiedEntries.sort(), [generatorOf(1), generatorOf(2)].sort());

        const log = (await getAuditLog()).filter((e) => e.action === "ballot.submit");
        assert.equal(log.length, 4);
        assert.equal(log[0].target, "Week 1");
        assert.deepEqual(
            (log[0].before as { ranking: string[] }).ranking,
            [5, 6, 7].map(generatorOf),
        );
    });

    await test("a juror sees their own vote and nobody else's", async () => {
        for (const j of [ANN, BEN]) await addJuror(j.address);
        const [a, b] = await Promise.all([ANN, BEN].map((j) => enter(j)));
        await cast(a.cookie, await ballot(ANN, "week-1", [1, 2, 3]));
        await save(a.cookie, 6);
        const answer = JSON.stringify(await read(b.cookie));
        assert.ok(!answer.includes(ANN.address));
        const seen = JSON.parse(answer) as JuryDesk;
        assert.deepEqual(seen.ballots, {});
        assert.deepEqual(seen.saves, []);
        assert.equal(seen.pieces.length, 8);
        assert.deepEqual(
            (await read(a.cookie)).ballots["week-1"]?.ranking,
            [1, 2, 3].map(generatorOf),
        );
    });

    await test("a ballot has to be signed by its juror, for exactly what it says", async () => {
        for (const j of [ANN, BEN]) await addJuror(j.address);
        const a = await enter(ANN);
        const good = await ballot(ANN, "week-1", [1, 2, 3]);
        const refused = async (body: unknown, why: string, status = 401) => {
            const res = await cast(a.cookie, body);
            assert.equal(res.status, status, why);
        };
        await refused(
            { ...good, ranking: [2, 1, 3].map(generatorOf) },
            "picks swapped after signing",
        );
        await refused(
            { ...good, ballotJson: good.ballotJson.replace(generatorOf(1), generatorOf(4)) },
            "text swapped after signing",
        );
        await refused(await ballot(BEN, "week-1", [1, 2, 3]), "another juror's ballot");
        const forged = await ballot(ANN, "week-1", [1, 2, 3]);
        await refused(
            { ...forged, publicKey: EVE.publicKey, signature: await EVE.sign("x") },
            "another wallet's signature",
        );
        await refused({ ...good, signature: "" }, "no signature");
        await refused({ ...good, ballotJson: "null" }, "no ballot");
        await refused(await ballot(ANN, "week-1", []), "no picks", 400);
        await refused(await ballot(ANN, "week-1", [1, 1]), "one piece twice", 400);
        await refused(await ballot(ANN, "week-1", [1, 2, 3, 4]), "four picks", 400);
        await refused(await ballot(ANN, "week-1", [1, 2]), "two picks of three", 400);
        await refused(await ballot(ANN, "week-9", [1]), "no such award", 400);
        assert.deepEqual(await getAwardBallots("week-1"), {});
    });

    await test("a vote counts from the minute voting opens to the minute it closes", async () => {
        await addJuror(ANN.address);
        const status = async (time: number, award = "week-1") => {
            clock = time;
            const { cookie } = await enter(ANN);
            return (await cast(cookie, await ballot(ANN, award, [1, 2, 3]))).status;
        };
        assert.equal(await status(at(8, 0) - 600_000), 409);
        assert.equal(await status(at(8, 0)), 200);
        assert.equal(await status(at(11, 0) - 600_000), 200);
        assert.equal(await status(at(11, 0)), 409);
    });

    await test("only the week's own eligible pieces can be picked", async () => {
        await addJuror(ANN.address);
        await addJuror(BEN.address);
        const { cookie } = await enter(ANN);
        const status = async (days: number[]) =>
            (await cast(cookie, await ballot(ANN, "week-1", days))).status;
        assert.equal(await status([1, 4, 8]), 409, "next week's");
        assert.equal(await status([1, 4, 20]), 409, "not made yet");
        await addBlockedGenerator(generatorOf(2), "Copied");
        assert.equal(await status([1, 4, 2]), 409, "blocked");
        makers.set(generatorOf(3), BEN.address);
        resetRedisClientForTesting();
        assert.equal(await status([1, 4, 3]), 409, "a juror's own piece");
        assert.equal(await status([1, 4, 5]), 200);
        const pieces = (await read(cookie)).pieces.map((p) => p.address);
        assert.ok(!pieces.includes(generatorOf(2)) && !pieces.includes(generatorOf(3)));
    });

    await test("a week with fewer than three pieces takes a pick for each", async () => {
        await addJuror(ANN.address);
        for (const day of [3, 4, 5, 6, 7]) await addBlockedGenerator(generatorOf(day), "Copied");
        const { cookie } = await enter(ANN);
        const status = async (days: number[]) =>
            (await cast(cookie, await ballot(ANN, "week-1", days))).status;
        assert.equal(await status([1]), 400);
        assert.equal(await status([2, 1]), 200);
    });

    await test("a stored vote with fields the ballot doesn't have reads as its picks", async () => {
        await addJuror(ANN.address);
        const ranking = [1, 2, 3].map(generatorOf);
        const signedAt = new Date(now()).toISOString();
        await hsetFields(ballotsKeyForAward("week-1"), {
            [ANN.address]: { ranking, conflicts: [generatorOf(4)], signature: "sig", signedAt },
        });
        const { cookie } = await enter(ANN);
        assert.deepEqual((await read(cookie)).ballots["week-1"], { ranking, signedAt });
        const changed = await cast(cookie, await ballot(ANN, "week-1", [4, 5, 6]));
        assert.equal(changed.status, 200);
    });

    await test("a juror stars as many as they like until the grand prize vote closes, and nobody else hears", async () => {
        for (const j of [ANN, BEN]) await addJuror(j.address);
        clock = at(1);
        let { cookie } = await enter(ANN);
        assert.equal((await save(cookie, 1)).status, 200);
        assert.equal((await save(cookie, 2)).status, 409, "not made yet");
        clock = at(8);
        ({ cookie } = await enter(ANN));
        for (const day of [2, 3, 4, 5, 5]) assert.equal((await save(cookie, day)).status, 200);
        assert.equal((await save(cookie, 1, false)).status, 200);
        assert.deepEqual((await getAllSaves())[ANN.address], [2, 3, 4, 5].map(generatorOf));
        assert.deepEqual((await read((await enter(BEN)).cookie)).saves, []);
        assert.ok(!JSON.stringify(await getAuditLog()).includes(generatorOf(2)), "off the record");

        clock = at(36);
        ({ cookie } = await enter(ANN));
        assert.equal((await save(cookie, 20)).status, 200, "the vote is on");
        clock = Date.parse(GENUARY_AWARDS[4].votingEndIso);
        ({ cookie } = await enter(ANN));
        assert.equal((await save(cookie, 21)).status, 409, "the vote is over");
    });

    await test("the grand prize can go to any eligible piece of the month", async () => {
        for (const j of [ANN, BEN]) await addJuror(j.address);
        await publish("week-1", 1, [2]);
        await publish("week-2", 8);
        await addBlockedGenerator(generatorOf(12), "Copied");
        makers.set(generatorOf(13), BEN.address);
        clock = at(36);
        const { cookie } = await enter(ANN);
        const seen = await read(cookie);
        assert.equal(seen.pieces.length, 29);
        assert.deepEqual(seen.weekWon, {
            [generatorOf(1)]: "Week 1",
            [generatorOf(2)]: "Week 1",
            [generatorOf(8)]: "Week 2",
        });
        assert.deepEqual(seen.saves, []);
        const status = async (days: number[]) =>
            (await cast(cookie, await ballot(ANN, "grand", days))).status;
        assert.equal(await status([30, 9, 17]), 200, "no winner and no star among them");
        assert.equal(await status([1, 8, 9]), 200, "winners with them");
        assert.equal(await status([1, 9, 12]), 409, "blocked");
        assert.equal(await status([1, 9, 13]), 409, "a juror's own piece");
    });

    await test("what a pick names, and what a ballot can hold", () => {
        assert.deepEqual(pickedGenerators({ generator: "A", declined: true }), []);
        assert.deepEqual(
            pickedGenerators({
                generator: "A",
                splitWinners: [{ generator: "A" }, { generator: "B" }],
            }),
            ["A", "B"],
        );
        const entry = (address: string, day: number, creators = ["w"]) => ({
            address,
            day,
            creators,
        });
        const list = [
            entry("A", 1),
            entry("B", 9),
            entry("D", 2),
            entry("E", 3, []),
            entry("F", 4, ["x"]),
        ];
        const eligible = (startDay: number, endDay: number) =>
            filterEligibleAwardEntries(
                list,
                { startDay, endDay },
                new Set(["D"]),
                new Set(["x"]),
            ).map((e) => e.address);
        assert.deepEqual(eligible(1, 7), ["A"]);
        assert.deepEqual(eligible(1, 31), ["A", "B"]);
    });

    await test("search, day, filter and sort find the same pieces together", () => {
        const piece = (
            address: string,
            name: string,
            artist: string,
            day: number,
            theme: string,
        ): JuryPiece => ({
            address,
            name,
            artists: [artist],
            wallets: [`tz1${address}`],
            day,
            theme,
            coverUrl: null,
            publishedIso: new Date(at(day, address.length)).toISOString(),
        });
        const list = [
            piece("KTa", "Étude 10", "zoe.tez", 2, "Pointillism"),
            piece("KTbb", "Etude 9", "Ana", 1, "City map"),
            piece("KTccc", "Night bus", "ana.tez", 1, "City map"),
        ];
        const names = (view: Partial<View>, passes = (_: JuryPiece) => true) =>
            viewPieces(list, { ...EVERYTHING, ...view }, passes).map((p) => p.address);
        assert.deepEqual(names({}), ["KTbb", "KTccc", "KTa"]);
        assert.deepEqual(names({ sort: "newest" }), ["KTa", "KTccc", "KTbb"]);
        assert.deepEqual(names({ sort: "title" }), ["KTbb", "KTa", "KTccc"], "9 before 10");
        assert.deepEqual(names({ sort: "artist" }), ["KTbb", "KTccc", "KTa"]);
        assert.deepEqual(names({ query: "etude" }), ["KTbb", "KTa"], "accents or none");
        assert.deepEqual(names({ query: " @ANA  city " }), ["KTbb", "KTccc"], "words in any order");
        assert.deepEqual(names({ query: "tz1ktc" }), ["KTccc"], "by wallet");
        assert.deepEqual(names({ query: "ana", day: 2 }), []);
        assert.deepEqual(
            names({ query: "ana", day: 1 }, (p) => p.address !== "KTbb"),
            ["KTccc"],
        );
        assert.deepEqual(daysOf(list), [
            { day: 1, theme: "City map" },
            { day: 2, theme: "Pointillism" },
        ]);

        const many = Array.from({ length: 60 }, (_, i) => piece(`KT${i}`, "", "", 1, ""));
        const dealt = (seed: number, of = many) =>
            viewPieces(of, { ...EVERYTHING, sort: "shuffle", seed }, () => true).map(
                (p) => p.address,
            );
        assert.deepEqual(dealt(1), dealt(1), "a shuffle keeps its order");
        assert.notDeepEqual(dealt(1), dealt(2), "and another press gives another");
        assert.deepEqual([...dealt(1)].sort(), many.map((p) => p.address).sort());
        assert.deepEqual(
            dealt(1).filter((a) => a !== "KT7"),
            dealt(
                1,
                many.filter((p) => p.address !== "KT7"),
            ),
            "a new piece moves nobody else",
        );
        const firsts = new Set(Array.from({ length: 200 }, (_, seed) => dealt(seed)[0]));
        assert.ok(firsts.size > 40, "every piece gets its turn at the top");

        const busy: View = { query: "x", filter: "saved", day: 3, sort: "title", seed: 4 };
        assert.ok(isNarrowed(busy) && !isNarrowed({ ...EVERYTHING, query: "  ", sort: "title" }));
        assert.deepEqual(cleared(busy), { ...EVERYTHING, sort: "title", seed: 4 });
    });

    await test("a jury wallet is told where to go, and any other wallet nothing", async () => {
        await addJuror(ANN.address);
        const heard = async (who: Wallet, time: number) => {
            clock = time;
            return (await (await call.GET(ask(`/call?wallet=${who.address}`))).json()).call;
        };
        assert.equal(await heard(ANN, at(5)), "watch");
        assert.equal(await heard(ANN, at(9)), "vote");
        assert.equal(await heard(EVE, at(9)), null);
        assert.equal(await heard(ANN, at(45)), null);
    });

    await test("one address can't hammer the routes", async () => {
        const res = async () => {
            const req = ask("/session");
            req.headers.set("x-nf-client-connection-ip", "192.0.2.1");
            return (await session.GET(req)).status;
        };
        for (let i = 0; i < 40; i++) assert.equal(await res(), 200);
        assert.equal(await res(), 429);
        // Asking again meanwhile doesn't put it off.
        for (let second = 5; second < 60; second += 5) {
            clock += 5_000;
            assert.equal(await res(), 429);
        }
        clock += 5_000;
        assert.equal(await res(), 200);
    });

    await test("the clock reads in days, hours and minutes, and opens on the vote that is on", () => {
        assert.equal(timeLeft(2 * DAY + 4 * 3_600_000), "2 days 4 hours");
        assert.equal(timeLeft(DAY), "1 day");
        assert.equal(timeLeft(3_600_000 + 60_000), "1 hour 1 minute");
        assert.equal(timeLeft(20_000), "1 minute");
        const [week1, week2] = GENUARY_AWARDS;
        assert.equal(awardPhase(week1, at(8, 0)), "open");
        assert.equal(currentAward(GENUARY_AWARDS, at(3)).id, week1.id);
        assert.equal(currentAward(GENUARY_AWARDS, at(9)).id, week1.id);
        assert.equal(currentAward(GENUARY_AWARDS, at(12)).id, week2.id);
        assert.equal(currentAward(GENUARY_AWARDS, at(60)).id, "grand");
    });

    console.log(`\n${passed} passed\n`);
}

main().then(
    () => process.exit(0),
    (err) => {
        console.error(err);
        process.exit(1);
    },
);
