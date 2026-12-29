/** Every write this app makes, and so every signature it can ask for. */
import type { AccountInfo, DAppClient, TezosOperationType } from "@tezos-x/octez.connect-sdk";
import { rpcUrl, tzktApi } from "./config";
import { addresses, allFactories, currentFactory, currentMarketplace } from "./router";
import { indexerFetch } from "./tzkt";
import { feeFor } from "@provider/fees";
import { yieldToMain } from "./utils";

interface OpResult {
    hash: string;
}

/**
 * What an operation declares, so nothing has to estimate it.
 *
 * Estimation does not work on this chain. `hard_gas_limit_per_operation`
 * equals the per-block limit, so a simulation submitted at the operation
 * maximum, which is what every estimator does, is refused by the node before it
 * reaches the contract, under whatever error the simulator hit first.
 * `non_existing_contract`, for a contract that plainly exists, is the usual
 * one.
 *
 * A baker's fee floor is roughly 100 + 0.1 per gas unit + 1 per byte, in mutez,
 * charged against the limits declared here and not the gas consumed. Paying
 * under it is silent: the operation injects, returns a hash, and sits in the
 * mempool until it expires. Unused gas is not charged, so these are generous.
 */
interface Limits {
    gas: number;
    storage: number;
    /** Payload size, for the fee floor's per-byte term. */
    bytes?: number;
}

/** `hard_gas_limit_per_operation`, read live and cached: shadownet and
 *  mainnet do not agree on it. */
let gasCeiling: Promise<number> | null = null;
async function hardGasCeiling(): Promise<number> {
    if (!gasCeiling) {
        gasCeiling = fetch(`${rpcUrl()}/chains/main/blocks/head/context/constants`)
            .then((r) => r.json())
            .then((c: { hard_gas_limit_per_operation: string }) =>
                Number(c.hard_gas_limit_per_operation),
            )
            .catch(() => 1_040_000);
    }
    return gasCeiling;
}

/** `hard_storage_limit_per_operation`, read live and cached for the same
 *  reason as hardGasCeiling: a protocol constant, not a number to guess at.
 *  60,000 on shadownet today, which is also why append_code's own storage
 *  limit is hardcoded there — it is already at the ceiling. */
let storageCeiling: Promise<number> | null = null;
async function hardStorageCeiling(): Promise<number> {
    if (!storageCeiling) {
        storageCeiling = fetch(`${rpcUrl()}/chains/main/blocks/head/context/constants`)
            .then((r) => r.json())
            .then((c: { hard_storage_limit_per_operation: string }) =>
                Number(c.hard_storage_limit_per_operation),
            )
            .catch(() => 60_000);
    }
    return storageCeiling;
}

/** Creating a token: ledger, token_metadata, provider view and collaborator payouts. */
const MINT: Limits = { gas: 150_000, storage: 1_000 };
/** A big_map write or a small storage change. */
const SMALL: Limits = { gas: 30_000, storage: 400 };
/** Moving a token, which touches the ledger and an operator set. */
const TRANSFER: Limits = { gas: 60_000, storage: 500 };
/**
 * Escrowing or settling a token through the marketplace: a listing or offer
 * row here, royalty and seller payouts, and an inter-contract transfer that
 * writes the generator's ledger.
 */
const LIST: Limits = { gas: 150_000, storage: 1_000 };

/**
 * The parameter's real serialized length, rather than a guess at it.
 *
 * The fee floor is charged per byte of the operation, and a generator's deploy
 * carries the artist's own metadata: a description they typed, a cover URI, a
 * params schema, a libraries record. A fixed allowance for all that is a number
 * that is right until somebody writes a long description.
 */
async function packedBytes(value: unknown): Promise<number> {
    const { packDataBytes } = await import("@taquito/michel-codec");
    return packDataBytes(value as never).bytes.length / 2;
}

interface Call {
    destination: string;
    entrypoint: string;
    value: unknown;
    amountMutez?: number | bigint;
    limits?: Limits;
}

const detail = (c: Call) => {
    const limits = c.limits ?? SMALL;
    return {
        kind: "transaction" as TezosOperationType.TRANSACTION,
        destination: c.destination,
        amount: String(c.amountMutez ?? 0),
        parameters: { entrypoint: c.entrypoint, value: c.value as never },
        fee: String(feeFor({ gas: limits.gas, bytes: limits.bytes ?? 500 })),
        gas_limit: String(limits.gas),
        storage_limit: String(limits.storage),
    } as never;
};

