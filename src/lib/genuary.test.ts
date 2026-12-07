/**
 * Genuary 2027 config invariants and tag matching tests.
 *
 * Run: npm run test:genuary
 */
import assert from "node:assert/strict";
import { BRAND } from "./config";
import { GENUARY, GENUARY_TAG, dayCutoffIso, formatDayTag, parseGenuaryDay } from "./genuary";

let failures = 0;
function test(name: string, fn: () => void) {
    try {
        fn();
        console.log(`  ok   ${name}`);
    } catch (e) {
        failures++;
        console.log(`  FAIL ${name}`);
        console.log(`       ${e instanceof Error ? e.message : String(e)}`);
    }
}

console.log("\nGenuary 2027\n");

test("prize amounts are hidden by default", () => {
    assert.equal(GENUARY.prizes.showAmounts, false);
});

test("hero and meta pull brand name from BRAND", () => {
    assert.ok(GENUARY.hero.title.includes(BRAND.name));
    assert.ok(GENUARY.meta.description.includes(BRAND.name));
    assert.ok(GENUARY.meta.ogAlt.includes(BRAND.name));
});

test("formatDayTag zero-pads days 1 through 31", () => {
    assert.equal(formatDayTag(1), "day-01");
    assert.equal(formatDayTag(9), "day-09");
    assert.equal(formatDayTag(10), "day-10");
    assert.equal(formatDayTag(31), "day-31");
});

test("formatDayTag rejects out-of-range days", () => {
    assert.throws(() => formatDayTag(0), RangeError);
    assert.throws(() => formatDayTag(32), RangeError);
    assert.throws(() => formatDayTag(1.5), RangeError);
});

test("parseGenuaryDay matches case-insensitively with trimming", () => {
    assert.equal(parseGenuaryDay(["genuary27", "day-01"]), 1);
    assert.equal(parseGenuaryDay(["  GENUARY27 ", " DAY-31 "]), 31);
    assert.equal(parseGenuaryDay(["Generative", "Genuary27", "Day-07", "p5"]), 7);
});

test("parseGenuaryDay selects the lowest day when several day tags exist", () => {
    assert.equal(parseGenuaryDay([GENUARY_TAG, "day-14", "day-03", "day-22"]), 3);
    assert.equal(parseGenuaryDay([GENUARY_TAG, "DAY-31", "day-01"]), 1);
});

test("parseGenuaryDay requires both event tag and zero-padded valid day tag", () => {
    assert.equal(parseGenuaryDay(["day-01"]), null);
    assert.equal(parseGenuaryDay([GENUARY_TAG]), null);
    assert.equal(parseGenuaryDay([GENUARY_TAG, "day-1"]), null);
    assert.equal(parseGenuaryDay([GENUARY_TAG, "day-00"]), null);
    assert.equal(parseGenuaryDay([GENUARY_TAG, "day-32"]), null);
    assert.equal(parseGenuaryDay(null), null);
    assert.equal(parseGenuaryDay([]), null);
});

test("parseGenuaryDay respects cleanTags 10-tag ceiling", () => {
    const overflowing = [
        "t1",
        "t2",
        "t3",
        "t4",
        "t5",
        "t6",
        "t7",
        "t8",
        "t9",
        GENUARY_TAG,
        "day-01",
    ];
    assert.equal(parseGenuaryDay(overflowing), null);
});

test("dayCutoffIso produces Jan N+1 00:00 UTC and Feb 1 for day 31", () => {
    assert.equal(dayCutoffIso(1), "2027-01-02T00:00:00.000Z");
    assert.equal(dayCutoffIso(15), "2027-01-16T00:00:00.000Z");
    assert.equal(dayCutoffIso(31), "2027-02-01T00:00:00.000Z");
    assert.throws(() => dayCutoffIso(0), RangeError);
    assert.throws(() => dayCutoffIso(32), RangeError);
});

console.log(failures === 0 ? "\nAll Genuary checks passed.\n" : `\n${failures} failure(s).\n`);
process.exit(failures === 0 ? 0 : 1);
