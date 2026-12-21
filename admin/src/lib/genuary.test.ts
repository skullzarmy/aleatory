/**
 * Admin console Genuary 2027 safety tests:
 * - Signed message format (sign-in and ballot SHA-256)
 * - Stored ballot signature verification (valid + tampered)
 * - ADMIN_SESSION_SECRET startup guard in production/deploy-preview
 * - Per-request role revocation when a juror is removed
 * - Award payout readiness messages
 * - On-chain payout operation verification (pending, confirmed, mismatch)
 * - Atomic concurrent free-entry CAS updates
 */
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { hash as blake2bHash } from "@stablelib/blake2b";
import { PrefixV2, b58Encode, getPublicKeyHashFromPublicKey, hex2buf } from "@taquito/utils";
import {
    assertAdminSessionSecret,
    ballotSignedMessage,
    encodeMichelineMessage,
    resolveRoleForAddress,
    sha256Hex,
    signInMessage,
    verifyStoredBallotSignature,
} from "./auth";
import { autoCloseKey, isAutoCloseAuthorized } from "./genuary-auto-close";
import { findMatchingPayoutOperationOnChain, verifyPayoutOperationOnChain } from "./genuary-chain";
import { activeCupWinner, computeCollectorsCup, CUP_PRIZE_MUTEZ } from "./genuary-cup-core.mjs";
import { computeDayDraw } from "./genuary-draw-core.mjs";
import {
    OperationError,
    PAYOUT_PREPARE_TTL_MS,
    buildPayoutExportBatch,
    cancelPreparedPayout,
    closeDueDays,
    executeAtomicCloseDay,
    finalizeCollectorsCup,
    finalizeCupWhenDue,
    forfeitDayPrize,
    passCupWinnerToNext,
    prepareAwardPayout,
    publishDuePicks,
    recordPreparedPayout,
    reopenCollectorsCup,
    resolveNeedsReviewPayout,
    validateFreeEntryReceivedAt,
} from "./genuary-ops";
import {
    checkAwardPayoutReadiness,
    checkCupPayoutReadiness,
    computeServerAwardTransfers,
    countableBallots,
    findAwardSchedule,
    getPendingGrandCarryoverTez,
} from "./genuary-rules";
import {
    GENUARY_STORE_KEYS,
    getCupFinalResult,
    getCupPayoutWalletConfig,
    addJuror,
    getAllDrawResults,
    getAllForfeits,
    getAllFreeEntries,
    getAllPayouts,
    getAllPicks,
    getAllPrompts,
    getEffectiveIneligibleEntries,
    getEffectiveIneligibleSet,
    getGenuaryNow,
    getGenuaryRehearsalInfo,
    getGenuaryStorePrefix,
    isRehearsalAllowed,
    getGenuaryWindowStartIso,
    getJurorEntries,
    getJurors,
    getPayoutWalletAddress,
    getPayoutWalletConfig,
    getThemesPublished,
    saveBallot,
    markIneligibleRemoved,
    mutateDayFreeEntries,
    removeJuror,
    resetAdminStoreForTesting,
    saveDrawResult,
    saveIneligibleAddition,
    savePick,
    setThemesPublishedForTesting,
} from "./genuary-store";

const W1 = "tz1VSUr8wwNhLAzempoch5d6hLRiTh8Cjcjb";
const W2 = "tz1aSkwEot3L2kmUvcoxzjMomb9mvBNuzFK6";
const W3 = "tz1b7tUupMgCNw2cCLpKTkSD1NZzB5TkP2sv";
const G1 = "KT1PWx2mnDueood7fEmfbBDKx1D9BAnnXitn";

let failures = 0;
async function test(name: string, fn: () => void | Promise<void>) {
    try {
        await fn();
        console.log(`  ok   ${name}`);
    } catch (err) {
        failures++;
        console.log(`  FAIL ${name}`);
        console.log(`       ${err instanceof Error ? err.message : String(err)}`);
    }
}

