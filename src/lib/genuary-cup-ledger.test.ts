/**
 * The live Cup count over its ledger, held to a count of the whole window at the
 * same block. Seasons are random: mints, listings, offers placed long before
 * they are accepted, pieces sold back, tez sent before and after a wallet joins,
 * admin handoffs, generators sealed late, and console changes between counts.
 *
 * Run: npx tsx src/lib/genuary-cup-ledger.test.ts
 */
import assert from "node:assert/strict";
import { createPrng } from "./genuary-art";
import { cupChain } from "./genuary-cup-chain";
import {
    canonicalWalletPairKey,
    computeCollectorsCup,
    type CupChainTransfer,
    type CupConsoleInputs,
    type CupCountResult,
    type CupGeneratorInput,
    type CupRawTransaction,
} from "./genuary-cup-core.mjs";
import { countFromLedger, type CupLedgerSource, type LedgerRow } from "./genuary-cup-ledger";
import {
    resetGenuaryStoreForTesting,
    setSimulatedStoreFailureForTesting,
    StoreUnavailableError,
} from "./genuary-store";

const START = "2027-01-01T00:00:00.000Z";
const START_LEVEL = 1000;
/** Blocks between two things happening, so a stretch holds a few of them. */
const STEP = 40;

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const address = (prefix: string, n: number) =>
    prefix + ALPHABET[n % 58] + ALPHABET[Math.floor(n / 58)].repeat(32);
const CROWD = Array.from({ length: 100 }, (_, i) => address("tz1", i));
const WALLETS = CROWD.slice(0, 14);
const GENERATORS = Array.from({ length: 6 }, (_, i) => address("KT1", i));
const MARKETS = [address("KT1", 40), address("KT1", 41)];

const at = (level: number) =>
    new Date(Date.parse(START) + (level - START_LEVEL) * 6000).toISOString();

interface AdminChange {
    readonly generator: string;
    readonly admin: string;
    readonly level: number;
}

/** Everything that happened, with nothing hidden: what both counts are about. */
class Season {
    readonly random: () => number;
    level = START_LEVEL - 20 * STEP;
    private id = 1;
    readonly transactions: LedgerRow<CupRawTransaction>[] = [];
    readonly transfers: LedgerRow<CupChainTransfer>[] = [];
    readonly admins: AdminChange[];
    readonly calls: { generator: string; entrypoint: string; level: number }[] = [];
    readonly offers: { id: number; market: string; hash: string; fees: number; buyer: string }[] =
        [];
    private readonly owners = new Map<string, { generator: string; id: string; owner: string }>();
    /** Generators in the event's entries; the rest are on chain and join later. */
    readonly entries = new Set(GENERATORS.slice(0, 4));
    readonly blocked = new Set<string>();
    inputs: CupConsoleInputs = {};

    constructor(
        seed: number,
        private readonly wallets = WALLETS,
    ) {
        this.random = createPrng(seed);
        this.admins = GENERATORS.map((generator, i) => ({
            generator,
            admin: WALLETS[i],
            level: this.level,
        }));
    }

    pick<T>(items: readonly T[]): T {
        return items[Math.floor(this.random() * items.length)];
    }

    private call(level = this.level) {
        const opId = this.id++;
        return {
            opId,
            opHash: `oo${String(opId).padStart(49, "x")}`,
            contentIndex: 0,
            timestamp: at(level),
            level,
            status: "applied",
        };
    }

    creators(generator: string): string[] {
        return [WALLETS[GENERATORS.indexOf(generator)]];
    }

