/**
 * CI conformance, step completion, sketch verification, and link hygiene tests
 * for The Bridge (/bridge).
 *
 * Run: npm run test:bridge
 */
import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync } from "node:fs";
import vm from "node:vm";
import { unzipSync, strFromU8 } from "fflate";
import { EditorState, Transaction } from "@codemirror/state";
import { buildPieceKitZip, slugifyPieceName } from "./bridge-kit";
import { packageFromZip } from "./project";
import { templateFor } from "./templates";
import {
    buildBridgeEditorExtensions,
    clampDraggedNumber,
    createActiveNumberField,
    dismissNumberPillEffect,
    findTargetLineOffset,
    stepNumericValue,
} from "../components/studio/editorExtensions";
import { evaluateBridgeChecks } from "./bridge-checks";
import {
    BRIDGE_GLOSSARY,
    BRIDGE_HELP,
    BRIDGE_SPANS,
    BRIDGE_TEMPLATES,
    BRIDGE_TOTAL_SPANS,
    bridgeSpanTitle,
    firstStepForGlossaryTerm,
} from "./bridge-content";
import {
    extractInlineScript,
    findClosingTagIndex,
    hasOpeningTag,
    hasScriptSrcTag,
    isAllowedHttpsUrl,
} from "./bridge-html";
import { STUDIO_TOUR_STEPS } from "./studio-tour";
import {
    BRIDGE_SETUP_MARKER,
    EMPTY_INTERACTION_FLAGS,
    evaluateSpanCompletion,
} from "./bridge-detect";
import {
    applySpanReset,
    emptyProgress,
    getResumeSpan,
    getSpanStatus,
    recordSpanEntrySketch,
} from "./bridge-progress";
import { checksKey, createAutoRunController, diffCheckPassingChanges } from "./checks-autorun";
import type { Check } from "./checks";
import { BRIDGE_SKETCHES } from "./bridge-sketches";

