#!/usr/bin/env node
/**
 * Standalone, zero-install Genuary 2027 draw and verification script (Node 20+).
 *
 * Recomputes Days 1 through N in order from Tezos chain data (via TzKT),
 * published free entries, blocklist, and ineligible wallets, carrying forward
 * the 2-win cap and empty-day rollovers, and compares each day against its
 * published `/genuary/draw/{d}/result.json`.
 *
 * Usage:
 *   node scripts/genuary-draw.mjs --day N [--network mainnet|shadownet]
 *     [--context <ctx>] [--site <url>] [--free-entries <path-or-url>]
 *     [--blocklist <path-or-url>] [--ineligible <path-or-url>]
 *     [--offline <dir>] [--write] [--overwrite] [--note "<text>"] [--json]
 *
 * Record a day in Upstash Redis (dry run by default without --write):
 *   node scripts/genuary-draw.mjs --day 2 --network mainnet --free-entries ./day-02.csv --write
 *
 * Environment variables for --write (and optional dry-run store lookup):
 *   UPSTASH_REDIS_REST_URL    Upstash REST endpoint
 *   UPSTASH_REDIS_REST_TOKEN  Upstash REST token
 *   ALEATORY_SITE_URL         Public site origin for /api/revalidate
 *   REVALIDATE_TOKEN          Bearer token matching the site's REVALIDATE_TOKEN
 *
 * Options:
 *   --context <ctx>   Store scope context (default: "production")
 *   --write           Write free entries, result, and audit log to Upstash Redis
 *                     via one /multi-exec transaction. Reads Days 1..N-1 from
 *                     keys.results (and forfeits from keys.forfeits) without
 *                     redrawing earlier days, stopping if any earlier day has
 *                     no stored result. Requires zero skipped CSV rows and
 *                     valid UTC receivedAt times before the cutoff.
 *   --overwrite       Replace an existing day result using HSET (otherwise HSETNX)
 *   --note "<text>"   Attach a note field to the result (for rehearsal or test draws)
 *   --json            Print JSON output (stored records when used with --write)
 *
 * When `--free-entries` ends in `.csv`, it reads a local CSV file with comma
 * separators and optional quoted fields. Column headers (case-insensitive):
 *   wallet:        address, wallet, tezos_address, or tezos address
 *                  (falls back to the first column containing Tezos addresses)
 *   work link:     workUrl, work_url, work, or link
 *   received time: receivedAt, received_at, or received (UTC before day cutoff)
 *
 * Entries keep `{ address, workUrl, receivedAt }` so they pass
 * `parseDayFreeEntries`. Rows with an invalid wallet or missing work link or
 * received time are skipped and reported with line numbers and reasons in
 * `csvSummary` (blocking `--write`), and duplicate addresses are removed.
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
import {
    createGenuaryStoreKeys,
    genuaryStorePrefixFor,
    genuaryStoreScope,
    parseDayFreeEntries,
    parseDrawResult,
    parseForfeit,
} from "../src/lib/genuary-store-records.mjs";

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

function parseArgs(argv, env = process.env) {
    const out = {
        day: null,
        network: "mainnet",
        context: "production",
        site: null,
        freeEntries: null,
        blocklist: null,
        ineligible: null,
        offline: null,
        router: null,
        fixture: null,
        windowStart: GENUARY_START_ISO,
        write: false,
        overwrite: false,
        note: null,
        json: false,
    };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === "--day") out.day = Number.parseInt(argv[++i] ?? "", 10);
        else if (a === "--network") out.network = argv[++i] ?? "mainnet";
        else if (a === "--context") out.context = (argv[++i] ?? "").trim() || "production";
        else if (a === "--site") out.site = argv[++i] ?? null;
        else if (a === "--free-entries") out.freeEntries = argv[++i] ?? null;
        else if (a === "--blocklist") out.blocklist = argv[++i] ?? null;
        else if (a === "--ineligible") out.ineligible = argv[++i] ?? null;
        else if (a === "--offline") out.offline = argv[++i] ?? null;
        else if (a === "--router") out.router = argv[++i] ?? null;
        else if (a === "--fixture") out.fixture = argv[++i] ?? null;
        else if (a === "--window-start")
            out.windowStart = normalizeWindowStartIso(argv[++i] ?? GENUARY_START_ISO);
        else if (a === "--write") out.write = true;
        else if (a === "--overwrite") out.overwrite = true;
        else if (a === "--note") {
            const raw = (argv[++i] ?? "").trim();
            out.note = raw || null;
        } else if (a === "--json") out.json = true;
    }
    if (!out.router) {
        out.router = env.NEXT_PUBLIC_ROUTER_ADDRESS || readDefaultRouter(out.network) || "";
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

function isRecord(v) {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseJsonSafe(raw) {
    if (typeof raw !== "string") return raw ?? null;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

function canonicalize(value) {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (isRecord(value)) {
        const sorted = {};
        for (const key of Object.keys(value).sort()) {
            if (value[key] !== undefined) {
                sorted[key] = canonicalize(value[key]);
            }
        }
        return sorted;
    }
    return value;
}

function recordsEqual(a, b) {
    return JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b));
}

function getRedisConfig(env) {
    const url = env.UPSTASH_REDIS_REST_URL?.trim();
    const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();
    if (!url || !token) return null;
    return { url: url.replace(/\/+$/, ""), token };
}

async function redisCmd(cfg, cmd, fetchImpl) {
    const res = await fetchImpl(cfg.url, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${cfg.token}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify(cmd),
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
        throw new Error(`Redis HTTP ${res.status} on ${cmd[0]}`);
    }
    const body = await res.json();
    if (typeof body?.error === "string" && body.error) {
        throw new Error(body.error);
    }
    return body?.result;
}

async function redisHgetAll(cfg, key, fetchImpl) {
    const res = await redisCmd(cfg, ["HGETALL", key], fetchImpl);
    const out = {};
    if (Array.isArray(res)) {
        for (let i = 0; i + 1 < res.length; i += 2) {
            out[String(res[i])] = parseJsonSafe(res[i + 1]);
        }
        return out;
    }
    if (isRecord(res)) {
        for (const [f, v] of Object.entries(res)) {
            out[f] = parseJsonSafe(v);
        }
    }
    return out;
}

async function redisMultiExec(cfg, commands, fetchImpl) {
    const res = await fetchImpl(`${cfg.url}/multi-exec`, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${cfg.token}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify(commands),
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
        throw new Error(`Redis HTTP ${res.status} on multi-exec`);
    }
    const body = await res.json();
    if (!Array.isArray(body)) {
        if (typeof body?.error === "string" && body.error) {
            throw new Error(body.error);
        }
        throw new Error("Redis multi-exec returned an unexpected response.");
    }
    if (body.length !== commands.length) {
        throw new Error(
            `Redis multi-exec returned ${body.length} results for ${commands.length} commands.`,
        );
    }
    const results = [];
    for (let i = 0; i < body.length; i++) {
        const item = body[i];
        if (typeof item?.error === "string" && item.error) {
            throw new Error(`Redis multi-exec error on ${commands[i][0]}: ${item.error}`);
        }
        results.push(item?.result);
    }
    return results;
}

const UTC_TIMESTAMP_RE =
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(?:\s*(Z|UTC|GMT)|([+-])(\d{2}):?(\d{2}))$/i;

/**
 * Parses a timestamp with an explicit UTC or offset timezone designator.
 * Rejects ambiguous local times, unparseable strings, and rolled-over dates.
 */