function normalizeOpError(err: unknown): Error {
    let raw = "";
    try {
        raw =
            err instanceof Error
                ? `${err.message} ${JSON.stringify(err)}`
                : typeof err === "string"
                  ? err
                  : JSON.stringify(err);
    } catch {
        raw = err instanceof Error ? err.message : String(err);
    }

    if (raw.includes("SOLD_OUT")) {
        return new Error("This generator is sold out.");
    }
    if (raw.includes("PAUSED")) {
        return new Error("Sales are paused.");
    }
    if (raw.includes("WRONG_PRICE")) {
        return new Error("The price changed. Refresh and try again.");
    }
    if (raw.includes("NO_LISTING")) {
        return new Error("Someone else already bought or removed this listing.");
    }
    if (raw.includes("NO_OFFER")) {
        return new Error("That offer is no longer standing.");
    }
    if (
        raw.includes("counter_in_the_past") ||
        raw.includes("branch_delayed") ||
        raw.includes("already_used")
    ) {
        return new Error(
            "Another operation from your wallet is still settling. Wait a few seconds and try again.",
        );
    }

    return err instanceof Error ? err : new Error("That did not go through");
}

/**
 * Several calls, one signature, all or nothing. Tezos applies a batch
 * atomically, so a failure in the last call reverts the earlier ones, which is
 * what makes granting an operator and using the grant safe to send together.
 */
async function sendBatch(client: DAppClient, calls: Call[]): Promise<OpResult> {
    try {
        const result = await client.requestOperation({ operationDetails: calls.map(detail) });
        return { hash: (result as { transactionHash: string }).transactionHash };
    } catch (err) {
        throw normalizeOpError(err);
    }
}

async function send(
    client: DAppClient,
    destination: string,
    entrypoint: string,
    value: unknown,
    amountMutez: number | bigint = 0,
    limits: Limits = SMALL,
): Promise<OpResult> {
    return sendBatch(client, [{ destination, entrypoint, value, amountMutez, limits }]);
}

const str = (v: string) => ({ string: v });
const int = (v: number | string | bigint) => ({ int: String(v) });
const bytes = (hex: string) => ({ bytes: hex.replace(/^0x/, "") });

/**
 * Where a new listing or offer goes. Anything that already exists carries the
 * address of the marketplace it was made on, and acting on it takes that
 * address, because the wrong one fails after the wallet has asked to sign.
 */
async function marketplace(): Promise<string> {
    const a = await currentMarketplace();
    if (!a) throw new Error("No marketplace is configured for this network.");
    return a;
}

async function registry(): Promise<string> {
    const a = (await addresses()).registry;
    if (!a) throw new Error("No registry is configured for this network.");
    return a;
}

/**
 * List a provider contract, or take it off the list.
 *
 * Permissionless, and free: `register` refuses tez and asks nobody's
 * permission. It calls `get_render_gas`, `get_agent` and `get_operator` on the
 * contract and fails with NOT_A_PROVIDER when any of them does not answer, so
 * an address that could never be used cannot be listed. That is a type check
 * and not an endorsement, which the page says too.
 */
export async function registerProvider(client: DAppClient, provider: string): Promise<OpResult> {
    return send(client, await registry(), "register", str(provider), 0, SMALL);
}

export async function deregisterProvider(client: DAppClient, provider: string): Promise<OpResult> {
    return send(client, await registry(), "deregister", str(provider), 0, SMALL);
}

/** The operator's own controls, on a provider contract they administer. */
export function setRenderGas(
    client: DAppClient,
    provider: string,
    priceMutez: bigint,
): Promise<OpResult> {
    return send(client, provider, "set_render_gas", int(priceMutez));
}

export function setAgent(client: DAppClient, provider: string, agent: string): Promise<OpResult> {
    return send(client, provider, "set_agent", str(agent));
}

/**
 * Take earned tez out. The contract is paid per render and holds the balance
 * until the operator moves it, so this is the only way money leaves.
 */
export async function withdrawFromProvider(
    client: DAppClient,
    provider: string,
    amountMutez: bigint,
    to: string,
): Promise<OpResult> {
    const p = await encode(provider, "withdraw", { amount: amountMutez.toString(), to_: to });
    return send(client, provider, p.entrypoint, p.value, 0, TRANSFER);
}

export function utf8ToHex(s: string): string {
    return Array.from(new TextEncoder().encode(s))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
}

/**
 * Mint one edition. The amount covers the price and the render gas together,
 * and this operation's hash becomes the piece's seed.
 */
export function mint(
    client: DAppClient,
    generator: string,
    params: string,
    totalMutez: bigint,
): Promise<OpResult> {
    const hex = utf8ToHex(params);
    return send(client, generator, "mint", bytes(hex), totalMutez, {
        ...MINT,
        bytes: 500 + hex.length / 2,
    });
}

/** Grant the marketplace the right to move one token, which listing needs. */
export async function addOperator(
    client: DAppClient,
    generator: string,
    owner: string,
    operator: string,
    tokenId: string,
): Promise<OpResult> {
    const p = await encode(generator, "update_operators", [
        { add_operator: { owner, operator, token_id: tokenId } },
    ]);
    return send(client, generator, p.entrypoint, p.value, 0, TRANSFER);
}

/**
 * Encode an entrypoint against the contract's own type, by field name.
 *
 * Michelson pairs are positional and SmartPy lays a record out alphabetically,
 * so `list_token(collection, token_id, price)` is `(collection, price,
 * token_id)` on chain. Taquito reads the type off the chain and matches on
 * names, which is what keeps a field reordering from passing a price as a
 * token id.
 */
