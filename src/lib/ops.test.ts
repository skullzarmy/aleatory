/**
 * Pricing a publish from a wallet that has never sent anything.
 *
 * The node refuses an operation from a wallet whose public key it has never
 * seen, simulated or signed, so the simulation that prices a deploy failed for
 * every brand new wallet before it was asked to sign. The node here is a
 * stand-in that refuses the same things the real one does.
 *
 *   npx tsx src/lib/ops.test.ts
 */

import assert from "node:assert/strict";
import { simulateCall } from "./ops";

const SOURCE = "tz1ahmJWEYzt5k1bhyBfvxTwCAS8h1Gobw5V";
const TZ4 = "tz4BsmHRmR9BPaC5XVYNdXvtanf7FhocbPuX";
const KEY = "edpkuBknW28nW72KG6RoHtYW7p12T6GKc7nAbwYX5m8Wd9sDVC9yav";
const CALL = {
    destination: "KT1Factory11111111111111111111111111",
    entrypoint: "deploy",
    value: { prim: "Unit" },
    gas: 936_000,
    storage: 60_000,
};

interface Sent {
    kind: string;
    counter: string;
    gas_limit: string;
    public_key?: string;
}

/** What the node was asked to simulate, last. */
let sent: Sent[] = [];

function node(managerKey: string | null, revealMilligas = "170868") {
    sent = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input);
        const reply = (body: unknown, status = 200) =>
            new Response(JSON.stringify(body), {
                status,
                headers: { "content-type": "application/json" },
            });
        if (url.includes("/manager_key")) return reply(managerKey);
        if (url.includes("/simulate_operation")) {
            sent = JSON.parse(String(init?.body)).operation.contents;
            if (!managerKey && sent[0].kind !== "reveal") {
                return reply([{ kind: "branch", id: "proto.contract.unrevealed_key" }], 500);
            }
            return reply({
                contents: sent.map((op) => ({
                    ...op,
                    metadata: {
                        operation_result:
                            op.kind === "reveal"
                                ? { status: "applied", consumed_milligas: revealMilligas }
                                : { status: "applied", paid_storage_size_diff: "159" },
                    },
                })),
            });
        }
        if (url.includes("/chain_id")) return reply("NetXsqzbfFenSTS");
        if (url.includes("/header")) return reply({ hash: "BLockHash" });
        return reply({ balance: "100000000", counter: "41" });
    }) as typeof fetch;
}

let failures = 0;
async function check(name: string, fn: () => Promise<void>) {
    try {
        await fn();
        console.log(`  ok  ${name}`);
    } catch (e) {
        failures++;
        console.error(`  FAIL ${name}\n       ${(e as Error).message}`);
    }
}

async function main() {
    await check("a wallet that has sent before is simulated as the call alone", async () => {
        node(KEY);
        const metadata = await simulateCall({ address: SOURCE, publicKey: KEY }, CALL);
        assert.deepEqual(
            sent.map((op) => [op.kind, op.counter]),
            [["transaction", "42"]],
        );
        assert.equal(metadata?.operation_result?.paid_storage_size_diff, "159");
    });

    await check("a brand new wallet reveals first, and the price is the call's", async () => {
        node(null);
        const metadata = await simulateCall({ address: SOURCE, publicKey: KEY }, CALL);
        assert.deepEqual(
            sent.map((op) => [op.kind, op.counter]),
            [
                ["reveal", "42"],
                ["transaction", "43"],
            ],
        );
        assert.equal(sent[0].public_key, KEY);
        assert.ok(sent.reduce((gas, op) => gas + Number(op.gas_limit), 0) <= 1_040_000);
        assert.equal(metadata?.operation_result?.paid_storage_size_diff, "159");
    });

    // Measured on shadownet: 926 gas for the reveal in front of a 20KB
    // generator, where Taquito gives a tz1 reveal 633.
    await check("a generator too large for the wallet's own reveal says what to do", async () => {
        node(null, "926482");
        await assert.rejects(
            simulateCall({ address: SOURCE, publicKey: KEY }, CALL),
            /never sent anything/,
        );
    });

    await check("the same size is fine once the wallet has sent something", async () => {
        node(KEY, "926482");
        await simulateCall({ address: SOURCE, publicKey: KEY }, CALL);
    });

    await check("a new tz4, or a wallet that shares no key, says what to do", async () => {
        node(null);
        await assert.rejects(
            simulateCall({ address: TZ4, publicKey: "BLpk" }, CALL),
            /never sent anything/,
        );
        await assert.rejects(simulateCall({ address: SOURCE }, CALL), /never sent anything/);
        assert.equal(sent.length, 0);
    });

    if (failures) {
        console.error(`\n${failures} failed\n`);
        process.exit(1);
    }
    console.log("\nPricing from a new wallet holds\n");
}

main();