export function parseUtcTimestamp(raw) {
    if (typeof raw !== "string") {
        return { ok: false, error: "receivedAt must be a UTC timestamp string" };
    }
    const trimmed = raw.trim();
    if (!trimmed) {
        return { ok: false, error: "missing receivedAt" };
    }
    const m = UTC_TIMESTAMP_RE.exec(trimmed);
    if (!m) {
        return {
            ok: false,
            error: `invalid or non-UTC receivedAt "${trimmed}" (expected ISO UTC timestamp like 2027-01-02T10:00:00Z)`,
        };
    }
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const hour = Number(m[4]);
    const minute = Number(m[5]);
    const second = m[6] ? Number(m[6]) : 0;
    const msFrac = m[7] ? Number(m[7].padEnd(3, "0")) : 0;
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
        return { ok: false, error: `invalid calendar date/time in receivedAt "${trimmed}"` };
    }
    const localAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, second, msFrac);
    const check = new Date(localAsUtcMs);
    if (
        check.getUTCFullYear() !== year ||
        check.getUTCMonth() !== month - 1 ||
        check.getUTCDate() !== day ||
        check.getUTCHours() !== hour ||
        check.getUTCMinutes() !== minute ||
        check.getUTCSeconds() !== second
    ) {
        return { ok: false, error: `invalid calendar date/time in receivedAt "${trimmed}"` };
    }
    let offsetMs = 0;
    if (m[9]) {
        const offHours = Number(m[10]);
        const offMins = Number(m[11]);
        if (offHours > 23 || offMins > 59) {
            return { ok: false, error: `invalid timezone offset in receivedAt "${trimmed}"` };
        }
        const sign = m[9] === "+" ? 1 : -1;
        offsetMs = sign * (offHours * 60 + offMins) * 60_000;
    }
    const utcMs = localAsUtcMs - offsetMs;
    return { ok: true, ms: utcMs, iso: new Date(utcMs).toISOString() };
}

/**
 * Checks each free entry's `receivedAt` is a parseable UTC timestamp strictly
 * before Day N's cutoff (`dayCutoffIso(day, windowStartIso)`).
 */
export function validateFreeEntryReceivedTimes(
    entries,
    day,
    windowStartIso = GENUARY_START_ISO,
    entryLines = null,
) {
    const cutoffIso = dayCutoffIso(day, windowStartIso);
    const cutoffMs = Date.parse(cutoffIso);
    const errors = [];
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (!isRecord(entry)) continue;
        const line =
            Array.isArray(entryLines) && typeof entryLines[i] === "number" ? entryLines[i] : i + 1;
        const parsed = parseUtcTimestamp(entry.receivedAt);
        if (!parsed.ok) {
            errors.push({
                line,
                address: entry.address,
                receivedAt: entry.receivedAt,
                reason: parsed.error,
            });
            continue;
        }
        if (parsed.ms >= cutoffMs) {
            errors.push({
                line,
                address: entry.address,
                receivedAt: entry.receivedAt,
                reason: `received at or after Day ${day} cutoff (${cutoffIso})`,
            });
        }
    }
    return errors;
}

async function revalidatePublicGenuarySite(env, fetchImpl) {
    const siteUrl = env.ALEATORY_SITE_URL?.trim().replace(/\/+$/, "");
    const token = env.REVALIDATE_TOKEN?.trim();
    if (!siteUrl || !token) {
        return {
            attempted: false,
            ok: false,
            status: null,
            detail: "skipped (ALEATORY_SITE_URL or REVALIDATE_TOKEN not set)",
        };
    }
    try {
        const res = await fetchImpl(`${siteUrl}/api/revalidate`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ tags: ["genuary"] }),
            signal: AbortSignal.timeout(5_000),
        });
        return {
            attempted: true,
            ok: res.ok,
            status: res.status,
            detail: res.ok ? `ok (HTTP ${res.status})` : `failed (HTTP ${res.status})`,
        };
    } catch (err) {
        return {
            attempted: true,
            ok: false,
            status: null,
            detail: `failed (${err instanceof Error ? err.message : String(err)})`,
        };
    }
}

