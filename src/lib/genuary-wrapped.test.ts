/**
 * Genuary Wrapped: what a month adds up to, the screens it is told in, the one
 * line it comes down to, and how its stills fill a wall.
 *
 * Run: npx tsx src/lib/genuary-wrapped.test.ts
 */
import assert from "node:assert/strict";
import type { CupExcludedRow, CupStandingRow, CupTransactionRow } from "./genuary-cup-core.mjs";
import type { Collect } from "./genuary-stamp-ledger";
import { stampCard, type StampEntry } from "./genuary-stamps";
import { spread, wallRows } from "./genuary-wall";
import { bestLine, monthTotals, wrapped, wrappedScenes, type Wrapped } from "./genuary-wrapped";

const ALICE = "tz1VSUr8wwNhLAzempoch5d6hLRiTh8Cjcjb";
const BOB = "tz1aSkwEot3L2kmUvcoxzjMomb9mvBNuzFK6";
const CAROL = "tz1ZfrERcALBwmAqwonRXYVQBDT9BjNjBHJu";
const START = "2027-01-01T00:00:00.000Z";

let passed = 0;
function test(name: string, fn: () => void) {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
}

const at = (day: number) => new Date(Date.parse(START) + (day - 0.5) * 86_400_000).toISOString();
const entry = (address: string, day: number, creators: string[]): StampEntry => ({
    address,
    name: address,
    day,
    sealedAt: at(day),
    creators,
});
const row = (wallet: string, generator: string, tokenId = "0", day = 1): CupTransactionRow => ({
    wallet,
    generator,
    generatorName: generator,
    tokenId,
    kind: "mint",
    amountMutez: "1000000",
    feesMutez: "0",
    totalMutez: "1000000",
    opHash: `op-${wallet}-${generator}-${tokenId}`,
    opId: 1,
    contentIndex: 0,
    timestamp: at(day),
    level: 1,
});
const out = (r: CupTransactionRow, code: CupExcludedRow["code"]): CupExcludedRow => ({
    ...r,
    code,
    reason: "",
    evidence: {},
});
const standing = (rank: number, wallet: string): CupStandingRow => ({
    rank,
    wallet,
    totalMutez: "1",
    countedCount: 1,
    reachedAt: at(1),
    reachedOpId: 1,
});

function month(
    wallet: string,
    input: {
        entries?: StampEntry[];
        collects?: Record<string, Collect>;
        counted?: CupTransactionRow[];
        excluded?: CupExcludedRow[];
        standings?: CupStandingRow[];
        final?: boolean;
    },
): Wrapped {
    const { entries = [], collects = {}, counted = [], excluded = [], standings = [] } = input;
    return wrapped({
        card: stampCard({ wallet, windowStartIso: START, entries, emailedDays: [], collects }),
        entries,
        count: { counted, excluded, standings },
        countIsFinal: input.final ?? false,
        winner: input.final ? (standings[0]?.wallet ?? null) : null,
    });
}

const nameOf = (wallet: string) =>
    ({ [ALICE]: "alice.tez", [BOB]: "bob.tez", [CAROL]: "carol.tez" })[wallet] ?? wallet;
const told = (m: Wrapped) =>
    wrappedScenes(m, { label: nameOf(m.wallet), nameOf, finalCountDate: "February 8, 2027" });
const lines = (m: Wrapped) => told(m).map((s) => `${s.line.others} ${s.small.others}`);
const everyDay = Array.from({ length: 31 }, (_, i) => entry(`E${i}`, i + 1, [ALICE]));

