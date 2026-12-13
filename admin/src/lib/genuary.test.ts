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
import { verifyPayoutOperationOnChain } from "./genuary-chain";
import { computeDayDraw } from "./genuary-draw-core.mjs";
import {
    OperationError,
    PAYOUT_PREPARE_TTL_MS,
    executeAtomicCloseDay,
    prepareAwardPayout,
    recordPreparedPayout,
    resolveNeedsReviewPayout,
    validateFreeEntryReceivedAt,
} from "./genuary-ops";
import { checkAwardPayoutReadiness, findAwardSchedule } from "./genuary-rules";
import {
    addJuror,
    getAllDrawResults,
    getAllFreeEntries,
    getAllPayouts,
    mutateDayFreeEntries,
    removeJuror,
    resetAdminStoreForTesting,
    saveDrawResult,
    savePick,
} from "./genuary-store";

const W1 = "tz1VSUr8wwNhLAzempoch5d6hLRiTh8Cjcjb";
const W2 = "tz1aSkwEot3L2kmUvcoxzjMomb9mvBNuzFK6";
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
        const prevCtx = process.env.CONTEXT;
        const prevSecret = process.env.ADMIN_SESSION_SECRET;
        try {
            delete process.env.ADMIN_SESSION_SECRET;
            process.env.CONTEXT = "production";
            assert.throws(() => assertAdminSessionSecret(), /ADMIN_SESSION_SECRET/);

            delete process.env.CONTEXT;
            (process.env as Record<string, string | undefined>).NODE_ENV = "production";
            assert.throws(() => assertAdminSessionSecret(), /ADMIN_SESSION_SECRET/);

            process.env.ADMIN_SESSION_SECRET = "super-secret-value";
            assert.doesNotThrow(() => assertAdminSessionSecret());
        } finally {
            (process.env as Record<string, string | undefined>).NODE_ENV = prevNode;
            if (prevCtx === undefined) delete process.env.CONTEXT;
            else process.env.CONTEXT = prevCtx;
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

    await test("atomic Close day: entry added during close rejected, two simultaneous closes yield one winner, failed computation unlocks day", async () => {
        resetAdminStoreForTesting();
        const prevDate = process.env.GENUARY_REHEARSAL_DATE;
        try {
            process.env.GENUARY_REHEARSAL_DATE = "2027-01-02T01:00:00Z";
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
            if (prevDate === undefined) delete process.env.GENUARY_REHEARSAL_DATE;
            else process.env.GENUARY_REHEARSAL_DATE = prevDate;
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

    console.log(
        failures === 0
            ? "\nAll Admin Genuary 2027 safety checks passed.\n"
            : `\n${failures} failure(s).\n`,
    );
    process.exit(failures === 0 ? 0 : 1);
}

void run();