    step(): void {
        this.level += Math.ceil(this.random() * STEP);
        const roll = this.random();
        const wallet = this.pick(this.wallets);
        const price = String(Math.floor(this.random() * 5) * 500_000);
        const fees = Math.floor(this.random() * 4000);
        if (roll < 0.4) {
            const generator = this.pick(GENERATORS);
            const tokenId = String(this.owners.size);
            this.owners.set(tokenId, { generator, id: tokenId, owner: wallet });
            this.calls.push({ generator, entrypoint: "mint", level: this.level });
            this.save({
                wallet,
                generator,
                tokenId,
                kind: "mint",
                amountMutez: price,
                feesMutez: fees,
                ...this.call(),
            });
        } else if (roll < 0.65 && this.owners.size > 0) {
            const token = this.pick([...this.owners.values()]);
            // Half the time the piece goes back to somebody who has been here already.
            const buyer = this.random() < 0.5 ? this.pick(WALLETS.slice(0, 4)) : wallet;
            const offer = this.random() < 0.5 ? this.pick(this.offers) : undefined;
            this.save({
                wallet: offer?.buyer ?? buyer,
                generator: token.generator,
                tokenId: token.id,
                kind: offer ? "offer" : "buy",
                amountMutez: price,
                feesMutez: offer ? offer.fees : fees,
                ...this.call(),
                seller: token.owner,
                ...(offer ? { offerOpHash: offer.hash } : {}),
                marketplace: offer?.market ?? this.pick(MARKETS),
            });
            token.owner = offer?.buyer ?? buyer;
        } else if (roll < 0.75) {
            const { opHash, opId } = this.call();
            this.offers.push({
                id: opId,
                market: this.pick(MARKETS),
                hash: opHash,
                fees,
                buyer: wallet,
            });
        } else if (roll < 0.87) {
            const to = this.pick(this.wallets);
            if (to === wallet) return;
            const { opHash, opId, timestamp, level, status } = this.call();
            this.transfers.push({
                id: opId,
                row: {
                    from: wallet,
                    to,
                    amountMutez: 1_000_000,
                    opHash,
                    timestamp,
                    level,
                    status,
                    entrypoint: null,
                },
            });
        } else if (roll < 0.92) {
            const generator = this.pick(GENERATORS);
            this.admins.push({ generator, admin: wallet, level: this.level });
            this.calls.push({ generator, entrypoint: "accept_admin", level: this.level });
        } else if (roll < 0.95) {
            this.entries.add(this.pick(GENERATORS));
        } else {
            this.console();
        }
    }

    /** One change in the console, dated now, as the published inputs carry it. */
    private console(): void {
        const address = this.pick(this.wallets);
        const addedAt = at(this.level);
        const roll = this.random();
        if (roll < 0.2) {
            const generator = this.pick(GENERATORS);
            if (!this.blocked.delete(generator)) this.blocked.add(generator);
        } else if (roll < 0.4) {
            const removedAt = this.random() < 0.3 ? addedAt : null;
            const disqualified = [{ address, reason: "test", addedAt, removedAt }];
            this.inputs = { ...this.inputs, disqualified };
        } else if (roll < 0.6) {
            const link = {
                walletA: address,
                walletB: this.pick(this.wallets),
                reason: "test",
                addedAt,
            };
            this.inputs = { ...this.inputs, links: [link] };
        } else if (roll < 0.8 && this.transactions.length > 0) {
            const { opHash } = this.pick(this.transactions).row;
            this.inputs = {
                ...this.inputs,
                excluded: [{ opHash, contentIndex: 0, reason: "test", addedAt }],
            };
        } else {
            this.inputs = { ...this.inputs, cupIneligible: [{ address, reason: "test", addedAt }] };
        }
    }

    private save(row: CupRawTransaction): void {
        this.transactions.push({ id: this.id++, row });
    }

    heldAdmin(generator: string, toLevel: number): string[] {
        const changes = this.admins.filter((a) => a.generator === generator && a.level <= toLevel);
        const before = changes.filter((a) => a.level < START_LEVEL).slice(-1);
        const during = changes.filter((a) => a.level >= START_LEVEL);
        return [...new Set([...before, ...during].map((a) => a.admin))];
    }

    field() {
        // An entry is sealed inside the window, so there are none before it opens.
        const entries = this.level < START_LEVEL ? [] : [...this.entries];
        const generators: CupGeneratorInput[] = entries.map((generator) =>
            this.blocked.has(generator)
                ? { address: generator, name: generator, creators: [], blocklisted: true }
                : {
                      address: generator,
                      name: `Piece ${GENERATORS.indexOf(generator)}`,
                      creators: this.creators(generator),
                  },
        );
        return {
            windowStartIso: START,
            generators,
            marketplaces: MARKETS,
            consoleInputs: this.inputs,
        };
    }

