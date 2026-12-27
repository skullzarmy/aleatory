/**
 * Genuary 2027 sub-navigation tests: tab order, active tab per route, the
 * Rules tab target, the rule documents row, and aria-current.
 *
 * Run: npx tsx src/lib/genuary-nav.test.ts
 */
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GenuaryNavView } from "@/components/genuary/GenuaryNav";
import { genuaryNavTabs, genuaryRulesLinks, isGenuaryRulesPath } from "@/lib/genuary-nav";

const ALL = { showCup: true, showRules: true, showWrapped: false };
const NONE = { showCup: false, showRules: false, showWrapped: false };

let passed = 0;
function test(name: string, fn: () => void) {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
}

function activeTab(path: string, flags = ALL): string[] {
    return genuaryNavTabs(path, flags)
        .filter((t) => t.active)
        .map((t) => t.label);
}

test("tabs come in order with their labels", () => {
    assert.deepEqual(
        genuaryNavTabs("/genuary", ALL).map((t) => [t.label, t.href]),
        [
            ["Overview", "/genuary"],
            ["Collector's Cup", "/genuary/cup"],
            ["Stamp card", "/genuary/stamps"],
            ["Theater", "/genuary/theater"],
            ["Rules", "/genuary/rules"],
            ["Changes log", "/genuary/changes"],
        ],
    );
});

test("the Cup tab follows showCup", () => {
    assert.deepEqual(
        genuaryNavTabs("/genuary", NONE).map((t) => t.label),
        ["Overview", "Stamp card", "Theater", "Rules", "Changes log"],
    );
});

test("Wrapped takes the tab after Overview once it opens, on your own month when connected", () => {
    const flags = { ...ALL, showWrapped: true };
    const [, tab] = genuaryNavTabs("/genuary/wrapped/tz1abc", flags);
    assert.deepEqual(tab, { href: "/genuary/wrapped", label: "Wrapped", active: true });
    const own = { wallet: "tz1me", stamps: 3 };
    assert.equal(genuaryNavTabs("/genuary", flags, own)[1].href, "/genuary/wrapped/tz1me");
});

test("the Rules tab points at the Official Rules or the entry spec", () => {
    const rules = (flags: typeof ALL) =>
        genuaryNavTabs("/genuary", flags).find((t) => t.label === "Rules")?.href;
    assert.equal(rules(ALL), "/genuary/rules");
    assert.equal(
        rules({ showCup: true, showRules: false, showWrapped: false }),
        "/docs/genuary-tags",
    );
});

test("exactly one tab is active on each Genuary route", () => {
    const cases: Array<[string, string]> = [
        ["/genuary", "Overview"],
        ["/genuary/", "Overview"],
        ["/genuary/draw/7", "Overview"],
        ["/genuary/cup", "Collector's Cup"],
        ["/genuary/cup/wallet/tz1abc", "Collector's Cup"],
        ["/genuary/stamps", "Stamp card"],
        ["/genuary/stamps/tz1abc", "Stamp card"],
        ["/genuary/theater", "Theater"],
        ["/genuary/rules", "Rules"],
        ["/genuary/cup/rules", "Rules"],
        ["/docs/genuary-tags", "Rules"],
        ["/docs/genuary-draw", "Rules"],
        ["/docs/genuary-cup", "Rules"],
        ["/genuary/changes", "Changes log"],
        ["/genuary/changes?x=1", "Changes log"],
    ];
    for (const [path, label] of cases) {
        assert.deepEqual(activeTab(path), [label], path);
    }
});

test("the rules row shows on rules pages only", () => {
    for (const path of [
        "/genuary/rules",
        "/genuary/cup/rules",
        "/docs/genuary-tags",
        "/docs/genuary-draw",
        "/docs/genuary-cup",
    ]) {
        assert.equal(isGenuaryRulesPath(path), true, path);
    }
    for (const path of ["/genuary", "/genuary/cup", "/genuary/changes", "/docs"]) {
        assert.equal(isGenuaryRulesPath(path), false, path);
    }
});

test("the rules row lists the documents for each flag", () => {
    const labels = (flags: typeof ALL) =>
        genuaryRulesLinks("/genuary/rules", flags).map((l) => l.label);
    assert.deepEqual(labels(ALL), [
        "Official Rules",
        "Collector's Cup rules",
        "Entry spec",
        "Draw method",
        "Cup counting method",
    ]);
    assert.deepEqual(labels({ showCup: true, showRules: false, showWrapped: false }), [
        "Collector's Cup rules",
        "Entry spec",
        "Draw method",
        "Cup counting method",
    ]);
    assert.deepEqual(labels({ showCup: false, showRules: true, showWrapped: false }), [
        "Official Rules",
        "Entry spec",
        "Draw method",
    ]);
    assert.deepEqual(labels(NONE), ["Entry spec", "Draw method"]);
});

test("the rules row marks the current document", () => {
    const active = genuaryRulesLinks("/docs/genuary-draw", ALL)
        .filter((l) => l.active)
        .map((l) => l.label);
    assert.deepEqual(active, ["Draw method"]);
});

function render(pathname: string, flags = ALL): string {
    return renderToStaticMarkup(createElement(GenuaryNavView, { pathname, ...flags }));
}

test("the bar renders aria-current on the active tab only", () => {
    const html = render("/genuary/cup");
    assert.equal(html.match(/aria-current="page"/g)?.length, 1);
    assert.match(html, /<a aria-current="page"[^>]*href="\/genuary\/cup"/);
    assert.match(html, /aria-label="Genuary 2027"/);
    assert.match(html, /href="\/genuary#how-to-enter"/);
    assert.doesNotMatch(html, /Genuary 2027 rules/);
});

test("a connected wallet's tab opens its own card and says how full it is", () => {
    const view = (stamps: number | null) =>
        renderToStaticMarkup(
            createElement(GenuaryNavView, {
                pathname: "/genuary",
                ...ALL,
                ownCard: { wallet: "tz1abc", stamps },
            }),
        );
    assert.match(view(12), /href="\/genuary\/stamps\/tz1abc"/);
    assert.match(view(12), />12<span class="sr-only"> stamps</);
    assert.match(view(1), />1<span class="sr-only"> stamp</);
    assert.match(view(0), />0<span class="sr-only"> stamps</);
    assert.doesNotMatch(view(null), / stamps?</);
    assert.doesNotMatch(render("/genuary"), / stamps?</);
});

test("a rules page renders the rules row with its own current link", () => {
    const html = render("/genuary/cup/rules");
    assert.match(html, /aria-label="Genuary 2027 rules"/);
    assert.equal(html.match(/aria-current="page"/g)?.length, 2);
    assert.match(html, /<a aria-current="page"[^>]*href="\/genuary\/cup\/rules"/);
    assert.match(html, /Cup counting method/);
});

test("each How to enter link has one display class per breakpoint", () => {
    const html = render("/genuary");
    const classes = [...html.matchAll(/<a class="([^"]*)" href="\/genuary#how-to-enter"/g)].map(
        (m) => m[1].split(/\s+/),
    );
    assert.equal(classes.length, 2);
    for (const list of classes) {
        const base = list.filter((c) => c === "hidden" || c === "inline-flex");
        const sm = list.filter((c) => c === "sm:hidden" || c === "sm:inline-flex");
        assert.equal(base.length, 1, list.join(" "));
        assert.equal(sm.length, 1, list.join(" "));
    }
    assert.doesNotMatch(render("/genuary", { ...ALL, showWrapped: true }), /how-to-enter/);
});

console.log(`\n${passed} passed`);
