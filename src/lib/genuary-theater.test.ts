/**
 * The theater's running order: in order, shuffled, and around entries that
 * failed to run.
 *
 * Run: npx tsx src/lib/genuary-theater.test.ts
 */
import assert from "node:assert/strict";
import { nextEntry, type TheaterEntry } from "./genuary-theater";

let passed = 0;
function test(name: string, fn: () => void) {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
}

const entries: TheaterEntry[] = ["A", "B", "C", "D"].map((address, i) => ({
    address,
    name: address,
    artists: ["Artist"],
    day: i + 1,
    theme: null,
    coverUrl: null,
}));

const next = (
    current: string | null,
    over: { shuffle?: boolean; seen?: string[]; failed?: string[]; from?: TheaterEntry[] } = {},
    random?: () => number,
) =>
    nextEntry(
        over.from ?? entries,
        {
            current,
            shuffle: over.shuffle ?? false,
            seen: new Set(over.seen),
            failed: new Set(over.failed),
        },
        random,
    )?.address ?? null;

test("in order it starts at the first and wraps after the last", () => {
    assert.equal(next(null), "A");
    assert.equal(next("B"), "C");
    assert.equal(next("D"), "A");
});

test("an entry that failed sits out", () => {
    assert.equal(next("A", { failed: ["B", "C"] }), "D");
    assert.equal(next("D", { failed: ["A"] }), "B");
});

test("shuffled, everything is on once before anything repeats", () => {
    for (let round = 0; round < 50; round++) {
        const seen: string[] = [];
        let current: string | null = null;
        while (seen.length < entries.length) {
            current = next(current, { shuffle: true, seen });
            assert.ok(current && !seen.includes(current));
            seen.push(current);
        }
        assert.notEqual(next(current, { shuffle: true, seen }), current);
    }
});

test("one entry follows itself, and an empty list ends", () => {
    assert.equal(next("A", { from: [entries[0]] }), "A");
    assert.equal(next("A", { from: [] }), null);
    assert.equal(next("A", { failed: ["A", "B", "C", "D"] }), null);
});

test("an entry that left the list hands over to the first", () => {
    assert.equal(next("GONE"), "A");
});

console.log(`\n${passed} passed`);
