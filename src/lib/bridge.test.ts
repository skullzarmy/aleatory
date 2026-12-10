/**
 * CI conformance, step completion, sketch verification, and link hygiene tests
 * for The Bridge (/bridge).
 *
 * Run: npm run test:bridge
 */
import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync } from "node:fs";
import vm from "node:vm";
import {
    BRIDGE_GLOSSARY,
    BRIDGE_SPANS,
    BRIDGE_TOTAL_SPANS,
    bridgeSpanTitle,
} from "./bridge-content";
import {
    EMPTY_INTERACTION_FLAGS,
    evaluateSpanCompletion,
    parseSketchVariables,
} from "./bridge-detect";
import { emptyProgress, getResumeSpan, getSpanStatus } from "./bridge-progress";
import {
    BRIDGE_SKETCHES,
    addAleaReady,
    injectSpan6Features,
    stripAleaReady,
} from "./bridge-sketches";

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

const coreSrc = readFileSync("src/lib/harness-core.js", "utf8");
const coreSandbox: Record<string, unknown> = {};
vm.runInNewContext(`${coreSrc}\nthis.xmur3 = xmur3; this.sfc32 = sfc32;`, coreSandbox);
const xmur3 = coreSandbox.xmur3 as (str: string) => () => number;
const sfc32 = coreSandbox.sfc32 as (a: number, b: number, c: number, d: number) => () => number;

function extractInlineScript(html: string): string | null {
    const open = "<script>";
    const close = "</script>";
    const start = html.indexOf(open);
    if (start === -1) return null;
    const end = html.indexOf(close, start + open.length);
    if (end === -1) return null;
    return html.slice(start + open.length, end);
}

function runSketchInVm(html: string, seed: string) {
    const script = extractInlineScript(html);
    assert.ok(script, "sketch contains inline <script>");
    const ops: string[] = [];
    let ready = false;
    let features: Record<string, unknown> | null = null;
    const s = xmur3(seed);
    const rand = sfc32(s(), s(), s(), s());
    const alea = {
        seed,
        hash: seed,
        params: {},
        rand,
        random: rand,
        randInt: (lo: number, hi: number) => Math.floor(rand() * (hi - lo + 1)) + lo,
        randBetween: (lo: number, hi: number) => lo + rand() * (hi - lo),
        pick: <T>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)],
        chance: (p: number) => rand() < p,
        param: (_k: string, fb: unknown) => fb,
        features: (o: Record<string, unknown>) => {
            features = o;
            return o;
        },
        ready: () => {
            ready = true;
        },
    };
    let fill = "#000000";
    const ctx = {
        set fillStyle(v: string) {
            fill = String(v);
        },
        get fillStyle() {
            return fill;
        },
        scale() {},
        fillRect(x: number, y: number, w: number, h: number) {
            ops.push(`R:${x.toFixed(2)},${y.toFixed(2)},${w.toFixed(2)},${h.toFixed(2)},${fill}`);
        },
        beginPath() {},
        arc(x: number, y: number, r: number) {
            ops.push(`C:${x.toFixed(2)},${y.toFixed(2)},${r.toFixed(2)},${fill}`);
        },
        fill() {},
    };
    vm.runInNewContext(script, {
        Math: Object.assign(Object.create(Math), { random: rand }),
        window: { $alea: alea, innerWidth: 1000, innerHeight: 1000, devicePixelRatio: 1 },
        document: { getElementById: () => ({ width: 1000, height: 1000, getContext: () => ctx }) },
    });
    return { ops, ready, features };
}

console.log("\nThe Bridge\n");

test("all 8 spans and 10 glossary entries exist with expected page titles", () => {
    assert.equal(BRIDGE_SPANS.length, BRIDGE_TOTAL_SPANS);
    assert.equal(BRIDGE_GLOSSARY.length, 10);
    assert.equal(
        bridgeSpanTitle(BRIDGE_SPANS[2]),
        "Step 3 of 8: The brush that paints differently · The Bridge",
    );
});

