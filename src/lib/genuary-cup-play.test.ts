/**
 * The Collector's Cup on the mint panel and in the feed: what a mint does to a
 * place, the words for it, and the play-by-play. Both are held to the counting
 * core, so a rule changed there cannot leave either behind.
 *
 * Run: npx tsx src/lib/genuary-cup-play.test.ts
 */
import assert from "node:assert/strict";
import {
    computeCollectorsCup,
    type CupConsoleInputs,
    type CupGeneratorInput,
    type CupRawTransaction,
} from "./genuary-cup-core.mjs";
import { cupPreviewLine, cupSettledLine, ordinal } from "./genuary-cup-copy";
import { cupFeed } from "./genuary-cup-feed";
import { cupMintEffect, cupPlace, type CupMintEffect } from "./genuary-cup-projection";
import { createPrng } from "./genuary-art";

const ALICE = "tz1VSUr8wwNhLAzempoch5d6hLRiTh8Cjcjb";
const BOB = "tz1aSkwEot3L2kmUvcoxzjMomb9mvBNuzFK6";
const CAROL = "tz1gjaF81ZRRvdzjobyfVNsAeSC6PScjfQwN";
const ARTIST = "tz1WnfXMPaNTBmH7DBPwqCWs9cPDJdkxuZgg";
const ADMIN = "tz1faswCTDciRzE4oJ9jn2Vm2dvjeyA9fUzU";
const G_ONE = "KT1CnuwWCTdGRcLJXT2pX8RXCogiht9cAJm3";
const G_TWO = "KT1QwCe5eY8SnvWKpg7foZ7pMvNmxikFZ9wR";

const GENERATORS: CupGeneratorInput[] = [
    { address: G_ONE, name: "Orbit", creators: [ARTIST] },
    { address: G_TWO, name: "Drift", creators: [CAROL] },
];

let passed = 0;
function test(name: string, fn: () => void) {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
}

let op = 0;
function mint(wallet: string, tez: number, over: Partial<CupRawTransaction> = {}) {
    op += 1;
    const tx: CupRawTransaction = {
        wallet,
        generator: G_ONE,
        tokenId: String(op),
        kind: "mint",
        amountMutez: Math.round(tez * 1e6),
        feesMutez: 0,
        opHash: `oo${String(op).padStart(49, "1")}`,
        opId: op,
        timestamp: new Date(Date.parse("2027-01-02T00:00:00Z") + op * 60_000).toISOString(),
        level: op,
        ...over,
    };
    return tx;
}

function effect(
    transactions: CupRawTransaction[],
    next: CupRawTransaction,
    consoleInputs: CupConsoleInputs = {},
    extra: Partial<Parameters<typeof cupMintEffect>[0]> = {},
): CupMintEffect | null {
    return cupMintEffect({
        count: computeCollectorsCup({ generators: GENERATORS, transactions, consoleInputs }),
        entries: GENERATORS,
        consoleInputs,
        generator: GENERATORS.find((g) => g.address === next.generator) ?? GENERATORS[0],
        mint: next,
        ...extra,
    });
}

const preview = (e: CupMintEffect | null, connected = true) => e && cupPreviewLine(e, connected);
const settled = (e: CupMintEffect | null) => e && cupSettledLine(e);

console.log("\nCollector's Cup on the mint panel\n");

test("an empty board: anybody's first mint takes 1st, with no margin to name", () => {
    const e = effect([], mint(ALICE, 5));
    assert.equal(preview(e), "Collect this to take 1st place.");
    assert.equal(settled(e), "You just took 1st place!");
    assert.equal(preview(effect([], mint("", 5)), false), "Collect this and you're in 1st place.");
});

test("a mint that passes the leader names the margin", () => {
    const e = effect([mint(BOB, 5), mint(ALICE, 2)], mint(ALICE, 5));
    assert.equal(preview(e), "Collect this to take 1st place. You'd lead by 2.00 ꜩ.");
    assert.equal(
        settled(e),
        "You just took 1st place! You lead by 2.00 ꜩ.",
        "and says so once it has landed",
    );
});

test("the leader sees the lead grow, alone on the board or not", () => {
    assert.equal(
        preview(effect([mint(ALICE, 5), mint(BOB, 1)], mint(ALICE, 5))),
        "You're in 1st! Collect this to lead by 9.00 ꜩ.",
    );
    assert.equal(
        preview(effect([mint(ALICE, 5)], mint(ALICE, 5))),
        "You're in 1st! Collect this to stay there.",
    );
    assert.equal(
        settled(effect([mint(ALICE, 5), mint(BOB, 1)], mint(ALICE, 5))),
        "Still in 1st! You lead by 9.00 ꜩ.",
    );
});