test("a month with everything in it is told in order", () => {
    const entries = [entry("M", 2, [ALICE]), entry("A", 1, [BOB]), entry("B", 3, [BOB])];
    const collects = {
        A: { tokenId: "0", seed: "a", at: at(1) },
        B: { tokenId: "0", seed: "b", at: at(3) },
    };
    const m = month(ALICE, {
        entries,
        collects,
        counted: [
            row(ALICE, "A"),
            row(ALICE, "B", "0", 3),
            row(CAROL, "M", "0", 2),
            row(CAROL, "M", "1", 2),
            row(BOB, "M", "2", 2),
        ],
        standings: [standing(1, CAROL), standing(2, ALICE)],
    });
    assert.deepEqual(lines(m), [
        "It started here. A #1 by bob.tez, Day 1",
        "alice.tez made this. 3 collected by 2 wallets",
        "carol.tez is alice.tez's biggest fan. 2 pieces collected",
        "alice.tez collected 2 pieces. By 1 artist",
        "alice.tez couldn't get enough of bob.tez. 2 pieces collected",
        "3 days straight. Day 1 to Day 3",
        "2nd in the Collector's Cup. Final count on February 8, 2027",
    ]);
    const own = told(m).map((s) => s.line.own);
    assert.equal(own[1], "You made this.");
    assert.equal(own[2], "carol.tez is your biggest fan.");
    assert.equal(told(m)[2].small.own, "2 of your pieces");
    assert.deepEqual(
        m.art.map((p) => p.key),
        ["A:0", "M", "B:0"],
    );
});

test("the size of the Cup's field is for the top half of it", () => {
    const cup = (rank: number, final: boolean) =>
        told(
            month(ALICE, {
                entries: [entry("A", 1, [BOB])],
                counted: [row(ALICE, "A")],
                standings: [1, 2, 3, 4].map((r) => standing(r, r === rank ? ALICE : CAROL)),
                final,
            }),
        ).at(-1)?.small.own;
    assert.equal(cup(2, false), "Out of 4 collectors. Final count on February 8, 2027");
    assert.equal(cup(3, false), "Final count on February 8, 2027");
    assert.equal(cup(3, true), "");
});

test("the whole month counts a juror's collecting and leaves out an artist's own piece", () => {
    assert.deepEqual(
        monthTotals([entry("A", 1, [BOB]), entry("B", 2, [BOB, CAROL])], {
            counted: [row(ALICE, "A"), row(ALICE, "B"), row(BOB, "A")],
            excluded: [out(row(CAROL, "A"), "ineligible"), out(row(BOB, "B"), "self")],
        }),
        { pieces: 2, artists: 2, collectors: 2 },
    );
});

test("one collected piece is a story of its own, and none is no story", () => {
    const m = month(ALICE, { entries: [entry("A", 1, [BOB])], counted: [row(ALICE, "A")] });
    assert.deepEqual(lines(m), ["It started here. A #1 by bob.tez, Day 1"]);
    assert.equal(bestLine(m, nameOf), "Collected 1 piece.");
    const none = month(ALICE, { entries: [entry("A", 1, [BOB])] });
    assert.deepEqual(told(none), []);
    assert.equal(bestLine(none, nameOf), null);
});

test("a maker nobody collected still made it", () => {
    const m = month(ALICE, { entries: [entry("M", 4, [ALICE])] });
    assert.deepEqual(lines(m), [
        "It started here. M, Day 4",
        "alice.tez made this. On Tezos forever.",
    ]);
    assert.equal(bestLine(m, nameOf), "Made 1 piece.");
});

test("a piece bought back counts once, and one piece alone makes no favorite", () => {
    const m = month(ALICE, {
        entries: [entry("A", 1, [BOB])],
        counted: [row(ALICE, "A"), row(ALICE, "A")],
    });
    assert.equal(m.collected.pieces.length, 1);
    assert.equal(m.favorite, null);
});

test("a tie goes to the artist collected first", () => {
    const entries = [entry("A", 1, [BOB]), entry("B", 1, [CAROL])];
    const pair = (g: string) => [row(ALICE, g), row(ALICE, g, "1")];
    const m = month(ALICE, { entries, counted: [...pair("B"), ...pair("A")] });
    assert.equal(m.favorite?.artist, CAROL);
});

