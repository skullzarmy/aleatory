/**
 * The Genuary stamp card: which stamps a wallet holds, what is next, the saved
 * record behind it, and the drawings.
 *
 * Run: npx tsx src/lib/genuary-stamps.test.ts
 */
import assert from "node:assert/strict";
import { renderSlot, renderStamp } from "./genuary-stamp-art";
import {
    foldCollects,
    walletCollects,
    type Collect,
    type CollectRow,
    type LedgerSource,
} from "./genuary-stamp-ledger";
import { daysStamped, stampProgress } from "./genuary-stamp-progress";
import { sampleStampCard, stampCard, stampGoals, type StampEntry } from "./genuary-stamps";
import { resetGenuaryStoreForTesting } from "./genuary-store";

const ALICE = "tz1VSUr8wwNhLAzempoch5d6hLRiTh8Cjcjb";
const BOB = "tz1aSkwEot3L2kmUvcoxzjMomb9mvBNuzFK6";
const START = "2027-01-01T00:00:00.000Z";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
}

function entry(address: string, day: number, creators = [BOB]): StampEntry {
    const at = new Date(Date.parse(START) + (day - 1) * 86_400_000 + 3_600_000);
    return { address, name: address, day, sealedAt: at.toISOString(), creators };
}

function collect(day: number, seed: string, hour = 12): Collect {
    const at = new Date(Date.parse(START) + (day - 1) * 86_400_000 + hour * 3_600_000);
    return { tokenId: "0", seed, at: at.toISOString() };
}

function card(over: Partial<Parameters<typeof stampCard>[0]>) {
    return stampCard({
        wallet: ALICE,
        windowStartIso: START,
        entries: [],
        emailedDays: [],
        collects: {},
        ...over,
    });
}

/** A chain that can be grown, reorganized never, and made to fail. */
class FakeChain implements LedgerSource {
    level = 0;
    known: string[] = [];
    rows: (CollectRow & { level: number })[] = [];
    failing = false;
    readonly asked: { generators: string[]; after: number | null }[] = [];

    add(level: number, wallet: string, generator: string, seed: string) {
        this.rows.push({ level, wallet, generator, tokenId: "0", seed, at: START });
        this.level = Math.max(this.level, level);
        if (!this.known.includes(generator)) this.known.push(generator);
    }
    async generators() {
        return [...this.known];
    }
    async finalizedLevel() {
        return this.level;
    }
    async collects(generators: readonly string[], after: number | null, to: number) {
        this.asked.push({ generators: [...generators], after });
        await Promise.resolve();
        if (this.failing) throw new Error("the indexer dropped the connection");
        return this.rows
            .filter((r) => generators.includes(r.generator) && r.level > (after ?? -1))
            .filter((r) => r.level <= to)
            .sort((a, b) => a.level - b.level)
            .map(({ level: _, ...row }) => row);
    }
}

async function seeds(wallet: string): Promise<Record<string, string>> {
    const saved = await walletCollects(wallet, START);
    return Object.fromEntries(Object.entries(saved).map(([g, c]) => [g, c.seed]));
}