let failures = 0;
const pending: Promise<void>[] = [];
function test(name: string, fn: () => void | Promise<void>) {
    try {
        const res = fn();
        if (res && typeof (res as Promise<void>).then === "function") {
            pending.push(
                (res as Promise<void>)
                    .then(() => {
                        console.log(`  ok   ${name}`);
                    })
                    .catch((e) => {
                        failures++;
                        console.log(`  FAIL ${name}`);
                        console.log(`       ${e instanceof Error ? e.message : String(e)}`);
                    }),
            );
        } else {
            console.log(`  ok   ${name}`);
        }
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

test("all 8 spans, 10 glossary entries, 3 templates, and 5 Studio tour steps exist", () => {
    assert.equal(BRIDGE_SPANS.length, BRIDGE_TOTAL_SPANS);
    assert.equal(BRIDGE_GLOSSARY.length, 10);
    assert.equal(BRIDGE_TEMPLATES.length, 3);
    assert.equal(STUDIO_TOUR_STEPS.length, 5);
    assert.equal(
        bridgeSpanTitle(BRIDGE_SPANS[2]),
        "Step 3 of 8: The brush that paints differently · The Bridge",
    );
});

test("sketches for steps 1 to 6 pass conformance and determinism checks", () => {
    for (let n = 1; n <= 6; n++) {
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
            assert.equal(runA.ready, true, `span ${n} ${kind} calls alea.ready()`);
            if (n >= 5) {
                assert.ok(runA.features, `span ${n} ${kind} reports Palette and Density features`);
            }
        }
    }
});

test("build-time reference PNGs for steps 1 to 7 exist and are valid PNGs", () => {
    for (let n = 1; n <= 7; n++) {
        const path = `public/bridge/ref/span-${n}.png`;
        assert.ok(existsSync(path), `${path} exists`);
        const bytes = readFileSync(path);
        assert.equal(bytes[0], 0x89);
        assert.equal(bytes[1], 0x50);
        assert.equal(bytes[2], 0x4e);
        assert.equal(bytes[3], 0x47);
    }
    assert.ok(
        !existsSync("public/bridge/aleatory-bridge-sketches.zip"),
        "legacy bridge sketch zip removed",
    );
});

test("starter kit sources referenced by Step 8 exist for every Bridge template", () => {
    for (const tpl of BRIDGE_TEMPLATES) {
        const srcPath = `public/templates/${tpl.id}/index.html`;
        assert.ok(existsSync(srcPath), `${srcPath} exists`);
        assert.equal(tpl.zipHref, `/templates/${tpl.id}.zip`);
    }
});

test("buildPieceKitZip packs index.html, serve.mjs, and README.md for Vanilla, p5.js, and SVG drafts", () => {
    assert.equal(slugifyPieceName("Morning Study #1!"), "morning-study-1");
    assert.equal(slugifyPieceName("   "), "my-piece");

    for (const tpl of BRIDGE_TEMPLATES) {
        const customHtml = templateFor(tpl.kindId).replace(
            "<title>",
            "<!-- custom piece -->\n    <title>",
        );
        const kit = buildPieceKitZip({
            name: "Morning Study",
            html: customHtml,
            templateId: tpl.id,
        });
        assert.equal(kit.filename, "morning-study.zip");
        assert.equal(kit.folder, "morning-study");

        const entries = unzipSync(kit.bytes);
        assert.deepEqual(Object.keys(entries).sort(), [
            "morning-study/README.md",
            "morning-study/index.html",
            "morning-study/serve.mjs",
        ]);
        assert.equal(strFromU8(entries["morning-study/index.html"]), customHtml);
        assert.ok(strFromU8(entries["morning-study/serve.mjs"]).includes("4321"));
        assert.ok(strFromU8(entries["morning-study/README.md"]).length > 50);

        // Round-trips cleanly back into Studio via packageFromZip unchanged.
        const unpacked = packageFromZip(kit.bytes);
        assert.equal(unpacked.html, customHtml);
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
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 3,
            currentHtml: s3.start,
            startingHtml: s3.start,
            flags: EMPTY_INTERACTION_FLAGS,
        }),
        { "s3-wobble": false, "s3-sizes": false, "s3-match": false },
    );
    const s3EqualSizes = s3.start
        .replace("const minSize = 20;", "const minSize = 50;")
        .replace("const maxSize = 80;", "const maxSize = 50;");
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 3,
            currentHtml: s3EqualSizes,
            startingHtml: s3.start,
            flags: EMPTY_INTERACTION_FLAGS,
        }),
        { "s3-wobble": false, "s3-sizes": true, "s3-match": true },
    );
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 3,
            currentHtml: s3.reference,
            startingHtml: s3.start,
            flags: { ...EMPTY_INTERACTION_FLAGS, sizesMatchedEqual: true },
        }),
        { "s3-wobble": true, "s3-sizes": true, "s3-match": true },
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

    // Span 5: palettes + 2 limits + 3x Show more with an edit after the first
    const s5 = BRIDGE_SKETCHES[5];
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 5,
            currentHtml: s5.start,
            startingHtml: s5.start,
            flags: EMPTY_INTERACTION_FLAGS,
        }),
        { "s5-palettes": false, "s5-limits": false, "s5-curate": false },
    );
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 5,
            currentHtml: s5.reference,
            startingHtml: s5.start,
            flags: {
                ...EMPTY_INTERACTION_FLAGS,
                showMoreCount: 3,
                changedAfterShowMore: true,
            },
        }),
        { "s5-palettes": true, "s5-limits": true, "s5-curate": true },
    );

    // Span 6: 4 anatomy parts opened, Determinism broken then fixed, Capture broken then fixed
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 6,
            currentHtml: BRIDGE_SKETCHES[6].start,
            startingHtml: BRIDGE_SKETCHES[6].start,
            flags: EMPTY_INTERACTION_FLAGS,
        }),
        { "s6-parts": false, "s6-break-det": false, "s6-break-cap": false },
    );
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 6,
            currentHtml: BRIDGE_SKETCHES[6].start,
            startingHtml: BRIDGE_SKETCHES[6].start,
            flags: {
                ...EMPTY_INTERACTION_FLAGS,
                openedCodeParts: ["page", "setup", "art", "ready"],
                sawDeterminismFail: true,
                determinismPassingNow: true,
                sawCaptureFail: true,
                capturePassingNow: true,
            },
        }),
        { "s6-parts": true, "s6-break-det": true, "s6-break-cap": true },
    );

    // Span 7: create draft + finish Studio tour
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 7,
            currentHtml: "",
            startingHtml: "",
            flags: {
                ...EMPTY_INTERACTION_FLAGS,
                workspaceDraftCreated: true,
                tourCompleted: true,
            },
        }),
        { "s7-create": true, "s7-tour": true },
    );

    // Span 8: download starter kit + self-reported local run checkbox
    assert.deepEqual(
        evaluateSpanCompletion({
            spanNumber: 8,
            currentHtml: "",
            startingHtml: "",
            flags: {
                ...EMPTY_INTERACTION_FLAGS,
                downloadedStarterKit: true,
                runningLocally: true,
            },
        }),
        { "s8-download": true, "s8-running": true },
    );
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

