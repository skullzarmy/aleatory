/**
 * Stand up a render provider.
 *
 *   npm run provider:setup                  do it
 *   npm run provider:setup -- --dry-run     show what would happen
 *   npm run provider:setup -- --card-minter the same, for the key that mints
 *                                           Genuary 2027 stamp cards
 *
 * Four steps, in this order, because each needs the one before it:
 *
 *   1. generate an agent key
 *   2. fund it from the operator wallet
 *   3. reveal it
 *   4. print the environment for the daemon
 *
 * Deploying the provider contract and listing it in the registry is
 * `contract/deploy.ts`. This is the once-per-agent part, and a funded agent
 * that has never revealed looks configured and is not.
 */
import dotenv from "dotenv";
import { feeFor } from "./fees";
dotenv.config();

const { TezosToolkit } = await import("@taquito/taquito");
const { InMemorySigner } = await import("@taquito/signer");
const { b58Encode, PrefixV2 } = await import("@taquito/utils");
const crypto = await import("node:crypto");

const DRY_RUN = process.argv.includes("--dry-run");
const RPC = process.env.TEZOS_RPC || "https://rpc.tzkt.io/shadownet";

/**
 * The key this sets up, and what to send it.
 *
 * A reveal costs about 0.0013 tez and a publish about 0.0066, so 5 tez is a few
 * hundred pieces. It holds nothing else on purpose: the agent is a hot key in
 * a serverless function, and what it is worth stealing should stay close to
 * the gas it needs. A stamp card costs 0.15 to 0.51 tez, most of it storage, so
 * 25 tez is about a hundred of them.
 */
const CARDS = process.argv.includes("--card-minter");
const KEY = CARDS
    ? { env: "ALEA_CARD_MINTER", name: "minter", label: "Minter", fund: 25, low: 5 }
    : { env: "ALEA_AGENT", name: "agent", label: "Agent ", fund: 5, low: 0.5 };
const FUND_TEZ = KEY.fund;

const operatorSk = process.env.TEZOS_WALLET_PRIV_KEY;
if (!operatorSk) {
    console.log("\nTEZOS_WALLET_PRIV_KEY is not set. That is the operator wallet, which");
    console.log("owns the provider contract and pays for this.\n");
    process.exit(1);
}

const tezos = new TezosToolkit(RPC);
const operator = await InMemorySigner.fromSecretKey(operatorSk);
tezos.setProvider({ signer: operator });
const operatorAddress = await operator.publicKeyHash();
const operatorBalance = (await tezos.tz.getBalance(operatorAddress)).toNumber() / 1e6;

console.log(`\nOperator  ${operatorAddress}  (${operatorBalance.toFixed(3)} tez)`);
if (operatorBalance < FUND_TEZ + 1) {
    console.log(
        `\nNot enough to fund the ${KEY.name} with ${FUND_TEZ} tez and cover the transfer.\n`,
    );
    process.exit(1);
}

// Reuse an existing agent rather than stranding funds in one nobody records.
const existing = process.env[`${KEY.env}_SK`];
let agentSk: string;
if (existing) {
    agentSk = existing;
    console.log(`${KEY.label}    reusing ${KEY.env}_SK from the environment`);
} else {
    agentSk = b58Encode(crypto.randomBytes(32), PrefixV2.Ed25519Seed);
    console.log(`${KEY.label}    generated a new key`);
}

const agent = await InMemorySigner.fromSecretKey(agentSk);
const agentAddress = await agent.publicKeyHash();
const agentBalance = (await tezos.tz.getBalance(agentAddress)).toNumber() / 1e6;
const revealed = Boolean(await tezos.rpc.getManagerKey(agentAddress).catch(() => null));

console.log(
    `          ${agentAddress}  (${agentBalance.toFixed(3)} tez, ${revealed ? "revealed" : "not revealed"})`,
);

