/**
 * The stamp card minter: takes claims from the line the site writes and mints
 * each card to the wallet that earned it. It runs inside the daemon and signs
 * with the agent's key, in the turns the render loop leaves free (`turns.mts`).
 *
 * Every step can be taken twice. The contract mints one card per wallet and
 * fails a call that asks for a second, and a claim is minted when the chain says
 * so, so a crash, a lost confirmation, a dropped operation or a second copy of
 * this process ends in the same place: one card, or a claim still in line.
 */
import { TezosOperationError, TezosToolkit } from "@taquito/taquito";
import { InMemorySigner } from "@taquito/signer";
import { NETWORK, RPC, siteUrl } from "../src/lib/config";
import { cardTally, readCardRecord, renderCard } from "../src/lib/genuary-card-art";
import {
    addToSpending,
    saveClaim,
    settleClaim,
    STAMP_CARD_CONTRACT,
    waitingClaims,
    type Claim,
} from "../src/lib/genuary-claims";
import { eventWindowEndIso } from "../src/lib/genuary-draw-core.mjs";
import {
    getGenuaryStorePrefix,
    getGenuaryWindowStartIso,
    isRedisConfigured,
} from "../src/lib/genuary-store";
import { feeFor } from "./fees";
import { buildCardDocument, CARD_IMAGE_SIZE } from "./metadata";
import { ensureRevealed, pin, pinJson, warmGateway, warmSite } from "./provider.mts";
import { isStuck, keyFor, recordFailure, recordSuccess } from "./stuck.mts";
import { agentTurns } from "./turns.mts";

/** Cards in one operation. Ten full ones are under 19 KB of the 32 KB a call may be. */
export const CARDS_PER_CALL = 10;
/** Claims read in one turn: a call's worth to mint behind the ones waiting to be final. */
const CLAIMS_PER_TURN = CARDS_PER_CALL * 4;
/** Blocks after which an operation nobody has seen land is sent again. */
export const LOST_AFTER = 10;
/** Blocks a Tezos head can still replace. */
const FINALITY = 2;
/** Mutez that minting leaves the agent, which is hundreds of pieces published. */
export const KEPT_FOR_PIECES = 5e6;

/** The chain ran the call and would not have it. Anything else thrown is the road there. */
export class Refused extends Error {}

export interface MintCard {
    readonly to: string;
    readonly uri: string;
    readonly stamps: string;
}

export interface MintQuote {
    readonly mutez: number;
    /** Signs and injects. `landed` settles once the operation is in a block, or surely lost. */
    send(): Promise<{ readonly hash: string; readonly landed: Promise<unknown> }>;
}

export interface CardChain {
    head(): Promise<number>;
    /** The card each wallet has at a block, by wallet, leaving out the ones with none. */
    cardsOf(wallets: readonly string[], level: number): Promise<ReadonlyMap<string, string>>;
    balance(): Promise<number>;
    /** Simulates the call at the current head. Throws `Refused` with what the chain answers. */
    quote(cards: readonly MintCard[]): Promise<MintQuote>;
}

export interface ClaimLine {
    waiting(
        limit: number,
        skip: (wallet: string) => boolean,
    ): Promise<{ readonly claims: readonly Claim[]; readonly total: number }>;
    save(claim: Claim): Promise<void>;
    settle(claim: Claim): Promise<void>;
    spend(mutez: number): Promise<number>;
}

export interface Failures {
    isStuck(wallet: string): boolean;
    record(wallet: string, error: string): void;
    clear(wallet: string): void;
}

export interface ClaimDeps {
    readonly chain: CardChain;
    readonly line: ClaimLine;
    readonly failures: Failures;
    /** Draws and pins a card, and answers where its document is. */
    readonly pin: (claim: Claim) => Promise<string>;
    /** Runs the signing of one call when the agent's key is free. */
    readonly turn: <T>(sign: () => Promise<T>) => Promise<T>;
    /** Mutez that minting may cost in one UTC day. */
    readonly dailyLimit: number;
    readonly log: (message: string) => void;
}