async function encode(
    contractAddress: string,
    entrypoint: string,
    /** Named fields, or a list for an entrypoint that takes one. */
    args: Record<string, unknown> | unknown[],
): Promise<{ entrypoint: string; value: unknown }> {
    const { TezosToolkit } = await import("@taquito/taquito");
    const c = await new TezosToolkit(rpcUrl()).contract.at(contractAddress);
    const methods = c.methodsObject as unknown as Record<
        string,
        (a: unknown) => {
            toTransferParams: () => { parameter?: { entrypoint: string; value: unknown } };
        }
    >;
    // A generator on a template from before this entrypoint existed has no
    // method here, and `allFactories()` keeps every historical factory
    // reachable, so one can still turn up in a current list.
    if (typeof methods[entrypoint] !== "function") {
        throw new Error(`${contractAddress} has no ${entrypoint} entrypoint.`);
    }
    const parameter = methods[entrypoint](args).toTransferParams().parameter;
    if (!parameter) throw new Error(`${entrypoint} encoded to nothing.`);
    return parameter;
}

/**
 * Grant, list, revoke. One signature, one operation.
 *
 * The marketplace escrows the token, which it can only do as an operator.
 * `list_token` transfers inside this same operation, so the grant is needed for
 * the length of one call: left standing it is open permission to move that
 * token again, on a token the marketplace no longer holds once the listing is
 * filled or cancelled.
 */
export async function listToken(
    client: DAppClient,
    generator: string,
    owner: string,
    tokenId: string,
    priceMutez: bigint,
): Promise<OpResult> {
    const market = await marketplace();
    const [grant, list, revoke] = await Promise.all([
        encode(generator, "update_operators", [
            { add_operator: { owner, operator: market, token_id: tokenId } },
        ]),
        encode(market, "list_token", {
            collection: generator,
            token_id: tokenId,
            price: priceMutez.toString(),
        }),
        encode(generator, "update_operators", [
            { remove_operator: { owner, operator: market, token_id: tokenId } },
        ]),
    ]);

    return sendBatch(client, [
        {
            destination: generator,
            entrypoint: grant.entrypoint,
            value: grant.value,
            limits: TRANSFER,
        },
        { destination: market, entrypoint: list.entrypoint, value: list.value, limits: LIST },
        {
            destination: generator,
            entrypoint: revoke.entrypoint,
            value: revoke.value,
            limits: TRANSFER,
        },
    ]);
}

/** Accept an offer, in one operation, for the same reasons as listing. */
export async function acceptOfferFor(
    client: DAppClient,
    generator: string,
    owner: string,
    tokenId: string,
    offerId: number,
    /** The marketplace holding the offer. The grant and the accept both name it. */
    market: string,
): Promise<OpResult> {
    const [grant, accept, revoke] = await Promise.all([
        encode(generator, "update_operators", [
            { add_operator: { owner, operator: market, token_id: tokenId } },
        ]),
        Promise.resolve({ entrypoint: "accept_offer", value: int(offerId) }),
        encode(generator, "update_operators", [
            { remove_operator: { owner, operator: market, token_id: tokenId } },
        ]),
    ]);

    return sendBatch(client, [
        {
            destination: generator,
            entrypoint: grant.entrypoint,
            value: grant.value,
            limits: TRANSFER,
        },
        { destination: market, entrypoint: accept.entrypoint, value: accept.value, limits: LIST },
        {
            destination: generator,
            entrypoint: revoke.entrypoint,
            value: revoke.value,
            limits: TRANSFER,
        },
    ]);
}

/**
 * Take a listing down and sell into an offer, in one operation.
 *
 * Listing escrows the token, and `accept_offer` transfers from the sender, so a
 * listed piece has nothing to move until the listing comes down. Split across
 * two signatures the seller is exposed between them, and the buyer can cancel
 * once the piece is back. Each call's internal operations run before the next
 * call begins, so the token is in the seller's hands by the time the accept
 * reaches for it, and a cancelled offer reverts all four.
 *
 * The listing and the offer can live in different marketplaces. Each call goes
 * to the contract holding the thing it acts on, and the grant names the one
 * doing the transfer.
 */
export async function delistAndAcceptOffer(
    client: DAppClient,
    generator: string,
    owner: string,
    tokenId: string,
    listingId: number,
    /** The marketplace holding the listing, from the listing. */
    listingMarket: string,
    offerId: number,
    /** The marketplace holding the offer, from the offer. */
    offerMarket: string,
): Promise<OpResult> {
    const [grant, revoke] = await Promise.all([
        encode(generator, "update_operators", [
            { add_operator: { owner, operator: offerMarket, token_id: tokenId } },
        ]),
        encode(generator, "update_operators", [
            { remove_operator: { owner, operator: offerMarket, token_id: tokenId } },
        ]),
    ]);

    return sendBatch(client, [
        { destination: listingMarket, entrypoint: "delist", value: int(listingId), limits: LIST },
        {
            destination: generator,
            entrypoint: grant.entrypoint,
            value: grant.value,
            limits: TRANSFER,
        },
        {
            destination: offerMarket,
            entrypoint: "accept_offer",
            value: int(offerId),
            limits: LIST,
        },
        {
            destination: generator,
            entrypoint: revoke.entrypoint,
            value: revoke.value,
            limits: TRANSFER,
        },
    ]);
}

