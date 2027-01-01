/**
 * The event's entries read off a made-up month: the same ones the chain holds,
 * whatever TzKT leaves out, for few enough requests that a scan of a busy month
 * ends well inside the minute a server has.
 *
 * Run: npx tsx src/lib/genuary-entries.test.ts
 */
import assert from "node:assert/strict";
import { CONTRACTS } from "./config";
import {
    genuaryEntryDayCore,
    eventWindowEndIso,
    GENUARY_START_ISO,
    hasGenuaryTagCore,
} from "./genuary-draw-core.mjs";
import { creatorsOf, readSealed, readWindowAdmins, type TzktGet } from "./genuary-entry-read.mjs";
import {
    DAY,
    dice,
    FACTORIES,
    levelAt,
    MadeUpTzkt,
    madeUpMonth,
    ROUTER,
    START,
    timeOf,
    walletOf,
    type MadeUpGenerator,
} from "./genuary-month.mock";
import { addBlockedGenerator, resetGenuaryStoreForTesting } from "./genuary-store";
import { patchCover } from "./tzip";

/** Time, running fast enough that the pace TzKT is asked at does not hold the test up. */
const PACE = 40;
const RealDate = Date;
const realTimeout = globalThis.setTimeout;
let clock = { from: 0, at: 0 };
const now = () => clock.at + (RealDate.now() - clock.from) * PACE;
const setClock = (at: number) => {
    clock = { from: RealDate.now(), at };
};
globalThis.Date = class extends RealDate {
    constructor(...args: unknown[]) {
        super(...((args.length ? args : [now()]) as [number]));
    }
    static now = now;
} as DateConstructor;
globalThis.setTimeout = ((fn: () => void, ms = 0) =>
    realTimeout(fn, ms / PACE)) as typeof setTimeout;

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
}

interface Entry {
    address: string;
    name: string;
    sealedAt: string;
    day: number;
    tags: string[];
    creators: string[];
}

/** What a generator is at `head` by its own record, read by nobody. */
function truthOf(g: MadeUpGenerator, head: number): Entry | null {
    if (g.deployed > head) return null;
    const calls = g.calls.filter((c) => c.level <= head);
    const seal = calls.find((c) => c.entrypoint === "seal_code");
    if (!seal && calls.some((c) => c.entrypoint === "append_code")) return null;
    const sealedAt = timeOf(seal?.level ?? g.deployed);
    const day = genuaryEntryDayCore(sealedAt);
    if (day === null) return null;
    const cutoff = levelAt(START + day * DAY);
    const last = cutoff <= head ? cutoff - 1 : head;
    const doc = g.documents.filter((d) => d.level <= last).at(-1)?.doc;
    const read = typeof doc === "string" ? {} : (doc ?? {});
    const creators = g.creators.filter((c) => c.level <= last).at(-1);
    return {
        address: g.address,
        name: String(read.name || g.alias || g.address),
        sealedAt,
        day,
        tags: Array.isArray(read.tags) ? read.tags : [],
        creators: creatorsOf({
            confirmed: g.old ? null : creators?.confirmed,
            administrator: creators?.administrator,
        }),
    };
}

const byAddress = <T extends { address: string }>(rows: readonly T[]) =>
    [...rows].sort((a, b) => (a.address < b.address ? -1 : 1));

function truth(chain: MadeUpTzkt): Entry[] {
    const all = chain.generators.flatMap((g) => truthOf(g, chain.head) ?? []);
    return byAddress(all.filter((e) => hasGenuaryTagCore(e.tags)));
}

const unnamed = (entries: readonly Entry[]) => entries.map((e) => ({ ...e, name: "" }));

