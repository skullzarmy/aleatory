/**
 * Claiming a stamp card: the record a token carries and the program that draws
 * it, when a card is final, whose signature claims it, and what a press answers.
 *
 * Run: npx tsx src/lib/genuary-claims.test.ts
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { InMemorySigner } from "@taquito/signer";
import { b58Encode, PrefixV2 } from "@taquito/utils";
import deployed from "../../contract/deployments/shadownet.json";
import { CONTRACTS } from "./config";
import { GENUARY_DAYS } from "./genuary";
import { cardName, cardTally, cardTitle, readCardRecord, renderCard } from "./genuary-card-art";
import { writeCardRecord } from "./genuary-card-record";
import { claimMessage, SIGNED_FOR_MS, type SignedName } from "./genuary-claim-message";
import { eventWindowEndIso, GENUARY_START_ISO } from "./genuary-draw-core.mjs";
import { earnedStamps, stampCard, type StampEntry } from "./genuary-stamps";
import {
    addBlockedGenerator,
    resetGenuaryStoreForTesting,
    setDrawResultForTesting,
    setSimulatedStoreFailureForTesting,
} from "./genuary-store";
import { messageBytes } from "./signed-message";

const bytes = (seed: string, n: number) =>
    createHash("sha256").update(seed).digest().subarray(0, n);
const generatorOf = (day: number) =>
    b58Encode(bytes(`generator ${day}`, 20), PrefixV2.ContractHash);
const operation = (id: string) => b58Encode(bytes(id, 32), PrefixV2.OperationHash);
const WALLETS = [
    PrefixV2.Ed25519PublicKeyHash,
    PrefixV2.Secp256k1PublicKeyHash,
    PrefixV2.P256PublicKeyHash,
    PrefixV2.BLS12_381PublicKeyHash,
].map((prefix, i) => b58Encode(bytes(`wallet ${i}`, 20), prefix));
const [ALICE, BOB, CAROL, ARTIST] = WALLETS;
const NAME = "Alice B. O'Hara-9";
/** The longest a name can be, in the widest letters. */
const WIDE = "W".repeat(24);

const START = Date.parse(GENUARY_START_ISO);
const END = Date.parse(eventWindowEndIso(GENUARY_START_ISO));
const DAY = 86_400_000;
const noon = (day: number) => new Date(START + (day - 1) * DAY + DAY / 2).toISOString();

/**
 * Time, set where a test needs it and fast enough that a retry's wait is over at
 * once. It only goes forward: the reader of the indexer paces itself by it, and
 * would wait for it to catch up.
 */
const PACE = 200;
const RealDate = Date;
const realTimeout = globalThis.setTimeout;
let clock = { from: 0, at: 0, pace: PACE };
const now = () => clock.at + (RealDate.now() - clock.from) * clock.pace;
function setClock(at: number, pace = PACE) {
    clock = { from: RealDate.now(), at, pace };
    globalThis.Date = class extends RealDate {
        constructor(...args: unknown[]) {
            super(...((args.length ? args : [now()]) as [number]));
        }
        static now = now;
    } as DateConstructor;
    globalThis.setTimeout = ((fn: () => void, ms = 0) =>
        realTimeout(fn, ms / pace)) as typeof setTimeout;
}

/** The indexer's pacer holds its last slot by the clock, so the slot has to end before time goes back. */
const paceEnds = () => new Promise((resolve) => realTimeout(resolve, 10));

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
}

/** A card with every kind of stamp on it. */
function fullCard(wallet: string, days = GENUARY_DAYS) {
    const all = Array.from({ length: days }, (_, i) => i + 1);
    const entries = all.flatMap((day): StampEntry[] => [
        {
            address: generatorOf(day),
            name: `Day ${day}`,
            day,
            sealedAt: noon(day),
            creators: [ARTIST],
        },
        ...(day % 3 === 0
            ? [
                  {
                      address: generatorOf(100 + day),
                      name: "Mine",
                      day,
                      sealedAt: noon(day),
                      creators: [wallet],
                  },
              ]
            : []),
    ]);
    return stampCard({
        wallet,
        windowStartIso: GENUARY_START_ISO,
        entries,
        emailedDays: all.filter((day) => day % 5 === 0),
        collects: Object.fromEntries(
            all
                .filter((day) => day % 4 !== 0)
                .map((day) => [
                    generatorOf(day),
                    {
                        tokenId: "0",
                        seed: operation(`mint ${day}`),
                        at: noon(day % 2 ? day : Math.min(day + 1, GENUARY_DAYS)),
                    },
                ]),
        ),
    });
}