    /** The count of the whole window at a block, taken from the season itself. */
    wholeCount(toLevel: number): CupCountResult {
        const { generators, consoleInputs } = this.field();
        const full = generators.map((g) => ({
            ...g,
            windowAdmins: g.blocklisted ? [] : this.heldAdmin(g.address, toLevel),
        }));
        const byAddress = new Map(full.map((g) => [g.address, g]));
        const inWindow = (r: { level?: number }) =>
            (r.level ?? 0) >= START_LEVEL && (r.level ?? 0) <= toLevel;
        const transactions = this.transactions
            .map((t) => t.row)
            .filter((t) => inWindow(t) && byAddress.has(t.generator));
        const pairs = new Set<string>();
        for (const tx of transactions) {
            const g = byAddress.get(tx.generator);
            const others =
                tx.kind === "mint"
                    ? [...(g?.creators ?? []), ...(g?.windowAdmins ?? [])]
                    : [tx.seller ?? ""];
            for (const other of others) {
                if (other && other !== tx.wallet)
                    pairs.add(canonicalWalletPairKey(tx.wallet, other));
            }
        }
        const wallets = new Set([...pairs].flatMap((p) => p.split("|")));
        return computeCollectorsCup({
            windowStartIso: START,
            stateLevel: toLevel,
            generators: full,
            transactions,
            chainTransfers: this.transfers
                .map((t) => t.row)
                .filter((t) => inWindow(t) && wallets.has(t.from) && wallets.has(t.to)),
            consoleInputs,
        });
    }
}

/** The season as the ledger may read it: in stretches, sometimes failing or behind. */
class SeasonSource implements CupLedgerSource {
    /** Reads left before one fails. */
    failAfter = Number.POSITIVE_INFINITY;
    /** Blocks the servers answering are behind the head they report. */
    behind = 0;
    reads: string[] = [];

    constructor(private readonly season: Season) {}

    private read<T>(
        what: string,
        rows: readonly T[],
        level: (row: T) => number,
        after: number | null,
        to: number,
        since = START_LEVEL,
    ): T[] {
        this.reads.push(what);
        if (--this.failAfter < 0) throw new StoreUnavailableError("TzKT did not answer");
        const last = Math.min(to, this.season.level - this.behind);
        return rows.filter((r) => level(r) >= since && level(r) > (after ?? 0) && level(r) <= last);
    }

    async finalizedLevel() {
        return this.season.level;
    }

    async mints(...[generators, after, to, saved]: Parameters<CupLedgerSource["mints"]>) {
        const rows = this.season.transactions.filter(
            (t) => t.row.kind === "mint" && generators.includes(t.row.generator),
        );
        const found = this.read("mints", rows, (t) => t.row.level ?? 0, after, to);
        return found.filter((t) => !saved.has(t.id));
    }

    async sales(...[markets, after, to, saved]: Parameters<CupLedgerSource["sales"]>) {
        const rows = this.season.transactions.filter((t) =>
            markets.includes(t.row.marketplace ?? ""),
        );
        const found = this.read("sales", rows, (t) => t.row.level ?? 0, after, to);
        return found.filter((t) => !saved.has(t.id));
    }

    async transfers(...[senders, targets, after, to]: Parameters<CupLedgerSource["transfers"]>) {
        const rows = this.season.transfers.filter(
            ({ row }) => senders.includes(row.from) && (!targets || targets.includes(row.to)),
        );
        return this.read("transfers", rows, (t) => t.row.level ?? 0, after, to);
    }

    async handedOver(...[generators, after, to]: Parameters<CupLedgerSource["handedOver"]>) {
        const rows = this.season.calls.filter(
            (c) => generators.includes(c.generator) && c.entrypoint === "accept_admin",
        );
        return this.read("calls", rows, (c) => c.level, after, to, 0).map((c) => c.generator);
    }