export interface PassResult {
    readonly minted: number;
    /** Claims still in line, the ones only waiting to be final included. */
    readonly waiting: number;
    /** What stands in the way and needs a person, for the monitor. */
    readonly problem: string | null;
}

const LIMIT_REACHED = "today's limit is reached";
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const tez = (mutez: number) => `${(mutez / 1e6).toFixed(2)} tez`;

/** An answer that would be the same for any card, in words for whoever has to act on it. */
function standstill(message: string): string | null {
    if (message.startsWith(LIMIT_REACHED)) return message;
    if (
        /balance_too_low|subtraction_underflow|cannot_pay_storage_fee|empty_implicit/.test(message)
    ) {
        return "the agent has too little tez";
    }
    if (/\bPAUSED\b/.test(message)) return "the card contract is paused";
    if (/NOT_MINTER/.test(message)) return "the contract names another minter";
    return null;
}

/** One turn at the line: settle what has landed, then mint the next few. */
export async function claimPass(deps: ClaimDeps): Promise<PassResult> {
    const { chain, line, failures, log } = deps;
    const { claims, total } = await line.waiting(CLAIMS_PER_TURN, failures.isStuck);
    if (claims.length === 0) {
        return { minted: 0, waiting: total, problem: total > 0 ? `${total} claims stuck` : null };
    }

    const ready = await reconcile(deps, claims);
    const waiting = total - ready.settled;
    if (ready.open.length === 0) return { minted: 0, waiting, problem: null };

    const cards = await pinned(deps, ready.open.slice(0, CARDS_PER_CALL));
    let minted = 0;
    let problem: string | null = null;
    if (cards.length > 0) {
        // One card can fail a whole call. Alone, the good ones go out and the
        // bad one names itself.
        const calls = [cards, ...(cards.length > 1 ? cards.map((card) => [card]) : [])];
        for (const [i, call] of calls.entries()) {
            try {
                minted += await mint(deps, call);
                if (i === 0) break;
            } catch (e) {
                if (!(e instanceof Refused)) throw e;
                problem = standstill(e.message);
                if (problem) {
                    log(`cards: ${problem}, ${waiting} in line`);
                    break;
                }
                if (call.length > 1) {
                    log(`cards: ${e.message}, one at a time`);
                    continue;
                }
                failures.record(call[0].wallet, e.message);
                log(`card for ${call[0].wallet} FAILED: ${e.message}`);
            }
        }
    }
    return { minted, waiting, problem };
}

/** Reads the chain for each claim, and answers the ones that have no card and none on its way. */
async function reconcile(
    { chain, line, failures }: ClaimDeps,
    claims: readonly Claim[],
): Promise<{ readonly open: Claim[]; readonly settled: number }> {
    const head = await chain.head();
    const now = await chain.cardsOf(
        claims.map((c) => c.wallet),
        head,
    );
    const final = await chain.cardsOf([...now.keys()], Math.max(1, head - FINALITY));
    const open: Claim[] = [];
    let settled = 0;
    for (const claim of claims) {
        const tokenId = now.get(claim.wallet);
        if (tokenId !== undefined) {
            failures.clear(claim.wallet);
            const done: Claim = { ...claim, status: "minted", tokenId };
            if (final.get(claim.wallet) === tokenId) {
                await line.settle(done);
                settled++;
            } else if (claim.status !== "minted") {
                await line.save(done);
            }
            continue;
        }
        const onItsWay = claim.sentLevel !== undefined && head < claim.sentLevel + LOST_AFTER;
        if (!onItsWay) open.push(claim);
    }
    return { open, settled };
}

/** Draws and pins each card that has no document yet. One that fails sits this turn out. */
async function pinned(
    { line, failures, pin, log }: ClaimDeps,
    claims: readonly Claim[],
): Promise<(Claim & { uri: string })[]> {
    const done = await Promise.all(
        claims.map(async (claim) => {
            if (claim.uri) return { ...claim, uri: claim.uri };
            try {
                const uri = await pin(claim);
                await line.save({ ...claim, uri });
                return { ...claim, uri };
            } catch (e) {
                failures.record(claim.wallet, messageOf(e));
                log(`card for ${claim.wallet} was not pinned: ${messageOf(e)}`);
                return null;
            }
        }),
    );
    return done.filter((c) => c !== null);
}

