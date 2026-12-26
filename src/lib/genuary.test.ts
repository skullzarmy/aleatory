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
    GENUARY_DAILY_DRAW_COPY,
    GENUARY_FREE_ENTRY_COPY,
    GENUARY_TAG,
    applyGenuaryPrefill,
    genuaryPublishNotes,
    currentGenuaryDayTag,
    dayCutoffIso,
    evaluateGenuaryEntry,
    formatDayTag,
    genuaryEntryDay,
    getGenuaryAwardsForWindow,
    getGenuaryClockState,
    hasGenuaryLookalikeTag,
    hasGenuaryTag,
    isGlobeSectionVisible,
    GENUARY_ENTRY_TAGS,
    parseGenuaryDay,
} from "./genuary";
import { GENUARY_ENTRY_TAGS as CORE_ENTRY_TAGS, hasGenuaryTagCore } from "./genuary-draw-core.mjs";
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

test("prize amounts are said in tez, biggest first", () => {
    assert.equal(GENUARY.prizes.totalPool, "3,400 tez");
    assert.equal(GENUARY.prizes.creatorPool, "3,000 tez");
    assert.equal(GENUARY.prizes.cupPool, "400 tez");
    assert.deepEqual(
        GENUARY.prizes.tiers.map((t) => [t.id, t.amount]),
        [
            ["grand", "1,000 tez"],
            ["weekly", "250 tez"],
            ["daily", "31 tez"],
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
        ...GENUARY.prizes.tiers.map((t) => `${t.label} ${t.summary}`),
        ...GENUARY.howToEnter.steps.map((s) => s.title),
        GENUARY.howToEnter.tip,
        GENUARY.grid.leadPrefix,
        GENUARY.grid.leadSuffix,
        GENUARY.grid.leadPublished,
        GENUARY.globe.heading,
        GENUARY.globe.bodyPrefix,
        GENUARY.globe.bodySuffix,
        ...GENUARY.globe.places.map((p) => `${p.name} ${p.description}`),
        GENUARY.globe.cta.label,
        GENUARY.globe.video.caption,
        GENUARY.globe.talks.heading,
        ...GENUARY.globe.talks.days,
        GENUARY.globe.talks.linePrefix,
        GENUARY.globe.talks.lineMiddle,
        GENUARY.globe.talks.lineSuffix,
        GENUARY.globe.firstTime.heading,
        ...GENUARY.globe.firstTime.items,
        GENUARY.tribute.explainer,
    ].join(" ");

    for (const term of ["TZIP-21", "zero-padded", "chain state", "generator metadata", "—"]) {
        assert.ok(
            !aboveFaq.toLowerCase().includes(term.toLowerCase()),
            `forbidden term "${term}" found above FAQ`,
        );
    }

    // Profile badges are described as permanent; tags never are.
    const allGenuaryCopy = JSON.stringify(GENUARY).replace(/permanent [^."]*badge/gi, "");
    assert.ok(
        !/permanent|can't be added|cannot be added/i.test(allGenuaryCopy),
        "Genuary copy must not claim tags are permanent or cannot be added after publishing",
    );
    assert.ok(!/\bfinale\b/i.test(allGenuaryCopy), "Genuary copy must use grand prize");
    assert.equal(
        GENUARY.howToEnter.steps[1].title,
        "Add the tag genuary27 or genuary2027. A day tag like day-01 is optional, for browsing.",
    );
    assert.deepEqual([...GENUARY.howToEnter.exampleTags], [GENUARY_TAG, "day-01"]);
    assert.equal(GENUARY.howToEnter.exampleLabel, "Your tags");
    assert.equal(
        GENUARY.howToEnter.tip,
        "use the day you publish, in UTC. If the day tag doesn't match, your piece still counts for the day it was published.",
    );
    const bridgeItem = GENUARY.whoItsFor.items.find((i) => i.text === "New to code?");
    assert.deepEqual(bridgeItem && "link" in bridgeItem ? bridgeItem.link : null, {
        label: "Start with The Bridge.",
        href: "/bridge",
    });
    const entryFaq = GENUARY.faq.items.find((i) => i.id === "entry");
    assert.equal(entryFaq?.link?.label, "Read the entry spec");
    assert.ok(entryFaq?.answer.includes("You can also add a day tag, like day-07"));
    const lateFaq = GENUARY.faq.items.find((i) => i.id === "late");
    assert.ok(!lateFaq?.answer.includes("Dec 28"));
    const payoutsFaq = GENUARY.faq.items.find((i) => i.id === "payouts");
    assert.ok(payoutsFaq?.answer.includes("January 11, 18 and 25, and February 4"));
    assert.ok(payoutsFaq?.answer.includes("February 8"));
    assert.ok(!payoutsFaq?.answer.includes("within 7 days"));
    assert.equal(GENUARY.hero.secondaryCta, "Follow along");
    assert.equal(GENUARY.grid.leadPrefix, "All 31 themes drop together.");
    assert.equal(GENUARY.grid.leadLinkLabel, "Follow us");
    assert.equal(GENUARY.grid.leadSuffix, "to catch them when they land.");
    assert.ok(!("tileHoverPrefix" in GENUARY.grid));
});

test("currentGenuaryDayTag returns day-01 before Jan, day-NN in Jan, and day-31 after Jan", () => {
    assert.equal(currentGenuaryDayTag(Date.parse("2026-12-28T12:00:00Z")), "day-01");
    assert.equal(currentGenuaryDayTag(Date.parse("2027-01-01T00:00:00Z")), "day-01");
    assert.equal(currentGenuaryDayTag(Date.parse("2027-01-09T23:59:59Z")), "day-09");
    assert.equal(currentGenuaryDayTag(Date.parse("2027-01-31T18:00:00Z")), "day-31");
    assert.equal(currentGenuaryDayTag(Date.parse("2027-02-01T00:00:00Z")), "day-31");
});

test("genuaryEntryDay enforces UTC seal-day boundaries on Dec 31, Jan 1, Jan 31, and Feb 1", () => {
    assert.equal(genuaryEntryDay("2026-12-31T23:59:59Z"), null);
    assert.equal(genuaryEntryDay("2027-01-01T00:00:00Z"), 1);
    assert.equal(genuaryEntryDay("2027-01-01T23:59:59Z"), 1);
    assert.equal(genuaryEntryDay("2027-01-03T14:22:00Z"), 3);
    assert.equal(genuaryEntryDay("2027-01-31T00:00:00Z"), 31);
    assert.equal(genuaryEntryDay("2027-01-31T23:59:59Z"), 31);
    assert.equal(genuaryEntryDay("2027-02-01T00:00:00Z"), null);
    assert.equal(genuaryEntryDay(null), null);
    assert.equal(genuaryEntryDay("not-a-date"), null);
});

test("hasGenuaryLookalikeTag flags Genuary tags that leave out genuary27", () => {
    assert.equal(hasGenuaryLookalikeTag(["genuary", "2027"]), true);
    assert.equal(hasGenuaryLookalikeTag(["genuary2027", "genuary", "2027"]), false);
    assert.equal(hasGenuaryLookalikeTag(["Genuary"]), true);
    assert.equal(hasGenuaryLookalikeTag(["genuary27", "genuary2027"]), false);
    assert.equal(hasGenuaryLookalikeTag(["generative"]), false);
    assert.equal(hasGenuaryLookalikeTag(undefined), false);
});

test("hasGenuaryTag normalizes case, whitespace, and enforces the 10-tag ceiling", () => {
    assert.equal(hasGenuaryTag(["genuary27"]), true);
    assert.equal(hasGenuaryTag(["  GENUARY27  "]), true);
    assert.equal(hasGenuaryTag(["art", "GeNuArY27", "tezos"]), true);
    assert.equal(hasGenuaryTag(["day-01"]), false);
    assert.equal(hasGenuaryTag(["genuary2027"]), true);
    assert.equal(hasGenuaryTag(["  GENUARY2027 "]), true);
    assert.equal(hasGenuaryTag(["genuary", "2027"]), false);
    assert.deepEqual([...GENUARY_ENTRY_TAGS], [...CORE_ENTRY_TAGS]);
    assert.equal(hasGenuaryTagCore(["genuary2027"]), true);
    assert.equal(hasGenuaryTagCore(["Genuary27"]), true);
    assert.equal(hasGenuaryTagCore(["genuary"]), false);
    assert.equal(parseGenuaryDay(["genuary2027", "day-04"]), 4);
    assert.deepEqual(
        applyGenuaryPrefill(["genuary2027", "day-04"], false, new Date("2027-01-04T12:00:00Z"))
            .tags,
        ["day-04"],
    );
    assert.equal(hasGenuaryTag(null), false);
    const overflowing = ["t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8", "t9", "t10", GENUARY_TAG];
    assert.equal(hasGenuaryTag(overflowing), false);
});

test("evaluateGenuaryEntry uses seal day over disagreeing day tag, rejects post-cutoff tag, and excludes blocklisted generators", () => {
    // Day tag says day-01, sealed on Jan 3 UTC -> counts for Day 3.
    const disagree = evaluateGenuaryEntry({
        address: "KT1EntryOne",
        sealedAtIso: "2027-01-03T12:00:00Z",
        tagsAtCutoff: ["genuary27", "day-01"],
        blocked: new Set(),
    });
    assert.deepEqual(disagree, { eligible: true, day: 3, browseDay: 1 });

    // Tag-only entry without day-NN still counts for its seal day.
    const singleTag = evaluateGenuaryEntry({
        address: "KT1EntryTwo",
        sealedAtIso: "2027-01-07T00:00:00Z",
        tagsAtCutoff: ["GENUARY27"],
        blocked: new Set(),
    });
    assert.deepEqual(singleTag, { eligible: true, day: 7, browseDay: null });

    // Tag added after cutoff means cutoff snapshot lacked genuary27 -> not an entry.
    const afterCutoff = evaluateGenuaryEntry({
        address: "KT1LateTag",
        sealedAtIso: "2027-01-05T18:00:00Z",
        tagsAtCutoff: ["generative"],
        blocked: new Set(),
    });
    assert.deepEqual(afterCutoff, {
        eligible: false,
        reason: "Missing tag at cutoff",
        day: 5,
    });

    // Blocklisted generator is excluded with reason "Blocklisted".
    const blocked = evaluateGenuaryEntry({
        address: "KT1BlockedGen",
        sealedAtIso: "2027-01-05T18:00:00Z",
        tagsAtCutoff: ["genuary27"],
        blocked: new Set(["KT1BlockedGen"]),
    });
    assert.deepEqual(blocked, {
        eligible: false,
        reason: "Blocklisted",
        day: 5,
    });
});

test("Studio names a day only while the event runs, on the real calendar and a rehearsal's", () => {
    const at = (iso: string, start?: string) => genuaryPublishNotes(Date.parse(iso), start);

    const december = at("2026-12-31T23:59:59Z");
    assert.equal(
        december.checkbox,
        "Genuary starts January 1 at 00:00 UTC. Publish from then on to enter.",
    );
    assert.equal(
        december.publishCheck,
        "Genuary entry: publish on or after January 1, 00:00 UTC to enter. Pieces published earlier are outside the event.",
    );

    assert.match(at("2027-01-01T00:00:00Z").checkbox, /It's Day 1 in UTC right now \(00:00 UTC\)/);
    assert.match(at("2027-01-31T23:59:59Z").publishCheck, /counts for Day 31,/);

    const ended = "Genuary 2027 has ended. New pieces are welcome any day.";
    assert.deepEqual(at("2027-02-01T00:00:00Z"), { checkbox: ended, publishCheck: ended });

    const start = "2026-12-20T00:00:00.000Z";
    assert.match(at("2026-12-19T12:00:00Z", start).checkbox, /starts December 20 at 00:00 UTC/);
    assert.match(at("2026-12-26T12:34:00Z", start).checkbox, /Day 7 .*\(12:34 UTC\)/);
});

test("applyGenuaryPrefill handles 2+ free slots, 1 free slot, 0 free slots, and unchecking", () => {
    const jan7 = new Date("2027-01-07T15:30:00Z");

    const twoFree = applyGenuaryPrefill(["generative"], true, jan7);
    assert.equal(twoFree.error, null);
    assert.deepEqual(twoFree.tags, ["generative", "genuary27", "day-07"]);

    const nineTags = ["t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8", "t9"];
    const oneFree = applyGenuaryPrefill(nineTags, true, jan7);
    assert.equal(oneFree.error, null);
    assert.deepEqual(oneFree.tags, [...nineTags, "genuary27"]);

    const tenTags = [...nineTags, "t10"];
    const zeroFree = applyGenuaryPrefill(tenTags, true, jan7);
    assert.equal(zeroFree.error, "Genuary needs 1 tag slot. Remove a tag to add genuary27.");
    assert.deepEqual(zeroFree.tags, tenTags);

    const unchecked = applyGenuaryPrefill(
        ["generative", "genuary27", "day-07"],
        false,
        jan7,
        10,
        "day-07",
    );
    assert.equal(unchecked.error, null);
    assert.deepEqual(unchecked.tags, ["generative"]);

    // Before Jan 1 UTC clamps to day-01; after Jan 31 UTC clamps to day-31.
    const dec = applyGenuaryPrefill([], true, new Date("2026-12-15T12:00:00Z"));
    assert.deepEqual(dec.tags, ["genuary27", "day-01"]);
    assert.equal(dec.addedDayTag, "day-01");

    const feb = applyGenuaryPrefill([], true, new Date("2027-02-10T12:00:00Z"));
    assert.deepEqual(feb.tags, ["genuary27", "day-31"]);
    assert.equal(feb.addedDayTag, "day-31");

    // Unchecking preserves a pre-existing day tag that the checkbox did not add.
    const keptExisting = applyGenuaryPrefill(["day-03", "genuary27"], false, jan7, 10, null);
    assert.deepEqual(keptExisting.tags, ["day-03"]);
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

test("showRules flag is on and free-entry copy matches official wording", () => {
    assert.equal(GENUARY.showRules, true);
    assert.equal(GENUARY.rules.href, "/genuary/rules");
    assert.equal(GENUARY.rules.prefix, "No purchase necessary.");
    assert.equal(GENUARY.rules.linkLabel, "See the official rules.");
    assert.ok(GENUARY_FREE_ENTRY_COPY.includes('with the subject "Genuary Day N",'));
    assert.ok(GENUARY_FREE_ENTRY_COPY.includes("One free entry per person per event day."));
    assert.ok(!GENUARY_FREE_ENTRY_COPY.includes("One free entry per address per day."));
});

test("rehearsal window shifts day cutoffs, entry days, clock state, and award schedules", () => {
    const start = "2026-12-01T00:00:00.000Z";
    assert.equal(dayCutoffIso(1, start), "2026-12-02T00:00:00.000Z");
    assert.equal(dayCutoffIso(10, start), "2026-12-11T00:00:00.000Z");
    assert.equal(genuaryEntryDay("2026-12-01T05:00:00Z", start), 1);
    assert.equal(genuaryEntryDay("2026-12-12T12:00:00Z", start), 12);
    assert.equal(genuaryEntryDay("2026-11-30T23:59:59Z", start), null);
    assert.deepEqual(getGenuaryClockState(Date.parse("2026-12-05T12:00:00Z"), start), {
        phase: "live",
        day: 5,
    });
    const awards = getGenuaryAwardsForWindow(start);
    assert.equal(awards[0].id, "week-1");
    assert.equal(awards[0].votingStartIso, "2026-12-08T00:00:00.000Z");
    assert.equal(awards[0].votingEndIso, "2026-12-11T00:00:00.000Z");
});

test("getGenuaryClockState handles before, live, and after January 2027 UTC", () => {
    const before = getGenuaryClockState(Date.parse("2026-12-30T22:45:00Z"));
    assert.deepEqual(before, { phase: "before", days: 1, hours: 1, minutes: 15, seconds: 0 });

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
    const fg = readThemeVars("--foreground");
    const card = readThemeVars("--card-background");
    const accent = readThemeVars("--genuary");
    const accentFg = readThemeVars("--genuary-foreground");
    const soft = readThemeVars("--genuary-soft");
    const softFg = readThemeVars("--genuary-soft-foreground");

    assert.ok(contrast(accentFg.light, accent.light) >= 4.5, "light CTA text on accent");
    assert.ok(contrast(accent.light, bg.light) >= 4.5, "light accent text on page");
    assert.ok(contrast(accent.light, card.light) >= 4.5, "light accent text on card");
    assert.ok(contrast(softFg.light, soft.light) >= 4.5, "light soft badge text");
    assert.ok(contrast(fg.light, soft.light) >= 4.5, "light foreground text on soft band");
    assert.ok(contrast(accent.light, soft.light) >= 3.0, "light large display accent on soft band");

    assert.ok(contrast(accentFg.dark, accent.dark) >= 4.5, "dark CTA text on accent");
    assert.ok(contrast(accent.dark, bg.dark) >= 4.5, "dark accent text on page");
    assert.ok(contrast(accent.dark, card.dark) >= 4.5, "dark accent text on card");
    assert.ok(contrast(softFg.dark, soft.dark) >= 4.5, "dark soft badge text");
    assert.ok(contrast(fg.dark, soft.dark) >= 4.5, "dark foreground text on soft band");
    assert.ok(contrast(accent.dark, soft.dark) >= 3.0, "dark large display accent on soft band");
});

test("daily draw copy replaces block-hash seeding across public Genuary pages", () => {
    const expected =
        "Each day's winner is drawn at random from all valid entries for that UTC day, including free entries received by email. The winner is posted here once the draw is recorded.";
    assert.equal(GENUARY_DAILY_DRAW_COPY, expected);

    for (const relPath of [
        "src/app/genuary/rules/page.tsx",
        "src/app/docs/genuary-draw/page.tsx",
        "src/app/docs/page.tsx",
        "src/lib/genuary.ts",
        "docs/genuary/draw.md",
    ]) {
        const content = readFileSync(relPath, "utf8");
        assert.doesNotMatch(
            content,
            /block hash|block-hash|seeded by/i,
            `${relPath} must not describe block-hash seeding`,
        );
    }
    assert.ok(
        readFileSync("docs/genuary/draw.md", "utf8").includes(
            "The winner is posted on the Genuary page once the draw is recorded.",
        ),
    );
});

test("globe section defines talk days, end date visibility window, and Yoeshi Labs credit", () => {
    assert.deepEqual([...GENUARY.globe.talks.days], ["Jan 11", "Jan 18", "Jan 25", "Feb 8"]);
    assert.equal(GENUARY.globe.showUntilIso, "2027-02-09T00:00:00Z");

    assert.equal(isGlobeSectionVisible(Date.parse("2026-12-22T00:00:00Z")), true);
    assert.equal(isGlobeSectionVisible(Date.parse("2027-01-01T00:00:00Z")), true);
    assert.equal(isGlobeSectionVisible(Date.parse("2027-02-08T23:59:59Z")), true);
    assert.equal(isGlobeSectionVisible(Date.parse("2027-02-09T00:00:00Z")), false);
    assert.equal(isGlobeSectionVisible(Date.parse("2027-02-10T00:00:00Z")), false);

    const artOnTezosIdx = GENUARY.credits.items.findIndex((c) => c.name === "Art on Tezos");
    assert.ok(artOnTezosIdx >= 0);
    assert.deepEqual(GENUARY.credits.items[artOnTezosIdx + 1], {
        name: "Yoeshi Labs",
        role: "The Globe",
        href: "https://yoeshi.art",
        linkLabel: "yoeshi.art",
        external: true,
    });
});

console.log(failures === 0 ? "\nAll Genuary checks passed.\n" : `\n${failures} failure(s).\n`);
process.exit(failures === 0 ? 0 : 1);
