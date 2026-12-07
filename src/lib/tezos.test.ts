/**
 * New to Tezos content module invariants, URL hygiene, and cost math tests.
 *
 * Run: npm run test:tezos
 */
import assert from "node:assert/strict";
import { BRAND } from "./config";
import {
    TEZOS_EXPLORE_ITEMS,
    TEZOS_GUIDE,
    TEZOS_SAMPLE_SKETCH_BYTES,
    TEZOS_WALLETS,
    estimatePublishTez,
} from "./tezos";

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

console.log("\nNew to Tezos\n");

test("estimatePublishTez matches Studio storage formula for 5 KB and 20 KB", () => {
    assert.equal(estimatePublishTez(TEZOS_SAMPLE_SKETCH_BYTES.small, 250), "6.25");
    assert.equal(estimatePublishTez(TEZOS_SAMPLE_SKETCH_BYTES.medium, 250), "10");
});

test("all wallet and explore URLs are clean https links with no tracking params", () => {
    const urls = [
        ...TEZOS_WALLETS.map((w) => w.href),
        ...TEZOS_EXPLORE_ITEMS.map((i) => i.href),
        TEZOS_GUIDE.closingCtas.tezonia.href,
    ];
    for (const raw of urls) {
        const parsed = new URL(raw);
        assert.equal(parsed.protocol, "https:", `expected https for ${raw}`);
        assert.equal(parsed.search, "", `unexpected query/tracking params in ${raw}`);
    }
});

test("Explore Tezos leads with Tezonia and pulls TezCity from BRAND", () => {
    assert.equal(TEZOS_EXPLORE_ITEMS[0].id, "tezonia");
    const tezcity = TEZOS_EXPLORE_ITEMS.find((i) => i.id === "tezcity");
    assert.ok(tezcity, "TezCity entry exists");
    assert.equal(tezcity.href, BRAND.tezcity);
});

test("ownership section stays concise at three sentences", () => {
    assert.equal(TEZOS_GUIDE.ownership.sentences.length, 3);
});

test("prose is evergreen (no Genuary mentions), avoids em dashes and hardcoded exchanges", () => {
    const allText = JSON.stringify({ TEZOS_GUIDE, TEZOS_WALLETS, TEZOS_EXPLORE_ITEMS });
    assert.ok(
        !/genuary/i.test(allText),
        "Tezos guide should stay evergreen with no Genuary mentions",
    );
    assert.ok(TEZOS_GUIDE.steps.step3.mintValue.includes("0.1 tez"), "render fee reflects 0.1 tez");
    assert.ok(!allText.includes("—"), "em dash found in Tezos guide copy");
    for (const exchange of ["Coinbase", "Kraken", "Binance"]) {
        assert.ok(!allText.includes(exchange), `hardcoded exchange "${exchange}" found`);
    }
});

console.log(failures === 0 ? "\nAll Tezos guide checks passed.\n" : `\n${failures} failure(s).\n`);
process.exit(failures === 0 ? 0 : 1);