test("climbing, joining and holding each say where and how far", () => {
    const board = [mint(BOB, 20), mint(CAROL, 10), mint(ALICE, 1), mint(ADMIN, 5)];
    assert.equal(
        preview(effect(board, mint(ALICE, 6))),
        "Collect this to climb from 4th to 3rd, just 3.00 ꜩ behind 2nd.",
    );
    assert.equal(
        settled(effect(board, mint(ALICE, 6))),
        "You jumped from 4th to 3rd! 3.00 ꜩ to 2nd.",
    );
    assert.equal(
        preview(effect(board, mint(ALICE, 1))),
        "You're in 4th. Collect this to get within 3.00 ꜩ of 3rd.",
    );
    assert.equal(settled(effect(board, mint(ALICE, 1))), "You're in 4th, just 3.00 ꜩ behind 3rd.");
    const newcomer = "tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx";
    assert.equal(
        preview(effect(board, mint(newcomer, 3))),
        "Collect this to jump in at 4th, just 2.00 ꜩ behind 3rd.",
    );
    assert.equal(
        settled(effect(board, mint(newcomer, 3))),
        "You're on the board in 4th, just 2.00 ꜩ behind 3rd.",
    );
    assert.equal(
        preview(effect(board, mint("", 3)), false),
        "Collect this and you're in 4th place, just 2.00 ꜩ behind 3rd.",
    );
});

test("a tie leaves the earlier collector ahead, and never reads as taking 1st", () => {
    const e = effect([mint(BOB, 5)], mint(ALICE, 5));
    assert.equal(e?.counts && e.after.rank, 2);
    assert.equal(preview(e), "Collect this to jump in at 2nd.");
    assert.equal(
        preview(effect([mint(BOB, 5), mint(ALICE, 2)], mint(ALICE, 3))),
        "You're in 2nd. Collect this to tie 1st.",
    );
});

test("a collector's own generator is outside their total, by credit or by admin role", () => {
    const own = effect([mint(BOB, 5)], mint(ARTIST, 50));
    assert.deepEqual(own, { counts: false, code: "own-generator" });
    assert.match(preview(own) ?? "", /^This one's yours/);
    assert.equal(settled(own), null);
    assert.deepEqual(
        effect(
            [mint(BOB, 5)],
            mint(ADMIN, 50),
            {},
            {
                generator: { ...GENERATORS[0], windowAdmins: [ADMIN] },
            },
        ),
        { counts: false, code: "own-generator" },
    );
});

test("wallets the Cup leaves out are told so and never promised a place", () => {
    for (const inputs of [
        { cupIneligible: [{ address: ALICE }] },
        { genuaryIneligible: [{ address: ALICE, source: "juror" as const }] },
        { disqualified: [{ address: ALICE, reason: "test" }] },
    ] satisfies CupConsoleInputs[]) {
        const e = effect([mint(BOB, 5)], mint(ALICE, 50), inputs);
        assert.equal(e?.counts, false);
        assert.equal(preview(e), "This wallet isn't in the running for the Collector's Cup.");
    }
});

test("tez sent between collector and artist links them, though the count never saw it", () => {
    const transfer = {
        from: ALICE,
        to: ARTIST,
        amountMutez: "1000000",
        opHash: "ooTransfer",
        timestamp: "2027-01-01T10:00:00Z",
    };
    const e = effect([mint(BOB, 5)], mint(ALICE, 50), {}, { transfers: [transfer] });
    assert.deepEqual(e, { counts: false, code: "linked-wallet" });
});

test("a generator blocked by the console previews nothing", () => {
    const e = effect([], mint(ALICE, 5), { blocklist: [{ address: G_ONE }] });
    assert.deepEqual(e, { counts: false, code: "blocklisted" });
    assert.equal(preview(e), null);
});

test("a landed mint reads the same whether or not the count has caught up with it", () => {
    const board = [mint(BOB, 5), mint(ALICE, 2)];
    const mine = mint(ALICE, 5);
    assert.deepEqual(effect(board, mine), effect([...board, mine], mine));
});

test("a mint outside the window has no effect to show", () => {
    assert.equal(effect([], mint(ALICE, 5, { timestamp: "2027-02-01T00:00:00Z" })), null);
});

test("ordinals", () => {
    assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 103, 111].map(ordinal), [
        "1st",
        "2nd",
        "3rd",
        "4th",
        "11th",
        "12th",
        "13th",
        "21st",
        "22nd",
        "103rd",
        "111th",
    ]);
});

console.log("\nLive from the Cup\n");