export async function delist(
    client: DAppClient,
    listingId: number,
    /** The marketplace holding it, from the listing. */
    marketplaceAddress: string,
): Promise<OpResult> {
    return send(client, marketplaceAddress, "delist", int(listingId), 0, LIST);
}

export async function buyListing(
    client: DAppClient,
    listingId: number,
    priceMutez: bigint,
    /** The marketplace holding it, from the listing. */
    marketplaceAddress: string,
): Promise<OpResult> {
    return send(client, marketplaceAddress, "buy", int(listingId), priceMutez, LIST);
}

export async function makeOffer(
    client: DAppClient,
    generator: string,
    tokenId: string,
    amountMutez: bigint,
): Promise<OpResult> {
    const market = await marketplace();
    // `collection` is the entrypoint's own parameter name, so it is spelled out
    // rather than shorthanded: the key goes on chain.
    const p = await encode(market, "make_offer", { collection: generator, token_id: tokenId });
    return send(client, market, p.entrypoint, p.value, amountMutez, TRANSFER);
}

export async function cancelOffer(
    client: DAppClient,
    offerId: number,
    /** The marketplace holding the escrowed tez, from the offer. */
    marketplaceAddress: string,
): Promise<OpResult> {
    return send(client, marketplaceAddress, "cancel_offer", int(offerId));
}

export async function acceptOffer(
    client: DAppClient,
    offerId: number,
    /** The marketplace holding the offer, from the offer. */
    marketplaceAddress: string,
): Promise<OpResult> {
    return send(client, marketplaceAddress, "accept_offer", int(offerId), 0, TRANSFER);
}

/** Artist controls on their own generator. */
export function setPaused(
    client: DAppClient,
    generator: string,
    paused: boolean,
): Promise<OpResult> {
    return send(client, generator, "set_paused", { prim: paused ? "True" : "False" });
}

export function setPrice(
    client: DAppClient,
    generator: string,
    priceMutez: bigint,
): Promise<OpResult> {
    return send(client, generator, "set_price", int(priceMutez));
}

export function setEditionSize(
    client: DAppClient,
    generator: string,
    size: number,
): Promise<OpResult> {
    return send(client, generator, "set_edition_size", int(size));
}

/**
 * Switch who renders this generator's images.
 *
 * `maxPriceMutez` is the artist's ceiling. The contract reads the provider's
 * live price and fails if it exceeds this, so a provider that raises their
 * price between the quote on screen and the signature cannot silently charge
 * more.
 */
export async function setProvider(
    client: DAppClient,
    generator: string,
    provider: string,
    maxPriceMutez: bigint,
): Promise<OpResult> {
    const p = await encode(generator, "set_provider", {
        provider,
        max_price: maxPriceMutez.toString(),
    });
    return send(client, generator, p.entrypoint, p.value);
}

/**
 * Push a patched `content` document. Artist only, same as any other display
 * field (`contract/aleatory.py:536`): there is no admin key that can do this
 * on their behalf.
 */
export async function pushContent(
    client: DAppClient,
    generator: string,
    contentJson: string,
): Promise<OpResult> {
    const p = await encode(generator, "set_metadata", {
        key: "content",
        value: utf8ToHex(contentJson),
    });
    const bytes = await packedBytes(p.value);
    return send(client, generator, p.entrypoint, p.value, 0, { ...SMALL, bytes });
}

/**
 * The protocol's operation ceiling, less the group's own envelope: a branch
 * hash, a signature, the wrapping tags around a list of calls. Unlike
 * `MAX_CHUNK_BYTES` in `plan.ts`, which margins one call, a batch holds a
 * variable number of them, so each call's own envelope is counted
 * separately below, as `PER_CALL_OVERHEAD_BYTES`, rather than folded into
 * one flat margin sized for a single call.
 */
const MAX_BATCH_BYTES = 32_768 - 300;

/**
 * What `packedBytes(p.value)` never counts for one call in a batch: the
 * destination address, the entrypoint name, and the fee, gas_limit,
 * storage_limit and counter fields. Generous on purpose, since this is a
 * margin and not a measurement.
 */
const PER_CALL_OVERHEAD_BYTES = 150;

export interface ContentPushResult {
    results: OpResult[];
    skipped: { generator: string; reason: string }[];
}

/**
 * The same push, across several generators, grouped so no signature exceeds
 * the operation size ceiling. Encoded one at a time rather than behind
 * `Promise.all`, so a generator on a template old enough to lack
 * `set_metadata` lands in `skipped` instead of failing every other update
 * in the same call.
 */