test("every /bridge link uses allowed hosts and nothing in /bridge links to publishing", () => {
    const allowedHosts = new Set(["aleatory.art", "code.visualstudio.com", "nodejs.org"]);
    const helpHosts = new Set(["discord.gg", "discord.com"]);
    assert.ok(
        isAllowedHttpsUrl(BRIDGE_HELP.href, helpHosts),
        `unexpected BRIDGE_HELP.href "${BRIDGE_HELP.href}"`,
    );

    const files = [
        ...globSync("src/app/bridge/**/*.tsx"),
        ...globSync("src/components/bridge/**/*.tsx"),
    ];
    for (const file of files) {
        const src = readFileSync(file, "utf8");
        assert.ok(!src.includes("/publish"), `unexpected publish link in ${file}`);
        assert.ok(!src.includes("from=bridge"), `unexpected publish handoff query in ${file}`);
        for (const m of src.matchAll(/href=["'](https?:\/\/[^"']+)["']/g)) {
            assert.ok(
                isAllowedHttpsUrl(m[1], allowedHosts),
                `unexpected external href "${m[1]}" in ${file}`,
            );
        }
    }
});

test("HTML tag helpers and URL allowlist handle uppercase, whitespace, attributes, comments, and host-suffix bypasses", () => {
    // Uppercase, mixed-case, attributes, and closing-tag whitespace permutations.
    assert.equal(extractInlineScript("<SCRIPT>const x = 1;</SCRIPT>"), "const x = 1;");
    assert.equal(
        extractInlineScript('<ScRiPt type="text/javascript">const x = 2;</ScRiPt \n\t>'),
        "const x = 2;",
    );
    assert.equal(findClosingTagIndex("abc</SCRIPT  >", "script", 0), 3);

    // Script src / link / img tag permutations (multi-space, newline, tabs, intermediate attributes).
    for (const bad of [
        '<SCRIPT SRC="a.js"></SCRIPT>',
        '<script  src="a.js"></script>',
        '<script\nsrc="a.js"></script>',
        '<script type="module" defer src="a.js"></script>',
    ]) {
        assert.equal(hasScriptSrcTag(bad), true, `hasScriptSrcTag detects ${bad}`);
        const sketch = BRIDGE_SKETCHES[6].start.replace(
            "alea.ready();",
            `const t = \`${bad}\`;\nalea.ready();`,
        );
        const net = evaluateBridgeChecks(sketch).find((c) => c.id === "network");
        assert.equal(net?.status, "fail", `bridge checks catch ${bad}`);
    }
    assert.equal(hasScriptSrcTag("<scripted src=a.js>"), false);
    assert.equal(hasOpeningTag('<LINK\trel="stylesheet">', "link"), true);
    assert.equal(hasOpeningTag('<IMG\nsrc="x.png">', "img"), true);
    assert.equal(hasOpeningTag("<linker>", "link"), false);
    assert.equal(hasOpeningTag("<imgbox>", "img"), false);

    // HTML5 --!> comment terminator is handled cleanly by stripComments.
    const html5Comment = BRIDGE_SKETCHES[6].start.replace(
        "alea.ready();",
        "<!-- Math.random() --!>\nalea.ready();",
    );
    assert.equal(
        evaluateBridgeChecks(html5Comment).find((c) => c.id === "determinism")?.status,
        "pass",
    );

    // Strict HTTPS host allowlist rejects suffix, userinfo, and protocol bypasses.
    const hosts = new Set(["aleatory.art"]);
    assert.equal(isAllowedHttpsUrl("https://aleatory.art/bridge", hosts), true);
    assert.equal(isAllowedHttpsUrl("https://aleatory.art.evil.com/bridge", hosts), false);
    assert.equal(isAllowedHttpsUrl("https://aleatory.art@evil.com/bridge", hosts), false);
    assert.equal(isAllowedHttpsUrl("http://aleatory.art/bridge", hosts), false);
    assert.equal(isAllowedHttpsUrl("javascript:alert(1)", hosts), false);
});