function validateFreeEntriesForStore(record) {
    if (!isRecord(record) || !Array.isArray(record.entries)) {
        throw new Error("Free entries record must contain an entries array.");
    }
    if (typeof record.closedAt !== "string" || !record.closedAt) {
        throw new Error("Free entries record must include closedAt.");
    }
    const parsed = parseDayFreeEntries(record);
    if (parsed.closedAt !== record.closedAt) {
        throw new Error("Free entries record failed parseDayFreeEntries closedAt validation.");
    }
    if (parsed.entries.length !== record.entries.length) {
        throw new Error(
            `Free entries record failed parseDayFreeEntries (${parsed.entries.length} of ${record.entries.length} entries valid).`,
        );
    }
    for (let i = 0; i < parsed.entries.length; i++) {
        const entry = parsed.entries[i];
        if (!entry.workUrl.trim() || !entry.receivedAt.trim()) {
            throw new Error(`Free entry ${i + 1} is missing workUrl or receivedAt.`);
        }
    }
    return parsed;
}

async function readExistingStoreDay(cfg, keys, dayField, fetchImpl) {
    const [rawResult, rawFree] = await Promise.all([
        redisCmd(cfg, ["HGET", keys.results, dayField], fetchImpl),
        redisCmd(cfg, ["HGET", keys.freeEntries, dayField], fetchImpl),
    ]);
    const parsedResult =
        typeof rawResult === "string" && rawResult
            ? parseDrawResult(parseJsonSafe(rawResult))
            : null;
    const parsedFree =
        typeof rawFree === "string" && rawFree ? parseDayFreeEntries(parseJsonSafe(rawFree)) : null;
    return {
        rawResult: typeof rawResult === "string" ? rawResult : null,
        rawFree: typeof rawFree === "string" ? rawFree : null,
        result: parsedResult,
        freeEntries: parsedFree,
    };
}

async function fetchJson(url, { allow404 = true, fetchImpl = globalThis.fetch } = {}) {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(15_000) });
    if (res.status === 204 || (allow404 && res.status === 404)) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    return res.json();
}

async function loadJsonSource(target, { optional = false, fetchImpl = globalThis.fetch } = {}) {
    if (!target) return null;
    if (/^https?:\/\//i.test(target)) {
        try {
            const res = await fetchImpl(target, { signal: AbortSignal.timeout(15_000) });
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

function extractFreeEntriesForStore(raw) {
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.entries) ? raw.entries : null;
    if (!list || list.length === 0) return extractFreeEntryList(raw);
    const hasFullObjects = list.every(
        (item) =>
            isRecord(item) &&
            typeof item.address === "string" &&
            typeof item.workUrl === "string" &&
            typeof item.receivedAt === "string",
    );
    if (!hasFullObjects) return extractFreeEntryList(raw);
    const seen = new Set();
    const out = [];
    for (const item of list) {
        const address = item.address.trim();
        const workUrl = item.workUrl.trim();
        const receivedAt = item.receivedAt.trim();
        if (!isTezosWalletAddress(address) || seen.has(address)) continue;
        seen.add(address);
        out.push({ address, workUrl, receivedAt });
    }
    return out;
}

const CSV_WALLET_HEADERS = new Set(["address", "wallet", "tezos_address", "tezos address"]);
const CSV_WORK_URL_HEADERS = new Set(["workurl", "work_url", "work", "link"]);
const CSV_RECEIVED_AT_HEADERS = new Set(["receivedat", "received_at", "received"]);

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

/**
 * Parses free entries from CSV text as `{ address, workUrl, receivedAt }` records.
 * Rows with an invalid wallet or missing `workUrl` or `receivedAt` are skipped
 * and reported by line number in `csvSummary`.
 */
export function parseFreeEntriesCsv(text) {
    const rows = parseCsvRows(text);
    if (rows.length === 0) {
        return {
            entries: [],
            entryLines: [],
            csvSummary: { loaded: 0, skipped: 0, skippedLines: [], skippedDetails: [] },
        };
    }

    const headerFields = rows[0].fields.map((h) => h.trim().toLowerCase());
    let walletCol = headerFields.findIndex((h) => CSV_WALLET_HEADERS.has(h));
    let workCol = -1;
    let receivedCol = -1;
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
            const skippedDetails = rows.map((r) => ({
                line: r.line,
                reason: "no valid Tezos wallet column found",
            }));
            return {
                entries: [],
                entryLines: [],
                csvSummary: {
                    loaded: 0,
                    skipped: skippedDetails.length,
                    skippedLines: skippedDetails.map((d) => d.line),
                    skippedDetails,
                },
            };
        }
        dataStart = isTezosWalletAddress((rows[0].fields[walletCol] ?? "").trim()) ? 0 : 1;
    }

    if (dataStart === 1) {
        workCol = headerFields.findIndex((h) => CSV_WORK_URL_HEADERS.has(h));
        receivedCol = headerFields.findIndex((h) => CSV_RECEIVED_AT_HEADERS.has(h));
    }

    const seen = new Set();
    const entries = [];
    const entryLines = [];
    const skippedDetails = [];

    for (const r of rows.slice(dataStart)) {
        const address = (r.fields[walletCol] ?? "").trim();
        const workUrl = workCol >= 0 ? (r.fields[workCol] ?? "").trim() : "";
        const receivedAt = receivedCol >= 0 ? (r.fields[receivedCol] ?? "").trim() : "";
        const reasons = [];
        if (!isTezosWalletAddress(address)) {
            reasons.push(address ? "invalid wallet address" : "missing wallet address");
        }
        if (!workUrl) {
            reasons.push(
                workCol === -1
                    ? "missing work link column (expected workUrl, work_url, work, or link)"
                    : "missing workUrl",
            );
        }
        if (!receivedAt) {
            reasons.push(
                receivedCol === -1
                    ? "missing received time column (expected receivedAt, received_at, or received)"
                    : "missing receivedAt",
            );
        }
        if (reasons.length > 0) {
            skippedDetails.push({ line: r.line, reason: reasons.join("; ") });
            continue;
        }
        if (seen.has(address)) continue;
        seen.add(address);
        entries.push({ address, workUrl, receivedAt });
        entryLines.push(r.line);
    }

    return {
        entries,
        entryLines,
        csvSummary: {
            loaded: entries.length,
            skipped: skippedDetails.length,
            skippedLines: skippedDetails.map((d) => d.line),
            skippedDetails,
        },
    };
}