async function run() {
    console.log("\nAdmin Genuary 2027 safety tests\n");

    await test("signed message format uses Tezos Signed Message prefix with ISO timestamp and purpose", () => {
        const ts = "2027-01-09T12:00:00.000Z";
        const msg = signInMessage(ts, "abcdef0123456789abcdef0123456789");
        assert.equal(
            msg,
            "Tezos Signed Message: aleatory.art 2027-01-09T12:00:00.000Z admin sign-in abcdef0123456789abcdef0123456789",
        );

        const ballotJson = JSON.stringify({
            award: "week-1",
            juror: W1,
            ranking: [G1],
            conflicts: [],
            signedAt: ts,
        });
        const bMsg = ballotSignedMessage(ts, "week-1", ballotJson);
        assert.equal(
            bMsg,
            `Tezos Signed Message: aleatory.art ${ts} Genuary ballot week-1 ${sha256Hex(ballotJson)}`,
        );
    });

    await test("ADMIN_SESSION_SECRET is required in production and deploy-preview", () => {
        const prevNode = process.env.NODE_ENV;
        const prevCtx = process.env.GENUARY_DEPLOY_CONTEXT;
        const prevSecret = process.env.ADMIN_SESSION_SECRET;
        try {
            delete process.env.ADMIN_SESSION_SECRET;
            process.env.GENUARY_DEPLOY_CONTEXT = "production";
            assert.throws(() => assertAdminSessionSecret(), /ADMIN_SESSION_SECRET/);

            delete process.env.GENUARY_DEPLOY_CONTEXT;
            (process.env as Record<string, string | undefined>).NODE_ENV = "production";
            assert.throws(() => assertAdminSessionSecret(), /ADMIN_SESSION_SECRET/);

            process.env.ADMIN_SESSION_SECRET = "super-secret-value";
            assert.doesNotThrow(() => assertAdminSessionSecret());
        } finally {
            (process.env as Record<string, string | undefined>).NODE_ENV = prevNode;
            if (prevCtx === undefined) delete process.env.GENUARY_DEPLOY_CONTEXT;
            else process.env.GENUARY_DEPLOY_CONTEXT = prevCtx;
            if (prevSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
            else process.env.ADMIN_SESSION_SECRET = prevSecret;
        }
    });

    await test("removed juror loses role immediately on next lookup", async () => {
        resetAdminStoreForTesting();
        const prevAdmin = process.env.ALEATORY_ADMIN_ADDRESS;
        try {
            process.env.ALEATORY_ADMIN_ADDRESS = W1;
            await addJuror(W2);
            assert.equal(await resolveRoleForAddress(W2), "juror");
            await removeJuror(W2);
            assert.equal(await resolveRoleForAddress(W2), null);
            assert.equal(await resolveRoleForAddress(W1), "admin");
        } finally {
            if (prevAdmin === undefined) delete process.env.ALEATORY_ADMIN_ADDRESS;
            else process.env.ALEATORY_ADMIN_ADDRESS = prevAdmin;
            resetAdminStoreForTesting();
        }
    });

    await test("verifyStoredBallotSignature checks real cryptographic signature and rejects tampered ballot", () => {
        // Generate an ephemeral ed25519 keypair at runtime so no secret key literal lives in git.
        const { publicKey, privateKey } = generateKeyPairSync("ed25519");
        const spki = publicKey.export({ type: "spki", format: "der" });
        const rawPub = spki.subarray(spki.length - 32);
        const pk = b58Encode(rawPub, PrefixV2.Ed25519PublicKey);
        const juror = getPublicKeyHashFromPublicKey(pk);

        const signedAt = "2027-01-09T12:00:00.000Z";
        const ballotJson = JSON.stringify({
            award: "week-1",
            juror,
            ranking: [G1],
            conflicts: [],
            signedAt,
        });
        const msg = ballotSignedMessage(signedAt, "week-1", ballotJson);
        const digest = blake2bHash(hex2buf(encodeMichelineMessage(msg)), 32);
        const rawSig = sign(null, Buffer.from(digest), privateKey);
        const edsig = b58Encode(rawSig, PrefixV2.Ed25519Signature);

        assert.equal(
            verifyStoredBallotSignature("week-1", juror, {
                ranking: [G1],
                conflicts: [],
                signature: edsig,
                publicKey: pk,
                ballotJson,
                signedMessage: msg,
                signedAt,
            }),
            true,
        );

        // Tampering with ranking fails verification.
        assert.equal(
            verifyStoredBallotSignature("week-1", juror, {
                ranking: ["KT1Tampered11111111111111111111111111"],
                conflicts: [],
                signature: edsig,
                publicKey: pk,
                ballotJson,
                signedMessage: msg,
                signedAt,
            }),
            false,
        );
    });

    await test("checkAwardPayoutReadiness requires every day closed and pick published", () => {
        const week1 = findAwardSchedule("week-1")!;
        const seedBlock = {
            level: 100,
            hash: "BL1111111111111111111111111111111111111111111111111",
            timestamp: "2027-01-02T00:00:00Z",
        };
        const results: Record<number, ReturnType<typeof computeDayDraw>> = {};
        for (const d of [1, 2, 3]) {
            results[d] = computeDayDraw({ day: d, seedBlock, publishedEntries: [] });
        }
        const notReady = checkAwardPayoutReadiness(week1, results, {});
        assert.equal(notReady.ready, false);
        assert.equal(
            notReady.message,
            "Close Days 4, 5, 6 and 7 and publish the pick to build this payout.",
        );

        for (const d of [4, 5, 6, 7]) {
            results[d] = computeDayDraw({ day: d, seedBlock, publishedEntries: [] });
        }
        const ready = checkAwardPayoutReadiness(week1, results, {
            "week-1": {
                generator: G1,
                wallet: W1,
                announcement: "Great piece",
                publishedAt: "2027-01-11T01:00:00Z",
            },
        });
        assert.equal(ready.ready, true);
    });

    await test("countableBallots counts only verified ballots from seated jurors", () => {
        const ballot = (ranking: string[]) => ({
            ranking,
            conflicts: [],
            signedAt: "2027-01-08T00:00:00Z",
            publicKey: "edpk",
            signature: "sig",
            ballotJson: "{}",
        });
        const counted = countableBallots(
            "week-1",
            { [W1]: ballot([G1]), [W2]: ballot([G1]), [W3]: ballot([G1]) },
            new Set([W1, W2]),
            (_award, juror) => juror !== W2,
        );
        assert.deepEqual(
            counted.map((b) => b.juror),
            [W1],
        );
    });

    await test("verifyPayoutOperationOnChain distinguishes pending, confirmed, and mismatched operations", async () => {
        const expected = [
            {
                recipient: W1,
                amountMutez: 31_000_000,
                amountTez: 31,
                reason: "Day 1 daily draw",
                kind: "daily" as const,
                day: 1,
            },
            {
                recipient: W2,
                amountMutez: 250_000_000,
                amountTez: 250,
                reason: "Week 1 pick",
                kind: "weekly" as const,
                generator: G1,
            },
        ];

        const pending = await verifyPayoutOperationOnChain({
            opHash: "ooPending",
            expectedSender: W1,
            expectedTransfers: expected,
            fetcher: async () => null,
        });
        assert.equal(pending.status, "pending");

        const confirmed = await verifyPayoutOperationOnChain({
            opHash: "ooGood",
            expectedSender: W1,
            expectedTransfers: expected,
            fetcher: async () =>
                [
                    {
                        status: "applied",
                        sender: { address: W1 },
                        target: { address: W1 },
                        amount: 31_000_000,
                    },
                    {
                        status: "applied",
                        sender: { address: W1 },
                        target: { address: W2 },
                        amount: 250_000_000,
                    },
                ] as never,
        });
        assert.equal(confirmed.status, "confirmed");

        const wrongAmount = await verifyPayoutOperationOnChain({
            opHash: "ooWrong",
            expectedSender: W1,
            expectedTransfers: expected,
            fetcher: async () =>
                [
                    {
                        status: "applied",
                        sender: { address: W1 },
                        target: { address: W1 },
                        amount: 10_000_000,
                    },
                    {
                        status: "applied",
                        sender: { address: W2 },
                        target: { address: W2 },
                        amount: 250_000_000,
                    },
                ] as never,
        });
        assert.equal(wrongAmount.status, "mismatch");
        if (wrongAmount.status === "mismatch") {
            assert.ok(wrongAmount.details.length >= 2);
        }
    });

    await test("admin store concurrent free-entry CAS adds both land", async () => {
        resetAdminStoreForTesting();
        try {
            let yieldCount = 0;
            await Promise.all([
                mutateDayFreeEntries(2, async (cur) => {
                    if (yieldCount++ < 2) await new Promise((r) => setTimeout(r, 15));
                    return {
                        next: {
                            ...cur,
                            entries: [
                                ...cur.entries,
                                {
                                    address: W1,
                                    workUrl: "https://example.com/1",
                                    receivedAt: "2027-01-02T10:00:00Z",
                                },
                            ],
                        },
                        result: W1,
                    };
                }),
                mutateDayFreeEntries(2, async (cur) => {
                    if (yieldCount++ < 2) await new Promise((r) => setTimeout(r, 15));
                    return {
                        next: {
                            ...cur,
                            entries: [
                                ...cur.entries,
                                {
                                    address: W2,
                                    workUrl: "https://example.com/2",
                                    receivedAt: "2027-01-02T11:00:00Z",
                                },
                            ],
                        },
                        result: W2,
                    };
                }),
            ]);
            const all = await getAllFreeEntries();
            assert.deepEqual(all[2]?.entries.map((e) => e.address).sort(), [W1, W2].sort());
        } finally {
            resetAdminStoreForTesting();
        }
    });

    await test("payout preflight: double prepare refused, record without prepare refused, expired prepare replaceable, mismatch blocks until resolved both ways", async () => {
        resetAdminStoreForTesting();
        try {
            const seedBlock = {
                level: 1000,
                hash: "BLPaySeed111111111111111111111111111111111111111111",
                timestamp: "2027-01-02T00:00:05Z",
            };
            for (let d = 1; d <= 7; d++) {
                await saveDrawResult(
                    d,
                    computeDayDraw({
                        day: d,
                        seedBlock,
                        freeEntries: d === 1 ? [W2] : [],
                        closedAt: `2027-01-0${d + 1}T01:00:00Z`,
                    }),
                );
            }
            await savePick("week-1", {
                generator: G1,
                wallet: W2,
                creators: [W2],
                announcement: "Standout piece",
                publishedAt: "2027-01-11T01:00:00Z",
            });

            const emptyChain = async () => ({
                factories: [],
                publishedEntries: [],
                eligibleEntries: [],
            });
            const noopReval = async () => {};
            let clockMs = Date.parse("2027-01-11T02:00:00Z");

            // 1. Recording without a prepared record is refused.
            await assert.rejects(
                () =>
                    recordPreparedPayout("week-1", "ooNoPrepare", W1, {
                        nowMs: () => clockMs,
                        revalidate: noopReval,
                    }),
                (e: unknown) => e instanceof OperationError && /No prepared payout/.test(e.message),
            );

            // 2. First prepare succeeds with awaiting-signature & 15-minute expiry.
            const prep = await prepareAwardPayout("week-1", W1, {
                scanChain: emptyChain,
                nowMs: () => clockMs,
            });
            assert.equal(prep.status, "awaiting-signature");
            assert.ok(prep.transfers.length >= 2);

            // 3. Second prepare while active is refused.
            await assert.rejects(
                () =>
                    prepareAwardPayout("week-1", W1, {
                        scanChain: emptyChain,
                        nowMs: () => clockMs + 60_000,
                    }),
                (e: unknown) =>
                    e instanceof OperationError && /already awaiting signature/.test(e.message),
            );

            // 4. Advance past 15-minute expiry: recording fails, replacing prepare succeeds.
            clockMs += PAYOUT_PREPARE_TTL_MS + 1000;
            await assert.rejects(
                () =>
                    recordPreparedPayout("week-1", "ooExpired", W1, {
                        nowMs: () => clockMs,
                        revalidate: noopReval,
                    }),
                (e: unknown) => e instanceof OperationError && /expired/.test(e.message),
            );
            const prep2 = await prepareAwardPayout("week-1", W1, {
                scanChain: emptyChain,
                nowMs: () => clockMs,
            });
            assert.equal(prep2.status, "awaiting-signature");

            // 5. Mismatch keeps status "needs-review" and blocks further prepares.
            await assert.rejects(
                () =>
                    recordPreparedPayout("week-1", "ooMismatch", W1, {
                        nowMs: () => clockMs + 1000,
                        revalidate: noopReval,
                        verifyOnChain: async () => ({
                            status: "mismatch",
                            details: ["Amount mismatch on chain"],
                        }),
                    }),
                (e: unknown) =>
                    e instanceof OperationError &&
                    e.message === "Operation doesn't match the planned payout",
            );
            const afterMismatch = (await getAllPayouts())["week-1"];
            assert.equal(afterMismatch?.status, "needs-review");
            assert.equal(afterMismatch?.opHash, "ooMismatch");

            await assert.rejects(
                () =>
                    prepareAwardPayout("week-1", W1, {
                        scanChain: emptyChain,
                        nowMs: () => clockMs + 2000,
                    }),
                (e: unknown) => e instanceof OperationError && /needs review/.test(e.message),
            );

            // 6. Resolve direction A: clear record unblocks preparation.
            const cleared = await resolveNeedsReviewPayout(
                "week-1",
                "clear",
                "Nothing was broadcast",
                W1,
                { nowMs: () => clockMs + 3000, revalidate: noopReval },
            );
            assert.equal(cleared, null);
            assert.equal((await getAllPayouts())["week-1"], undefined);

            // Re-prepare, trigger mismatch again, then resolve direction B: mark as paid.
            await prepareAwardPayout("week-1", W1, {
                scanChain: emptyChain,
                nowMs: () => clockMs + 4000,
            });
            await assert.rejects(() =>
                recordPreparedPayout("week-1", "ooFixedHand", W1, {
                    nowMs: () => clockMs + 5000,
                    revalidate: noopReval,
                    verifyOnChain: async () => ({
                        status: "mismatch",
                        details: ["Split manually"],
                    }),
                }),
            );
            const resolvedPaid = await resolveNeedsReviewPayout(
                "week-1",
                "paid",
                "Fixed by manual transfer",
                W1,
                { nowMs: () => clockMs + 6000, revalidate: noopReval },
            );
            assert.equal(resolvedPaid?.status, "paid");
            assert.equal(resolvedPaid?.resolvedReason, "Fixed by manual transfer");
        } finally {
            resetAdminStoreForTesting();
        }
    });

    await test("auto close: closes due days in order, waits for the cutoff block, never double-closes", async () => {
        resetAdminStoreForTesting();
        try {
            const seedBlock = {
                level: 6000,
                hash: "BLAutoClose111111111111111111111111111111111111111",
                timestamp: "2027-01-03T00:00:05Z",
            };
            const emptyChain = async () => ({
                factories: [],
                publishedEntries: [],
                eligibleEntries: [],
            });
            const base = { scanChain: emptyChain, revalidate: async () => {} };

            // Before Day 1's cutoff nothing is due.
            const early = await closeDueDays("auto-close", {
                ...base,
                checkFinality: async () => ({ settled: true, seedBlock, headLevel: 6005 }),
                now: () => new Date("2027-01-01T23:59:00Z"),
            });
            assert.deepEqual(early, { closed: [], pending: null });

            // Inside the 45-minute window for logging mailed-in entries, nothing closes.
            const grace = await closeDueDays("auto-close", {
                ...base,
                checkFinality: async () => ({ settled: true, seedBlock, headLevel: 6005 }),
                now: () => new Date("2027-01-02T00:44:00Z"),
            });
            assert.deepEqual(grace, { closed: [], pending: null });

            // Cutoff block still settling: Day 1 stays open and unlocked for the next run.
            const settling = await closeDueDays("auto-close", {
                ...base,
                checkFinality: async () => ({
                    settled: false,
                    reason: "Cutoff block not final yet.",
                }),
                now: () => new Date("2027-01-02T00:45:30Z"),
            });
            assert.deepEqual(settling.closed, []);
            assert.equal(settling.pending?.day, 1);
            assert.equal((await getAllFreeEntries())[1]?.closedAt, undefined);

            // Two days overdue: both close, in order.
            const caughtUp = await closeDueDays("auto-close", {
                ...base,
                checkFinality: async () => ({ settled: true, seedBlock, headLevel: 6005 }),
                now: () => new Date("2027-01-03T00:46:00Z"),
            });
            assert.deepEqual(caughtUp, { closed: [1, 2], pending: null });
            const winnerDay1 = (await getAllDrawResults())[1];

            // A later run, or a manual close, changes nothing.
            const again = await closeDueDays("auto-close", {
                ...base,
                checkFinality: async () => ({ settled: true, seedBlock, headLevel: 6005 }),
                now: () => new Date("2027-01-03T00:50:00Z"),
            });
            assert.deepEqual(again, { closed: [], pending: null });
            await assert.rejects(
                () =>
                    executeAtomicCloseDay(2, W1, {
                        ...base,
                        checkFinality: async () => ({ settled: true, seedBlock, headLevel: 6005 }),
                        now: () => new Date("2027-01-03T00:50:00Z"),
                    }),
                /already closing or closed/,
            );
            assert.deepEqual((await getAllDrawResults())[1], winnerDay1);
        } finally {
            resetAdminStoreForTesting();
        }
    });

    await test("scheduled picks: published from the tally once voting closes, ties wait for the jury", async () => {
        resetAdminStoreForTesting();
        try {
            const G_TWO = "KT1BRudFZEXLYANgmZTka1xCDN5nWTMWY7SZ";
            const entry = (address: string, creator: string, day: number) => ({
                address,
                name: address,
                sealedAt: `2027-01-0${day}T10:00:00Z`,
                day,
                tags: ["genuary27"],
                creators: [creator],
            });
            const scanChain = async () => ({
                factories: [],
                publishedEntries: [],
                eligibleEntries: [entry(G1, W3, 2), entry(G_TWO, W3, 3)],
            });
            const ballot = (ranking: string[]) => ({
                ranking,
                conflicts: [],
                signature: "sig",
                signedAt: "2027-01-08T12:00:00Z",
            });
            await addJuror(W1, "2026-12-20T00:00:00Z");
            await addJuror(W2, "2026-12-20T00:00:00Z");
            const deps = {
                scanChain,
                verifyBallot: () => true,
                revalidate: async () => {},
            };

            // Voting still open: nothing published.
            const early = await publishDuePicks("scheduler", {
                ...deps,
                now: () => new Date("2027-01-10T23:59:00Z"),
            });
            assert.deepEqual(early, { published: [], waiting: [] });

            // Tied at the top: waits for the jury.
            await saveBallot("week-1", W1, ballot([G1, G_TWO]));
            await saveBallot("week-1", W2, ballot([G_TWO, G1]));
            const tied = await publishDuePicks("scheduler", {
                ...deps,
                now: () => new Date("2027-01-11T00:02:00Z"),
            });
            assert.deepEqual(tied.published, []);
            assert.equal(tied.waiting[0]?.award, "week-1");

            // A clear winner publishes once, with its creators.
            await saveBallot("week-1", W2, ballot([G1, G_TWO]));
            const clear = await publishDuePicks("scheduler", {
                ...deps,
                now: () => new Date("2027-01-11T00:04:00Z"),
            });
            assert.deepEqual(clear.published, ["week-1"]);
            const pick = (await getAllPicks())["week-1"];
            assert.equal(pick?.generator, G1);
            assert.equal(pick?.wallet, W3);

            const again = await publishDuePicks("scheduler", {
                ...deps,
                now: () => new Date("2027-01-11T00:06:00Z"),
            });
            assert.deepEqual(again, { published: [], waiting: [] });
        } finally {
            resetAdminStoreForTesting();
        }
    });

    await test("scheduled Cup Final Count: waits for January to end, then freezes once", async () => {
        resetAdminStoreForTesting();
        try {
            const before = await finalizeCupWhenDue("scheduler", {
                now: () => new Date("2027-01-31T23:00:00Z"),
            });
            assert.deepEqual(before, { finalized: false, reason: null });
            const settling = await finalizeCupWhenDue("scheduler", {
                now: () => new Date("2027-02-01T00:10:00Z"),
                checkFinality: async () => ({ settled: false, reason: "End block not final yet." }),
            });
            assert.deepEqual(settling, { finalized: false, reason: "End block not final yet." });
        } finally {
            resetAdminStoreForTesting();
        }
    });

    await test("auto close key: derived from the session secret, refused without it", () => {
        const key = autoCloseKey("s3cret");
        assert.ok(key && key.length === 64);
        assert.equal(isAutoCloseAuthorized(key, "s3cret"), true);
        assert.equal(isAutoCloseAuthorized(key, "other"), false);
        assert.equal(isAutoCloseAuthorized(null, "s3cret"), false);
        assert.equal(isAutoCloseAuthorized(key, ""), false);
    });

    await test("atomic Close day: entry added during close rejected, two simultaneous closes yield one winner, failed computation unlocks day", async () => {
        resetAdminStoreForTesting();
        const fixedNow = () => new Date("2027-01-02T01:00:00Z");
        try {
            const seedBlock = {
                level: 5000,
                hash: "BLAtomicClose11111111111111111111111111111111111111",
                timestamp: "2027-01-02T00:00:05Z",
            };
            const emptyChain = async () => ({
                factories: [],
                publishedEntries: [],
                eligibleEntries: [],
            });
            const noopReval = async () => {};

            // 1. Failed computation after locking unlocks the day so it can be closed again.
            await assert.rejects(
                () =>
                    executeAtomicCloseDay(1, W1, {
                        checkFinality: async () => ({ settled: true, seedBlock, headLevel: 5005 }),
                        scanChain: async () => {
                            throw new Error("Simulated TzKT outage");
                        },
                        revalidate: noopReval,
                        now: fixedNow,
                    }),
                /Simulated TzKT outage/,
            );
            const afterFail = await getAllFreeEntries();
            assert.equal(afterFail[1]?.closedAt, undefined, "failed close must unlock closedAt");
            assert.equal((await getAllDrawResults())[1], undefined);

            // 2. While a close is in flight, adding a free entry is rejected AND a second simultaneous close is rejected.
            let releaseFinality!: () => void;
            const finalityGate = new Promise<void>((r) => {
                releaseFinality = r;
            });

            const close1 = executeAtomicCloseDay(1, W1, {
                checkFinality: async () => {
                    await finalityGate;
                    return { settled: true, seedBlock, headLevel: 5005 };
                },
                scanChain: emptyChain,
                revalidate: noopReval,
                now: fixedNow,
            });

            await new Promise((r) => setTimeout(r, 15));

            await assert.rejects(
                () =>
                    mutateDayFreeEntries(1, (cur) => {
                        if (cur.closedAt) throw new Error("Day 1 is already closing or closed.");
                        return { next: cur, result: true };
                    }),
                /already closing or closed/,
            );

            const close2 = executeAtomicCloseDay(1, W1, {
                checkFinality: async () => ({ settled: true, seedBlock, headLevel: 5005 }),
                scanChain: emptyChain,
                revalidate: noopReval,
                now: fixedNow,
            });

            releaseFinality();
            const [r1, r2] = await Promise.allSettled([close1, close2]);
            const successes = [r1, r2].filter((r) => r.status === "fulfilled");
            const failuresList = [r1, r2].filter((r) => r.status === "rejected");
            assert.equal(successes.length, 1);
            assert.equal(failuresList.length, 1);
            if (failuresList[0].status === "rejected") {
                assert.match(String(failuresList[0].reason), /already closing or closed/);
            }
            const storedRes = (await getAllDrawResults())[1];
            assert.ok(
                typeof storedRes?.freeEntriesHash === "string" &&
                    storedRes.freeEntriesHash.length === 64,
            );
        } finally {
            resetAdminStoreForTesting();
        }
    });

    await test("free-entry received time rejects before Jan 1 and at/after day cutoff", () => {
        const beforeJan = validateFreeEntryReceivedAt(1, "2026-12-31T23:59:59Z");
        assert.equal(beforeJan.ok, false);

        const atCutoff = validateFreeEntryReceivedAt(1, "2027-01-02T00:00:00Z");
        assert.equal(atCutoff.ok, false);
        if (!atCutoff.ok) {
            assert.equal(
                atCutoff.error,
                "Received after Day 1 closed for entries (2027-01-02 00:00 UTC)",
            );
        }

        const valid = validateFreeEntryReceivedAt(1, "2027-01-01T23:59:59Z");
        assert.equal(valid.ok, true);
    });

    await test("admin store reads inlined GENUARY_DEPLOY_CONTEXT and GENUARY_REVIEW_ID; empty and mainnet builds in every context ignore rehearsal settings; shadownet production and previews run them", () => {
        const prevNet = process.env.NEXT_PUBLIC_TEZOS_NETWORK;
        const prevCtx = process.env.GENUARY_DEPLOY_CONTEXT;
        const prevRev = process.env.GENUARY_REVIEW_ID;
        const prevRuntimeCtx = process.env.CONTEXT;
        const prevStart = process.env.GENUARY_REHEARSAL_START;
        const prevDate = process.env.GENUARY_REHEARSAL_DATE;
        try {
            process.env.GENUARY_REHEARSAL_START = "2026-12-01";
            process.env.GENUARY_REHEARSAL_DATE = "2026-12-10T12:00:00Z";

            // Empty inlined context uses local scope and real calendar even if runtime CONTEXT is set.
            delete process.env.GENUARY_DEPLOY_CONTEXT;
            delete process.env.GENUARY_REVIEW_ID;
            process.env.CONTEXT = "deploy-preview";
            process.env.NEXT_PUBLIC_TEZOS_NETWORK = "shadownet";
            assert.equal(getGenuaryStorePrefix(), "genuary27:shadownet:local:");
            assert.equal(getGenuaryWindowStartIso(), "2027-01-01T00:00:00.000Z");
            assert.equal(getGenuaryRehearsalInfo().active, false);
            delete process.env.CONTEXT;

            process.env.NEXT_PUBLIC_TEZOS_NETWORK = "mainnet";
            process.env.GENUARY_DEPLOY_CONTEXT = "production";
            delete process.env.GENUARY_REVIEW_ID;
            assert.equal(getGenuaryStorePrefix(), "genuary27:mainnet:production:");
            assert.equal(GENUARY_STORE_KEYS.results, "genuary27:mainnet:production:results");
            assert.equal(getGenuaryWindowStartIso(), "2027-01-01T00:00:00.000Z");
            assert.equal(getGenuaryRehearsalInfo().active, false);
            assert.ok(Math.abs(getGenuaryNow().getTime() - Date.now()) < 5_000);

            // Production with no network set keeps the real calendar.
            delete process.env.NEXT_PUBLIC_TEZOS_NETWORK;
            assert.equal(isRehearsalAllowed(), false);
            assert.equal(getGenuaryRehearsalInfo().active, false);

            // Shadownet production hosts the rehearsal and shares the public site's prefix.
            process.env.NEXT_PUBLIC_TEZOS_NETWORK = "shadownet";
            process.env.GENUARY_REHEARSAL_START = "2026-12-20";
            assert.equal(isRehearsalAllowed(), true);
            assert.equal(getGenuaryStorePrefix(), "genuary27:shadownet:production:");
            assert.equal(getGenuaryWindowStartIso(), "2026-12-20T00:00:00.000Z");
            assert.equal(getGenuaryRehearsalInfo().active, true);
            assert.equal(getGenuaryNow().toISOString(), "2026-12-10T12:00:00.000Z");
            process.env.GENUARY_REHEARSAL_START = "2026-12-01";

            process.env.NEXT_PUBLIC_TEZOS_NETWORK = "shadownet";
            process.env.GENUARY_DEPLOY_CONTEXT = "deploy-preview";
            process.env.GENUARY_REVIEW_ID = "256";
            assert.equal(getGenuaryStorePrefix(), "genuary27:shadownet:deploy-preview-256:");
            assert.equal(getGenuaryWindowStartIso(), "2026-12-01T00:00:00.000Z");
            assert.equal(getGenuaryRehearsalInfo().active, true);
            assert.equal(getGenuaryNow().toISOString(), "2026-12-10T12:00:00.000Z");

            // Mainnet previews and branch deploys keep the real calendar.
            process.env.NEXT_PUBLIC_TEZOS_NETWORK = "mainnet";
            for (const ctx of ["deploy-preview", "branch-deploy"]) {
                process.env.GENUARY_DEPLOY_CONTEXT = ctx;
                assert.equal(isRehearsalAllowed(), false);
                assert.equal(getGenuaryWindowStartIso(), "2027-01-01T00:00:00.000Z");
                assert.equal(getGenuaryRehearsalInfo().active, false);
            }
        } finally {
            if (prevNet === undefined) delete process.env.NEXT_PUBLIC_TEZOS_NETWORK;
            else process.env.NEXT_PUBLIC_TEZOS_NETWORK = prevNet;
            if (prevCtx === undefined) delete process.env.GENUARY_DEPLOY_CONTEXT;
            else process.env.GENUARY_DEPLOY_CONTEXT = prevCtx;
            if (prevRev === undefined) delete process.env.GENUARY_REVIEW_ID;
            else process.env.GENUARY_REVIEW_ID = prevRev;
            if (prevRuntimeCtx === undefined) delete process.env.CONTEXT;
            else process.env.CONTEXT = prevRuntimeCtx;
            if (prevStart === undefined) delete process.env.GENUARY_REHEARSAL_START;
            else process.env.GENUARY_REHEARSAL_START = prevStart;
            if (prevDate === undefined) delete process.env.GENUARY_REHEARSAL_DATE;
            else process.env.GENUARY_REHEARSAL_DATE = prevDate;
        }
    });

    await test("external GENUARY_PAYOUT_WALLET stays open past 15 minutes, supports cancel/replace, and rejects invalid wallet config", async () => {
        resetAdminStoreForTesting();
        const prevPayout = process.env.GENUARY_PAYOUT_WALLET;
        const prevAdmin = process.env.ALEATORY_ADMIN_ADDRESS;
        const payoutWallet = W3;
        const adminWallet = W1;
        const emptyChain = async () => ({
            factories: [],
            publishedEntries: [],
            eligibleEntries: [],
        });
        const noopReval = async () => {};
        try {
            process.env.ALEATORY_ADMIN_ADDRESS = adminWallet;

            // Invalid GENUARY_PAYOUT_WALLET reports configuration error and never falls back to admin.
            process.env.GENUARY_PAYOUT_WALLET = "tz1NotAValidWalletTypo";
            const badCfg = getPayoutWalletConfig();
            assert.equal(badCfg.address, "");
            assert.ok(badCfg.error && badCfg.error.includes("GENUARY_PAYOUT_WALLET"));
            assert.equal(getPayoutWalletAddress(), "");

            for (let d = 1; d <= 7; d++) {
                await saveDrawResult(
                    d,
                    computeDayDraw({
                        day: d,
                        seedBlock: {
                            level: d * 100,
                            hash: `BLPayW0${d}111111111111111111111111111111111111111111`,
                            timestamp: `2027-01-0${d + 1}T00:00:05Z`,
                        },
                        freeEntries: d === 1 ? [W2] : [],
                    }),
                );
            }
            await savePick("week-1", {
                generator: G1,
                wallet: W2,
                creators: [W2],
                announcement: "Week 1 pick",
                publishedAt: "2027-01-11T12:00:00Z",
            });

            await assert.rejects(
                () =>
                    prepareAwardPayout("week-1", adminWallet, {
                        scanChain: emptyChain,
                        revalidate: noopReval,
                        nowMs: () => 1_800_000_000_000,
                    }),
                /GENUARY_PAYOUT_WALLET/,
            );

            // Valid external payout wallet: no 15-minute expiry.
            process.env.GENUARY_PAYOUT_WALLET = payoutWallet;
            const prepared = await prepareAwardPayout("week-1", adminWallet, {
                scanChain: emptyChain,
                revalidate: noopReval,
                nowMs: () => 1_800_000_000_000,
            });
            assert.equal(prepared.payoutWallet, payoutWallet);
            assert.equal(prepared.externalSigning, true);
            assert.equal(prepared.expiresAt, undefined);
            const batch = buildPayoutExportBatch("week-1", prepared);
            assert.equal(batch.payoutWallet, payoutWallet);
            assert.equal(batch.expiresAt, null);
            assert.equal(batch.transfers.length, prepared.transfers.length);

            // Accidental duplicate prepare refused without replace; explicit replace succeeds; cancel clears it.
            await assert.rejects(
                () =>
                    prepareAwardPayout("week-1", adminWallet, {
                        scanChain: emptyChain,
                        revalidate: noopReval,
                        nowMs: () => 1_800_000_005_000,
                    }),
                /already open/,
            );
            const replaced = await prepareAwardPayout("week-1", adminWallet, {
                scanChain: emptyChain,
                revalidate: noopReval,
                nowMs: () => 1_800_000_010_000,
                replace: true,
                findOnChain: async () => null,
            });
            assert.equal(replaced.externalSigning, true);
            assert.equal(replaced.history?.length, 1);

            const cancelRes = await cancelPreparedPayout(
                "week-1",
                "Rebuild after check",
                adminWallet,
                {
                    nowMs: () => 1_800_000_015_000,
                    findOnChain: async () => null,
                },
            );
            assert.equal(cancelRes.foundOnChain, false);
            assert.equal(cancelRes.payout.status, "cancelled");
            assert.equal(cancelRes.payout.cancelledReason, "Rebuild after check");
            assert.equal(cancelRes.payout.history?.length, 2);
            assert.equal((await getAllPayouts())["week-1"]?.status, "cancelled");

            const reopened = await prepareAwardPayout("week-1", adminWallet, {
                scanChain: emptyChain,
                revalidate: noopReval,
                nowMs: () => 1_800_000_020_000,
                findOnChain: async () => null,
            });
            assert.equal(reopened.externalSigning, true);
            assert.equal(reopened.history?.length, 2);

            // Recording the op hash 3 hours later (well past 15 min) succeeds and verifies against payoutWallet.
            let observedExpectedSender = "";
            const threeHoursLater = 1_800_000_020_000 + 3 * 60 * 60 * 1000;
            const paid = await recordPreparedPayout("week-1", "ooExternalWalletOp", adminWallet, {
                scanChain: emptyChain,
                revalidate: noopReval,
                nowMs: () => threeHoursLater,
                verifyOnChain: async (args) => {
                    observedExpectedSender = args.expectedSender;
                    return { status: "confirmed" };
                },
            });
            assert.equal(observedExpectedSender, payoutWallet);
            assert.equal(paid.status, "paid");
        } finally {
            if (prevPayout === undefined) delete process.env.GENUARY_PAYOUT_WALLET;
            else process.env.GENUARY_PAYOUT_WALLET = prevPayout;
            if (prevAdmin === undefined) delete process.env.ALEATORY_ADMIN_ADDRESS;
            else process.env.ALEATORY_ADMIN_ADDRESS = prevAdmin;
            resetAdminStoreForTesting();
        }
    });

    await test("cancelling or replacing an external batch whose transfer already exists on chain records its op hash", async () => {
        resetAdminStoreForTesting();
        const prevPayout = process.env.GENUARY_PAYOUT_WALLET;
        const prevAdmin = process.env.ALEATORY_ADMIN_ADDRESS;
        const payoutWallet = W3;
        const adminWallet = W1;
        const emptyChain = async () => ({
            factories: [],
            publishedEntries: [],
            eligibleEntries: [],
        });
        const noopReval = async () => {};
        try {
            process.env.ALEATORY_ADMIN_ADDRESS = adminWallet;
            process.env.GENUARY_PAYOUT_WALLET = payoutWallet;

            for (let d = 1; d <= 14; d++) {
                await saveDrawResult(
                    d,
                    computeDayDraw({
                        day: d,
                        seedBlock: {
                            level: d * 100,
                            hash: `BLMatchOnCh${String(d).padStart(2, "0")}1111111111111111111111111111111111111`,
                            timestamp: `2027-01-${String(d + 1).padStart(2, "0")}T00:00:05Z`,
                        },
                        freeEntries: d === 1 || d === 8 ? [W2] : [],
                    }),
                );
            }
            await savePick("week-1", {
                generator: G1,
                wallet: W2,
                creators: [W2],
                announcement: "Week 1 pick",
                publishedAt: "2027-01-11T12:00:00Z",
            });
            await savePick("week-2", {
                generator: G1,
                wallet: W2,
                creators: [W2],
                announcement: "Week 2 pick",
                publishedAt: "2027-01-18T12:00:00Z",
            });

            // Prepare Week 1 for external signing, then simulate the external wallet broadcasting it on chain.
            const w1Prepared = await prepareAwardPayout("week-1", adminWallet, {
                scanChain: emptyChain,
                revalidate: noopReval,
                nowMs: () => 1_800_000_000_000,
            });
            const mockTzktFetcher = async <T>() =>
                w1Prepared.transfers.map((t) => ({
                    hash: "ooAlreadySentOnChainWeek1",
                    timestamp: "2027-01-11T13:00:00Z",
                    status: "applied",
                    sender: { address: payoutWallet },
                    target: { address: t.recipient },
                    amount: t.amountMutez,
                })) as T;

            // Verify findMatchingPayoutOperationOnChain finds the exact op hash from TzKT.
            const matched = await findMatchingPayoutOperationOnChain({
                sender: payoutWallet,
                sinceIso: w1Prepared.preparedAt!,
                expectedTransfers: w1Prepared.transfers,
                fetcher: mockTzktFetcher,
            });
            assert.equal(matched?.opHash, "ooAlreadySentOnChainWeek1");

            // Cancelling Week 1 must record the on-chain op hash (status confirming/paid), NOT cancel it.
            const cancelResult = await cancelPreparedPayout(
                "week-1",
                "Admin tried to cancel",
                adminWallet,
                {
                    nowMs: () => 1_800_000_100_000,
                    findOnChain: (args) =>
                        findMatchingPayoutOperationOnChain({ ...args, fetcher: mockTzktFetcher }),
                    verifyOnChain: async () => ({ status: "pending" }),
                    revalidate: noopReval,
                },
            );
            assert.equal(cancelResult.foundOnChain, true);
            assert.equal(cancelResult.payout.status, "confirming");
            assert.equal(cancelResult.payout.opHash, "ooAlreadySentOnChainWeek1");
            assert.equal((await getAllPayouts())["week-1"]?.status, "confirming");

            // Same protection for replace: true on Week 2 when already sent on chain.
            const w2Prepared = await prepareAwardPayout("week-2", adminWallet, {
                scanChain: emptyChain,
                revalidate: noopReval,
                nowMs: () => 1_800_000_200_000,
            });
            const replaceResult = await prepareAwardPayout("week-2", adminWallet, {
                scanChain: emptyChain,
                revalidate: noopReval,
                nowMs: () => 1_800_000_300_000,
                replace: true,
                findOnChain: async () => ({
                    opHash: "ooAlreadySentOnChainWeek2",
                    timestamp: "2027-01-18T14:00:00Z",
                }),
                verifyOnChain: async () => ({ status: "confirmed" }),
            });
            assert.equal(replaceResult.status, "paid");
            assert.equal(replaceResult.opHash, "ooAlreadySentOnChainWeek2");
            assert.equal(replaceResult.transfers.length, w2Prepared.transfers.length);

            // Cancel -> old exported batch later lands on chain -> next prepare detects it and records its op hash.
            for (let d = 15; d <= 21; d++) {
                await saveDrawResult(
                    d,
                    computeDayDraw({
                        day: d,
                        seedBlock: {
                            level: d * 100,
                            hash: `BLMatchOnCh${String(d).padStart(2, "0")}1111111111111111111111111111111111111`,
                            timestamp: `2027-01-${String(d + 1).padStart(2, "0")}T00:00:05Z`,
                        },
                        freeEntries: d === 15 ? [W2] : [],
                    }),
                );
            }
            await savePick("week-3", {
                generator: G1,
                wallet: W2,
                creators: [W2],
                announcement: "Week 3 pick",
                publishedAt: "2027-01-25T12:00:00Z",
            });
            const w3Prepared = await prepareAwardPayout("week-3", adminWallet, {
                scanChain: emptyChain,
                revalidate: noopReval,
                nowMs: () => 1_800_000_400_000,
            });
            const w3Cancelled = await cancelPreparedPayout(
                "week-3",
                "Cancelled before external wallet signed",
                adminWallet,
                {
                    nowMs: () => 1_800_000_450_000,
                    findOnChain: async () => null,
                },
            );
            assert.equal(w3Cancelled.payout.status, "cancelled");

            // External wallet signs the cancelled export afterwards; next prepare catches it on chain.
            const w3AfterLateSign = await prepareAwardPayout("week-3", adminWallet, {
                scanChain: emptyChain,
                revalidate: noopReval,
                nowMs: () => 1_800_000_500_000,
                findOnChain: async (args) => {
                    assert.equal(args.sinceIso, w3Prepared.preparedAt);
                    return {
                        opHash: "ooLateSignedAfterCancelWeek3",
                        timestamp: "2027-01-25T15:00:00Z",
                    };
                },
                verifyOnChain: async () => ({ status: "pending" }),
            });
            assert.equal(w3AfterLateSign.status, "confirming");
            assert.equal(w3AfterLateSign.opHash, "ooLateSignedAfterCancelWeek3");
        } finally {
            if (prevPayout === undefined) delete process.env.GENUARY_PAYOUT_WALLET;
            else process.env.GENUARY_PAYOUT_WALLET = prevPayout;
            if (prevAdmin === undefined) delete process.env.ALEATORY_ADMIN_ADDRESS;
            else process.env.ALEATORY_ADMIN_ADDRESS = prevAdmin;
            resetAdminStoreForTesting();
        }
    });

    await test("forfeit moves prize to next unclosed day or grand prize, and declined grand prize carries Day 31 rollover to next payout", async () => {
        resetAdminStoreForTesting();
        const noopReval = async () => {};
        const emptyChain = async () => ({
            factories: [],
            publishedEntries: [],
            eligibleEntries: [],
        });
        try {
            const sb1 = {
                level: 1001,
                hash: "BLForf01111111111111111111111111111111111111111111",
                timestamp: "2027-01-02T00:00:05Z",
            };
            const d1 = computeDayDraw({ day: 1, seedBlock: sb1, freeEntries: [W2] });
            await saveDrawResult(1, d1);

            const { forfeit: f1 } = await forfeitDayPrize({
                day: 1,
                category: "unclaimed",
                reason: "Unclaimed after 14 days",
                actor: W1,
                deps: {
                    revalidate: noopReval,
                    now: () => new Date("2027-01-16T12:00:00Z"),
                },
            });
            assert.deepEqual(f1.destination, { kind: "day", day: 2 });
            assert.equal(
                (await getAllDrawResults())[1]?.forfeit?.reason,
                "Unclaimed after 14 days",
            );

            const sb2 = {
                level: 2001,
                hash: "BLForf02111111111111111111111111111111111111111111",
                timestamp: "2027-01-03T00:00:05Z",
            };
            const allForfeits = Object.values(await getAllForfeits());
            const d2 = computeDayDraw({
                day: 2,
                seedBlock: sb2,
                freeEntries: [W3],
                priorResults: [(await getAllDrawResults())[1]],
                forfeits: allForfeits,
            });
            assert.equal(d2.winner, W3);
            assert.equal(d2.prizeTez, 62);
            await saveDrawResult(2, d2);

            for (let d = 3; d <= 31; d++) {
                await saveDrawResult(
                    d,
                    computeDayDraw({
                        day: d,
                        seedBlock: {
                            level: d * 1000,
                            hash: `BLForf${String(d).padStart(2, "0")}111111111111111111111111111111111111111111`,
                            timestamp: `2027-01-${String(Math.min(31, d)).padStart(2, "0")}T23:59:59Z`,
                        },
                        freeEntries: d === 31 ? [] : [W2],
                    }),
                );
            }
            const day31 = (await getAllDrawResults())[31];
            assert.deepEqual(day31.rolledTo, { kind: "grand", amountTez: 31 });

            const { forfeit: f30 } = await forfeitDayPrize({
                day: 30,
                category: "ineligible",
                reason: "Confirmed ineligible wallet",
                actor: W1,
                deps: {
                    revalidate: noopReval,
                    now: () => new Date("2027-02-02T12:00:00Z"),
                },
            });
            assert.deepEqual(f30.destination, { kind: "grand" });

            await savePick("grand", {
                generator: "",
                wallet: "",
                announcement: "Jury declined to award a grand prize this year.",
                publishedAt: "2027-02-08T12:00:00Z",
                declined: true,
            });
            await savePick("week-4", {
                generator: G1,
                wallet: W3,
                creators: [W3],
                announcement: "Week 4 pick",
                publishedAt: "2027-02-04T12:00:00Z",
            });

            const grandSchedule = findAwardSchedule("grand")!;
            assert.equal(
                checkAwardPayoutReadiness(grandSchedule, await getAllDrawResults(), {
                    grand: {
                        generator: "",
                        wallet: "",
                        announcement: "Declined",
                        publishedAt: "2027-02-08T12:00:00Z",
                        declined: true,
                    },
                }).ready,
                false,
            );

            const carryover = getPendingGrandCarryoverTez(
                await getAllDrawResults(),
                {
                    grand: {
                        generator: "",
                        wallet: "",
                        announcement: "Declined",
                        publishedAt: "2027-02-08T12:00:00Z",
                        declined: true,
                    },
                },
                await getAllPayouts(),
                Object.values(await getAllForfeits()),
            );
            assert.equal(carryover, 62);

            const week4Prepared = await prepareAwardPayout("week-4", W1, {
                scanChain: emptyChain,
                revalidate: noopReval,
                nowMs: () => 1_800_000_000_000,
            });
            assert.equal(week4Prepared.includesGrandCarryoverTez, 62);
            const week4PickTransfer = week4Prepared.transfers.find((t) => t.kind === "weekly");
            assert.equal(week4PickTransfer?.amountTez, 250 + 62);
            assert.equal(
                week4Prepared.transfers.some((t) => t.kind === "daily" && t.day === 30),
                false,
            );
            assert.equal(
                getPendingGrandCarryoverTez(
                    await getAllDrawResults(),
                    {
                        grand: {
                            generator: "",
                            wallet: "",
                            announcement: "Declined",
                            publishedAt: "2027-02-08T12:00:00Z",
                            declined: true,
                        },
                    },
                    await getAllPayouts(),
                    Object.values(await getAllForfeits()),
                ),
                0,
            );

            const grandAwarded = computeServerAwardTransfers(
                grandSchedule,
                await getAllDrawResults(),
                {
                    grand: {
                        generator: G1,
                        wallet: W3,
                        creators: [W3],
                        announcement: "Grand winner",
                        publishedAt: "2027-02-08T12:00:00Z",
                    },
                },
                [],
                Object.values(await getAllForfeits()),
            );
            assert.equal(grandAwarded[0]?.amountTez, 1000 + 62);
        } finally {
            resetAdminStoreForTesting();
        }
    });

    await test("juror exclusions cover the event from its start, keep full multi-period history and preserve console entries for the same wallet", async () => {
        resetAdminStoreForTesting();
        try {
            await addJuror(W2, "2027-01-03T12:00:00Z");
            assert.deepEqual(await getJurors(), [W2]);
            assert.equal((await getJurorEntries())[W2]?.addedAt, "2027-01-03T12:00:00Z");

            // A juror added mid-event is out of every daily draw, including days before they joined.
            assert.equal((await getEffectiveIneligibleSet("2027-01-02T01:00:00Z")).has(W2), true);
            assert.equal((await getEffectiveIneligibleSet("2027-01-04T01:00:00Z")).has(W2), true);

            await removeJuror(W2, "Finished term", "2027-01-10T00:00:00Z");
            assert.deepEqual(await getJurors(), []);
            assert.equal((await getJurorEntries())[W2]?.removedReason, "Finished term");
            assert.equal((await getEffectiveIneligibleSet("2027-01-04T01:00:00Z")).has(W2), true);
            assert.equal((await getEffectiveIneligibleSet("2027-01-11T01:00:00Z")).has(W2), false);

            // Re-adding juror appends period 2 without erasing period 1.
            await addJuror(W2, "2027-01-15T00:00:00Z");
            assert.equal((await getJurorEntries())[W2]?.periods?.length, 2);
            assert.equal((await getEffectiveIneligibleSet("2027-01-04T01:00:00Z")).has(W2), true);
            assert.equal((await getEffectiveIneligibleSet("2027-01-11T01:00:00Z")).has(W2), false);
            assert.equal((await getEffectiveIneligibleSet("2027-01-16T01:00:00Z")).has(W2), true);

            // Console entry for the same wallet coexists alongside juror periods.
            await saveIneligibleAddition(W2, "Committee member", "2027-01-11T00:00:00Z");
            await markIneligibleRemoved(W2, "Left committee", "2027-01-13T00:00:00Z");
            const effective = await getEffectiveIneligibleEntries();
            assert.equal(
                effective.filter((e) => e.address === W2 && e.source === "juror").length,
                2,
            );
            assert.equal(
                effective.filter((e) => e.address === W2 && e.source === "console").length,
                1,
            );
            assert.equal((await getEffectiveIneligibleSet("2027-01-12T00:00:00Z")).has(W2), true);
            assert.equal((await getEffectiveIneligibleSet("2027-01-14T00:00:00Z")).has(W2), false);
            assert.equal((await getEffectiveIneligibleSet("2027-01-16T01:00:00Z")).has(W2), true);
        } finally {
            resetAdminStoreForTesting();
        }
    });

    await test("Collector's Cup payout: gated by finalize + eligibility, uses CUP_PAYOUT_WALLET apart from GENUARY_PAYOUT_WALLET, verifies sender/amount, and supports forfeit pass", async () => {
        resetAdminStoreForTesting();
        const prevGenuaryWallet = process.env.GENUARY_PAYOUT_WALLET;
        const prevCupWallet = process.env.CUP_PAYOUT_WALLET;
        const prevAdmin = process.env.ALEATORY_ADMIN_ADDRESS;
        const noopReval = async () => {};
        const emptyChain = async () => ({
            factories: [],
            publishedEntries: [],
            eligibleEntries: [],
        });
        const settledEnd = async () => ({
            settled: true as const,
            seedBlock: {
                level: 9000,
                hash: "BLCupEnd1111111111111111111111111111111111111111111",
                timestamp: "2027-02-01T00:00:05Z",
            },
            headLevel: 9005,
        });
        const sampleCount = computeCollectorsCup({
            stateLevel: 8999,
            generators: [{ address: G1, name: "Gen1", creators: [W1] }],
            transactions: [
                {
                    wallet: W2,
                    generator: G1,
                    tokenId: "0",
                    kind: "mint",
                    amountMutez: "5000000",
                    feesMutez: "2000",
                    opHash: "ooCupTestA11111111111111111111111111111111111111111",
                    opId: 10,
                    timestamp: "2027-01-05T00:00:00Z",
                    level: 8100,
                },
                {
                    wallet: W3,
                    generator: G1,
                    tokenId: "1",
                    kind: "mint",
                    amountMutez: "3000000",
                    feesMutez: "2000",
                    opHash: "ooCupTestB11111111111111111111111111111111111111111",
                    opId: 11,
                    timestamp: "2027-01-06T00:00:00Z",
                    level: 8200,
                },
            ],
        });

        const ART_POOL_WALLET = "tz1burnburnburnburnburnburnburjAYjjX";
        const CUP_WALLET = "tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx";

        try {
            process.env.ALEATORY_ADMIN_ADDRESS = W1;
            process.env.GENUARY_PAYOUT_WALLET = ART_POOL_WALLET;
            process.env.CUP_PAYOUT_WALLET = "not-a-wallet";

            // Invalid CUP_PAYOUT_WALLET returns error and never falls back.
            const invalidCfg = getCupPayoutWalletConfig();
            assert.equal(invalidCfg.address, "");
            assert.ok(invalidCfg.error?.includes("CUP_PAYOUT_WALLET"));

            process.env.CUP_PAYOUT_WALLET = CUP_WALLET;
            assert.equal(getCupPayoutWalletConfig().address, CUP_WALLET);

            // 1. Refused before finalize.
            assert.equal(checkCupPayoutReadiness(null).ready, false);
            await assert.rejects(
                () => prepareAwardPayout("cup", W1, { revalidate: noopReval }),
                /Finalize the Collector's Cup/,
            );

            // 2. Finalize freezes result at stateLevel 8999.
            const frozen = await finalizeCollectorsCup(W1, {
                checkFinality: settledEnd,
                computeCup: async () => sampleCount,
                revalidate: noopReval,
                now: () => new Date("2027-02-01T00:10:00Z"),
            });
            assert.equal(frozen.finalized, true);
            assert.equal(frozen.stateLevel, 8999);
            assert.equal(activeCupWinner(frozen)?.wallet, W2);

            // 3. The payout is ready as soon as the count is finalized: the prize goes straight to the winner.
            assert.equal(checkCupPayoutReadiness(frozen).ready, true);
            assert.equal(checkCupPayoutReadiness(frozen).winnerWallet, W2);

            // 4. Reopen works before payout is prepared, then re-finalize.
            await reopenCollectorsCup("Rechecking link", W1, { revalidate: noopReval });
            assert.equal(await getCupFinalResult(), null);
            await finalizeCollectorsCup(W1, {
                checkFinality: settledEnd,
                computeCup: async () => sampleCount,
                revalidate: noopReval,
                now: () => new Date("2027-02-01T00:15:00Z"),
            });

            // 5. Pass to next wallet moves winner from W2 -> W3.
            const passed = await passCupWinnerToNext("Winner found ineligible", W1, {
                revalidate: noopReval,
                now: () => new Date("2027-02-22T00:00:00Z"),
            });
            assert.equal(passed.nextWinner, W3);
            assert.equal(activeCupWinner(passed.result)?.wallet, W3);

            // 6. Cup payout uses CUP_PAYOUT_WALLET (400 tez to W3), while Week 1 uses GENUARY_PAYOUT_WALLET!
            const cupPrepared = await prepareAwardPayout("cup", W1, {
                revalidate: noopReval,
                nowMs: () => 1_800_000_000_000,
            });
            assert.equal(cupPrepared.payoutWallet, CUP_WALLET);
            assert.equal(cupPrepared.externalSigning, true);
            assert.equal(cupPrepared.transfers.length, 1);
            assert.equal(cupPrepared.transfers[0].recipient, W3);
            assert.equal(cupPrepared.transfers[0].amountMutez, CUP_PRIZE_MUTEZ);

            // Reopen is refused once a Cup payout is prepared.
            await assert.rejects(
                () => reopenCollectorsCup("Too late", W1, { revalidate: noopReval }),
                /Cannot reopen/,
            );

            // Prepare a weekly Art on Tezos payout alongside it and verify separate wallets.
            for (let d = 1; d <= 7; d++) {
                await saveDrawResult(
                    d,
                    computeDayDraw({
                        day: d,
                        seedBlock: {
                            level: 5000 + d,
                            hash: `BLWeek${d}111111111111111111111111111111111111111111`,
                            timestamp: `2027-01-0${d + 1}T00:00:01Z`,
                        },
                        factories: [],
                        publishedEntries: [],
                        freeEntries: [
                            {
                                address: W2,
                                workUrl: "https://example.com",
                                receivedAt: `2027-01-0${d}T12:00:00Z`,
                            },
                        ],
                        blockedAddresses: new Set(),
                        ineligibleAddresses: new Set(),
                        priorResults: [],
                    }),
                );
            }
            await savePick("week-1", {
                generator: G1,
                wallet: W2,
                creators: [W2],
                announcement: "Week 1",
                publishedAt: "2027-01-11T00:00:00Z",
            });
            const week1Prepared = await prepareAwardPayout("week-1", W1, {
                scanChain: emptyChain,
                revalidate: noopReval,
                nowMs: () => 1_800_000_000_000,
            });
            assert.equal(week1Prepared.payoutWallet, ART_POOL_WALLET);
            assert.notEqual(week1Prepared.payoutWallet, cupPrepared.payoutWallet);

            // 7. Confirmation refused when sender is GENUARY_PAYOUT_WALLET (wrong wallet) or amount != 400 tez.
            await assert.rejects(
                () =>
                    recordPreparedPayout(
                        "cup",
                        "ooWrongSender1111111111111111111111111111111111111",
                        W1,
                        {
                            revalidate: noopReval,
                            verifyOnChain: async ({ expectedSender, expectedTransfers }) =>
                                verifyPayoutOperationOnChain({
                                    opHash: "ooWrongSender1111111111111111111111111111111111111",
                                    expectedSender,
                                    expectedTransfers,
                                    fetcher: async () =>
                                        [
                                            {
                                                status: "applied",
                                                sender: { address: ART_POOL_WALLET },
                                                target: { address: W3 },
                                                amount: CUP_PRIZE_MUTEZ,
                                            },
                                        ] as never,
                                }),
                        },
                    ),
                /Operation doesn't match/,
            );
            assert.equal((await getAllPayouts()).cup?.status, "needs-review");

            // Clear mismatch and test wrong amount (399 tez instead of 400 tez).
            await resolveNeedsReviewPayout("cup", "clear", "Wrong sender op", W1, {
                revalidate: noopReval,
            });
            await prepareAwardPayout("cup", W1, {
                revalidate: noopReval,
                nowMs: () => 1_800_000_000_000,
            });
            await assert.rejects(
                () =>
                    recordPreparedPayout(
                        "cup",
                        "ooWrongAmt1111111111111111111111111111111111111111",
                        W1,
                        {
                            revalidate: noopReval,
                            verifyOnChain: async ({ expectedSender, expectedTransfers }) =>
                                verifyPayoutOperationOnChain({
                                    opHash: "ooWrongAmt1111111111111111111111111111111111111111",
                                    expectedSender,
                                    expectedTransfers,
                                    fetcher: async () =>
                                        [
                                            {
                                                status: "applied",
                                                sender: { address: CUP_WALLET },
                                                target: { address: W3 },
                                                amount: 399_000_000,
                                            },
                                        ] as never,
                                }),
                        },
                    ),
                /Operation doesn't match/,
            );

            // Clear and confirm valid 400 tez transfer from CUP_WALLET to W3 -> paid!
            await resolveNeedsReviewPayout("cup", "clear", "Retry with exact 400 tez", W1, {
                revalidate: noopReval,
            });
            await prepareAwardPayout("cup", W1, {
                revalidate: noopReval,
                nowMs: () => 1_800_000_000_000,
            });
            const paid = await recordPreparedPayout(
                "cup",
                "ooCupValidPaid1111111111111111111111111111111111111",
                W1,
                {
                    revalidate: noopReval,
                    verifyOnChain: async ({ expectedSender, expectedTransfers }) =>
                        verifyPayoutOperationOnChain({
                            opHash: "ooCupValidPaid1111111111111111111111111111111111111",
                            expectedSender,
                            expectedTransfers,
                            fetcher: async () =>
                                [
                                    {
                                        status: "applied",
                                        sender: { address: CUP_WALLET },
                                        target: { address: W3 },
                                        amount: CUP_PRIZE_MUTEZ,
                                    },
                                ] as never,
                        }),
                },
            );
            assert.equal(paid.status, "paid");
            assert.equal(paid.opHash, "ooCupValidPaid1111111111111111111111111111111111111");
        } finally {
            if (prevGenuaryWallet === undefined) delete process.env.GENUARY_PAYOUT_WALLET;
            else process.env.GENUARY_PAYOUT_WALLET = prevGenuaryWallet;
            if (prevCupWallet === undefined) delete process.env.CUP_PAYOUT_WALLET;
            else process.env.CUP_PAYOUT_WALLET = prevCupWallet;
            if (prevAdmin === undefined) delete process.env.ALEATORY_ADMIN_ADDRESS;
            else process.env.ALEATORY_ADMIN_ADDRESS = prevAdmin;
            resetAdminStoreForTesting();
        }
    });

    await test("passCupWinnerToNext uses CAS so concurrent forfeits never overwrite each other", async () => {
        resetAdminStoreForTesting();
        const noopReval = async () => {};
        try {
            const count = {
                windowStartIso: "2027-01-01T00:00:00.000Z",
                windowEndIso: "2027-02-01T00:00:00.000Z",
                stateLevel: 999999,
                inputsHash: "abc123",
                standings: [
                    {
                        rank: 1,
                        wallet: W2,
                        totalMutez: "50000000",
                        countedCount: 2,
                        reachedAt: "2027-01-10T00:00:00Z",
                        reachedOpId: 10,
                    },
                    {
                        rank: 2,
                        wallet: W3,
                        totalMutez: "30000000",
                        countedCount: 1,
                        reachedAt: "2027-01-11T00:00:00Z",
                        reachedOpId: 11,
                    },
                ],
                counted: [],
                excluded: [],
                chainLinks: [],
            };
            await finalizeCollectorsCup(W1, {
                checkFinality: async () => ({
                    settled: true as const,
                    headLevel: 1000010,
                    seedBlock: {
                        level: 1000000,
                        hash: "BLCupCas1111111111111111111111111111111111111111111",
                        timestamp: "2027-02-01T00:00:05Z",
                    },
                }),
                computeCup: async () => count,
                revalidate: noopReval,
            });

            // Start a forfeit of W2, pause before the CAS write, and run another forfeit concurrently.
            let injectedPass = false;
            await assert.rejects(
                () =>
                    passCupWinnerToNext("W2 found ineligible", W1, {
                        revalidate: noopReval,
                        beforeWrite: async () => {
                            if (!injectedPass) {
                                injectedPass = true;
                                await passCupWinnerToNext("W2 did not respond", W1, {
                                    revalidate: noopReval,
                                });
                            }
                        },
                    }),
                /active Collector's Cup winner changed/,
            );

            // Stored final result keeps exactly the one forfeit that landed first (active winner W3).
            const stored = await getCupFinalResult();
            assert.ok(stored);
            assert.equal(stored.forfeits?.length, 1);
            assert.equal(stored.forfeits?.[0]?.wallet, W2);
            assert.equal(activeCupWinner(stored)?.wallet, W3);
        } finally {
            resetAdminStoreForTesting();
        }
    });

    await test("Cup console API route files all enforce admin session auth before mutating state", async () => {
        const { readFileSync } = await import("node:fs");
        const cupRoutes = [
            "src/app/api/genuary/cup/ineligible/route.ts",
            "src/app/api/genuary/cup/links/route.ts",
            "src/app/api/genuary/cup/disqualified/route.ts",
            "src/app/api/genuary/cup/excluded/route.ts",
            "src/app/api/genuary/cup/finalize/route.ts",
            "src/app/api/genuary/cup/winner/route.ts",
            "src/app/api/genuary/cup/refresh/route.ts",
        ];
        for (const relPath of cupRoutes) {
            const src = readFileSync(relPath, "utf8");
            assert.ok(
                src.includes("getSessionFromCookies"),
                `${relPath} must check getSessionFromCookies`,
            );
            assert.ok(
                src.includes('session.role !== "admin"'),
                `${relPath} must enforce admin role`,
            );
            assert.ok(src.includes("status: 403"), `${relPath} must return 403 for non-admin`);
        }
    });

    await test("read-only themes load from genuary-themes.json with Piero's Day 1 theme and no write routes", async () => {
        const { existsSync, readFileSync } = await import("node:fs");
        try {
            const prompts = await getAllPrompts();
            assert.equal(Object.keys(prompts).length, 31);
            for (let d = 1; d <= 31; d++) {
                assert.ok(prompts[d]?.title.trim(), `Day ${d} title must be non-empty`);
            }
            assert.deepEqual(prompts[1], {
                title: "One color, one shape",
                inMemoryOf: "Piero",
                alsoAccepted: "No AI could do this",
            });
            assert.equal(prompts[22]?.title, "Things I don\u2019t understand");

            assert.equal(getThemesPublished(), true);

            setThemesPublishedForTesting(false);
            assert.equal(getThemesPublished(), false);

            assert.equal(existsSync("src/app/api/genuary/prompts/route.ts"), false);
            assert.equal(existsSync("src/app/api/genuary/prompts/publish/route.ts"), false);
            const stateSrc = readFileSync("src/app/api/genuary/state/route.ts", "utf8");
            assert.ok(stateSrc.includes("getThemesPublished"));
            assert.ok(stateSrc.includes("themesPublished"));
        } finally {
            resetAdminStoreForTesting();
        }
    });

    console.log(
        failures === 0
            ? "\nAll Admin Genuary 2027 safety checks passed.\n"
            : `\n${failures} failure(s).\n`,
    );
    process.exit(failures === 0 ? 0 : 1);
}

void run();