test("start this step over keeps the artist's entry sketch on step 6 and resets 1 to 5 to built-in", () => {
    const artistStep5 = BRIDGE_SKETCHES[5].start.replace("#1d3557", "#112233");
    const { nextProgress: entered, resolvedEntryHtml } = recordSpanEntrySketch(
        emptyProgress(),
        6,
        artistStep5,
    );
    assert.equal(resolvedEntryHtml, artistStep5);

    const edited = artistStep5.replace("const minCount = 60;", "const minCount = 95;");
    const afterEdit = {
        ...entered,
        spans: {
            ...entered.spans,
            6: {
                ...entered.spans[6],
                html: edited,
                ticks: { "s6-parts": true },
            },
        },
    };
    const { nextProgress: afterReset, resetHtml } = applySpanReset(
        afterEdit,
        6,
        BRIDGE_SKETCHES[6].start,
    );
    assert.equal(resetHtml, artistStep5, "step 6 reset restores the step 6 entry sketch");
    assert.equal(afterReset.spans[6].html, artistStep5);
    assert.equal(afterReset.spans[6].entryHtml, artistStep5);
    assert.deepEqual(afterReset.spans[6].ticks, {});

    // Steps 1 to 5 reset to their built-in starting sketch.
    const { resetHtml: span2Reset } = applySpanReset(afterReset, 2, BRIDGE_SKETCHES[2].start);
    assert.equal(span2Reset, BRIDGE_SKETCHES[2].start);
});