async function loadFreeEntriesSource(
    target,
    { optional = false, fetchImpl = globalThis.fetch } = {},
) {
    if (!target) return { entries: [], entryLines: null, csvSummary: null };
    if (/\.csv$/i.test(target) && !/^https?:\/\//i.test(target)) {
        if (!existsSync(target)) {
            if (optional) return { entries: [], entryLines: null, csvSummary: null };
            throw new Error(`File not found: ${target}`);
        }
        return parseFreeEntriesCsv(readFileSync(target, "utf8"));
    }
    const raw = await loadJsonSource(target, { optional, fetchImpl });
    const entries = extractFreeEntriesForStore(raw);
    return { entries, entryLines: null, csvSummary: null };
}

async function fetchFactories(api, router, fetchImpl) {
    if (!router) return [];
    const storage = await fetchJson(`${api}/v1/contracts/${router}/storage`, { fetchImpl });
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

async function fetchAllFactoryGenerators(api, factory, fetchImpl) {
    const out = [];
    const limit = 200;
    for (let offset = 0; ; offset += limit) {
        const page = await fetchJson(
            `${api}/v1/contracts?creator=${factory}&sort.desc=firstActivityTime&limit=${limit}&offset=${offset}&select=address,alias,firstActivityTime,lastActivityTime`,
            { fetchImpl },
        );
        if (!Array.isArray(page) || page.length === 0) break;
        out.push(...page);
        if (page.length < limit) break;
    }
    return out;
}

async function fetchSealTime(api, contract, fetchImpl) {
    const txs = await fetchJson(
        `${api}/v1/operations/transactions?target=${contract.address}&entrypoint=seal_code&status=applied&sort.asc=level&limit=1&select=timestamp`,
        { fetchImpl },
    );
    if (Array.isArray(txs) && txs[0]?.timestamp) return txs[0].timestamp;
    const sealed = await fetchJson(
        `${api}/v1/contracts/${contract.address}/storage?path=art.code_sealed`,
        { fetchImpl },
    );
    if (sealed === false) return null;
    return contract.firstActivityTime ?? null;
}

/**
 * Reads metadata and confirmed creators at `cutoffLevel - 1` (the last block
 * before 00:00:00 UTC) so edits inside the cutoff block itself are excluded.
 */
async function fetchEntryAtCutoff(api, contract, sealedAt, cutoffLevel, fetchImpl) {
    const stateLevel = stateLevelForCutoff(cutoffLevel);
    const [updates, collab, admin] = await Promise.all([
        fetchJson(
            `${api}/v1/contracts/${contract.address}/bigmaps/metadata/keys/content/updates?level.le=${stateLevel}&sort.desc=id&limit=1&select=value`,
            { fetchImpl },
        ),
        fetchJson(
            `${api}/v1/contracts/${contract.address}/storage?level=${stateLevel}&path=collab`,
            { fetchImpl },
        ),
        fetchJson(
            `${api}/v1/contracts/${contract.address}/storage?level=${stateLevel}&path=administrator`,
            { fetchImpl },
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
    if (result.note) {
        lines.push(`Note:        ${result.note}`);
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

function formatDryRunStore(
    keys,
    dayField,
    wouldFree,
    existing,
    existingError,
    csvSummary = null,
    receivedTimeErrors = [],
) {
    const lines = [
        "",
        "Dry run (pass --write to record):",
        `Would write free entries: ${keys.freeEntries} [${dayField}] (${wouldFree.entries.length} entries, closedAt: ${wouldFree.closedAt})`,
    ];
    for (const e of wouldFree.entries) {
        if (typeof e === "string") {
            lines.push(`  - ${e}`);
        } else {
            lines.push(`  - ${e.address} | ${e.workUrl} | ${e.receivedAt}`);
        }
    }
    if (csvSummary && csvSummary.skipped > 0) {
        lines.push(`Skipped CSV rows (${csvSummary.skipped}):`);
        for (const d of csvSummary.skippedDetails ?? []) {
            lines.push(`  line ${d.line}: ${d.reason}`);
        }
    }
    if (receivedTimeErrors.length > 0) {
        lines.push(`Invalid or late receivedAt (${receivedTimeErrors.length}):`);
        for (const e of receivedTimeErrors) {
            lines.push(`  line ${e.line}: ${e.reason}`);
        }
    }
    lines.push(`Would write result:       ${keys.results} [${dayField}]`);
    lines.push(`Would append audit log:   ${keys.audit}`);
    if (existingError) {
        lines.push(`Store check:              unavailable (${existingError})`);
    } else if (!existing) {
        lines.push(
            "Store check:              skipped (UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN not set)",
        );
    } else {
        const curWinner = existing.result
            ? existing.result.winner
                ? `${existing.result.winner} (${existing.result.winnerSource ?? "unknown"})`
                : "none (rollover)"
            : "(none)";
        const curFree = existing.freeEntries
            ? `${existing.freeEntries.entries.length} entries${existing.freeEntries.closedAt ? ` (closedAt ${existing.freeEntries.closedAt})` : ""}`
            : "(none)";
        lines.push(`Existing result:          ${curWinner}`);
        lines.push(`Existing free entries:    ${curFree}`);
    }
    return lines.join("\n");
}

function formatWriteHuman({
    result,
    network,
    context,
    keys,
    dayField,
    freeEntriesCount,
    overwritten,
    previousWinner,
    revalidate,
    csvSummary,
}) {
    const lines = [
        `Recorded Genuary 2027, Day ${result.day}`,
        `Network:     ${network} (context: ${context})`,
        `Result key:  ${keys.results} [${dayField}]`,
        `Free key:    ${keys.freeEntries} [${dayField}]`,
        `Audit key:   ${keys.audit}`,
    ];
    if (overwritten) {
        lines.push(
            `Overwrite:   ${previousWinner ?? "(none)"} -> ${result.winner ?? "none (rollover)"}`,
        );
    }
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
    lines.push(`Winner src:  ${result.winnerSource ?? "none"}`);
    lines.push(`Eligible:    ${result.eligible?.length ?? 0}`);
    lines.push(`Free stored: ${freeEntriesCount}`);
    if (result.note) {
        lines.push(`Note:        ${result.note}`);
    }
    lines.push(`Revalidate:  ${revalidate.detail}`);
    return lines.join("\n");
}

async function runOffline(args, { fetchImpl, stdout, stderr }) {
    const dir = args.offline;
    const chainData = await loadJsonSource(join(dir, "chain.json"), { fetchImpl });
    const blocklistRaw = await loadJsonSource(args.blocklist || join(dir, "blocklist.json"), {
        optional: true,
        fetchImpl,
    });
    const ineligibleRaw = await loadJsonSource(args.ineligible || join(dir, "ineligible.json"), {
        optional: true,
        fetchImpl,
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
            stderr(`Error: Cutoff block for Day ${d} does not exist in offline data.`);
            return { exitCode: 1 };
        }
        const freeTarget =
            args.freeEntries && d === args.day
                ? args.freeEntries
                : join(dir, "free-entries", `day-${d}.json`);
        const [freeLoaded, published] = await Promise.all([
            loadFreeEntriesSource(freeTarget, {
                optional: !(args.freeEntries && d === args.day),
                fetchImpl,
            }),
            loadJsonSource(join(dir, "results", `day-${d}.json`), { optional: true, fetchImpl }),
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
        const finalComputed =
            d === args.day && args.note ? { ...computed, note: args.note } : computed;
        results.push(
            published?.forfeit ? { ...finalComputed, forfeit: published.forfeit } : finalComputed,
        );

        if (!published) {
            comparisons.push({ day: d, status: "missing", diffs: [], freeEntriesMismatch: false });
        } else {
            const freeHash = computeFreeEntriesHash(freeEntries);
            const freeEntriesMismatch =
                typeof published.freeEntriesHash === "string" &&
                freeHash !== published.freeEntriesHash;
            const cmp = compareDrawResults(finalComputed, published);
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
        stdout(JSON.stringify(payload, null, 2));
    } else {
        stdout(formatHuman(finalResult, comparisons, csvSummary));
    }
    return { exitCode: anyDiff ? 1 : 0, result: finalResult, days: results, comparisons };
}

/** Runs the Genuary draw script with injectable runtime hooks for tests. */
export async function runDraw(argv, runtime = {}) {
    const fetchImpl = runtime.fetch ?? globalThis.fetch;
    const env = runtime.env ?? process.env;
    const now = runtime.now ?? (() => new Date());
    const stdout = runtime.stdout ?? console.log;
    const stderr = runtime.stderr ?? console.error;

    const args = parseArgs(argv, env);
    if (!Number.isInteger(args.day) || args.day < 1 || args.day > GENUARY_DAYS) {
        stderr("Error: --day N (integer 1 to 31) is required.");
        return { exitCode: 1 };
    }

    if (args.offline) {
        return runOffline(args, { fetchImpl, stdout, stderr });
    }

    if (args.fixture) {
        const fixture = JSON.parse(readFileSync(args.fixture, "utf8"));
        if (!fixture.seedBlock?.hash) {
            stderr(`Error: Cutoff block for Day ${args.day} does not exist yet.`);
            return { exitCode: 1 };
        }
        let freeEntries = fixture.freeEntries ?? [];
        let csvSummary = null;
        if (args.freeEntries) {
            const loaded = await loadFreeEntriesSource(args.freeEntries, { fetchImpl });
            freeEntries = loaded.entries;
            csvSummary = loaded.csvSummary;
        }
        const computed = computeDayDraw({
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
        const result = args.note ? { ...computed, note: args.note } : computed;
        stdout(
            args.json
                ? JSON.stringify(
                      csvSummary ? { result, csvFreeEntries: csvSummary } : result,
                      null,
                      2,
                  )
                : formatHuman(result, [], csvSummary),
        );
        return { exitCode: 0, result };
    }

    const api = TZKT[args.network];
    if (!api) {
        stderr(`Error: --network must be mainnet or shadownet (got "${args.network}").`);
        return { exitCode: 1 };
    }
    const siteBase = (args.site || DEFAULT_SITE[args.network] || DEFAULT_SITE.mainnet).replace(
        /\/+$/,
        "",
    );

    const scope = genuaryStoreScope({ network: args.network, deployContext: args.context });
    const keys = createGenuaryStoreKeys(() => genuaryStorePrefixFor(scope));
    const dayField = String(args.day);
    const redisCfg = getRedisConfig(env);

    if (args.write && !redisCfg) {
        stderr(
            "Error: UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required with --write.",
        );
        return { exitCode: 1 };
    }

    const writeClosedAt = args.write ? now().toISOString() : null;

    const windowStartIso = args.windowStart;
    const windowStartMs = Date.parse(windowStartIso);
    const windowEndMs = Date.parse(eventWindowEndIso(windowStartIso));

    if (args.write) {
        const freeLoaded = args.freeEntries
            ? await loadFreeEntriesSource(args.freeEntries, { fetchImpl })
            : { entries: [], entryLines: null, csvSummary: null };
        const finalFreeEntries = freeLoaded.entries;
        const finalFreeEntryLines = freeLoaded.entryLines ?? null;
        const csvSummary = freeLoaded.csvSummary;
        const receivedTimeErrors = validateFreeEntryReceivedTimes(
            finalFreeEntries,
            args.day,
            windowStartIso,
            finalFreeEntryLines,
        );

        if ((csvSummary && csvSummary.skipped > 0) || receivedTimeErrors.length > 0) {
            if (csvSummary && csvSummary.skipped > 0) {
                stderr(`Error: Free-entry CSV has ${csvSummary.skipped} skipped row(s):`);
                for (const d of csvSummary.skippedDetails ?? []) {
                    stderr(`  line ${d.line}: ${d.reason}`);
                }
            }
            if (receivedTimeErrors.length > 0) {
                stderr(
                    `Error: Free-entry CSV has ${receivedTimeErrors.length} invalid or late receivedAt timestamp(s):`,
                );
                for (const e of receivedTimeErrors) {
                    stderr(`  line ${e.line}: ${e.reason}`);
                }
            }
            return { exitCode: 1 };
        }

        // Read Days 1..N-1 from the stored results hash and forfeits from keys.forfeits.
        // Earlier days are not redrawn or compared against published results.
        const priorResults = [];
        const forfeits = [];
        if (args.day > 1) {
            const [storedResults, storedForfeits] = await Promise.all([
                redisHgetAll(redisCfg, keys.results, fetchImpl),
                redisHgetAll(redisCfg, keys.forfeits, fetchImpl),
            ]);
            const missingDays = [];
            for (let d = 1; d < args.day; d++) {
                const parsed = parseDrawResult(storedResults[String(d)]);
                if (!parsed) {
                    missingDays.push(d);
                } else {
                    priorResults.push(parsed);
                }
            }
            if (missingDays.length > 0) {
                stderr(
                    `Error: Cannot write Day ${args.day}; missing stored result for ${missingDays.map((d) => `Day ${d}`).join(", ")} in ${keys.results}.`,
                );
                return { exitCode: 1 };
            }
            for (const [k, v] of Object.entries(storedForfeits)) {
                if (!/^\d{1,2}$/.test(k)) continue;
                const dayNum = Number.parseInt(k, 10);
                if (dayNum < 1 || dayNum > GENUARY_DAYS) continue;
                const parsed = parseForfeit(dayNum, v);
                if (parsed) forfeits.push(parsed);
            }
        }

        const cutoff = dayCutoffIso(args.day, windowStartIso);
        const blocks = await fetchJson(
            `${api}/v1/blocks?timestamp.ge=${encodeURIComponent(cutoff)}&sort.asc=level&limit=1&select=level,hash,timestamp`,
            { fetchImpl },
        );
        const seedBlock = Array.isArray(blocks) ? blocks[0] : null;
        if (!seedBlock?.hash) {
            stderr(
                `Error: Cutoff block for Day ${args.day} (${cutoff}) does not exist on ${args.network} yet.`,
            );
            return { exitCode: 1 };
        }

        const [blocklistRaw, ineligibleRaw] = await Promise.all([
            loadJsonSource(args.blocklist || `${siteBase}/genuary/blocklist.json`, {
                optional: true,
                fetchImpl,
            }),
            loadJsonSource(args.ineligible || `${siteBase}/genuary/ineligible.json`, {
                optional: true,
                fetchImpl,
            }),
        ]);
        const blocklistHistory = extractHistoryList(blocklistRaw);
        const ineligibleHistory = extractHistoryList(ineligibleRaw);

        const factories = await fetchFactories(api, args.router, fetchImpl);
        const contractMap = new Map();
        for (const f of factories) {
            const rows = await fetchAllFactoryGenerators(api, f, fetchImpl);
            for (const c of rows) {
                if (!c.address || contractMap.has(c.address)) continue;
                const firstMs = c.firstActivityTime ? Date.parse(c.firstActivityTime) : 0;
                const lastMs = c.lastActivityTime ? Date.parse(c.lastActivityTime) : 0;
                if (firstMs >= windowEndMs) continue;
                if (lastMs > 0 && lastMs < windowStartMs) continue;
                contractMap.set(c.address, c);
            }
        }

        const publishedEntries = [];
        for (const contract of contractMap.values()) {
            const sealedAt = await fetchSealTime(api, contract, fetchImpl);
            if (genuaryEntryDayCore(sealedAt, windowStartIso) === args.day) {
                publishedEntries.push(
                    await fetchEntryAtCutoff(api, contract, sealedAt, seedBlock.level, fetchImpl),
                );
            }
        }

        const blockedAddresses = new Set(filterActiveEntriesAt(blocklistHistory, writeClosedAt));
        const ineligibleAddresses = new Set(
            filterActiveEntriesAt(ineligibleHistory, writeClosedAt).filter(isTezosWalletAddress),
        );

        const computed = computeDayDraw({
            day: args.day,
            seedBlock,
            factories,
            publishedEntries,
            freeEntries: finalFreeEntries,
            blockedAddresses,
            ineligibleAddresses,
            priorResults,
            forfeits,
            closedAt: writeClosedAt,
            windowStartIso,
        });
        const finalResult = args.note ? { ...computed, note: args.note } : computed;

        const freeEntriesRecord = {
            entries: finalFreeEntries,
            closedAt: writeClosedAt,
        };
        let validatedFree;
        try {
            validatedFree = validateFreeEntriesForStore(freeEntriesRecord);
        } catch (err) {
            stderr(`Error: ${err instanceof Error ? err.message : String(err)}`);
            return { exitCode: 1 };
        }
        const validatedResult = parseDrawResult(finalResult);
        if (!validatedResult) {
            stderr("Error: Computed draw result failed parseDrawResult validation.");
            return { exitCode: 1 };
        }

        const existing = await readExistingStoreDay(redisCfg, keys, dayField, fetchImpl);
        const before =
            existing.result || existing.freeEntries
                ? { result: existing.result, freeEntries: existing.freeEntries }
                : null;

        if (!args.overwrite && existing.rawResult !== null) {
            const curWinner = existing.result?.winner ?? "existing record";
            stderr(
                `Error: Day ${args.day} already has a stored result in ${keys.results} [${dayField}] (${curWinner}). Pass --overwrite to replace it.`,
            );
            return { exitCode: 1 };
        }

        const txCommands = [
            ["HSET", keys.freeEntries, dayField, JSON.stringify(validatedFree)],
            [
                args.overwrite ? "HSET" : "HSETNX",
                keys.results,
                dayField,
                JSON.stringify(validatedResult),
            ],
        ];
        let txResults;
        try {
            txResults = await redisMultiExec(redisCfg, txCommands, fetchImpl);
        } catch (err) {
            stderr(
                `Error: Transaction failed; nothing was stored (${err instanceof Error ? err.message : String(err)}).`,
            );
            return { exitCode: 1 };
        }
        if (!args.overwrite && Number(txResults[1]) !== 1) {
            const curWinner = existing.result?.winner ?? "existing record";
            stderr(
                `Error: Day ${args.day} already has a stored result in ${keys.results} [${dayField}] (${curWinner}). Pass --overwrite to replace it.`,
            );
            return { exitCode: 1 };
        }

        const auditEntry = {
            at: now().toISOString(),
            actor: "draw-script",
            action: "draw.record",
            target: `day-${args.day}`,
            before,
            after: { result: validatedResult, freeEntries: validatedFree },
        };
        await redisCmd(redisCfg, ["LPUSH", keys.audit, JSON.stringify(auditEntry)], fetchImpl);

        const readBack = await readExistingStoreDay(redisCfg, keys, dayField, fetchImpl);
        if (!readBack.freeEntries || !recordsEqual(readBack.freeEntries, validatedFree)) {
            stderr(
                `Error: Read-back mismatch for ${keys.freeEntries} [${dayField}]. Stored record differs from written free entries.`,
            );
            return { exitCode: 1 };
        }
        if (!readBack.result || !recordsEqual(readBack.result, validatedResult)) {
            stderr(
                `Error: Read-back mismatch for ${keys.results} [${dayField}]. Stored record differs from written draw result.`,
            );
            return { exitCode: 1 };
        }

        const revalidate = await revalidatePublicGenuarySite(env, fetchImpl);
        const storeKeys = {
            freeEntries: keys.freeEntries,
            results: keys.results,
            audit: keys.audit,
        };

        if (args.json) {
            const payload = {
                mode: "write",
                day: args.day,
                network: args.network,
                context: scope.context,
                scope,
                keys: storeKeys,
                field: dayField,
                overwritten: args.overwrite,
                previousWinner: existing.result?.winner ?? null,
                stored: {
                    freeEntries: readBack.freeEntries,
                    result: readBack.result,
                    audit: auditEntry,
                },
                revalidate,
                ...(csvSummary ? { csvFreeEntries: csvSummary } : {}),
            };
            stdout(JSON.stringify(payload, null, 2));
        } else {
            stdout(
                formatWriteHuman({
                    result: readBack.result,
                    network: args.network,
                    context: scope.context,
                    keys: storeKeys,
                    dayField,
                    freeEntriesCount: readBack.freeEntries.entries.length,
                    overwritten: args.overwrite,
                    previousWinner: existing.result?.winner ?? null,
                    revalidate,
                    csvSummary,
                }),
            );
        }
        return {
            exitCode: 0,
            result: readBack.result,
            freeEntries: readBack.freeEntries,
            audit: auditEntry,
            revalidate,
        };
    }

    // Verify cutoff blocks for Days 1..N exist before scanning.
    const seedBlocks = new Map();
    for (let d = 1; d <= args.day; d++) {
        const cutoff = dayCutoffIso(d, windowStartIso);
        const blocks = await fetchJson(
            `${api}/v1/blocks?timestamp.ge=${encodeURIComponent(cutoff)}&sort.asc=level&limit=1&select=level,hash,timestamp`,
            { fetchImpl },
        );
        const seedBlock = Array.isArray(blocks) ? blocks[0] : null;
        if (!seedBlock?.hash) {
            stderr(
                `Error: Cutoff block for Day ${d} (${cutoff}) does not exist on ${args.network} yet.`,
            );
            return { exitCode: 1 };
        }
        seedBlocks.set(d, seedBlock);
    }

    // Load published blocklist and ineligible list (no repo source file dependency).
    const [blocklistRaw, ineligibleRaw] = await Promise.all([
        loadJsonSource(args.blocklist || `${siteBase}/genuary/blocklist.json`, {
            optional: true,
            fetchImpl,
        }),
        loadJsonSource(args.ineligible || `${siteBase}/genuary/ineligible.json`, {
            optional: true,
            fetchImpl,
        }),
    ]);
    const blocklistHistory = extractHistoryList(blocklistRaw);
    const ineligibleHistory = extractHistoryList(ineligibleRaw);

    // Scan router factories once and group sealed generators by event day.
    const factories = await fetchFactories(api, args.router, fetchImpl);
    const contractMap = new Map();
    for (const f of factories) {
        const rows = await fetchAllFactoryGenerators(api, f, fetchImpl);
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
        const sealedAt = await fetchSealTime(api, contract, fetchImpl);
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
    let finalFreeEntries = [];
    let finalFreeEntryLines = null;

    for (let d = 1; d <= args.day; d++) {
        const seedBlock = seedBlocks.get(d);
        const dayContracts = sealedByDay.get(d) ?? [];
        const publishedEntries = [];
        for (const { contract, sealedAt } of dayContracts) {
            publishedEntries.push(
                await fetchEntryAtCutoff(api, contract, sealedAt, seedBlock.level, fetchImpl),
            );
        }

        const freeTarget =
            args.freeEntries && d === args.day
                ? args.freeEntries
                : `${siteBase}/genuary/draw/${d}/free-entries.json`;

        const [freeLoaded, publishedResult] = await Promise.all([
            loadFreeEntriesSource(freeTarget, {
                optional: !(args.freeEntries && d === args.day),
                fetchImpl,
            }),
            loadJsonSource(`${siteBase}/genuary/draw/${d}/result.json`, {
                optional: true,
                fetchImpl,
            }),
        ]);
        const freeEntries = freeLoaded.entries;
        if (freeLoaded.csvSummary) csvSummary = freeLoaded.csvSummary;
        if (d === args.day) {
            finalFreeEntries = freeEntries;
            finalFreeEntryLines = freeLoaded.entryLines ?? null;
        }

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
        const finalComputed =
            d === args.day && args.note ? { ...computed, note: args.note } : computed;
        results.push(
            publishedResult?.forfeit
                ? { ...finalComputed, forfeit: publishedResult.forfeit }
                : finalComputed,
        );

        if (!publishedResult) {
            comparisons.push({
                day: d,
                status: "missing",
                diffs: [],
                freeEntriesMismatch: false,
            });
        } else {
            const freeHash = computeFreeEntriesHash(freeEntries);
            const freeEntriesMismatch =
                typeof publishedResult.freeEntriesHash === "string" &&
                freeHash !== publishedResult.freeEntriesHash;
            const cmp = compareDrawResults(finalComputed, publishedResult);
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
    const receivedTimeErrors = validateFreeEntryReceivedTimes(
        finalFreeEntries,
        args.day,
        windowStartIso,
        finalFreeEntryLines,
    );

    // Dry run: inspect existing store state without writing anything.
    let existing = null;
    let existingError = null;
    if (redisCfg) {
        try {
            const state = await readExistingStoreDay(redisCfg, keys, dayField, fetchImpl);
            existing = {
                result: state.result,
                freeEntries: state.freeEntries,
            };
        } catch (err) {
            existingError = err instanceof Error ? err.message : String(err);
        }
    }

    const storeKeys = {
        freeEntries: keys.freeEntries,
        results: keys.results,
        audit: keys.audit,
    };
    const wouldWrite = {
        freeEntries: {
            entries: finalFreeEntries,
            closedAt: finalResult.closedAt ?? "set at write time",
        },
        result: finalResult,
    };

    if (args.json) {
        const payload = {
            result: finalResult,
            days: results,
            comparisons,
            ...(csvSummary ? { csvFreeEntries: csvSummary } : {}),
            store: {
                scope,
                keys: storeKeys,
                field: dayField,
                wouldWrite,
                existing,
                freeEntryErrors: receivedTimeErrors,
                ...(existingError ? { existingError } : {}),
            },
        };
        stdout(JSON.stringify(payload, null, 2));
    } else {
        stdout(formatHuman(finalResult, comparisons, csvSummary));
        stdout(
            formatDryRunStore(
                storeKeys,
                dayField,
                wouldWrite.freeEntries,
                existing,
                existingError,
                csvSummary,
                receivedTimeErrors,
            ),
        );
    }
    return {
        exitCode: anyDiff ? 1 : 0,
        result: finalResult,
        days: results,
        comparisons,
        store: {
            scope,
            keys: storeKeys,
            field: dayField,
            wouldWrite,
            existing,
            freeEntryErrors: receivedTimeErrors,
        },
    };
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
    runDraw(process.argv.slice(2))
        .then((res) => {
            if (res?.exitCode) process.exit(res.exitCode);
        })
        .catch((err) => {
            console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
            process.exit(1);
        });
}