export async function pushContentBatch(
    client: DAppClient,
    updates: { generator: string; contentJson: string }[],
): Promise<ContentPushResult> {
    const encoded: {
        generator: string;
        p: { entrypoint: string; value: unknown };
        bytes: number;
    }[] = [];
    const skipped: { generator: string; reason: string }[] = [];
    for (const u of updates) {
        try {
            const p = await encode(u.generator, "set_metadata", {
                key: "content",
                value: utf8ToHex(u.contentJson),
            });
            const bytes = (await packedBytes(p.value)) + PER_CALL_OVERHEAD_BYTES;
            encoded.push({ generator: u.generator, p, bytes });
        } catch (e) {
            skipped.push({
                generator: u.generator,
                reason: e instanceof Error ? e.message : "Could not encode this update.",
            });
        }
    }

    const batches: (typeof encoded)[] = [];
    let current: typeof encoded = [];
    let currentBytes = 0;
    for (const call of encoded) {
        if (current.length > 0 && currentBytes + call.bytes > MAX_BATCH_BYTES) {
            batches.push(current);
            current = [];
            currentBytes = 0;
        }
        current.push(call);
        currentBytes += call.bytes;
    }
    if (current.length > 0) batches.push(current);

    const results: OpResult[] = [];
    for (const batch of batches) {
        results.push(
            await sendBatch(
                client,
                batch.map((call) => ({
                    destination: call.generator,
                    entrypoint: call.p.entrypoint,
                    value: call.p.value,
                    limits: { ...SMALL, bytes: call.bytes },
                })),
            ),
        );
    }
    return { results, skipped };
}

/** Let Aleatory's keys publish metadata for unrevealed pieces, or stop them. */
export function setTrustResolver(
    client: DAppClient,
    generator: string,
    trusted: boolean,
): Promise<OpResult> {
    return send(client, generator, "set_trust_resolver", {
        prim: trusted ? "True" : "False",
    });
}

export interface DeployParams {
    /** The generator itself, hex, no prefix. The art lives in contract storage. */
    codeHex: string;
    /** How `codeHex` is encoded. `identity` unless it needed compressing. */
    codeEncoding: "identity" | "gzip";
    /** SHA-256 of the DECODED source, hex, no prefix. */
    codeHashHex: string;
    /** Only for a generator past the operation cap. Empty when `codeHex` is set. */
    codeUri: string;
    /** 0 for an open edition. */
    editionSize: number;
    priceMutez: bigint;
    /** Address to basis points. The contract caps the total at 2500. */
    royalties: Record<string, number>;
    /**
     * Address to basis points of the mint price. The contract requires these
     * to total exactly 10000, to name at most eight recipients, and to
     * include the signer.
     */
    collabShares: Record<string, number>;
    /**
     * Which of those recipients the artist names as co-authors. A subset of
     * `collabShares`, and it has to include the signer. Everyone paid and
     * left out of this is a cut, never a credit.
     */
    collabCreditable: string[];
    /** `ipfs://` pointer to the document every piece mints carrying. */
    pendingMetadataUri: string;
    startPaused: boolean;
    trustResolver: boolean;
    provider: string;
    /** The artist's ceiling on the provider's per-piece charge. */
    maxRenderGasMutez: bigint;
    /** TZIP-016 contract metadata, key to UTF-8 string. */
    metadata: Record<string, string>;
}

/**
 * Originate a generator through the factory. The artist's one signature.
 *
 * Taquito encodes the parameter against the factory's own type, read from the
 * chain. A record's Michelson layout sorts its fields, and a map's keys go in
 * the protocol's order for their type, which for addresses is their binary form
 * and not their text. Both are invisible until an artist's signature is
 * rejected.
 *
 * The caller is written in as administrator in the generator's initial
 * storage, so nothing passes through us and the storage burn is charged to the
 * artist's own wallet.
 */
/**
 * What a generator currently holds, and whether it is closed.
 *
 * A chunked publish is several signatures, and a wallet closed between two of
 * them leaves a real contract holding part of its own art. Resuming asks the
 * chain what arrived rather than trusting anything the browser kept, so a
 * reload, another machine or another day all continue from the same place.
 *
 * The bytes come back, not just their length, because appending is blind: the
 * caller has to prove what is there is the beginning of what it is sending
 * before it adds to it.
 */
export async function readCode(
    generator: string,
): Promise<{ hex: string; sealed: boolean; encoding: "identity" | "gzip" }> {
    const res = await indexerFetch(`${tzktApi()}/v1/contracts/${generator}/storage`, {
        cache: "no-store",
    });
    if (!res.ok) throw new Error(`Could not read ${generator}.`);
    const s = (await res.json()) as {
        art?: { code?: string; code_sealed?: boolean; code_encoding?: string };
    };
    // An unrelated contract has no `art` at all, and reading that as an empty
    // generator makes every unrelated contract look like one waiting for its
    // first chunk.
    if (!s.art || typeof s.art.code_sealed !== "boolean") {
        throw new Error(`${generator} is not an Aleatory generator.`);
    }
    return {
        hex: (s.art.code ?? "").replace(/^0x/, "").toLowerCase(),
        sealed: s.art.code_sealed === true,
        // Fixed at origination; append_code never rewrites it.
        encoding: s.art.code_encoding === "gzip" ? "gzip" : "identity",
    };
}