test("setup lock blocks user edits and drag-and-drop while allowing full-document replace", () => {
    const doc = BRIDGE_SKETCHES[1].start;
    const markerIdx = doc.indexOf(BRIDGE_SETUP_MARKER);
    assert.ok(markerIdx > 0, "sketch has setup marker");
    const editableStart = doc.indexOf("\n", markerIdx) + 1;
    const state = EditorState.create({
        doc,
        extensions: buildBridgeEditorExtensions({ setupEndMarker: BRIDGE_SETUP_MARKER }),
    });

    const typed = state.update({
        changes: { from: 5, to: 5, insert: "X" },
        annotations: Transaction.userEvent.of("input.type"),
    });
    assert.equal(typed.state.doc.toString(), doc, "typing in setup must be blocked");

    const deleted = state.update({
        changes: { from: 0, to: 10, insert: "" },
        annotations: Transaction.userEvent.of("delete.backward"),
    });
    assert.equal(deleted.state.doc.toString(), doc, "deleting in setup must be blocked");

    const dropped = state.update({
        changes: [
            { from: editableStart + 2, to: editableStart + 6, insert: "" },
            { from: 12, to: 12, insert: "drop" },
        ],
        annotations: Transaction.userEvent.of("move.drop"),
    });
    assert.equal(dropped.state.doc.toString(), doc, "drag-and-drop into setup must be blocked");

    const partial = state.update({
        changes: { from: 10, to: 15, insert: "hack" },
    });
    assert.equal(partial.state.doc.toString(), doc, "partial edit touching setup must be blocked");

    const pastedAll = state.update({
        changes: { from: 0, to: doc.length, insert: "pasted" },
        annotations: Transaction.userEvent.of("input.paste"),
    });
    assert.equal(pastedAll.state.doc.toString(), doc, "user full-doc paste must be blocked");

    const validEdit = state.update({
        changes: { from: editableStart, to: editableStart, insert: "// ok\n" },
        annotations: Transaction.userEvent.of("input.type"),
    });
    assert.ok(validEdit.state.doc.toString().includes("// ok\n"));

    const replacement = BRIDGE_SKETCHES[2].start;
    const replaced = state.update({
        changes: { from: 0, to: doc.length, insert: replacement },
    });
    assert.equal(replaced.state.doc.toString(), replacement);
});

test("clampDraggedNumber and stepNumericValue step integers/decimals and hold the zero floor", () => {
    assert.equal(clampDraggedNumber(0, -5), 0);
    assert.equal(clampDraggedNumber(20, -10), 0);
    assert.equal(clampDraggedNumber(0.05, -0.02), 0);
    assert.equal(clampDraggedNumber(20, 35), 35);
    assert.equal(clampDraggedNumber(-5, -12), -12);

    assert.equal(stepNumericValue(300, 300, 1, false, false), 301);
    assert.equal(stepNumericValue(300, 300, -1, false, true), 290);
    assert.equal(stepNumericValue(5, 2, -1, false, true), 0);
    assert.equal(stepNumericValue(0.05, 0.05, 1, true, false), 0.06);
    assert.equal(stepNumericValue(0.05, 0.05, -1, true, true), 0);
    assert.equal(stepNumericValue(-5, -5, -1, false, false), -6);
});

test("number adjust pill tracks cursor in editable numbers and hides on leave, non-numeric edit, or Escape", () => {
    const doc = BRIDGE_SKETCHES[1].start;
    const field = createActiveNumberField(BRIDGE_SETUP_MARKER);
    const state = EditorState.create({ doc, extensions: [field] });

    const sizeIdx = doc.indexOf("const size = 300;");
    const numStart = sizeIdx + "const size = ".length;
    const numMid = numStart + 1;

    // Cursor inside setup section never shows the pill.
    const inSetup = state.update({ selection: { anchor: 5 } }).state;
    assert.equal(inSetup.field(field), null);

    // Cursor inside editable number activates the pill with varName and startValue.
    const inNum = state.update({ selection: { anchor: numMid } }).state;
    const active = inNum.field(field);
    assert.ok(active, "pill activates when cursor enters editable number");
    assert.equal(active.varName, "size");
    assert.equal(active.value, 300);
    assert.equal(active.startValue, 300);

    // Typing a digit updates the value while preserving startValue.
    const typedDigit = inNum.update({
        changes: { from: numMid, to: numMid, insert: "5" },
        selection: { anchor: numMid + 1 },
        annotations: Transaction.userEvent.of("input.type"),
    }).state;
    assert.equal(typedDigit.field(field)?.value, 3500);
    assert.equal(typedDigit.field(field)?.startValue, 300);

    // Typing a non-numeric character inside the number hides the pill immediately.
    const typedLetter = inNum.update({
        changes: { from: numMid, to: numMid, insert: "a" },
        selection: { anchor: numMid + 1 },
        annotations: Transaction.userEvent.of("input.type"),
    }).state;
    assert.equal(typedLetter.field(field), null, "pill hides on non-numeric character");

    // Typing a non-numeric symbol like "!" inside the number also hides the pill.
    const typedBang = inNum.update({
        changes: { from: numMid, to: numMid, insert: "!" },
        selection: { anchor: numMid + 1 },
        annotations: Transaction.userEvent.of("input.type"),
    }).state;
    assert.equal(typedBang.field(field), null, "pill hides on punctuation inside number");

    // Moving cursor out of the number hides the pill.
    const movedOut = inNum.update({ selection: { anchor: sizeIdx } }).state;
    assert.equal(movedOut.field(field), null, "pill hides when cursor leaves number");

    // Dismissing (Escape) hides the pill.
    const dismissed = inNum.update({ effects: dismissNumberPillEffect.of() }).state;
    assert.equal(dismissed.field(field), null, "pill hides on Escape");
});