async function mint(
    deps: ClaimDeps,
    claims: readonly (Claim & { uri: string })[],
): Promise<number> {
    const { chain, line, failures } = deps;
    const quote = await chain.quote(
        claims.map(({ wallet, uri, stamps }) => ({ to: wallet, uri, stamps })),
    );
    const sent = await deps.turn(() => send(deps, claims, quote));
    if (sent.length === 0) return 0;
    const cards = await chain.cardsOf(
        sent.map((c) => c.wallet),
        await chain.head(),
    );
    let minted = 0;
    for (const claim of sent) {
        const tokenId = cards.get(claim.wallet);
        if (tokenId === undefined) continue;
        await line.save({ ...claim, status: "minted", tokenId });
        failures.clear(claim.wallet);
        minted++;
    }
    return minted;
}

/** Pays for a call, sends it and sees it into a block. Answers the claims that got there. */
async function send(
    { chain, line, dailyLimit, log }: ClaimDeps,
    claims: readonly (Claim & { uri: string })[],
    quote: MintQuote,
): Promise<readonly Claim[]> {
    if ((await chain.balance()) < quote.mutez + KEPT_FOR_PIECES) {
        throw new Refused("balance_too_low");
    }

    // Counted before it is spent, so a crash in between errs toward stopping.
    const spent = await line.spend(quote.mutez);
    if (spent > dailyLimit) {
        await line.spend(-quote.mutez);
        throw new Refused(`${LIMIT_REACHED}: ${tez(dailyLimit)} a day`);
    }

    const sentLevel = await chain.head();
    const { hash, landed } = await quote.send().catch(async (e: unknown) => {
        await line.spend(-quote.mutez);
        throw e;
    });
    const sent = claims.map((c): Claim => ({ ...c, status: "sent", opHash: hash, sentLevel }));
    // Whatever becomes of the note, the key is not free before the operation has landed.
    const noted = Promise.all(sent.map((c) => line.save(c)));
    noted.catch(() => {});
    log(
        `minting ${claims.length} card${claims.length === 1 ? "" : "s"}, ${tez(quote.mutez)}, ${hash}`,
    );

    const missing = await landed.then(() => null, messageOf);
    await noted;
    if (missing !== null) {
        // Sent, and nobody saw it land. The next turns ask the chain, and send
        // it again once it has had its time.
        log(`  ${hash} not seen in a block yet: ${missing}`);
        return [];
    }
    return sent;
}

/**
 * Draws a card from its record, pins the drawing and the document, and answers
 * the document. `creator` is the address the document credits.
 */
async function pinCard(claim: Claim, creator: string): Promise<string> {
    const card = readCardRecord(claim.stamps);
    if (card.wallet !== claim.wallet) throw new Error("the record names another wallet");
    const svg = Buffer.from(renderCard(card));
    const { default: sharp } = await import("sharp");
    const png = await sharp(svg).resize(CARD_IMAGE_SIZE, CARD_IMAGE_SIZE).png().toBuffer();
    const name = `stamp-card-${claim.wallet}`;
    const [artifactUri, imageUri] = await Promise.all([
        pin(svg, `${name}.svg`, "image/svg+xml"),
        pin(png, `${name}.png`),
    ]);
    const uri = await pinJson(
        buildCardDocument({
            name: card.name,
            ...cardTally(card),
            artifactUri,
            imageUri,
            creator,
            pageUrl: `${siteUrl()}/genuary/stamps/${claim.wallet}`,
            date: claim.at,
        }),
        `${name}.json`,
    );
    // Beside the mint and not ahead of it: a slow gateway is no reason to wait.
    void Promise.all([warmGateway(imageUri), warmGateway(uri), warmSite(imageUri)]);
    return uri;
}

/** What a simulation may use. Under the per-block limits, which it would otherwise be refused for. */
const SIMULATION = { gasLimit: 600_000, storageLimit: 60_000 };
const LANDING_TIMEOUT_SEC = 90;

