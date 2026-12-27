/**
 * Genuary 2027 Phase 3 unit and parity tests:
 * - SHA-256 vectors, lexicographic sort order, BigInt modulo
 * - 2-win cap across days, rollover (including day 31 into grand prize)
 * - multiple entries per wallet, collaborations (confirmed in, unconfirmed out)
 * - free entry duplicating a published entry, blocklisted generator exclusion
 * - seal-time boundaries at 00:00:00 UTC
 * - fixture verifying site core and `scripts/genuary-draw.mjs` agree bit-for-bit
 * - event store validation, rehearsal date, revealed prompts guard
 * - streaks calculation, jury tally & tie-break, payout splits
 *
 * Run: npx tsx src/lib/genuary-phase3.test.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import GenuaryDrawPage, {
    generateMetadata as generateDrawMetadata,
} from "../app/genuary/draw/[day]/page";
import { BLOCKED_GENERATORS } from "./blocklist";
import { resetRedisClientForTesting } from "./cache";
import { getCachedGenuaryEntriesNonBlocking } from "./genuary-chain";
import {
    compareAddresses,
    computeAwardPayoutTransfers,
    computeDayDraw,
    computeDigestAndIndex,
    computeFreeEntriesHash,
    computeJuryTally,
    genuaryEntryDayCore,
    splitMutezEqually,
    stateLevelForCutoff,
    type DrawSeedBlock,
    type FrozenDrawResult,
} from "./genuary-draw-core.mjs";
import { creatorsOf, readDocument, readStates } from "./genuary-entry-read.mjs";
import {
    createGenuaryStoreKeys,
    genuaryStorePrefixFor,
    genuaryStoreScope,
    parseDayFreeEntries,
    parseDrawResult,
} from "./genuary-store-records.mjs";
import {
    GENUARY_STORE_KEYS,
    StoreUnavailableError,
    addBlockedGenerator,
    addIneligibleWallet,
    addJuror,
    appendAuditLog,
    assertRedisConfigured,
    getAllBallots,
    getAllDrawResults,
    getAllFreeEntries,
    getAllPrompts,
    getAuditLog,
    getBlocklistAdditions,
    getDayFreeEntries,
    getDrawResult,
    getEffectiveBlocklist,
    getEffectiveBlocklistEntries,
    getEffectiveIneligibleEntries,
    getEffectiveIneligibleSet,
    getGenuaryNow,
    getGenuaryRehearsalInfo,
    getGenuaryStorePrefix,
    isRehearsalAllowed,
    getGenuaryWindowStartIso,
    getJurorEntries,
    getJurors,
    getPublicChangesLog,
    getRevealedPrompts,
    getThemesPublished,
    migrateLegacyGenuaryStore,
    mutateDayFreeEntries,
    removeBlockedGenerator,
    removeIneligibleWallet,
    removeJuror,
    resetGenuaryStoreForTesting,
    safePublicRead,
    seedLegacyMemoryKeyForTesting,
    setBallot,
    setDrawResultForTesting,
    setSimulatedStoreFailureForTesting,
    setThemesPublishedForTesting,
    warnIfRedisUnconfigured,
} from "./genuary-store";
import { computeParticipation, isTezosDomainName } from "./genuary-streaks";

let failures = 0;
async function test(name: string, fn: () => void | Promise<void>) {
    try {
        await fn();
        console.log(`  ok   ${name}`);
    } catch (e) {
        failures++;
        console.log(`  FAIL ${name}`);
        console.log(`       ${e instanceof Error ? e.message : String(e)}`);
    }
}

const W1 = "tz1VSUr8wwNhLAzempoch5d6hLRiTh8Cjcjb";
const W2 = "tz1aSkwEot3L2kmUvcoxzjMomb9mvBNuzFK6";
const W3 = "tz1burnburnburnburnburnburnburjAYjjX";
const W4 = "tz2TSvNTh2epDMhZHrw73nV9piBX7kLZ9K9m";
const G1 = "KT1GenuaryTestGen1111111111111111111";
const G2 = "KT1GenuaryTestGen2222222222222222222";
const G3 = "KT1GenuaryTestGen3333333333333333333";
const G4 = "KT1GenuaryTestGen4444444444444444444";

const SEED_BLOCK: DrawSeedBlock = {
    level: 9_000_001,
    hash: "BLockHashExample11111111111111111111111111111111111",
    timestamp: "2027-01-02T00:00:04Z",
};

async function run() {
    console.log("\nGenuary 2027 Phase 3 core\n");

    await test("SHA-256 vector and BigInt modulo match docs/genuary/draw.md exactly", () => {
        const expectedDigest = createHash("sha256")
            .update(`${SEED_BLOCK.hash}:1`, "utf8")
            .digest("hex");
        const expectedIndex = Number(BigInt(`0x${expectedDigest}`) % 4n);
        const { digest, index } = computeDigestAndIndex(SEED_BLOCK.hash, 1, 4);
        assert.equal(digest, expectedDigest);
        assert.equal(index, expectedIndex);
        assert.equal(digest.length, 64);

        // Day 15 uses unpadded "15"
        const d15 = computeDigestAndIndex(SEED_BLOCK.hash, 15, 7);
        assert.equal(
            d15.digest,
            createHash("sha256").update(`${SEED_BLOCK.hash}:15`, "utf8").digest("hex"),
        );
        assert.equal(d15.index, Number(BigInt(`0x${d15.digest}`) % 7n));
    });

    await test("address sorting uses ascending lexicographic code-unit order", () => {
        const unsorted = [W4, W2, W1, W3];
        const sorted = [...unsorted].sort(compareAddresses);
        assert.deepEqual(sorted, [W1, W2, W3, W4]);
    });

    await test("seal-time boundaries at 00:00:00 UTC across Dec 31, Jan 1, Jan 31, Feb 1", () => {
        assert.equal(genuaryEntryDayCore("2026-12-31T23:59:59.999Z"), null);
        assert.equal(genuaryEntryDayCore("2027-01-01T00:00:00.000Z"), 1);
        assert.equal(genuaryEntryDayCore("2027-01-01T23:59:59.000Z"), 1);
        assert.equal(genuaryEntryDayCore("2027-01-02T00:00:00.000Z"), 2);
        assert.equal(genuaryEntryDayCore("2027-01-31T23:59:59.000Z"), 31);
        assert.equal(genuaryEntryDayCore("2027-02-01T00:00:00.000Z"), null);
    });

    await test("one wallet with several entries counts once; free entry duplicate does not double-count", () => {
        const draw = computeDayDraw({
            day: 1,
            seedBlock: SEED_BLOCK,
            publishedEntries: [
                {
                    address: G1,
                    sealedAt: "2027-01-01T05:00:00Z",
                    tagsAtCutoff: ["genuary27"],
                    creators: [W1],
                },
                {
                    address: G2,
                    sealedAt: "2027-01-01T09:00:00Z",
                    tagsAtCutoff: ["GENUARY27", "day-05"],
                    creators: [W1],
                },
            ],
            freeEntries: [
                {
                    address: W1,
                    workUrl: "https://example.com/1",
                    receivedAt: "2027-01-01T10:00:00Z",
                },
                {
                    address: W2,
                    workUrl: "https://example.com/2",
                    receivedAt: "2027-01-01T11:00:00Z",
                },
            ],
        });

        assert.equal(draw.entrants?.length, 2);
        assert.deepEqual(draw.eligible, [W1, W2]);
        assert.equal(draw.entrants?.[0].source, "Published");
        assert.deepEqual(draw.entrants?.[0].generators, [G1, G2]);
        assert.equal(draw.entrants?.[1].source, "Free entry");
        assert.equal(draw.prizeTez, 31);
    });

    await test("collaborations include confirmed creators only, and blocklisted generators are excluded", () => {
        const draw = computeDayDraw({
            day: 3,
            seedBlock: SEED_BLOCK,
            publishedEntries: [
                {
                    address: G1,
                    sealedAt: "2027-01-03T12:00:00Z",
                    tagsAtCutoff: ["genuary27"],
                    // Only confirmed creators passed from chain state (unconfirmed omitted).
                    creators: [W1, W3],
                },
                {
                    address: G2,
                    sealedAt: "2027-01-03T14:00:00Z",
                    tagsAtCutoff: ["genuary27"],
                    creators: [W4],
                },
            ],
            blockedAddresses: new Set([G2]),
        });

        assert.deepEqual(draw.eligible, [W1, W3]);
        assert.deepEqual(draw.exclusions, [
            { kind: "generator", address: G2, reason: "Blocklisted" },
        ]);
    });

    await test("2-win cap removes wallets with 2 prior draw wins across days", () => {
        const d1 = computeDayDraw({
            day: 1,
            seedBlock: SEED_BLOCK,
            publishedEntries: [
                {
                    address: G1,
                    sealedAt: "2027-01-01T12:00:00Z",
                    tagsAtCutoff: ["genuary27"],
                    creators: [W1],
                },
            ],
        });
        assert.equal(d1.winner, W1);

        const d2 = computeDayDraw({
            day: 2,
            seedBlock: SEED_BLOCK,
            publishedEntries: [
                {
                    address: G2,
                    sealedAt: "2027-01-02T12:00:00Z",
                    tagsAtCutoff: ["genuary27"],
                    creators: [W1],
                },
            ],
            priorResults: [d1],
        });
        assert.equal(d2.winner, W1);

        const d3 = computeDayDraw({
            day: 3,
            seedBlock: SEED_BLOCK,
            publishedEntries: [
                {
                    address: G3,
                    sealedAt: "2027-01-03T12:00:00Z",
                    tagsAtCutoff: ["genuary27"],
                    creators: [W1, W2],
                },
            ],
            priorResults: [d1, d2],
        });
        assert.deepEqual(d3.eligible, [W2]);
        assert.equal(d3.winner, W2);
        assert.deepEqual(d3.exclusions, [{ kind: "wallet", address: W1, reason: "max-wins" }]);
    });

    await test("empty days roll prize into next day, and Day 31 rolls into grand prize", () => {
        const emptyDay4 = computeDayDraw({
            day: 4,
            seedBlock: SEED_BLOCK,
            publishedEntries: [],
        });
        assert.equal(emptyDay4.winner, null);
        assert.equal(emptyDay4.prizeTez, 0);
        assert.deepEqual(emptyDay4.rolledTo, { kind: "day", day: 5, amountTez: 31 });

        const emptyDay5 = computeDayDraw({
            day: 5,
            seedBlock: SEED_BLOCK,
            publishedEntries: [],
            priorResults: [emptyDay4],
        });
        assert.deepEqual(emptyDay5.rolledTo, { kind: "day", day: 6, amountTez: 62 });

        const wonDay6 = computeDayDraw({
            day: 6,
            seedBlock: SEED_BLOCK,
            publishedEntries: [
                {
                    address: G1,
                    sealedAt: "2027-01-06T08:00:00Z",
                    tagsAtCutoff: ["genuary27"],
                    creators: [W2],
                },
            ],
            priorResults: [emptyDay4, emptyDay5],
        });
        assert.equal(wonDay6.winner, W2);
        assert.equal(wonDay6.rolloverInTez, 62);
        assert.equal(wonDay6.prizeTez, 93);

        const emptyDay31 = computeDayDraw({
            day: 31,
            seedBlock: SEED_BLOCK,
            publishedEntries: [],
        });
        assert.equal(emptyDay31.winner, null);
        assert.deepEqual(emptyDay31.rolledTo, { kind: "grand", amountTez: 31 });
    });

    await test("site draw core and scripts/genuary-draw.mjs agree bit-for-bit on a fixture", () => {
        const dir = mkdtempSync(join(tmpdir(), "genuary-fixture-"));
        try {
            const fixture = {
                seedBlock: SEED_BLOCK,
                factories: ["KT1Factory111111111111111111111111111"],
                publishedEntries: [
                    {
                        address: G1,
                        name: "Piece One",
                        sealedAt: "2027-01-12T04:00:00Z",
                        tagsAtCutoff: ["genuary27", "day-12"],
                        creators: [W1, W3],
                    },
                    {
                        address: G2,
                        name: "Piece Blocked",
                        sealedAt: "2027-01-12T08:00:00Z",
                        tagsAtCutoff: ["genuary27"],
                        creators: [W4],
                    },
                ],
                freeEntries: [
                    {
                        address: W2,
                        workUrl: "https://example.com/a",
                        receivedAt: "2027-01-12T10:00:00Z",
                    },
                ],
                blockedAddresses: [G2],
                priorResults: [],
            };
            const fixturePath = join(dir, "day12.json");
            writeFileSync(fixturePath, JSON.stringify(fixture), "utf8");

            const fromSite = computeDayDraw({
                day: 12,
                seedBlock: fixture.seedBlock,
                factories: fixture.factories,
                publishedEntries: fixture.publishedEntries,
                freeEntries: fixture.freeEntries,
                blockedAddresses: new Set(fixture.blockedAddresses),
                priorResults: fixture.priorResults,
            });
            const cliRaw = execFileSync(
                "node",
                ["scripts/genuary-draw.mjs", "--day", "12", "--fixture", fixturePath, "--json"],
                { encoding: "utf8" },
            );
            const fromCli = JSON.parse(cliRaw);
            assert.deepEqual(fromCli, fromSite);
            assert.equal(
                readFileSync("src/lib/genuary-draw-core.mjs", "utf8"),
                readFileSync("admin/src/lib/genuary-draw-core.mjs", "utf8"),
                "admin draw core copy matches src/lib/genuary-draw-core.mjs",
            );

            // Missing cutoff block exits non-zero with a clear message.
            const missingPath = join(dir, "missing.json");
            writeFileSync(missingPath, JSON.stringify({ seedBlock: null }), "utf8");
            let threw = false;
            try {
                execFileSync(
                    "node",
                    ["scripts/genuary-draw.mjs", "--day", "12", "--fixture", missingPath],
                    { stdio: ["ignore", "pipe", "pipe"] },
                );
            } catch (e) {
                threw = true;
                const stderr = String((e as { stderr?: Buffer }).stderr ?? "");
                assert.ok(stderr.includes("does not exist yet"), `unexpected stderr: ${stderr}`);
            }
            assert.ok(threw, "expected non-zero exit when cutoff block does not exist");
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    await test("jury tally adds up 3, 2 and 1 points and detects ties", () => {
        const tally = computeJuryTally({
            entries: [
                { address: G1, name: "A", creators: [W1] },
                { address: G2, name: "B", creators: [W2] },
                { address: G3, name: "C", creators: [W3] },
            ],
            ballots: [
                { ranking: [G2, G3, G1] },
                { ranking: [G1, G2, G3] },
                { ranking: [G1, G3, G2] },
            ],
        });

        assert.deepEqual(
            tally.rows.map((r) => [r.address, r.points, r.firstPlaceVotes]),
            [
                [G1, 7, 2],
                [G2, 6, 1],
                [G3, 5, 0],
            ],
        );
        assert.equal(tally.tied, false);

        // Exact tie in points AND first-place votes -> tied: true
        const tied = computeJuryTally({
            entries: [
                { address: G1, name: "A" },
                { address: G2, name: "B" },
            ],
            ballots: [{ ranking: [G1, G2, G3] }, { ranking: [G2, G1, G3] }],
        });
        assert.equal(tied.tied, true);
        assert.deepEqual(tied.tiedEntries, [G1, G2]);
    });

    await test("payout split divides collaborations equally with leftover mutez to first confirmed creator", () => {
        const split = splitMutezEqually(250_000_000, [W1, W2, W3]);
        assert.deepEqual(split, [
            { recipient: W1, amountMutez: 83_333_334 },
            { recipient: W2, amountMutez: 83_333_333 },
            { recipient: W3, amountMutez: 83_333_333 },
        ]);
        assert.equal(
            split.reduce((s, r) => s + r.amountMutez, 0),
            250_000_000,
        );

        const emptyDay31 = computeDayDraw({ day: 31, seedBlock: SEED_BLOCK, publishedEntries: [] });
        const grandTransfers = computeAwardPayoutTransfers({
            award: "grand",
            startDay: 1,
            endDay: 31,
            prizeTez: 1000,
            resultsByDay: { 31: emptyDay31 },
            pick: { generator: G1, wallet: W1 },
            creatorsByGenerator: { [G1]: [W1, W2, W3] },
        });
        // 1,000 + 31 Day-31 rollover = 1,031 tez = 1,031,000,000 mutez / 3
        assert.equal(
            grandTransfers.reduce((s, t) => s + t.amountMutez, 0),
            1_031_000_000,
        );
        assert.equal(grandTransfers[0].amountMutez, 343_666_668);
        assert.equal(grandTransfers[1].amountMutez, 343_666_666);
        assert.equal(grandTransfers[2].amountMutez, 343_666_666);
    });

    await test("participation streaks handle open today, yesterday streak, and longest streak", () => {
        // On Jan 5 UTC, user entered days 1, 2, 3, 4 (not yet day 5): current streak = 4
        const jan5 = Date.parse("2027-01-05T10:00:00Z");
        const p1 = computeParticipation(W1, [1, 2, 3, 4], jan5);
        assert.equal(p1.totalDays, 4);
        assert.equal(p1.currentStreak, 4);
        assert.equal(p1.longestStreak, 4);

        // User missed day 4, entered days 1, 2, 3, and 5: current streak = 1, longest = 3
        const p2 = computeParticipation(W1, [1, 2, 3, 5], jan5);
        assert.equal(p2.currentStreak, 1);
        assert.equal(p2.longestStreak, 3);

        // A rehearsal window reads its own days: Day 1 entered on Day 1 is a streak of 1.
        const rehearsalStart = "2026-12-20T00:00:00Z";
        const rehearsalDay1 = Date.parse("2026-12-20T19:00:00Z");
        const p3 = computeParticipation(W1, [1], rehearsalDay1, rehearsalStart);
        assert.equal(p3.currentStreak, 1);
        assert.equal(computeParticipation(W1, [1], rehearsalDay1).currentStreak, 0);

        // Domain validation accepts .tez and hack.tez
        assert.equal(isTezosDomainName("alice.tez"), true);
        assert.equal(isTezosDomainName("alice.hack.tez"), true);
        assert.equal(isTezosDomainName("not-a-domain"), false);
    });

    await test("themes flat file loads 31 days with Piero's Day 1 theme, gates getRevealedPrompts on published flag, and logs public changes", async () => {
        resetGenuaryStoreForTesting();
        const prevDate = process.env.GENUARY_REHEARSAL_DATE;
        const prevCtx = process.env.GENUARY_DEPLOY_CONTEXT;
        try {
            // Rehearsal date works in a shadownet deploy-preview context (inlined at build time).
            const prevNet = process.env.NEXT_PUBLIC_TEZOS_NETWORK;
            process.env.NEXT_PUBLIC_TEZOS_NETWORK = "shadownet";
            process.env.GENUARY_DEPLOY_CONTEXT = "deploy-preview";
            process.env.GENUARY_REHEARSAL_DATE = "2026-12-31T23:59:59Z";
            assert.equal(getGenuaryNow().toISOString(), "2026-12-31T23:59:59.000Z");
            delete process.env.GENUARY_DEPLOY_CONTEXT;
            if (prevNet === undefined) delete process.env.NEXT_PUBLIC_TEZOS_NETWORK;
            else process.env.NEXT_PUBLIC_TEZOS_NETWORK = prevNet;

            const all = await getAllPrompts();
            assert.equal(Object.keys(all).length, 31);
            for (let d = 1; d <= 31; d++) {
                assert.ok(all[d]?.title.trim(), `Day ${d} title must be non-empty`);
            }
            assert.deepEqual(all[1], {
                title: "One color, one shape",
                inMemoryOf: "Piero",
                alsoAccepted: "No AI could do this",
            });
            assert.equal(all[22]?.title, "Things I don\u2019t understand");

            assert.equal(getThemesPublished(), true);
            const revealed = await getRevealedPrompts(new Date("2026-12-28T12:05:00Z"));
            assert.equal(Object.keys(revealed).length, 31);
            assert.equal(revealed[1]?.inMemoryOf, "Piero");

            setThemesPublishedForTesting(false);
            assert.equal(getThemesPublished(), false);
            assert.deepEqual(await getRevealedPrompts(new Date("2027-01-01T00:00:30Z")), {});
            setThemesPublishedForTesting(null);

            await addBlockedGenerator(G4, "Broken output", "2027-01-01T12:00:00Z");
            const effective = await getEffectiveBlocklist();
            assert.ok(effective.has(G4));

            await appendAuditLog({
                actor: W1,
                action: "blocklist.add",
                target: G4,
                before: null,
                after: { reason: "Broken output" },
            });
            const changes = await getPublicChangesLog();
            assert.equal(changes.length, 1);
            assert.equal(changes[0].action, "blocklist.add");
            assert.ok(changes[0].detail?.includes("Broken output"));
        } finally {
            if (prevDate === undefined) delete process.env.GENUARY_REHEARSAL_DATE;
            else process.env.GENUARY_REHEARSAL_DATE = prevDate;
            if (prevCtx === undefined) delete process.env.GENUARY_DEPLOY_CONTEXT;
            else process.env.GENUARY_DEPLOY_CONTEXT = prevCtx;
            resetGenuaryStoreForTesting();
        }
    });

    await test("blocklist and ineligible history: post-close block leaves Day 3 unchanged, unblocking keeps history, and CLI detects free-entry hash drift", async () => {
        resetGenuaryStoreForTesting();
        const dir = mkdtempSync(join(tmpdir(), "genuary-history-"));
        try {
            mkdirSync(join(dir, "free-entries"), { recursive: true });
            mkdirSync(join(dir, "results"), { recursive: true });

            // Block G1 on Day 1, then unblock it on Day 2 (history preserved with removedAt + removedReason).
            await addBlockedGenerator(G1, "Initial issue", "2027-01-01T10:00:00Z");
            await removeBlockedGenerator(G1, "Fixed verified", "2027-01-02T10:00:00Z");

            // Block G3 AFTER Day 3 closes (2027-01-04T01:00:00Z -> blocked at 2027-01-04T05:00:00Z).
            await addBlockedGenerator(G3, "Blocked later", "2027-01-04T05:00:00Z");

            // Add and remove an ineligible wallet to verify history preservation.
            await addIneligibleWallet(W4, "Temp staff", "2027-01-01T00:00:00Z");
            await removeIneligibleWallet(W4, "Left team", "2027-01-03T00:00:00Z");

            const blHistory = await getEffectiveBlocklistEntries();
            const g1Hist = blHistory.find((e) => e.address === G1);
            assert.ok(g1Hist?.removedAt === "2027-01-02T10:00:00Z");
            assert.equal(g1Hist?.removedReason, "Fixed verified");

            // Active at Day 1 close (Jan 2 01:00): G1 IS blocked; G3 is NOT blocked yet.
            const blAtDay1 = await getEffectiveBlocklist("2027-01-02T01:00:00Z");
            assert.equal(blAtDay1.has(G1), true);
            assert.equal(blAtDay1.has(G3), false);

            // Active at Day 3 close (Jan 4 01:00): G1 is unblocked; G3 is NOT blocked yet (added at 05:00).
            const blAtDay3 = await getEffectiveBlocklist("2027-01-04T01:00:00Z");
            assert.equal(blAtDay3.has(G1), false);
            assert.equal(blAtDay3.has(G3), false);

            // Active now (after Jan 4 05:00): G3 IS blocked.
            const blNow = await getEffectiveBlocklist();
            assert.equal(blNow.has(G3), true);

            const inelHistory = await getEffectiveIneligibleEntries();
            const w4Hist = inelHistory.find((e) => e.address === W4);
            assert.equal(w4Hist?.removedReason, "Left team");

            // Offline CLI recomputes Days 1..3 using full history and matches Day 3 despite post-close G3 block.
            const sb1: DrawSeedBlock = {
                level: 1001,
                hash: "BLHistDay011111111111111111111111111111111111111111",
                timestamp: "2027-01-02T00:00:05Z",
            };
            const sb2: DrawSeedBlock = {
                level: 2001,
                hash: "BLHistDay021111111111111111111111111111111111111111",
                timestamp: "2027-01-03T00:00:05Z",
            };
            const sb3: DrawSeedBlock = {
                level: 3001,
                hash: "BLHistDay031111111111111111111111111111111111111111",
                timestamp: "2027-01-04T00:00:05Z",
            };
            const publishedEntries = [
                {
                    address: G3,
                    name: "Day 3 Entry",
                    sealedAt: "2027-01-03T12:00:00Z",
                    tagsAtCutoff: ["genuary27"],
                    creators: [W1],
                },
            ];
            const d1 = computeDayDraw({
                day: 1,
                seedBlock: sb1,
                publishedEntries,
                blockedAddresses: blAtDay1,
                ineligibleAddresses: await getEffectiveIneligibleSet("2027-01-02T01:00:00Z"),
                closedAt: "2027-01-02T01:00:00Z",
            });
            const d2 = computeDayDraw({
                day: 2,
                seedBlock: sb2,
                publishedEntries,
                blockedAddresses: await getEffectiveBlocklist("2027-01-03T01:00:00Z"),
                ineligibleAddresses: await getEffectiveIneligibleSet("2027-01-03T01:00:00Z"),
                priorResults: [d1],
                closedAt: "2027-01-03T01:00:00Z",
            });
            const d3 = computeDayDraw({
                day: 3,
                seedBlock: sb3,
                publishedEntries,
                freeEntries: [W2],
                blockedAddresses: blAtDay3,
                ineligibleAddresses: await getEffectiveIneligibleSet("2027-01-04T01:00:00Z"),
                priorResults: [d1, d2],
                closedAt: "2027-01-04T01:00:00Z",
            });
            assert.ok(d3.eligible?.includes(W1), "Day 3 must still include G3's creator W1");

            writeFileSync(
                join(dir, "chain.json"),
                JSON.stringify({
                    factories: [],
                    seedBlocks: { 1: sb1, 2: sb2, 3: sb3 },
                    publishedEntries,
                }),
            );
            writeFileSync(join(dir, "blocklist.json"), JSON.stringify(blHistory));
            writeFileSync(join(dir, "ineligible.json"), JSON.stringify(inelHistory));
            writeFileSync(
                join(dir, "free-entries", "day-3.json"),
                JSON.stringify({ day: 3, addresses: [W2] }),
            );
            writeFileSync(join(dir, "results", "day-1.json"), JSON.stringify(d1));
            writeFileSync(join(dir, "results", "day-2.json"), JSON.stringify(d2));
            writeFileSync(join(dir, "results", "day-3.json"), JSON.stringify(d3));

            const out = execFileSync(
                "node",
                ["scripts/genuary-draw.mjs", "--day", "3", "--offline", dir],
                { encoding: "utf8" },
            );
            assert.ok(out.includes("Day 1: matches"), out);
            assert.ok(out.includes("Day 2: matches"), out);
            assert.ok(out.includes("Day 3: matches"), out);

            // Tampering with Day 3's free-entries.json triggers exact hash mismatch message.
            writeFileSync(
                join(dir, "free-entries", "day-3.json"),
                JSON.stringify({ day: 3, addresses: [W2, W3] }),
            );
            let failed = false;
            try {
                execFileSync("node", ["scripts/genuary-draw.mjs", "--day", "3", "--offline", dir], {
                    encoding: "utf8",
                });
            } catch (e) {
                failed = true;
                const stdout = String((e as { stdout?: Buffer }).stdout ?? "");
                assert.ok(
                    stdout.includes("Day 3: free-entry list differs from the one drawn"),
                    stdout,
                );
            }
            assert.ok(failed, "expected CLI to fail when free-entry list hash mismatches");
        } finally {
            resetGenuaryStoreForTesting();
            rmSync(dir, { recursive: true, force: true });
        }
    });

    await test("concurrent free-entry adds on one day both land via atomic CAS retry", async () => {
        resetGenuaryStoreForTesting();
        try {
            let yieldCount = 0;
            await Promise.all([
                mutateDayFreeEntries(1, async (cur) => {
                    // Interleave so both readers observe the initial empty field before writing.
                    if (yieldCount++ < 2) await new Promise((r) => setTimeout(r, 15));
                    return {
                        next: {
                            ...cur,
                            entries: [
                                ...cur.entries,
                                {
                                    address: W1,
                                    workUrl: "https://example.com/a",
                                    receivedAt: "2027-01-01T10:00:00Z",
                                },
                            ],
                        },
                        result: W1,
                    };
                }),
                mutateDayFreeEntries(1, async (cur) => {
                    if (yieldCount++ < 2) await new Promise((r) => setTimeout(r, 15));
                    return {
                        next: {
                            ...cur,
                            entries: [
                                ...cur.entries,
                                {
                                    address: W2,
                                    workUrl: "https://example.com/b",
                                    receivedAt: "2027-01-01T11:00:00Z",
                                },
                            ],
                        },
                        result: W2,
                    };
                }),
            ]);

            const day1 = await getDayFreeEntries(1);
            assert.deepEqual(day1.entries.map((e) => e.address).sort(), [W1, W2].sort());
        } finally {
            resetGenuaryStoreForTesting();
        }
    });

    await test("simulated Redis read failure throws StoreUnavailableError, preserves stored data, and public read serves last good state", async () => {
        resetGenuaryStoreForTesting();
        try {
            await addBlockedGenerator(G1, "Saved before outage", "2027-01-01T00:00:00Z");
            const warm = await safePublicRead("test:blocklist", () => getBlocklistAdditions(), {});
            assert.equal(warm.degraded, false);
            assert.equal(warm.data[G1]?.reason, "Saved before outage");

            setSimulatedStoreFailureForTesting(new Error("ECONNREFUSED"));
            await assert.rejects(() => getBlocklistAdditions(), StoreUnavailableError);
            await assert.rejects(
                () => addBlockedGenerator(G2, "Should not overwrite", "2027-01-02T00:00:00Z"),
                StoreUnavailableError,
            );

            // Public read catches StoreUnavailableError and returns last good state.
            const duringOutage = await safePublicRead(
                "test:blocklist",
                () => getBlocklistAdditions(),
                {},
            );
            assert.equal(duringOutage.degraded, true);
            assert.equal(duringOutage.data[G1]?.reason, "Saved before outage");

            // After recovery, stored data is completely intact.
            setSimulatedStoreFailureForTesting(null);
            const after = await getBlocklistAdditions();
            assert.equal(after[G1]?.reason, "Saved before outage");
            assert.equal(after[G2], undefined);
        } finally {
            setSimulatedStoreFailureForTesting(null);
            resetGenuaryStoreForTesting();
        }
    });

    await test("production and deploy-preview require Redis configuration at startup", () => {
        const prevNodeEnv = process.env.NODE_ENV;
        const prevCtx = process.env.GENUARY_DEPLOY_CONTEXT;
        const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
        const prevTok = process.env.UPSTASH_REDIS_REST_TOKEN;
        try {
            delete process.env.UPSTASH_REDIS_REST_URL;
            delete process.env.UPSTASH_REDIS_REST_TOKEN;
            process.env.GENUARY_DEPLOY_CONTEXT = "deploy-preview";
            assert.throws(() => assertRedisConfigured(), /UPSTASH_REDIS_REST_URL/);

            delete process.env.GENUARY_DEPLOY_CONTEXT;
            (process.env as Record<string, string | undefined>).NODE_ENV = "production";
            assert.throws(() => assertRedisConfigured(), /UPSTASH_REDIS_REST_URL/);

            process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
            process.env.UPSTASH_REDIS_REST_TOKEN = "token";
            assert.doesNotThrow(() => assertRedisConfigured());
        } finally {
            (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
            if (prevCtx === undefined) delete process.env.GENUARY_DEPLOY_CONTEXT;
            else process.env.GENUARY_DEPLOY_CONTEXT = prevCtx;
            if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
            else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
            if (prevTok === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
            else process.env.UPSTASH_REDIS_REST_TOKEN = prevTok;
        }
    });

    await test("legacy single-key JSON store migrates cleanly to hashes, set, and list", async () => {
        resetGenuaryStoreForTesting();
        try {
            seedLegacyMemoryKeyForTesting(GENUARY_STORE_KEYS.blocklist, {
                [G2]: { reason: "Migrated block", addedAt: "2027-01-01T00:00:00Z" },
            });
            seedLegacyMemoryKeyForTesting(GENUARY_STORE_KEYS.legacyBallots, {
                "week-1": {
                    [W1]: {
                        ranking: [G1],
                        signature: "edsig...",
                        signedAt: "2027-01-09T00:00:00Z",
                    },
                },
            });
            seedLegacyMemoryKeyForTesting(GENUARY_STORE_KEYS.jurors, [W1, W2]);
            seedLegacyMemoryKeyForTesting(GENUARY_STORE_KEYS.audit, [
                {
                    at: "2027-01-02T00:00:00Z",
                    actor: W1,
                    action: "day.close",
                    target: "Day 1",
                    before: null,
                    after: { freeEntryCount: 0, winner: W2 },
                },
            ]);

            await migrateLegacyGenuaryStore();
            const blocklist = await getBlocklistAdditions();
            assert.equal(blocklist[G2]?.reason, "Migrated block");
            const ballots = await getAllBallots();
            assert.deepEqual(ballots["week-1"]?.[W1]?.ranking, [G1]);
            assert.deepEqual(await getJurors(), [W1, W2].sort());
            const audit = await getAuditLog();
            assert.equal(audit.length, 1);
            assert.equal(audit[0].action, "day.close");
        } finally {
            resetGenuaryStoreForTesting();
        }
    });

    await test("site (@upstash/redis) and admin REST client read each other's hash, set, and list writes", async () => {
        // Minimal Upstash REST mock supporting HGET/HSET/HGETALL/HDEL/SADD/SMEMBERS/LPUSH/LRANGE/TYPE/EVAL.
        const strings = new Map<string, string>();
        const hashes = new Map<string, Map<string, string>>();
        const sets = new Map<string, Set<string>>();
        const lists = new Map<string, string[]>();

        function execCmd(args: unknown[]): unknown {
            const op = String(args[0] ?? "").toUpperCase();
            if (op === "TYPE") {
                const k = String(args[1]);
                if (strings.has(k)) return "string";
                if (hashes.has(k)) return "hash";
                if (sets.has(k)) return "set";
                if (lists.has(k)) return "list";
                return "none";
            }
            if (op === "HSET") {
                const k = String(args[1]);
                const map = hashes.get(k) ?? new Map<string, string>();
                let added = 0;
                for (let i = 2; i + 1 < args.length; i += 2) {
                    const f = String(args[i]);
                    const v = String(args[i + 1]);
                    if (!map.has(f)) added++;
                    map.set(f, v);
                }
                hashes.set(k, map);
                return added;
            }
            if (op === "HGET") {
                return hashes.get(String(args[1]))?.get(String(args[2])) ?? null;
            }
            if (op === "HDEL") {
                return hashes.get(String(args[1]))?.delete(String(args[2])) ? 1 : 0;
            }
            if (op === "HGETALL") {
                const map = hashes.get(String(args[1]));
                if (!map) return [];
                const flat: string[] = [];
                for (const [f, v] of map.entries()) flat.push(f, v);
                return flat;
            }
            if (op === "SADD") {
                const k = String(args[1]);
                const set = sets.get(k) ?? new Set<string>();
                for (let i = 2; i < args.length; i++) set.add(String(args[i]));
                sets.set(k, set);
                return 1;
            }
            if (op === "SMEMBERS") {
                return [...(sets.get(String(args[1])) ?? new Set<string>())];
            }
            if (op === "LPUSH") {
                const k = String(args[1]);
                const list = lists.get(k) ?? [];
                for (let i = 2; i < args.length; i++) list.unshift(String(args[i]));
                lists.set(k, list);
                return list.length;
            }
            if (op === "LRANGE") {
                return [...(lists.get(String(args[1])) ?? [])];
            }
            if (op === "EVAL") {
                const script = String(args[1]);
                const key = String(args[3]);
                const field = String(args[4]);
                if (script.includes("RAW:")) {
                    const cur = hashes.get(key)?.get(field);
                    return cur === undefined ? "" : `RAW:${cur}`;
                }
                const expected = String(args[5]);
                const nextVal = String(args[6]);
                const cur = hashes.get(key)?.get(field) ?? "";
                if (cur === expected) {
                    const map = hashes.get(key) ?? new Map<string, string>();
                    map.set(field, nextVal);
                    hashes.set(key, map);
                    return 1;
                }
                return 0;
            }
            return null;
        }

        const srv = createServer((req, res) => {
            const chunks: Buffer[] = [];
            req.on("data", (c) => chunks.push(c));
            req.on("end", () => {
                const raw = Buffer.concat(chunks).toString("utf8");
                const parsed = raw ? JSON.parse(raw) : [];
                res.setHeader("Content-Type", "application/json");
                if (req.url === "/pipeline" && Array.isArray(parsed)) {
                    res.end(JSON.stringify(parsed.map((c: unknown[]) => ({ result: execCmd(c) }))));
                } else {
                    res.end(JSON.stringify({ result: execCmd(parsed) }));
                }
            });
        });

        await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
        const port = (srv.address() as { port: number }).port;
        const url = `http://127.0.0.1:${port}`;
        const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
        const prevTok = process.env.UPSTASH_REDIS_REST_TOKEN;
        try {
            process.env.UPSTASH_REDIS_REST_URL = url;
            process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
            resetRedisClientForTesting();
            resetGenuaryStoreForTesting();

            const adminPost = async (cmd: string[]) => {
                const r = await fetch(url, {
                    method: "POST",
                    headers: {
                        Authorization: "Bearer test-token",
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify(cmd),
                });
                return ((await r.json()) as { result: unknown }).result;
            };

            // Admin REST writes blocklist entry, juror, and audit entry -> Site (@upstash/redis) reads them.
            await adminPost([
                "HSET",
                GENUARY_STORE_KEYS.blocklist,
                G2,
                JSON.stringify({ reason: "Written by admin", addedAt: "2027-01-03T00:00:00Z" }),
            ]);
            await adminPost(["SADD", GENUARY_STORE_KEYS.jurors, W3]);
            await adminPost([
                "LPUSH",
                GENUARY_STORE_KEYS.audit,
                JSON.stringify({
                    at: "2027-01-03T01:00:00Z",
                    actor: W1,
                    action: "day.reopen",
                    target: "Day 3",
                    before: null,
                    after: { reason: "Late entry verified" },
                }),
            ]);

            const blocklistFromSite = await getBlocklistAdditions();
            assert.equal(blocklistFromSite[G2]?.reason, "Written by admin");
            assert.deepEqual(await getJurors(), [W3]);
            const changesFromSite = await getPublicChangesLog();
            assert.equal(changesFromSite[0]?.action, "day.reopen");

            // Site writes ballot and free entry -> Admin REST reads exact JSON strings.
            await setBallot("week-1", W3, {
                ranking: [G1],
                signature: "edsigtest",
                publicKey: "edpktest",
                signedAt: "2027-01-09T00:00:00Z",
            });
            await mutateDayFreeEntries(3, (cur) => ({
                next: {
                    ...cur,
                    entries: [
                        ...cur.entries,
                        {
                            address: W4,
                            workUrl: "https://example.com/site",
                            receivedAt: "2027-01-03T09:00:00Z",
                        },
                    ],
                },
                result: true,
            }));

            const adminBallotRaw = (await adminPost([
                "HGET",
                `${GENUARY_STORE_KEYS.ballotsPrefix}week-1`,
                W3,
            ])) as string;
            assert.deepEqual(JSON.parse(adminBallotRaw).ranking, [G1]);
            const adminFreeRaw = (await adminPost([
                "HGET",
                GENUARY_STORE_KEYS.freeEntries,
                "3",
            ])) as string;
            assert.equal(JSON.parse(adminFreeRaw).entries[0].address, W4);
        } finally {
            if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
            else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
            if (prevTok === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
            else process.env.UPSTASH_REDIS_REST_TOKEN = prevTok;
            resetRedisClientForTesting();
            resetGenuaryStoreForTesting();
            srv.close();
        }
    });

    await test("cutoff state reads level cutoffLevel - 1: excludes tag/collab added in cutoff block and includes block before it", async () => {
        const cutoffLevel = 5000;
        const toHex = (obj: unknown) => Buffer.from(JSON.stringify(obj), "utf8").toString("hex");
        const documents: Record<string, { level: number; doc: unknown }[]> = {
            [G1]: [
                { level: 4000, doc: { name: "Late Tag", tags: ["art"] } },
                { level: 5000, doc: { name: "Late Tag", tags: ["art", "genuary27"] } },
            ],
            [G2]: [
                { level: 4000, doc: { name: "On Time", tags: ["art"] } },
                { level: 4999, doc: { name: "On Time", tags: ["art", "genuary27"] } },
            ],
        };
        const get = async <T>(path: string): Promise<T | null> => {
            const key =
                /contracts\/(\w+)\/bigmaps\/metadata\/historical_keys\/(\d+)\/content$/.exec(path);
            if (key) {
                const at = documents[key[1]].filter((d) => d.level <= Number(key[2])).at(-1);
                return (at ? { value: toHex(at.doc) } : null) as T;
            }
            // W2 is confirmed in the cutoff block.
            const level = Number(/level=(\d+)/.exec(path)?.[1]);
            if (path.includes("path=collab")) {
                return { confirmed: level < cutoffLevel ? [W1] : [W1, W2] } as T;
            }
            return (path.includes("path=administrator") ? W1 : null) as T;
        };
        const level = stateLevelForCutoff(cutoffLevel);
        const wanted = [G1, G2].map((address) => ({ generator: { address }, level }));
        const states = await readStates(get, wanted, cutoffLevel);
        const late = states.get(G1);
        assert.deepEqual(readDocument(late?.content).tags, ["art"]);
        assert.deepEqual(readDocument(states.get(G2)?.content).tags, ["art", "genuary27"]);
        assert.deepEqual(late && creatorsOf(late), [W1]);
    });

    await test("ineligible wallets are excluded from draws, jurors are auto-ineligible, and ineligible creators are excluded from tally", async () => {
        resetGenuaryStoreForTesting();
        try {
            await addJuror(W3);
            await addIneligibleWallet(W4, "Aleatory staff");

            const effective = await getEffectiveIneligibleEntries();
            assert.ok(effective.some((e) => e.address === W3 && e.source === "juror"));
            assert.ok(
                effective.some(
                    (e) =>
                        e.address === W4 && e.source === "console" && e.reason === "Aleatory staff",
                ),
            );

            const draw = computeDayDraw({
                day: 1,
                seedBlock: SEED_BLOCK,
                publishedEntries: [
                    {
                        address: G1,
                        sealedAt: "2027-01-01T05:00:00Z",
                        tagsAtCutoff: ["genuary27"],
                        creators: [W1],
                    },
                    {
                        address: G2,
                        sealedAt: "2027-01-01T06:00:00Z",
                        tagsAtCutoff: ["genuary27"],
                        creators: [W3],
                    },
                ],
                freeEntries: [W4],
                ineligibleAddresses: new Set([W3, W4]),
            });
            assert.deepEqual(draw.eligible, [W1]);
            assert.ok(
                draw.exclusions?.some((ex) => ex.address === W3 && ex.reason === "Ineligible"),
            );
            assert.ok(
                draw.exclusions?.some((ex) => ex.address === W4 && ex.reason === "Ineligible"),
            );

            // Tally excludes entries whose creators include an ineligible wallet.
            const tally = computeJuryTally({
                entries: [
                    { address: G1, name: "Eligible", creators: [W1] },
                    { address: G2, name: "Has Ineligible Creator", creators: [W2, W4] },
                ],
                ballots: [{ ranking: [G2, G1] }],
                ineligibleAddresses: new Set([W4]),
            });
            assert.deepEqual(
                tally.rows.map((r) => r.address),
                [G1],
            );

            // Effective blocklist merges code blocklist + console additions and matches admin mirror.
            await addBlockedGenerator(G4, "Spam");
            const bl = await getEffectiveBlocklistEntries();
            for (const codeAddr of BLOCKED_GENERATORS) {
                assert.ok(
                    bl.some(
                        (e) =>
                            e.address === codeAddr &&
                            e.source === "code" &&
                            e.reason === "Aleatory blocklist",
                    ),
                );
            }
            assert.ok(
                bl.some((e) => e.address === G4 && e.source === "console" && e.reason === "Spam"),
            );
            const adminBlSrc = readFileSync("admin/src/lib/blocklist.ts", "utf8");
            for (const codeAddr of BLOCKED_GENERATORS) {
                assert.ok(
                    adminBlSrc.includes(codeAddr),
                    `admin/src/lib/blocklist.ts missing ${codeAddr}`,
                );
            }
        } finally {
            resetGenuaryStoreForTesting();
        }
    });

    await test("scripts/genuary-draw.mjs --offline recomputes Days 1..3 in order with rollover and 2-win cap and reports matches or DIFFERS", () => {
        const dir = mkdtempSync(join(tmpdir(), "genuary-offline-"));
        try {
            mkdirSync(join(dir, "free-entries"), { recursive: true });
            mkdirSync(join(dir, "results"), { recursive: true });

            const sb1: DrawSeedBlock = {
                level: 1001,
                hash: "BLDay01Seed111111111111111111111111111111111111111",
                timestamp: "2027-01-02T00:00:05Z",
            };
            const sb2: DrawSeedBlock = {
                level: 2001,
                hash: "BLDay02Seed111111111111111111111111111111111111111",
                timestamp: "2027-01-03T00:00:05Z",
            };
            const sb3: DrawSeedBlock = {
                level: 3001,
                hash: "BLDay03Seed111111111111111111111111111111111111111",
                timestamp: "2027-01-04T00:00:05Z",
            };

            const factories = ["KT1Factory111111111111111111111111111"];
            const publishedEntries = [
                {
                    address: G1,
                    name: "Day 1 Solo",
                    sealedAt: "2027-01-01T10:00:00Z",
                    tagsAtCutoff: ["genuary27"],
                    creators: [W1],
                },
                {
                    address: G2,
                    name: "Day 2 Blocked",
                    sealedAt: "2027-01-02T10:00:00Z",
                    tagsAtCutoff: ["genuary27"],
                    creators: [W2],
                },
                {
                    address: G3,
                    name: "Day 3 Solo",
                    sealedAt: "2027-01-03T10:00:00Z",
                    tagsAtCutoff: ["genuary27"],
                    creators: [W1],
                },
            ];

            const d1 = computeDayDraw({
                day: 1,
                seedBlock: sb1,
                factories,
                publishedEntries,
                blockedAddresses: new Set([G2]),
                ineligibleAddresses: new Set([W4]),
            });
            const d2 = computeDayDraw({
                day: 2,
                seedBlock: sb2,
                factories,
                publishedEntries,
                blockedAddresses: new Set([G2]),
                ineligibleAddresses: new Set([W4]),
                priorResults: [d1],
            });
            assert.equal(d2.winner, null);
            assert.deepEqual(d2.rolledTo, { kind: "day", day: 3, amountTez: 31 });

            const d3 = computeDayDraw({
                day: 3,
                seedBlock: sb3,
                factories,
                publishedEntries,
                freeEntries: [W4],
                blockedAddresses: new Set([G2]),
                ineligibleAddresses: new Set([W4]),
                priorResults: [d1, d2],
            });
            assert.equal(d3.winner, W1);
            assert.equal(d3.prizeTez, 62);

            writeFileSync(
                join(dir, "chain.json"),
                JSON.stringify({
                    factories,
                    seedBlocks: { 1: sb1, 2: sb2, 3: sb3 },
                    publishedEntries,
                }),
            );
            writeFileSync(
                join(dir, "blocklist.json"),
                JSON.stringify([{ address: G2, reason: "Broken", source: "console" }]),
            );
            writeFileSync(
                join(dir, "ineligible.json"),
                JSON.stringify([{ address: W4, reason: "Staff", source: "console" }]),
            );
            writeFileSync(
                join(dir, "free-entries", "day-3.json"),
                JSON.stringify({ day: 3, addresses: [W4] }),
            );
            writeFileSync(join(dir, "results", "day-1.json"), JSON.stringify(d1));
            writeFileSync(join(dir, "results", "day-2.json"), JSON.stringify(d2));
            writeFileSync(join(dir, "results", "day-3.json"), JSON.stringify(d3));

            const out = execFileSync(
                "node",
                ["scripts/genuary-draw.mjs", "--day", "3", "--offline", dir],
                { encoding: "utf8" },
            );
            assert.ok(out.includes("Day 1: matches"), out);
            assert.ok(out.includes("Day 2: matches"), out);
            assert.ok(out.includes("Day 3: matches"), out);

            // Tamper with Day 2's published result -> script reports DIFFERS and exits non-zero.
            writeFileSync(
                join(dir, "results", "day-2.json"),
                JSON.stringify({ ...d2, winner: W2 }),
            );
            let failed = false;
            try {
                execFileSync("node", ["scripts/genuary-draw.mjs", "--day", "3", "--offline", dir], {
                    encoding: "utf8",
                });
            } catch (e) {
                failed = true;
                const stdout = String((e as { stdout?: Buffer }).stdout ?? "");
                assert.ok(stdout.includes("Day 2: DIFFERS"), stdout);
            }
            assert.ok(failed, "expected non-zero exit when published result differs");
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    await test("getCachedGenuaryEntriesNonBlocking returns null on cold cache without waiting for a chain scan", async () => {
        resetRedisClientForTesting();
        const t0 = Date.now();
        const snap = await getCachedGenuaryEntriesNonBlocking();
        const elapsed = Date.now() - t0;
        assert.equal(snap, null);
        assert.ok(elapsed < 250, `expected immediate return on cold cache, took ${elapsed}ms`);
    });

    await test("store keys read inlined GENUARY_DEPLOY_CONTEXT and GENUARY_REVIEW_ID so two contexts share one database without touching each other", async () => {
        const prevNet = process.env.NEXT_PUBLIC_TEZOS_NETWORK;
        const prevCtx = process.env.GENUARY_DEPLOY_CONTEXT;
        const prevRev = process.env.GENUARY_REVIEW_ID;
        const prevRuntimeCtx = process.env.CONTEXT;
        const prevNodeEnv = process.env.NODE_ENV;
        resetGenuaryStoreForTesting();
        try {
            // Unset inlined context always uses local scope (even under NODE_ENV=production or stray CONTEXT).
            delete process.env.GENUARY_DEPLOY_CONTEXT;
            delete process.env.GENUARY_REVIEW_ID;
            process.env.CONTEXT = "deploy-preview";
            (process.env as Record<string, string | undefined>).NODE_ENV = "production";
            process.env.NEXT_PUBLIC_TEZOS_NETWORK = "shadownet";
            assert.equal(getGenuaryStorePrefix(), "genuary27:shadownet:local:");
            delete process.env.CONTEXT;
            (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;

            process.env.NEXT_PUBLIC_TEZOS_NETWORK = "mainnet";
            process.env.GENUARY_DEPLOY_CONTEXT = "production";
            delete process.env.GENUARY_REVIEW_ID;
            assert.equal(getGenuaryStorePrefix(), "genuary27:mainnet:production:");
            assert.equal(GENUARY_STORE_KEYS.blocklist, "genuary27:mainnet:production:blocklist");

            const hashes = new Map<string, Map<string, string>>();
            const server = createServer((req, res) => {
                const chunks: Buffer[] = [];
                req.on("data", (c: Buffer) => chunks.push(c));
                req.on("end", () => {
                    const raw = Buffer.concat(chunks).toString("utf8");
                    const parsed = raw ? JSON.parse(raw) : [];
                    const exec = (cmd: string[]): unknown => {
                        const op = String(cmd[0]).toUpperCase();
                        const k = String(cmd[1]);
                        if (op === "TYPE") return hashes.has(k) ? "hash" : "none";
                        if (op === "HSET") {
                            const map = hashes.get(k) ?? new Map<string, string>();
                            for (let i = 2; i + 1 < cmd.length; i += 2) {
                                map.set(String(cmd[i]), String(cmd[i + 1]));
                            }
                            hashes.set(k, map);
                            return 1;
                        }
                        if (op === "HGETALL") {
                            const map = hashes.get(k);
                            if (!map) return [];
                            const flat: string[] = [];
                            for (const [f, v] of map.entries()) flat.push(f, v);
                            return flat;
                        }
                        return null;
                    };
                    res.setHeader("Content-Type", "application/json");
                    if (req.url === "/pipeline" && Array.isArray(parsed)) {
                        res.end(JSON.stringify(parsed.map((c: string[]) => ({ result: exec(c) }))));
                    } else {
                        res.end(JSON.stringify({ result: exec(parsed as string[]) }));
                    }
                });
            });
            await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
            const addr = server.address() as { port: number };
            const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
            const prevTok = process.env.UPSTASH_REDIS_REST_TOKEN;
            try {
                process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${addr.port}`;
                process.env.UPSTASH_REDIS_REST_TOKEN = "scope-test-token";
                resetRedisClientForTesting();

                process.env.NEXT_PUBLIC_TEZOS_NETWORK = "mainnet";
                process.env.GENUARY_DEPLOY_CONTEXT = "production";
                delete process.env.GENUARY_REVIEW_ID;
                await addBlockedGenerator(G1, "Mainnet Prod Block", "2027-01-01T00:00:00Z");

                process.env.NEXT_PUBLIC_TEZOS_NETWORK = "shadownet";
                process.env.GENUARY_DEPLOY_CONTEXT = "deploy-preview";
                process.env.GENUARY_REVIEW_ID = "256";
                assert.equal(getGenuaryStorePrefix(), "genuary27:shadownet:deploy-preview-256:");
                assert.deepEqual(await getBlocklistAdditions(), {});
                await addBlockedGenerator(G1, "Preview 256 Block", "2027-01-01T00:00:00Z");

                process.env.NEXT_PUBLIC_TEZOS_NETWORK = "mainnet";
                process.env.GENUARY_DEPLOY_CONTEXT = "production";
                delete process.env.GENUARY_REVIEW_ID;
                assert.equal((await getBlocklistAdditions())[G1]?.reason, "Mainnet Prod Block");
                assert.ok(hashes.has("genuary27:mainnet:production:blocklist"));
                assert.ok(hashes.has("genuary27:shadownet:deploy-preview-256:blocklist"));
            } finally {
                server.close();
                if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
                else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
                if (prevTok === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
                else process.env.UPSTASH_REDIS_REST_TOKEN = prevTok;
                resetRedisClientForTesting();
            }
        } finally {
            (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
            if (prevNet === undefined) delete process.env.NEXT_PUBLIC_TEZOS_NETWORK;
            else process.env.NEXT_PUBLIC_TEZOS_NETWORK = prevNet;
            if (prevCtx === undefined) delete process.env.GENUARY_DEPLOY_CONTEXT;
            else process.env.GENUARY_DEPLOY_CONTEXT = prevCtx;
            if (prevRev === undefined) delete process.env.GENUARY_REVIEW_ID;
            else process.env.GENUARY_REVIEW_ID = prevRev;
            if (prevRuntimeCtx === undefined) delete process.env.CONTEXT;
            else process.env.CONTEXT = prevRuntimeCtx;
            resetGenuaryStoreForTesting();
        }
    });

    await test("inlined GENUARY_DEPLOY_CONTEXT=production or empty ignores rehearsal settings; shadownet previews activate them; mainnet previews keep the real calendar", () => {
        const prevNet = process.env.NEXT_PUBLIC_TEZOS_NETWORK;
        const prevCtx = process.env.GENUARY_DEPLOY_CONTEXT;
        const prevRuntimeCtx = process.env.CONTEXT;
        const prevStart = process.env.GENUARY_REHEARSAL_START;
        const prevDate = process.env.GENUARY_REHEARSAL_DATE;
        try {
            process.env.NEXT_PUBLIC_TEZOS_NETWORK = "mainnet";
            process.env.GENUARY_REHEARSAL_START = "2026-12-01";
            process.env.GENUARY_REHEARSAL_DATE = "2026-12-10T12:00:00Z";

            // Empty inlined context uses real calendar even if runtime CONTEXT is set.
            delete process.env.GENUARY_DEPLOY_CONTEXT;
            process.env.CONTEXT = "deploy-preview";
            assert.equal(getGenuaryWindowStartIso(), "2027-01-01T00:00:00.000Z");
            assert.equal(getGenuaryRehearsalInfo().active, false);
            assert.ok(Math.abs(getGenuaryNow().getTime() - Date.now()) < 5_000);
            delete process.env.CONTEXT;

            process.env.GENUARY_DEPLOY_CONTEXT = "production";
            assert.equal(getGenuaryWindowStartIso(), "2027-01-01T00:00:00.000Z");
            assert.equal(getGenuaryRehearsalInfo().active, false);
            assert.ok(Math.abs(getGenuaryNow().getTime() - Date.now()) < 5_000);

            process.env.NEXT_PUBLIC_TEZOS_NETWORK = "shadownet";
            process.env.GENUARY_DEPLOY_CONTEXT = "deploy-preview";
            assert.equal(getGenuaryWindowStartIso(), "2026-12-01T00:00:00.000Z");
            assert.equal(getGenuaryRehearsalInfo().active, true);
            assert.equal(getGenuaryNow().toISOString(), "2026-12-10T12:00:00.000Z");

            process.env.GENUARY_DEPLOY_CONTEXT = "branch-deploy";
            assert.equal(getGenuaryWindowStartIso(), "2026-12-01T00:00:00.000Z");
            assert.equal(getGenuaryRehearsalInfo().active, true);

            // Mainnet, or no network, keeps the real calendar in every context.
            for (const net of ["mainnet", undefined]) {
                if (net === undefined) delete process.env.NEXT_PUBLIC_TEZOS_NETWORK;
                else process.env.NEXT_PUBLIC_TEZOS_NETWORK = net;
                for (const ctx of ["deploy-preview", "branch-deploy", "production"]) {
                    process.env.GENUARY_DEPLOY_CONTEXT = ctx;
                    assert.equal(getGenuaryWindowStartIso(), "2027-01-01T00:00:00.000Z");
                    assert.equal(getGenuaryRehearsalInfo().active, false);
                    assert.ok(Math.abs(getGenuaryNow().getTime() - Date.now()) < 5_000);
                }
            }
        } finally {
            if (prevNet === undefined) delete process.env.NEXT_PUBLIC_TEZOS_NETWORK;
            else process.env.NEXT_PUBLIC_TEZOS_NETWORK = prevNet;
            if (prevCtx === undefined) delete process.env.GENUARY_DEPLOY_CONTEXT;
            else process.env.GENUARY_DEPLOY_CONTEXT = prevCtx;
            if (prevRuntimeCtx === undefined) delete process.env.CONTEXT;
            else process.env.CONTEXT = prevRuntimeCtx;
            if (prevStart === undefined) delete process.env.GENUARY_REHEARSAL_START;
            else process.env.GENUARY_REHEARSAL_START = prevStart;
            if (prevDate === undefined) delete process.env.GENUARY_REHEARSAL_DATE;
            else process.env.GENUARY_REHEARSAL_DATE = prevDate;
        }
    });

    await test("shadownet production runs rehearsal settings; mainnet production and production with no network keep the real calendar", () => {
        const prevCtx = process.env.GENUARY_DEPLOY_CONTEXT;
        const prevRev = process.env.GENUARY_REVIEW_ID;
        const prevNet = process.env.NEXT_PUBLIC_TEZOS_NETWORK;
        const prevStart = process.env.GENUARY_REHEARSAL_START;
        const prevDate = process.env.GENUARY_REHEARSAL_DATE;
        try {
            process.env.GENUARY_DEPLOY_CONTEXT = "production";
            delete process.env.GENUARY_REVIEW_ID;
            process.env.GENUARY_REHEARSAL_START = "2026-12-20";
            delete process.env.GENUARY_REHEARSAL_DATE;

            process.env.NEXT_PUBLIC_TEZOS_NETWORK = "shadownet";
            assert.equal(isRehearsalAllowed(), true);
            assert.equal(getGenuaryWindowStartIso(), "2026-12-20T00:00:00.000Z");
            assert.equal(getGenuaryRehearsalInfo().active, true);
            assert.equal(getGenuaryStorePrefix(), "genuary27:shadownet:production:");
            process.env.GENUARY_REHEARSAL_DATE = "2026-12-20T23:00:00Z";
            assert.equal(getGenuaryNow().toISOString(), "2026-12-20T23:00:00.000Z");
            delete process.env.GENUARY_REHEARSAL_DATE;

            process.env.NEXT_PUBLIC_TEZOS_NETWORK = " Shadownet ";
            assert.equal(isRehearsalAllowed(), true);

            process.env.NEXT_PUBLIC_TEZOS_NETWORK = "mainnet";
            process.env.GENUARY_REHEARSAL_DATE = "2026-12-20T23:00:00Z";
            assert.equal(isRehearsalAllowed(), false);
            assert.equal(getGenuaryWindowStartIso(), "2027-01-01T00:00:00.000Z");
            assert.equal(getGenuaryRehearsalInfo().active, false);
            assert.ok(Math.abs(getGenuaryNow().getTime() - Date.now()) < 5_000);
            assert.equal(getGenuaryStorePrefix(), "genuary27:mainnet:production:");

            delete process.env.NEXT_PUBLIC_TEZOS_NETWORK;
            assert.equal(isRehearsalAllowed(), false);
            assert.equal(getGenuaryWindowStartIso(), "2027-01-01T00:00:00.000Z");
            assert.equal(getGenuaryRehearsalInfo().active, false);
        } finally {
            if (prevCtx === undefined) delete process.env.GENUARY_DEPLOY_CONTEXT;
            else process.env.GENUARY_DEPLOY_CONTEXT = prevCtx;
            if (prevRev === undefined) delete process.env.GENUARY_REVIEW_ID;
            else process.env.GENUARY_REVIEW_ID = prevRev;
            if (prevNet === undefined) delete process.env.NEXT_PUBLIC_TEZOS_NETWORK;
            else process.env.NEXT_PUBLIC_TEZOS_NETWORK = prevNet;
            if (prevStart === undefined) delete process.env.GENUARY_REHEARSAL_START;
            else process.env.GENUARY_REHEARSAL_START = prevStart;
            if (prevDate === undefined) delete process.env.GENUARY_REHEARSAL_DATE;
            else process.env.GENUARY_REHEARSAL_DATE = prevDate;
        }
    });

    await test("missing Upstash in production logs a warning without throwing and degrades Genuary reads cleanly", async () => {
        const prevCtx = process.env.GENUARY_DEPLOY_CONTEXT;
        const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
        const prevTok = process.env.UPSTASH_REDIS_REST_TOKEN;
        resetGenuaryStoreForTesting();
        try {
            process.env.GENUARY_DEPLOY_CONTEXT = "production";
            delete process.env.UPSTASH_REDIS_REST_URL;
            delete process.env.UPSTASH_REDIS_REST_TOKEN;
            assert.equal(warnIfRedisUnconfigured(), true);
            const degradedRead = await safePublicRead(
                "degraded:results",
                () => getAllDrawResults(),
                {},
            );
            assert.equal(degradedRead.degraded, true);
            assert.deepEqual(degradedRead.data, {});
        } finally {
            if (prevCtx === undefined) delete process.env.GENUARY_DEPLOY_CONTEXT;
            else process.env.GENUARY_DEPLOY_CONTEXT = prevCtx;
            if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
            else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
            if (prevTok === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
            else process.env.UPSTASH_REDIS_REST_TOKEN = prevTok;
            resetGenuaryStoreForTesting();
        }
    });

    await test("forfeit recorded after Day 7 closed leaves Day 7 2-win cap unchanged and removes it only for draws closing later", () => {
        const dir = mkdtempSync(join(tmpdir(), "genuary-forfeit-cap-"));
        try {
            mkdirSync(join(dir, "free-entries"), { recursive: true });
            mkdirSync(join(dir, "results"), { recursive: true });

            const seedBlocks: Record<number, DrawSeedBlock> = {};
            const results: FrozenDrawResult[] = [];
            const day3Forfeit = {
                day: 3,
                originalWinner: W1,
                amountTez: 31,
                category: "unclaimed" as const,
                reason: "Unclaimed after 14 days",
                forfeitedAt: "2027-01-18T12:00:00Z",
                actor: W4,
                destination: { kind: "day" as const, day: 19 },
            };

            for (let d = 1; d <= 19; d++) {
                const sb: DrawSeedBlock = {
                    level: d * 1000 + 1,
                    hash: `BLForfCap${String(d).padStart(2, "0")}11111111111111111111111111111111111111`,
                    timestamp: `2027-01-${String(d + 1).padStart(2, "0")}T00:00:05Z`,
                };
                seedBlocks[d] = sb;
                const closedAt = `2027-01-${String(d + 1).padStart(2, "0")}T01:00:00Z`;

                // W1 wins Day 3 and Day 5; enters Day 7 with W2 (should be capped out on Day 7);
                // after Day 3 is forfeited on Jan 18, W1 enters Day 19 alone (should win 62 tez).
                // Each filler day uses its own Base58 wallet so filler days do not hit the 2-win cap.
                const b58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZ";
                let freeEntries: string[] = [];
                if (d === 3 || d === 5 || d === 19) freeEntries = [W1];
                else if (d === 7) freeEntries = [W1, W2];
                else freeEntries = [`tz1Day${b58[d]}${"1".repeat(29)}`];

                const draw = computeDayDraw({
                    day: d,
                    seedBlock: sb,
                    freeEntries,
                    priorResults: results,
                    forfeits: d >= 19 ? [day3Forfeit] : [],
                    closedAt,
                });
                const stored: FrozenDrawResult = d === 3 ? { ...draw, forfeit: day3Forfeit } : draw;
                results.push(stored);

                writeFileSync(
                    join(dir, "free-entries", `day-${d}.json`),
                    JSON.stringify({ day: d, addresses: freeEntries }),
                );
                writeFileSync(join(dir, "results", `day-${d}.json`), JSON.stringify(stored));
            }

            // Day 7 closed on Jan 8, before Day 3's Jan 18 forfeit: W1 must be capped out, W2 wins.
            const day7 = results[6];
            assert.equal(day7.winner, W2);
            assert.ok(
                day7.exclusions?.some((ex) => ex.address === W1 && ex.reason === "max-wins"),
                "W1 should be capped out on Day 7",
            );

            // Day 19 closed on Jan 20, after Day 3's Jan 18 forfeit: W1 is eligible again and wins 62 tez.
            const day19 = results[18];
            assert.equal(day19.winner, W1);
            assert.equal(day19.prizeTez, 62);

            writeFileSync(
                join(dir, "chain.json"),
                JSON.stringify({ factories: [], seedBlocks, publishedEntries: [] }),
            );
            writeFileSync(join(dir, "blocklist.json"), JSON.stringify([]));
            writeFileSync(join(dir, "ineligible.json"), JSON.stringify([]));

            const out = execFileSync(
                "node",
                ["scripts/genuary-draw.mjs", "--day", "19", "--offline", dir],
                { encoding: "utf8" },
            );
            assert.ok(out.includes("Day 3: matches"), out);
            assert.ok(out.includes("Day 5: matches"), out);
            assert.ok(out.includes("Day 7: matches"), out);
            assert.ok(out.includes("Day 19: matches"), out);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    await test("dated juror exclusions keep full multi-period history and preserve both juror and console entries", async () => {
        resetGenuaryStoreForTesting();
        const dir = mkdtempSync(join(tmpdir(), "genuary-dated-juror-"));
        try {
            mkdirSync(join(dir, "free-entries"), { recursive: true });
            mkdirSync(join(dir, "results"), { recursive: true });

            // Period 1 as juror: Jan 1 12:00Z -> Jan 4 00:00Z
            await addJuror(W3, "2027-01-01T12:00:00Z");
            await removeJuror(W3, "Break", "2027-01-04T00:00:00Z");
            // Period 2 as juror: Jan 7 00:00Z -> active
            await addJuror(W3, "2027-01-07T00:00:00Z");
            // Console entry for the SAME wallet during Jan 4 12:00Z -> Jan 5 12:00Z
            await addIneligibleWallet(W3, "Staff overlap", "2027-01-04T12:00:00Z");
            await removeIneligibleWallet(W3, "Overlap ended", "2027-01-05T12:00:00Z");

            const jurorEntry = (await getJurorEntries())[W3];
            assert.equal(jurorEntry?.periods?.length, 2);

            const ineligibleJson = await getEffectiveIneligibleEntries();
            const w3Entries = ineligibleJson.filter((e) => e.address === W3);
            assert.equal(w3Entries.filter((e) => e.source === "juror").length, 2);
            assert.equal(w3Entries.filter((e) => e.source === "console").length, 1);

            // Excluded during period 1 (Jan 2), console overlap (Jan 4 18:00Z), and period 2 (Jan 8);
            // eligible during the gap (Jan 6).
            assert.equal((await getEffectiveIneligibleSet("2027-01-02T01:00:00Z")).has(W3), true);
            assert.equal((await getEffectiveIneligibleSet("2027-01-04T18:00:00Z")).has(W3), true);
            assert.equal((await getEffectiveIneligibleSet("2027-01-06T01:00:00Z")).has(W3), false);
            assert.equal((await getEffectiveIneligibleSet("2027-01-08T01:00:00Z")).has(W3), true);

            // Simulate Days 1..8 closing and verify scripts/genuary-draw.mjs reproduces every period.
            const seedBlocks: Record<number, DrawSeedBlock> = {};
            const results: FrozenDrawResult[] = [];
            for (let d = 1; d <= 8; d++) {
                const sb: DrawSeedBlock = {
                    level: d * 1000 + 1,
                    hash: `BLMultiJur${String(d).padStart(2, "0")}1111111111111111111111111111111111111`,
                    timestamp: `2027-01-${String(d + 1).padStart(2, "0")}T00:00:05Z`,
                };
                seedBlocks[d] = sb;
                const closedAt = `2027-01-${String(d + 1).padStart(2, "0")}T01:00:00Z`;
                const activeIneligible = await getEffectiveIneligibleSet(closedAt);
                const freeEntries = [W3, W2];
                const draw = computeDayDraw({
                    day: d,
                    seedBlock: sb,
                    freeEntries: d === 5 ? [W3] : freeEntries,
                    ineligibleAddresses: activeIneligible,
                    priorResults: results,
                    closedAt,
                });
                results.push(draw);
                writeFileSync(
                    join(dir, "free-entries", `day-${d}.json`),
                    JSON.stringify({ day: d, addresses: d === 5 ? [W3] : freeEntries }),
                );
                writeFileSync(join(dir, "results", `day-${d}.json`), JSON.stringify(draw));
            }

            // Day 2 (closed Jan 3): W3 excluded (juror period 1) -> W2 wins.
            assert.equal(results[1].winner, W2);
            assert.ok(
                results[1].exclusions?.some((e) => e.address === W3 && e.reason === "Ineligible"),
            );
            // Day 5 (closed Jan 6): W3 eligible (between periods) -> W3 wins.
            assert.equal(results[4].winner, W3);
            // Day 7 (closed Jan 8): W3 excluded again (juror period 2).
            assert.ok(
                results[6].exclusions?.some((e) => e.address === W3 && e.reason === "Ineligible"),
            );

            writeFileSync(
                join(dir, "chain.json"),
                JSON.stringify({ factories: [], seedBlocks, publishedEntries: [] }),
            );
            writeFileSync(join(dir, "blocklist.json"), JSON.stringify([]));
            writeFileSync(join(dir, "ineligible.json"), JSON.stringify(ineligibleJson));

            const out = execFileSync(
                "node",
                ["scripts/genuary-draw.mjs", "--day", "8", "--offline", dir],
                { encoding: "utf8" },
            );
            assert.ok(out.includes("Day 2: matches"), out);
            assert.ok(out.includes("Day 5: matches"), out);
            assert.ok(out.includes("Day 7: matches"), out);
            assert.ok(out.includes("Day 8: matches"), out);
        } finally {
            resetGenuaryStoreForTesting();
            rmSync(dir, { recursive: true, force: true });
        }
    });

    await test("scripts/genuary-draw.mjs reads canonical router addresses from contract/deployments/*.json", async () => {
        const mod = (await import("../../scripts/genuary-draw.mjs")) as {
            readDefaultRouter: (network: string) => string;
        };
        const mainnetDep = JSON.parse(
            readFileSync("contract/deployments/mainnet.json", "utf8"),
        ) as {
            router: string;
        };
        const shadownetDep = JSON.parse(
            readFileSync("contract/deployments/shadownet.json", "utf8"),
        ) as { router: string };
        assert.equal(mod.readDefaultRouter("mainnet"), mainnetDep.router);
        assert.equal(mod.readDefaultRouter("shadownet"), shadownetDep.router);
        assert.equal(mod.readDefaultRouter("mainnet"), "KT1HTY5RFTUai5K2Bh2LVySQvSid9Mx2dP4J");
        assert.equal(mod.readDefaultRouter("shadownet"), "KT1LWD8kiuyVzkSUAHKVovw6ymsjHcKykADc");
        assert.equal(mod.readDefaultRouter("unknown"), "");
    });

    await test("draw record page and store support minimal winner-only, rollover, and optional sections without seed fields", async () => {
        resetGenuaryStoreForTesting();
        try {
            const meta = await generateDrawMetadata({ params: Promise.resolve({ day: "7" }) });
            assert.equal(meta.description, "Daily draw record for Genuary 2027 Day 7 on Aleatory.");

            const legacy = {
                day: 1,
                winner: W1,
                seedBlock: SEED_BLOCK,
                digest: "abc",
                index: 0,
            } as unknown as FrozenDrawResult;
            await setDrawResultForTesting(1, legacy);
            const loaded1 = await getDrawResult(1);
            assert.deepEqual(loaded1, { day: 1, winner: W1 });
            assert.equal("seedBlock" in (loaded1 ?? {}), false);
            assert.equal("digest" in (loaded1 ?? {}), false);
            assert.equal("index" in (loaded1 ?? {}), false);

            await setDrawResultForTesting(9, {
                day: 9,
                winner: null,
            } as unknown as FrozenDrawResult);
            assert.equal(await getDrawResult(9), null);

            const minimalHtml = renderToStaticMarkup(
                await GenuaryDrawPage({ params: Promise.resolve({ day: "1" }) }),
            );
            assert.ok(minimalHtml.includes("Result"), "expected Result heading");
            assert.doesNotMatch(
                minimalHtml,
                /Seed and computation|genuary-draw\.mjs|free-entries\.json/,
            );
            assert.doesNotMatch(
                minimalHtml,
                /All entrants|Exclusions|Sorted eligible list|Matching entries|Factories/,
            );

            await setDrawResultForTesting(2, {
                day: 2,
                winner: null,
                rolledTo: { kind: "day", day: 3, amountTez: 31 },
            });
            const rolloverHtml = renderToStaticMarkup(
                await GenuaryDrawPage({ params: Promise.resolve({ day: "2" }) }),
            );
            assert.match(rolloverHtml, /No eligible entrants\. Prize rolled into Day 3\./);
            assert.doesNotMatch(
                rolloverHtml,
                /Seed and computation|genuary-draw\.mjs|free-entries\.json/,
            );
            assert.doesNotMatch(rolloverHtml, /All entrants|Exclusions|Sorted eligible list/);

            const fullRecord = computeDayDraw({
                day: 3,
                seedBlock: SEED_BLOCK,
                factories: ["KT1Factory111111111111111111111111111"],
                publishedEntries: [
                    {
                        address: G1,
                        name: "Piece One",
                        sealedAt: "2027-01-03T12:00:00Z",
                        tagsAtCutoff: ["genuary27"],
                        creators: [W1],
                    },
                ],
                freeEntries: [W2],
            });
            await setDrawResultForTesting(3, { ...fullRecord, recordedAt: "2027-01-04T02:00:00Z" });
            const fullHtml = renderToStaticMarkup(
                await GenuaryDrawPage({ params: Promise.resolve({ day: "3" }) }),
            );
            assert.match(fullHtml, /All entrants \(2\)/);
            assert.match(fullHtml, /Exclusions \(0\)/);
            assert.match(fullHtml, /Sorted eligible list \(2\)/);
            assert.match(fullHtml, /Matching entries \(1\)/);
            assert.match(fullHtml, /Factories \(1\)/);
            assert.match(fullHtml, /Recorded January 4, 2027, 02:00 UTC/);
            assert.doesNotMatch(
                fullHtml,
                /Seed and computation|genuary-draw\.mjs|free-entries\.json/,
            );

            const all = await getAllDrawResults();
            assert.deepEqual(Object.keys(all).sort(), ["1", "2", "3"]);
        } finally {
            resetGenuaryStoreForTesting();
        }
    });

    await test("scripts/genuary-draw.mjs parses CSV free entries (wallet, workUrl, receivedAt aliases, quoted fields, dedupe, invalid/missing rows)", async () => {
        const mod = (await import("../../scripts/genuary-draw.mjs")) as {
            parseFreeEntriesCsv: (text: string) => {
                entries: Array<{ address: string; workUrl: string; receivedAt: string }>;
                entryLines: number[];
                csvSummary: {
                    loaded: number;
                    skipped: number;
                    skippedLines: number[];
                    skippedDetails: Array<{ line: number; reason: string }>;
                };
            };
        };
        const dir = mkdtempSync(join(tmpdir(), "genuary-csv-"));
        try {
            const walletCsv = [
                "name,wallet,work_url,received_at,note",
                `"Alice, ""A""",${W1},https://example.com/a,2027-01-01T10:00:00Z,"first, entry"`,
                `"Dup Alice", ${W1} ,https://example.com/a2,2027-01-01T10:05:00Z,"duplicate should dedupe"`,
                `"Bob",${W2},https://example.com/b,2027-01-01T11:00:00Z,"valid second"`,
                `"Bad Row",not-a-wallet,https://example.com/bad,2027-01-01T12:00:00Z,"missing tz"`,
                `"Missing Link",${W3},   ,2027-01-01T12:30:00Z,"no link"`,
                `"Missing Time",${W4},https://example.com/d,,"no time"`,
            ].join("\n");
            const parsedWallet = mod.parseFreeEntriesCsv(walletCsv);
            assert.deepEqual(parsedWallet.entries, [
                {
                    address: W1,
                    workUrl: "https://example.com/a",
                    receivedAt: "2027-01-01T10:00:00Z",
                },
                {
                    address: W2,
                    workUrl: "https://example.com/b",
                    receivedAt: "2027-01-01T11:00:00Z",
                },
            ]);
            assert.deepEqual(parsedWallet.csvSummary, {
                loaded: 2,
                skipped: 3,
                skippedLines: [5, 6, 7],
                skippedDetails: [
                    { line: 5, reason: "invalid wallet address" },
                    { line: 6, reason: "missing workUrl" },
                    { line: 7, reason: "missing receivedAt" },
                ],
            });
            assert.deepEqual(parsedWallet.entryLines, [2, 4]);
            const validated = parseDayFreeEntries({
                entries: parsedWallet.entries,
                closedAt: "2027-01-02T00:05:00Z",
            });
            assert.equal(validated.entries.length, 2);
            assert.equal(validated.closedAt, "2027-01-02T00:05:00Z");

            // Alternate header aliases: address + work + received, workUrl + receivedAt, link + received
            const aliasWorkCsv = [
                "address,work,received",
                `${W1},https://example.com/w1,2027-01-01T08:00:00Z`,
                `${W2},https://example.com/w2,`,
            ].join("\n");
            assert.deepEqual(mod.parseFreeEntriesCsv(aliasWorkCsv), {
                entries: [
                    {
                        address: W1,
                        workUrl: "https://example.com/w1",
                        receivedAt: "2027-01-01T08:00:00Z",
                    },
                ],
                entryLines: [2],
                csvSummary: {
                    loaded: 1,
                    skipped: 1,
                    skippedLines: [3],
                    skippedDetails: [{ line: 3, reason: "missing receivedAt" }],
                },
            });

            const aliasCamelCsv = [
                "tezos_address,workUrl,receivedAt",
                `${W3},https://example.com/c1,2027-01-01T09:00:00Z`,
            ].join("\n");
            assert.deepEqual(mod.parseFreeEntriesCsv(aliasCamelCsv).entries, [
                {
                    address: W3,
                    workUrl: "https://example.com/c1",
                    receivedAt: "2027-01-01T09:00:00Z",
                },
            ]);

            const fallbackCsv = [
                "sender,handle,link,received",
                `alice@example.com,${W3},https://example.com/1,2027-01-01T14:00:00Z`,
                `bob@example.com,invalid-addr,https://example.com/2,2027-01-01T15:00:00Z`,
                `carol@example.com,${W4},https://example.com/3,2027-01-01T16:00:00Z`,
            ].join("\n");
            const parsedFallback = mod.parseFreeEntriesCsv(fallbackCsv);
            assert.deepEqual(parsedFallback.entries, [
                {
                    address: W3,
                    workUrl: "https://example.com/1",
                    receivedAt: "2027-01-01T14:00:00Z",
                },
                {
                    address: W4,
                    workUrl: "https://example.com/3",
                    receivedAt: "2027-01-01T16:00:00Z",
                },
            ]);
            assert.deepEqual(parsedFallback.csvSummary, {
                loaded: 2,
                skipped: 1,
                skippedLines: [3],
                skippedDetails: [{ line: 3, reason: "invalid wallet address" }],
            });

            // Fallback rows without workUrl/receivedAt headers report missing fields by line.
            const missingColsCsv = [
                "sender,handle",
                `alice@example.com,${W3}`,
                `bob@example.com,${W4}`,
            ].join("\n");
            assert.deepEqual(mod.parseFreeEntriesCsv(missingColsCsv), {
                entries: [],
                entryLines: [],
                csvSummary: {
                    loaded: 0,
                    skipped: 2,
                    skippedLines: [2, 3],
                    skippedDetails: [
                        {
                            line: 2,
                            reason: "missing work link column (expected workUrl, work_url, work, or link); missing received time column (expected receivedAt, received_at, or received)",
                        },
                        {
                            line: 3,
                            reason: "missing work link column (expected workUrl, work_url, work, or link); missing received time column (expected receivedAt, received_at, or received)",
                        },
                    ],
                },
            });

            const fixturePath = join(dir, "fixture.json");
            const csvPath = join(dir, "free-entries.csv");
            writeFileSync(
                fixturePath,
                JSON.stringify({
                    seedBlock: SEED_BLOCK,
                    factories: [],
                    publishedEntries: [],
                    freeEntries: [],
                }),
                "utf8",
            );
            writeFileSync(csvPath, walletCsv, "utf8");

            const humanOut = execFileSync(
                "node",
                [
                    "scripts/genuary-draw.mjs",
                    "--day",
                    "1",
                    "--fixture",
                    fixturePath,
                    "--free-entries",
                    csvPath,
                ],
                { encoding: "utf8" },
            );
            assert.match(humanOut, /Free CSV:\s+2 loaded, 3 skipped \(lines 5, 6, 7\)/);
            assert.match(humanOut, /Entrants:\s+2/);
            assert.doesNotMatch(humanOut, /Seed block:|Seed hash:|Digest:|Index:/);

            const jsonOut = execFileSync(
                "node",
                [
                    "scripts/genuary-draw.mjs",
                    "--day",
                    "1",
                    "--fixture",
                    fixturePath,
                    "--free-entries",
                    csvPath,
                    "--json",
                ],
                { encoding: "utf8" },
            );
            const parsedJson = JSON.parse(jsonOut) as {
                result: FrozenDrawResult;
                csvFreeEntries: { loaded: number; skipped: number; skippedLines: number[] };
            };
            assert.deepEqual(parsedJson.csvFreeEntries, {
                loaded: 2,
                skipped: 3,
                skippedLines: [5, 6, 7],
                skippedDetails: [
                    { line: 5, reason: "invalid wallet address" },
                    { line: 6, reason: "missing workUrl" },
                    { line: 7, reason: "missing receivedAt" },
                ],
            });
            assert.equal(parsedJson.result.entrants?.length, 2);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    await test("scripts/genuary-draw.mjs --write records free entries, result, and audit log; dry run writes nothing; overwrite, mismatch, and verify work", async () => {
        const mod = (await import("../../scripts/genuary-draw.mjs")) as {
            runDraw: (
                argv: string[],
                runtime?: {
                    fetch?: typeof fetch;
                    env?: Record<string, string | undefined>;
                    now?: () => Date;
                    stdout?: (line: string) => void;
                    stderr?: (line: string) => void;
                },
            ) => Promise<{
                exitCode: number;
                result?: FrozenDrawResult;
                freeEntries?: { entries: unknown[]; closedAt?: string };
                audit?: Record<string, unknown>;
                revalidate?: { attempted: boolean; ok: boolean; status: number | null };
            }>;
        };

        const dir = mkdtempSync(join(tmpdir(), "genuary-write-"));
        try {
            const factory = "KT1FactoryWriteTest111111111111111111";
            const router = "KT1RouterWriteTest1111111111111111111";
            const siteUrl = "https://aleatory.test";
            const redisUrl = "https://upstash.test";
            const redisToken = "test-redis-token";
            const revalidateToken = "test-revalidate-token";
            const scope = genuaryStoreScope({ network: "mainnet", deployContext: "production" });
            const keys = createGenuaryStoreKeys(() => genuaryStorePrefixFor(scope));

            const csvPath = join(dir, "day-02.csv");
            writeFileSync(
                csvPath,
                [
                    "wallet,workUrl,receivedAt",
                    `${W2},https://example.com/free-1,2027-01-02T10:00:00Z`,
                    `${W4},https://example.com/free-2,2027-01-02T11:00:00Z`,
                ].join("\n"),
                "utf8",
            );

            const csvOnePath = join(dir, "day-02-one.csv");
            writeFileSync(
                csvOnePath,
                [
                    "wallet,workUrl,receivedAt",
                    `${W3},https://example.com/free-3,2027-01-02T12:00:00Z`,
                ].join("\n"),
                "utf8",
            );

            const hexContent = Buffer.from(
                JSON.stringify({ name: "Day Two Sketch", tags: ["genuary27"] }),
                "utf8",
            ).toString("hex");

            const hashes = new Map<string, Map<string, string>>();
            const lists = new Map<string, string[]>();
            let redisCommands: string[][] = [];
            let revalidateCalls: Array<{
                url: string;
                auth: string | null;
                body: unknown;
            }> = [];
            let tamperReadBack: "none" | "result" | "free" = "none";

            const blocklistHistory = [
                {
                    address: G2,
                    reason: "Spam",
                    addedAt: "2027-01-03T01:30:00Z",
                    source: "console",
                },
            ];
            const ineligibleHistory = [
                {
                    address: W4,
                    reason: "Staff",
                    addedAt: "2027-01-03T01:30:00Z",
                    source: "console",
                },
            ];

            const jsonResp = (data: unknown, status = 200) =>
                new Response(JSON.stringify(data), {
                    status,
                    headers: { "Content-Type": "application/json" },
                });

            let failRecord = false;
            let recordCalls: string[][] = [];
            let beforeRecord: (() => void) | null = null;
            let fetchedUrls: string[] = [];

            const mockFetch: typeof fetch = async (input, init) => {
                const url = typeof input === "string" ? input : input.toString();
                fetchedUrls.push(url);

                // Upstash REST endpoint
                if (url === redisUrl) {
                    const cmd = JSON.parse(String(init?.body ?? "[]")) as string[];
                    assert.equal(
                        new Headers(init?.headers).get("Authorization"),
                        `Bearer ${redisToken}`,
                    );
                    redisCommands.push(cmd);
                    const [op, key, field] = cmd;
                    if (op === "HGETALL") {
                        const map = hashes.get(key);
                        const flat: string[] = [];
                        if (map) {
                            for (const [f, v] of map.entries()) {
                                flat.push(f, v);
                            }
                        }
                        return jsonResp({ result: flat });
                    }
                    if (op === "HGET") {
                        const raw = hashes.get(key)?.get(field) ?? null;
                        if (raw && tamperReadBack === "result" && key === keys.results) {
                            const parsed = JSON.parse(raw) as Record<string, unknown>;
                            const wrongWinner = parsed.winner === W1 ? W2 : W1;
                            return jsonResp({
                                result: JSON.stringify({ ...parsed, winner: wrongWinner }),
                            });
                        }
                        if (raw && tamperReadBack === "free" && key === keys.freeEntries) {
                            const parsed = JSON.parse(raw) as {
                                entries: unknown[];
                                closedAt: string;
                            };
                            return jsonResp({
                                result: JSON.stringify({
                                    ...parsed,
                                    entries: parsed.entries.slice(0, 1),
                                }),
                            });
                        }
                        return jsonResp({ result: raw });
                    }
                    if (op === "EVAL") {
                        const [, , , freeKey, resultKey, day, ...values] = cmd;
                        const [freeBefore, resultBefore, free, result] = values;
                        recordCalls.push(cmd);
                        if (failRecord) {
                            return jsonResp({ error: "Simulated transaction failure" }, 500);
                        }
                        beforeRecord?.();
                        const freeMap = hashes.get(freeKey) ?? new Map<string, string>();
                        const resultMap = hashes.get(resultKey) ?? new Map<string, string>();
                        if (
                            (freeMap.get(day) ?? "") !== freeBefore ||
                            (resultMap.get(day) ?? "") !== resultBefore
                        ) {
                            return jsonResp({ result: 0 });
                        }
                        hashes.set(freeKey, freeMap.set(day, free));
                        hashes.set(resultKey, resultMap.set(day, result));
                        return jsonResp({ result: 1 });
                    }
                    if (op === "LPUSH") {
                        const list = lists.get(key) ?? [];
                        list.unshift(field);
                        lists.set(key, list);
                        return jsonResp({ result: list.length });
                    }
                    return jsonResp({ error: `Unexpected Redis command: ${op}` }, 400);
                }

                // Site revalidate endpoint
                if (url === `${siteUrl}/api/revalidate`) {
                    revalidateCalls.push({
                        url,
                        auth: new Headers(init?.headers).get("Authorization"),
                        body: JSON.parse(String(init?.body ?? "{}")),
                    });
                    return jsonResp({ ok: true });
                }

                // Site public Genuary JSON endpoints backed by the mock Upstash store
                if (url === `${siteUrl}/genuary/blocklist.json`) return jsonResp(blocklistHistory);
                if (url === `${siteUrl}/genuary/ineligible.json`)
                    return jsonResp(ineligibleHistory);
                const resultMatch = url.match(/\/genuary\/draw\/(\d+)\/result\.json$/);
                if (resultMatch) {
                    const raw = hashes.get(keys.results)?.get(resultMatch[1]);
                    return raw ? jsonResp(JSON.parse(raw)) : jsonResp({ error: "Not found" }, 404);
                }
                const freeMatch = url.match(/\/genuary\/draw\/(\d+)\/free-entries\.json$/);
                if (freeMatch) {
                    const raw = hashes.get(keys.freeEntries)?.get(freeMatch[1]);
                    if (!raw) return jsonResp({ error: "Not found" }, 404);
                    const parsed = JSON.parse(raw) as {
                        entries: Array<{ address: string }>;
                        closedAt?: string;
                    };
                    return jsonResp({
                        day: Number(freeMatch[1]),
                        closedAt: parsed.closedAt,
                        addresses: [...new Set(parsed.entries.map((e) => e.address))].sort(),
                    });
                }

                // TzKT API mocks
                if (url.includes("/v1/blocks?")) {
                    if (url.includes("2027-01-02")) {
                        return jsonResp([
                            {
                                level: 1001,
                                hash: "BLDayOneSeedHash111111111111111111111111111111111111",
                                timestamp: "2027-01-02T00:00:05Z",
                            },
                        ]);
                    }
                    return jsonResp([
                        {
                            level: 2001,
                            hash: "BLDayTwoSeedHash222222222222222222222222222222222222",
                            timestamp: "2027-01-03T00:00:05Z",
                        },
                    ]);
                }
                if (url.endsWith(`/v1/contracts/${router}/storage`)) {
                    return jsonResp({ factories: [factory] });
                }
                if (url.endsWith("/v1/head")) return jsonResp({ level: 3000 });
                const sealed = [
                    { address: G1, artist: W1, alias: "Day Two Sketch", hour: "03" },
                    { address: G2, artist: W3, alias: "Day Two Blocked", hour: "04" },
                ];
                if (url.includes(`/v1/contracts?creator=${factory}`)) {
                    return jsonResp(
                        sealed.map(({ address, artist, alias, hour }) => ({
                            address,
                            alias,
                            firstActivityTime: `2027-01-02T${hour}:00:00Z`,
                            lastActivityTime: `2027-01-02T${hour}:05:00Z`,
                            lastActivity: 1500,
                            sealed: true,
                            confirmed: [artist],
                            administrator: artist,
                        })),
                    );
                }
                if (url.includes(`target.in=${G1},${G2}&entrypoint=seal_code`)) {
                    return jsonResp(
                        sealed.map(({ address, hour }) => ({
                            target: { address },
                            timestamp: `2027-01-02T${hour}:05:00Z`,
                        })),
                    );
                }
                if (url.includes(`target.in=${G1},${G2}&entrypoint=append_code`)) {
                    return jsonResp([]);
                }
                if (url.includes(`/v1/bigmaps/updates?contract.in=${G1},${G2}&path=metadata`)) {
                    return jsonResp(
                        sealed.map(({ address }) => ({
                            level: 1500,
                            path: "metadata",
                            contract: { address },
                            content: { key: "content", value: hexContent },
                        })),
                    );
                }

                throw new Error(`Unexpected fetch URL: ${url}`);
            };

            const env = {
                UPSTASH_REDIS_REST_URL: redisUrl,
                UPSTASH_REDIS_REST_TOKEN: redisToken,
                ALEATORY_SITE_URL: siteUrl,
                REVALIDATE_TOKEN: revalidateToken,
                NEXT_PUBLIC_ROUTER_ADDRESS: router,
            };

            const capture = () => {
                const out: string[] = [];
                const err: string[] = [];
                return {
                    out,
                    err,
                    stdout: (line: string) => out.push(line),
                    stderr: (line: string) => err.push(line),
                };
            };

            // 1. Dry run: writes nothing and prints keys, free entries, closedAt placeholder, and existing state.
            const dryIo = capture();
            const dryRun = await mod.runDraw(
                [
                    "--day",
                    "2",
                    "--network",
                    "mainnet",
                    "--site",
                    siteUrl,
                    "--free-entries",
                    csvPath,
                ],
                {
                    fetch: mockFetch,
                    env,
                    now: () => new Date("2027-01-03T02:00:00.000Z"),
                    stdout: dryIo.stdout,
                    stderr: dryIo.stderr,
                },
            );
            assert.equal(dryRun.exitCode, 0, dryIo.err.join("\n"));
            assert.ok(
                redisCommands.every((c) => c[0] === "HGET"),
                `dry run sent write command: ${JSON.stringify(redisCommands)}`,
            );
            assert.equal(recordCalls.length, 0);
            assert.equal(revalidateCalls.length, 0);
            const dryText = dryIo.out.join("\n");
            assert.ok(dryText.includes(keys.freeEntries), dryText);
            assert.ok(dryText.includes(keys.results), dryText);
            assert.ok(dryText.includes("closedAt: set at write time"), dryText);
            const dryLines = dryText.split("\n");
            assert.ok(
                dryLines.includes(`  - ${W2} | https://example.com/free-1 | 2027-01-02T10:00:00Z`),
                dryText,
            );
            assert.ok(dryText.includes("Existing result:          (none)"), dryText);

            const dryJsonIo = capture();
            const dryJsonRun = await mod.runDraw(
                [
                    "--day",
                    "2",
                    "--network",
                    "mainnet",
                    "--site",
                    siteUrl,
                    "--free-entries",
                    csvPath,
                    "--json",
                ],
                {
                    fetch: mockFetch,
                    env,
                    now: () => new Date("2027-01-03T02:00:00.000Z"),
                    stdout: dryJsonIo.stdout,
                    stderr: dryJsonIo.stderr,
                },
            );
            assert.equal(dryJsonRun.exitCode, 0);
            const dryJsonPayload = JSON.parse(dryJsonIo.out.join("\n")) as {
                store: { wouldWrite: { freeEntries: { closedAt: string } } };
            };
            assert.equal(dryJsonPayload.store.wouldWrite.freeEntries.closedAt, "set at write time");

            // 1b. --write refuses when a stored prior day (Day 1) is missing, naming Day 1 with zero writes.
            redisCommands = [];
            recordCalls = [];
            revalidateCalls = [];
            const missingPriorIo = capture();
            const missingPriorRes = await mod.runDraw(
                [
                    "--day",
                    "2",
                    "--network",
                    "mainnet",
                    "--site",
                    siteUrl,
                    "--free-entries",
                    csvPath,
                    "--write",
                ],
                {
                    fetch: mockFetch,
                    env,
                    now: () => new Date("2027-01-03T02:00:00.000Z"),
                    stdout: missingPriorIo.stdout,
                    stderr: missingPriorIo.stderr,
                },
            );
            assert.equal(missingPriorRes.exitCode, 1);
            assert.match(missingPriorIo.err.join("\n"), /missing stored result for Day 1/);
            assert.equal(recordCalls.length, 0);
            assert.equal(revalidateCalls.length, 0);

            // Seed Day 1 in keys.results with a winner different from a redraw, plus a forfeit routing 31 tez to Day 2.
            const day1WriteIo = capture();
            const day1WriteRes = await mod.runDraw(
                ["--day", "1", "--network", "mainnet", "--site", siteUrl, "--write"],
                {
                    fetch: mockFetch,
                    env,
                    now: () => new Date("2027-01-02T01:00:00.000Z"),
                    stdout: day1WriteIo.stdout,
                    stderr: day1WriteIo.stderr,
                },
            );
            assert.equal(day1WriteRes.exitCode, 0, day1WriteIo.err.join("\n"));

            const savedDay1Raw = hashes.get(keys.results)!.get("1")!;
            const savedDay1 = JSON.parse(savedDay1Raw) as Record<string, unknown>;
            hashes
                .get(keys.results)!
                .set(
                    "1",
                    JSON.stringify({ ...savedDay1, winner: W4, rolledTo: null, prizeTez: 31 }),
                );
            const forfeitMap = new Map<string, string>();
            forfeitMap.set(
                "1",
                JSON.stringify({
                    day: 1,
                    originalWinner: W4,
                    amountTez: 31,
                    category: "unclaimed",
                    reason: "Unclaimed after 14 days",
                    forfeitedAt: "2027-01-03T01:00:00.000Z",
                    destination: { kind: "day", day: 2 },
                }),
            );
            hashes.set(keys.forfeits, forfeitMap);

            // 1c. --write reads stored Day 1 from keys.results and forfeits from keys.forfeits
            //     without redrawing Day 1 or fetching Day 1 cutoff/result.
            redisCommands = [];
            recordCalls = [];
            fetchedUrls = [];
            const storedPriorIo = capture();
            const storedPriorRes = await mod.runDraw(
                [
                    "--day",
                    "2",
                    "--network",
                    "mainnet",
                    "--site",
                    siteUrl,
                    "--free-entries",
                    csvPath,
                    "--write",
                ],
                {
                    fetch: mockFetch,
                    env,
                    now: () => new Date("2027-01-03T02:00:00.000Z"),
                    stdout: storedPriorIo.stdout,
                    stderr: storedPriorIo.stderr,
                },
            );
            assert.equal(storedPriorRes.exitCode, 0, storedPriorIo.err.join("\n"));
            assert.equal(storedPriorRes.result?.rolloverInTez, 31);
            assert.equal(storedPriorRes.result?.prizeTez, 62);
            assert.ok(
                !fetchedUrls.some((u) => u.includes("/genuary/draw/1/result.json")),
                "must not fetch Day 1 result.json in --write mode",
            );
            assert.ok(
                !fetchedUrls.some((u) => u.includes("/v1/blocks?") && u.includes("2027-01-02")),
                "must not fetch Day 1 cutoff block in --write mode",
            );
            assert.ok(
                redisCommands.some((c) => c[0] === "HGETALL" && c[1] === keys.results),
                "must read keys.results via HGETALL",
            );
            assert.ok(
                redisCommands.some((c) => c[0] === "HGETALL" && c[1] === keys.forfeits),
                "must read keys.forfeits via HGETALL",
            );

            // Reset Day 1, Day 2, forfeits, and audit so subsequent tests start cleanly.
            hashes.get(keys.results)!.set("1", savedDay1Raw);
            hashes.get(keys.results)!.delete("2");
            hashes.get(keys.freeEntries)!.delete("2");
            hashes.delete(keys.forfeits);
            lists.delete(keys.audit);

            // 1d. Skipped CSV rows (bad wallet, missing workUrl, missing receivedAt, unknown header):
            //     dry run lists lines and reasons; --write refuses with zero Redis calls.
            const badCsvPath = join(dir, "day-02-bad.csv");
            writeFileSync(
                badCsvPath,
                [
                    "wallet,workUrl,receivedAt",
                    `${W2},https://example.com/ok,2027-01-02T10:00:00Z`,
                    `not-a-wallet,https://example.com/bad,2027-01-02T11:00:00Z`,
                    `${W3},,2027-01-02T12:00:00Z`,
                    `${W4},https://example.com/no-time,`,
                ].join("\n"),
                "utf8",
            );
            const badHeaderCsvPath = join(dir, "day-02-bad-header.csv");
            writeFileSync(
                badHeaderCsvPath,
                [
                    "wallet,submission_url,receivedAt",
                    `${W2},https://example.com/ok,2027-01-02T10:00:00Z`,
                ].join("\n"),
                "utf8",
            );
            for (const path of [badCsvPath, badHeaderCsvPath]) {
                redisCommands = [];
                recordCalls = [];
                revalidateCalls = [];
                const badDryIo = capture();
                await mod.runDraw(
                    [
                        "--day",
                        "2",
                        "--network",
                        "mainnet",
                        "--site",
                        siteUrl,
                        "--free-entries",
                        path,
                    ],
                    {
                        fetch: mockFetch,
                        env,
                        now: () => new Date("2027-01-03T02:00:00.000Z"),
                        stdout: badDryIo.stdout,
                        stderr: badDryIo.stderr,
                    },
                );
                assert.match(badDryIo.out.join("\n"), /Skipped CSV rows \(/);
                assert.equal(recordCalls.length, 0);

                redisCommands = [];
                recordCalls = [];
                const badWriteIo = capture();
                const badWriteRes = await mod.runDraw(
                    [
                        "--day",
                        "2",
                        "--network",
                        "mainnet",
                        "--site",
                        siteUrl,
                        "--free-entries",
                        path,
                        "--write",
                    ],
                    {
                        fetch: mockFetch,
                        env,
                        now: () => new Date("2027-01-03T02:00:00.000Z"),
                        stdout: badWriteIo.stdout,
                        stderr: badWriteIo.stderr,
                    },
                );
                assert.equal(badWriteRes.exitCode, 1);
                assert.match(badWriteIo.err.join("\n"), /skipped row\(s\)/);
                assert.match(badWriteIo.err.join("\n"), /line \d+:/);
                assert.equal(redisCommands.length, 0);
                assert.equal(recordCalls.length, 0);
            }

            // 1e. Unparseable / non-UTC and late receivedAt timestamps:
            //     dry run flags them; --write refuses with zero Redis calls.
            const badTimeCsvPath = join(dir, "day-02-bad-time.csv");
            writeFileSync(
                badTimeCsvPath,
                [
                    "wallet,workUrl,receivedAt",
                    `${W2},https://example.com/t1,not-a-date`,
                    `${W4},https://example.com/t2,2027-01-02T10:00:00`,
                ].join("\n"),
                "utf8",
            );
            const lateCsvPath = join(dir, "day-02-late.csv");
            writeFileSync(
                lateCsvPath,
                [
                    "wallet,workUrl,receivedAt",
                    `${W2},https://example.com/l1,2027-01-03T00:00:00Z`,
                    `${W4},https://example.com/l2,2027-01-03T00:05:00Z`,
                ].join("\n"),
                "utf8",
            );
            for (const [path, pattern] of [
                [badTimeCsvPath, /invalid or non-UTC receivedAt/],
                [lateCsvPath, /at or after Day 2 cutoff/],
            ] as const) {
                const timeDryIo = capture();
                await mod.runDraw(
                    [
                        "--day",
                        "2",
                        "--network",
                        "mainnet",
                        "--site",
                        siteUrl,
                        "--free-entries",
                        path,
                    ],
                    {
                        fetch: mockFetch,
                        env,
                        now: () => new Date("2027-01-03T02:00:00.000Z"),
                        stdout: timeDryIo.stdout,
                        stderr: timeDryIo.stderr,
                    },
                );
                assert.match(timeDryIo.out.join("\n"), /Invalid or late receivedAt \(2\)/);
                assert.match(timeDryIo.out.join("\n"), pattern);

                redisCommands = [];
                recordCalls = [];
                const timeWriteIo = capture();
                const timeWriteRes = await mod.runDraw(
                    [
                        "--day",
                        "2",
                        "--network",
                        "mainnet",
                        "--site",
                        siteUrl,
                        "--free-entries",
                        path,
                        "--write",
                    ],
                    {
                        fetch: mockFetch,
                        env,
                        now: () => new Date("2027-01-03T02:00:00.000Z"),
                        stdout: timeWriteIo.stdout,
                        stderr: timeWriteIo.stderr,
                    },
                );
                assert.equal(timeWriteRes.exitCode, 1);
                assert.match(timeWriteIo.err.join("\n"), /line 2:/);
                assert.match(timeWriteIo.err.join("\n"), /line 3:/);
                assert.match(timeWriteIo.err.join("\n"), pattern);
                assert.equal(redisCommands.length, 0);
                assert.equal(recordCalls.length, 0);
            }

            // 1f. A failed transaction leaves neither record nor audit entry stored.
            failRecord = true;
            redisCommands = [];
            recordCalls = [];
            revalidateCalls = [];
            const auditBeforeTxFail = lists.get(keys.audit)?.length ?? 0;
            const txFailIo = capture();
            const txFailRes = await mod.runDraw(
                [
                    "--day",
                    "2",
                    "--network",
                    "mainnet",
                    "--site",
                    siteUrl,
                    "--free-entries",
                    csvPath,
                    "--write",
                ],
                {
                    fetch: mockFetch,
                    env,
                    now: () => new Date("2027-01-03T02:00:00.000Z"),
                    stdout: txFailIo.stdout,
                    stderr: txFailIo.stderr,
                },
            );
            assert.equal(txFailRes.exitCode, 1);
            assert.match(txFailIo.err.join("\n"), /Transaction failed; nothing was stored/);
            assert.equal(hashes.get(keys.results)?.get("2"), undefined);
            assert.equal(hashes.get(keys.freeEntries)?.get("2"), undefined);
            assert.equal(lists.get(keys.audit)?.length ?? 0, auditBeforeTxFail);
            assert.equal(revalidateCalls.length, 0);
            failRecord = false;

            // 2. --write: applies closedAt (2027-01-03T02:00:00.000Z > 01:30:00Z so G2 & W4 excluded),
            //    stores valid free entries + result (with --note) in one step + audit log, revalidates site.
            redisCommands = [];
            recordCalls = [];
            revalidateCalls = [];
            const writeIo = capture();
            const writeAt = new Date("2027-01-03T02:00:00.000Z");
            const writeRes = await mod.runDraw(
                [
                    "--day",
                    "2",
                    "--network",
                    "mainnet",
                    "--site",
                    siteUrl,
                    "--free-entries",
                    csvPath,
                    "--write",
                    "--note",
                    "Rehearsal test draw",
                    "--json",
                ],
                {
                    fetch: mockFetch,
                    env,
                    now: () => writeAt,
                    stdout: writeIo.stdout,
                    stderr: writeIo.stderr,
                },
            );
            assert.equal(writeRes.exitCode, 0, writeIo.err.join("\n"));
            assert.equal(recordCalls.length, 1);
            assert.deepEqual(recordCalls[0].slice(2, 6), [
                "2",
                keys.freeEntries,
                keys.results,
                "2",
            ]);
            assert.ok(redisCommands.some((c) => c[0] === "LPUSH" && c[1] === keys.audit));
            assert.equal(revalidateCalls.length, 1);
            assert.equal(revalidateCalls[0].auth, `Bearer ${revalidateToken}`);
            assert.deepEqual(revalidateCalls[0].body, { tags: ["genuary"] });

            const readFree = () =>
                parseDayFreeEntries(JSON.parse(hashes.get(keys.freeEntries)!.get("2")!));
            const storedWallets = () => readFree().entries.map((e) => e.address);
            const storedFree = readFree();
            const storedResult = parseDrawResult(JSON.parse(hashes.get(keys.results)!.get("2")!));
            assert.ok(storedResult, "stored result passes parseDrawResult");
            assert.equal(storedFree.entries.length, 2);
            assert.equal(storedFree.closedAt, "2027-01-03T02:00:00.000Z");
            assert.equal(storedResult.closedAt, "2027-01-03T02:00:00.000Z");
            assert.equal(storedResult.note, "Rehearsal test draw");
            assert.ok(
                storedResult.exclusions?.some(
                    (e) => e.address === G2 && e.reason === "Blocklisted",
                ),
            );
            assert.ok(
                storedResult.exclusions?.some((e) => e.address === W4 && e.reason === "Ineligible"),
            );
            assert.equal(storedResult.freeEntriesHash, computeFreeEntriesHash([W2, W4]));

            const writeJson = JSON.parse(writeIo.out.join("\n")) as {
                mode: string;
                stored: {
                    freeEntries: typeof storedFree;
                    result: FrozenDrawResult;
                    audit: Record<string, unknown>;
                };
            };
            assert.equal(writeJson.mode, "write");
            assert.deepEqual(writeJson.stored.freeEntries, storedFree);
            assert.equal(writeJson.stored.result.note, "Rehearsal test draw");
            assert.equal(writeJson.stored.audit.actor, "draw-script");
            assert.equal(writeJson.stored.audit.action, "draw.record");
            assert.equal(writeJson.stored.audit.target, "day-2");
            assert.equal(writeJson.stored.audit.before, null);

            // 3. Existing result without --overwrite fails cleanly and leaves free entries + audit unchanged.
            const firstWinner = storedResult.winner;
            const auditCountBefore = lists.get(keys.audit)?.length ?? 0;
            const freeBefore = hashes.get(keys.freeEntries)?.get("2");
            redisCommands = [];
            recordCalls = [];
            revalidateCalls = [];
            const conflictIo = capture();
            const conflictRes = await mod.runDraw(
                [
                    "--day",
                    "2",
                    "--network",
                    "mainnet",
                    "--site",
                    siteUrl,
                    "--free-entries",
                    csvOnePath,
                    "--write",
                ],
                {
                    fetch: mockFetch,
                    env,
                    now: () => new Date("2027-01-03T03:00:00.000Z"),
                    stdout: conflictIo.stdout,
                    stderr: conflictIo.stderr,
                },
            );
            assert.equal(conflictRes.exitCode, 1);
            assert.match(conflictIo.err.join("\n"), /--overwrite/);
            assert.equal(recordCalls.length, 0);
            assert.equal(hashes.get(keys.freeEntries)?.get("2"), freeBefore);
            assert.equal(lists.get(keys.audit)?.length ?? 0, auditCountBefore);
            assert.equal(revalidateCalls.length, 0);

            // 4. --overwrite replaces the result and keeps the stored free entries, prints old winner next to new winner, and records `before` in audit.
            redisCommands = [];
            recordCalls = [];
            revalidateCalls = [];
            const overwriteIo = capture();
            const overwriteRes = await mod.runDraw(
                [
                    "--day",
                    "2",
                    "--network",
                    "mainnet",
                    "--site",
                    siteUrl,
                    "--free-entries",
                    csvOnePath,
                    "--write",
                    "--overwrite",
                ],
                {
                    fetch: mockFetch,
                    env,
                    now: () => new Date("2027-01-03T03:00:00.000Z"),
                    stdout: overwriteIo.stdout,
                    stderr: overwriteIo.stderr,
                },
            );
            assert.equal(overwriteRes.exitCode, 0, overwriteIo.err.join("\n"));
            assert.equal(recordCalls.length, 1);
            const overwriteText = overwriteIo.out.join("\n");
            assert.ok(
                overwriteText.includes(`${firstWinner} -> ${overwriteRes.result?.winner}`),
                overwriteText,
            );
            assert.equal(lists.get(keys.audit)?.length, auditCountBefore + 1);
            assert.deepEqual(storedWallets(), [W2, W4, W3]);
            const latestAudit = JSON.parse(lists.get(keys.audit)![0]) as {
                before: { result: FrozenDrawResult } | null;
            };
            assert.equal(latestAudit.before?.result.winner, firstWinner);

            // 4b. With no --free-entries, a write draws from what the console stored and keeps it.
            const inDecember = {
                address: W2,
                workUrl: "https://example.com/early",
                receivedAt: "2026-12-27T15:30:00.000Z",
            };
            const seedFree = (...entries: (typeof inDecember)[]) => {
                hashes.get(keys.results)!.delete("2");
                hashes.get(keys.freeEntries)!.set("2", JSON.stringify({ entries }));
            };
            const drawStored = async (...flags: string[]) => {
                const io = capture();
                const res = await mod.runDraw(
                    ["--day", "2", "--network", "mainnet", "--site", siteUrl, ...flags],
                    {
                        fetch: mockFetch,
                        env,
                        now: () => new Date("2027-01-03T03:30:00.000Z"),
                        stdout: io.stdout,
                        stderr: io.stderr,
                    },
                );
                return { ...res, text: [...io.out, ...io.err].join("\n") };
            };
            seedFree(inDecember);
            const storedDry = await drawStored();
            assert.match(storedDry.text, /https:\/\/example\.com\/early/);
            assert.ok(storedDry.result?.entrants?.some((e) => e.address === W2));
            const storedWrite = await drawStored("--write");
            assert.equal(storedWrite.exitCode, 0, storedWrite.text);
            assert.deepEqual(storedWrite.freeEntries?.entries, [inDecember]);
            assert.ok(storedWrite.result?.entrants?.some((e) => e.address === W2));
            assert.equal(storedWrite.result?.winner, storedDry.result?.winner);

            // 4c. A CSV adds to them, and a wallet in both keeps its stored entry.
            seedFree(inDecember);
            const both = await drawStored("--free-entries", csvPath, "--write");
            assert.equal(both.exitCode, 0, both.text);
            assert.deepEqual(storedWallets(), [W2, W4]);
            assert.deepEqual(both.freeEntries?.entries[0], inDecember);

            // 4d. An entry added while the draw runs stops the write, and stays.
            seedFree(inDecember);
            beforeRecord = () => {
                const added = { ...inDecember, address: W3 };
                hashes
                    .get(keys.freeEntries)!
                    .set("2", JSON.stringify({ entries: [inDecember, added] }));
            };
            const raced = await drawStored("--write");
            beforeRecord = null;
            assert.equal(raced.exitCode, 1);
            assert.match(raced.text, /changed while this draw ran, so nothing was stored/);
            assert.deepEqual(storedWallets(), [W2, W3]);
            assert.equal(hashes.get(keys.results)!.get("2"), undefined);

            // 4e. A stored entry past the cutoff is named, and nothing is drawn.
            seedFree({ ...inDecember, receivedAt: "2027-01-03T00:00:00.000Z" });
            const late = await drawStored("--write");
            assert.equal(late.exitCode, 1);
            assert.match(late.text, new RegExp(`stored ${W2}: received at or after Day 2 cutoff`));

            seedFree(inDecember);
            assert.equal((await drawStored("--write")).exitCode, 0);

            // 5. Verification run over the written day matches, including freeEntriesHash.
            redisCommands = [];
            const verifyIo = capture();
            const verifyRes = await mod.runDraw(
                ["--day", "2", "--network", "mainnet", "--site", siteUrl],
                {
                    fetch: mockFetch,
                    env: { ...env, UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "" },
                    stdout: verifyIo.stdout,
                    stderr: verifyIo.stderr,
                },
            );
            assert.equal(verifyRes.exitCode, 0, verifyIo.out.join("\n") + verifyIo.err.join("\n"));
            assert.match(verifyIo.out.join("\n"), /Day 2: matches/);
            assert.doesNotMatch(verifyIo.out.join("\n"), /free-entry list differs/);

            // 6. Read-back mismatch exits non-zero for both result and free entries.
            for (const mode of ["result", "free"] as const) {
                tamperReadBack = "none";
                beforeRecord = () => {
                    tamperReadBack = mode;
                };
                revalidateCalls = [];
                const mismatchIo = capture();
                const mismatchRes = await mod.runDraw(
                    [
                        "--day",
                        "2",
                        "--network",
                        "mainnet",
                        "--site",
                        siteUrl,
                        "--free-entries",
                        csvPath,
                        "--write",
                        "--overwrite",
                    ],
                    {
                        fetch: mockFetch,
                        env,
                        now: () => new Date("2027-01-03T04:00:00.000Z"),
                        stdout: mismatchIo.stdout,
                        stderr: mismatchIo.stderr,
                    },
                );
                assert.equal(mismatchRes.exitCode, 1, `expected mismatch exit 1 for ${mode}`);
                assert.match(mismatchIo.err.join("\n"), /Read-back mismatch/);
                assert.equal(revalidateCalls.length, 0);
            }
            tamperReadBack = "none";
            beforeRecord = null;
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    console.log(
        failures === 0 ? "\nAll Genuary Phase 3 checks passed.\n" : `\n${failures} failure(s).\n`,
    );
    process.exit(failures === 0 ? 0 : 1);
}

void run();
