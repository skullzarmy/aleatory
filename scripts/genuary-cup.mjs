#!/usr/bin/env node
/**
 * Standalone, zero-install Genuary 2027 Collector's Cup verification script (Node 20+).
 *
 * Reads Tezos chain state via TzKT at the finalized state level (or local files
 * with `--offline <dir>`), recomputes standings using `src/lib/genuary-cup-core.mjs`,
 * compares every wallet's rank and mutez total plus `inputsHash` against the
 * published `/genuary/cup/result.json`, prints each wallet as a match or mismatch
 * with its difference in mutez, and exits non-zero on any mismatch.
 *
 * Usage:
 *   node scripts/genuary-cup.mjs [--network mainnet|shadownet] [--site <url>]
 *     [--inputs <path-or-url>] [--window-start <iso>] [--offline <dir>] [--json]
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
    canonicalWalletPairKey,
    compareCupResults,
    computeCollectorsCup,
} from "../src/lib/genuary-cup-core.mjs";
import {
    dayCutoffIso,
    eventWindowEndIso,
    GENUARY_DAYS,
    GENUARY_START_ISO,
    genuaryEntryDayCore,
    hasGenuaryTagCore,
    normalizeWindowStartIso,
    stateLevelForCutoff,
} from "../src/lib/genuary-draw-core.mjs";

const TZKT = {
    mainnet: "https://api.tzkt.io",
    shadownet: "https://api.shadownet.tzkt.io",
};

const DEFAULT_SITE = {
    mainnet: "https://aleatory.art",
    shadownet: "https://shadownet.aleatory.art",
};

const PAGE_SIZE = 1000;
const CHUNK_SIZE = 40;
const TX_CHUNK_SIZE = 100;

/** Reads the canonical router address for a network from `contract/deployments/<network>.json`. */
export function readDefaultCupRouter(network) {
    if (network !== "mainnet" && network !== "shadownet") return "";
    const fileUrl = new URL(`../contract/deployments/${network}.json`, import.meta.url);
    if (!existsSync(fileUrl)) return "";
    try {
        const parsed = JSON.parse(readFileSync(fileUrl, "utf8"));
        return typeof parsed?.router === "string" ? parsed.router : "";
    } catch {
        return "";
    }
}

function parseArgs(argv) {
    const out = {
        network: "mainnet",
        site: null,
        inputs: null,
        windowStart: null,
        offline: null,
        router: null,
        json: false,
    };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === "--network") out.network = argv[++i] ?? "mainnet";
        else if (a === "--site") out.site = argv[++i] ?? null;
        else if (a === "--inputs") out.inputs = argv[++i] ?? null;
        else if (a === "--window-start")
            out.windowStart = normalizeWindowStartIso(argv[++i] ?? GENUARY_START_ISO);
        else if (a === "--offline") out.offline = argv[++i] ?? null;
        else if (a === "--router") out.router = argv[++i] ?? null;
        else if (a === "--json") out.json = true;
    }
    if (!out.router) {
        out.router =
            process.env.NEXT_PUBLIC_ROUTER_ADDRESS || readDefaultCupRouter(out.network) || "";
    }
    return out;
}

function chunkArray(items, size) {
    const out = [];
    for (let i = 0; i < items.length; i += size) {
        out.push(items.slice(i, i + size));
    }
    return out;
}

function bytesToString(hex) {
    if (typeof hex !== "string") return "";
    const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
    if (!clean || clean.length % 2 !== 0) return "";
    const bytes = new Uint8Array(clean.length / 2);
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return new TextDecoder().decode(bytes);
}

async function fetchJson(url, { allow404 = true } = {}) {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (res.status === 204 || (allow404 && res.status === 404)) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    return res.json();
}

async function loadJsonSource(target, { optional = false } = {}) {
    if (!target) return null;
    if (/^https?:\/\//i.test(target)) {
        try {
            const res = await fetch(target, { signal: AbortSignal.timeout(15_000) });
            if (res.status === 404 && optional) return null;
            if (!res.ok) {
                if (optional) return null;
                throw new Error(`HTTP ${res.status} from ${target}`);
            }
            return await res.json();
        } catch (err) {
            if (optional) return null;
            throw err;
        }
    }
    if (!existsSync(target)) {
        if (optional) return null;
        throw new Error(`File not found: ${target}`);
    }
    return JSON.parse(readFileSync(target, "utf8"));
}