interface CardStorage {
    administrator: string;
    minter: string;
    claimed: {
        getMultipleValues(
            keys: string[],
            block: number,
        ): Promise<{ get(key: string): { toString(): string } | undefined }>;
    };
}

/** The card contract, through a node. */
async function cardChain(
    tezos: TezosToolkit,
    address: string,
): Promise<CardChain & { readonly administrator: string; readonly minter: string }> {
    const contract = await tezos.contract.at(address);
    const { claimed, administrator, minter } = await contract.storage<CardStorage>();
    const agent = await tezos.signer.publicKeyHash();
    const chain: CardChain = {
        head: async () => (await tezos.rpc.getBlockHeader()).level,
        async cardsOf(wallets, level) {
            const found = await claimed.getMultipleValues([...wallets], level);
            return new Map(
                wallets.flatMap((w) => {
                    const id = found.get(w);
                    return id === undefined ? [] : [[w, id.toString()] as const];
                }),
            );
        },
        balance: async () => (await tezos.tz.getBalance(agent)).toNumber(),
        async quote(cards) {
            const call = contract.methodsObject.mint(
                cards.map(({ to, uri, stamps }) => ({
                    to_: to,
                    metadata_uri: Buffer.from(uri, "utf-8").toString("hex"),
                    stamps,
                })),
            );
            const estimate = await tezos.estimate
                .transfer(call.toTransferParams(SIMULATION))
                .catch((e: unknown) => {
                    // A counter that moved under the simulation says nothing about the card.
                    const refused =
                        e instanceof TezosOperationError && !/counter_in_the_/.test(e.message);
                    throw refused ? new Refused(e.message) : e;
                });
            const gasLimit = Math.ceil(estimate.gasLimit * 1.1);
            const { storageLimit } = estimate;
            const fee = feeFor({ gas: gasLimit, bytes: estimate.opSize });
            return {
                mutez: fee + estimate.burnFeeMutez,
                async send() {
                    const op = await call.send({ gasLimit, storageLimit, fee });
                    return { hash: op.hash, landed: op.confirmation().catch(() => found(cards)) };
                },
            };
        },
    };

    return { ...chain, administrator, minter };

    /**
     * Watches for cards whose operation has not shown up in time. The agent's
     * key is not free while it can still land, which on a chain that has
     * stopped is until the chain goes on.
     */
    async function found([{ to }]: readonly MintCard[]): Promise<void> {
        let lostAt: number | null = null;
        for (;;) {
            const level = await chain.head().catch(() => null);
            if (level !== null) {
                if ((await chain.cardsOf([to], level).catch(() => new Map())).has(to)) return;
                lostAt ??= level + LOST_AFTER;
                if (level >= lostAt) throw new Error("not in a block");
            }
            await new Promise((r) => setTimeout(r, SETTLING_MS));
        }
    }
}

/** How often to look at an empty line, and after an hour without a claim. */
const IDLE_MS = 15_000;
const QUIET_MS = 60_000;
const QUIET_AFTER_MS = 60 * 60_000;
/** About a block: the wait for a card that is minted and not final yet. */
const SETTLING_MS = 6_000;
const PROBLEM_MS = 60_000;
/** The longest sleep before the event ends, so a machine that naps finds the opening. */
const BEFORE_MS = 10 * 60_000;
const DAILY_TEZ = 100;
const MAINNET_CHAIN = "NetXdQprcVkpaWU";

/** Turns in a row that have to fail before the monitor hears of it. */
const FAILURES_TO_REPORT = 4;

export interface CardMinter {
    /** Cuts the current wait short, for a tap or a stop. */
    wake(): void;
    problem(): string | null;
    /** Settles once the loop has stopped. */
    readonly stopped: Promise<void>;
}