test("glossary definitions are capitalized full sentences and map to derived steps", () => {
    for (const entry of BRIDGE_GLOSSARY) {
        assert.match(entry.definition, /^[A-Z]/, `${entry.id} starts with a capital letter`);
        assert.match(entry.definition, /\.$/, `${entry.id} ends with a period`);
        const step = firstStepForGlossaryTerm(entry.id);
        assert.ok(step >= 1 && step <= BRIDGE_TOTAL_SPANS, `${entry.id} maps to step ${step}`);
        assert.ok(
            BRIDGE_SPANS[step - 1].glossaryTerms.includes(entry.id),
            `${entry.id} appears in step ${step} glossaryTerms`,
        );
    }
});

test("Inside the code entries on steps 1 to 6 match real sketch lines and step 5+ omit wobble", () => {
    for (const span of BRIDGE_SPANS) {
        if (span.number <= 6) {
            assert.ok(span.insideTheCode, `step ${span.number} has insideTheCode`);
            const targetDoc = BRIDGE_SKETCHES[span.number].start;
            for (const item of span.insideTheCode.items) {
                for (const pat of item.matchLines) {
                    assert.ok(
                        targetDoc.includes(pat),
                        `step ${span.number} insideTheCode pattern "${pat}" not found in sketch`,
                    );
                }
                const offset = findTargetLineOffset(
                    targetDoc,
                    span.number === 6 ? undefined : BRIDGE_SETUP_MARKER,
                    item.matchLines,
                );
                assert.ok(
                    offset >= 0 && offset < targetDoc.length,
                    `step ${span.number} target offset valid for ${item.code}`,
                );
            }
        }
        if (span.number >= 5 && span.number <= 6) {
            assert.ok(
                !BRIDGE_SKETCHES[span.number].start.includes("wobble"),
                `step ${span.number} start sketch must not contain wobble`,
            );
            assert.ok(
                !BRIDGE_SKETCHES[span.number].reference.includes("wobble"),
                `step ${span.number} reference sketch must not contain wobble`,
            );
        }
    }
});

