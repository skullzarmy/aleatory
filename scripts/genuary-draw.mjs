#!/usr/bin/env node
/**
 * Standalone, zero-install Genuary 2027 draw verification script (Node 20+).
 *
 * Recomputes Days 1 through N in order from Tezos chain data (via TzKT),
 * published free entries, blocklist, and ineligible wallets, carrying forward
 * the 2-win cap and empty-day rollovers, and compares each day against its
 * published `/genuary/draw/{d}/result.json`.
 *
 * Usage:
 *   node scripts/genuary-draw.mjs --day N [--network mainnet|shadownet]
 *     [--site <url>] [--free-entries <path-or-url>]
 *     [--blocklist <path-or-url>] [--ineligible <path-or-url>]
 *     [--offline <dir>] [--json]
 *
 * When `--free-entries` ends in `.csv`, it reads a local CSV file with comma
 * separators and optional quoted fields. The wallet column matches the first
 * header named `address`, `wallet`, `tezos_address`, or `tezos address`
 * (case-insensitive), or falls back to the first column containing Tezos
 * wallet addresses. Invalid rows are skipped and reported with line numbers,
 * and duplicate addresses are removed.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
    compareDrawResults,
    computeDayDraw,
    computeFreeEntriesHash,
    dayCutoffIso,
    eventWindowEndIso,
    filterActiveEntriesAt,
    GENUARY_DAYS,
    GENUARY_START_ISO,
    genuaryEntryDayCore,
    isTezosWalletAddress,
    normalizeWindowStartIso,
    stateLevelForCutoff,
} from "../src/lib/genuary-draw-core.mjs";

const TZKT = {
    mainnet: "https://api.tzkt.io",
    shadownet: "https://api.shadownet.tzkt.io",
};

/** Reads the canonical router address for a network from `contract/deployments/<network>.json`. */
export function readDefaultRouter(network) {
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

const DEFAULT_SITE = {
    mainnet: "https://aleatory.art",
    shadownet: "https://shadownet.aleatory.art",
};

function parseArgs(argv) {
    const out = {
        day: null,
        network: "mainnet",
        site: null,
        freeEntries: null,
        blocklist: null,
        ineligible: null,
        offline: null,
        router: null,
        fixture: null,
        windowStart: GENUARY_START_ISO,
        json: false,
    };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === "--day") out.day = Number.parseInt(argv[++i] ?? "", 10);
        else if (a === "--network") out.network = argv[++i] ?? "mainnet";
        else if (a === "--site") out.site = argv[++i] ?? null;
        else if (a === "--free-entries") out.freeEntries = argv[++i] ?? null;
        else if (a === "--blocklist") out.blocklist = argv[++i] ?? null;
        else if (a === "--ineligible") out.ineligible = argv[++i] ?? null;
        else if (a === "--offline") out.offline = argv[++i] ?? null;
        else if (a === "--router") out.router = argv[++i] ?? null;
        else if (a === "--fixture") out.fixture = argv[++i] ?? null;
        else if (a === "--window-start")
            out.windowStart = normalizeWindowStartIso(argv[++i] ?? GENUARY_START_ISO);
        else if (a === "--json") out.json = true;
    }
    if (!out.router) {
        out.router = process.env.NEXT_PUBLIC_ROUTER_ADDRESS || readDefaultRouter(out.network) || "";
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

function extractHistoryList(raw) {
    if (Array.isArray(raw)) return raw;
    if (Array.isArray(raw?.addresses)) return raw.addresses;
    return [];
}

export function extractFreeEntryList(raw, { skippedLines } = {}) {
    const list = Array.isArray(raw)
        ? raw
        : Array.isArray(raw?.addresses)
          ? raw.addresses
          : Array.isArray(raw?.entries)
            ? raw.entries
            : [];
    const seen = new Set();
    const out = [];
    for (const item of list) {
        const addr =
            typeof item === "string"
                ? item.trim()
                : typeof item?.address === "string"
                  ? item.address.trim()
                  : "";
        if (!isTezosWalletAddress(addr)) {
            if (skippedLines && typeof item?.line === "number") {
                skippedLines.push(item.line);
            }
            continue;
        }
        if (seen.has(addr)) continue;
        seen.add(addr);
        out.push(addr);
    }
    return out;
}

const CSV_WALLET_HEADERS = new Set(["address", "wallet", "tezos_address", "tezos address"]);

/** Parses RFC 4180 style CSV text, preserving 1-based starting line numbers per row. */
export function parseCsvRows(text) {
    const clean = text.replace(/^\uFEFF/, "");
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;
    let line = 1;
    let rowStartLine = 1;

    const pushRow = () => {
        const isBlank = row.length === 1 && row[0].trim() === "";
        if (!isBlank) {
            rows.push({ line: rowStartLine, fields: row });
        }
        row = [];
    };

    for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        if (inQuotes) {
            if (ch === '"') {
                if (clean[i + 1] === '"') {
                    field += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                if (ch === "\n") line++;
                field += ch;
            }
            continue;
        }

        if (ch === '"') {
            inQuotes = true;
        } else if (ch === ",") {
            row.push(field);
            field = "";
        } else if (ch === "\r" || ch === "\n") {
            if (ch === "\r" && clean[i + 1] === "\n") i++;
            row.push(field);
            field = "";
            pushRow();
            line++;
            rowStartLine = line;
        } else {
            field += ch;
        }
    }

    if (field.length > 0 || row.length > 0) {
        row.push(field);
        pushRow();
    }

    return rows;
}

/** Parses free-entry wallet addresses from CSV text through `extractFreeEntryList`. */
export function parseFreeEntriesCsv(text) {
    const rows = parseCsvRows(text);
    if (rows.length === 0) {
        return { entries: [], csvSummary: { loaded: 0, skipped: 0, skippedLines: [] } };
    }

    const headerFields = rows[0].fields.map((h) => h.trim().toLowerCase());
    let walletCol = headerFields.findIndex((h) => CSV_WALLET_HEADERS.has(h));
    let dataStart = 1;

    if (walletCol === -1) {
        const maxCols = rows.reduce((m, r) => Math.max(m, r.fields.length), 0);
        for (let c = 0; c < maxCols; c++) {
            if (rows.some((r) => isTezosWalletAddress((r.fields[c] ?? "").trim()))) {
                walletCol = c;
                break;
            }
        }
        if (walletCol === -1) {
            const skippedLines = rows.map((r) => r.line);
            return {
                entries: [],
                csvSummary: { loaded: 0, skipped: skippedLines.length, skippedLines },
            };
        }
        dataStart = isTezosWalletAddress((rows[0].fields[walletCol] ?? "").trim()) ? 0 : 1;
    }

    const candidateRows = rows.slice(dataStart).map((r) => ({
        address: r.fields[walletCol] ?? "",
        line: r.line,
    }));
    const skippedLines = [];
    const entries = extractFreeEntryList(candidateRows, { skippedLines });
    return {
        entries,
        csvSummary: {
            loaded: entries.length,
            skipped: skippedLines.length,
            skippedLines,
        },
    };
}

async function loadFreeEntriesSource(target, { optional = false } = {}) {
    if (!target) return { entries: [], csvSummary: null };
    if (/\.csv$/i.test(target) && !/^https?:\/\//i.test(target)) {
        if (!existsSync(target)) {
            if (optional) return { entries: [], csvSummary: null };
            throw new Error(`File not found: ${target}`);
        }
        return parseFreeEntriesCsv(readFileSync(target, "utf8"));
    }
    const raw = await loadJsonSource(target, { optional });
    return { entries: extractFreeEntryList(raw), csvSummary: null };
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

/**
 * Reads metadata and confirmed creators at `cutoffLevel - 1` (the last block
 * before 00:00:00 UTC) so edits inside the cutoff block itself are excluded.
 */
async function fetchEntryAtCutoff(api, contract, sealedAt, cutoffLevel) {
    const stateLevel = stateLevelForCutoff(cutoffLevel);
    const [updates, collab, admin] = await Promise.all([
        fetchJson(
            `${api}/v1/contracts/${contract.address}/bigmaps/metadata/keys/content/updates?level.le=${stateLevel}&sort.desc=id&limit=1&select=value`,
        ),
        fetchJson(
            `${api}/v1/contracts/${contract.address}/storage?level=${stateLevel}&path=collab`,
        ),
        fetchJson(
            `${api}/v1/contracts/${contract.address}/storage?level=${stateLevel}&path=administrator`,
        ),
    ]);

    let name = contract.alias || contract.address;
    let tags = [];
    const hex = Array.isArray(updates) ? updates[0]?.value : null;
    if (typeof hex === "string" && hex) {
        try {
            const doc = JSON.parse(bytesToString(hex));
            if (typeof doc.name === "string" && doc.name) name = doc.name;
            tags = doc.tags ?? [];
        } catch {
            // Ignore malformed metadata JSON.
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

function formatCsvSummary(csvSummary) {
    const base = `${csvSummary.loaded} loaded`;
    if (csvSummary.skipped === 0) return base;
    const word = csvSummary.skipped === 1 ? "line" : "lines";
    return `${base}, ${csvSummary.skipped} skipped (${word} ${csvSummary.skippedLines.join(", ")})`;
}

function formatHuman(result, comparisons, csvSummary = null) {
    const lines = [
        `Genuary 2027, Day ${result.day}`,
        `Cutoff:      ${result.cutoff}`,
        `Factories:   ${result.factories.length > 0 ? result.factories.join(", ") : "(none)"}`,
        `Entrants:    ${result.entrants.length} (${result.eligible.length} eligible, ${result.exclusions.length} excluded)`,
    ];
    if (csvSummary) {
        lines.push(`Free CSV:    ${formatCsvSummary(csvSummary)}`);
    }
    if (result.winner) {
        lines.push(
            `Winner:      ${result.winner} (${result.winnerSource}, ${result.prizeTez} tez)`,
        );
    } else if (result.rolledTo) {
        const dest =
            result.rolledTo.kind === "grand" ? "Grand prize" : `Day ${result.rolledTo.day}`;
        lines.push(`Winner:      none (rolls ${result.rolledTo.amountTez} tez to ${dest})`);
    }
    if (comparisons.length > 0) {
        lines.push("");
        for (const c of comparisons) {
            if (c.freeEntriesMismatch) {
                lines.push(`Day ${c.day}: free-entry list differs from the one drawn`);
            }
            if (c.status === "matches") {
                lines.push(`Day ${c.day}: matches`);
            } else if (c.status === "missing") {
                lines.push(`Day ${c.day}: no published result.json`);
            } else {
                lines.push(`Day ${c.day}: DIFFERS (${c.diffs.join("; ")})`);
            }
        }
    }
    return lines.join("\n");
}

async function runOffline(args) {
    const dir = args.offline;
    const chainData = await loadJsonSource(join(dir, "chain.json"));
    const blocklistRaw = await loadJsonSource(args.blocklist || join(dir, "blocklist.json"), {
        optional: true,
    });
    const ineligibleRaw = await loadJsonSource(args.ineligible || join(dir, "ineligible.json"), {
        optional: true,
    });
    const blocklistHistory = extractHistoryList(blocklistRaw);
    const ineligibleHistory = extractHistoryList(ineligibleRaw);
    const factories = Array.isArray(chainData?.factories) ? chainData.factories : [];
    const allPublished = Array.isArray(chainData?.publishedEntries)
        ? chainData.publishedEntries
        : [];
    const seedBlocks = chainData?.seedBlocks ?? {};

    const results = [];
    const comparisons = [];
    let anyDiff = false;
    let csvSummary = null;

    for (let d = 1; d <= args.day; d++) {
        const seedBlock = seedBlocks[String(d)] ?? seedBlocks[d];
        if (!seedBlock?.hash) {
            console.error(`Error: Cutoff block for Day ${d} does not exist in offline data.`);
            process.exit(1);
        }
        const freeTarget =
            args.freeEntries && d === args.day
                ? args.freeEntries
                : join(dir, "free-entries", `day-${d}.json`);
        const [freeLoaded, published] = await Promise.all([
            loadFreeEntriesSource(freeTarget, { optional: !(args.freeEntries && d === args.day) }),
            loadJsonSource(join(dir, "results", `day-${d}.json`), { optional: true }),
        ]);
        const freeEntries = freeLoaded.entries;
        if (freeLoaded.csvSummary) csvSummary = freeLoaded.csvSummary;
        const dayEntries = Array.isArray(chainData?.entriesByDay?.[String(d)])
            ? chainData.entriesByDay[String(d)]
            : allPublished;

        const closedAt = published?.closedAt ?? null;
        const blockedAddresses = new Set(filterActiveEntriesAt(blocklistHistory, closedAt));
        const ineligibleAddresses = new Set(
            filterActiveEntriesAt(ineligibleHistory, closedAt).filter(isTezosWalletAddress),
        );

        const computed = computeDayDraw({
            day: d,
            seedBlock,
            factories,
            publishedEntries: dayEntries,
            freeEntries,
            blockedAddresses,
            ineligibleAddresses,
            priorResults: results,
            closedAt,
            windowStartIso: chainData?.windowStartIso ?? args.windowStart,
        });
        results.push(published?.forfeit ? { ...computed, forfeit: published.forfeit } : computed);

        if (!published) {
            comparisons.push({ day: d, status: "missing", diffs: [], freeEntriesMismatch: false });
        } else {
            const freeHash = computeFreeEntriesHash(freeEntries);
            const freeEntriesMismatch =
                typeof published.freeEntriesHash === "string" &&
                freeHash !== published.freeEntriesHash;
            const cmp = compareDrawResults(computed, published);
            if (!cmp.matches || freeEntriesMismatch) anyDiff = true;
            comparisons.push({
                day: d,
                status: cmp.matches && !freeEntriesMismatch ? "matches" : "differs",
                diffs: cmp.diffs,
                freeEntriesMismatch,
            });
        }
    }

    const finalResult = results[results.length - 1];
    if (args.json) {
        const payload = csvSummary
            ? { result: finalResult, days: results, comparisons, csvFreeEntries: csvSummary }
            : { result: finalResult, days: results, comparisons };
        console.log(JSON.stringify(payload, null, 2));
    } else {
        console.log(formatHuman(finalResult, comparisons, csvSummary));
    }
    if (anyDiff) process.exit(1);
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (!Number.isInteger(args.day) || args.day < 1 || args.day > GENUARY_DAYS) {
        console.error("Error: --day N (integer 1 to 31) is required.");
        process.exit(1);
    }

    if (args.offline) {
        await runOffline(args);
        return;
    }

    if (args.fixture) {
        const fixture = JSON.parse(readFileSync(args.fixture, "utf8"));
        if (!fixture.seedBlock?.hash) {
            console.error(`Error: Cutoff block for Day ${args.day} does not exist yet.`);
            process.exit(1);
        }
        let freeEntries = fixture.freeEntries ?? [];
        let csvSummary = null;
        if (args.freeEntries) {
            const loaded = await loadFreeEntriesSource(args.freeEntries);
            freeEntries = loaded.entries;
            csvSummary = loaded.csvSummary;
        }
        const result = computeDayDraw({
            day: args.day,
            seedBlock: fixture.seedBlock,
            factories: fixture.factories ?? [],
            publishedEntries: fixture.publishedEntries ?? [],
            freeEntries,
            blockedAddresses: new Set(fixture.blockedAddresses ?? []),
            ineligibleAddresses: new Set(fixture.ineligibleAddresses ?? []),
            priorResults: fixture.priorResults ?? [],
            closedAt: fixture.closedAt ?? null,
        });
        console.log(
            args.json
                ? JSON.stringify(
                      csvSummary ? { result, csvFreeEntries: csvSummary } : result,
                      null,
                      2,
                  )
                : formatHuman(result, [], csvSummary),
        );
        return;
    }

    const api = TZKT[args.network];
    if (!api) {
        console.error(`Error: --network must be mainnet or shadownet (got "${args.network}").`);
        process.exit(1);
    }
    const siteBase = (args.site || DEFAULT_SITE[args.network] || DEFAULT_SITE.mainnet).replace(
        /\/+$/,
        "",
    );

    const windowStartIso = args.windowStart;
    const windowStartMs = Date.parse(windowStartIso);
    const windowEndMs = Date.parse(eventWindowEndIso(windowStartIso));

    // Verify cutoff blocks for Days 1..N exist before scanning.
    const seedBlocks = new Map();
    for (let d = 1; d <= args.day; d++) {
        const cutoff = dayCutoffIso(d, windowStartIso);
        const blocks = await fetchJson(
            `${api}/v1/blocks?timestamp.ge=${encodeURIComponent(cutoff)}&sort.asc=level&limit=1&select=level,hash,timestamp`,
        );
        const seedBlock = Array.isArray(blocks) ? blocks[0] : null;
        if (!seedBlock?.hash) {
            console.error(
                `Error: Cutoff block for Day ${d} (${cutoff}) does not exist on ${args.network} yet.`,
            );
            process.exit(1);
        }
        seedBlocks.set(d, seedBlock);
    }

    // Load published blocklist and ineligible list (no repo source file dependency).
    const [blocklistRaw, ineligibleRaw] = await Promise.all([
        loadJsonSource(args.blocklist || `${siteBase}/genuary/blocklist.json`, { optional: true }),
        loadJsonSource(args.ineligible || `${siteBase}/genuary/ineligible.json`, {
            optional: true,
        }),
    ]);
    const blocklistHistory = extractHistoryList(blocklistRaw);
    const ineligibleHistory = extractHistoryList(ineligibleRaw);

    // Scan router factories once and group sealed generators by event day.
    const factories = await fetchFactories(api, args.router);
    const contractMap = new Map();
    for (const f of factories) {
        const rows = await fetchAllFactoryGenerators(api, f);
        for (const c of rows) {
            if (!c.address || contractMap.has(c.address)) continue;
            const firstMs = c.firstActivityTime ? Date.parse(c.firstActivityTime) : 0;
            const lastMs = c.lastActivityTime ? Date.parse(c.lastActivityTime) : 0;
            if (firstMs >= windowEndMs) continue;
            if (lastMs > 0 && lastMs < windowStartMs) continue;
            contractMap.set(c.address, c);
        }
    }

    const sealedByDay = new Map();
    for (const contract of contractMap.values()) {
        const sealedAt = await fetchSealTime(api, contract);
        const entryDay = genuaryEntryDayCore(sealedAt, windowStartIso);
        if (entryDay !== null && entryDay <= args.day) {
            const list = sealedByDay.get(entryDay) ?? [];
            list.push({ contract, sealedAt });
            sealedByDay.set(entryDay, list);
        }
    }

    const results = [];
    const comparisons = [];
    let anyDiff = false;
    let csvSummary = null;

    for (let d = 1; d <= args.day; d++) {
        const seedBlock = seedBlocks.get(d);
        const dayContracts = sealedByDay.get(d) ?? [];
        const publishedEntries = [];
        for (const { contract, sealedAt } of dayContracts) {
            publishedEntries.push(
                await fetchEntryAtCutoff(api, contract, sealedAt, seedBlock.level),
            );
        }

        const freeSource =
            args.freeEntries && d === args.day
                ? args.freeEntries
                : `${siteBase}/genuary/draw/${d}/free-entries.json`;
        const [freeLoaded, publishedResult] = await Promise.all([
            loadFreeEntriesSource(freeSource, { optional: !(args.freeEntries && d === args.day) }),
            loadJsonSource(`${siteBase}/genuary/draw/${d}/result.json`, { optional: true }),
        ]);
        const freeEntries = freeLoaded.entries;
        if (freeLoaded.csvSummary) csvSummary = freeLoaded.csvSummary;
        const closedAt = publishedResult?.closedAt ?? null;
        const blockedAddresses = new Set(filterActiveEntriesAt(blocklistHistory, closedAt));
        const ineligibleAddresses = new Set(
            filterActiveEntriesAt(ineligibleHistory, closedAt).filter(isTezosWalletAddress),
        );

        const computed = computeDayDraw({
            day: d,
            seedBlock,
            factories,
            publishedEntries,
            freeEntries,
            blockedAddresses,
            ineligibleAddresses,
            priorResults: results,
            closedAt,
            windowStartIso,
        });
        results.push(
            publishedResult?.forfeit ? { ...computed, forfeit: publishedResult.forfeit } : computed,
        );

        if (!publishedResult) {
            comparisons.push({ day: d, status: "missing", diffs: [], freeEntriesMismatch: false });
        } else {
            const freeHash = computeFreeEntriesHash(freeEntries);
            const freeEntriesMismatch =
                typeof publishedResult.freeEntriesHash === "string" &&
                freeHash !== publishedResult.freeEntriesHash;
            const cmp = compareDrawResults(computed, publishedResult);
            if (!cmp.matches || freeEntriesMismatch) anyDiff = true;
            comparisons.push({
                day: d,
                status: cmp.matches && !freeEntriesMismatch ? "matches" : "differs",
                diffs: cmp.diffs,
                freeEntriesMismatch,
            });
        }
    }

    const finalResult = results[results.length - 1];
    if (args.json) {
        const payload = csvSummary
            ? { result: finalResult, days: results, comparisons, csvFreeEntries: csvSummary }
            : { result: finalResult, days: results, comparisons };
        console.log(JSON.stringify(payload, null, 2));
    } else {
        console.log(formatHuman(finalResult, comparisons, csvSummary));
    }
    if (anyDiff) process.exit(1);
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