test("all 8 starting sketches and reference solutions pass conformance and determinism checks", () => {
    for (let n = 1; n <= 8; n++) {
        const pair = BRIDGE_SKETCHES[n];
        assert.ok(pair, `sketch pair for span ${n}`);

        for (const [kind, html] of [
            ["start", pair.start],
            ["reference", pair.reference],
        ] as const) {
            assert.ok(html.startsWith("<!doctype html>"), `span ${n} ${kind} starts with doctype`);
            assert.ok(
                Buffer.byteLength(html, "utf8") < 16_000,
                `span ${n} ${kind} fits comfortably in one operation`,
            );
            assert.ok(
                !/\b(fetch|XMLHttpRequest|WebSocket|Math\.random|Date\.now|new Date)\b/.test(html),
                `span ${n} ${kind} uses no network or unseeded sources`,
            );
            assert.ok(!/https?:\/\//.test(html), `span ${n} ${kind} embeds no external URLs`);

            const runA = runSketchInVm(html, pair.referenceSeed);
            const runB = runSketchInVm(html, pair.referenceSeed);
            assert.deepEqual(runA.ops, runB.ops, `span ${n} ${kind} is deterministic`);
            assert.ok(runA.ops.length >= 2, `span ${n} ${kind} draws visible shapes`);

            if (n === 7 && kind === "start") {
                assert.equal(runA.ready, false, "span 7 start omits alea.ready()");
            } else {
                assert.equal(runA.ready, true, `span ${n} ${kind} calls alea.ready()`);
            }
            if (n >= 6) {
                assert.ok(runA.features, `span ${n} ${kind} reports Palette and Density features`);
            }
        }
    }
});

test("all 8 build-time reference PNGs exist and are valid PNGs", () => {
    for (let n = 1; n <= 8; n++) {
        const path = `public/bridge/ref/span-${n}.png`;
        assert.ok(existsSync(path), `${path} exists`);
        const bytes = readFileSync(path);
        assert.equal(bytes[0], 0x89);
        assert.equal(bytes[1], 0x50);
        assert.equal(bytes[2], 0x4e);
        assert.equal(bytes[3], 0x47);
    }
});

test("step completion rules stay unticked on starting sketches and fire when solved", () => {
    // Span 1
    const s1 = BRIDGE_SKETCHES[1];
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 1,
            currentHtml: s1.start,
            startingHtml: s1.start,
            flags: EMPTY_INTERACTION_FLAGS,
        }),
        { "s1-color": false, "s1-size": false, "s1-pos": false },
    );
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 1,
            currentHtml: s1.reference,
            startingHtml: s1.start,
            flags: EMPTY_INTERACTION_FLAGS,
        }),
        { "s1-color": true, "s1-size": true, "s1-pos": true },
    );

    // Span 2
    const s2 = BRIDGE_SKETCHES[2];
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 2,
            currentHtml: s2.reference,
            startingHtml: s2.start,
            flags: EMPTY_INTERACTION_FLAGS,
        }),
        { "s2-grid": true, "s2-spacing": true, "s2-size": true },
    );

    // Span 3
    const s3 = BRIDGE_SKETCHES[3];
    const s3Solved = s3.reference.replace("#e4572e", "#112233");
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 3,
            currentHtml: s3Solved,
            startingHtml: s3.start,
            flags: EMPTY_INTERACTION_FLAGS,
        }),
        { "s3-wobble": true, "s3-sizes": true, "s3-colors": true },
    );

    // Span 4
    const s4 = BRIDGE_SKETCHES[4];
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 4,
            currentHtml: s4.start,
            startingHtml: s4.start,
            flags: {
                ...EMPTY_INTERACTION_FLAGS,
                openedShowMore: true,
                goldChanceHitHigh: true,
                goldChanceChangedAfterHigh: true,
            },
        }),
        { "s4-more": true, "s4-gold-try": true, "s4-gold-rare": true },
    );

    // Span 5
    const s5 = BRIDGE_SKETCHES[5];
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 5,
            currentHtml: s5.reference,
            startingHtml: s5.start,
            flags: EMPTY_INTERACTION_FLAGS,
        }),
        { "s5-goal": true },
    );

    // Span 6
    const s6 = BRIDGE_SKETCHES[6];
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 6,
            currentHtml: s6.start.replace("const minCount = 60;", "const minCount = 80;"),
            startingHtml: s6.start,
            flags: { ...EMPTY_INTERACTION_FLAGS, showMoreCount: 3 },
        }),
        { "s6-goal": true },
    );

    // Span 7
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 7,
            currentHtml: addAleaReady(BRIDGE_SKETCHES[7].start),
            startingHtml: BRIDGE_SKETCHES[7].start,
            flags: { ...EMPTY_INTERACTION_FLAGS, captureCheckPassed: true },
        }),
        { "s7-goal": true },
    );

    // Span 8
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 8,
            currentHtml: BRIDGE_SKETCHES[8].start,
            startingHtml: BRIDGE_SKETCHES[8].start,
            flags: { ...EMPTY_INTERACTION_FLAGS, skippedTezos: true, openedStudio: true },
        }),
        { "s8-tezos": true, "s8-studio": true },
    );
});

test("carry-forward helpers inject features once and toggle alea.ready cleanly", () => {
    const withFeatures = injectSpan6Features(BRIDGE_SKETCHES[5].start);
    assert.ok(withFeatures.includes("alea.features("));
    assert.equal(injectSpan6Features(withFeatures), withFeatures);

    const stripped = stripAleaReady(withFeatures);
    assert.ok(!stripped.includes("alea.ready()"));

    const restored = addAleaReady(stripped);
    assert.ok(restored.includes("alea.ready();"));
    assert.ok(Object.keys(parseSketchVariables(restored)).includes("palettes"));
});

test("progress helpers compute Not started, In progress, Done, and resume step", () => {
    const req: Record<number, readonly string[]> = { 1: ["s1-color"], 2: ["s2-grid"] };
    const p = emptyProgress();
    assert.equal(getSpanStatus(p, 1, req[1]), "Not started");
    assert.deepEqual(getResumeSpan(p, req), { started: false, nextStep: 1 });

    p.spans[1] = {
        ticks: { "s1-color": true },
        skipped: false,
        quizAnswer: null,
        flags: { ...EMPTY_INTERACTION_FLAGS },
    };
    assert.equal(getSpanStatus(p, 1, req[1]), "Done");
    assert.deepEqual(getResumeSpan(p, req), { started: true, nextStep: 2 });
});

test("every /bridge link stays on aleatory.art (aside from the Discord help link)", () => {
    const files = [
        ...globSync("src/app/bridge/**/*.tsx"),
        ...globSync("src/components/bridge/**/*.tsx"),
    ];
    for (const file of files) {
        const src = readFileSync(file, "utf8");
        for (const m of src.matchAll(/href=["'](https?:\/\/[^"']+)["']/g)) {
            const parsed = new URL(m[1]);
            assert.ok(
                parsed.protocol === "https:" && parsed.hostname === "aleatory.art",
                `unexpected external href "${m[1]}" in ${file}`,
            );
        }
    }
});

console.log(failures === 0 ? "\nAll Bridge checks passed.\n" : `\n${failures} failure(s).\n`);
process.exit(failures === 0 ? 0 : 1);
