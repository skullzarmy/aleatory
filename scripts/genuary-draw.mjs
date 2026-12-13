#!/usr/bin/env node
/**
 * Public, zero-install verification script for Genuary 2027 daily draws.
 * Runs on Node 20+ with plain `node` and no dependencies, using the exact same
 * draw core as the site (`src/lib/genuary-draw-core.mjs`).
 *
 * Usage:
 *   node scripts/genuary-draw.mjs --day N [--network mainnet|shadownet] [--free-entries <path-or-url>] [--router <KT1>] [--json]
 *   node scripts/genuary-draw.mjs --day N --fixture <path> [--json]
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
    GENUARY_DAYS,
    computeDayDraw,
    dayCutoffIso,
    genuaryEntryDayCore,
    isTezosWalletAddress,
} from "../src/lib/genuary-draw-core.mjs";

const TZKT = {
    mainnet: "https://api.tzkt.io",
    shadownet: "https://api.shadownet.tzkt.io",
};

const GENUARY_END_MS = Date.parse("2027-02-01T00:00:00Z");

function parseArgs(argv) {
    const out = {
        day: null,
        network: "mainnet",
        freeEntries: null,
        router: process.env.NEXT_PUBLIC_ROUTER_ADDRESS || process.env.ALEA_ROUTER_ADDRESS || "",
        fixture: null,
        json: false,
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === "--day" && argv[i + 1]) {
            out.day = Number.parseInt(argv[++i], 10);
        } else if (arg === "--network" && argv[i + 1]) {
            out.network = argv[++i].toLowerCase();
        } else if (arg === "--free-entries" && argv[i + 1]) {
            out.freeEntries = argv[++i];
        } else if (arg === "--router" && argv[i + 1]) {
            out.router = argv[++i];
        } else if (arg === "--fixture" && argv[i + 1]) {
            out.fixture = argv[++i];
        } else if (arg === "--json") {
            out.json = true;
        } else if (arg === "--help" || arg === "-h") {
            console.log(
                "Usage: node scripts/genuary-draw.mjs --day N [--network mainnet|shadownet] [--free-entries <path-or-url>] [--router <KT1>] [--json]",
            );
            process.exit(0);
        }
    }
    return out;
}

function bytesToString(hex) {
    const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
    if (!clean || clean.length % 2 !== 0) return "";
    const bytes = new Uint8Array(clean.length / 2);
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return new TextDecoder().decode(bytes);
}

async function fetchJson(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (res.status === 204 || res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return res.json();
}

const BLOCKLIST_PATTERNS = {
    mainnet: /mainnet:\s*\[([\s\S]*?)\]/m,
    shadownet: /shadownet:\s*\[([\s\S]*?)\]/m,
};

function loadStaticBlocklist(network) {
    try {
        const blockRe = BLOCKLIST_PATTERNS[network];
        if (!blockRe) return new Set();
        const here = dirname(fileURLToPath(import.meta.url));
        const src = readFileSync(join(here, "..", "src", "lib", "blocklist.ts"), "utf8");
        const match = blockRe.exec(src);
        if (!match) return new Set();
        const addrs = [...match[1].matchAll(/"(KT1[1-9A-HJ-NP-Za-km-z]{33})"/g)].map((m) => m[1]);
        return new Set(addrs);
    } catch {
        return new Set();
    }
}

async function loadFreeEntries(source, day) {
    const target = source || `https://aleatory.art/genuary/draw/${day}/free-entries.json`;
    let raw;
    if (/^https?:\/\//i.test(target)) {
        const res = await fetch(target, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
        if (!res || res.status === 404) return [];
        if (!res.ok) throw new Error(`Failed to fetch free entries from ${target} (${res.status})`);
        raw = await res.json();
    } else {
        raw = JSON.parse(readFileSync(target, "utf8"));
    }
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.addresses) ? raw.addresses : [];
    return list
        .map((item) => (typeof item === "string" ? item : item?.address))
        .filter((addr) => isTezosWalletAddress(addr));
}

async function fetchFactories(api, router) {
    if (!router) return [];
    const storage = await fetchJson(`${api}/v1/contracts/${router}/storage`);
    if (!storage) return [];
    const list = [];
    if (Array.isArray(storage.factories)) {
        for (const f of storage.factories) {
            if (typeof f === "string") list.push(f);
        }
    }
    if (typeof storage.factory === "string") list.push(storage.factory);
    if (typeof storage.current_factory === "string") list.push(storage.current_factory);
    return [...new Set(list)];
}

async function fetchAllFactoryGenerators(api, factory) {
    const out = [];
    const limit = 200;
    for (let offset = 0; ; offset += limit) {
        const page = await fetchJson(
            `${api}/v1/contracts?creator=${factory}&sort.desc=firstActivityTime&limit=${limit}&offset=${offset}&select=address,alias,firstActivityTime,lastActivityTime`,
        );
        if (!Array.isArray(page) || page.length === 0) break;
        out.push(...page);
        if (page.length < limit) break;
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

async function fetchEntryAtCutoff(api, contract, sealedAt, cutoffLevel) {
    const [updates, collab, admin] = await Promise.all([
        fetchJson(
            `${api}/v1/contracts/${contract.address}/bigmaps/metadata/keys/content/updates?level.le=${cutoffLevel}&sort.desc=id&limit=1&select=value`,
        ),
        fetchJson(
            `${api}/v1/contracts/${contract.address}/storage?level=${cutoffLevel}&path=collab`,
        ),
        fetchJson(
            `${api}/v1/contracts/${contract.address}/storage?level=${cutoffLevel}&path=administrator`,
        ),
    ]);

    let tags = [];
    let name = contract.alias || contract.address;
    const hex = Array.isArray(updates) ? updates[0]?.value : null;
    if (typeof hex === "string" && hex) {
        try {
            const doc = JSON.parse(bytesToString(hex));
            if (Array.isArray(doc.tags)) tags = doc.tags;
            if (typeof doc.name === "string" && doc.name) name = doc.name;
        } catch {
            // Malformed JSON ignored.
        }
    }

    const confirmed = Array.isArray(collab?.confirmed)
        ? collab.confirmed.filter((a) => typeof a === "string")
        : [];
    const sorted = [...confirmed].sort();
    const creators =
        sorted.length > 0
            ? typeof admin === "string" && sorted.includes(admin)
                ? [admin, ...sorted.filter((a) => a !== admin)]
                : sorted
            : typeof admin === "string"
              ? [admin]
              : [];

    return {
        address: contract.address,
        name,
        sealedAt,
        tagsAtCutoff: tags,
        creators,
    };
}

function formatHuman(result) {
    const lines = [
        `Genuary 2027, Day ${result.day}`,
        `Cutoff:      ${result.cutoff}`,
        `Seed block:  level ${result.seedBlock.level} (${result.seedBlock.timestamp})`,
        `Seed hash:   ${result.seedBlock.hash}`,
        `Factories:   ${result.factories.length > 0 ? result.factories.join(", ") : "(none)"}`,
        `Entrants:    ${result.entrants.length} (${result.eligible.length} eligible, ${result.exclusions.length} excluded)`,
        `Digest:      ${result.digest}`,
        `Index:       ${result.index === null ? "n/a" : result.index}`,
    ];
    if (result.winner) {
        lines.push(
            `Winner:      ${result.winner} (${result.winnerSource}, ${result.prizeTez} tez)`,
        );
    } else if (result.rolledTo) {
        const dest =
            result.rolledTo.kind === "grand" ? "Grand prize" : `Day ${result.rolledTo.day}`;
        lines.push(`Winner:      none (rolls ${result.rolledTo.amountTez} tez to ${dest})`);
    }
    return lines.join("\n");
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (!Number.isInteger(args.day) || args.day < 1 || args.day > GENUARY_DAYS) {
        console.error("Error: --day N (integer 1 to 31) is required.");
        process.exit(1);
    }

    if (args.fixture) {
        const fixture = JSON.parse(readFileSync(args.fixture, "utf8"));
        if (!fixture.seedBlock?.hash) {
            console.error(`Error: Cutoff block for Day ${args.day} does not exist yet.`);
            process.exit(1);
        }
        const result = computeDayDraw({
            day: args.day,
            seedBlock: fixture.seedBlock,
            factories: fixture.factories ?? [],
            publishedEntries: fixture.publishedEntries ?? [],
            freeEntries: fixture.freeEntries ?? [],
            blockedAddresses: new Set(fixture.blockedAddresses ?? []),
            priorResults: fixture.priorResults ?? [],
            closedAt: fixture.closedAt ?? null,
        });
        console.log(args.json ? JSON.stringify(result, null, 2) : formatHuman(result));
        return;
    }

    const api = TZKT[args.network];
    if (!api) {
        console.error(`Error: --network must be mainnet or shadownet (got "${args.network}").`);
        process.exit(1);
    }

    const cutoff = dayCutoffIso(args.day);
    const blocks = await fetchJson(
        `${api}/v1/blocks?timestamp.ge=${encodeURIComponent(cutoff)}&sort.asc=level&limit=1&select=level,hash,timestamp`,
    );
    const seedBlock = Array.isArray(blocks) ? blocks[0] : null;
    if (!seedBlock?.hash) {
        console.error(
            `Error: Cutoff block for Day ${args.day} (${cutoff}) does not exist on ${args.network} yet.`,
        );
        process.exit(1);
    }

    const factories = await fetchFactories(api, args.router);
    const contractMap = new Map();
    for (const f of factories) {
        const rows = await fetchAllFactoryGenerators(api, f);
        for (const c of rows) {
            if (!c.address || contractMap.has(c.address)) continue;
            const firstMs = c.firstActivityTime ? Date.parse(c.firstActivityTime) : 0;
            const lastMs = c.lastActivityTime ? Date.parse(c.lastActivityTime) : 0;
            if (firstMs >= GENUARY_END_MS) continue;
            if (lastMs > 0 && lastMs < Date.parse("2027-01-01T00:00:00Z")) continue;
            contractMap.set(c.address, c);
        }
    }

    const publishedEntries = [];
    for (const contract of contractMap.values()) {
        const sealedAt = await fetchSealTime(api, contract);
        if (genuaryEntryDayCore(sealedAt) !== args.day) continue;
        publishedEntries.push(await fetchEntryAtCutoff(api, contract, sealedAt, seedBlock.level));
    }

    const freeEntries = await loadFreeEntries(args.freeEntries, args.day);
    const blockedAddresses = loadStaticBlocklist(args.network);

    const result = computeDayDraw({
        day: args.day,
        seedBlock,
        factories,
        publishedEntries,
        freeEntries,
        blockedAddresses,
    });

    console.log(args.json ? JSON.stringify(result, null, 2) : formatHuman(result));
}

main().catch((err) => {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
});
