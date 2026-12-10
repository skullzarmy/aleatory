/**
 * Genuary 2027 config invariants, tag matching, countdown, generative art,
 * and WCAG 2.2 AA event accent contrast tests.
 *
 * Run: npm run test:genuary
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BRAND } from "./config";
import {
    GENUARY,
    GENUARY_TAG,
    dayCutoffIso,
    formatDayTag,
    formatTotalPoolLine,
    getGenuaryClockState,
    parseGenuaryDay,
} from "./genuary";
import {
    buildHeroSketch,
    dayArtSeed,
    formatSeedHex,
    renderGenerativeSvg,
    renderOgGenerativeSvg,
} from "./genuary-art";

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

const channels = (hex: string) =>
    (hex.replace("#", "").match(/../g) ?? []).map((h) => Number.parseInt(h, 16) / 255);
const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function luminance(hex: string): number {
    const [r, g, b] = channels(hex).map(linear);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}
function hslToHex(h: number, s: number, l: number): string {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    const [r, g, b] =
        h < 60
            ? [c, x, 0]
            : h < 120
              ? [x, c, 0]
              : h < 180
                ? [0, c, x]
                : h < 240
                  ? [0, x, c]
                  : h < 300
                    ? [x, 0, c]
                    : [c, 0, x];
    const to = (v: number) =>
        Math.round((v + m) * 255)
            .toString(16)
            .padStart(2, "0");
    return `#${to(r)}${to(g)}${to(b)}`;
}
function readThemeVars(varName: string): { light: string; dark: string } {
    const css = readFileSync("src/app/globals.css", "utf8");
    const re = new RegExp(`${varName}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`, "g");
    const found = [...css.matchAll(re)].map((m) =>
        hslToHex(Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100),
    );
    assert.ok(found.length >= 2, `expected light and dark values for ${varName}`);
    return { light: found[0], dark: found[1] };
}

console.log("\nGenuary 2027\n");

test("totalPool is shown via showTotal while per-tier amounts stay hidden behind showAmounts", () => {
    assert.equal(GENUARY.prizes.totalPool, "3,000 tez");
    assert.equal(GENUARY.prizes.showTotal, true);
    assert.equal(formatTotalPoolLine(), "3,000 tez in prizes");
    assert.equal(formatTotalPoolLine({ totalPool: "3,000 tez", showTotal: false }), null);

    assert.equal(GENUARY.prizes.showAmounts, false);
    assert.deepEqual(
        GENUARY.prizes.tiers.map((t) => [t.id, t.amount]),
        [
            ["daily", "30 tez / day"],
            ["weekly", "250 tez / week"],
            ["grand", "1,050 tez"],
        ],
    );
    assert.deepEqual(
        GENUARY.prizes.weeks.map((w) => [w.startDay, w.endDay]),
        [
            [1, 7],
            [8, 14],
            [15, 21],
            [22, 31],
        ],
    );
});

test("hero and meta pull brand name from BRAND", () => {
    assert.ok(GENUARY.hero.title.includes(BRAND.name));
    assert.ok(GENUARY.hero.subtitle.includes(BRAND.name));
    assert.ok(GENUARY.meta.description.includes(BRAND.name));
    assert.ok(GENUARY.meta.ogAlt.includes(BRAND.name));
});

test("copy constraints: hero <= 20 words, no jargon above FAQ, no em dashes", () => {
    const heroWords = GENUARY.hero.summary.trim().split(/\s+/).length;
    assert.ok(heroWords <= 20, `hero summary has ${heroWords} words (max 20)`);

    const aboveFaq = [
        GENUARY.hero.eyebrow,
        GENUARY.hero.subtitle,
        GENUARY.hero.summary,
        ...GENUARY.whoItsFor.items.map((i) => i.text),
        GENUARY.prizes.summary,
        GENUARY.prizes.closer,
        ...GENUARY.prizes.tiers.map((t) => `${t.label} ${t.summary}`),
        ...GENUARY.howToEnter.steps.map((s) => s.title),
        GENUARY.howToEnter.tip,
        GENUARY.grid.leadPrefix,
        GENUARY.grid.leadSuffix,
    ].join(" ");

    for (const term of ["TZIP-21", "zero-padded", "chain state", "generator metadata", "—"]) {
        assert.ok(
            !aboveFaq.toLowerCase().includes(term.toLowerCase()),
            `forbidden term "${term}" found above FAQ`,
        );
    }

    const allGenuaryCopy = JSON.stringify(GENUARY);
    assert.ok(
        !/permanent|can't be added|cannot be added/i.test(allGenuaryCopy),
        "Genuary copy must not claim tags are permanent or cannot be added after publishing",
    );
    assert.ok(!/\bfinale\b/i.test(allGenuaryCopy), "Genuary copy must use grand prize");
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

test("getGenuaryClockState handles before, live, and after January 2027 UTC", () => {
    const before = getGenuaryClockState(Date.parse("2026-12-30T22:45:00Z"));
    assert.deepEqual(before, { phase: "before", days: 1, hours: 1, minutes: 15 });

    const day1 = getGenuaryClockState(Date.parse("2027-01-01T00:00:00Z"));
    assert.deepEqual(day1, { phase: "live", day: 1 });

    const day31 = getGenuaryClockState(Date.parse("2027-01-31T23:59:59Z"));
    assert.deepEqual(day31, { phase: "live", day: 31 });

    const after = getGenuaryClockState(Date.parse("2027-02-01T00:00:00Z"));
    assert.deepEqual(after, { phase: "after" });
});

test("generative art engine is deterministic per day and varies across days", () => {
    const day1a = renderGenerativeSvg(dayArtSeed(1), { family: 0 });
    const day1b = renderGenerativeSvg(dayArtSeed(1), { family: 0 });
    const day2 = renderGenerativeSvg(dayArtSeed(2), { family: 1 });
    assert.equal(day1a, day1b);
    assert.notEqual(day1a, day2);
    assert.ok(day1a.startsWith("<svg "));
    assert.ok(renderOgGenerativeSvg(dayArtSeed(1)).includes('viewBox="0 0 1200 630"'));
    assert.equal(formatSeedHex(0x1a2b), "0x00001a2b");
    const sketch = buildHeroSketch(dayArtSeed(1));
    assert.equal(sketch.ribbons.length, 24);
    assert.equal(sketch.arcs.length, 10);
});

test("event accent color clears WCAG 2.2 AA contrast in light and dark themes", () => {
    const bg = readThemeVars("--background");
    const card = readThemeVars("--card-background");
    const accent = readThemeVars("--genuary");
    const accentFg = readThemeVars("--genuary-foreground");
    const soft = readThemeVars("--genuary-soft");
    const softFg = readThemeVars("--genuary-soft-foreground");

    assert.ok(contrast(accentFg.light, accent.light) >= 4.5, "light CTA text on accent");
    assert.ok(contrast(accent.light, bg.light) >= 4.5, "light accent text on page");
    assert.ok(contrast(accent.light, card.light) >= 4.5, "light accent text on card");
    assert.ok(contrast(softFg.light, soft.light) >= 4.5, "light soft badge text");

    assert.ok(contrast(accentFg.dark, accent.dark) >= 4.5, "dark CTA text on accent");
    assert.ok(contrast(accent.dark, bg.dark) >= 4.5, "dark accent text on page");
    assert.ok(contrast(accent.dark, card.dark) >= 4.5, "dark accent text on card");
    assert.ok(contrast(softFg.dark, soft.dark) >= 4.5, "dark soft badge text");
});

console.log(failures === 0 ? "\nAll Genuary checks passed.\n" : `\n${failures} failure(s).\n`);
process.exit(failures === 0 ? 0 : 1);