async function fetchRouterContracts(api, router) {
    if (!router) return { factories: [], marketplaces: [] };
    const storage = await fetchJson(`${api}/v1/contracts/${router}/storage`);
    const factories = [];
    if (Array.isArray(storage?.factories)) factories.push(...storage.factories);
    if (typeof storage?.factory === "string") factories.push(storage.factory);
    if (typeof storage?.current_factory === "string") factories.push(storage.current_factory);

    const marketplaces = [];
    if (typeof storage?.marketplace === "string" && storage.marketplace) {
        marketplaces.push(storage.marketplace);
    }
    for (let offset = 0; offset < 1000; offset += 100) {
        const page = await fetchJson(
            `${api}/v1/contracts/${router}/storage/history?limit=100&offset=${offset}`,
        );
        if (!Array.isArray(page) || page.length === 0) break;
        for (const row of page) {
            const m = row?.value?.marketplace;
            if (typeof m === "string" && m) marketplaces.push(m);
        }
        if (page.length < 100) break;
    }

    return {
        factories: [...new Set(factories.filter((f) => typeof f === "string" && f))],
        marketplaces: [...new Set(marketplaces)],
    };
}

async function fetchCutoffBlocks(api, windowStartIso) {
    const map = new Map();
    for (let d = 1; d <= GENUARY_DAYS; d++) {
        const cutoff = dayCutoffIso(d, windowStartIso);
        const rows = await fetchJson(
            `${api}/v1/blocks?timestamp.ge=${encodeURIComponent(cutoff)}&sort.asc=level&limit=1&select=level,hash,timestamp`,
        );
        if (Array.isArray(rows) && rows[0]) map.set(d, rows[0]);
    }
    return map;
}

async function fetchGeneratorsForFactories(api, factories) {
    const out = [];
    const seen = new Set();
    for (const factory of factories) {
        for (let offset = 0; ; offset += 200) {
            const page = await fetchJson(
                `${api}/v1/contracts?creator=${factory}&sort.desc=firstActivityTime&limit=200&offset=${offset}&select=address,alias,firstActivityTime`,
            );
            if (!Array.isArray(page) || page.length === 0) break;
            for (const c of page) {
                if (c?.address && !seen.has(c.address)) {
                    seen.add(c.address);
                    out.push(c);
                }
            }
            if (page.length < 200) break;
        }
    }
    return out;
}

async function fetchSealTime(api, contract) {
    const txs = await fetchJson(
        `${api}/v1/operations/transactions?target=${contract.address}&entrypoint=seal_code&status=applied&sort.asc=level&limit=1&select=timestamp`,
    );
    if (Array.isArray(txs) && txs[0]?.timestamp) return txs[0].timestamp;
    const sealed = await fetchJson(
        `${api}/v1/contracts/${contract.address}/storage?path=art.code_sealed`,
    );
    if (sealed === false) return null;
    return contract.firstActivityTime ?? null;
}

async function fetchEntryAtCutoff(api, contract, cutoffLevel) {
    const stateLevel = cutoffLevel !== null ? stateLevelForCutoff(cutoffLevel) : null;
    const levelQ = stateLevel !== null ? `level=${stateLevel}&` : "";
    let tags = [];
    let name = contract.alias || contract.address;
    if (stateLevel !== null) {
        const updates = await fetchJson(
            `${api}/v1/contracts/${contract.address}/bigmaps/metadata/keys/content/updates?level.le=${stateLevel}&sort.desc=id&limit=1&select=value`,
        );
        const hex = Array.isArray(updates) ? updates[0]?.value : null;
        if (typeof hex === "string" && hex) {
            try {
                const doc = JSON.parse(bytesToString(hex));
                if (Array.isArray(doc?.tags)) tags = doc.tags;
                if (typeof doc?.name === "string" && doc.name) name = doc.name;
            } catch {}
        }
    } else {
        const cur = await fetchJson(
            `${api}/v1/contracts/${contract.address}/bigmaps/metadata/keys/content`,
        );
        if (typeof cur?.value === "string" && cur.value) {
            try {
                const doc = JSON.parse(bytesToString(cur.value));
                if (Array.isArray(doc?.tags)) tags = doc.tags;
                if (typeof doc?.name === "string" && doc.name) name = doc.name;
            } catch {}
        }
    }

    const [collab, admin] = await Promise.all([
        fetchJson(`${api}/v1/contracts/${contract.address}/storage?${levelQ}path=collab`),
        fetchJson(`${api}/v1/contracts/${contract.address}/storage?${levelQ}path=administrator`),
    ]);
    const creators = new Set();
    if (typeof admin === "string" && admin) creators.add(admin);
    if (Array.isArray(collab?.confirmed)) {
        for (const c of collab.confirmed) {
            if (typeof c === "string" && c) creators.add(c);
        }
    }
    return { name, tags, creators: [...creators] };
}

