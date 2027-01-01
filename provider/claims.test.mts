/**
 * The stamp card minter, against the real line and a chain made up here: every
 * way a claim can go wrong on its way to being one card, and only one.
 *
 * Run: npx tsx provider/claims.test.mts
 */
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import mainnet from "../contract/deployments/mainnet.json";
import shadownet from "../contract/deployments/shadownet.json";
import {
    addToSpending,
    getClaim,
    queueClaim,
    saveClaim,
    settleClaim,
    waitingClaims,
} from "../src/lib/genuary-claims";
import { resetGenuaryStoreForTesting } from "../src/lib/genuary-store";
import {
    CARDS_PER_CALL,
    claimPass,
    KEPT_FOR_PIECES,
    LOST_AFTER,
    Refused,
    type CardChain,
    type ClaimDeps,
    type MintCard,
} from "./claims.mts";
import { Turns } from "./turns.mts";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
    resetGenuaryStoreForTesting();
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
}

const wallet = (i: number) => `tz1wallet${String(i).padStart(3, "0")}`;
const PRICE = 200_000;

/** Blocks, a mempool, and the contract's own rules. */
class FakeChain implements CardChain {
    level = 100;
    funds = 100e6;
    paused = false;
    /** What becomes of an operation once it is sent. */
    fate: "lands" | "dropped" | "late" | "unsendable" = "lands";
    /** Wallets the contract will not take, to stand for a card that cannot be minted. */
    readonly refused = new Set<string>();
    readonly cards: { wallet: string; id: number; level: number }[] = [];
    readonly sent: (readonly MintCard[])[] = [];
    private mempool: (readonly MintCard[])[] = [];

    bake(blocks = 1) {
        for (let i = 0; i < blocks; i++) {
            this.level++;
            for (const op of this.mempool.splice(0)) {
                // The contract takes a whole call or none of it.
                if (this.refusal(op)) continue;
                for (const { to } of op) {
                    this.cards.push({ wallet: to, id: this.cards.length, level: this.level });
                }
            }
        }
    }
    /** Another branch wins from `level` on. */
    reorganize(level: number) {
        this.cards.splice(0, Infinity, ...this.cards.filter((c) => c.level < level));
    }
    of(w: string) {
        return this.cards.filter((c) => c.wallet === w);
    }

    private refusal(cards: readonly MintCard[]): string | null {
        if (this.paused) return '{"string":"PAUSED"}';
        const seen = new Set(this.cards.map((c) => c.wallet));
        for (const { to } of cards) {
            if (this.refused.has(to)) return "BAD_CARD";
            if (seen.has(to)) return "ALREADY_CLAIMED";
            seen.add(to);
        }
        return null;
    }
    /** What a node answers for an account that cannot pay for what it simulates. */
    private short(cards: readonly MintCard[]) {
        const storage = cards.length * PRICE * 0.9;
        return this.funds < storage ? "(temporary) proto.026.tez.subtraction_underflow" : null;
    }
    async head() {
        return this.level;
    }
    async cardsOf(wallets: readonly string[], level: number) {
        const found = this.cards.filter((c) => c.level <= level && wallets.includes(c.wallet));
        return new Map(found.map((c) => [c.wallet, String(c.id)]));
    }
    async balance() {
        return this.funds;
    }
    async quote(cards: readonly MintCard[]) {
        const no = this.refusal(cards) ?? this.short(cards);
        if (no) throw new Refused(no);
        return {
            mutez: PRICE * cards.length,
            send: async () => {
                if (this.fate === "unsendable") throw new Error("socket hang up");
                this.sent.push(cards);
                if (this.fate !== "dropped") this.mempool.push(cards);
                const landed = (async () => {
                    // Both of two workers have sent before the block that holds them.
                    await new Promise((r) => setTimeout(r, 1));
                    if (this.fate !== "lands") throw new Error("timed out");
                    this.bake();
                })();
                return { hash: `op${this.sent.length}`, landed };
            },
        };
    }
}

