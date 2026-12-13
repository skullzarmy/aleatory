/**
 * Genuary 2027 Phase 3 unit and parity tests:
 * - SHA-256 vectors, lexicographic sort order, BigInt modulo
 * - 2-win cap across days, rollover (including day 31 into grand prize)
 * - multiple entries per wallet, collaborations (confirmed in, unconfirmed out)
 * - free entry duplicating a published entry, blocklisted generator exclusion
 * - seal-time boundaries at 00:00:00 UTC
 * - fixture verifying site core and `scripts/genuary-draw.mjs` agree bit-for-bit
 * - event store validation, rehearsal date, revealed prompts guard
 * - streaks calculation, jury conflict scaling & tie-break, payout splits
 *
 * Run: npx tsx src/lib/genuary-phase3.test.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
    compareAddresses,
    computeAwardPayoutTransfers,
    computeDayDraw,
    computeDigestAndIndex,
    computeJuryTally,
    genuaryEntryDayCore,
    splitMutezEqually,
    type DrawSeedBlock,
} from "./genuary-draw-core.mjs";
import {
    addBlockedGenerator,
    appendAuditLog,
    getEffectiveBlocklist,
    getGenuaryNow,
    getPublicChangesLog,
    getRevealedPrompts,
    resetGenuaryStoreForTesting,
    setPrompt,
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

        assert.equal(draw.entrants.length, 2);
        assert.deepEqual(draw.eligible, [W1, W2]);
        assert.equal(draw.entrants[0].source, "Published");
        assert.deepEqual(draw.entrants[0].generators, [G1, G2]);
        assert.equal(draw.entrants[1].source, "Free entry");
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

    await test("jury tally excludes conflicted juror, scales remaining votes, and detects ties", () => {
        const tally = computeJuryTally({
            entries: [
                { address: G1, name: "A", creators: [W1] },
                { address: G2, name: "B", creators: [W2] },
                { address: G3, name: "C", creators: [W3] },
            ],
            ballots: [
                // Juror 1 has a conflict with G1 (excluded even if listed).
                { ranking: [G2, G3, G1], conflicts: [G1] },
                // Juror 2 votes G1 1st (3 pts), G2 2nd (2 pts), G3 3rd (1 pt).
                { ranking: [G1, G2, G3], conflicts: [] },
                // Juror 3 votes G1 1st (3 pts), G3 2nd (2 pts), G2 3rd (1 pt).
                { ranking: [G1, G3, G2], conflicts: [] },
            ],
        });

        // G1: raw 6 from 2 non-conflicted jurors -> scaled 6 * (3 / 2) = 9
        // G2: raw 3 + 2 + 1 = 6
        // G3: raw 2 + 1 + 2 = 5
        assert.equal(tally.rows[0].address, G1);
        assert.equal(tally.rows[0].scaledPoints, 9);
        assert.equal(tally.rows[0].conflictCount, 1);
        assert.equal(tally.rows[1].address, G2);
        assert.equal(tally.rows[1].scaledPoints, 6);
        assert.equal(tally.tied, false);

        // Exact tie in scaled points AND first-place votes -> tied: true
        const tied = computeJuryTally({
            entries: [
                { address: G1, name: "A" },
                { address: G2, name: "B" },
            ],
            ballots: [
                { ranking: [G1, G2, G3], conflicts: [] },
                { ranking: [G2, G1, G3], conflicts: [] },
            ],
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

        // Domain validation accepts .tez and hack.tez
        assert.equal(isTezosDomainName("alice.tez"), true);
        assert.equal(isTezosDomainName("alice.hack.tez"), true);
        assert.equal(isTezosDomainName("not-a-domain"), false);
    });

    await test("event store hides unrevealed prompts, respects GENUARY_REHEARSAL_DATE, and logs public changes", async () => {
        resetGenuaryStoreForTesting();
        const prevDate = process.env.GENUARY_REHEARSAL_DATE;
        try {
            await setPrompt(1, { title: "Vertical lines", credit: "Vera" });
            await setPrompt(2, { title: "Secret day two" });

            process.env.GENUARY_REHEARSAL_DATE = "2026-12-31T23:59:59Z";
            assert.equal(getGenuaryNow().toISOString(), "2026-12-31T23:59:59.000Z");
            assert.deepEqual(await getRevealedPrompts(), {});

            process.env.GENUARY_REHEARSAL_DATE = "2027-01-01T00:00:30Z";
            const day1Revealed = await getRevealedPrompts();
            assert.deepEqual(day1Revealed, { 1: { title: "Vertical lines", credit: "Vera" } });
            assert.equal((day1Revealed as Record<number, unknown>)[2], undefined);

            await addBlockedGenerator(G4, "Broken output");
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
            resetGenuaryStoreForTesting();
        }
    });

    console.log(
        failures === 0 ? "\nAll Genuary Phase 3 checks passed.\n" : `\n${failures} failure(s).\n`,
    );
    process.exit(failures === 0 ? 0 : 1);
}

void run();