/** Signs in to the node, and refuses one on another network than the line's. */
async function connect(key: string, log: (message: string) => void): Promise<ClaimDeps> {
    const tezos = new TezosToolkit(process.env.TEZOS_RPC || RPC[NETWORK]);
    const signer = await InMemorySigner.fromSecretKey(key);
    tezos.setProvider({
        signer,
        config: {
            confirmationPollingTimeoutSecond: LANDING_TIMEOUT_SEC,
            defaultConfirmationCount: 1,
        },
    });
    if (((await tezos.rpc.getChainId()) === MAINNET_CHAIN) !== (NETWORK === "mainnet")) {
        throw new Error(`NEXT_PUBLIC_TEZOS_NETWORK is ${NETWORK} and the node is not`);
    }
    await agentTurns.forCards(() => ensureRevealed(tezos, signer));
    const chain = await cardChain(tezos, STAMP_CARD_CONTRACT);
    const agent = await signer.publicKeyHash();
    if (chain.minter !== agent) {
        throw new Error(`${STAMP_CARD_CONTRACT} names ${chain.minter} as its minter, not ${agent}`);
    }
    // A line that can't be read, or a `sharp` that won't load, shows today and not on the
    // day of the first claim, and stops no piece.
    await Promise.all([waitingClaims(0), import("sharp")]);
    log(
        `minting stamp cards from ${STAMP_CARD_CONTRACT} as ${agent}, line ${getGenuaryStorePrefix()}`,
    );

    const keyOf = (wallet: string) => keyFor(STAMP_CARD_CONTRACT, wallet);
    return {
        chain,
        line: {
            waiting: waitingClaims,
            save: saveClaim,
            settle: settleClaim,
            spend: addToSpending,
        },
        failures: {
            isStuck: (wallet) => isStuck(keyOf(wallet)),
            record: (wallet, error) => recordFailure(keyOf(wallet), error),
            clear: (wallet) => recordSuccess(keyOf(wallet)),
        },
        pin: (claim) => pinCard(claim, chain.administrator),
        turn: (sign) => agentTurns.forCards(sign),
        dailyLimit: Number(process.env.ALEA_CARD_DAILY_TEZ || DAILY_TEZ) * 1e6,
        log,
    };
}

/**
 * Starts the minter on the provider that has the line of claims, and answers
 * null on every other one.
 */
export function startCardMinter(
    log: (message: string) => void,
    stopping: () => boolean,
): CardMinter | null {
    const key = process.env.ALEA_AGENT_SK;
    if (!key || !isRedisConfigured()) return null;
    if (!STAMP_CARD_CONTRACT) {
        log(`! not minting stamp cards: no stampCard in contract/deployments/${NETWORK}.json`);
        return null;
    }
    // The production site's line, whatever this machine calls itself.
    process.env.GENUARY_DEPLOY_CONTEXT ||= "production";

    let wake: (() => void) | null = null;
    const sleep = (ms: number) =>
        new Promise<void>((resolve) => {
            const timer = setTimeout(finish, ms);
            function finish() {
                clearTimeout(timer);
                wake = null;
                resolve();
            }
            wake = finish;
        });

    let problem: string | null = null;
    async function run(sk: string) {
        const opensAt = Date.parse(eventWindowEndIso(getGenuaryWindowStartIso()));
        let deps: ClaimDeps | null = null;
        let failed = 0;
        let lastClaimAt = Date.now();
        while (!stopping()) {
            try {
                // Signed in from the start, so a wrong key or network shows
                // on the day it is set and not on the day it is needed.
                deps ??= await connect(sk, log);
                const early = opensAt - Date.now();
                if (early > 0) {
                    problem = null;
                    failed = 0;
                    await sleep(Math.min(early, BEFORE_MS));
                    continue;
                }
                const pass = await claimPass(deps);
                problem = pass.problem;
                failed = 0;
                if (pass.waiting > 0) lastClaimAt = Date.now();
                if (pass.problem) await sleep(PROBLEM_MS);
                else if (pass.minted === CARDS_PER_CALL) await sleep(0);
                else if (pass.waiting > 0) await sleep(SETTLING_MS);
                else await sleep(Date.now() - lastClaimAt > QUIET_AFTER_MS ? QUIET_MS : IDLE_MS);
            } catch (e) {
                failed++;
                log(`cards: ${messageOf(e)}, looking again in ${IDLE_MS / 1000}s`);
                if (failed >= FAILURES_TO_REPORT) problem = messageOf(e);
                await sleep(IDLE_MS);
            }
        }
    }
    return { wake: () => wake?.(), problem: () => problem, stopped: run(key) };
}
