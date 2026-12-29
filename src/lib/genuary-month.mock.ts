/**
 * A made-up event month on a made-up TzKT, for tests: the generators, every
 * change to them with its block, and answers in TzKT's own shapes, down to the
 * filters it ignores and the pages it cuts.
 */
import { createHash } from "node:crypto";
import { b58Encode, PrefixV2 } from "@taquito/utils";
import { eventWindowEndIso, GENUARY_START_ISO } from "./genuary-draw-core.mjs";

export const START = Date.parse(GENUARY_START_ISO);
export const END = Date.parse(eventWindowEndIso(GENUARY_START_ISO));
export const DAY = 86_400_000;
const BLOCK = 6_000;
/** A chain that was a million blocks old when the event began. */
const FIRST = 1_000_000;
export const levelAt = (ms: number) => FIRST + Math.ceil((ms - START) / BLOCK);
export const timeOf = (level: number) =>
    new Date(START + (level - FIRST) * BLOCK).toISOString().replace(".000", "");

const bytes = (seed: string) => createHash("sha256").update(seed).digest().subarray(0, 20);
export const contractOf = (id: string) => b58Encode(bytes(id), PrefixV2.ContractHash);
export const walletOf = (id: string) => b58Encode(bytes(id), PrefixV2.Ed25519PublicKeyHash);

export const ROUTER = "KT1LWD8kiuyVzkSUAHKVovw6ymsjHcKykADc";
export const FACTORIES = [contractOf("factory now"), contractOf("factory before")];

