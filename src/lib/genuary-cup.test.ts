/**
 * Genuary 2027 Collector's Cup core, CLI script, visibility, clock route,
 * and public changes log tests.
 *
 * Run: npx tsx src/lib/genuary-cup.test.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GET as getClockRoute } from "@/app/api/genuary/clock/route";
import { metadata as cupPageMetadata } from "@/app/genuary/cup/page";
import GenuaryCupRulesPage, { metadata as cupRulesMetadata } from "@/app/genuary/cup/rules/page";
import GenuaryRulesPage from "@/app/genuary/rules/page";
import { CollectorsCupBand } from "@/components/genuary/CollectorsCupBand";
import { CollectorsCupStrip } from "@/components/genuary/CollectorsCupStrip";
import { PrizeBand } from "@/components/genuary/PrizeBand";
import { PrizesSection } from "@/components/genuary/PrizesSection";
import { CupPodium } from "@/components/genuary/CupPodium";
import { JuryPicks } from "@/components/genuary/JuryPicks";
import { GenuaryHero } from "@/components/genuary/GenuaryHero";
import { applyGenuaryPrefill, GENUARY, GENUARY_AWARDS, genuaryPrefillDay } from "./genuary";
import { resetCupStandingsCacheForTesting, resolveCachedCupStandings } from "./genuary-cup-chain";
import {
    activeCupWinner,
    canonicalWalletPairKey,
    compareCupResults,
    computeCollectorsCup,
    computeCupInputsHash,
    CUP_PRIZE_MUTEZ,
    CUP_PRIZE_TEZ,
    cupAnnounceDateIso,
    type CupConsoleInputs,
    type CupCountResult,
    type CupFinalResult,
    type CupGeneratorInput,
    type CupRawTransaction,
} from "./genuary-cup-core.mjs";
import {
    cupRace,
    getCupWindowDates,
    isCupUnread,
    isCupVisible,
    isRulesVisible,
    isWrappedOpen,
} from "./genuary-cup-visibility";
import { appendAuditLog, getPublicChangesLog, resetGenuaryStoreForTesting } from "./genuary-store";
import { shortAddress } from "./utils";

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

const W_ALICE = "tz1VSUr8wwNhLAzempoch5d6hLRiTh8Cjcjb";
const W_BOB = "tz1aSkwEot3L2kmUvcoxzjMomb9mvBNuzFK6";
const W_CAROL = "tz1burnburnburnburnburnburnburjAYjjX";
const W_DAVE = "tz1gjaF81ZRRvdzjobyfVNsAeSC6PScjfQwN";
const W_EVE = "tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx";
const W_CREATOR = "tz1WnfXMPaNTBmH7DBPwqCWs9cPDJdkxuZgg";
const W_ADMIN2 = "tz1faswCTDciRzE4oJ9jn2Vm2dvjeyA9fUzU";
const W_CONTRACT = "KT1HTY5RFTUai5K2Bh2LVySQvSid9Mx2dP4J";

const G_ONE = "KT1CnuwWCTdGRcLJXT2pX8RXCogiht9cAJm3";
const G_TWO = "KT1QwCe5eY8SnvWKpg7foZ7pMvNmxikFZ9wR";
const G_BLOCKED = "KT1E7wraYc1cgywqDQX2KGMNF4TbCADsHVL9";

const MKT_ONE = "KT1WKramnP9H21PtuhGXHRbPp7d3Qa7m4gPS";

async function run() {
    console.log("\nGenuary 2027 Collector's Cup\n");

    await test("counted kinds (mint, buy, accepted offer) sum price + per-content fees and handle batch content indices", () => {
        const generators: CupGeneratorInput[] = [
            { address: G_ONE, name: "Orbit", creators: [W_CREATOR] },
        ];
        // Two transactions share one batch opHash: content 0 counts with only its own fee;
        // content 1 is excluded via opHash:1 without touching content 0.
        const txs: CupRawTransaction[] = [
            {
                wallet: W_ALICE,
                generator: G_ONE,
                tokenId: "0",
                kind: "mint",
                amountMutez: "2100000", // 2 tez price + 0.1 tez render fee
                feesMutez: "4500",
                opHash: "ooBatch11111111111111111111111111111111111111111111",
                opId: 100,
                contentIndex: 0,
                timestamp: "2027-01-02T10:00:00Z",
                level: 1000,
                status: "applied",
            },
            {
                wallet: W_ALICE,
                generator: G_ONE,
                tokenId: "1",
                kind: "mint",
                amountMutez: "2100000",
                feesMutez: "4200",
                opHash: "ooBatch11111111111111111111111111111111111111111111",
                opId: 101,
                contentIndex: 1,
                timestamp: "2027-01-02T10:00:00Z",
                level: 1000,
                status: "applied",
            },
            {
                wallet: W_ALICE,
                generator: G_ONE,
                tokenId: "2",
                kind: "buy",
                amountMutez: "5000000",
                feesMutez: "3100",
                seller: W_BOB,
                marketplace: MKT_ONE,
                opHash: "ooBuy1111111111111111111111111111111111111111111111",
                opId: 102,
                contentIndex: 0,
                timestamp: "2027-01-05T12:00:00Z",
                level: 1100,
                status: "applied",
            },
            {
                // Offer placed earlier, accepted at Jan 10 -> counted at acceptance block with make_offer fees.
                wallet: W_ALICE,
                generator: G_ONE,
                tokenId: "3",
                kind: "offer",
                amountMutez: "3000000",
                feesMutez: "2900",
                seller: W_CAROL,
                marketplace: MKT_ONE,
                offerOpHash: "ooMakeOffer1111111111111111111111111111111111111111",
                opHash: "ooAcceptOffer11111111111111111111111111111111111111",
                opId: 103,
                contentIndex: 0,
                timestamp: "2027-01-10T08:00:00Z",
                level: 1200,
                status: "applied",
            },
            {
                // Failed operation is ignored completely.
                wallet: W_ALICE,
                generator: G_ONE,
                tokenId: "4",
                kind: "mint",
                amountMutez: "99000000",
                feesMutez: "5000",
                opHash: "ooFailed1111111111111111111111111111111111111111111",
                opId: 104,
                contentIndex: 0,
                timestamp: "2027-01-11T08:00:00Z",
                level: 1250,
                status: "failed",
            },
        ];

        const res = computeCollectorsCup({
            generators,
            transactions: txs,
            consoleInputs: {
                excluded: [
                    {
                        opHash: "ooBatch11111111111111111111111111111111111111111111",
                        contentIndex: 1,
                        reason: "Test exclusion of second batch item",
                    },
                ],
            },
        });

        assert.equal(CUP_PRIZE_TEZ, 400);
        assert.equal(CUP_PRIZE_MUTEZ, 400_000_000);
        assert.equal(res.counted.length, 3);
        assert.equal(res.excluded.length, 1);
        assert.equal(res.excluded[0].code, "excluded");
        assert.equal(
            res.excluded[0].reason,
            "Excluded by Aleatory: Test exclusion of second batch item",
        );
        assert.equal(res.standings.length, 1);
        assert.equal(res.standings[0].wallet, W_ALICE);
        // 2104500 + 5003100 + 3002900 = 10110500
        assert.equal(res.standings[0].totalMutez, "10110500");
        assert.equal(res.standings[0].countedCount, 3);
        assert.equal(res.standings[0].reachedAt, "2027-01-10T08:00:00.000Z");
        assert.equal(res.standings[0].reachedOpId, 103);
    });

    await test("every exclusion code, sold-back pair, bidirectional + console links, mid-window admin, blocklisted generator, and dated periods", () => {
        const generators: CupGeneratorInput[] = [
            {
                address: G_ONE,
                name: "GenOne",
                creators: [W_CREATOR],
                windowAdmins: [W_ADMIN2], // received admin role mid-window
            },
            {
                address: G_TWO,
                name: "GenTwo",
                creators: [W_CREATOR],
            },
            {
                address: G_BLOCKED,
                name: "BlockedGen",
                creators: [W_CREATOR],
                blocklisted: true,
            },
        ];

        const consoleInputs: CupConsoleInputs = {
            blocklist: [{ address: G_BLOCKED, reason: "Broken metadata", source: "console" }],
            genuaryIneligible: [
                // Juror active during Jan 5..Jan 10 -> overlaps window -> ineligible.
                {
                    address: W_EVE,
                    reason: "Genuary jury member",
                    source: "juror",
                    periods: [
                        { addedAt: "2027-01-05T00:00:00Z", removedAt: "2027-01-10T00:00:00Z" },
                    ],
                },
                // Main-list wallet removed BEFORE window start -> NOT ineligible for Cup.
                {
                    address: W_ALICE,
                    reason: "Temporary hold before Jan",
                    source: "console",
                    periods: [
                        { addedAt: "2026-12-10T00:00:00Z", removedAt: "2026-12-31T23:59:59Z" },
                    ],
                },
            ],
            cupIneligible: [
                // Added AFTER window end -> NOT ineligible for Cup.
                {
                    address: W_ALICE,
                    reason: "Added post window",
                    source: "cup",
                    periods: [{ addedAt: "2027-02-01T00:00:00Z", removedAt: null }],
                },
            ],
            links: [
                // Console link between W_DAVE and W_CAROL.
                {
                    walletA: W_DAVE,
                    walletB: W_CAROL,
                    reason: "Coordinated wallets",
                    addedAt: "2027-01-12T00:00:00Z",
                },
            ],
            disqualified: [
                {
                    address: W_DAVE,
                    reason: "Wash trading ring",
                    addedAt: "2027-01-15T00:00:00Z",
                },
            ],
            excluded: [
                {
                    opHash: "ooManualExcl111111111111111111111111111111111111111",
                    reason: "Flagged by Aleatory",
                },
            ],
        };

        const chainTransfers = [
            // Chain link: creator -> W_BOB (for mint from linked creator test)
            {
                from: W_CREATOR,
                to: W_BOB,
                amountMutez: "1000000",
                opHash: "ooLinkCreatorToBob111111111111111111111111111111111",
                timestamp: "2027-01-02T00:00:00Z",
                level: 100,
                status: "applied",
            },
            // Chain link reverse direction: W_CAROL -> W_ALICE (buyer sent to seller)
            {
                from: W_CAROL,
                to: W_ALICE,
                amountMutez: "500000",
                opHash: "ooLinkCarolToAlice111111111111111111111111111111111",
                timestamp: "2027-01-03T00:00:00Z",
                level: 110,
                status: "applied",
                entrypoint: "default",
            },
        ];

        const txs: CupRawTransaction[] = [
            // 1. blocklisted
            {
                wallet: W_ALICE,
                generator: G_BLOCKED,
                tokenId: "0",
                kind: "mint",
                amountMutez: "1000000",
                feesMutez: "1000",
                opHash: "ooTxBlocklisted111111111111111111111111111111111111",
                opId: 1,
                timestamp: "2027-01-04T00:00:00Z",
                level: 200,
            },
            // 2. contract-sender
            {
                wallet: W_CONTRACT,
                generator: G_ONE,
                tokenId: "1",
                kind: "mint",
                amountMutez: "1000000",
                feesMutez: "1000",
                opHash: "ooTxContract111111111111111111111111111111111111111",
                opId: 2,
                timestamp: "2027-01-04T01:00:00Z",
                level: 201,
            },
            // 3. ineligible (juror during Jan 5..10)
            {
                wallet: W_EVE,
                generator: G_ONE,
                tokenId: "2",
                kind: "mint",
                amountMutez: "1000000",
                feesMutez: "1000",
                opHash: "ooTxIneligible1111111111111111111111111111111111111",
                opId: 3,
                timestamp: "2027-01-04T02:00:00Z",
                level: 202,
            },
            // 4. disqualified
            {
                wallet: W_DAVE,
                generator: G_ONE,
                tokenId: "3",
                kind: "mint",
                amountMutez: "1000000",
                feesMutez: "1000",
                opHash: "ooTxDisq1111111111111111111111111111111111111111111",
                opId: 4,
                timestamp: "2027-01-04T03:00:00Z",
                level: 203,
            },
            // 5. excluded (manual)
            {
                wallet: W_ALICE,
                generator: G_ONE,
                tokenId: "4",
                kind: "mint",
                amountMutez: "1000000",
                feesMutez: "1000",
                opHash: "ooManualExcl111111111111111111111111111111111111111",
                opId: 5,
                timestamp: "2027-01-04T04:00:00Z",
                level: 204,
            },
            // 6. own-generator (mid-window admin W_ADMIN2)
            {
                wallet: W_ADMIN2,
                generator: G_ONE,
                tokenId: "5",
                kind: "mint",
                amountMutez: "1000000",
                feesMutez: "1000",
                opHash: "ooTxOwnMidAdmin111111111111111111111111111111111111",
                opId: 6,
                timestamp: "2027-01-04T05:00:00Z",
                level: 205,
            },
            // 7. self (buyer === seller)
            {
                wallet: W_ALICE,
                generator: G_ONE,
                tokenId: "6",
                kind: "buy",
                seller: W_ALICE,
                amountMutez: "1000000",
                feesMutez: "1000",
                opHash: "ooTxSelf1111111111111111111111111111111111111111111",
                opId: 7,
                timestamp: "2027-01-04T06:00:00Z",
                level: 206,
            },
            // 8a + 8b. sold-back pair (W_BOB -> W_ALICE on token 7, then W_ALICE -> W_BOB on token 7)
            {
                wallet: W_ALICE,
                generator: G_TWO,
                tokenId: "7",
                kind: "buy",
                seller: W_BOB,
                amountMutez: "2000000",
                feesMutez: "1000",
                opHash: "ooTxSoldBackA11111111111111111111111111111111111111",
                opId: 8,
                timestamp: "2027-01-05T06:00:00Z",
                level: 210,
            },
            {
                wallet: W_BOB,
                generator: G_TWO,
                tokenId: "7",
                kind: "offer",
                seller: W_ALICE,
                amountMutez: "2000000",
                feesMutez: "1000",
                opHash: "ooTxSoldBackB11111111111111111111111111111111111111",
                opId: 9,
                timestamp: "2027-01-06T06:00:00Z",
                level: 220,
            },
            // 9a. linked-wallet: mint from linked creator (W_CREATOR -> W_BOB chain link)
            {
                wallet: W_BOB,
                generator: G_ONE,
                tokenId: "8",
                kind: "mint",
                amountMutez: "1000000",
                feesMutez: "1000",
                opHash: "ooTxLinkedMint1111111111111111111111111111111111111",
                opId: 10,
                timestamp: "2027-01-07T06:00:00Z",
                level: 230,
            },
            // 9b. linked-wallet: reverse chain link (W_ALICE buys from W_CAROL; W_CAROL sent tez to W_ALICE)
            {
                wallet: W_ALICE,
                generator: G_ONE,
                tokenId: "9",
                kind: "buy",
                seller: W_CAROL,
                amountMutez: "1000000",
                feesMutez: "1000",
                opHash: "ooTxLinkedReverse1111111111111111111111111111111111",
                opId: 11,
                timestamp: "2027-01-08T06:00:00Z",
                level: 240,
            },
            // 9c. linked-wallet: console link (W_CAROL buys from W_DAVE)
            {
                wallet: W_CAROL,
                generator: G_ONE,
                tokenId: "10",
                kind: "buy",
                seller: W_DAVE,
                amountMutez: "1000000",
                feesMutez: "1000",
                opHash: "ooTxLinkedConsole1111111111111111111111111111111111",
                opId: 12,
                timestamp: "2027-01-09T06:00:00Z",
                level: 250,
            },
            // 10. Clean valid mint by W_ALICE -> counts!
            {
                wallet: W_ALICE,
                generator: G_ONE,
                tokenId: "11",
                kind: "mint",
                amountMutez: "4000000",
                feesMutez: "2000",
                opHash: "ooTxValidAlice1111111111111111111111111111111111111",
                opId: 13,
                timestamp: "2027-01-10T06:00:00Z",
                level: 260,
            },
        ];

        const res = computeCollectorsCup({
            generators,
            transactions: txs,
            chainTransfers,
            consoleInputs,
        });

        assert.equal(res.counted.length, 1);
        assert.equal(res.counted[0].opHash, "ooTxValidAlice1111111111111111111111111111111111111");
        assert.equal(res.standings.length, 1);
        assert.equal(res.standings[0].wallet, W_ALICE);
        assert.equal(res.standings[0].totalMutez, "4002000");

        const codeByHash = new Map(res.excluded.map((e) => [e.opHash, e.code]));
        assert.equal(
            codeByHash.get("ooTxBlocklisted111111111111111111111111111111111111"),
            "blocklisted",
        );
        assert.equal(
            codeByHash.get("ooTxContract111111111111111111111111111111111111111"),
            "contract-sender",
        );
        assert.equal(
            codeByHash.get("ooTxIneligible1111111111111111111111111111111111111"),
            "ineligible",
        );
        assert.equal(
            codeByHash.get("ooTxDisq1111111111111111111111111111111111111111111"),
            "disqualified",
        );
        assert.equal(
            codeByHash.get("ooManualExcl111111111111111111111111111111111111111"),
            "excluded",
        );
        assert.equal(
            codeByHash.get("ooTxOwnMidAdmin111111111111111111111111111111111111"),
            "own-generator",
        );
        assert.equal(codeByHash.get("ooTxSelf1111111111111111111111111111111111111111111"), "self");
        assert.equal(
            codeByHash.get("ooTxSoldBackA11111111111111111111111111111111111111"),
            "sold-back",
        );
        assert.equal(
            codeByHash.get("ooTxSoldBackB11111111111111111111111111111111111111"),
            "sold-back",
        );
        assert.equal(
            codeByHash.get("ooTxLinkedMint1111111111111111111111111111111111111"),
            "linked-wallet",
        );
        assert.equal(
            codeByHash.get("ooTxLinkedReverse1111111111111111111111111111111111"),
            "linked-wallet",
        );
        assert.equal(
            codeByHash.get("ooTxLinkedConsole1111111111111111111111111111111111"),
            "linked-wallet",
        );
        assert.equal(res.chainLinks.length, 2);
    });

    await test("chained links form one participant: trades inside the group are removed and totals merge", () => {
        const generators: CupGeneratorInput[] = [
            { address: G_ONE, name: "GenOne", creators: [W_CREATOR] },
            { address: G_TWO, name: "GenTwo", creators: [W_EVE] },
        ];
        const tx = (
            wallet: string,
            generator: string,
            tokenId: string,
            kind: "mint" | "buy",
            amount: string,
            opId: number,
            day: number,
            seller?: string,
        ): CupRawTransaction => ({
            wallet,
            generator,
            tokenId,
            kind,
            ...(seller ? { seller } : {}),
            amountMutez: amount,
            feesMutez: "0",
            opHash: `ooChain${String(opId).padStart(44, "0")}`,
            opId,
            timestamp: `2027-01-${String(day).padStart(2, "0")}T06:00:00Z`,
            level: 100 + opId,
        });
        const res = computeCollectorsCup({
            generators,
            transactions: [
                tx(W_ALICE, G_ONE, "1", "mint", "5000000", 1, 2),
                tx(W_BOB, G_ONE, "2", "mint", "2000000", 2, 3),
                // Alice -> Bob -> Carol are linked in a chain; Carol buys from Alice.
                tx(W_CAROL, G_ONE, "1", "buy", "9000000", 3, 4, W_ALICE),
                // Dave mints from Eve and sells the piece straight back to Eve.
                tx(W_DAVE, G_TWO, "3", "mint", "7000000", 4, 5),
                tx(W_EVE, G_TWO, "3", "buy", "7500000", 5, 6, W_DAVE),
            ],
            chainTransfers: [
                {
                    from: W_ALICE,
                    to: W_BOB,
                    amountMutez: "1000000",
                    opHash: "ooTransferAB1111111111111111111111111111111111111111",
                    timestamp: "2027-01-01T12:00:00Z",
                    level: 90,
                },
                {
                    from: W_BOB,
                    to: W_CAROL,
                    amountMutez: "1000000",
                    opHash: "ooTransferBC1111111111111111111111111111111111111111",
                    timestamp: "2027-01-01T13:00:00Z",
                    level: 91,
                },
            ],
            consoleInputs: {},
        });

        const codeByOp = new Map(res.excluded.map((e) => [e.opId, e]));
        const chained = codeByOp.get(3);
        assert.equal(chained?.code, "linked-wallet");
        assert.equal((chained?.evidence as { source?: string }).source, "group");
        assert.equal(codeByOp.get(4)?.code, "sold-back");
        assert.equal(codeByOp.get(5)?.code, "own-generator");

        // Alice and Bob stand as one participant under Alice, the bigger spender.
        assert.equal(res.standings.length, 1);
        assert.equal(res.standings[0].wallet, W_ALICE);
        assert.equal(res.standings[0].totalMutez, "7000000");
        assert.equal(res.standings[0].countedCount, 2);
        assert.deepEqual(res.standings[0].linkedWallets, [W_BOB]);
    });

    await test("tie-break ranks earlier reachedAt first, then lower opId", () => {
        const generators: CupGeneratorInput[] = [{ address: G_ONE, creators: [W_CREATOR] }];
        const txs: CupRawTransaction[] = [
            // W_BOB reaches 5_000_000 at 10:00 opId 20
            {
                wallet: W_BOB,
                generator: G_ONE,
                tokenId: "0",
                kind: "mint",
                amountMutez: "5000000",
                feesMutez: "0",
                opHash: "ooTieBob1111111111111111111111111111111111111111111",
                opId: 20,
                timestamp: "2027-01-05T10:00:00Z",
                level: 100,
            },
            // W_ALICE reaches 5_000_000 at same 10:00 but lower opId 15 -> beats W_BOB!
            {
                wallet: W_ALICE,
                generator: G_ONE,
                tokenId: "1",
                kind: "mint",
                amountMutez: "5000000",
                feesMutez: "0",
                opHash: "ooTieAlice11111111111111111111111111111111111111111",
                opId: 15,
                timestamp: "2027-01-05T10:00:00Z",
                level: 100,
            },
            // W_CAROL reaches 5_000_000 earlier at 09:00 -> beats both!
            {
                wallet: W_CAROL,
                generator: G_ONE,
                tokenId: "2",
                kind: "mint",
                amountMutez: "5000000",
                feesMutez: "0",
                opHash: "ooTieCarol11111111111111111111111111111111111111111",
                opId: 99,
                timestamp: "2027-01-05T09:00:00Z",
                level: 95,
            },
        ];
        const res = computeCollectorsCup({ generators, transactions: txs });
        assert.deepEqual(
            res.standings.map((s) => s.wallet),
            [W_CAROL, W_ALICE, W_BOB],
        );
        assert.deepEqual(
            res.standings.map((s) => s.rank),
            [1, 2, 3],
        );
    });

    await test("window edges include 00:00:00 start, exclude 00:00:00 end, and follow rehearsal window", () => {
        const generators: CupGeneratorInput[] = [{ address: G_ONE, creators: [W_CREATOR] }];
        const prod = computeCollectorsCup({
            generators,
            transactions: [
                {
                    wallet: W_ALICE,
                    generator: G_ONE,
                    tokenId: "0",
                    kind: "mint",
                    amountMutez: "1000000",
                    feesMutez: "0",
                    opHash: "ooBefore1111111111111111111111111111111111111111111",
                    opId: 1,
                    timestamp: "2026-12-31T23:59:59Z",
                    level: 1,
                },
                {
                    wallet: W_ALICE,
                    generator: G_ONE,
                    tokenId: "1",
                    kind: "mint",
                    amountMutez: "1000000",
                    feesMutez: "0",
                    opHash: "ooAtStart111111111111111111111111111111111111111111",
                    opId: 2,
                    timestamp: "2027-01-01T00:00:00Z",
                    level: 2,
                },
                {
                    wallet: W_ALICE,
                    generator: G_ONE,
                    tokenId: "2",
                    kind: "mint",
                    amountMutez: "1000000",
                    feesMutez: "0",
                    opHash: "ooAtEnd11111111111111111111111111111111111111111111",
                    opId: 3,
                    timestamp: "2027-02-01T00:00:00Z",
                    level: 3,
                },
            ],
        });
        assert.equal(prod.counted.length, 1);
        assert.equal(prod.counted[0].opHash, "ooAtStart111111111111111111111111111111111111111111");

        const rehearsal = computeCollectorsCup({
            windowStartIso: "2026-12-01",
            generators,
            transactions: [
                {
                    wallet: W_BOB,
                    generator: G_ONE,
                    tokenId: "0",
                    kind: "mint",
                    amountMutez: "2000000",
                    feesMutez: "0",
                    opHash: "ooRehStart11111111111111111111111111111111111111111",
                    opId: 10,
                    timestamp: "2026-12-01T00:00:00Z",
                    level: 10,
                },
                {
                    wallet: W_BOB,
                    generator: G_ONE,
                    tokenId: "1",
                    kind: "mint",
                    amountMutez: "2000000",
                    feesMutez: "0",
                    opHash: "ooRehEnd1111111111111111111111111111111111111111111",
                    opId: 11,
                    timestamp: "2027-01-01T00:00:00Z",
                    level: 11,
                },
            ],
        });
        assert.equal(rehearsal.windowStartIso, "2026-12-01T00:00:00.000Z");
        assert.equal(rehearsal.windowEndIso, "2027-01-01T00:00:00.000Z");
        assert.equal(rehearsal.counted.length, 1);
        assert.equal(cupAnnounceDateIso("2026-12-01"), "2027-01-08T00:00:00.000Z");
        const dates = getCupWindowDates("2026-12-01");
        assert.equal(dates.startDate, "December 1, 2026");
        assert.equal(dates.lastDayDate, "December 31, 2026");
        assert.equal(dates.publishDate, "January 8, 2027");
    });

    await test("scripts/genuary-cup.mjs --offline matches published result and exits non-zero on mismatch", async () => {
        const dir = mkdtempSync(join(tmpdir(), "genuary-cup-cli-"));
        try {
            const generators: CupGeneratorInput[] = [{ address: G_ONE, creators: [W_CREATOR] }];
            const transactions: CupRawTransaction[] = [
                {
                    wallet: W_ALICE,
                    generator: G_ONE,
                    tokenId: "0",
                    kind: "mint",
                    amountMutez: "3500000",
                    feesMutez: "4000",
                    opHash: "ooCliMatch11111111111111111111111111111111111111111",
                    opId: 50,
                    timestamp: "2027-01-03T12:00:00Z",
                    level: 500,
                    status: "applied",
                },
            ];
            const inputs: CupConsoleInputs = { links: [] };
            const expected = computeCollectorsCup({
                stateLevel: 999,
                generators,
                transactions,
                consoleInputs: inputs,
            });
            writeFileSync(
                join(dir, "chain.json"),
                JSON.stringify({ stateLevel: 999, generators, transactions, chainTransfers: [] }),
            );
            writeFileSync(join(dir, "inputs.json"), JSON.stringify(inputs));
            writeFileSync(
                join(dir, "result.json"),
                JSON.stringify({
                    ...expected,
                    finalized: true,
                    finalizedAt: "2027-02-01T01:00:00Z",
                }),
            );

            const matchOut = execFileSync("node", ["scripts/genuary-cup.mjs", "--offline", dir], {
                encoding: "utf8",
            });
            assert.ok(matchOut.includes("MATCH"), matchOut);
            assert.ok(matchOut.includes(`${W_ALICE}: match`), matchOut);

            // Tamper with published mutez by 100 mutez -> must exit non-zero and report MISMATCH + diff.
            const tampered = {
                ...expected,
                finalized: true,
                finalizedAt: "2027-02-01T01:00:00Z",
                standings: [{ ...expected.standings[0], totalMutez: "3503900" }],
            };
            writeFileSync(join(dir, "result.json"), JSON.stringify(tampered));

            let exitedNonZero = false;
            let mismatchOut = "";
            try {
                execFileSync("node", ["scripts/genuary-cup.mjs", "--offline", dir], {
                    encoding: "utf8",
                });
            } catch (err) {
                exitedNonZero = true;
                mismatchOut = String((err as { stdout?: string }).stdout ?? "");
            }
            assert.equal(exitedNonZero, true);
            assert.ok(mismatchOut.includes("MISMATCH"), mismatchOut);
            assert.ok(mismatchOut.includes("diff 100 mutez"), mismatchOut);

            // Router defaults read from contract/deployments/*.json.
            const mod = (await import("../../scripts/genuary-cup.mjs")) as {
                readDefaultCupRouter: (network: string) => string;
            };
            const mainnetDep = JSON.parse(
                readFileSync("contract/deployments/mainnet.json", "utf8"),
            ) as { router: string };
            const shadownetDep = JSON.parse(
                readFileSync("contract/deployments/shadownet.json", "utf8"),
            ) as { router: string };
            assert.equal(mod.readDefaultCupRouter("mainnet"), mainnetDep.router);
            assert.equal(mod.readDefaultCupRouter("shadownet"), shadownetDep.router);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    await test("rules page and Cup visibility gate on showRules/showCup in production and open on rehearsal", async () => {
        const prevNet = process.env.NEXT_PUBLIC_TEZOS_NETWORK;
        const prevCtx = process.env.GENUARY_DEPLOY_CONTEXT;
        const prevStart = process.env.GENUARY_REHEARSAL_START;
        const prevDate = process.env.GENUARY_REHEARSAL_DATE;
        // Both flags ship on; switch them off here to exercise the gate.
        const flags = GENUARY as unknown as { showRules: boolean; showCup: boolean };
        const prevShowRules = flags.showRules;
        const prevShowCup = flags.showCup;
        try {
            assert.equal(GENUARY.showRules, true);
            assert.equal(GENUARY.showCup, true);
            flags.showRules = false;
            flags.showCup = false;

            process.env.GENUARY_DEPLOY_CONTEXT = "production";
            process.env.GENUARY_REHEARSAL_START = "2026-12-01";
            process.env.GENUARY_REHEARSAL_DATE = "2026-12-10T12:00:00Z";
            assert.equal(isRulesVisible(), false);
            assert.equal(isCupVisible(), false);

            let redirectDigest = "";
            try {
                GenuaryRulesPage();
            } catch (err) {
                redirectDigest = String((err as { digest?: string }).digest ?? err);
            }
            assert.match(
                redirectDigest,
                /^NEXT_REDIRECT;[a-z]+;\/docs\/genuary-tags;307;/,
                "GenuaryRulesPage must redirect (307) to the entry spec in production when showRules is false",
            );

            // Clock route ignores rehearsal in production.
            const prodClockRes = await getClockRoute();
            assert.equal(prodClockRes.headers.get("cache-control"), "no-store");
            const prodClock = (await prodClockRes.json()) as {
                windowStartIso: string;
                nowIso: string;
            };
            assert.equal(prodClock.windowStartIso, "2027-01-01T00:00:00.000Z");
            assert.notEqual(prodClock.nowIso, "2026-12-10T12:00:00.000Z");

            // In a shadownet deploy-preview with rehearsal settings, rules, cup, and clock activate.
            process.env.NEXT_PUBLIC_TEZOS_NETWORK = "shadownet";
            process.env.GENUARY_DEPLOY_CONTEXT = "deploy-preview";
            assert.equal(isRulesVisible(), true);
            assert.equal(isCupVisible(), true);
            const rendered = GenuaryRulesPage();
            assert.ok(rendered, "GenuaryRulesPage should render on rehearsal deploy");
            const rulesHtml = renderToStaticMarkup(rendered);
            assert.match(rulesHtml, /Genuary 2027 Official Rules/);
            assert.match(rulesHtml, /No purchase necessary to enter or win the daily draw/);
            assert.match(rulesHtml, /00:00:00 UTC on December 1, 2026/);
            assert.match(rulesHtml, /23:59:59 UTC on December 31, 2026/);
            assert.match(
                rulesHtml,
                /weekly picks on December 11, 2026, December 18, 2026, December 25, 2026 and January 4, 2027/,
            );
            assert.match(rulesHtml, /grand prize on January 8, 2027/);
            assert.match(rulesHtml, /a reserve of 39 tez for transfer fees/);
            assert.match(
                rulesHtml,
                /balance of the reserve covers network fees and incidental costs of the Event/,
            );
            assert.match(
                rulesHtml,
                /Each day(?:&#x27;|')s winner is drawn at random from all valid entries for that UTC day, including free entries received by email\. The winner is posted on the Genuary 2027 page once the draw is recorded\./,
            );
            assert.doesNotMatch(rulesHtml, /seeded by|block hash/i);
            assert.doesNotMatch(rulesHtml, /reproduce|draw script/);
            for (const heading of [
                "1. Sponsor and administrator",
                "4. How to enter",
                "6. Daily draw",
                "7. Jury awards",
                "13. General terms",
            ]) {
                assert.ok(rulesHtml.includes(heading), `rules page missing section "${heading}"`);
            }

            const prevClockRes = await getClockRoute();
            const prevClock = (await prevClockRes.json()) as {
                windowStartIso: string;
                nowIso: string;
            };
            assert.equal(prevClock.windowStartIso, "2026-12-01T00:00:00.000Z");
            assert.equal(prevClock.nowIso, "2026-12-10T12:00:00.000Z");

            // Studio prefill uses rehearsal windowStartIso.
            assert.equal(
                genuaryPrefillDay(new Date("2026-12-10T12:00:00Z"), "2026-12-01T00:00:00.000Z"),
                10,
            );
            const prefill = applyGenuaryPrefill(
                [],
                true,
                new Date("2026-12-10T12:00:00Z"),
                10,
                null,
                "2026-12-01T00:00:00.000Z",
            );
            assert.deepEqual(prefill.tags, ["genuary27", "day-10"]);

            // With both flags on, mainnet production serves the rules and the Cup
            // on the real calendar, outside rehearsal.
            flags.showRules = true;
            flags.showCup = true;
            process.env.NEXT_PUBLIC_TEZOS_NETWORK = "mainnet";
            process.env.GENUARY_DEPLOY_CONTEXT = "production";
            assert.equal(isRulesVisible(), true);
            assert.equal(isCupVisible(), true);
            const liveHtml = renderToStaticMarkup(GenuaryRulesPage());
            assert.match(liveHtml, /00:00:00 UTC on January 1, 2027/);
            assert.match(liveHtml, /grand prize on February 8, 2027/);
            assert.match(liveHtml, /31 tez/);
            assert.match(
                liveHtml,
                /full prize pool to Aleatory(&#x27;|')s Genuary 2027 payout wallet/,
            );
        } finally {
            flags.showRules = prevShowRules;
            flags.showCup = prevShowCup;
            if (prevNet === undefined) delete process.env.NEXT_PUBLIC_TEZOS_NETWORK;
            else process.env.NEXT_PUBLIC_TEZOS_NETWORK = prevNet;
            if (prevCtx === undefined) delete process.env.GENUARY_DEPLOY_CONTEXT;
            else process.env.GENUARY_DEPLOY_CONTEXT = prevCtx;
            if (prevStart === undefined) delete process.env.GENUARY_REHEARSAL_START;
            else process.env.GENUARY_REHEARSAL_START = prevStart;
            if (prevDate === undefined) delete process.env.GENUARY_REHEARSAL_DATE;
            else process.env.GENUARY_REHEARSAL_DATE = prevDate;
        }
    });

    await test("public changes log formats all 12 Collector's Cup actions with exact summaries", async () => {
        resetGenuaryStoreForTesting();
        try {
            await appendAuditLog({
                actor: W_ALICE,
                action: "cup.ineligible.add",
                target: W_EVE,
                before: null,
                after: { reason: "Staff member" },
            });
            await appendAuditLog({
                actor: W_ALICE,
                action: "cup.ineligible.remove",
                target: W_EVE,
                before: null,
                after: { removedReason: "Left staff" },
            });
            await appendAuditLog({
                actor: W_ALICE,
                action: "cup.link",
                target: `${W_BOB} & ${W_CAROL}`,
                before: null,
                after: { walletA: W_BOB, walletB: W_CAROL, reason: "Shared funding" },
            });
            await appendAuditLog({
                actor: W_ALICE,
                action: "cup.unlink",
                target: `${W_BOB} & ${W_CAROL}`,
                before: null,
                after: { walletA: W_BOB, walletB: W_CAROL, removedReason: "Verified separate" },
            });
            await appendAuditLog({
                actor: W_ALICE,
                action: "cup.disqualify",
                target: W_DAVE,
                before: null,
                after: { reason: "Wash trading" },
            });
            await appendAuditLog({
                actor: W_ALICE,
                action: "cup.reinstate",
                target: W_DAVE,
                before: null,
                after: { removedReason: "Appeal approved" },
            });
            await appendAuditLog({
                actor: W_ALICE,
                action: "cup.exclude",
                target: "ooOp1",
                before: null,
                after: { opHash: "ooOp1", reason: "Coordinated buy" },
            });
            await appendAuditLog({
                actor: W_ALICE,
                action: "cup.restore",
                target: "ooOp1",
                before: null,
                after: { opHash: "ooOp1", removedReason: "Cleared" },
            });
            await appendAuditLog({
                actor: W_ALICE,
                action: "cup.finalize",
                target: "Collector's Cup",
                before: null,
                after: { stateLevel: 1234 },
            });
            await appendAuditLog({
                actor: W_ALICE,
                action: "cup.reopen",
                target: "Collector's Cup",
                before: null,
                after: { reason: "Missed link" },
            });
            await appendAuditLog({
                actor: W_ALICE,
                action: "cup.forfeit",
                target: W_BOB,
                before: null,
                after: { wallet: W_BOB, reason: "Winner found ineligible" },
            });
            await appendAuditLog({
                actor: W_ALICE,
                action: "payout.record",
                target: "Collector's Cup",
                before: null,
                after: {
                    opHash: "ooCupPaid1",
                    transfers: [{ recipient: W_ALICE, amountMutez: 400_000_000 }],
                },
            });

            const log = await getPublicChangesLog();
            const summaries = new Set(log.map((i) => i.summary));
            assert.ok(summaries.has(`Marked wallet ${W_EVE} ineligible for the Collector's Cup`));
            assert.ok(
                summaries.has(`Removed wallet ${W_EVE} from the Collector's Cup ineligible list`),
            );
            assert.ok(
                summaries.has(`Linked wallets ${W_BOB} and ${W_CAROL} for the Collector's Cup`),
            );
            assert.ok(summaries.has(`Unlinked wallets ${W_BOB} and ${W_CAROL}`));
            assert.ok(summaries.has(`Disqualified wallet ${W_DAVE} from the Collector's Cup`));
            assert.ok(summaries.has(`Reinstated wallet ${W_DAVE} in the Collector's Cup`));
            assert.ok(summaries.has("Excluded transaction ooOp1 from the Collector's Cup"));
            assert.ok(summaries.has("Restored transaction ooOp1 to the Collector's Cup"));
            assert.ok(summaries.has("Finalized the Collector's Cup count"));
            assert.ok(summaries.has("Reopened the Collector's Cup count"));
            assert.ok(
                summaries.has(
                    `Passed the Collector's Cup from ${W_BOB} to the next eligible wallet`,
                ),
            );
            assert.ok(summaries.has(`Paid the Collector's Cup to ${W_ALICE}`));
        } finally {
            resetGenuaryStoreForTesting();
        }
    });

    await test("activeCupWinner skips forfeited wallets and inputsHash is order-independent", () => {
        const h1 = computeCupInputsHash({
            links: [
                { walletA: W_BOB, walletB: W_ALICE, reason: "r" },
                { walletA: W_CAROL, walletB: W_DAVE, reason: "r2" },
            ],
        });
        const h2 = computeCupInputsHash({
            links: [
                { walletA: W_DAVE, walletB: W_CAROL, reason: "r2" },
                { walletA: W_ALICE, walletB: W_BOB, reason: "r" },
            ],
        });
        assert.equal(h1, h2);
        assert.equal(
            canonicalWalletPairKey(W_BOB, W_ALICE),
            canonicalWalletPairKey(W_ALICE, W_BOB),
        );

        const winner = activeCupWinner({
            standings: [
                {
                    rank: 1,
                    wallet: W_ALICE,
                    totalMutez: "500",
                    countedCount: 1,
                    reachedAt: "",
                    reachedOpId: 1,
                },
                {
                    rank: 2,
                    wallet: W_BOB,
                    totalMutez: "400",
                    countedCount: 1,
                    reachedAt: "",
                    reachedOpId: 2,
                },
            ],
            forfeits: [
                { wallet: W_ALICE, reason: "Unclaimed", forfeitedAt: "2027-02-23T00:00:00Z" },
            ],
        });
        assert.equal(winner?.wallet, W_BOB);

        const cmp = compareCupResults(
            {
                windowStartIso: "2027-01-01T00:00:00.000Z",
                windowEndIso: "2027-02-01T00:00:00.000Z",
                stateLevel: 100,
                inputsHash: h1,
                standings: [
                    {
                        rank: 1,
                        wallet: W_ALICE,
                        totalMutez: "500",
                        countedCount: 1,
                        reachedAt: "",
                        reachedOpId: 1,
                    },
                ],
                counted: [],
                excluded: [],
                chainLinks: [],
            },
            {
                windowStartIso: "2027-01-01T00:00:00.000Z",
                windowEndIso: "2027-02-01T00:00:00.000Z",
                stateLevel: 100,
                inputsHash: h1,
                standings: [
                    {
                        rank: 1,
                        wallet: W_ALICE,
                        totalMutez: "500",
                        countedCount: 1,
                        reachedAt: "",
                        reachedOpId: 1,
                    },
                ],
                counted: [],
                excluded: [],
                chainLinks: [],
            },
        );
        assert.equal(cmp.matches, true);
    });

    await test("resolveCachedCupStandings never recounts on degraded inputsRead or degraded finalRead", async () => {
        resetCupStandingsCacheForTesting();
        const win = "2027-01-01T00:00:00.000Z";
        const goodLive = computeCollectorsCup({
            windowStartIso: win,
            stateLevel: 500,
            generators: [
                { address: G_ONE, name: "Gen 1", creators: [W_CREATOR], blocklisted: false },
            ],
            transactions: [
                {
                    wallet: W_ALICE,
                    generator: G_ONE,
                    tokenId: "1",
                    kind: "mint",
                    amountMutez: "5000000",
                    feesMutez: "100000",
                    opHash: "ooLiveDegrade11111111111111111111111111111111111111",
                    opId: 1,
                    contentIndex: 0,
                    level: 400,
                    timestamp: "2027-01-02T00:00:00Z",
                },
            ],
            chainTransfers: [],
            consoleInputs: {},
        });

        // 1. Cold degraded inputsRead skips live compute and returns empty fallback.
        let liveCalls = 0;
        const coldDegraded = await resolveCachedCupStandings({
            windowStartIso: win,
            readFinal: async () => ({ data: null, degraded: false }),
            readInputs: async () => ({ data: {}, degraded: true }),
            readLive: async () => {
                liveCalls++;
                return { data: goodLive, degraded: false };
            },
        });
        assert.equal(liveCalls, 0, "must not run live recount when inputsRead is degraded");
        assert.equal(coldDegraded.degraded, true);
        assert.equal(coldDegraded.data.standings.length, 0);

        // 2. Warm live result, then degraded inputsRead serves last good live result without recounting.
        const warm = await resolveCachedCupStandings({
            windowStartIso: win,
            readFinal: async () => ({ data: null, degraded: false }),
            readInputs: async () => ({ data: {}, degraded: false }),
            readLive: async () => {
                liveCalls++;
                return { data: goodLive, degraded: false };
            },
        });
        assert.equal(liveCalls, 1);
        assert.equal(warm.degraded, false);
        assert.equal(warm.data.standings.length, 1);

        const warmDegraded = await resolveCachedCupStandings({
            windowStartIso: win,
            readFinal: async () => ({ data: null, degraded: false }),
            readInputs: async () => ({ data: {}, degraded: true }),
            readLive: async () => {
                liveCalls++;
                return { data: goodLive, degraded: false };
            },
        });
        assert.equal(liveCalls, 1, "degraded inputsRead must not trigger another live recount");
        assert.equal(warmDegraded.degraded, true);
        assert.equal(warmDegraded.data.standings[0]?.wallet, W_ALICE);

        // TzKT is away just as a collector is seated on the jury: the last good count, without them.
        const seated = await resolveCachedCupStandings({
            windowStartIso: win,
            readFinal: async () => ({ data: null, degraded: false }),
            readInputs: async () => ({
                data: {
                    genuaryIneligible: [
                        { address: W_ALICE, source: "juror", addedAt: "2027-01-20T00:00:00Z" },
                    ],
                },
                degraded: false,
            }),
            readLive: async (_window, _hash, _inputs, fallback) => ({
                data: fallback,
                degraded: true,
            }),
        });
        assert.equal(seated.degraded, true);
        assert.deepEqual(seated.data.standings, []);
        assert.deepEqual(seated.data.counted, []);

        // 3. Finalized read caches the final result; a subsequent degraded finalRead serves it instead of live recount.
        const finalRec: CupFinalResult = {
            ...goodLive,
            stateLevel: 999,
            finalized: true,
            finalizedAt: "2027-02-01T00:10:00Z",
            finalizedBy: W_CREATOR,
            forfeits: [],
            payoutWallet: null,
        };
        const firstFinal = await resolveCachedCupStandings({
            windowStartIso: win,
            readFinal: async () => ({ data: finalRec, degraded: false }),
        });
        assert.equal(firstFinal.finalResult?.stateLevel, 999);
        assert.equal(firstFinal.degraded, false);

        const degradedFinal = await resolveCachedCupStandings({
            windowStartIso: win,
            readFinal: async () => ({ data: null, degraded: true }),
            readLive: async () => {
                liveCalls++;
                return { data: goodLive, degraded: false };
            },
        });
        assert.equal(liveCalls, 1, "degraded finalRead must not fall back to a live recount");
        assert.equal(degradedFinal.degraded, true);
        assert.equal(degradedFinal.finalResult?.stateLevel, 999);
        assert.equal(degradedFinal.data.standings[0]?.wallet, W_ALICE);
        resetCupStandingsCacheForTesting();
    });

    await test("scripts/check-env.mjs rejects a malformed CUP_PAYOUT_WALLET value", async () => {
        let failed = false;
        let output = "";
        try {
            execFileSync("node", ["scripts/check-env.mjs"], {
                env: { ...process.env, CUP_PAYOUT_WALLET: "not-a-tezos-address" },
                encoding: "utf8",
                stdio: ["ignore", "pipe", "pipe"],
            });
        } catch (err) {
            failed = true;
            const e = err as { stdout?: string; stderr?: string };
            output = `${e.stdout ?? ""}${e.stderr ?? ""}`;
        }
        assert.equal(failed, true, "check-env.mjs must fail on malformed CUP_PAYOUT_WALLET");
        assert.ok(output.includes("CUP_PAYOUT_WALLET"));
    });

    await test("CollectorsCupBand, GenuaryHero pill gating, CupPodium empty/filled states, and /genuary/cup metadata", async () => {
        // Hero pill gating
        const heroHidden = renderToStaticMarkup(createElement(GenuaryHero, { showCup: false }));
        assert.equal(
            heroHidden.includes("Collectors: win 400 tez in the Collector"),
            false,
            "hero pill must stay hidden when showCup is false",
        );
        const heroShown = renderToStaticMarkup(createElement(GenuaryHero, { showCup: true }));
        assert.ok(
            heroShown.includes("Collectors: win 400 tez in the Collector&#x27;s Cup"),
            "hero pill must render exact copy when showCup is true",
        );
        assert.ok(heroShown.includes('href="#collectors-cup"'));

        // Podium empty state
        const emptyPodium = renderToStaticMarkup(createElement(CupPodium, { entries: [] }));
        assert.ok(emptyPodium.includes("<ol"), "podium must render as an ordered list");
        assert.equal(
            (emptyPodium.match(/>Open</g) ?? []).length,
            3,
            "empty podium must render 3 Open slots",
        );
        assert.ok(
            emptyPodium.includes(
                "The board is wide open. Your first Genuary collect puts you on it.",
            ),
        );

        // Podium filled state
        const filledPodium = renderToStaticMarkup(
            createElement(CupPodium, {
                entries: [
                    { rank: 1, wallet: W_ALICE, name: "alice.tez", totalFormatted: "186.142" },
                    { rank: 2, wallet: W_BOB, name: null, totalFormatted: "142.31" },
                ],
            }),
        );
        assert.ok(filledPodium.includes("alice.tez"));
        assert.ok(filledPodium.includes("186.142 ꜩ"));
        assert.ok(filledPodium.includes("142.31 ꜩ"));
        assert.equal(
            (filledPodium.match(/>Open</g) ?? []).length,
            1,
            "partially filled podium must show Open for the remaining slot",
        );
        assert.equal(
            filledPodium.includes("The board is wide open."),
            false,
            "empty message must not render when any slot is filled",
        );

        // CollectorsCupBand copy, links, and podium integration
        const emptyCount = computeCollectorsCup({
            windowStartIso: "2027-01-01T00:00:00.000Z",
            stateLevel: null,
            generators: [],
            transactions: [],
            chainTransfers: [],
            consoleInputs: {},
        });
        const bandEmpty = renderToStaticMarkup(
            createElement(CollectorsCupBand, {
                count: emptyCount,
                nameMap: new Map(),
                race: { live: true, note: "6 days left" },
                unread: false,
            }),
        );
        assert.ok(bandEmpty.includes('id="collectors-cup"'));
        assert.ok(bandEmpty.includes("Collector&#x27;s Cup"));
        assert.ok(bandEmpty.includes("400 tez"));
        assert.ok(bandEmpty.includes("6 days left"));
        assert.ok(bandEmpty.includes("Biggest collector takes it all!"));
        assert.ok(bandEmpty.includes("Get in the race"));
        const bandBefore = renderToStaticMarkup(
            createElement(CollectorsCupBand, {
                count: emptyCount,
                nameMap: new Map(),
                race: { live: false, note: "Starts January 1" },
                unread: false,
            }),
        );
        assert.equal(bandBefore.includes("Get in the race"), false, "nothing to collect yet");
        assert.equal(bandBefore.includes("wide open"), false, "nothing to take yet");
        assert.ok(bandEmpty.includes("Every tez you spend on Genuary art on Aleatory counts."));
        assert.match(bandEmpty, /<a[^>]*href="\/genuary\/cup"[^>]*>Who&#x27;s winning<\/a>/);
        assert.ok(bandEmpty.includes("The lead is wide open. Take it!"));

        const ranked: CupCountResult = {
            ...emptyCount,
            standings: [W_ALICE, W_BOB].map((wallet, i) => ({
                rank: i + 1,
                wallet,
                totalMutez: String(6_990_000 - i * 2_530_000),
                countedCount: 1,
                reachedAt: "2027-01-05T12:00:00Z",
                reachedOpId: i + 1,
            })),
        };
        const names = new Map([[W_ALICE, "alice.tez"]]);
        const bandRanked = renderToStaticMarkup(
            createElement(CollectorsCupBand, {
                count: ranked,
                nameMap: names,
                race: { live: true, note: "Ends today!" },
                unread: false,
            }),
        );
        assert.match(bandRanked, /1st.*alice\.tez.*6\.99.*2nd.*4\.46/);
        assert.ok(bandRanked.includes(shortAddress(W_BOB)));
        assert.equal(bandRanked.includes("wide open"), false);
        // The prizes around it: artists first, one button, everything linked once.
        const prizes = (live: boolean, cup: ReactNode = null) =>
            renderToStaticMarkup(createElement(PrizesSection, { live, cup }));
        const both = prizes(true, createElement("i", null, "the Cup"));
        const order = [
            "3,400 tez in prizes",
            "3,000 tez",
            "1,000 tez",
            "250 tez",
            "31 tez",
            "Make today&#x27;s piece",
            "the Cup",
            "also earn a permanent badge",
            'href="https://fafolab.xyz"',
            'href="/genuary/rules"',
            'href="/genuary/cup/rules"',
        ].map((text) => both.indexOf(text));
        assert.ok(
            order.every((at, i) => at > (order[i - 1] ?? -1)),
            String(order),
        );
        assert.match(prizes(false), /href="#how-to-enter"[^>]*>How to enter/);
        const artistsOnly = prizes(true);
        assert.ok(artistsOnly.includes("3,000 tez in prizes"));
        assert.equal(/Cup|FAFOlab/.test(artistsOnly), false);

        // /genuary/cup metadata description
        assert.equal(
            cupPageMetadata.description,
            "Win 400 tez in the Genuary 2027 Collector's Cup on Aleatory. Collect Genuary art in January; the top collector takes the prize.",
        );
    });

    await test("the Cup counts its last days in UTC and stops when it is over", () => {
        const start = "2027-01-01T00:00:00.000Z";
        const at = (iso: string) => cupRace(Date.parse(iso), start);
        assert.deepEqual(at("2026-12-31T23:59:59Z"), { live: false, note: "Starts January 1" });
        assert.equal(at("2027-01-01T00:00:00Z").note, "31 days left");
        assert.equal(at("2027-01-26T09:00:00Z").note, "6 days left");
        assert.equal(at("2027-01-30T23:59:59Z").note, "2 days left");
        assert.equal(at("2027-01-31T00:00:00Z").note, "Ends today!");
        assert.equal(at("2027-01-31T23:59:59Z").note, "Ends today!");
        assert.deepEqual(at("2027-02-01T00:00:00Z"), { live: false, note: null });
    });

    await test("PrizeBand sells both prizes while the event runs, and CollectorsCupStrip has the result after it", async () => {
        const emptyCount = computeCollectorsCup({
            windowStartIso: "2027-01-01T00:00:00.000Z",
            stateLevel: null,
            generators: [],
            transactions: [],
            chainTransfers: [],
            consoleInputs: {},
        });

        // 1. Live empty state
        const liveEmpty = renderToStaticMarkup(
            createElement(PrizeBand, {
                cup: { count: emptyCount, nameMap: new Map(), unread: false },
            }),
        );
        assert.ok(liveEmpty.includes("on the line. Winner takes all!"));
        assert.ok(liveEmpty.includes("The lead is wide open. Take it!"));
        assert.ok(liveEmpty.includes('href="/genuary/cup"'));
        assert.ok(liveEmpty.includes("See the race"));
        const artists = [
            "3,000 tez",
            "for artists. 36 chances to win!",
            "31 tez every day, 250 every week, and 1,000 for the best of the month.",
            'href="#prizes"',
        ];
        for (const text of artists) {
            assert.ok(liveEmpty.includes(text), text);
            assert.ok(liveEmpty.indexOf(text) < liveEmpty.indexOf("Collect art"), text);
        }

        // With the Cup hidden, the artists' half stands alone.
        const noCup = renderToStaticMarkup(createElement(PrizeBand, { cup: null }));
        for (const text of artists) assert.ok(noCup.includes(text), text);
        assert.equal(noCup.includes("400 tez"), false);
        assert.equal(noCup.includes("/genuary/cup"), false);

        // 2. Live leading state (resolved .tez name and short-address fallback)
        const liveCount = computeCollectorsCup({
            windowStartIso: "2027-01-01T00:00:00.000Z",
            stateLevel: 500,
            generators: [
                { address: G_ONE, name: "Gen 1", creators: [W_CREATOR], blocklisted: false },
            ],
            transactions: [
                {
                    wallet: W_ALICE,
                    generator: G_ONE,
                    tokenId: "1",
                    kind: "mint",
                    amountMutez: "42000000",
                    feesMutez: "150000",
                    opHash: "ooStripLead1111111111111111111111111111111111111111",
                    opId: 1,
                    contentIndex: 0,
                    level: 400,
                    timestamp: "2027-01-05T12:00:00Z",
                },
            ],
            chainTransfers: [],
            consoleInputs: {},
        });
        const liveNamed = renderToStaticMarkup(
            createElement(PrizeBand, {
                cup: {
                    count: liveCount,
                    nameMap: new Map([[W_ALICE, "alice.tez"]]),
                    unread: false,
                },
            }),
        );
        assert.ok(liveNamed.includes("alice.tez is winning with 42.15 tez."));

        const liveShort = renderToStaticMarkup(
            createElement(PrizeBand, {
                cup: { count: liveCount, nameMap: new Map(), unread: false },
            }),
        );
        assert.ok(liveShort.includes(`${shortAddress(W_ALICE)} is winning with 42.15 tez.`));

        // 3. Closing phase with finalized winner
        const finalRec: CupFinalResult = {
            ...liveCount,
            stateLevel: 999,
            finalized: true,
            finalizedAt: "2027-02-01T00:10:00Z",
            finalizedBy: W_CREATOR,
            forfeits: [],
            payoutWallet: null,
        };
        const closingWinner = renderToStaticMarkup(
            createElement(CollectorsCupStrip, {
                count: finalRec,
                finalResult: finalRec,
                nameMap: new Map([[W_ALICE, "alice.tez"]]),
                finalCount: "February 8",
            }),
        );
        assert.ok(closingWinner.includes("alice.tez won the Collector&#x27;s Cup."));
        assert.equal(closingWinner.includes("is winning"), false);
        assert.equal(closingWinner.includes("on the line"), false);
        const waiting = renderToStaticMarkup(
            createElement(CollectorsCupStrip, {
                count: liveCount,
                finalResult: null,
                nameMap: new Map([[W_ALICE, "alice.tez"]]),
                finalCount: "February 8",
            }),
        );
        assert.ok(
            waiting.includes("alice.tez finished on top with 42.15 tez. Final count February 8."),
        );

        // 4. An empty board nobody could read is no invitation.
        const down = renderToStaticMarkup(
            createElement(PrizeBand, {
                cup: { count: emptyCount, nameMap: new Map(), unread: true },
            }),
        );
        assert.equal(down.includes("wide open"), false);
        assert.ok(down.includes("Biggest collector takes it all!"));
        assert.equal(isCupUnread({ data: emptyCount, degraded: true }), true);
        assert.equal(isCupUnread({ data: emptyCount, degraded: false }), false);
        assert.equal(isCupUnread({ data: liveCount, degraded: true }), false);
    });

    await test("/genuary says each thing once, in an order that fits the moment", () => {
        const pageSrc = readFileSync("src/app/genuary/page.tsx", "utf8");
        const parts = (from: string, to: string) => {
            const start = pageSrc.indexOf(from);
            assert.ok(start > 0, from);
            return [
                ...pageSrc
                    .slice(start, pageSrc.indexOf(to, start))
                    .matchAll(/<([A-Z]\w+)|\{(days|jury)\}/g),
            ]
                .map((m) => m[1] ?? m[2])
                .filter((name) => name !== "Chapter" && name !== "EventStoreUnavailableNotice");
        };
        assert.deepEqual(parts('phase === "before") {', "const promptsPublished"), [
            "GenuaryHero",
            "PrizesSection",
            "CollectorsCupBand",
            "JurySection",
            "DayGrid",
            "HowToEnter",
            "WhoItsForSection",
            "StampCardBand",
            "GlobeSection",
            "SmallPrint",
        ]);
        const over = 'phase === "after") {';
        const running = "<GenuaryTodayCard";
        assert.deepEqual(parts(over, running), [
            "GenuaryClosingCard",
            "WrappedBand",
            "StampCardBand",
            "jury",
            "CollectorsCupStrip",
            "days",
            "GlobeSection",
            "SmallPrint",
        ]);
        assert.deepEqual(parts(running, "function Chapter"), [
            "GenuaryTodayCard",
            "PrizeBand",
            "days",
            "HowToEnter",
            "StampCardBand",
            "PrizesSection",
            "CollectorsCupBand",
            "jury",
            "GlobeSection",
            "SmallPrint",
        ]);
        assert.deepEqual(parts("function SmallPrint", "function EventStore"), [
            "GenuaryFaq",
            "OpenByDesignSection",
            "CreditsSection",
        ]);
    });

    await test("the jury's picks open as they are made, and the rest say when", () => {
        const at = (picks: Record<string, unknown>, now = "2027-01-10T23:59:59Z") =>
            renderToStaticMarkup(
                createElement(JuryPicks, {
                    awards: GENUARY_AWARDS,
                    nowMs: Date.parse(now),
                    picks: picks as never,
                    payouts: {},
                    entryByAddress: new Map([
                        [G_ONE, { address: G_ONE, name: "Two hands", creators: [W_ALICE, W_BOB] }],
                    ]) as never,
                }),
            );
        const none = at({});
        assert.equal((none.match(/<li/g) ?? []).length, 5);
        assert.match(none, /Week 1<\/h4><p[^>]*>Pick announced January 11/);
        assert.match(at({}, "2027-01-11T00:00:00Z"), /Week 1<\/h4><p[^>]*>Pick coming soon/);
        assert.equal(/tez/.test(none), false, "the prizes above say the amounts");
        const one = at({
            "week-1": { declined: true, announcement: "No pick this week." },
        });
        assert.ok(one.indexOf("No pick this week.") < one.indexOf("Week 2"));
        assert.equal(one.includes("announced January 11"), false);
        const tie = at({
            "week-1": {
                generator: G_ONE,
                wallet: W_ALICE,
                splitWinners: [
                    { generator: G_ONE, wallet: W_ALICE },
                    { generator: G_TWO, wallet: W_CREATOR },
                ],
                announcement: "Two winners.",
            },
        });
        assert.ok(tie.includes("It&#x27;s a tie! They split the prize."));
        for (const artist of [W_ALICE, W_BOB, W_CREATOR]) {
            assert.ok(tie.includes(`/wallet/${artist}`), artist);
        }
        assert.equal((one.match(/<li/g) ?? []).length, 5);
    });

    await test("Wrapped opens when the month is over, in a rehearsal too", () => {
        const names = [
            "NEXT_PUBLIC_TEZOS_NETWORK",
            "GENUARY_DEPLOY_CONTEXT",
            "GENUARY_REHEARSAL_START",
            "GENUARY_REHEARSAL_DATE",
        ] as const;
        const before = names.map((name) => process.env[name]);
        try {
            process.env.NEXT_PUBLIC_TEZOS_NETWORK = "shadownet";
            process.env.GENUARY_DEPLOY_CONTEXT = "deploy-preview";
            process.env.GENUARY_REHEARSAL_START = "2026-11-26";
            const at = (iso: string) => {
                process.env.GENUARY_REHEARSAL_DATE = iso;
                return isWrappedOpen();
            };
            assert.equal(at("2026-11-26T00:00:00Z"), false);
            assert.equal(at("2026-12-26T23:59:59Z"), false);
            assert.equal(at("2026-12-27T00:00:00Z"), true);
        } finally {
            names.forEach((name, i) => {
                if (before[i] === undefined) delete process.env[name];
                else process.env[name] = before[i];
            });
        }
    });

    await test("GenuaryCupRulesPage renders all 12 official rule headings, section 9.2 next-wallet clause, and updated /genuary/cup copy", async () => {
        assert.equal(cupRulesMetadata.title, "Collector's Cup Official Rules · Genuary 2027");
        assert.equal(
            cupRulesMetadata.description,
            "Official rules for the Genuary 2027 Collector's Cup on Aleatory: 400 tez to the collector with the highest qualifying spend on Genuary pieces in January 2027, sponsored by FAFOlab and administered by Aleatory.",
        );

        const prevNet = process.env.NEXT_PUBLIC_TEZOS_NETWORK;
        const prevCtx = process.env.GENUARY_DEPLOY_CONTEXT;
        const prevStart = process.env.GENUARY_REHEARSAL_START;
        try {
            process.env.NEXT_PUBLIC_TEZOS_NETWORK = "shadownet";
            process.env.GENUARY_DEPLOY_CONTEXT = "deploy-preview";
            process.env.GENUARY_REHEARSAL_START = "2026-12-20";
            const html = renderToStaticMarkup(createElement(GenuaryCupRulesPage));
            assert.ok(html.includes("Collector&#x27;s Cup Official Rules"));
            assert.ok(html.includes("Last updated December 22, 2026"));

            const expectedHeadings = [
                "1. Sponsor and administrator",
                "2. Eligibility",
                "3. Promotion period",
                "4. How to qualify",
                "5. What counts",
                "6. Qualifying conditions",
                "7. Ranking and ties",
                "8. Prize",
                "9. Payout",
                "10. Disqualification",
                "11. Changes and disputes",
                "12. General terms",
            ];
            for (const heading of expectedHeadings) {
                assert.ok(html.includes(heading), `missing heading: ${heading}`);
            }

            assert.ok(html.includes("6.1"), "section 6.1 clause number must render");
            assert.ok(html.includes("(a) It is a mint, purchase or accepted offer"));
            assert.ok(html.includes("(e) The transaction completes on chain."));
            assert.ok(html.includes("9.2"), "section 9.2 clause number must render");
            assert.ok(
                html.includes(
                    "If the winning wallet is found ineligible before payout, the prize passes to the next eligible wallet in the Final Count, under the same process.",
                ),
                "section 9.2 next-wallet clause must match official wording",
            );
            assert.ok(
                html.includes(
                    "A wallet&#x27;s Cup page lists any of its transactions left out of its Cup Total, with the reason.",
                ),
                "section 6.3 must point to wallet Cup page",
            );
            assert.ok(
                html.includes("The Final Count is published on the Cup page."),
                "section 7.4 must match updated wording",
            );
            assert.ok(
                html.includes(
                    "Each removal and disqualification is shown on the affected wallet&#x27;s Cup page with its reason.",
                ),
                "section 10 must point to affected wallet Cup page",
            );
            assert.ok(html.includes('href="mailto:genuary27@aleatory.art"'));
            // The shared Genuary bar links the other rule documents.
            assert.ok(!html.includes("Back to the Collector"));

            // Verify updated positive-framed copy in /genuary/cup
            const cupSrc = readFileSync("src/app/genuary/cup/page.tsx", "utf8");
            assert.ok(
                cupSrc.includes(
                    "Your Cup total covers pieces by other artists, bought from independent wallets.",
                ),
            );
            assert.ok(!cupSrc.includes("Removed transactions"));
            assert.ok(!cupSrc.includes("The list is empty so far."));
            assert.equal(cupSrc.includes("Check it yourself"), false);
            assert.ok(cupSrc.includes("Prize payouts require only the winning wallet address."));
            assert.ok(
                cupSrc.includes("The live leaderboard updates as new transactions are indexed."),
            );
            const changesSrc = readFileSync("src/app/genuary/changes/page.tsx", "utf8");
            assert.ok(
                changesSrc.includes(
                    "Collector's Cup rules 6.3, 7.4 and 10 updated: removed transactions are shown on each wallet's Cup page.",
                ),
            );
        } finally {
            if (prevNet === undefined) delete process.env.NEXT_PUBLIC_TEZOS_NETWORK;
            else process.env.NEXT_PUBLIC_TEZOS_NETWORK = prevNet;
            if (prevCtx === undefined) delete process.env.GENUARY_DEPLOY_CONTEXT;
            else process.env.GENUARY_DEPLOY_CONTEXT = prevCtx;
            if (prevStart === undefined) delete process.env.GENUARY_REHEARSAL_START;
            else process.env.GENUARY_REHEARSAL_START = prevStart;
        }
    });

    console.log(
        failures === 0 ? "\nAll Collector's Cup checks passed.\n" : `\n${failures} failure(s).\n`,
    );
    process.exit(failures === 0 ? 0 : 1);
}

void run();