/**
 * The generator a deploy originated, once the chain has it.
 *
 * The deploy returns an operation hash and the address is decided by the
 * protocol, so the chunks that follow have nowhere to go until the origination
 * is visible.
 *
 * Read from the operation group itself. `/operations/originations` has no
 * `hash` filter: TzKT ignores query parameters it does not recognise, so
 * passing one returns the whole table, and taking the first row of that is how
 * chunks of somebody's generator were offered to an unrelated counter
 * contract.
 */
export async function generatorFromDeploy(hash: string, timeoutMs = 120_000): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const res = await indexerFetch(`${tzktApi()}/v1/operations/${hash}`, {
            cache: "no-store",
        }).catch(() => null);
        if (res?.ok) {
            const rows = (await res.json()) as {
                type?: string;
                originatedContract?: { address?: string };
            }[];
            const address = rows.find((r) => r.type === "origination")?.originatedContract?.address;
            if (address) return address;
        }
        await new Promise((r) => setTimeout(r, 3_000));
        await yieldToMain();
    }
    // Most often this is an operation the bakers never took. A fee under the
    // floor is not an error anywhere: it injects, returns a hash, and is
    // dropped from the mempool, so the only symptom is an address that never
    // arrives. Saying "not indexed yet" sends people to look at the indexer.
    throw new Error(
        "The deploy was signed but no contract has appeared. It may not have been included in a block. Check the operation hash on the explorer; if it is not there, it was dropped and can be published again.",
    );
}

/**
 * That this address is a generator one of our factories made.
 *
 * Checked before anything is appended to it. `append_code` takes bytes and the
 * artist's signature, and the cost of sending those to the wrong contract is
 * not recoverable, so the address is confirmed against the router rather than
 * trusted because a lookup returned it.
 */
export async function isOurGenerator(generator: string): Promise<boolean> {
    // No `select`. TzKT ignores parameters it does not support rather than
    // refusing them, and `select=creator` here returns the whole record, whose
    // own `address` is the contract asked about. Reading that as the creator
    // compares a generator to the factory list and finds it foreign.
    const res = await indexerFetch(`${tzktApi()}/v1/contracts/${generator}`, {
        cache: "no-store",
    }).catch(() => null);
    if (!res?.ok) return false;
    const row = (await res.json()) as { creator?: { address?: string } };
    const creator = row.creator?.address ?? "";
    if (!creator) return false;
    return (await allFactories()).includes(creator);
}

/**
 * Add one chunk to the end of a generator's code. Artist only, and refused
 * once sealed.
 *
 * `at` is the length the caller believes is already written. The contract
 * refuses the write unless that is what it holds, which is what stops a chunk
 * being applied twice: a retry cannot know whether an operation still in
 * flight has landed, and `code` cannot be shortened afterwards.
 *
 * Generators from a factory originated before that entrypoint took an offset
 * are still out there, and some of them are unsealed. They are finished with
 * the signature they have. The parameter is encoded against the type read from
 * the contract itself rather than assumed, so which one it is comes from the
 * chain.
 *
 * The storage limit is the chunk: these bytes land in the contract's storage
 * and the artist pays the burn, the same way the inline path pays it inside
 * the deploy.
 *
 * The gas limit comes from `simulateAppendGas`, not a constant:
 * `self.data.art.code = sp.concat([...])` costs gas on the combined length of
 * both sides, and that cost is not linear in size.
 */
export async function appendCode(
    client: DAppClient,
    generator: string,
    chunkHex: string,
    at: number,
    onWillSign?: () => void,
): Promise<OpResult> {
    const hex = chunkHex.replace(/^0x/, "");
    const size = Math.ceil(hex.length / 2);

    const p = await encode(generator, "append_code", { chunk: hex, at }).catch(() =>
        // A template from before the offset, which takes the bytes alone.
        encode(generator, "append_code", [hex]),
    );
    await yieldToMain();
    const account = await client.getActiveAccount();
    if (!account) throw new Error("No wallet is connected.");
    const gas = await simulateAppendGas(generator, p.entrypoint, p.value, account);
    const limits: Limits = { gas, storage: size + 100, bytes: size + 500 };
    onWillSign?.();
    await yieldToMain();
    return send(client, generator, p.entrypoint, p.value, 0, limits);
}

/** Room for the reveal, well inside what a simulated call leaves free under
 *  the block limit. */
const REVEAL_GAS = 10_000;

const NEVER_SENT =
    "This wallet has never sent anything, so it can't publish this yet. Send a little XTZ from it to any address, then publish again.";

/**
 * Run one call against the node without signing it. A dummy signature is
 * enough: `simulateOperation` does not check it.
 *
 * A wallet that has never sent anything has no public key on chain, and the
 * node refuses its operations until one reveals it. The wallet puts that
 * reveal in front of what it signs, so the simulation does too.
 *
 * The reveal pays gas for the size of everything sent with it. Wallets built
 * on Taquito give it a fixed amount, and the node refuses the whole operation
 * when a large generator needs more, so that is caught here, before the wallet
 * asks to sign. A tz4 reveal needs a proof only the wallet can make.
 */