function setup(over: Partial<ClaimDeps> = {}) {
    const chain = new FakeChain();
    const failing = new Map<string, number>();
    const pins: string[] = [];
    const log: string[] = [];
    const deps: ClaimDeps = {
        chain,
        line: {
            waiting: waitingClaims,
            save: saveClaim,
            settle: settleClaim,
            spend: addToSpending,
        },
        failures: {
            isStuck: (w) => (failing.get(w) ?? 0) >= 3,
            record: (w) => void failing.set(w, (failing.get(w) ?? 0) + 1),
            clear: (w) => void failing.delete(w),
        },
        pin: async (claim) => {
            pins.push(claim.wallet);
            return `ipfs://${claim.wallet}`;
        },
        turn: (sign) => sign(),
        dailyLimit: 100e6,
        log: (m) => void log.push(m),
        ...over,
    };
    return { chain, deps, pins, log };
}

const inLine = async () => (await waitingClaims(1000)).total;

const soon = () => new Promise((r) => setTimeout(r, 0));

/** An account: it has one counter, so a second operation beside the first is turned away. */
class Agent {
    readonly signed: string[] = [];
    private busy = false;

    async only<T>(sign: () => Promise<T>): Promise<T> {
        if (this.busy) throw new Error("counter_in_the_past");
        this.busy = true;
        try {
            return await sign();
        } finally {
            this.busy = false;
        }
    }
    sign(name: string) {
        return this.only(async () => {
            this.signed.push(name);
            await new Promise((r) => setTimeout(r, 1));
        });
    }
}

/**
 * The daemon itself, against a node on `chain` that is away for its first
 * answers, with the environment calling the network something else. Answers
 * what it told the monitor by the time it asked for a card contract, and which one.
 */
async function daemonOn(chain: string, environmentSays: string) {
    const beats: URLSearchParams[] = [];
    let log = "";
    let away = 2;
    let asked!: (contract: string) => void;
    const contract = new Promise<string>((resolve) => (asked = resolve));
    const server = createServer((req, res) => {
        const { pathname, searchParams } = new URL(req.url ?? "", "http://localhost");
        const wanted = /contracts\/(KT1\w+)/.exec(pathname);
        if (pathname === "/beat") beats.push(searchParams);
        if (wanted) asked(wanted[1]);
        if (wanted || (pathname.endsWith("/chain_id") && away-- > 0)) {
            res.writeHead(503).end();
            return;
        }
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(pathname.startsWith("/v1/") ? [] : chain));
    }).listen(0, "127.0.0.1");
    await once(server, "listening");
    const here = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const daemon = fork(new URL("./daemon.mts", import.meta.url), {
        silent: true,
        env: {
            ...process.env,
            TEZOS_RPC: here,
            TZKT_API: here,
            ALEA_HEARTBEAT_URL: `${here}/beat`,
            UPSTASH_REDIS_REST_URL: here,
            UPSTASH_REDIS_REST_TOKEN: "none",
            NEXT_PUBLIC_TEZOS_NETWORK: environmentSays,
            ALEA_PROVIDER_ADDRESS: shadownet.provider,
            // Taquito's own sandbox key, which everybody has.
            ALEA_AGENT_SK: "edsk3QoqBuvdamxouPhin7swCvkQNgq4jP5KZPbwWNnwdZpSpJiEbq",
            PINATA_JWT: "none",
            CF_ACCOUNT_ID: "none",
            CF_API_TOKEN: "none",
            ALEA_PROVIDER_PUSH: "off",
            ALEA_POLL_MS: "200",
        },
    });
    daemon.stdout?.on("data", (data) => (log += data));
    daemon.stderr?.on("data", (data) => (log += data));
    const late = setTimeout(() => asked(`nothing in time:\n${log}`), 60_000);
    try {
        return { contract: await contract, beats };
    } finally {
        clearTimeout(late);
        daemon.kill("SIGKILL");
        server.close();
    }
}