async function fetchWindowAdmins(api, generator, windowStartIso, windowEndIso, stateLevel) {
    const levelQ = stateLevel !== null ? `&level.le=${stateLevel}` : "";
    const rows = await fetchJson(
        `${api}/v1/contracts/${generator}/storage/history?limit=100${levelQ}`,
    );
    if (!Array.isArray(rows) || rows.length === 0) return [];
    const startMs = Date.parse(windowStartIso);
    const endMs = Date.parse(windowEndIso);
    const admins = new Set();
    let latestBefore = null;
    for (const row of rows) {
        const admin = row?.value?.administrator;
        if (typeof admin !== "string" || !admin) continue;
        const ms = row.timestamp ? Date.parse(row.timestamp) : Number.NaN;
        if (!Number.isFinite(ms)) continue;
        if (ms < startMs) {
            if (!latestBefore || ms > latestBefore.ms) latestBefore = { ms, admin };
        } else if (ms < endMs) {
            admins.add(admin);
        }
    }
    if (latestBefore) admins.add(latestBefore.admin);
    return [...admins];
}

async function fetchPaginatedEvents(api, baseQuery) {
    const out = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
        const page = await fetchJson(
            `${api}/v1/contracts/events?${baseQuery}&limit=${PAGE_SIZE}&offset=${offset}`,
        );
        if (!Array.isArray(page) || page.length === 0) break;
        out.push(...page);
        if (page.length < PAGE_SIZE) break;
    }
    return out;
}

function formatHuman(computed, comparison, published) {
    const lines = [];
    lines.push("Genuary 2027 Collector's Cup verification");
    lines.push(`Window:       ${computed.windowStartIso} .. ${computed.windowEndIso}`);
    lines.push(`State level:  ${computed.stateLevel ?? "(live)"}`);
    lines.push(`Inputs hash:  ${computed.inputsHash}`);
    lines.push(
        `Transactions: ${computed.counted.length} counted, ${computed.excluded.length} excluded`,
    );
    lines.push("");

    if (!published || published.finalized === false) {
        lines.push("Published result: not finalized yet (showing live recomputed standings)");
        for (const row of computed.standings) {
            lines.push(
                `  #${row.rank}  ${row.wallet}  ${row.totalMutez} mutez (${row.countedCount} counted)`,
            );
        }
        return lines.join("\n");
    }

    lines.push(`Comparison vs published result: ${comparison.matches ? "MATCH" : "MISMATCH"}`);
    for (const wd of comparison.walletDiffs) {
        if (wd.matches) {
            lines.push(
                `  ${wd.wallet}: match (rank #${wd.computedRank}, ${wd.computedMutez} mutez)`,
            );
        } else {
            lines.push(
                `  ${wd.wallet}: MISMATCH (computed ${wd.computedMutez} mutez rank #${wd.computedRank ?? "-"} vs published ${wd.publishedMutez} mutez rank #${wd.publishedRank ?? "-"}, diff ${wd.diffMutez} mutez)`,
            );
        }
    }
    for (const d of comparison.diffs) {
        if (!comparison.walletDiffs.some((w) => d.startsWith(w.wallet))) {
            lines.push(`  DIFF: ${d}`);
        }
    }
    return lines.join("\n");
}