async function main() {
    await test("an empty card has 31 open days", () => {
        const c = card({});
        assert.equal(c.days.length, 31);
        assert.equal(c.stampedDays, 0);
        assert.ok(c.days.every((d) => !d.made && !d.collected));
    });

    await test("gold is for the day itself, and later in the month still counts", () => {
        const c = card({
            entries: [entry("G3", 3), entry("G4", 4)],
            collects: { G3: collect(3, "on-the-day"), G4: collect(20, "later") },
        });
        assert.equal(c.days[2].collected?.gold, true);
        assert.equal(c.days[3].collected?.gold, false);
        assert.deepEqual([c.collectedCount, c.goldCount], [2, 1]);
    });

    await test("gold ends at 00:00 UTC exactly", () => {
        const last = { ...collect(3, "s"), at: "2027-01-03T23:59:59Z" };
        const next = { ...collect(3, "s"), at: "2027-01-04T00:00:00Z" };
        const gold = (c: Collect) =>
            card({ entries: [entry("G3", 3)], collects: { G3: c } }).days[2].collected?.gold;
        assert.equal(gold(last), true);
        assert.equal(gold(next), false);
    });

    await test("the first collect for a day keeps its stamp", () => {
        const c = card({
            entries: [entry("GA", 5), entry("GB", 5)],
            collects: { GA: collect(9, "second"), GB: collect(5, "first") },
        });
        assert.equal(c.days[4].collected?.seed, "first");
        assert.equal(c.collectedCount, 1);
    });

    await test("an artist's own piece fills Made and leaves Collected open", () => {
        const c = card({
            entries: [entry("MINE", 7, [ALICE, BOB])],
            collects: { MINE: collect(7, "own") },
        });
        assert.equal(c.days[6].made?.generator, "MINE");
        assert.equal(c.days[6].made?.seed, "MINE");
        assert.equal(c.days[6].collected, null);
        assert.equal(c.days[6].entryCount, 0);
    });

    await test("an emailed day is Made, and a published piece draws it when there is one", () => {
        const c = card({ entries: [entry("G2", 2, [ALICE])], emailedDays: [1, 2] });
        assert.deepEqual(c.days[0].made, { seed: `${ALICE}:1`, generator: null, name: null });
        assert.equal(c.days[1].made?.seed, "G2");
        assert.equal(c.madeCount, 2);
    });

    await test("a collect from an entry that no longer stands leaves the card", () => {
        assert.equal(card({ collects: { GONE: collect(3, "s") } }).stampedDays, 0);
    });

    await test("a day with both stamps counts once", () => {
        const c = card({
            entries: [entry("MINE", 7, [ALICE]), entry("G7", 7)],
            collects: { G7: collect(7, "s") },
        });
        assert.deepEqual([c.madeCount, c.collectedCount, c.stampedDays], [1, 1, 1]);
        const progress = stampProgress(c);
        assert.equal(daysStamped(progress), 1);
        assert.equal(daysStamped(progress, 7), 1);
        assert.equal(daysStamped(progress, 8), 2);
    });

    await test("the next goals are today's stamps, then the richest open past day", () => {
        const entries = [entry("A", 1), entry("B", 2), entry("C", 2), entry("D", 3)];
        assert.deepEqual(stampGoals(card({ entries }), 3), [
            { kind: "gold", day: 3, entryCount: 1 },
            { kind: "made", day: 3 },
            { kind: "fill", day: 2, entryCount: 2, daysOpen: 2 },
        ]);
        const done = card({
            entries: [entry("MINE", 1, [ALICE]), entry("A", 1)],
            collects: { A: collect(1, "s") },
        });
        assert.deepEqual(stampGoals(done, 1), []);
    });

    await test("the sample's counts match its days", () => {
        const s = sampleStampCard();
        assert.equal(s.madeCount, s.days.filter((d) => d.made).length);
        assert.equal(s.goldCount, s.days.filter((d) => d.collected?.gold).length);
    });

    await test("the record keeps the first collect, however often it is read", async () => {
        resetGenuaryStoreForTesting();
        const chain = new FakeChain();
        chain.add(10, ALICE, "G1", "first");
        chain.add(12, ALICE, "G1", "second");
        await foldCollects(chain, START);
        chain.add(20, ALICE, "G1", "third");
        chain.add(21, BOB, "G1", "bob");
        await foldCollects(chain, START);
        await foldCollects(chain, START);
        assert.deepEqual(await seeds(ALICE), { G1: "first" });
        assert.deepEqual(await seeds(BOB), { G1: "bob" });
        assert.deepEqual(
            chain.asked.map((a) => a.after),
            [null, 12],
        );
    });

    await test("a failed read saves nothing and is read again", async () => {
        resetGenuaryStoreForTesting();
        const chain = new FakeChain();
        chain.add(10, ALICE, "G1", "first");
        await foldCollects(chain, START);
        chain.add(20, BOB, "G1", "bob");
        chain.failing = true;
        await assert.rejects(foldCollects(chain, START));
        assert.deepEqual(await seeds(BOB), {});
        chain.failing = false;
        await foldCollects(chain, START);
        assert.deepEqual(await seeds(BOB), { G1: "bob" });
        assert.equal(chain.asked.at(-1)?.after, 10);
    });

    await test("a generator that joins late is read from the start of the event", async () => {
        resetGenuaryStoreForTesting();
        const chain = new FakeChain();
        chain.add(10, ALICE, "G1", "one");
        await foldCollects(chain, START);
        chain.add(5, ALICE, "LATE", "early");
        chain.level = 30;
        await foldCollects(chain, START);
        assert.deepEqual(await seeds(ALICE), { G1: "one", LATE: "early" });
        assert.deepEqual(
            chain.asked.slice(1).map((a) => [a.generators, a.after]),
            [
                [["G1"], 10],
                [["LATE"], null],
            ],
        );
    });

    await test("two instances reading at once land on the same record", async () => {
        resetGenuaryStoreForTesting();
        const chain = new FakeChain();
        for (let i = 0; i < 60; i++) chain.add(10 + i, i % 2 ? ALICE : BOB, `G${i % 7}`, `s${i}`);
        await foldCollects(chain, START);
        const alone = [await seeds(ALICE), await seeds(BOB)];
        resetGenuaryStoreForTesting();
        await Promise.all([foldCollects(chain, START), foldCollects(chain, START)]);
        assert.deepEqual([await seeds(ALICE), await seeds(BOB)], alone);
    });

    await test("a stamp is drawn from its seed alone and carries nothing outside itself", () => {
        for (let i = 0; i < 300; i++) {
            const spec = {
                kind: i % 2 ? ("made" as const) : ("collected" as const),
                day: (i % 31) + 1,
                seed: `seed-${i}"><script>`,
                gold: i % 3 === 0,
            };
            const svg = renderStamp(spec);
            assert.equal(svg, renderStamp(spec));
            assert.doesNotMatch(
                svg,
                / id=|url\(|href|script|<style|font|NaN|undefined|hsl|var\(/,
                svg,
            );
        }
        assert.notEqual(
            renderStamp({ kind: "collected", day: 3, seed: "a" }),
            renderStamp({ kind: "collected", day: 3, seed: "b" }),
        );
        assert.match(renderSlot({ day: 31, tone: "open", sealed: false }), /^<svg /);
    });

    console.log(`\n${passed} passed`);
}

void main();