if (agentAddress === operatorAddress) {
    console.log(`\nThe ${KEY.name} and the operator are the same address. The whole point of the`);
    console.log("split is that a leaked working key cannot touch the operator's contracts or");
    console.log("their balance, so the deploy refuses this.\n");
    process.exit(1);
}
if (CARDS && agentAddress === process.env.ALEA_AGENT_ADDRESS) {
    console.log("\nThe minter and the agent are the same address. An account has one counter,");
    console.log("and two loops signing with it knock each other's operations out.\n");
    process.exit(1);
}

const needsFunding = agentBalance < KEY.low;
const needsReveal = !revealed;

console.log("\nTo do");
console.log(`  ${needsFunding ? "send" : "skip"}    fund the ${KEY.name} with ${FUND_TEZ} tez`);
console.log(`  ${needsReveal ? "send" : "skip"}    reveal the ${KEY.name}'s key`);

if (DRY_RUN) {
    console.log("\nDry run. Nothing sent.\n");
    if (!existing) {
        console.log("The generated key is not saved anywhere. A real run prints it.\n");
    }
    process.exit(0);
}

if (needsFunding) {
    console.log(`\nFunding ${agentAddress}…`);
    const op = await tezos.contract.transfer({ to: agentAddress, amount: FUND_TEZ });
    await op.confirmation();
    console.log(`  ${op.hash}`);
}

if (needsReveal) {
    // Sent by hand, never bundled with the agent's first real operation. On
    // this chain `hard_gas_limit_per_operation` equals the per-block limit,
    // so a reveal riding along overflows and the batch is refused. The symptom
    // is an agent that is funded, looks fine, and lands nothing.
    console.log(`\nRevealing ${agentAddress}…`);
    const t = new TezosToolkit(RPC);
    t.setProvider({ signer: agent });
    const branch = (await t.rpc.getBlockHeader()).hash;
    const protocol = (await t.rpc.getProtocols()).protocol;
    const counter = parseInt((await t.rpc.getContract(agentAddress)).counter ?? "0", 10);
    const contents = [
        {
            kind: "reveal",
            source: agentAddress,
            // A public key and the envelope, nothing else.
            fee: String(feeFor({ gas: 5_000, bytes: 100 })),
            counter: String(counter + 1),
            gas_limit: "5000",
            storage_limit: "0",
            public_key: await agent.publicKey(),
        },
    ];
    const forged = await t.rpc.forgeOperations({ branch, contents } as never);
    const sig = await agent.sign(forged, new Uint8Array([3]));
    await t.rpc.preapplyOperations([
        { branch, contents, protocol, signature: sig.prefixSig },
    ] as never);
    const hash = await t.rpc.injectOperation(sig.sbytes);
    console.log(`  ${hash}, waiting…`);

    let ok = false;
    for (let i = 0; i < 45; i++) {
        await new Promise((r) => setTimeout(r, 4000));
        if (await t.rpc.getManagerKey(agentAddress).catch(() => null)) {
            ok = true;
            break;
        }
    }
    if (!ok) {
        console.log("\n  Not confirmed. Check the operation before running this again.\n");
        process.exit(1);
    }
    console.log("  revealed");
}

console.log(`\nThe ${KEY.name} is ready. Put this in .env, and nowhere a browser can read it:\n`);
console.log(`${KEY.env}_ADDRESS=${agentAddress}`);
console.log(`${KEY.env}_SK=${agentSk}`);
if (CARDS) {
    console.log("\nIt can mint cards the card contract has not minted yet, and nothing else.");
    console.log("Losing it costs the tez in it and the cards minted before the admin pauses");
    console.log("the contract or names another minter. The address goes into the deploy, the");
    console.log("secret onto the provider's machine alone.\n");
} else {
    console.log("\nIt signs set_token_metadata and nothing else. It cannot pause a");
    console.log("generator, move a token, change a price, or touch the provider");
    console.log("contract's balance. Losing it costs you the gas in it and nothing more.");
    console.log("Top it up when it runs low; a publish costs about 0.0066 tez.\n");
}