test("lead changes, climbs and first collects come out newest first", () => {
    const count = computeCollectorsCup({
        generators: GENERATORS,
        transactions: [mint(BOB, 5), mint(ALICE, 3), mint(ALICE, 4), mint(BOB, 1)],
    });
    const feed = cupFeed(count);
    assert.deepEqual(
        feed.map((e) => [e.wallet, e.rankBefore, e.rankAfter, e.tookLead?.from ?? null]),
        [
            [BOB, 2, 2, null],
            [ALICE, 2, 1, BOB],
            [ALICE, null, 2, null],
            [BOB, null, 1, null],
        ],
    );
    assert.equal(feed[1].tookLead?.byMutez, "2000000");
    assert.deepEqual(feed[3].tookLead, { from: null, byMutez: "5000000" });
    assert.equal(new Set(feed.map((e) => e.id)).size, 4);
});

test("only counted collects make the feed", () => {
    const count = computeCollectorsCup({
        generators: GENERATORS,
        transactions: [mint(ARTIST, 50), mint(BOB, 5)],
    });
    assert.deepEqual(
        cupFeed(count).map((e) => e.wallet),
        [BOB],
    );
    assert.deepEqual(cupFeed(computeCollectorsCup({ generators: [], transactions: [] })), []);
});

/** A month of random collecting, with links, sell-backs and own-generator mints in it. */
function randomSeason(seed: number) {
    const rand = createPrng(seed);
    const pick = <T>(from: readonly T[]) => from[Math.floor(rand() * from.length)];
    const wallets = [ALICE, BOB, CAROL, ARTIST, ADMIN];
    const transactions: CupRawTransaction[] = [];
    for (let i = 0; i < 60; i++) {
        const prior = pick(transactions);
        const base = mint(pick(wallets), Math.ceil(rand() * 4), {
            generator: pick([G_ONE, G_TWO]),
        });
        transactions.push(
            prior && rand() < 0.35
                ? {
                      ...base,
                      kind: "buy",
                      generator: prior.generator,
                      tokenId: prior.tokenId,
                      seller: prior.wallet,
                  }
                : base,
        );
    }
    const chainTransfers =
        rand() < 0.5
            ? [
                  {
                      from: pick(wallets),
                      to: pick(wallets),
                      amountMutez: 1,
                      opHash: "ooLink",
                      timestamp: "2027-01-01T10:00:00Z",
                  },
              ]
            : [];
    const generators = GENERATORS.map((g) =>
        g.address === G_ONE && rand() < 0.5 ? { ...g, windowAdmins: [ADMIN] } : g,
    );
    return { generators, transactions, chainTransfers };
}

test("over random seasons, the feed ends on the board the core publishes", () => {
    for (let seed = 1; seed <= 200; seed++) {
        const count = computeCollectorsCup(randomSeason(seed));
        const last = new Map<string, number>();
        const lead = new Map(
            count.standings.flatMap((s) => (s.linkedWallets ?? []).map((l) => [l, s.wallet])),
        );
        const feed = cupFeed(count);
        assert.equal(feed.length, count.counted.length);
        const newest = feed[0];
        if (!newest) continue;
        const who = lead.get(newest.wallet) ?? newest.wallet;
        last.set(who, newest.rankAfter);
        assert.equal(
            count.standings.find((s) => s.wallet === who)?.rank,
            newest.rankAfter,
            `seed ${seed}`,
        );
        assert.equal(newest.behindMutez, cupPlace(count.standings, who)?.behindMutez);
        const leader = feed.find((e) => e.tookLead);
        assert.equal(
            leader && (lead.get(leader.wallet) ?? leader.wallet),
            count.standings[0].wallet,
            `seed ${seed}`,
        );
    }
});

test("over random seasons, the effect of the last mint matches the core with and without it", () => {
    for (let seed = 1; seed <= 200; seed++) {
        const season = randomSeason(seed);
        const next = mint(ALICE, 3, { generator: G_TWO });
        const before = computeCollectorsCup(season);
        const after = computeCollectorsCup({
            ...season,
            transactions: [...season.transactions, next],
        });
        const e = cupMintEffect({
            count: before,
            entries: GENERATORS,
            consoleInputs: {},
            generator: GENERATORS[1],
            mint: next,
            transfers: season.chainTransfers,
        });
        const rankIn = (c: typeof after) =>
            c.standings.find((s) => s.wallet === ALICE || s.linkedWallets?.includes(ALICE));
        const counted = after.counted.some((r) => r.opHash === next.opHash);
        assert.equal(e?.counts, counted, `seed ${seed}`);
        if (e?.counts) {
            assert.equal(e.after.rank, rankIn(after)?.rank, `seed ${seed}`);
            assert.equal(e.after.totalMutez, rankIn(after)?.totalMutez, `seed ${seed}`);
        }
    }
});

console.log(`\n${passed} passed`);