async function runOffline(args) {
    const dir = args.offline;
    const chain = await loadJsonSource(join(dir, "chain.json"));
    const inputs = (await loadJsonSource(join(dir, "inputs.json"), { optional: true })) ?? {};
    const published = await loadJsonSource(join(dir, "result.json"), { optional: true });

    const windowStartIso =
        args.windowStart ?? published?.windowStartIso ?? chain?.windowStartIso ?? GENUARY_START_ISO;
    const stateLevel = published?.stateLevel ?? chain?.stateLevel ?? null;

    const computed = computeCollectorsCup({
        windowStartIso,
        stateLevel,
        generators: chain?.generators ?? [],
        transactions: chain?.transactions ?? [],
        chainTransfers: chain?.chainTransfers ?? [],
        consoleInputs: inputs,
    });

    const comparison =
        published && published.finalized !== false
            ? compareCupResults(computed, published)
            : { matches: true, diffs: [], walletDiffs: [] };

    if (args.json) {
        console.log(JSON.stringify({ computed, published, comparison }, null, 2));
    } else {
        console.log(formatHuman(computed, comparison, published));
    }

    if (published && published.finalized !== false && !comparison.matches) {
        process.exit(1);
    }
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.offline) {
        await runOffline(args);
        return;
    }

    const api = TZKT[args.network];
    if (!api) {
        console.error(`Unknown network "${args.network}". Use mainnet or shadownet.`);
        process.exit(1);
    }
    const siteBase = (args.site ?? DEFAULT_SITE[args.network] ?? DEFAULT_SITE.mainnet).replace(
        /\/+$/,
        "",
    );

    const [published, inputsRaw, blocklistRaw, ineligibleRaw] = await Promise.all([
        loadJsonSource(`${siteBase}/genuary/cup/result.json`, { optional: true }),
        loadJsonSource(args.inputs ?? `${siteBase}/genuary/cup/inputs.json`, { optional: true }),
        loadJsonSource(`${siteBase}/genuary/blocklist.json`, { optional: true }),
        loadJsonSource(`${siteBase}/genuary/ineligible.json`, { optional: true }),
    ]);

    const windowStartIso = args.windowStart ?? published?.windowStartIso ?? GENUARY_START_ISO;
    const windowEndIso = eventWindowEndIso(windowStartIso);
    const stateLevel =
        published && published.finalized !== false && typeof published.stateLevel === "number"
            ? published.stateLevel
            : null;

    const consoleInputs = {
        blocklist: Array.isArray(inputsRaw?.blocklist)
            ? inputsRaw.blocklist
            : Array.isArray(blocklistRaw)
              ? blocklistRaw
              : [],
        genuaryIneligible: Array.isArray(inputsRaw?.genuaryIneligible)
            ? inputsRaw.genuaryIneligible
            : Array.isArray(ineligibleRaw)
              ? ineligibleRaw
              : [],
        cupIneligible: Array.isArray(inputsRaw?.cupIneligible) ? inputsRaw.cupIneligible : [],
        links: Array.isArray(inputsRaw?.links) ? inputsRaw.links : [],
        disqualified: Array.isArray(inputsRaw?.disqualified) ? inputsRaw.disqualified : [],
        excluded: Array.isArray(inputsRaw?.excluded) ? inputsRaw.excluded : [],
    };

    const { factories, marketplaces } = await fetchRouterContracts(api, args.router);
    const [cutoffBlocks, contracts] = await Promise.all([
        fetchCutoffBlocks(api, windowStartIso),
        fetchGeneratorsForFactories(api, factories),
    ]);

    const generators = [];
    for (const c of contracts) {
        const sealedAt = await fetchSealTime(api, c);
        const day = genuaryEntryDayCore(sealedAt, windowStartIso);
        if (day === null) continue;
        const cutoffLevel = cutoffBlocks.get(day)?.level ?? null;
        const entry = await fetchEntryAtCutoff(api, c, cutoffLevel);
        if (!hasGenuaryTagCore(entry.tags)) continue;
        const windowAdmins = await fetchWindowAdmins(
            api,
            c.address,
            windowStartIso,
            windowEndIso,
            stateLevel,
        );
        generators.push({
            address: c.address,
            name: entry.name,
            creators: entry.creators,
            windowAdmins,
        });
    }

    const genSet = new Set(generators.map((g) => g.address));
    const levelQ = stateLevel !== null ? `&level.le=${stateLevel}` : "";
    const timeQ = `timestamp.ge=${encodeURIComponent(windowStartIso)}&timestamp.lt=${encodeURIComponent(windowEndIso)}${levelQ}`;

    const mintEvents = [];
    for (const chunk of chunkArray([...genSet], CHUNK_SIZE)) {
        mintEvents.push(
            ...(await fetchPaginatedEvents(
                api,
                `contract.in=${chunk.join(",")}&tag=mint&${timeQ}`,
            )),
        );
    }

    const saleEvents = [];
    for (const chunk of chunkArray(marketplaces, CHUNK_SIZE)) {
        const rows = await fetchPaginatedEvents(
            api,
            `contract.in=${chunk.join(",")}&tag=sale&${timeQ}`,
        );
        for (const ev of rows) {
            if (typeof ev.payload?.collection === "string" && genSet.has(ev.payload.collection)) {
                saleEvents.push(ev);
            }
        }
    }

    const offerByMarket = new Map();
    for (const ev of saleEvents) {
        const market = ev.contract?.address;
        const oid = ev.payload?.offer_id;
        if (market && oid !== undefined && oid !== null) {
            const set = offerByMarket.get(market) ?? new Set();
            set.add(String(oid));
            offerByMarket.set(market, set);
        }
    }

    const offerEventsMap = new Map();
    for (const [market, offerIds] of offerByMarket.entries()) {
        const events = await fetchPaginatedEvents(api, `contract=${market}&tag=offer${levelQ}`);
        for (const ev of events) {
            const oid = ev.payload?.offer_id;
            if (oid !== undefined && oid !== null && offerIds.has(String(oid))) {
                const key = `${market}:${String(oid)}`;
                if (!offerEventsMap.has(key)) offerEventsMap.set(key, ev);
            }
        }
    }

    const txIds = [
        ...new Set(
            [
                ...mintEvents.map((e) => e.transactionId),
                ...saleEvents.map((e) => e.transactionId),
                ...[...offerEventsMap.values()].map((e) => e.transactionId),
            ].filter((id) => Number.isFinite(id)),
        ),
    ];

    const txMap = new Map();
    for (const chunk of chunkArray(txIds, TX_CHUNK_SIZE)) {
        const rows = await fetchJson(
            `${api}/v1/operations/transactions?id.in=${chunk.join(",")}&select=id,hash,level,timestamp,status,sender,target,amount,bakerFee,storageFee,allocationFee`,
        );
        for (const r of rows ?? []) txMap.set(r.id, r);
    }

    const contentIndexMap = new Map();
    const hashes = [...new Set([...txMap.values()].map((t) => t.hash).filter(Boolean))];
    for (const chunk of chunkArray(hashes, CHUNK_SIZE)) {
        const rows = await fetchJson(
            `${api}/v1/operations/transactions?hash.in=${chunk.join(",")}&limit=1000&select=id,hash`,
        );
        const byHash = new Map();
        for (const r of rows ?? []) {
            const list = byHash.get(r.hash) ?? [];
            list.push(r.id);
            byHash.set(r.hash, list);
        }
        for (const ids of byHash.values()) {
            ids.sort((a, b) => a - b);
            ids.forEach((id, idx) => contentIndexMap.set(id, idx));
        }
    }

    const transactions = [];
    for (const ev of mintEvents) {
        const tx = txMap.get(ev.transactionId);
        if (!tx || tx.status !== "applied") continue;
        transactions.push({
            wallet:
                typeof ev.payload?.buyer === "string"
                    ? ev.payload.buyer
                    : (tx.sender?.address ?? ""),
            generator: ev.contract?.address ?? "",
            tokenId: String(ev.payload?.token_id ?? ""),
            kind: "mint",
            amountMutez: String(ev.payload?.paid ?? tx.amount ?? 0),
            feesMutez: (tx.bakerFee ?? 0) + (tx.storageFee ?? 0) + (tx.allocationFee ?? 0),
            opHash: tx.hash,
            opId: tx.id,
            contentIndex: contentIndexMap.get(tx.id) ?? 0,
            timestamp: tx.timestamp,
            level: tx.level,
            status: tx.status,
        });
    }

    for (const ev of saleEvents) {
        const tx = txMap.get(ev.transactionId);
        if (!tx || tx.status !== "applied") continue;
        const market = ev.contract?.address ?? "";
        const generator = typeof ev.payload?.collection === "string" ? ev.payload.collection : "";
        const buyer = typeof ev.payload?.buyer === "string" ? ev.payload.buyer : "";
        const seller = typeof ev.payload?.seller === "string" ? ev.payload.seller : "";
        const price = String(ev.payload?.price ?? 0);
        const tokenId = String(ev.payload?.token_id ?? "");
        if (ev.payload?.offer_id !== undefined && ev.payload?.offer_id !== null) {
            const offerEv = offerEventsMap.get(`${market}:${String(ev.payload.offer_id)}`);
            const offerTx = offerEv ? txMap.get(offerEv.transactionId) : undefined;
            const offerFees = offerTx
                ? (offerTx.bakerFee ?? 0) + (offerTx.storageFee ?? 0) + (offerTx.allocationFee ?? 0)
                : 0;
            transactions.push({
                wallet: buyer,
                generator,
                tokenId,
                kind: "offer",
                amountMutez: price,
                feesMutez: offerFees,
                opHash: tx.hash,
                opId: tx.id,
                contentIndex: contentIndexMap.get(tx.id) ?? 0,
                timestamp: tx.timestamp,
                level: tx.level,
                status: tx.status,
                seller,
                offerOpHash: offerTx?.hash,
                marketplace: market,
            });
        } else if (ev.payload?.listing_id !== undefined && ev.payload?.listing_id !== null) {
            transactions.push({
                wallet: buyer,
                generator,
                tokenId,
                kind: "buy",
                amountMutez: price,
                feesMutez: (tx.bakerFee ?? 0) + (tx.storageFee ?? 0) + (tx.allocationFee ?? 0),
                opHash: tx.hash,
                opId: tx.id,
                contentIndex: contentIndexMap.get(tx.id) ?? 0,
                timestamp: tx.timestamp,
                level: tx.level,
                status: tx.status,
                seller,
                marketplace: market,
            });
        }
    }

    const genCreatorsMap = new Map(
        generators.map((g) => [g.address, new Set([...g.creators, ...(g.windowAdmins ?? [])])]),
    );
    const candidatePairs = new Set();
    for (const tx of transactions) {
        if (tx.kind === "mint") {
            for (const c of genCreatorsMap.get(tx.generator) ?? []) {
                if (c !== tx.wallet) candidatePairs.add(canonicalWalletPairKey(tx.wallet, c));
            }
        } else if (tx.seller && tx.seller !== tx.wallet) {
            candidatePairs.add(canonicalWalletPairKey(tx.wallet, tx.seller));
        }
    }

    const chainTransfers = [];
    if (candidatePairs.size > 0) {
        const walletSet = new Set();
        for (const p of candidatePairs) {
            const [a, b] = p.split("|");
            if (a) walletSet.add(a);
            if (b) walletSet.add(b);
        }
        const chunks = chunkArray([...walletSet], CHUNK_SIZE);
        for (const sChunk of chunks) {
            for (const tChunk of chunks) {
                for (let offset = 0; ; offset += PAGE_SIZE) {
                    const page = await fetchJson(
                        `${api}/v1/operations/transactions?sender.in=${sChunk.join(",")}&target.in=${tChunk.join(",")}&status=applied&amount.gt=0&${timeQ}&limit=${PAGE_SIZE}&offset=${offset}&select=id,hash,level,timestamp,status,sender,target,amount,parameter`,
                    );
                    if (!Array.isArray(page) || page.length === 0) break;
                    for (const tx of page) {
                        const ep = tx.parameter?.entrypoint ?? null;
                        if (ep && ep !== "default") continue;
                        const from = tx.sender?.address ?? "";
                        const to = tx.target?.address ?? "";
                        if (!from || !to || from === to) continue;
                        // Every transfer between two field wallets is evidence; the core groups them.
                        chainTransfers.push({
                            from,
                            to,
                            amountMutez: tx.amount ?? 0,
                            opHash: tx.hash,
                            timestamp: tx.timestamp,
                            level: tx.level,
                            status: tx.status,
                            entrypoint: ep,
                        });
                    }
                    if (page.length < PAGE_SIZE) break;
                }
            }
        }
    }

    const computed = computeCollectorsCup({
        windowStartIso,
        stateLevel,
        generators,
        transactions,
        chainTransfers,
        consoleInputs,
    });

    const comparison =
        published && published.finalized !== false
            ? compareCupResults(computed, published)
            : { matches: true, diffs: [], walletDiffs: [] };

    if (args.json) {
        console.log(JSON.stringify({ computed, published, comparison }, null, 2));
    } else {
        console.log(formatHuman(computed, comparison, published));
    }

    if (published && published.finalized !== false && !comparison.matches) {
        process.exit(1);
    }
}

function isDirectExecution() {
    if (!process.argv[1]) return false;
    try {
        return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
    } catch {
        return fileURLToPath(import.meta.url) === resolve(process.argv[1]);
    }
}

if (isDirectExecution()) {
    main().catch((err) => {
        console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
        process.exit(1);
    });
}