/** Numbers from 0 to 1 that are the same on every run. */
export function dice(seed: number) {
    let s = seed;
    return () => {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
}

export interface MadeUpGenerator {
    address: string;
    factory: string;
    alias: string | null;
    /** Sealed its code when it was deployed, and has nothing of collaborations. */
    old: boolean;
    /** The artist has paused its sale. */
    paused?: boolean;
    deployed: number;
    /** Every call it took, in order, and who made the ones where it matters. */
    calls: { level: number; entrypoint: string; by?: string }[];
    /** Its metadata document at each block that wrote one. */
    documents: { level: number; doc: Record<string, unknown> | string }[];
    creators: { level: number; confirmed: string[]; administrator: string }[];
}

const TAGS = [["genuary27"], ["genuary2027", "genuary1"], ["art", "GENUARY27"], ["art"], undefined];

/** `count` generators sealed over the month, and what surrounds them, by `seed`. */
export function madeUpMonth(count: number, seed = 1, days = 31): MadeUpGenerator[] {
    const roll = dice(seed);
    const some = <T>(from: readonly T[]) => from[Math.floor(roll() * from.length)];
    const wallets = Array.from({ length: 60 }, (_, i) => walletOf(`artist ${i}`));
    const out: MadeUpGenerator[] = [];
    const extra = Math.ceil(count / 10);
    for (let i = 0; i < count + extra; i++) {
        const before = i >= count;
        const at = before
            ? START - Math.ceil(roll() * 60 * DAY)
            : START + Math.floor(roll() * days * DAY);
        const deployed = levelAt(at);
        const artist = some(wallets);
        const old = roll() < 0.1;
        const g: MadeUpGenerator = {
            address: contractOf(`generator ${seed} ${i}`),
            factory: old ? FACTORIES[1] : FACTORIES[0],
            alias: roll() < 0.05 ? `Alias ${i}` : null,
            old,
            deployed,
            calls: [],
            documents: [
                {
                    level: deployed,
                    doc: {
                        name: roll() < 0.03 ? "" : `Piece ${i}`,
                        tags: some(TAGS),
                        displayUri: `ipfs://${"Qm".padEnd(46, String(i))}`,
                    },
                },
            ],
            creators: [{ level: deployed, confirmed: [artist], administrator: artist }],
        };
        const cutoff = levelAt(START + (Math.floor((at - START) / DAY) + 1) * DAY);
        const call = (level: number, entrypoint: string) => g.calls.push({ level, entrypoint });
        if (!old && roll() < 0.25) {
            // Written in pieces, sometimes over midnight, sometimes never finished.
            const pieces = 1 + Math.floor(roll() * 4);
            for (let p = 0; p < pieces; p++) call(deployed + 1 + p, "append_code");
            if (roll() < 0.8) {
                call(roll() < 0.2 ? cutoff + 5 : deployed + pieces + 1, "seal_code");
            }
        }
        // Edits on either side of midnight, and in the very block that ends the day.
        for (const level of [cutoff - 1, cutoff, cutoff + 40]) {
            if (level <= deployed || roll() > 0.12) continue;
            const doc = roll() < 0.05 ? "{broken" : { name: `Edited ${i}`, tags: some(TAGS) };
            g.documents.push({ level, doc });
            call(level, "set_metadata");
        }
        for (const level of [cutoff - 1, cutoff, cutoff + 60]) {
            if (level <= deployed || roll() > 0.08) continue;
            const last = g.creators[g.creators.length - 1];
            const joins = some(wallets);
            if (roll() < 0.5 && !old) {
                const confirmed = [...new Set([...last.confirmed, joins])];
                g.creators.push({ ...last, level, confirmed });
                call(level, "accept_collaboration");
            } else {
                g.creators.push({ ...last, level, administrator: joins });
                call(level, "accept_admin");
            }
        }
        const mints = roll() < 0.3 ? Math.floor(roll() * 12) : 0;
        for (let m = 0; m < mints; m++) {
            call(deployed + 10 + Math.floor((roll() * (END - at)) / BLOCK), "mint");
        }
        if (before) call(levelAt(START + roll() * days * DAY), "mint");
        g.calls.sort((a, b) => a.level - b.level);
        out.push(g);
    }
    return out;
}

const hex = (doc: unknown) =>
    Buffer.from(typeof doc === "string" ? doc : JSON.stringify(doc)).toString("hex");
const upTo = <T extends { level: number }>(rows: readonly T[], level: number) =>
    rows.filter((r) => r.level <= level);

export class MadeUpTzkt {
    /** Every request, as its path and query. */
    asked: string[] = [];
    /** What a request answers in place of its rows: a status, or nothing at all. */
    fails: (path: string) => number | "timeout" | null = () => null;
    /** Blocks the server that answers this request is behind the head. */
    behind: (path: string) => number = () => 0;

    constructor(
        public generators: MadeUpGenerator[],
        public head: number,
    ) {}

    readonly fetch: typeof fetch = async (input) => {
        const url = new URL(String(input instanceof Request ? input.url : input));
        const path = url.pathname + decodeURIComponent(url.search);
        this.asked.push(path);
        const failure = this.fails(path);
        if (failure === "timeout") throw new DOMException("timed out", "TimeoutError");
        if (failure !== null) return new Response("", { status: failure });
        if (url.href.length > 8_000) return new Response("", { status: 414 });
        return this.answer(url.pathname, url.searchParams, this.head - this.behind(path));
    };

    private answer(path: string, q: URLSearchParams, head: number): Response {
        const none = () => new Response(null, { status: 204 });
        const page = (rows: Record<string, unknown>[]) => {
            const offset = Number(q.get("offset") ?? 0);
            const cut = rows.slice(offset, offset + Number(q.get("limit") ?? 100));
            const select = q.get("select")?.split(",");
            if (!select) return Response.json(cut);
            const fields = select.map((s) => s.split(" as "));
            // One field alone comes as its bare values.
            if (fields.length === 1) return Response.json(cut.map((r) => r[fields[0][0]] ?? null));
            return Response.json(
                cut.map((r) =>
                    Object.fromEntries(fields.map(([from, as]) => [as ?? from, r[from] ?? null])),
                ),
            );
        };
        const known = this.generators.filter((g) => g.deployed <= head);
        const set = (name: string) => q.get(name)?.split(",");

        if (path === "/v1/head") return Response.json({ level: head, timestamp: timeOf(head) });
        if (path === "/v1/blocks") {
            const level = levelAt(Date.parse(q.get("timestamp.ge") ?? ""));
            return page(level <= head ? [this.block(level)] : []);
        }
        if (path === `/v1/contracts/${ROUTER}/storage`) {
            return Response.json({ factories: FACTORIES, marketplace: contractOf("market") });
        }
        if (path === `/v1/contracts/${ROUTER}/storage/history`) {
            return Response.json([{ id: 1, value: { marketplace: contractOf("market") } }]);
        }
        if (path === "/v1/contracts") {
            const from = known
                .filter((g) => (q.get("creator") ?? g.factory) === g.factory)
                .filter((g) => set("address.in")?.includes(g.address) ?? true)
                .sort((a, b) => b.deployed - a.deployed);
            return page(
                from.map((g) => this.contract(g, head, q.get("includeStorage") === "true")),
            );
        }
        const mints = () =>
            known.flatMap((g, i) =>
                upTo(g.calls, head)
                    .filter((c) => c.entrypoint === "mint")
                    .map((c, n) => ({ ...c, address: g.address, id: 1 + i * 1_000 + n, token: n })),
            );
        const minted = (id: number) => walletOf(`collector ${id % 700}`);
        if (path === "/v1/contracts/events") {
            const from = levelAt(Date.parse(q.get("timestamp.ge") ?? timeOf(0)));
            const rows = mints()
                .filter((m) => q.get("tag") === "mint" && set("contract.in")?.includes(m.address))
                .filter((m) => m.level > Number(q.get("level.gt") ?? 0) && m.level >= from)
                .filter((m) => m.level <= Number(q.get("level.le") ?? head));
            return page(
                rows.map((m) => ({
                    id: m.id,
                    level: m.level,
                    timestamp: timeOf(m.level),
                    contract: { address: m.address },
                    transactionId: m.id,
                    payload: { buyer: minted(m.id), token_id: String(m.token), paid: "1000000" },
                })),
            );
        }
        if (path === "/v1/tokens") {
            const rows = mints()
                .filter((m) => set("contract.in")?.includes(m.address))
                .filter((m) => set("tokenId.in")?.includes(String(m.token)) ?? true)
                .sort((a, b) => b.level - a.level);
            return page(
                rows.map((m) => ({
                    id: m.id,
                    contract: { address: m.address },
                    tokenId: String(m.token),
                    firstMinter: { address: minted(m.id) },
                    firstTime: timeOf(m.level),
                    metadata: {
                        name: `#${m.token}`,
                        displayUri: `ipfs://${"Qm".padEnd(46, String(m.id))}`,
                        aleaProvider: contractOf("provider"),
                    },
                })),
            );
        }
        if (path === "/v1/operations/transactions" && q.has("sender.in")) return page([]);
        if (path === "/v1/operations/transactions" && q.has("id.in")) {
            const ids = new Set(set("id.in")?.map(Number));
            return page(
                mints()
                    .filter((m) => ids.has(m.id))
                    .map((m) => ({
                        id: m.id,
                        hash: `op${m.id}`,
                        level: m.level,
                        timestamp: timeOf(m.level),
                        status: "applied",
                        sender: { address: minted(m.id) },
                        target: { address: m.address },
                        amount: 1_000_000,
                        bakerFee: 500,
                    })),
            );
        }
        if (path === "/v1/operations/transactions") {
            const targets = set("target.in") ?? set("target");
            const rows = known
                .filter((g) => targets?.includes(g.address) ?? true)
                .flatMap((g) => upTo(g.calls, head).map((c) => ({ ...c, address: g.address })))
                .filter((c) => (q.get("entrypoint") ?? c.entrypoint) === c.entrypoint)
                .filter((c) => !set("entrypoint.ni")?.includes(c.entrypoint))
                .filter((c) => c.level > Number(q.get("level.gt") ?? 0))
                .sort((a, b) => a.level - b.level);
            return page(
                rows.map(({ level, address, by }) => ({
                    level,
                    timestamp: timeOf(level),
                    target: { address },
                    sender: { address: by },
                })),
            );
        }
        if (path === "/v1/bigmaps/updates") {
            const rows = known
                .filter((g) => set("contract.in")?.includes(g.address) ?? true)
                .flatMap((g) => {
                    const row = (level: number, action: string, content?: unknown) => ({
                        level,
                        path: "metadata",
                        contract: { address: g.address },
                        action,
                        ...(content ? { content } : {}),
                    });
                    return [
                        row(g.deployed, "allocate"),
                        row(g.deployed, "add_key", {
                            key: "",
                            value: hex("tezos-storage:content"),
                        }),
                        ...upTo(g.documents, head).map((d) =>
                            row(d.level, "update_key", { key: "content", value: hex(d.doc) }),
                        ),
                    ];
                })
                .sort((a, b) => a.level - b.level);
            return Response.json(this.cut(rows, q));
        }

        const g = known.find((k) => path.startsWith(`/v1/contracts/${k.address}`));
        if (!g) return path.startsWith("/v1/contracts/K") ? none() : Response.json([]);
        const rest = path.slice(`/v1/contracts/${g.address}`.length);
        const level = Math.min(Number(q.get("level") ?? head), head);
        if (rest === "") return Response.json(this.contract(g, head, false));
        if (rest === "/storage") {
            const storage = this.contract(g, level, true);
            const at = storage[`storage.${q.get("path")}`];
            if (q.get("path") === "collab" && !g.old) {
                return Response.json({ confirmed: storage["storage.collab.confirmed"] });
            }
            return at === undefined || at === null ? none() : Response.json(at);
        }
        if (rest === "/bigmaps/metadata/keys/content") {
            return Response.json({ value: hex(upTo(g.documents, head).at(-1)?.doc) });
        }
        const [, at] = /^\/bigmaps\/metadata\/historical_keys\/(\d+)\/content$/.exec(rest) ?? [];
        if (at) {
            const document = upTo(g.documents, Math.min(head, Number(at))).at(-1);
            return document ? Response.json({ value: hex(document.doc) }) : none();
        }
        return Response.json([]);
    }

    private cut<T>(rows: T[], q: URLSearchParams): T[] {
        const offset = Number(q.get("offset") ?? 0);
        return rows.slice(offset, offset + Number(q.get("limit") ?? 100));
    }

    private block(level: number) {
        return { level, hash: `B${level}`, timestamp: timeOf(level) };
    }

    private contract(g: MadeUpGenerator, level: number, storage: boolean) {
        const last = upTo(g.calls, level).at(-1)?.level ?? g.deployed;
        const row: Record<string, unknown> = {
            address: g.address,
            alias: g.alias,
            creator: { address: g.factory },
            firstActivityTime: timeOf(g.deployed),
            lastActivityTime: timeOf(last),
            lastActivity: last,
            tokensCount: g.calls.filter((c) => c.entrypoint === "mint").length,
        };
        if (!storage) return row;
        const calls = upTo(g.calls, level).map((c) => c.entrypoint);
        const creators = upTo(g.creators, level).at(-1);
        row.storage = {
            sale: { paused: g.paused ?? false, price: "1000000", edition_size: "0" },
            art: g.old ? {} : { code_sealed: true },
            collab: g.old ? undefined : { confirmed: creators?.confirmed },
            administrator: creators?.administrator,
        };
        row["storage.administrator"] = creators?.administrator;
        row["storage.sale.paused"] = g.paused ?? false;
        row["storage.sale.price"] = "1000000";
        if (!g.old) {
            row["storage.art.code_sealed"] =
                calls.includes("seal_code") || !calls.includes("append_code");
            row["storage.collab.confirmed"] = creators?.confirmed;
        }
        return row;
    }
}
