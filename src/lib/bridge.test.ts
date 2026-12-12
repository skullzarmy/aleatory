/**
 * CI conformance, step completion, sketch verification, and link hygiene tests
 * for The Bridge (/bridge).
 *
 * Run: npm run test:bridge
 */
import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync } from "node:fs";
import vm from "node:vm";
import { EditorState, Transaction } from "@codemirror/state";
import {
    buildBridgeEditorExtensions,
    clampDraggedNumber,
} from "../components/studio/editorExtensions";
import { evaluateBridgeChecks } from "./bridge-checks";
import {
    BRIDGE_GLOSSARY,
    BRIDGE_SPANS,
    BRIDGE_TOTAL_SPANS,
    bridgeSpanTitle,
    firstStepForGlossaryTerm,
} from "./bridge-content";
import {
    BRIDGE_SETUP_MARKER,
    EMPTY_INTERACTION_FLAGS,
    evaluateSpanCompletion,
    parseSketchVariables,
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
import {
    BRIDGE_SKETCHES,
    addAleaReady,
    injectSpan6Features,
    stripAleaReady,
} from "./bridge-sketches";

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

test("start this step over keeps the artist's entry sketch on steps 5 to 8 and resets 1 to 4 to built-in", () => {
    const artistStep5 = BRIDGE_SKETCHES[5].start.replace("#1d3557", "#112233");
    const step6Entry = injectSpan6Features(artistStep5);
    const { nextProgress: entered, resolvedEntryHtml } = recordSpanEntrySketch(
        emptyProgress(),
        6,
        step6Entry,
    );
    assert.equal(resolvedEntryHtml, step6Entry);

    // Simulate editing on step 6, then pressing "Start this step over".
    const edited = step6Entry.replace("const minCount = 60;", "const minCount = 95;");
    const afterEdit = {
        ...entered,
        spans: {
            ...entered.spans,
            6: {
                ...entered.spans[6],
                html: edited,
                ticks: { "s6-goal": true },
            },
        },
    };
    const { nextProgress: afterReset, resetHtml } = applySpanReset(
        afterEdit,
        6,
        BRIDGE_SKETCHES[6].start,
    );
    assert.equal(resetHtml, step6Entry, "step 6 reset restores the step 6 entry sketch");
    assert.equal(afterReset.spans[6].html, step6Entry);
    assert.equal(afterReset.spans[6].entryHtml, step6Entry);
    assert.deepEqual(afterReset.spans[6].ticks, {});

    // Steps 1 to 4 reset to their built-in starting sketch.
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

    // 1. Typing in setup is blocked.
    const typed = state.update({
        changes: { from: 5, to: 5, insert: "X" },
        annotations: Transaction.userEvent.of("input.type"),
    });
    assert.equal(typed.state.doc.toString(), doc, "typing in setup must be blocked");

    // 2. Deleting in setup is blocked.
    const deleted = state.update({
        changes: { from: 0, to: 10, insert: "" },
        annotations: Transaction.userEvent.of("delete.backward"),
    });
    assert.equal(deleted.state.doc.toString(), doc, "deleting in setup must be blocked");

    // 3. Drag-and-drop into setup (move.drop) is blocked.
    const dropped = state.update({
        changes: [
            { from: editableStart + 2, to: editableStart + 6, insert: "" },
            { from: 12, to: 12, insert: "drop" },
        ],
        annotations: Transaction.userEvent.of("move.drop"),
    });
    assert.equal(dropped.state.doc.toString(), doc, "drag-and-drop into setup must be blocked");

    // 4. Partial change without userEvent touching setup is blocked.
    const partial = state.update({
        changes: { from: 10, to: 15, insert: "hack" },
    });
    assert.equal(partial.state.doc.toString(), doc, "partial edit touching setup must be blocked");

    // 5. User paste replacing entire document (Select All + Paste) is blocked.
    const pastedAll = state.update({
        changes: { from: 0, to: doc.length, insert: "pasted" },
        annotations: Transaction.userEvent.of("input.paste"),
    });
    assert.equal(pastedAll.state.doc.toString(), doc, "user full-doc paste must be blocked");

    // 6. Editing below setup marker succeeds.
    const validEdit = state.update({
        changes: { from: editableStart, to: editableStart, insert: "// ok\n" },
        annotations: Transaction.userEvent.of("input.type"),
    });
    assert.ok(validEdit.state.doc.toString().includes("// ok\n"));

    // 7. External full-document replace (Start over / Import) succeeds.
    const replacement = BRIDGE_SKETCHES[2].start;
    const replaced = state.update({
        changes: { from: 0, to: doc.length, insert: replacement },
    });
    assert.equal(replaced.state.doc.toString(), replacement);
});

test("clampDraggedNumber stops at zero for non-negative values and allows negative starts", () => {
    assert.equal(clampDraggedNumber(0, -5), 0);
    assert.equal(clampDraggedNumber(20, -10), 0);
    assert.equal(clampDraggedNumber(0.05, -0.02), 0);
    assert.equal(clampDraggedNumber(20, 35), 35);
    assert.equal(clampDraggedNumber(-5, -12), -12);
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

test("Inside the code entries on steps 1 to 7 match real sketch lines and step 5+ omit wobble", () => {
    for (const span of BRIDGE_SPANS) {
        if (span.number <= 7) {
            assert.ok(span.insideTheCode, `step ${span.number} has insideTheCode`);
            const targetDoc =
                span.number === 7
                    ? BRIDGE_SKETCHES[7].reference
                    : BRIDGE_SKETCHES[span.number].start;
            for (const item of span.insideTheCode.items) {
                for (const pat of item.matchLines) {
                    assert.ok(
                        targetDoc.includes(pat),
                        `step ${span.number} insideTheCode pattern "${pat}" not found in sketch`,
                    );
                }
            }
        }
        if (span.number >= 5) {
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

    // 1. Opening Step 7 runs once immediately on load.
    controller.sync(true, keyA);
    assert.equal(runs.length, 1, "runs once on initial load");
    assert.equal(runs[0].key, keyA);

    // Finish run 1.
    runs[0].resolve();

    // 2. Re-rendering with new callback props and unchanged html/seed starts NO new run.
    // Wait a microtask tick so finally() runs first.
    return Promise.resolve()
        .then(() => {
            controller.sync(true, keyA);
            controller.sync(true, keyA);
            assert.equal(runs.length, 1, "re-rendering with unchanged key starts no run");
            assert.equal(timers.size, 0, "no pending debounce timer for unchanged key");

            // 3. Editing html schedules one 800ms debounced run (rapid edits coalesce).
            controller.sync(true, keyB);
            assert.equal(timers.size, 1);
            const [firstTimer] = [...timers.values()];
            assert.equal(firstTimer.ms, 800);
            controller.sync(true, keyC);
            assert.equal(timers.size, 1, "rapid edits replace prior debounce timer");
            assert.equal(runs.length, 1, "no immediate run before 800ms elapses");

            // Fire the 800ms timer.
            const [entry] = [...timers.entries()];
            timers.delete(entry[0]);
            entry[1].fn();
            assert.equal(runs.length, 2, "runs once after 800ms idle");
            assert.equal(runs[1].key, keyC);

            // 4. Edit while a run is in progress: waits for completion, then schedules one follow-up run.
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
            // No further runs once completed key matches current key.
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

    // First completed run seeds baseline without announcing.
    const r1 = diffCheckPassingChanges({}, mk("fail"));
    assert.deepEqual(r1.changes, []);

    // Second completed run with same failing capture emits nothing.
    const r2 = diffCheckPassingChanges(r1.nextPassing, mk("fail"));
    assert.deepEqual(r2.changes, []);

    // Third completed run where capture flips to pass announces Capture passing.
    const r3 = diffCheckPassingChanges(r2.nextPassing, mk("pass"));
    assert.deepEqual(r3.changes, [{ id: "capture", passing: true }]);
});

test("bridge instant code checks validate Capture, Network, Determinism, and ignore comments", () => {
    const byId = (html: string) =>
        Object.fromEntries(evaluateBridgeChecks(html).map((r) => [r.id, r]));

    // Every starting sketch except Step 7 passes all three; Step 7 fails Capture only.
    for (let n = 1; n <= BRIDGE_TOTAL_SPANS; n++) {
        const res = byId(BRIDGE_SKETCHES[n].start);
        assert.equal(res.determinism.status, "pass", `step ${n} start passes Determinism`);
        assert.equal(res.network.status, "pass", `step ${n} start passes Network`);
        assert.equal(
            res.capture.status,
            n === 7 ? "fail" : "pass",
            `step ${n} start Capture matches expected`,
        );
    }

    // Step 7 reference passes all three.
    const s7Ref = byId(BRIDGE_SKETCHES[7].reference);
    assert.equal(s7Ref.capture.status, "pass");
    assert.equal(s7Ref.determinism.status, "pass");
    assert.equal(s7Ref.network.status, "pass");

    // Capture: fails when commented out or placed before a draw call; passes after the last draw call.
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

    // Determinism: fails and names every forbidden API, ignores comments and setup section.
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
        const bad = BRIDGE_SKETCHES[1].start.replace("alea.ready();", `${snippet}\nalea.ready();`);
        const res = byId(bad).determinism;
        assert.equal(res.status, "fail", `Determinism catches ${label}`);
        assert.equal(
            res.detail,
            `It uses ${label}. Every random choice needs to come from alea, never from the time or the screen size.`,
        );

        const inLineComment = BRIDGE_SKETCHES[1].start.replace(
            "alea.ready();",
            `// ${snippet}\nalea.ready();`,
        );
        assert.equal(
            byId(inLineComment).determinism.status,
            "pass",
            `Determinism ignores // ${label}`,
        );

        const inBlockComment = BRIDGE_SKETCHES[1].start.replace(
            "alea.ready();",
            `/* ${snippet} */\nalea.ready();`,
        );
        assert.equal(
            byId(inBlockComment).determinism.status,
            "pass",
            `Determinism ignores /* ${label} */`,
        );
    }

    // Network: fails and names every forbidden pattern, ignores comments.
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
        const bad = BRIDGE_SKETCHES[1].start.replace("alea.ready();", `${snippet}\nalea.ready();`);
        const res = byId(bad).network;
        assert.equal(res.status, "fail", `Network catches ${label}`);
        assert.equal(
            res.detail,
            `It uses ${label}, which reaches out to the internet. Everything your piece needs has to be inside the file.`,
        );

        const inLineComment = BRIDGE_SKETCHES[1].start.replace(
            "alea.ready();",
            `// ${snippet}\nalea.ready();`,
        );
        assert.equal(byId(inLineComment).network.status, "pass", `Network ignores // ${label}`);

        const inBlockComment = BRIDGE_SKETCHES[1].start.replace(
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