    async admins(generators: readonly string[], to: number) {
        this.read("admins", [], () => 0, null, to);
        const upTo = Math.min(to, this.season.level - this.behind);
        return new Map(generators.map((g) => [g, this.season.heldAdmin(g, upTo)]));
    }
}

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
    resetGenuaryStoreForTesting();
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
}

function assertSame(season: Season, count: CupCountResult): void {
    assert.deepEqual(count, season.wholeCount(count.stateLevel ?? Number.NaN));
}

async function run() {
    const codes = new Map<string, number>();
    let counts = 0;

    await test("250 random seasons count the same from the ledger as from the whole window", async () => {
        for (let s = 0; s < 250; s++) {
            resetGenuaryStoreForTesting();
            const season = new Season(1 + s);
            const source = new SeasonSource(season);
            for (let turn = 0; turn < 12; turn++) {
                const steps = Math.floor(season.random() * 14);
                for (let i = 0; i < steps; i++) season.step();
                const count = await countFromLedger(source, season.field());
                assertSame(season, count);
                counts += 1;
                for (const row of count.excluded) {
                    codes.set(row.code, (codes.get(row.code) ?? 0) + 1);
                }
                codes.set("counted", (codes.get("counted") ?? 0) + count.counted.length);
            }
        }
    });

    await test("those seasons held every exclusion a season can bring about", async () => {
        for (const code of [
            "own-generator",
            "self",
            "linked-wallet",
            "sold-back",
            "blocklisted",
            "ineligible",
            "disqualified",
            "excluded",
            "counted",
        ]) {
            assert.ok((codes.get(code) ?? 0) > 20, `${code}: ${codes.get(code) ?? 0}`);
        }
    });

    await test("a read or a write that fails part way leaves nothing behind that is wrong", async () => {
        let failed = 0;
        for (let s = 0; s < 150; s++) {
            resetGenuaryStoreForTesting();
            const season = new Season(10000 + s);
            const source = new SeasonSource(season);
            for (let turn = 0; turn < 10; turn++) {
                for (let i = 0; i < 9; i++) season.step();
                source.failAfter = Math.floor(season.random() * 14);
                await countFromLedger(source, season.field()).catch(() => {
                    failed += 1;
                });
                source.failAfter = Number.POSITIVE_INFINITY;
                if (season.random() < 0.5)
                    assertSame(season, await countFromLedger(source, season.field()));
            }
            assertSame(season, await countFromLedger(source, season.field()));
        }
        assert.ok(failed > 300, `${failed} failures`);
    });

    await test("a store that stops answering part way is caught up afterwards", async () => {
        for (let s = 0; s < 60; s++) {
            resetGenuaryStoreForTesting();
            const season = new Season(20000 + s);
            const source = new SeasonSource(season);
            for (let i = 0; i < 40; i++) season.step();
            await countFromLedger(source, season.field());
            for (let i = 0; i < 40; i++) season.step();
            const kind = (["mints", "sales", "transfers"] as const)[s % 3];
            const stopping: CupLedgerSource = Object.create(source, {
                [kind]: {
                    value: async (...args: never[]) => {
                        const rows = await (source[kind] as (...a: never[]) => unknown)(...args);
                        setSimulatedStoreFailureForTesting(new Error("store is down"));
                        return rows;
                    },
                },
            });
            await assert.rejects(countFromLedger(stopping, season.field()));
            setSimulatedStoreFailureForTesting(null);
            assertSame(season, await countFromLedger(source, season.field()));
        }
    });

    await test("blocks a lagging server left out are found by the next read", async () => {
        for (let s = 0; s < 150; s++) {
            resetGenuaryStoreForTesting();
            const season = new Season(30000 + s);
            const source = new SeasonSource(season);
            for (let turn = 0; turn < 10; turn++) {
                for (let i = 0; i < 9; i++) season.step();
                source.behind = Math.floor(season.random() * 150);
                await countFromLedger(source, season.field());
                source.behind = 0;
                season.level += 1;
                assertSame(season, await countFromLedger(source, season.field()));
            }
        }
    });

    await test("two instances counting at once agree and leave a ledger that still does", async () => {
        for (let s = 0; s < 60; s++) {
            resetGenuaryStoreForTesting();
            const season = new Season(40000 + s);
            const source = new SeasonSource(season);
            for (let turn = 0; turn < 6; turn++) {
                for (let i = 0; i < 12; i++) season.step();
                const both = await Promise.all([
                    countFromLedger(source, season.field()),
                    countFromLedger(source, season.field()),
                ]);
                for (const count of both) assertSame(season, count);
            }
        }
    });

    await test("more wallets than one query names are read in parts", async () => {
        for (let s = 0; s < 20; s++) {
            resetGenuaryStoreForTesting();
            const season = new Season(50_000 + s, CROWD);
            const source = new SeasonSource(season);
            for (let turn = 0; turn < 6; turn++) {
                for (let i = 0; i < 60; i++) season.step();
                assertSame(season, await countFromLedger(source, season.field()));
            }
        }
    });

    await test("a refresh with nothing new reads each kind once and saves no rows again", async () => {
        const season = new Season(7);
        const source = new SeasonSource(season);
        for (let i = 0; i < 200; i++) season.step();
        await countFromLedger(source, season.field());
        season.level += 1000;
        await countFromLedger(source, season.field());
        source.reads = [];
        season.level += 20;
        await countFromLedger(source, season.field());
        assert.deepEqual(source.reads.sort(), ["calls", "mints", "sales", "transfers"]);
        source.reads = [];
        await countFromLedger(source, season.field());
        assert.deepEqual(source.reads, []);
    });

    await test("the queries sent to TzKT find the same rows", async () => {
        const season = new Season(8);
        const realFetch = globalThis.fetch;
        globalThis.fetch = fakeTzkt(season);
        try {
            const chain = cupChain(START);
            for (let turn = 0; turn < 3; turn++) {
                for (let i = 0; i < 60; i++) season.step();
                assertSame(season, await countFromLedger(chain, season.field()));
            }
        } finally {
            globalThis.fetch = realFetch;
        }
    });

    console.log(
        `\n${passed} passed, ${counts} counts compared, ${[...codes].map(([c, n]) => `${n} ${c}`).join(", ")}\n`,
    );
}

