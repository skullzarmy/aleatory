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
import { type CupLine, cupPreviewLine, cupSettledLine, ordinal } from "./genuary-cup-copy";
import { cupFeed } from "./genuary-cup-feed";
import { cupMintEffect, cupPlace, recount, type CupMintEffect } from "./genuary-cup-projection";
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

const said = (cup: CupLine | null) => cup && [cup.line, cup.under].filter(Boolean).join(" ");
const preview = (e: CupMintEffect | null) => said(e && cupPreviewLine(e));
const settled = (e: CupMintEffect | null) => said(e && cupSettledLine(e));

console.log("\nCollector's Cup on the mint panel\n");

test("a mint that takes the lead says so, on an empty board and past a leader", () => {
    for (const [e, under] of [
        [effect([], mint(ALICE, 5)), ""],
        [effect([], mint("", 5)), ""],
        [
            effect([mint(BOB, 5), mint(ALICE, 2)], mint(ALICE, 5)),
            " 2nd is only 2.00 tez behind you.",
        ],
    ] as const) {
        assert.equal(preview(e), "Mint this and take the lead!");
        assert.equal(settled(e), `You're winning the 400 tez!${under}`);
    }
});

test("the leader is never told they would take the lead they hold", () => {
    const e = effect([mint(ALICE, 5), mint(BOB, 1)], mint(ALICE, 5));
    assert.equal(preview(e), "You're winning! Mint this and pull further ahead.");
    assert.equal(settled(e), "Still winning the 400 tez! 2nd is only 9.00 tez behind you.");
    assert.equal(
        settled(effect([mint(ALICE, 5)], mint(ALICE, 5))),
        "Still winning the 400 tez!",
        "with nobody behind there is no gap to name",
    );
});

test("climbing, joining and holding each say what the mint does", () => {
    const board = [mint(BOB, 20), mint(CAROL, 10), mint(ALICE, 1), mint(ADMIN, 5)];
    const climb = effect(board, mint(ALICE, 6));
    assert.equal(preview(climb), "Mint this and steal 3rd place!");
    assert.equal(settled(climb), "You just stole 3rd place! 3.01 more tez and 2nd is yours.");
    const hold = effect(board, mint(ALICE, 1));
    assert.equal(preview(hold), "4.01 more tez steals 3rd place!");
    assert.equal(settled(hold), "You're in the race at 4th! 3.01 more tez and 3rd is yours.");
    const newcomer = "tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx";
    for (const wallet of [newcomer, ""]) {
        const joins = effect(board, mint(wallet, 3));
        assert.equal(preview(joins), "Mint this and you're in the race at 4th!");
        assert.equal(settled(joins), "You're in the race at 4th! 2.01 more tez and 3rd is yours.");
    }
});

test("the amount that takes the next place really takes it, from a tie as well", () => {
    const amount = (text: string | null) => Number(text?.match(/([\d.]+) more tez/)?.[1]);
    const board = [mint(BOB, 5)];
    const tied = effect(board, mint(ALICE, 5));
    assert.equal(tied?.counts && tied.after.rank, 2);
    assert.equal(settled(tied), "You're in the race at 2nd! 0.01 more tez and 1st is yours.");
    for (const spent of [5, 4.995, 4.994999, 4.46, 1]) {
        const first = mint(ALICE, spent);
        const after = amount(settled(effect(board, first)));
        const before = amount(preview(effect([...board, first], mint(ALICE, 0))));
        assert.equal(before, after, "the same gap, seen from either side of the mint");
        const then = effect([...board, first], mint(ALICE, after));
        assert.equal(then?.counts && then.after.rank, 1, `${spent} and ${after}`);
    }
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

console.log("\nThe jury sits it out\n");

/** ALICE leads on collects from before she took a seat halfway through the month. */
const SEATED: CupConsoleInputs = {
    genuaryIneligible: [{ address: ALICE, source: "juror", addedAt: "2027-01-15T00:00:00Z" }],
};
const TEZ_SENT = {
    from: ALICE,
    to: CAROL,
    amountMutez: 1,
    opHash: "ooTip",
    timestamp: "2027-01-01T10:00:00Z",
};

test("a juror's collects from before their seat leave the board, the feed and the gaps", () => {
    const transactions = [mint(ALICE, 9), mint(BOB, 5), mint(CAROL, 2), mint(BOB, 5)];
    const count = computeCollectorsCup({
        generators: GENERATORS,
        transactions,
        consoleInputs: SEATED,
    });
    assert.deepEqual(
        count.standings.map((s) => [s.rank, s.wallet]),
        [
            [1, BOB],
            [2, CAROL],
        ],
    );
    const feed = cupFeed(count);
    assert.ok(!JSON.stringify(feed).includes(ALICE), "not as a collector, nor as a lead lost");
    assert.equal(feed.at(-1)?.tookLead?.from, null, "BOB opened the race");
    const next = effect(transactions, mint(CAROL, 9), SEATED);
    assert.equal(preview(next), "Mint this and take the lead!");
    assert.equal(settled(next), "You're winning the 400 tez! 2nd is only 1.00 tez behind you.");
    assert.equal(cupPlace(count.standings, ALICE), null);
});

test("a wallet linked to a juror is out with them, by tez sent or by the console", () => {
    const transactions = [mint(ALICE, 1), mint(CAROL, 9), mint(BOB, 5)];
    for (const linked of [
        { consoleInputs: SEATED, chainTransfers: [TEZ_SENT] },
        {
            consoleInputs: {
                ...SEATED,
                links: [{ walletA: ALICE, walletB: CAROL, reason: "Same collector" }],
            },
        },
    ]) {
        const count = computeCollectorsCup({ generators: GENERATORS, transactions, ...linked });
        assert.deepEqual(
            count.standings.map((s) => s.wallet),
            [BOB],
        );
        const out = count.excluded.find((r) => r.wallet === CAROL);
        assert.equal(out?.code, "ineligible");
        assert.equal(out?.evidence.linkedTo, ALICE);
        assert.equal(out?.evidence.detail, "Linked to a jury member's wallet");
    }
    const e = effect([mint(ALICE, 1), mint(BOB, 5)], mint(CAROL, 9), SEATED, {
        transfers: [TEZ_SENT],
    });
    assert.equal(preview(e), "This wallet isn't in the running for the Collector's Cup.");
    const apart = computeCollectorsCup({
        generators: GENERATORS,
        transactions,
        consoleInputs: SEATED,
    });
    assert.deepEqual(
        apart.standings.map((s) => s.wallet),
        [CAROL, BOB],
        "without a link, CAROL is her own collector",
    );
});

test("an older count, counted again after a juror is seated, is the count they were never in", () => {
    for (let seed = 1; seed <= 200; seed++) {
        const season = randomSeason(seed);
        const old = computeCollectorsCup(season);
        const fresh = computeCollectorsCup({ ...season, consoleInputs: SEATED });
        assert.deepEqual(recount(old, SEATED).standings, fresh.standings, `seed ${seed}`);
        assert.ok(!fresh.counted.some((r) => r.wallet === ALICE), `seed ${seed}`);
    }
});

console.log(`\n${passed} passed`);