/**
 * TzKT's answers for an event of `entries` days, one entry a day, whose pieces
 * ALICE minted, each on its day. `head` is how far the chain has got.
 */
const ROUTER = "KT1LWD8kiuyVzkSUAHKVovw6ymsjHcKykADc";
const FACTORY = "KT1H3z4fA7vB9qxeMXWEhtrr9SNdpg6jejf4";
const LEVEL_MS = 6_000;
const levelAt = (iso: string) => 1 + Math.floor((Date.parse(iso) - START) / LEVEL_MS);
const END_LEVEL = 1 + (END - START) / LEVEL_MS;

class FakeTzkt {
    head = END_LEVEL + 10;
    /** Who minted the pieces. */
    owner = ALICE;
    /** Paths that answer 503. */
    down: RegExp | null = null;
    /** Every generator was called in the newest block, so no scan can keep what it read. */
    busy = false;
    /** An entry ARTIST has just published, which no factory list names yet. */
    late: { day: number; address: string; sealed: boolean; tags: string[] } | null = null;
    constructor(readonly days: number) {}

    private readonly generators = () =>
        Array.from({ length: this.days }, (_, i) => ({ day: i + 1, address: generatorOf(i + 1) }));

    readonly fetch: typeof fetch = async (input) => {
        const url = new URL(String(input));
        const q = url.searchParams;
        const path = url.pathname;
        if (this.down?.test(path + url.search)) return new Response("", { status: 503 });
        const late = this.late ? [this.late] : [];
        const of = [...this.generators(), ...late].find((g) => path.includes(g.address));
        const page = <T>(rows: T[]) => {
            const offset = Number(q.get("offset") ?? 0);
            return Response.json(rows.slice(offset, offset + Number(q.get("limit") ?? 100)));
        };

        if (path === "/v1/head") return Response.json({ level: this.head });
        if (path.endsWith("/storage/history")) {
            return page([{ value: { factories: [FACTORY], marketplace: "KT1market" } }]);
        }
        if (path === `/v1/contracts/${ROUTER}/storage`) {
            return Response.json({ factories: [FACTORY], marketplace: "KT1market" });
        }
        if (path === "/v1/contracts" && q.get("creator") === FACTORY) {
            return page(
                this.generators().map(({ address, day }) => ({
                    address,
                    firstActivityTime: noon(day),
                    lastActivityTime: noon(day),
                    lastActivity: this.busy ? this.head : levelAt(noon(day)),
                    sealed: true,
                    administrator: ARTIST,
                })),
            );
        }
        if (path === "/v1/blocks") {
            const from = levelAt(q.get("timestamp.ge") ?? "");
            return page(
                from <= this.head ? [{ level: from, hash: `B${from}`, timestamp: "" }] : [],
            );
        }
        const content = (day: number) => {
            const doc = JSON.stringify({ name: `Day ${day}`, tags: ["genuary2027"] });
            return Buffer.from(doc).toString("hex");
        };
        if (path === "/v1/bigmaps/updates") {
            const asked = q.get("contract.in")?.split(",");
            return page(
                this.generators()
                    .filter((g) => asked?.includes(g.address))
                    .map(({ address, day }) => ({
                        level: levelAt(noon(day)),
                        path: "metadata",
                        contract: { address },
                        content: { key: "content", value: content(day) },
                    })),
            );
        }
        if (of && path.includes("/bigmaps/metadata/historical_keys/")) {
            return Response.json({ value: content(of.day) });
        }
        if (of && path.endsWith("/keys/content")) {
            const doc = JSON.stringify({ name: `Day ${of.day}`, tags: this.late?.tags });
            return Response.json({ value: Buffer.from(doc).toString("hex") });
        }
        if (of && path === `/v1/contracts/${of.address}`) {
            return Response.json({
                address: of.address,
                creator: { address: FACTORY },
                firstActivityTime: noon(of.day),
            });
        }
        if (path === "/v1/operations/originations") {
            return page(
                q.get("initiator") === ARTIST
                    ? late.map(({ address }) => ({
                          hash: operation("deploy"),
                          originatedContract: { address },
                      }))
                    : [],
            );
        }
        if (of && path.endsWith("/storage")) {
            const asked = q.get("path");
            if (asked === "administrator") return Response.json(ARTIST);
            if (asked === "art.code_sealed") {
                return Response.json(this.late?.address === of.address ? this.late.sealed : true);
            }
            return new Response(null, { status: 204 });
        }
        if (path === "/v1/contracts/events") {
            const wanted = (q.get("contract.in") ?? q.get("contract"))?.split(",");
            const buyer = q.get("payload.buyer");
            if (q.get("tag") !== "mint" || (q.get("payload.token_id") ?? "0") !== "0") {
                return page([]);
            }
            return page(
                this.generators()
                    .filter(
                        (g) => (wanted?.includes(g.address) ?? true) && (buyer ?? ALICE) === ALICE,
                    )
                    .map(({ address, day }) => ({
                        id: day,
                        level: levelAt(noon(day)),
                        timestamp: noon(day),
                        contract: { address },
                        transactionId: day,
                        payload: { buyer: this.owner, token_id: "0" },
                    }))
                    .filter(
                        (e) =>
                            e.level > Number(q.get("level.gt") ?? 0) &&
                            e.level <= Number(q.get("level.le") ?? Infinity),
                    ),
            );
        }
        if (path === "/v1/operations/transactions" && q.has("id.in")) {
            const ids = (q.get("id.in") ?? "").split(",").map(Number);
            return page(
                ids.map((id) => ({
                    id,
                    hash: operation(`mint ${id}`),
                    timestamp: noon(id),
                })),
            );
        }
        return page([]);
    };
}