export async function simulateCall(
    account: Pick<AccountInfo, "address" | "publicKey">,
    call: { destination: string; entrypoint: string; value: unknown; gas: number; storage: number },
): Promise<OperationMetadata | undefined> {
    const { TezosToolkit, getRevealGasLimit } = await import("@taquito/taquito");
    const rpc = new TezosToolkit(rpcUrl()).rpc;
    const source = account.address;

    const [contract, managerKey, header, chainId] = await Promise.all([
        rpc.getContract(source),
        rpc.getManagerKey(source),
        rpc.getBlockHeader(),
        rpc.getChainId(),
    ]);
    if (!managerKey && (!account.publicKey || source.startsWith("tz4"))) {
        throw new Error(NEVER_SENT);
    }

    const transaction = {
        kind: "transaction",
        gas_limit: String(call.gas),
        storage_limit: String(call.storage),
        amount: "0",
        destination: call.destination,
        parameters: { entrypoint: call.entrypoint, value: call.value },
    };
    const reveal = {
        kind: "reveal",
        gas_limit: String(REVEAL_GAS),
        storage_limit: "0",
        public_key: account.publicKey,
    };
    const contents = (managerKey ? [transaction] : [reveal, transaction]).map((op, i) => ({
        ...op,
        source,
        fee: "0",
        counter: String(Number(contract.counter) + 1 + i),
    }));

    const result = await rpc.simulateOperation({
        operation: {
            branch: header.hash,
            contents: contents as never,
            signature:
                "edsigtXomBKi5CTRf5cjATJWSyaRvhfYNHqSUGrn4SdbYRcGwQrUGjzEfQDTuqHhuA8b2d8NarZjz8TRf65WkpQmo423BtomS8Q",
        },
        chain_id: chainId,
    });

    const metadata = (result.contents as unknown as { metadata?: OperationMetadata }[]).map(
        (op) => op.metadata,
    );
    const firstGas = Number(metadata[0]?.operation_result?.consumed_milligas ?? 0) / 1000;
    if (!managerKey && firstGas > getRevealGasLimit(source)) throw new Error(NEVER_SENT);
    return metadata.at(-1);
}

/**
 * What `append_code` is about to cost, from a live simulation.
 *
 * `provisional` is for the trial run only, sized off the live ceiling so the
 * simulation itself cannot run out and truncate the real number.
 */
async function simulateAppendGas(
    generator: string,
    entrypoint: string,
    value: unknown,
    account: AccountInfo,
): Promise<number> {
    const provisional = Math.floor((await hardGasCeiling()) * 0.9);
    const metadata = await simulateCall(account, {
        destination: generator,
        entrypoint,
        value,
        gas: provisional,
        storage: 60_000,
    });

    const op = metadata?.operation_result;
    if (!op || op.status !== "applied") {
        throw new Error(
            `Could not price this chunk: the chain's own simulation reported ${op?.status ?? "no result"}.`,
        );
    }
    const consumed = Math.ceil(Number(op.consumed_milligas) / 1000);
    // The margin is generous: it costs a fraction of a cent, and running out
    // strands the generator unsealed for good.
    return Math.min(Math.ceil(consumed * 2.5) + 10_000, provisional);
}

interface OperationResult {
    status: string;
    consumed_milligas?: string;
    paid_storage_size_diff?: string;
    errors?: { id: string }[];
}

/** Sibling of `operation_result` under `metadata`, not nested inside it: the
 *  origination that carries a deploy's real storage cost shows up here. */
interface OperationMetadata {
    operation_result?: OperationResult;
    internal_operation_results?: { result?: OperationResult }[];
}

/**
 * What deploying this generator will actually burn in storage, from a live
 * simulation, rather than ORIGINATION_OVERHEAD_BYTES's flat guess. The
 * overhead an origination burns beyond the code itself scales with the
 * artist's own metadata (description, tags, aleatory:params), and a flat
 * margin sized for a typical generator falls short for a generator whose
 * metadata is unusually large: `storage_exhausted` on chain, mid-origination,
 * after the wallet has already asked to sign.
 *
 * Same simulation as `simulateAppendGas`, read for `paid_storage_size_diff`
 * instead of gas: the outer transaction's own diff plus every internal
 * operation's (the origination lands as one of those).
 */