test("a wallet that sits out the Cup keeps its month, and its own pieces stay out of it", () => {
    const entries = [entry("A", 1, [BOB]), entry("MINE", 1, [ALICE])];
    const m = month(ALICE, {
        entries,
        excluded: [
            out(row(ALICE, "A"), "ineligible"),
            out(row(ALICE, "A", "1"), "ineligible"),
            out(row(ALICE, "A", "2"), "sold-back"),
            out(row(ALICE, "MINE"), "ineligible"),
        ],
    });
    assert.deepEqual(
        m.collected.pieces.map((p) => p.key),
        ["A:0", "A:1"],
    );
    assert.equal(m.cup, null);
    assert.ok(!told(m).some((s) => s.kind === "cup"));
    assert.ok(told(m).length > 2);
});

test("an artist sees what others collected, each wallet once", () => {
    const m = month(BOB, {
        entries: [entry("A", 1, [BOB]), entry("B", 2, [BOB])],
        counted: [row(ALICE, "A"), row(ALICE, "B"), row(CAROL, "A", "1")],
        excluded: [out(row(BOB, "A", "2"), "own-generator")],
    });
    assert.deepEqual([m.made.pieces, m.made.collectors, m.fan?.wallet], [3, 2, ALICE]);
    assert.deepEqual(m.collected, { pieces: [], artists: 0 });
});

test("a streak takes making or collecting on the day itself", () => {
    const entries = [
        entry("M1", 1, [ALICE]),
        entry("G2", 2, [BOB]),
        entry("M3", 3, [ALICE]),
        entry("L4", 4, [BOB]),
        entry("M6", 6, [ALICE]),
    ];
    const collects = {
        G2: { tokenId: "0", seed: "s2", at: at(2) },
        L4: { tokenId: "0", seed: "s4", at: at(9) },
    };
    const { days, from, pieces } = month(ALICE, { entries, collects }).streak;
    assert.deepEqual([days, from], [3, 1]);
    assert.deepEqual(
        pieces.map((p) => p.key),
        ["M1", "G2:0", "M3"],
    );
});

test("the Cup says who won once the count is final", () => {
    const entries = [entry("A", 1, [BOB])];
    const counted = [row(ALICE, "A")];
    const standings = [standing(1, ALICE), standing(2, CAROL)];
    const cup = (over: object) =>
        told(month(ALICE, { entries, counted, standings, ...over })).at(-1);
    assert.equal(cup({})?.line.own, "1st in the Collector's Cup.");
    assert.equal(cup({ final: true })?.line.own, "You won the Collector's Cup.");
    assert.equal(cup({ final: true })?.small.own, "400 XTZ. Winner take all.");
});

test("the best line is the rarest thing the month did", () => {
    const best = (input: Parameters<typeof month>[1]) => bestLine(month(ALICE, input), nameOf);
    const won = { standings: [standing(1, ALICE)], final: true };
    assert.equal(best({ entries: everyDay, ...won }), "Won the Collector's Cup.");
    assert.equal(best({ entries: everyDay }), "31 days. 31 pieces. Every single one.");
    assert.equal(
        best({ entries: [...everyDay, entry("E31", 1, [ALICE])] }),
        "31 days. Every single one.",
        "with a second piece on a day, the count of pieces is another number",
    );
    const some = (n: number) => everyDay.slice(0, n);
    assert.equal(
        best({ entries: some(9), ...won, final: false }),
        "1st in the Collector's Cup so far.",
    );
    assert.equal(best({ entries: some(9) }), "9 days straight.");
    assert.equal(best({ entries: some(6) }), "Made 6 pieces.");
});

test("a wall takes every still once, in order, in rows as even as they come", () => {
    for (let n = 1; n <= 48; n++) {
        const items = Array.from({ length: n }, (_, i) => i);
        for (const aspect of [0.46, 1, 1.9]) {
            const rows = wallRows(items, aspect);
            assert.deepEqual(rows.flat(), items);
            const sizes = rows.map((r) => r.length);
            assert.ok(Math.min(...sizes) > 0 && Math.max(...sizes) - Math.min(...sizes) <= 1);
        }
    }
    assert.deepEqual(wallRows([], 1), []);
    assert.deepEqual(spread([1, 2, 3, 4, 5], 3), [1, 3, 5]);
    assert.deepEqual(spread([1, 2], 3), [1, 2]);
});

console.log(`\n${passed} passed`);