async function main() {
    await test("the minter goes by the provider's node, and the monitor by the pieces", async () => {
        for (const [chain, { stampCard }, environmentSays] of [
            ["NetXdQprcVkpaWU", mainnet, "shadownet"],
            ["NetXsqzbfFenSTS", shadownet, "mainnet"],
        ] as const) {
            const { contract, beats } = await daemonOn(chain, environmentSays);
            assert.equal(contract, stampCard);
            assert.ok(beats.length > 0 && beats.every((b) => b.get("status") === "up"));
            const said = beats.map((b) => b.get("msg") ?? "");
            assert.ok(
                said.some((msg) => /^stamp cards: .*503.*; 0 scanned/.test(msg)),
                said.join("\n"),
            );
        }
    });

    await test("a claim becomes a card, and leaves the line once it is final", async () => {
        const { chain, deps } = setup();
        await queueClaim(wallet(1), "0a");
        assert.equal((await claimPass(deps)).minted, 1);
        const claim = await getClaim(wallet(1));
        assert.equal(claim?.status, "minted");
        assert.equal(claim?.tokenId, "0");
        assert.equal(await inLine(), 1, "a card two blocks could still replace stays in line");
        chain.bake(2);
        assert.deepEqual(await claimPass(deps), { minted: 0, waiting: 0, problem: null });
        assert.equal(await inLine(), 0);
        assert.deepEqual(chain.sent, [
            [{ to: wallet(1), uri: `ipfs://${wallet(1)}`, stamps: "0a" }],
        ]);
    });

    await test("pressing again, together or later, leaves the first claim and one card", async () => {
        const { chain, deps } = setup();
        await Promise.all([1, 2, 3].map(() => queueClaim(wallet(1), "0a")));
        await claimPass(deps);
        const again = await queueClaim(wallet(1), "0b");
        assert.equal(again.status, "minted");
        assert.equal(again.stamps, "0a");
        chain.bake(5);
        await claimPass(deps);
        await queueClaim(wallet(1), "0c");
        await claimPass(deps);
        assert.equal(chain.of(wallet(1)).length, 1);
        assert.equal(chain.sent.length, 1);
    });

    await test("two workers at one line mint each card once", async () => {
        const { chain, deps } = setup();
        for (let i = 0; i < 4; i++) await queueClaim(wallet(i), "0a");
        await Promise.all([claimPass(deps), claimPass(deps)]);
        chain.bake(3);
        await Promise.all([claimPass(deps), claimPass(deps)]);
        assert.equal(await inLine(), 0);
        for (let i = 0; i < 4; i++) assert.equal(chain.of(wallet(i)).length, 1);
    });

    await test("a dropped operation is sent again, and only once it is surely lost", async () => {
        const { chain, deps, pins } = setup();
        chain.fate = "dropped";
        await queueClaim(wallet(1), "0a");
        assert.equal((await claimPass(deps)).minted, 0);
        assert.equal((await getClaim(wallet(1)))?.status, "sent");
        chain.fate = "lands";
        chain.bake(LOST_AFTER - 1);
        await claimPass(deps);
        assert.equal(chain.sent.length, 1, "still has a block to go");
        chain.bake();
        await claimPass(deps);
        assert.equal(chain.sent.length, 2);
        assert.equal(chain.of(wallet(1)).length, 1);
        assert.equal(pins.length, 1, "the document is pinned once");
    });

    await test("an operation that lands late is found, and not sent twice", async () => {
        const { chain, deps } = setup();
        chain.fate = "late";
        await queueClaim(wallet(1), "0a");
        await claimPass(deps);
        chain.bake(4);
        await claimPass(deps);
        assert.equal((await getClaim(wallet(1)))?.status, "minted");
        assert.equal(await inLine(), 0);
        assert.equal(chain.sent.length, 1);
    });

    await test("a crash after sending leaves a claim the next run finds minted", async () => {
        const { chain, deps } = setup();
        const crashed: ClaimDeps = {
            ...deps,
            line: {
                ...deps.line,
                save: async (c) => {
                    if (c.status === "sent") throw new Error("the power went out");
                    await saveClaim(c);
                },
            },
        };
        await queueClaim(wallet(1), "0a");
        await assert.rejects(claimPass(crashed));
        assert.equal((await getClaim(wallet(1)))?.status, "queued");
        chain.bake(3);
        await claimPass(deps);
        assert.equal((await getClaim(wallet(1)))?.status, "minted");
        assert.equal(chain.sent.length, 1);
    });

    await test("a card lost to a reorganization is minted again", async () => {
        const { chain, deps } = setup();
        await queueClaim(wallet(1), "0a");
        await claimPass(deps);
        chain.reorganize(chain.level);
        chain.bake(LOST_AFTER);
        await claimPass(deps);
        chain.bake(2);
        await claimPass(deps);
        assert.equal(chain.of(wallet(1)).length, 1);
        assert.equal(await inLine(), 0);
    });

    await test("an empty agent keeps every claim, says so, and carries on once funded", async () => {
        const { chain, deps } = setup();
        for (let i = 0; i < 2; i++) await queueClaim(wallet(i), "0a");
        // Short of the storage, then of the last of the fee, for longer than a card may fail.
        for (const funds of [0, PRICE, PRICE, PRICE, PRICE * 1.9]) {
            chain.funds = funds;
            assert.match((await claimPass(deps)).problem ?? "", /too little tez/);
        }
        assert.equal(chain.sent.length, 0);
        assert.equal(await inLine(), 2);
        chain.funds = 10e6;
        assert.equal((await claimPass(deps)).minted, 2);
    });

    await test("a paused contract holds the line, and holds nothing against the cards", async () => {
        const { chain, deps } = setup();
        chain.paused = true;
        await queueClaim(wallet(1), "0a");
        for (let i = 0; i < 5; i++) {
            assert.match((await claimPass(deps)).problem ?? "", /paused/);
        }
        chain.paused = false;
        assert.equal((await claimPass(deps)).minted, 1);
    });

    await test("a day's minting stops at its limit", async () => {
        const { chain, deps } = setup({ dailyLimit: PRICE * CARDS_PER_CALL });
        for (let i = 0; i < CARDS_PER_CALL + 1; i++) await queueClaim(wallet(i), "0a");
        assert.equal((await claimPass(deps)).minted, CARDS_PER_CALL);
        for (let i = 0; i < 3; i++) {
            assert.match((await claimPass(deps)).problem ?? "", /limit/);
        }
        assert.equal(chain.cards.length, CARDS_PER_CALL);
        assert.equal(
            await addToSpending(0),
            PRICE * CARDS_PER_CALL,
            "a refused call costs nothing",
        );
    });

    await test("an operation that never left is not counted as spent", async () => {
        const { chain, deps } = setup();
        chain.fate = "unsendable";
        await queueClaim(wallet(1), "0a");
        await assert.rejects(claimPass(deps), /hang up/);
        assert.equal(await addToSpending(0), 0);
        assert.equal((await getClaim(wallet(1)))?.status, "queued");
    });

    await test("one card that cannot be minted holds nobody else up", async () => {
        const { chain, deps } = setup();
        chain.refused.add(wallet(1));
        for (let i = 0; i < 4; i++) await queueClaim(wallet(i), "0a");
        const pass = await claimPass(deps);
        assert.equal(pass.minted, 3);
        for (let i = 0; i < 3; i++) {
            chain.bake(3);
            await claimPass(deps);
        }
        assert.equal(chain.cards.length, 3);
        await queueClaim(wallet(9), "0a");
        assert.equal((await claimPass(deps)).minted, 1, "and those behind it still go");
        chain.bake(3);
        await claimPass(deps);
        assert.match((await claimPass(deps)).problem ?? "", /1 claims? stuck/);
    });

    await test("a card that does not pin waits for its next turn, and the others go", async () => {
        let down = true;
        const { chain, deps } = setup({
            pin: async ({ wallet: w }) => {
                if (down && w === wallet(0)) throw new Error("pinata is having a day");
                return `ipfs://${w}`;
            },
        });
        for (let i = 0; i < 3; i++) await queueClaim(wallet(i), "0a");
        assert.equal((await claimPass(deps)).minted, 2);
        down = false;
        assert.equal((await claimPass(deps)).minted, 1);
        assert.equal(chain.cards.length, 3);
    });

    await test("a node that cannot be reached is nobody's fault", async () => {
        const { deps } = setup();
        const offline: ClaimDeps = {
            ...deps,
            chain: { ...bound(deps.chain), quote: async () => Promise.reject(new Error("ECONN")) },
        };
        await queueClaim(wallet(1), "0a");
        for (let i = 0; i < 5; i++) await assert.rejects(claimPass(offline), /ECONN/);
        assert.equal((await claimPass(deps)).minted, 1);
    });

    await test("a crowd goes out a call at a time, first come first served", async () => {
        const { chain, deps } = setup();
        for (let i = 0; i < 35; i++) {
            await queueClaim(wallet(i), "0a");
            await new Promise((r) => setTimeout(r, 2));
        }
        for (let turn = 0; turn < 20 && (await inLine()) > 0; turn++) {
            if ((await claimPass(deps)).minted === 0) chain.bake();
        }
        assert.equal(await inLine(), 0);
        assert.deepEqual(
            chain.cards.map((c) => c.wallet),
            Array.from({ length: 35 }, (_, i) => wallet(i)),
        );
        assert.deepEqual(
            chain.sent.map((s) => s.length),
            [10, 10, 10, 5],
        );
    });

    await test("minting leaves the agent what it needs to publish pieces", async () => {
        const { chain, deps } = setup();
        await queueClaim(wallet(1), "0a");
        chain.funds = KEPT_FOR_PIECES + PRICE - 1;
        assert.match((await claimPass(deps)).problem ?? "", /too little tez/);
        assert.equal(chain.sent.length, 0);
        chain.funds += 1;
        assert.equal((await claimPass(deps)).minted, 1);
    });

    await test("a piece goes straight through while there are no cards", async () => {
        const turns = new Turns();
        let signed = false;
        const piece = turns.forPiece(async () => {
            signed = true;
            return "op";
        });
        assert.equal(signed, true, "before anything is waited for");
        assert.equal(await piece, "op");
        await assert.rejects(
            turns.forPiece(async () => Promise.reject(new Error("no"))),
            /no/,
        );
    });

    await test("cards wait for every piece in hand, and a piece for one card at most", async () => {
        const turns = new Turns();
        const agent = new Agent();
        const release = turns.hold();
        const cards = [1, 2].map((i) => turns.forCards(() => agent.sign(`card ${i}`)));
        await turns.forPiece(() => agent.sign("piece 1"));
        await turns.forPiece(() => agent.sign("piece 2"));
        assert.deepEqual(agent.signed, ["piece 1", "piece 2"]);
        release();
        release();
        await soon();
        assert.deepEqual(agent.signed.slice(2), ["card 1"]);
        await turns.forPiece(() => agent.sign("piece 3"));
        await Promise.all(cards);
        assert.deepEqual(agent.signed.slice(2), ["card 1", "piece 3", "card 2"]);
    });

    await test("a turn that fails hands the key on", async () => {
        const turns = new Turns();
        const agent = new Agent();
        const fail = async () => Promise.reject(new Error("refused"));
        const card = turns.forCards(fail);
        const piece = turns.forPiece(() => agent.sign("piece"));
        await assert.rejects(card, /refused/);
        await piece;
        await assert.rejects(turns.forPiece(fail), /refused/);
        await turns.forCards(() => agent.sign("card"));
        assert.deepEqual(agent.signed, ["piece", "card"]);
    });

    await test("a crowd of claims never makes a piece fail, and gets its cards", async () => {
        const turns = new Turns();
        const agent = new Agent();
        const { chain, deps } = setup({
            turn: (sign) => turns.forCards(() => agent.only(sign)),
        });
        for (let i = 0; i < 25; i++) await queueClaim(wallet(i), "0a");
        const published: number[] = [];
        const drop = (async () => {
            for (let i = 0; i < 40; i++) {
                await turns.forPiece(() => agent.sign(`piece ${i}`));
                published.push(i);
                if (i % 4 === 0) await new Promise((r) => setTimeout(r, 3));
            }
        })();
        for (let turn = 0; turn < 30 && (await inLine()) > 0; turn++) {
            if ((await claimPass(deps)).minted === 0) chain.bake();
        }
        await drop;
        assert.deepEqual(
            published,
            Array.from({ length: 40 }, (_, i) => i),
        );
        assert.equal(chain.cards.length, 25);
    });

    console.log(`\n${passed} passed`);
}

function bound(chain: CardChain): CardChain {
    return {
        head: () => chain.head(),
        cardsOf: (w, l) => chain.cardsOf(w, l),
        balance: () => chain.balance(),
        quote: (c) => chain.quote(c),
    };
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