test("Checks autoRun runs once on load, ignores callback re-renders, debounces 800ms, and waits for in-flight runs", () => {
    let nextId = 1;
    const timers = new Map<number, { fn: () => void; ms: number }>();
    const fakeTimer = {
        setTimeout(fn: () => void, ms: number) {
            const id = nextId++;
            timers.set(id, { fn, ms });
            return id;
        },
        clearTimeout(handle: unknown) {
            timers.delete(handle as number);
        },
    };

    const runs: { key: string; resolve: () => void }[] = [];
    const controller = createAutoRunController({
        debounceMs: 800,
        timer: fakeTimer,
        onRun: (key) =>
            new Promise<void>((resolve) => {
                runs.push({ key, resolve });
            }),
    });

    const keyA = checksKey("<script>missingReady()</script>", "seed-1");
    const keyB = checksKey("<script>missingReady(); alea.ready();</script>", "seed-1");
    const keyC = checksKey("<script>missingReady(); alea.ready(); /* v3 */</script>", "seed-1");

    controller.sync(true, keyA);
    assert.equal(runs.length, 1, "runs once on initial load");
    assert.equal(runs[0].key, keyA);
    runs[0].resolve();

    return Promise.resolve()
        .then(() => {
            controller.sync(true, keyA);
            controller.sync(true, keyA);
            assert.equal(runs.length, 1, "re-rendering with unchanged key starts no run");
            assert.equal(timers.size, 0, "no pending debounce timer for unchanged key");

            controller.sync(true, keyB);
            assert.equal(timers.size, 1);
            const [firstTimer] = [...timers.values()];
            assert.equal(firstTimer.ms, 800);
            controller.sync(true, keyC);
            assert.equal(timers.size, 1, "rapid edits replace prior debounce timer");
            assert.equal(runs.length, 1, "no immediate run before 800ms elapses");

            const [entry] = [...timers.entries()];
            timers.delete(entry[0]);
            entry[1].fn();
            assert.equal(runs.length, 2, "runs once after 800ms idle");
            assert.equal(runs[1].key, keyC);

            controller.sync(true, keyB);
            assert.equal(runs.length, 2, "waits while in-flight run is executing");
            assert.equal(timers.size, 0, "does not schedule while in-flight");
            runs[1].resolve();
            return Promise.resolve();
        })
        .then(() => {
            assert.equal(
                timers.size,
                1,
                "schedules follow-up after in-flight finishes with new key",
            );
            const [entry] = [...timers.entries()];
            timers.delete(entry[0]);
            entry[1].fn();
            assert.equal(runs.length, 3);
            assert.equal(runs[2].key, keyB);
            runs[2].resolve();
            return Promise.resolve();
        })
        .then(() => {
            assert.equal(timers.size, 0);
            controller.dispose();
        });
});

test("diffCheckPassingChanges announces only when passing state changes between completed runs", () => {
    const mk = (captureStatus: Check["status"]): Check[] => [
        { id: "determinism", label: "Determinism", status: "pass", detail: "" },
        { id: "network", label: "Network", status: "pass", detail: "" },
        { id: "capture", label: "Capture", status: captureStatus, detail: "" },
    ];

    const r1 = diffCheckPassingChanges({}, mk("fail"));
    assert.deepEqual(r1.changes, []);

    const r2 = diffCheckPassingChanges(r1.nextPassing, mk("fail"));
    assert.deepEqual(r2.changes, []);

    const r3 = diffCheckPassingChanges(r2.nextPassing, mk("pass"));
    assert.deepEqual(r3.changes, [{ id: "capture", passing: true }]);
});