async function simulateDeployStorage(
    factory: string,
    entrypoint: string,
    value: unknown,
    account: AccountInfo,
): Promise<number> {
    const [gasCeilingValue, storageCeilingValue] = await Promise.all([
        hardGasCeiling(),
        hardStorageCeiling(),
    ]);
    const metadata = await simulateCall(account, {
        destination: factory,
        entrypoint,
        value,
        gas: Math.floor(gasCeilingValue * 0.9),
        // The protocol's own ceiling, not a guess above it: this run is for
        // pricing only, sized so it cannot itself run out and truncate the
        // real number, but a storage_limit over the ceiling is refused before
        // the simulation even runs.
        storage: storageCeilingValue,
    });
    const op = metadata?.operation_result;
    if (!op || op.status !== "applied") {
        const errors = [
            op?.errors,
            ...(metadata?.internal_operation_results ?? []).map((r) => r.result?.errors),
        ]
            .flatMap((e) => e ?? [])
            .map((e) => e.id);
        throw new Error(
            `Could not price this deploy: the chain's own simulation reported ${op?.status ?? "no result"}` +
                (errors.length ? ` (${errors.join(", ")}).` : "."),
        );
    }
    const outer = Number(op.paid_storage_size_diff ?? 0);
    const inner = (metadata?.internal_operation_results ?? []).reduce(
        (sum, r) => sum + Number(r.result?.paid_storage_size_diff ?? 0),
        0,
    );
    // The margin is generous: it costs a fraction of a cent, and running out
    // strands the origination mid-flight. Clamped to the same ceiling as the
    // simulation itself, since asking for more is refused outright rather
    // than failing on actual use.
    return Math.min(Math.ceil((outer + inner) * 1.25) + 2_000, storageCeilingValue);
}

/**
 * Close the generator. Nothing writes the code afterwards and minting is
 * refused until this lands.
 */
export async function sealCode(
    client: DAppClient,
    generator: string,
    onWillSign?: () => void,
): Promise<OpResult> {
    onWillSign?.();
    await yieldToMain();
    return send(client, generator, "seal_code", { prim: "Unit" }, 0, SMALL);
}

/**
 * Take the credit for a generator somebody named you on. Their share is
 * already being paid; this is what puts their name on it.
 */
export async function acceptCollaboration(
    client: DAppClient,
    generator: string,
): Promise<OpResult> {
    return send(client, generator, "accept_collaboration", { prim: "Unit" }, 0, SMALL);
}

export async function deployGenerator(
    client: DAppClient,
    params: DeployParams,
    onWillSign?: () => void,
): Promise<OpResult & { storageBytes: number }> {
    const factory = await currentFactory();
    if (!factory) throw new Error("No factory is configured for this network.");

    const { TezosToolkit, MichelsonMap } = await import("@taquito/taquito");
    const contract = await new TezosToolkit(rpcUrl()).contract.at(factory);

    const royalties = new MichelsonMap<string, number>();
    for (const [address, bps] of Object.entries(params.royalties)) {
        if (bps > 0) royalties.set(address, bps);
    }

    // Zero-share rows are dropped, like royalties: the contract wants the
    // shares to total 10000, and a member at nothing could not accept the
    // collaboration afterwards because they would not be in the map.
    const collabShares = new MichelsonMap<string, number>();
    for (const [address, bps] of Object.entries(params.collabShares)) {
        if (bps > 0) collabShares.set(address, bps);
    }

    const metadata = new MichelsonMap<string, string>();
    for (const [key, value] of Object.entries(params.metadata)) {
        metadata.set(key, utf8ToHex(value));
    }

    await yieldToMain();

    const transfer = contract.methodsObject
        .deploy({
            code: params.codeHex.replace(/^0x/, ""),
            code_encoding: params.codeEncoding,
            code_hash: params.codeHashHex.replace(/^0x/, ""),
            code_uri: params.codeUri,
            edition_size: params.editionSize,
            price: params.priceMutez.toString(),
            royalties,
            collab_shares: collabShares,
            collab_creditable: params.collabCreditable,
            pending_metadata: utf8ToHex(params.pendingMetadataUri),
            start_paused: params.startPaused,
            trust_resolver: params.trustResolver,
            provider: params.provider,
            max_render_gas: params.maxRenderGasMutez.toString(),
            metadata,
        })
        .toTransferParams();

    const parameter = transfer.parameter;
    if (!parameter) throw new Error("The factory's deploy entrypoint encoded to nothing.");

    await yieldToMain();

    const account = await client.getActiveAccount();
    if (!account) throw new Error("No wallet is connected.");
    if (
        !(params.collabShares[account.address] > 0) ||
        !params.collabCreditable.includes(account.address)
    ) {
        throw new Error("Connected wallet does not match the deployment artist split.");
    }

    // The generator travels inside this operation and lands in the originated
    // contract's storage, so the storage limit scales with both the code and
    // the artist's own metadata. Priced from a live simulation rather than a
    // flat guess: see simulateDeployStorage.
    const storage = await simulateDeployStorage(
        factory,
        parameter.entrypoint,
        parameter.value,
        account,
    );
    const limits: Limits = {
        gas: 60_000,
        storage,
        bytes: await packedBytes(parameter.value),
    };

    onWillSign?.();
    await yieldToMain();

    const result = await send(
        client,
        factory,
        parameter.entrypoint,
        parameter.value,
        transfer.amount ?? 0,
        limits,
    );

    // Carried out so a cost report can quote what this deploy actually burns,
    // rather than repeating ORIGINATION_OVERHEAD_BYTES's flat guess.
    return { ...result, storageBytes: storage };
}