/** The parameters the count sends, each one tried against TzKT itself. */
const FILTERS = new Set([
    "contract",
    "contract.in",
    "tag",
    "payload.offer_id",
    "id.in",
    "sender.in",
    "target.in",
    "status",
    "amount.gt",
    "timestamp.ge",
    "timestamp.lt",
    "level.gt",
    "level.le",
    "limit",
    "offset",
    "select",
    "address.in",
    "includeStorage",
    "entrypoint",
    "sort.asc",
    "level",
    "path",
]);

/** TzKT's answers to the queries the count sends, over one season. */
function fakeTzkt(season: Season): typeof fetch {
    const list = (value: string | null) => value?.split(",") ?? null;
    return async (input) => {
        const url = new URL(String(input));
        const q = url.searchParams;
        const path = url.pathname;
        // TzKT ignores a filter it does not have and answers with the whole table.
        for (const name of q.keys()) {
            if (path !== "/v1/head" && !FILTERS.has(name)) throw new Error(`No filter ${name}`);
        }
        const answer = (rows: unknown) => Response.json(rows);
        if (path === "/v1/head") return answer({ level: season.level + 2 });

        const page = <T>(rows: T[]) => {
            const offset = Number(q.get("offset") ?? 0);
            return answer(rows.slice(offset, offset + Number(q.get("limit") ?? 100)));
        };
        const inRange = (level: number) =>
            level > Number(q.get("level.gt") ?? 0) &&
            level <= Number(q.get("level.le") ?? Number.POSITIVE_INFINITY) &&
            (!q.has("timestamp.ge") || at(level) >= (q.get("timestamp.ge") ?? "")) &&
            (!q.has("timestamp.lt") || at(level) < (q.get("timestamp.lt") ?? ""));

        const heldAt = (generator: string, level = Number.POSITIVE_INFINITY) =>
            season.admins.filter((a) => a.generator === generator && a.level <= level).at(-1)
                ?.admin;
        if (path === "/v1/contracts") {
            const asked = list(q.get("address.in")) ?? [];
            return page(asked.map((a) => ({ address: a, administrator: heldAt(a) })));
        }
        const storage = /^\/v1\/contracts\/(\w+)\/storage$/.exec(path);
        if (storage && q.get("path") === "administrator") {
            return answer(heldAt(storage[1], Number(q.get("level"))));
        }

        if (path === "/v1/contracts/events") {
            const contracts = list(q.get("contract.in") ?? q.get("contract")) ?? [];
            if (q.get("tag") === "offer") {
                const offer = season.offers.find(
                    (o) =>
                        contracts.includes(o.market) && String(o.id) === q.get("payload.offer_id"),
                );
                return page(offer ? [{ id: offer.id, transactionId: offer.id }] : []);
            }
            const rows = season.transactions.filter(
                ({ row }) =>
                    (q.get("tag") === "mint") === (row.kind === "mint") &&
                    contracts.includes(
                        (row.kind === "mint" ? row.generator : row.marketplace) ?? "",
                    ) &&
                    inRange(row.level ?? 0),
            );
            return page(
                rows.map(({ id, row }) => ({
                    id,
                    level: row.level,
                    timestamp: row.timestamp,
                    contract: { address: row.kind === "mint" ? row.generator : row.marketplace },
                    transactionId: row.opId,
                    payload:
                        row.kind === "mint"
                            ? { buyer: row.wallet, token_id: row.tokenId, paid: row.amountMutez }
                            : {
                                  buyer: row.wallet,
                                  seller: row.seller,
                                  collection: row.generator,
                                  token_id: row.tokenId,
                                  price: row.amountMutez,
                                  ...(row.kind === "offer"
                                      ? {
                                            offer_id: season.offers.find(
                                                (o) => o.hash === row.offerOpHash,
                                            )?.id,
                                        }
                                      : { listing_id: "1" }),
                              },
                })),
            );
        }

        if (path === "/v1/operations/transactions") {
            const senders = list(q.get("sender.in"));
            if (senders) {
                const targets = list(q.get("target.in"));
                return page(
                    season.transfers
                        .filter(
                            ({ row }) =>
                                senders.includes(row.from) &&
                                (!targets || targets.includes(row.to)) &&
                                inRange(row.level ?? 0),
                        )
                        .map(({ id, row }) => ({
                            id,
                            hash: row.opHash,
                            level: row.level,
                            timestamp: row.timestamp,
                            status: "applied",
                            sender: { address: row.from },
                            target: { address: row.to },
                            amount: row.amountMutez,
                        })),
                );
            }
            const called = list(q.get("target.in"));
            if (q.get("entrypoint") === "accept_admin") {
                return page(
                    (called ?? []).flatMap((generator) =>
                        season.admins
                            .filter((a) => a.generator === generator)
                            // The first is who deployed it.
                            .slice(1)
                            .filter((a) => a.level > Number(q.get("level.gt") ?? 0))
                            .map(({ admin, level }) => ({
                                target: { address: generator },
                                sender: { address: admin },
                                level,
                                timestamp: at(level),
                            })),
                    ),
                );
            }
            if (called) {
                return page(
                    season.calls
                        .filter((c) => called.includes(c.generator) && inRange(c.level))
                        .map((c, id) => ({
                            id,
                            target: { address: c.generator },
                            parameter: { entrypoint: c.entrypoint },
                        })),
                );
            }
            const calls = [
                ...season.transactions.map(({ row }) => ({
                    id: row.opId,
                    hash: row.opHash,
                    level: row.level,
                    timestamp: row.timestamp,
                    status: "applied",
                    sender: { address: row.wallet },
                    amount: Number(row.amountMutez),
                    // An accepted offer's own call has fees too, which are the seller's.
                    bakerFee: row.kind === "offer" ? 7777 : row.feesMutez,
                })),
                ...season.offers.map((o) => ({ id: o.id, hash: o.hash, bakerFee: o.fees })),
            ];
            const ids = list(q.get("id.in"))?.map(Number);
            return page(calls.filter((c) => ids?.includes(c.id)));
        }
        throw new Error(`Unexpected query ${url}`);
    };
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