test("bridge instant code checks validate Capture, Network, Determinism, and ignore comments", () => {
    const byId = (html: string) =>
        Object.fromEntries(evaluateBridgeChecks(html).map((r) => [r.id, r]));

    for (let n = 1; n <= 6; n++) {
        const res = byId(BRIDGE_SKETCHES[n].start);
        assert.equal(res.determinism.status, "pass", `step ${n} start passes Determinism`);
        assert.equal(res.network.status, "pass", `step ${n} start passes Network`);
        assert.equal(res.capture.status, "pass", `step ${n} start passes Capture`);
    }

    const commentedReady = BRIDGE_SKETCHES[1].start.replace("alea.ready();", "// alea.ready();");
    assert.equal(byId(commentedReady).capture.status, "fail");
    const blockCommentReady = BRIDGE_SKETCHES[1].start.replace(
        "alea.ready();",
        "/* alea.ready(); */",
    );
    assert.equal(byId(blockCommentReady).capture.status, "fail");
    const earlyReady = BRIDGE_SKETCHES[1].start.replace(
        "circle(x, y, size, color);\n\nalea.ready();",
        "alea.ready();\ncircle(x, y, size, color);",
    );
    assert.equal(byId(earlyReady).capture.status, "fail");
    const afterSquare = BRIDGE_SKETCHES[1].start.replace(
        "alea.ready();",
        'square(100, 100, 50, "#000000");\nalea.ready();',
    );
    assert.equal(byId(afterSquare).capture.status, "pass");

    const detSnippets: [string, string][] = [
        ["Math.random", "const r = Math.random();"],
        ["Date", "const t = Date.now();"],
        ["performance.now", "const t = performance.now();"],
        ["crypto.getRandomValues", "crypto.getRandomValues(new Uint32Array(1));"],
        ["innerWidth", "const w = innerWidth;"],
        ["innerHeight", "const h = innerHeight;"],
        ["devicePixelRatio", "const d = devicePixelRatio;"],
        ["screen.", "const sw = screen.width;"],
    ];
    for (const [label, snippet] of detSnippets) {
        const bad = BRIDGE_SKETCHES[6].start.replace("alea.ready();", `${snippet}\nalea.ready();`);
        const res = byId(bad).determinism;
        assert.equal(res.status, "fail", `Determinism catches ${label}`);
        assert.equal(
            res.detail,
            `It uses ${label}. Every random choice needs to come from alea, never from the time or the screen size.`,
        );

        const inLineComment = BRIDGE_SKETCHES[6].start.replace(
            "alea.ready();",
            `// ${snippet}\nalea.ready();`,
        );
        assert.equal(
            byId(inLineComment).determinism.status,
            "pass",
            `Determinism ignores // ${label}`,
        );

        const inBlockComment = BRIDGE_SKETCHES[6].start.replace(
            "alea.ready();",
            `/* ${snippet} */\nalea.ready();`,
        );
        assert.equal(
            byId(inBlockComment).determinism.status,
            "pass",
            `Determinism ignores /* ${label} */`,
        );
    }

    const netSnippets: [string, string][] = [
        ["fetch", 'fetch("/data.json");'],
        ["XMLHttpRequest", "new XMLHttpRequest();"],
        ["WebSocket", 'new WebSocket("ws://localhost");'],
        ["EventSource", 'new EventSource("/events");'],
        ["import(", 'import("./mod.js");'],
        ["http://", 'const u = "http://example.com";'],
        ["https://", 'const u = "https://example.com";'],
        ["<script src", 'const tag = "<script src=a.js></script>";'],
        ["<link", 'const tag = "<link rel=stylesheet>";'],
        ["<img", 'const tag = "<img src=a.png>";'],
        ["url(", 'const css = "url(bg.png)";'],
    ];
    for (const [label, snippet] of netSnippets) {
        const bad = BRIDGE_SKETCHES[6].start.replace("alea.ready();", `${snippet}\nalea.ready();`);
        const res = byId(bad).network;
        assert.equal(res.status, "fail", `Network catches ${label}`);
        assert.equal(
            res.detail,
            `It uses ${label}, which reaches out to the internet. Everything your piece needs has to be inside the file.`,
        );

        const inLineComment = BRIDGE_SKETCHES[6].start.replace(
            "alea.ready();",
            `// ${snippet}\nalea.ready();`,
        );
        assert.equal(byId(inLineComment).network.status, "pass", `Network ignores // ${label}`);

        const inBlockComment = BRIDGE_SKETCHES[6].start.replace(
            "alea.ready();",
            `/* ${snippet} */\nalea.ready();`,
        );
        assert.equal(byId(inBlockComment).network.status, "pass", `Network ignores /* ${label} */`);
    }
});

void Promise.all(pending).then(() => {
    console.log(failures === 0 ? "\nAll Bridge checks passed.\n" : `\n${failures} failure(s).\n`);
    process.exit(failures === 0 ? 0 : 1);
});