async function run() {
    Object.assign(CONTRACTS, { router: ROUTER });
    const [site, cache, { theaterPlaylist }] = await Promise.all([
        import("./genuary-chain"),
        import("./cache"),
        import("./genuary-playlist"),
    ]);
    let chain = new MadeUpTzkt([], 0);
    globalThis.fetch = (input, init) => chain.fetch(input, init);

    /** The event at `day` days in, with nothing cached or kept. */
    const begin = async (generators: MadeUpGenerator[], day: number) => {
        // The queue for the indexer empties before time goes back.
        await new Promise((resolve) => realTimeout(resolve, 150));
        resetGenuaryStoreForTesting();
        cache.resetRedisClientForTesting();
        setClock(START + day * DAY);
        chain = new MadeUpTzkt(generators, levelAt(START + day * DAY));
    };
    /** A scan with whatever earlier scans kept, and nothing cached. */
    const scan = async () => {
        cache.resetRedisClientForTesting();
        chain.asked = [];
        const snapshot = await site.fetchGenuaryEntries();
        const entries = snapshot.entries.map(
            // The name is the catalog's, so a piece renamed later goes by its new one.
            ({ address, sealedAt, day, tags, creators }): Entry => ({
                address,
                name: "",
                sealedAt,
                day,
                tags,
                creators,
            }),
        );
        return { ...snapshot, entries: byAddress(entries) };
    };

    await test("the entries are the chain's, in the middle of the event and after it", async () => {
        for (const [seed, day] of [
            [1, 9.5],
            [2, 20.001],
            [3, 33],
        ]) {
            await begin(madeUpMonth(250, seed), day);
            const first = await scan();
            const { partial, unsure } = first;
            assert.deepEqual([partial, unsure], [false, false]);
            assert.deepEqual(first.entries, unnamed(truth(chain)));
            const again = await scan();
            assert.deepEqual(again.entries, first.entries, "what was kept says the same");
        }
    });

    await test("a scan costs requests by the hundred generators, and days that closed cost none", async () => {
        const month = madeUpMonth(600, 4);
        // As a month goes: nearly everybody keeps their piece to themselves.
        for (const g of month) {
            g.creators.length = 1;
            g.calls = g.calls.filter((c) => !c.entrypoint.startsWith("accept_"));
        }
        await begin(month, 20.5);
        const scanned = () =>
            chain.asked.filter((path) => /contracts\?creator|transactions|bigmaps/.test(path));
        await scan();
        assert.ok(scanned().length < 90, `${scanned().length} requests cold`);
        const documents = () => chain.asked.filter((path) => path.includes("bigmaps/updates"));
        await scan();
        assert.ok(scanned().length < 30, `${scanned().length} requests warm`);
        assert.ok(documents().length <= 10, `${documents().length} for documents`);
    });

    await test("a piece keeps its card while its sale is paused", async () => {
        const month = madeUpMonth(20, 6);
        for (const g of month) g.paused = true;
        await begin(month, 33);
        const { entries } = await site.fetchGenuaryEntries();
        assert.ok(entries.some((e) => e.coverUrl));
        for (const { address, name, coverUrl, generatorSummary: card } of entries) {
            assert.deepEqual([card.address, card.name, card.coverUrl], [address, name, coverUrl]);
            assert.ok(card.artists?.length && card.paused, name);
        }
    });

    await test("a paused piece is off show until its artist resumes it, and still an entry", async () => {
        const month = madeUpMonth(40, 6);
        for (const [i, g] of month.entries()) g.paused = i % 2 === 0;
        const isPaused = new Map(month.map((g) => [g.address, g.paused]));
        await begin(month, 33);
        const { entries } = await site.fetchGenuaryEntries();
        assert.ok(entries.some((e) => isPaused.get(e.address)));
        const open = entries.flatMap((e) => (isPaused.get(e.address) ? [] : [e.address]));
        assert.deepEqual(
            site.onShow(entries).map((e) => e.address),
            open,
        );
        const inTheater = async (opts?: { hidden: boolean }) =>
            (await theaterPlaylist(opts)).map((e) => e.address);
        const all = entries.map((e) => e.address);
        assert.deepEqual(await inTheater(), open);
        assert.deepEqual(await inTheater({ hidden: true }), all, "the jury has every entry");

        for (const g of month) g.paused = false;
        await begin(month, 33);
        assert.deepEqual(await inTheater(), all);
    });

    await test("a paused piece stays off show when the catalog does not answer", async () => {
        const month = madeUpMonth(40, 8);
        for (const [i, g] of month.entries()) g.paused = i % 2 === 0;
        const isPaused = new Map(month.map((g) => [g.address, g.paused]));
        await begin(month, 33);
        // The catalog's is the one list of a factory's generators that asks for every field.
        chain.fails = (path) =>
            path.includes("creator=") && !path.includes("select=") ? 500 : null;
        const { entries } = await site.fetchGenuaryEntries();
        assert.ok(entries.some((e) => isPaused.get(e.address)));
        assert.deepEqual(
            site.onShow(entries).map((e) => e.address),
            entries.flatMap((e) => (isPaused.get(e.address) ? [] : [e.address])),
        );
    });

    await test("a new entry is in the next scan, and a day's close fixes it as it stood", async () => {
        const [piece] = madeUpMonth(1, 5);
        const noon = levelAt(START + 4.5 * DAY);
        const cutoff = levelAt(START + 5 * DAY);
        const tagged = { name: "Piece", tags: ["genuary27"] };
        Object.assign(piece, {
            old: false,
            deployed: noon,
            calls: [],
            documents: [{ level: noon, doc: tagged }],
        });
        await begin([], 4.4);
        assert.deepEqual((await scan()).entries, []);
        chain.generators = [piece];
        chain.head = noon + 3;
        setClock(START + 4.5 * DAY + 30_000);
        assert.deepEqual(
            (await scan()).entries.map((e) => e.day),
            [5],
        );

        // The artist takes the tag off in the first block of the next day.
        piece.documents.push({ level: cutoff, doc: { name: "Piece", tags: ["art"] } });
        piece.calls.push({ level: cutoff, entrypoint: "set_metadata" });
        for (const day of [5.0001, 5.5, 12]) {
            setClock(START + day * DAY);
            chain.head = levelAt(START + day * DAY);
            assert.deepEqual(
                (await scan()).entries.map((e) => e.tags),
                [["genuary27"]],
                `day ${day}`,
            );
        }
    });

    await test("a new cover leaves an entry's day, tags and artist as they were", async () => {
        const [piece] = madeUpMonth(1, 5);
        const noon = levelAt(START + 4.5 * DAY);
        const cutoff = levelAt(START + 5 * DAY);
        const doc = {
            name: "Piece",
            tags: ["genuary27"],
            displayUri: `ipfs://${"Qm".padEnd(46, "1")}`,
        };
        const swap = (level: number, digit: string) => {
            piece.documents.push({
                level,
                doc: patchCover(doc, {
                    uri: `ipfs://${"Qm".padEnd(46, digit)}`,
                    thumbUri: `ipfs://${"Qm".padEnd(46, digit)}`,
                    seed: "oo",
                }),
            });
            piece.calls.push({ level, entrypoint: "set_metadata" });
        };
        Object.assign(piece, {
            old: false,
            deployed: noon,
            calls: [],
            documents: [{ level: noon, doc }],
        });
        const read = async (day: number) => {
            setClock(START + day * DAY);
            chain.head = levelAt(START + day * DAY);
            return (await scan()).entries.map(({ address, day, tags, creators }) => ({
                address,
                day,
                tags,
                creators,
            }));
        };
        await begin([piece], 4.6);
        const before = await read(4.6);
        assert.deepEqual(
            before.map((e) => [e.day, e.tags]),
            [[5, ["genuary27"]]],
        );
        // Once while the day is open, once after it has closed.
        swap(levelAt(START + 4.7 * DAY), "2");
        assert.deepEqual(await read(4.8), before);
        swap(cutoff + 100, "3");
        for (const day of [5.5, 12]) assert.deepEqual(await read(day), before, `day ${day}`);
    });

    await test("a blocked entry is out at once, with no scan between", async () => {
        await begin(madeUpMonth(40, 6), 12);
        const { entries } = await scan();
        await addBlockedGenerator(entries[0].address, "test");
        const { entries: after, excluded } = await site.fetchGenuaryEntries();
        assert.equal(after.length, entries.length - 1);
        assert.deepEqual(
            excluded.map((e) => e.address),
            [entries[0].address],
        );
    });

    await test("whatever TzKT leaves out is read again, and never taken for an answer", async () => {
        const roll = dice(7);
        for (const rate of [0.1, 0.3]) {
            await begin(madeUpMonth(200, 8), 25);
            const whole = unnamed(truth(chain));
            const answers = new Map(whole.map((e) => [e.address, JSON.stringify(e)]));
            chain.fails = () =>
                roll() < rate
                    ? ([429, 500, 503, "timeout"] as const)[Math.floor(roll() * 4)]
                    : null;
            let settled = false;
            for (let turn = 0; turn < 12 && !settled; turn++) {
                const { entries, partial, unsure } = await scan();
                for (const e of entries) assert.equal(JSON.stringify(e), answers.get(e.address));
                assert.ok(entries.length === whole.length || partial || unsure);
                settled = !partial && !unsure;
            }
            assert.ok(settled, `${rate} of requests failing holds it up for good`);
        }
    });

    await test("an outage leaves the last good list standing", async () => {
        await begin(madeUpMonth(60, 9), 14);
        const good = await scan();
        chain.fails = () => 503;
        setClock(START + 14 * DAY + 600_000);
        const later = await site.fetchGenuaryEntries();
        assert.equal(later.partial, false);
        assert.equal(later.entries.length, good.entries.length);
    });

    await test("a scan that runs out of time goes on from there the next time", async () => {
        await begin(madeUpMonth(400, 10), 33);
        const quick = globalThis.fetch;
        globalThis.fetch = async (input, init) => {
            await new Promise((resolve) => setTimeout(resolve, 2_500));
            return quick(input, init);
        };
        try {
            const counts: number[] = [];
            for (let turn = 0; turn < 12; turn++) {
                const from = now();
                const { entries, partial } = await scan();
                assert.ok(now() - from < 55_000, `${now() - from} ms`);
                counts.push(entries.length);
                if (!partial) break;
            }
            assert.ok(counts.length > 1, "one scan was enough");
            assert.deepEqual(
                counts,
                [...counts].sort((a, b) => a - b),
            );
            assert.equal(counts.at(-1), truth(chain).length);
        } finally {
            globalThis.fetch = quick;
        }
    });

    await test("a seal one server has and another does not is waited for, never misdated", async () => {
        const [piece] = madeUpMonth(1, 11);
        const deployed = levelAt(START + 3 * DAY) - 5;
        Object.assign(piece, {
            old: false,
            deployed,
            documents: [{ level: deployed, doc: { name: "Piece", tags: ["genuary27"] } }],
            calls: [
                { level: deployed + 1, entrypoint: "append_code" },
                { level: deployed + 9, entrypoint: "seal_code" },
            ],
        });
        await begin([piece], 3.001);
        chain.head = deployed + 10;
        chain.behind = (path) => (path.includes("/transactions") ? 3 : 0);
        const early = await scan();
        assert.deepEqual(early.entries, []);
        assert.equal(early.unsure, true);
        chain.behind = () => 0;
        assert.deepEqual(
            (await scan()).entries.map((e) => e.day),
            [4],
        );
    });

    const get: TzktGet = async <T>(path: string) => {
        const res = await chain.fetch(`https://tzkt.test${path}`);
        if (res.status === 204) return null;
        if (!res.ok) throw new Error(`TzKT ${res.status}`);
        return (await res.json()) as T;
    };
    const windowEndIso = eventWindowEndIso(GENUARY_START_ISO);

    await test("the console and the draw and Cup scripts read the same entries as the site", async () => {
        await begin(madeUpMonth(250, 12), 17.5);
        const sealed = await readSealed(get, FACTORIES, {
            windowStartIso: GENUARY_START_ISO,
            windowEndIso,
            dayOf: (sealedAt) => genuaryEntryDayCore(sealedAt),
            stateLevelOf: async (day) => {
                const cutoff = levelAt(START + day * DAY);
                return cutoff <= chain.head ? cutoff - 1 : null;
            },
        });
        const read = sealed
            .filter((e) => hasGenuaryTagCore(e.tagsAtCutoff))
            .map(({ address, name, sealedAt, day, tagsAtCutoff, creators }) => ({
                address,
                name,
                sealedAt,
                day,
                tags: tagsAtCutoff,
                creators,
            }));
        assert.deepEqual(byAddress(read), truth(chain));
        assert.deepEqual((await scan()).entries, unnamed(truth(chain)));

        chain.fails = (path) => (path.includes("/bigmaps/") ? 503 : null);
        await assert.rejects(
            readSealed(get, FACTORIES, {
                windowStartIso: GENUARY_START_ISO,
                windowEndIso,
                dayOf: (sealedAt) => genuaryEntryDayCore(sealedAt),
                stateLevelOf: async () => null,
            }),
            /did not answer/,
        );
    });

    await test("a piece handed over in the window keeps everybody who held it", async () => {
        const [before, during, never] = madeUpMonth(3, 13);
        const [a, b, c] = ["a", "b", "c"].map(walletOf);
        const hold = (g: MadeUpGenerator, holders: [number, string][]) => {
            g.deployed = holders[0][0];
            g.creators = holders.map(([level, administrator]) => ({
                level,
                administrator,
                confirmed: [administrator],
            }));
            g.calls = holders
                .slice(1)
                .map(([level, by]) => ({ level, entrypoint: "accept_admin", by }));
        };
        const day = (d: number) => levelAt(START + d * DAY);
        hold(before, [
            [day(-20), a],
            [day(-10), b],
        ]);
        hold(during, [
            [day(-3), a],
            [day(5), b],
            [day(9), c],
        ]);
        hold(never, [[day(2), c]]);
        await begin([before, during, never], 20);
        const held = await readWindowAdmins(
            get,
            [before, during, never].map((g) => g.address),
            { startIso: GENUARY_START_ISO, endIso: windowEndIso },
        );
        assert.deepEqual(held.get(before.address), [b]);
        assert.deepEqual(held.get(during.address), [a, b, c]);
        assert.deepEqual(held.get(never.address), [c]);
        const upTo = await readWindowAdmins(get, [during.address], {
            startIso: GENUARY_START_ISO,
            endIso: windowEndIso,
            level: day(7),
        });
        assert.deepEqual(upTo.get(during.address), [a, b]);
    });

    console.log(`\n${passed} passed\n`);
}

run().then(
    () => process.exit(0),
    (err) => {
        console.error(err);
        process.exit(1);
    },
);
