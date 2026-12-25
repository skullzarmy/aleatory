/**
 * Genuary Wrapped: what a month adds up to, the line it leads with, the facts
 * around it and the picture of its stamps.
 *
 * Run: npx tsx src/lib/genuary-wrapped.test.ts
 */
import assert from "node:assert/strict";
import type { CupExcludedRow, CupStandingRow, CupTransactionRow } from "./genuary-cup-core.mjs";
import type { Collect } from "./genuary-stamp-ledger";
import { sampleStampCard, stampCard, type StampEntry } from "./genuary-stamps";
import { stampPile, wrapped, wrappedFacts, wrappedHeadline, type Wrapped } from "./genuary-wrapped";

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
const standing = (rank: number, wallet: string, linkedWallets?: string[]): CupStandingRow => ({
    rank,
    wallet,
    totalMutez: "1",
    countedCount: 1,
    reachedAt: at(1),
    reachedOpId: 1,
    linkedWallets,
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
        windowStartIso: START,
        entries,
        count: { counted, excluded, standings },
        countIsFinal: input.final ?? false,
    });
}

test("counts pieces, artists and the artist collected most", () => {
    const entries = [entry("A", 1, [BOB]), entry("B", 2, [CAROL]), entry("C", 3, [BOB])];
    const m = month(ALICE, {
        entries,
        counted: [row(ALICE, "A"), row(ALICE, "A", "1"), row(ALICE, "B"), row(ALICE, "C")],
    });
    assert.deepEqual(m.collected, { pieces: 4, artists: 2 });
    assert.deepEqual(m.favorite, { artist: BOB, pieces: 3 });
});

test("a piece bought back counts once, and one piece alone makes no favorite", () => {
    const m = month(ALICE, {
        entries: [entry("A", 1, [BOB])],
        counted: [row(ALICE, "A"), row(ALICE, "A")],
    });
    assert.equal(m.collected.pieces, 1);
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
            out(row(ALICE, "A", "1"), "linked-wallet"),
            out(row(ALICE, "A", "2"), "sold-back"),
            out(row(ALICE, "MINE"), "ineligible"),
        ],
    });
    assert.deepEqual(m.collected, { pieces: 2, artists: 1 });
    assert.equal(m.cup, null);
});

test("an artist sees what others collected, each wallet once", () => {
    const m = month(BOB, {
        entries: [entry("A", 1, [BOB]), entry("B", 2, [BOB])],
        counted: [row(ALICE, "A"), row(ALICE, "B"), row(CAROL, "A", "1")],
        excluded: [out(row(BOB, "A", "2"), "own-generator")],
    });
    assert.deepEqual(m.made, { entries: 2, pieces: 3, collectors: 2 });
    assert.deepEqual(m.collected, { pieces: 0, artists: 0 });
});

test("a streak takes making or collecting on the day itself", () => {
    const entries = [
        entry("M1", 1, [ALICE]),
        entry("G2", 2, [BOB]),
        entry("M3", 3, [ALICE]),
        entry("L4", 4, [BOB]),
    ];
    const collects = {
        G2: { tokenId: "0", seed: "s2", at: at(2) },
        L4: { tokenId: "0", seed: "s4", at: at(9) },
    };
    const m = month(ALICE, { entries, collects });
    assert.equal(m.card.stampedDays, 4);
    assert.equal(m.streak, 3);
});

test("a linked wallet finishes where its group does", () => {
    const m = month(CAROL, { standings: [standing(1, BOB), standing(2, ALICE, [CAROL])] });
    assert.deepEqual(m.cup, { rank: 2, of: 2, final: false });
});

test("the headline picks the rarest thing the month did", () => {
    const everyDay = Array.from({ length: 31 }, (_, i) => entry(`E${i}`, i + 1, [ALICE]));
    const won = { standings: [standing(1, ALICE)], final: true };
    assert.equal(
        wrappedHeadline(month(ALICE, { entries: everyDay, ...won }))?.line,
        "days. 31 pieces. Every single one.",
    );
    assert.equal(
        wrappedHeadline(month(ALICE, { entries: [...everyDay, entry("E31", 1, [ALICE])] }))?.line,
        "days. Every single one.",
        "with a second piece on a day, the count of pieces is another number",
    );
    const five = everyDay.slice(0, 5);
    assert.deepEqual(wrappedHeadline(month(ALICE, { entries: five, ...won })), {
        figure: "1st",
        line: "in the Collector's Cup",
        saidBy: ["cup"],
    });
    assert.equal(
        wrappedHeadline(month(ALICE, { entries: five, ...won, final: false }))?.line,
        "in the Collector's Cup so far",
    );
    assert.equal(wrappedHeadline(month(ALICE, { entries: five }))?.line, "days in a row");
    assert.equal(
        wrappedHeadline(month(ALICE, { entries: five.slice(0, 1) }))?.line,
        "of 31 days stamped",
    );
    assert.equal(wrappedHeadline(month(ALICE, {})), null);
});

test("facts say only what happened, in the singular when it happened once", () => {
    const names = { favoriteName: "bob.tez", finalCountDate: "February 8, 2027" };
    const m = month(ALICE, {
        entries: [entry("M", 1, [ALICE]), entry("A", 1, [BOB])],
        counted: [row(BOB, "M"), row(ALICE, "A")],
        standings: [standing(1, BOB), standing(2, ALICE)],
    });
    const facts = Object.fromEntries(wrappedFacts(m, names).map((f) => [f.key, f]));
    assert.deepEqual(Object.keys(facts), ["days", "made", "collected", "cup"]);
    assert.equal(facts.made.value, "1 entry");
    assert.equal(facts.made.detail, "1 piece collected by 1 wallet");
    assert.equal(facts.collected.detail, "By 1 artist");
    assert.equal(facts.cup.value, "2nd of 2");
    assert.equal(facts.cup.detail, "Final count on February 8, 2027");
    assert.deepEqual(wrappedFacts(month(ALICE, {}), names), []);
});

test("the pile holds every stamp inside its frame and never changes", () => {
    const card = sampleStampCard();
    const pile = stampPile(card, 540, 530);
    assert.equal(pile, stampPile(card, 540, 530));
    const placed = [...pile.matchAll(/<svg x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height/g)]
        // A stamp's own drawings are placed too, in its 100 by 100 box.
        .filter((m) => pile.slice(m.index - 40, m.index).includes("rotate("));
    assert.equal(placed.length, card.madeCount + card.collectedCount);
    for (const [, x, y, size] of placed) {
        assert.ok(Number(x) >= 0 && Number(x) + Number(size) <= 540.1);
        assert.ok(Number(y) >= 0 && Number(y) + Number(size) <= 530.1);
    }
    assert.ok(!stampPile({ ...card, days: [] }, 540, 530).includes("<g"));
});

console.log(`\n${passed} passed`);