/** Everything that reads the network or the deployed contracts, loaded once both stand in. */
async function load() {
    Object.assign(CONTRACTS, { router: ROUTER });
    Object.assign(deployed, { stampCard: b58Encode(bytes("cards", 20), PrefixV2.ContractHash) });
    const [desk, claims, ledger, stampCards, cache, route, entries] = await Promise.all([
        import("./genuary-claim-desk"),
        import("./genuary-claims"),
        import("./genuary-stamp-ledger"),
        import("./genuary-stamp-card"),
        import("./cache"),
        import("../app/api/genuary/claims/route"),
        import("./genuary-chain"),
    ]);
    return { ...desk, ...claims, ...ledger, ...stampCards, ...cache, ...route, ...entries };
}

async function main() {
    await test("a record reads back as the card it was written from, for every kind of wallet", () => {
        for (const wallet of WALLETS) {
            const card = fullCard(wallet);
            const read = readCardRecord(writeCardRecord(card, NAME));
            assert.equal(read.wallet, wallet);
            assert.equal(read.name, NAME);
            assert.equal(readCardRecord(writeCardRecord(card)).name, "");
            assert.deepEqual(read.stamps, earnedStamps(card));
            const tally = cardTally(read);
            assert.equal(tally.days, card.stampedDays);
            assert.equal(tally.made, card.madeCount);
            assert.equal(tally.collected, card.collectedCount);
            assert.equal(tally.gold, card.goldCount);
        }
    });

    await test("a record that is not exactly one card is refused", () => {
        const record = writeCardRecord(fullCard(ALICE, 8));
        /** The same card with these bytes where its name goes, `00` in the record above. */
        const named = (text: string, length = text.length) =>
            record.slice(0, 46) +
            Buffer.from([length]).toString("hex") +
            Buffer.from(text, "latin1").toString("hex") +
            record.slice(48);
        assert.equal(readCardRecord(named("Bob")).name, "Bob");
        for (const broken of [
            "",
            "0",
            "zz",
            record.toUpperCase(),
            record.slice(0, -2),
            `01${record.slice(2)}`,
            `0201${record.slice(4)}`,
            `020009${record.slice(6)}`,
            named("W".repeat(25)),
            named("Bob", 200),
            named("<b>"),
            named('"'),
            named("Bob\0"),
            named("Jos\xe9"),
            named(" Bob"),
            named("Bob  B"),
            named("..."),
            `${record}00`,
            `${record}ff`,
            `${record}40`,
        ]) {
            assert.throws(() => readCardRecord(broken), /not a card/, broken.slice(0, 12));
        }
    });

    await test("a name is up to 24 letters, numbers, spaces and . - ' and nothing else", () => {
        for (const [typed, name] of [
            ["skllz", "skllz"],
            ["  Pixel   Sushi \t Robot ", "Pixel Sushi Robot"],
            ["skllzrmy.tez", "skllzrmy.tez"],
            ["O\u2019Hara", "O'Hara"],
            ["7", "7"],
            [WIDE, WIDE],
            [` ${WIDE} `, WIDE],
            ["", ""],
            ["   ", ""],
            [`${WIDE}W`, null],
            ["-.-", null],
            ["'", null],
            ["Jos\u00e9", null],
            ["\u0430lice", null],
            ["a_b", null],
            ["a\u200bb", null],
            ["\u{1f600}", null],
            ["<svg>", null],
            ['a"b', null],
            ["a&b", null],
            ["a\\b", null],
            ["a/b", null],
        ] as const) {
            assert.equal(cardName(typed), name, JSON.stringify(typed));
        }
        assert.equal(cardTitle("skllz"), "skllz's Genuary Stamp Card");
        assert.equal(cardTitle(""), "Genuary 2027 Stamp Card");
        for (const name of ["<b>", " skllz", `${WIDE}W`]) {
            assert.throws(() => writeCardRecord(fullCard(ALICE, 7), name), /no card can carry/);
        }
    });

    await test("every name stays inside the card, clear of the day count", () => {
        const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-' ";
        for (const name of ["", "i", WIDE, ...(letters.match(/.{1,10}/g) ?? [])]) {
            const svg = renderCard({ wallet: ALICE, name: name.trim(), stamps: [] });
            assert.doesNotMatch(svg, /undefined|NaN/, name);
            const [, x, scale, glyphs] =
                svg.match(
                    /<g transform="translate\(([\d.]+) [\d.]+\) scale\(([\d.]+)\)" fill="none" stroke="#ffd873"[^>]*>(.*?)<\/g>/,
                ) ?? [];
            const last = Number(glyphs.match(/.*translate\(([\d.]+) 0\)/)?.[1]);
            assert.ok(Number(x) + (last + 10) * Number(scale) < 920, `${name} is too wide`);
        }
    });

    await test("a drawing holds nothing but shapes, whatever the record", () => {
        const svg = renderCard(readCardRecord(writeCardRecord(fullCard(ALICE), NAME)));
        assert.match(svg, /^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
        assert.doesNotMatch(svg, /<script|<foreignObject|<image|href=|\son\w+=|url\(http/i);
        assert.equal(svg, renderCard(readCardRecord(writeCardRecord(fullCard(ALICE), NAME))));
        assert.doesNotMatch(svg, /Alice|Hara/i);
    });

    await test("the program for the contract draws what the site draws", () => {
        const html = readFileSync("contract/stamp-card.html", "utf8");
        const script = html.slice(html.indexOf("<script>") + 8, html.lastIndexOf("</script>"));
        for (const [days, name] of [
            [7, ""],
            [20, NAME],
            [GENUARY_DAYS, WIDE],
        ] as const) {
            const record = writeCardRecord(fullCard(BOB, days), name);
            const body = { innerHTML: "" };
            vm.runInNewContext(script, {
                document: { body, documentElement: { style: {} }, querySelector: () => body },
                location: { hash: `#${record}`, search: "" },
                addEventListener() {},
                window: {},
            });
            assert.equal(body.innerHTML, renderCard(readCardRecord(record)));
        }
    });

    const realFetch = globalThis.fetch;
    setClock(END - 3_600_000);
    const site = await load();
    const chain = new FakeTzkt(8);
    globalThis.fetch = (input, init) => chain.fetch(input, init);
    const fresh = (over: Partial<Pick<FakeTzkt, "head" | "down" | "late" | "busy">> = {}) => {
        resetGenuaryStoreForTesting();
        site.resetRedisClientForTesting();
        Object.assign(chain, { head: END_LEVEL + 10, down: null, late: null, busy: false }, over);
    };

    await test("a mint is on its collector's card as soon as the chain has it", async () => {
        fresh();
        const generator = generatorOf(3);
        assert.equal((await site.readStampCard(ALICE)).card.collectedCount, 0);
        assert.equal(await site.stampMint(generator, "7"), null, "a token nobody has minted");
        const minted = await site.stampMint(generator, "0");
        assert.equal(minted?.wallet, ALICE);
        assert.equal(minted?.earned, true);
        assert.deepEqual(minted?.progress, { made: [], collected: [3] });
        const { card } = await site.readStampCard(ALICE);
        assert.equal(card.days[2].collected?.gold, true);
        assert.equal(card.days[2].collected?.seed, operation("mint 3"));
        assert.deepEqual(await site.walletCollects(ALICE), {}, "the record a claim reads waits");
    });

    await test("a check puts what was just published and collected on the card, and only there", async () => {
        const address = generatorOf(200);
        const published = { day: 20, address, sealed: false, tags: ["genuary2027"] };
        await paceEnds();
        setClock(Date.parse(noon(20)) + 60_000, 20);
        fresh({ head: levelAt(noon(20)) + 5, late: published });
        await site.fetchGenuaryEntries();
        // Still being sent to the chain a part at a time.
        assert.deepEqual((await site.checkCard(ARTIST)).published, []);

        // The scan above is a minute from its next look, and the chain has moved on.
        chain.late = { ...published, sealed: true };
        chain.head += 5;
        const news = await site.checkCard(ARTIST);
        assert.deepEqual(news.published, [
            { generator: address, operation: operation("deploy"), day: 20 },
        ]);
        assert.ok(news.progress.made.includes(20));
        assert.equal(news.live, true);
        const count = async (noted: boolean) =>
            (await site.fetchGenuaryEntries({ noted })).entries.filter((e) => e.day === 20).length;
        assert.equal(await count(true), 1, "the day's count has it");
        assert.equal(await count(false), 0, "draws, counts and claims wait for the scan");

        // Nobody else can have it, whoever asks.
        const other = await site.checkCard(ALICE);
        assert.deepEqual([other.published, other.progress.made], [[], []]);
        assert.deepEqual(other.progress.collected, [1, 2, 3, 4, 5, 6, 7, 8]);
        assert.deepEqual(await site.walletCollects(ALICE), {}, "the record a claim reads waits");

        // A scan that has read past the note's block has the last word.
        site.resetRedisClientForTesting();
        assert.equal(await count(true), 0);
    });

    await test("an entry without the tag, or refused by the chain, earns nothing", async () => {
        const address = generatorOf(200);
        fresh({ late: { day: 20, address, sealed: true, tags: ["art"] } });
        assert.equal((await site.checkCard(ARTIST)).published[0].day, null);
        fresh({
            late: { day: 20, address, sealed: true, tags: ["genuary2027"] },
            down: /originations/,
        });
        await assert.rejects(site.checkCard(ARTIST));
        setClock(END - 3_600_000);
    });

    await test("a check takes turns by caller, and only for a wallet", async () => {
        fresh();
        const { POST } = await import("../app/api/genuary/stamps/route");
        const post = (body: unknown, ip: string) =>
            POST(
                new Request("https://aleatory.art/api/genuary/stamps", {
                    method: "POST",
                    headers: { "x-nf-client-connection-ip": ip },
                    body: JSON.stringify(body),
                }),
            );
        const [first, ...rest] = await Promise.all(
            ["1.1.1.1", "1.1.1.1", "2.2.2.2"].map((ip) => post({ wallet: BOB }, ip)),
        );
        assert.deepEqual(
            [first, ...rest].map((r) => r.status),
            [200, 429, 200],
        );
        assert.equal(((await first.json()) as { wallet: string }).wallet, BOB);
        assert.equal((await post({ wallet: "nobody" }, "3.3.3.3")).status, 400);
        assert.equal((await post({}, "3.3.3.3")).status, 400);
    });

    await test("a look at a mint takes turns by caller too", async () => {
        fresh();
        const [stamps, cup] = await Promise.all([
            import("../app/api/genuary/stamps/route"),
            import("../app/api/genuary/cup/mint/route"),
        ]);
        const generator = generatorOf(1);
        const from = (ip: string) => ({ "x-nf-client-connection-ip": ip });
        const stamp = (token: string, ip: string) =>
            stamps.POST(
                new Request("https://aleatory.art/api/genuary/stamps", {
                    method: "POST",
                    headers: from(ip),
                    body: JSON.stringify({ generator, token }),
                }),
            );
        const look = (query: string, ip: string) =>
            cup.GET(
                new Request(
                    `https://aleatory.art/api/genuary/cup/mint?generator=${generator}&${query}`,
                    { headers: from(ip) },
                ),
            );
        const statuses = async (asks: Promise<Response>[]) =>
            (await Promise.all(asks)).map((r) => r.status);
        assert.deepEqual(
            await statuses([
                stamp("901", "1.1.1.1"),
                stamp("902", "1.1.1.1"),
                stamp("903", "2.2.2.2"),
            ]),
            [200, 429, 200],
        );
        assert.deepEqual(
            await statuses([
                look("token=901", "1.1.1.1"),
                look("token=902", "1.1.1.1"),
                look(`wallet=${BOB}`, "1.1.1.1"),
                look(`wallet=${ALICE}`, "1.1.1.1"),
                look("token=901", "2.2.2.2"),
            ]),
            [200, 429, 200, 429, 200],
        );
    });

    await test("a card says it is behind until the record has been read once", async () => {
        fresh();
        assert.equal((await site.readStampCard(ALICE)).degraded, true);
        await site.foldCollects();
        assert.equal((await site.readStampCard(ALICE)).degraded, false);
    });

    await test("claiming opens as the event ends, and only with a contract", async () => {
        fresh();
        assert.deepEqual(await site.pressClaim(ALICE, NAME), { state: "closed" });
        assert.deepEqual(await site.claimState(ALICE), { state: "closed" });
        setClock(END);
        assert.deepEqual(await site.claimState(ALICE), { state: "none" });
    });

    await test("a card is settling until the last block is final and every collect is read", async () => {
        fresh({ head: END_LEVEL - 1 });
        await site.foldCollects();
        assert.equal((await site.pressClaim(ALICE, NAME)).state, "settling");
        site.resetRedisClientForTesting();
        chain.head = END_LEVEL + 1;
        assert.equal((await site.pressClaim(ALICE, NAME)).state, "settling");
        site.resetRedisClientForTesting();
        chain.head = END_LEVEL + 2;
        assert.equal(
            (await site.pressClaim(ALICE, NAME)).state,
            "settling",
            "collects not read yet",
        );
        await site.foldCollects();
        assert.equal((await site.pressClaim(ALICE, NAME)).state, "queued");
    });

    await test("nothing is written down while a source has not answered", async () => {
        for (const down of [
            /entrypoint=seal_code/,
            /metadata/,
            /administrator/,
            /\/v1\/blocks/,
            /creator=/,
            /\/v1\/head/,
            new RegExp(`${ROUTER}/storage$`),
        ]) {
            fresh({ busy: true });
            await site.foldCollects();
            site.resetRedisClientForTesting();
            chain.down = down;
            const state = await site.pressClaim(ALICE, NAME).then(
                (s) => s.state,
                () => "refused",
            );
            assert.ok(["settling", "refused"].includes(state), `${down}: ${state}`);
            assert.equal(await site.getClaim(ALICE), null, String(down));
        }
    });

    await test("a claim holds the card as the chain has it, and pressing again changes nothing", async () => {
        fresh();
        await site.foldCollects();
        const presses = await Promise.all([1, 2, 3].map(() => site.pressClaim(ALICE, NAME)));
        const claim = await site.getClaim(ALICE);
        assert.ok(claim);
        for (const press of presses) assert.deepEqual(press, presses[0]);
        const card = readCardRecord(claim.stamps);
        assert.equal(card.wallet, ALICE);
        assert.equal(card.name, NAME);
        assert.deepEqual(
            card.stamps,
            Array.from({ length: 8 }, (_, i) => ({
                kind: "collected",
                day: i + 1,
                seed: operation(`mint ${i + 1}`),
                gold: true,
            })),
        );
        assert.equal((await site.waitingClaims(10)).total, 1);
        await site.pressClaim(ALICE, "Another");
        assert.equal((await site.getClaim(ALICE))?.stamps, claim.stamps, "the first name stays");

        await addBlockedGenerator(generatorOf(1), "test");
        assert.equal((await site.getClaim(ALICE))?.stamps, claim.stamps);
        assert.equal((await site.pressClaim(ALICE, NAME)).state, "queued");

        // A claim that was written and never reached the line gets there on the next press.
        await site.settleClaim(claim);
        assert.equal((await site.waitingClaims(10)).total, 0);
        assert.equal((await site.pressClaim(ALICE, NAME)).state, "queued");
        assert.equal((await site.waitingClaims(10)).total, 1);
        await site.settleClaim({ ...claim, status: "minted", tokenId: "4" });
        assert.equal((await site.pressClaim(ALICE, NAME)).state, "minted");
        assert.equal((await site.waitingClaims(10)).total, 0);
    });

    await test("an entry blocked before the claim is off the card, and can leave it short", async () => {
        fresh();
        await site.foldCollects();
        await addBlockedGenerator(generatorOf(1), "test");
        await site.pressClaim(ALICE, NAME);
        const claim = await site.getClaim(ALICE);
        assert.equal(readCardRecord(claim?.stamps ?? "").stamps.length, 7);

        fresh();
        await site.foldCollects();
        for (const day of [1, 2]) {
            await addBlockedGenerator(generatorOf(day), "test");
        }
        assert.deepEqual(await site.pressClaim(ALICE, NAME), { state: "short" });
        assert.equal((await site.waitingClaims(10)).total, 0);
    });

    await test("a wallet that entered by email waits for the last draw", async () => {
        fresh();
        await site.foldCollects();
        const draw = (day: number) =>
            setDrawResultForTesting(day, {
                day,
                winner: BOB,
                entrants: [{ address: ALICE }],
            } as never);
        await draw(4);
        assert.deepEqual(await site.pressClaim(ALICE, NAME), { state: "draw" });
        await draw(GENUARY_DAYS);
        assert.equal((await site.pressClaim(ALICE, NAME)).state, "queued");
        const claim = await site.getClaim(ALICE);
        const made = readCardRecord(claim?.stamps ?? "").stamps.filter((s) => s.kind === "made");
        assert.deepEqual(
            made.map((s) => s.day),
            [4, GENUARY_DAYS],
        );
    });

    /** Wallets that can sign, one for every kind of key. */
    const signers = await Promise.all(
        [
            PrefixV2.Ed25519Seed,
            PrefixV2.Secp256k1SecretKey,
            PrefixV2.P256SecretKey,
            PrefixV2.BLS12_381SecretKey,
        ].map(async (prefix, i) => {
            // The curves want a number below their order, which a low top byte keeps to.
            const secret = bytes(`secret ${i}`, 32);
            secret[0] = secret[31] = 1;
            const signer = await InMemorySigner.fromSecretKey(b58Encode(secret, prefix));
            return {
                wallet: await signer.publicKeyHash(),
                async sign(
                    over: { name?: string; at?: number; contract?: string; wallet?: string } = {},
                ): Promise<SignedName> {
                    const name = over.name ?? NAME;
                    const signedAt = new RealDate(over.at ?? now()).toISOString();
                    const message = claimMessage({
                        wallet: over.wallet ?? (await signer.publicKeyHash()),
                        name,
                        contract: over.contract ?? site.STAMP_CARD_CONTRACT,
                        signedAt,
                    });
                    const { prefixSig } = await signer.sign(messageBytes(message));
                    return {
                        name,
                        signedAt,
                        publicKey: await signer.publicKey(),
                        signature: prefixSig,
                    };
                },
            };
        }),
    );

    await test("a wallet's own signature is taken for the name it signed, whatever its key", async () => {
        setClock(now(), 1);
        for (const { wallet, sign } of signers) {
            assert.equal(site.isSignedBy(wallet, await sign()), true, wallet);
            assert.equal(site.isSignedBy(wallet, await sign({ name: "" })), true, wallet);
        }
    });

    await test("a signature is refused for anything but what it was made for", async () => {
        const [{ wallet, sign }, other] = signers;
        const good = await sign();
        const over = (change: Partial<SignedName>) =>
            site.isSignedBy(wallet, { ...good, ...change });
        assert.equal(over({}), true);
        assert.equal(site.isSignedBy(other.wallet, good), false, "somebody else's wallet");
        const theirs = await other.sign({ wallet });
        assert.equal(site.isSignedBy(wallet, theirs), false, "signed by somebody else");
        assert.equal(over({ signature: theirs.signature }), false);
        assert.equal(over({ publicKey: theirs.publicKey }), false);
        assert.equal(over({ name: "Mallory" }), false, "another name");
        assert.equal(over({ name: "" }), false, "no name");
        assert.equal(over({ name: `${NAME} ` }), false);
        assert.equal(over({ signedAt: new Date(now() + 1).toISOString() }), false, "another time");
        assert.equal(over({ signedAt: good.signedAt.replace("Z", "+00:00") }), false);
        assert.equal(
            site.isSignedBy(wallet, await sign({ contract: generatorOf(1) })),
            false,
            "a card from another contract",
        );
        assert.equal(site.isSignedBy(wallet, await sign({ name: "<b>" })), false, "a bad name");
        for (const broken of ["", "edsig", good.publicKey, wallet]) {
            assert.equal(over({ signature: broken }), false, `signature ${broken}`);
            if (broken !== good.publicKey) assert.equal(over({ publicKey: broken }), false);
            assert.equal(over({ signedAt: broken }), false);
        }
    });

    await test("a signature runs out after a day", async () => {
        const [{ wallet, sign }] = signers;
        const late = SIGNED_FOR_MS + 5_000;
        const soon = SIGNED_FOR_MS - 5_000;
        assert.equal(site.isSignedBy(wallet, await sign({ at: now() - soon })), true);
        assert.equal(site.isSignedBy(wallet, await sign({ at: now() - late })), false);
        assert.equal(site.isSignedBy(wallet, await sign({ at: now() + late })), false);
    });

    await test("what a wallet signs is a text it can show, and never an operation", () => {
        const message = claimMessage({
            wallet: ALICE,
            name: "skllz",
            contract: "KT1card",
            signedAt: "2027-02-01T09:00:00.000Z",
        });
        assert.equal(
            message,
            `Tezos Signed Message: aleatory.art 2027-02-01T09:00:00.000Z Put "skllz" on my Genuary 2027 stamp card and send it to ${ALICE}. Card contract: KT1card`,
        );
        const packed = messageBytes(message);
        assert.equal(packed.slice(0, 4), "0501");
        assert.equal(Number.parseInt(packed.slice(4, 12), 16), message.length);
        assert.equal(Buffer.from(packed.slice(12), "hex").toString("utf8"), message);
    });

    await test("the address answers a wallet, and refuses everything else", async () => {
        const [me, stranger] = signers;
        chain.owner = me.wallet;
        setClock(now());
        fresh();
        await site.foldCollects();
        setClock(now(), 1);
        let caller = 0;
        const post = (body: string, ip = `10.0.0.${++caller}`) =>
            site.POST(
                new Request("https://aleatory.art/api/genuary/claims", {
                    method: "POST",
                    body,
                    headers: { "x-nf-client-connection-ip": ip },
                }),
            );
        const claim = async (who = me, over: Record<string, unknown> = {}) =>
            JSON.stringify({ wallet: who.wallet, ...(await who.sign()), ...over });
        for (const body of ["", "null", "[]", '{"wallet":7}', '{"wallet":"tz1"}']) {
            assert.equal((await post(body)).status, 400, body);
        }
        const contract = JSON.stringify({ wallet: generatorOf(1) });
        assert.equal((await post(contract)).status, 400, "a contract has no claim");

        const bad = await post(await claim(me, { name: "a".repeat(25) }));
        assert.equal(bad.status, 400);
        assert.equal(
            (await bad.json()).error,
            "Use up to 24 letters, numbers, spaces and . - '",
            "the reason is said",
        );
        for (const body of [
            JSON.stringify({ wallet: me.wallet }),
            await claim(me, { name: "Mallory" }),
            await claim(stranger, { wallet: me.wallet }),
            await claim(me, { signature: { toString: "x" } }),
        ]) {
            assert.equal((await post(body)).status, 401, body);
        }
        assert.equal(await site.getClaim(me.wallet), null, "nothing was claimed by any of those");

        const press = await claim();
        const first = await post(press, "10.1.1.1");
        assert.equal(first.status, 200);
        const answer = await first.json();
        assert.equal(answer.state, "queued");
        assert.equal(readCardRecord(answer.stamps).name, NAME);
        assert.equal((await post(press, "10.1.1.1")).status, 429, "one press at a time");
        assert.deepEqual(await (await post(press, "10.1.1.2")).json(), answer, "sent again");
        const renamed = await post(
            JSON.stringify({ wallet: me.wallet, ...(await me.sign({ name: "Later" })) }),
        );
        assert.deepEqual(await renamed.json(), answer, "a claim in line keeps its name");
        assert.equal((await site.waitingClaims(10)).total, 1);
        assert.equal((await (await post(await claim(stranger))).json()).state, "short");

        const get = (wallet: string) =>
            site.GET(new Request(`https://aleatory.art/api/genuary/claims?wallet=${wallet}`));
        assert.equal((await (await get(me.wallet)).json()).state, "queued");
        assert.equal((await (await get(BOB)).json()).state, "none");
        assert.equal((await get("nobody")).status, 400);

        setSimulatedStoreFailureForTesting(new Error("store is down"));
        const { error } = console;
        console.error = () => {};
        assert.equal((await get(me.wallet)).status, 503);
        assert.equal((await post(press)).status, 503);
        console.error = error;
        setSimulatedStoreFailureForTesting(null);
    });

    globalThis.fetch = realFetch;
    console.log(`\n${passed} passed`);
}

main().then(
    () => process.exit(0),
    (e) => {
        console.error(e);
        process.exit(1);
    },
);
