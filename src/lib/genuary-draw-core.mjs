/**
 * Pure, zero-dependency Genuary 2027 draw, jury tally, and payout calculation core.
 * Shared by the site (`src/lib/genuary-chain.ts`), the public standalone verification
 * script (`scripts/genuary-draw.mjs`), and the admin console (`admin/`).
 *
 * Uses only `node:crypto` so `node scripts/genuary-draw.mjs` runs on Node 20+
 * with zero install.
 */
import { createHash } from "node:crypto";

export const GENUARY_YEAR = 2027;
export const GENUARY_DAYS = 31;
export const GENUARY_TAG = "genuary27";
/** Event tags that enter a piece. Either one counts in full. */
export const GENUARY_ENTRY_TAGS = Object.freeze(["genuary27", "genuary2027"]);
export const GENUARY_MAX_WINS = 2;
export const GENUARY_DAILY_PRIZE_TEZ = 31;
export const GENUARY_WEEKLY_PRIZE_TEZ = 250;
export const GENUARY_GRAND_PRIZE_TEZ = 1000;
export const MUTEZ_PER_TEZ = 1_000_000;

export const GENUARY_START_ISO = "2027-01-01T00:00:00.000Z";
export const GENUARY_END_ISO = "2027-02-01T00:00:00.000Z";
const MS_PER_DAY = 86_400_000;

/**
 * Normalizes a window start date (YYYY-MM-DD or ISO UTC string) to UTC midnight ISO.
 * Falls back to `GENUARY_START_ISO` when unset or invalid.
 */
export function normalizeWindowStartIso(windowStartIso = GENUARY_START_ISO) {
    if (typeof windowStartIso !== "string" || !windowStartIso.trim()) return GENUARY_START_ISO;
    const raw = windowStartIso.trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    if (m) {
        const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0);
        return Number.isFinite(ms) ? new Date(ms).toISOString() : GENUARY_START_ISO;
    }
    const ms = Date.parse(raw);
    if (!Number.isFinite(ms)) return GENUARY_START_ISO;
    const d = new Date(ms);
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0)).toISOString();
}

export function eventWindowEndIso(windowStartIso = GENUARY_START_ISO) {
    const startMs = Date.parse(normalizeWindowStartIso(windowStartIso));
    return new Date(startMs + GENUARY_DAYS * MS_PER_DAY).toISOString();
}

const TEZOS_WALLET_RE = /^(tz1|tz2|tz3|tz4)[1-9A-HJ-NP-Za-km-z]{33}$/;
const MAX_TAGS = 10;
const MAX_TAG_CODEPOINTS = 32;

export function isTezosWalletAddress(value) {
    return typeof value === "string" && TEZOS_WALLET_RE.test(value.trim());
}

/** Lexicographic code-unit compare matching docs/genuary/draw.md. */
export function compareAddresses(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Canonical SHA-256 of a day's locked free-entry wallet addresses:
 * deduplicated, sorted ascending, JSON-serialized.
 */
export function computeFreeEntriesHash(freeEntries = []) {
    const addrs = [];
    for (const item of freeEntries) {
        const wallet = typeof item === "string" ? item.trim() : item?.address?.trim();
        if (wallet && isTezosWalletAddress(wallet)) addrs.push(wallet);
    }
    const sorted = [...new Set(addrs)].sort(compareAddresses);
    return createHash("sha256").update(JSON.stringify(sorted), "utf8").digest("hex");
}

/**
 * Filters a historical list of blocklist or ineligible entries to the addresses
 * active at `atIso` (added at or before `atIso` and not removed at or before `atIso`).
 * Entries without `addedAt` (static code blocklist, automatic jurors) are always active
 * unless `removedAt` is at or before `atIso`.
 */
export function filterActiveEntriesAt(entries = [], atIso = null) {
    const atMs = typeof atIso === "string" && atIso ? Date.parse(atIso) : Number.NaN;
    const hasAt = Number.isFinite(atMs);
    const active = new Set();
    for (const item of entries) {
        if (!item) continue;
        const addr = typeof item === "string" ? item.trim() : item.address?.trim();
        if (!addr) continue;
        if (typeof item === "string") {
            active.add(addr);
            continue;
        }
        const addedMs =
            typeof item.addedAt === "string" && item.addedAt ? Date.parse(item.addedAt) : Number.NaN;
        const removedMs =
            typeof item.removedAt === "string" && item.removedAt
                ? Date.parse(item.removedAt)
                : Number.NaN;
        if (hasAt) {
            if (Number.isFinite(addedMs) && addedMs > atMs) continue;
            if (Number.isFinite(removedMs) && removedMs <= atMs) continue;
            active.add(addr);
        } else {
            if (Number.isFinite(removedMs)) continue;
            active.add(addr);
        }
    }
    return [...active].sort(compareAddresses);
}

/**
 * The last block before the 00:00:00 UTC cutoff block.
 * Because `cutoffLevel` is the first block at or after 00:00:00 UTC, tags and
 * collaborator confirmations in `cutoffLevel` itself occurred after the day closed.
 */
export function stateLevelForCutoff(cutoffLevel) {
    if (!Number.isInteger(cutoffLevel) || cutoffLevel <= 0) {
        throw new RangeError("cutoffLevel must be a positive integer");
    }
    return cutoffLevel - 1;
}

/**
 * Compares a freshly computed draw result against a published frozen result.
 */
export function compareDrawResults(computed, published) {
    const diffs = [];
    if (!computed) {
        return { matches: false, diffs: ["Computed result is missing"] };
    }
    if (!published) {
        return { matches: false, diffs: ["Published result is missing"] };
    }
    if (computed.seedBlock?.hash !== published.seedBlock?.hash) {
        diffs.push(
            `seedBlock.hash differs (computed ${computed.seedBlock?.hash} vs published ${published.seedBlock?.hash})`,
        );
    }
    if (computed.digest !== published.digest) {
        diffs.push(`digest differs (computed ${computed.digest} vs published ${published.digest})`);
    }
    if (computed.index !== published.index) {
        diffs.push(`index differs (computed ${computed.index} vs published ${published.index})`);
    }
    if (computed.winner !== published.winner) {
        diffs.push(
            `winner differs (computed ${computed.winner ?? "none"} vs published ${published.winner ?? "none"})`,
        );
    }
    if (computed.prizeTez !== published.prizeTez) {
        diffs.push(
            `prizeTez differs (computed ${computed.prizeTez} vs published ${published.prizeTez})`,
        );
    }
    if (JSON.stringify(computed.rolledTo ?? null) !== JSON.stringify(published.rolledTo ?? null)) {
        diffs.push(
            `rolledTo differs (computed ${JSON.stringify(computed.rolledTo ?? null)} vs published ${JSON.stringify(published.rolledTo ?? null)})`,
        );
    }
    if (JSON.stringify(computed.eligible ?? []) !== JSON.stringify(published.eligible ?? [])) {
        diffs.push(
            `eligible list differs (computed ${(computed.eligible ?? []).length} vs published ${(published.eligible ?? []).length})`,
        );
    }
    if (JSON.stringify(computed.exclusions ?? []) !== JSON.stringify(published.exclusions ?? [])) {
        diffs.push(
            `exclusions differ (computed ${(computed.exclusions ?? []).length} vs published ${(published.exclusions ?? []).length})`,
        );
    }
    if (
        typeof published.freeEntriesHash === "string" &&
        computed.freeEntriesHash !== published.freeEntriesHash
    ) {
        diffs.push("free-entry list differs from the one drawn");
    }
    if (
        Array.isArray(published.appliedBlocklist) &&
        JSON.stringify(computed.appliedBlocklist ?? []) !==
            JSON.stringify(published.appliedBlocklist)
    ) {
        diffs.push(
            `appliedBlocklist differs (computed ${(computed.appliedBlocklist ?? []).length} vs published ${published.appliedBlocklist.length})`,
        );
    }
    if (
        Array.isArray(published.appliedIneligible) &&
        JSON.stringify(computed.appliedIneligible ?? []) !==
            JSON.stringify(published.appliedIneligible)
    ) {
        diffs.push(
            `appliedIneligible differs (computed ${(computed.appliedIneligible ?? []).length} vs published ${published.appliedIneligible.length})`,
        );
    }
    return { matches: diffs.length === 0, diffs };
}

/** UTC draw cutoff for day N: `windowStart + N days` at 00:00:00.000Z. */
export function dayCutoffIso(day, windowStartIso = GENUARY_START_ISO) {
    if (!Number.isInteger(day) || day < 1 || day > GENUARY_DAYS) {
        throw new RangeError(`Genuary day must be an integer between 1 and ${GENUARY_DAYS}`);
    }
    const startMs = Date.parse(normalizeWindowStartIso(windowStartIso));
    return new Date(startMs + day * MS_PER_DAY).toISOString();
}

/**
 * Returns the event day (1..31) for a generator's sealing timestamp inside
 * `[windowStart, windowStart + 31 days)`, or null outside that window.
 */
export function genuaryEntryDayCore(sealedAtIso, windowStartIso = GENUARY_START_ISO) {
    if (typeof sealedAtIso !== "string" || !sealedAtIso) return null;
    const ms = Date.parse(sealedAtIso);
    if (!Number.isFinite(ms)) return null;
    const startMs = Date.parse(normalizeWindowStartIso(windowStartIso));
    const endMs = startMs + GENUARY_DAYS * MS_PER_DAY;
    if (ms < startMs || ms >= endMs) return null;
    return Math.floor((ms - startMs) / MS_PER_DAY) + 1;
}

/**
 * Same tag normalization as `cleanTags` in `provider/metadata.ts`:
 * trim, truncate to 32 Unicode code points, deduplicate case-insensitively,
 * and cap at 10 per generator.
 */
export function cleanTagsCore(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (const item of raw) {
        if (typeof item !== "string") continue;
        const trimmed = [...item.trim()].slice(0, MAX_TAG_CODEPOINTS).join("");
        if (!trimmed) continue;
        const key = trimmed.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(trimmed);
        if (out.length >= MAX_TAGS) break;
    }
    return out;
}

/** True when a single tag is one of the event tags (case-insensitive). */
export function isGenuaryEntryTagCore(tag) {
    return typeof tag === "string" && GENUARY_ENTRY_TAGS.includes(tag.trim().toLowerCase());
}

/** True when normalized TZIP-21 tags include `genuary27` or `genuary2027`. */
export function hasGenuaryTagCore(rawTags) {
    return cleanTagsCore(rawTags).some(isGenuaryEntryTagCore);
}

/** SHA-256 hex digest of `${seed}:${day}` (UTF-8) and BigInt modulo index. */
export function computeDigestAndIndex(seed, day, count) {
    if (typeof seed !== "string" || !seed) {
        throw new TypeError("seed must be a non-empty string");
    }
    if (!Number.isInteger(day) || day < 1 || day > GENUARY_DAYS) {
        throw new RangeError(`day must be an integer between 1 and ${GENUARY_DAYS}`);
    }
    const digest = createHash("sha256").update(`${seed}:${day}`, "utf8").digest("hex");
    if (!Number.isInteger(count) || count <= 0) {
        return { digest, index: null };
    }
    const index = Number(BigInt(`0x${digest}`) % BigInt(count));
    return { digest, index };
}

/**
 * Builds deduplicated entrants and generator exclusions for day N from published
 * chain entries and that day's free entries.
 */
export function buildDayEntrants({
    day,
    publishedEntries = [],
    freeEntries = [],
    blockedAddresses = new Set(),
    windowStartIso = GENUARY_START_ISO,
}) {
    const blocked = blockedAddresses instanceof Set ? blockedAddresses : new Set(blockedAddresses);
    const entrantMap = new Map();
    const exclusions = [];
    const matchingEntries = [];

    for (const entry of publishedEntries) {
        if (!entry || typeof entry.address !== "string") continue;
        const entryDay = genuaryEntryDayCore(entry.sealedAt, windowStartIso);
        if (entryDay !== day) continue;

        if (blocked.has(entry.address)) {
            exclusions.push({
                kind: "generator",
                address: entry.address,
                reason: "Blocklisted",
            });
            continue;
        }

        if (!hasGenuaryTagCore(entry.tagsAtCutoff)) continue;

        const creators = Array.isArray(entry.creators)
            ? [...new Set(entry.creators.filter((c) => typeof c === "string" && c.length > 0))]
            : [];
        if (creators.length === 0) continue;

        matchingEntries.push({
            address: entry.address,
            name: typeof entry.name === "string" ? entry.name : undefined,
            sealedAt: entry.sealedAt,
            tags: cleanTagsCore(entry.tagsAtCutoff),
            creators,
        });

        for (const wallet of creators) {
            const existing = entrantMap.get(wallet);
            if (existing) {
                if (!existing.generators.includes(entry.address)) {
                    existing.generators.push(entry.address);
                }
            } else {
                entrantMap.set(wallet, {
                    address: wallet,
                    source: "Published",
                    generators: [entry.address],
                });
            }
        }
    }

    for (const fe of freeEntries) {
        const wallet = typeof fe === "string" ? fe.trim() : fe?.address?.trim();
        if (!wallet || !isTezosWalletAddress(wallet)) continue;
        const existing = entrantMap.get(wallet);
        if (existing) {
            // Wallet already entered via a published generator; keep single entry.
            continue;
        }
        entrantMap.set(wallet, {
            address: wallet,
            source: "Free entry",
            generators: [],
        });
    }

    const entrants = [...entrantMap.values()].sort((a, b) =>
        compareAddresses(a.address, b.address),
    );
    return { entrants, exclusions, matchingEntries };
}

function isForfeitActiveAtClose(forfeit, closedAtMs) {
    if (!forfeit) return false;
    if (!Number.isFinite(closedAtMs)) return true;
    const forfeitedMs =
        typeof forfeit.forfeitedAt === "string" && forfeit.forfeitedAt
            ? Date.parse(forfeit.forfeitedAt)
            : Number.NaN;
    if (!Number.isFinite(forfeitedMs)) return true;
    return forfeitedMs < closedAtMs;
}

/**
 * Counts prior daily draw wins per wallet and computes rolled-in tez from
 * empty preceding days and any forfeited prizes routed to `upToDay`.
 * When `closedAt` is provided, a forfeit removes the prior win from the 2-win
 * cap (and rolls in) only when `forfeitedAt` is earlier than `closedAt`.
 */
export function summarizePriorResults(
    priorResults = [],
    upToDay,
    forfeits = [],
    closedAt = null,
) {
    const winsByWallet = new Map();
    const byDay = new Map();
    const forfeitByDay = new Map();
    const closedAtMs =
        typeof closedAt === "string" && closedAt ? Date.parse(closedAt) : Number.NaN;

    for (const f of forfeits ?? []) {
        if (f && typeof f.day === "number") forfeitByDay.set(f.day, f);
    }

    for (const r of priorResults) {
        if (!r || typeof r.day !== "number" || r.day >= upToDay) continue;
        byDay.set(r.day, r);
        if (r.forfeit && !forfeitByDay.has(r.day)) {
            forfeitByDay.set(r.day, { day: r.day, ...r.forfeit });
        }
        const forfeitRecord = r.forfeit ?? forfeitByDay.get(r.day) ?? null;
        const forfeited = isForfeitActiveAtClose(forfeitRecord, closedAtMs);
        if (typeof r.winner === "string" && r.winner && !forfeited) {
            winsByWallet.set(r.winner, (winsByWallet.get(r.winner) ?? 0) + 1);
        }
    }

    let rolloverInTez = 0;
    const prev = byDay.get(upToDay - 1);
    if (prev?.rolledTo && prev.rolledTo.kind === "day" && prev.rolledTo.day === upToDay) {
        rolloverInTez +=
            typeof prev.rolledTo.amountTez === "number"
                ? prev.rolledTo.amountTez
                : GENUARY_DAILY_PRIZE_TEZ;
    }

    for (const f of forfeitByDay.values()) {
        if (
            isForfeitActiveAtClose(f, closedAtMs) &&
            f.destination?.kind === "day" &&
            f.destination.day === upToDay &&
            typeof f.amountTez === "number" &&
            f.amountTez > 0
        ) {
            rolloverInTez += f.amountTez;
        }
    }

    return { winsByWallet, rolloverInTez };
}

/**
 * Computes the complete deterministic draw result for day N.
 */
export function computeDayDraw({
    day,
    seedBlock,
    factories = [],
    publishedEntries = [],
    freeEntries = [],
    blockedAddresses = new Set(),
    ineligibleAddresses = new Set(),
    priorResults = [],
    forfeits = [],
    closedAt = null,
    windowStartIso = GENUARY_START_ISO,
}) {
    if (!Number.isInteger(day) || day < 1 || day > GENUARY_DAYS) {
        throw new RangeError(`day must be an integer between 1 and ${GENUARY_DAYS}`);
    }
    if (!seedBlock || typeof seedBlock.hash !== "string" || !seedBlock.hash) {
        throw new TypeError("seedBlock with a valid hash is required");
    }

    const blocked = blockedAddresses instanceof Set ? blockedAddresses : new Set(blockedAddresses);
    const ineligible =
        ineligibleAddresses instanceof Set ? ineligibleAddresses : new Set(ineligibleAddresses);
    const appliedBlocklist = [...blocked].sort(compareAddresses);
    const appliedIneligible = [...ineligible].sort(compareAddresses);
    const freeEntriesHash = computeFreeEntriesHash(freeEntries);
    const cutoff = dayCutoffIso(day, windowStartIso);
    const { entrants, exclusions, matchingEntries } = buildDayEntrants({
        day,
        publishedEntries,
        freeEntries,
        blockedAddresses: blocked,
        windowStartIso,
    });
    const { winsByWallet, rolloverInTez } = summarizePriorResults(
        priorResults,
        day,
        forfeits,
        closedAt,
    );

    const eligible = [];
    const allExclusions = [...exclusions];

    for (const entrant of entrants) {
        if (ineligible.has(entrant.address)) {
            allExclusions.push({
                kind: "wallet",
                address: entrant.address,
                reason: "Ineligible",
            });
            continue;
        }
        const priorWins = winsByWallet.get(entrant.address) ?? 0;
        if (priorWins >= GENUARY_MAX_WINS) {
            allExclusions.push({
                kind: "wallet",
                address: entrant.address,
                reason: "max-wins",
            });
            continue;
        }
        eligible.push(entrant.address);
    }

    eligible.sort(compareAddresses);

    const { digest, index } = computeDigestAndIndex(seedBlock.hash, day, eligible.length);
    const potTez = GENUARY_DAILY_PRIZE_TEZ + rolloverInTez;

    if (eligible.length === 0 || index === null) {
        const rolledTo =
            day < GENUARY_DAYS
                ? { kind: "day", day: day + 1, amountTez: potTez }
                : { kind: "grand", amountTez: potTez };
        return {
            day,
            cutoff,
            closedAt,
            factories: [...new Set(factories)],
            seedBlock: {
                level: seedBlock.level,
                hash: seedBlock.hash,
                timestamp: seedBlock.timestamp,
            },
            matchingEntries,
            entrants,
            exclusions: allExclusions,
            eligible,
            digest,
            index: null,
            winner: null,
            winnerSource: null,
            winnerGenerator: null,
            prizeTez: 0,
            rolloverInTez,
            rolledTo,
            freeEntriesHash,
            appliedBlocklist,
            appliedIneligible,
        };
    }

    const winner = eligible[index];
    const winnerEntrant = entrants.find((e) => e.address === winner);
    return {
        day,
        cutoff,
        closedAt,
        factories: [...new Set(factories)],
        seedBlock: {
            level: seedBlock.level,
            hash: seedBlock.hash,
            timestamp: seedBlock.timestamp,
        },
        matchingEntries,
        entrants,
        exclusions: allExclusions,
        eligible,
        digest,
        index,
        winner,
        winnerSource: winnerEntrant?.source ?? "Published",
        winnerGenerator: winnerEntrant?.generators?.[0] ?? null,
        prizeTez: potTez,
        rolloverInTez,
        rolledTo: null,
        freeEntriesHash,
        appliedBlocklist,
        appliedIneligible,
    };
}

/**
 * Computes jury tally points with conflict scaling:
 * - 1st = 3 pts, 2nd = 2 pts, 3rd = 1 pt.
 * - A conflicted juror's points for an entry are excluded, and that entry's
 *   score is scaled by (totalVotingJurors / nonConflictedJurors).
 * - Ties break by more non-conflicted first-place votes; remaining ties at the
 *   top set `tied: true`.
 */
export function computeJuryTally({ ballots = [], entries = [], ineligibleAddresses = new Set() }) {
    const ineligible =
        ineligibleAddresses instanceof Set ? ineligibleAddresses : new Set(ineligibleAddresses);
    const eligibleEntries = entries.filter(
        (e) => !(Array.isArray(e.creators) && e.creators.some((c) => ineligible.has(c))),
    );
    const ineligibleEntryAddrs = new Set(
        entries
            .filter((e) => Array.isArray(e.creators) && e.creators.some((c) => ineligible.has(c)))
            .map((e) => e.address),
    );
    const validBallots = Array.isArray(ballots) ? ballots : [];
    const totalJurors = validBallots.length;
    const entryIds = new Set(eligibleEntries.map((e) => e.address));
    for (const b of validBallots) {
        for (const addr of b.ranking ?? []) {
            if (!ineligibleEntryAddrs.has(addr)) entryIds.add(addr);
        }
        for (const addr of b.conflicts ?? []) {
            if (!ineligibleEntryAddrs.has(addr)) entryIds.add(addr);
        }
    }

    const entryMeta = new Map(eligibleEntries.map((e) => [e.address, e]));
    const rows = [];

    for (const address of entryIds) {
        let rawPoints = 0;
        let firstPlaceVotes = 0;
        let conflictCount = 0;

        for (const b of validBallots) {
            const conflicts = new Set(b.conflicts ?? []);
            if (conflicts.has(address)) {
                conflictCount++;
                continue;
            }
            const ranking = Array.isArray(b.ranking) ? b.ranking : [];
            const pos = ranking.indexOf(address);
            if (pos === 0) {
                rawPoints += 3;
                firstPlaceVotes += 1;
            } else if (pos === 1) {
                rawPoints += 2;
            } else if (pos === 2) {
                rawPoints += 1;
            }
        }

        const nonConflicted = totalJurors - conflictCount;
        const scaledPoints =
            totalJurors > 0 && nonConflicted > 0
                ? Math.round(rawPoints * (totalJurors / nonConflicted) * 1_000_000) / 1_000_000
                : 0;
        const meta = entryMeta.get(address);

        rows.push({
            address,
            name: meta?.name ?? address,
            creators: meta?.creators ?? [],
            rawPoints,
            scaledPoints,
            firstPlaceVotes,
            conflictCount,
            nonConflictedJurors: nonConflicted,
        });
    }

    rows.sort((a, b) => {
        if (b.scaledPoints !== a.scaledPoints) return b.scaledPoints - a.scaledPoints;
        if (b.firstPlaceVotes !== a.firstPlaceVotes) return b.firstPlaceVotes - a.firstPlaceVotes;
        return compareAddresses(a.address, b.address);
    });

    const top = rows[0];
    const tiedTop =
        top && top.scaledPoints > 0
            ? rows.filter(
                  (r) =>
                      r.scaledPoints === top.scaledPoints &&
                      r.firstPlaceVotes === top.firstPlaceVotes,
              )
            : [];

    return {
        totalJurors,
        rows,
        tied: tiedTop.length > 1,
        tiedEntries: tiedTop.length > 1 ? tiedTop.map((r) => r.address) : [],
    };
}

/**
 * Splits a mutez amount equally across recipients, giving any leftover mutez
 * to the first confirmed creator (`recipients[0]`).
 */
export function splitMutezEqually(totalMutez, recipients) {
    if (!Number.isInteger(totalMutez) || totalMutez < 0) {
        throw new RangeError("totalMutez must be a non-negative integer");
    }
    const clean = recipients.filter((r) => typeof r === "string" && r.length > 0);
    if (clean.length === 0) return [];
    const base = Math.floor(totalMutez / clean.length);
    const remainder = totalMutez - base * clean.length;
    return clean.map((recipient, i) => ({
        recipient,
        amountMutez: i === 0 ? base + remainder : base,
    }));
}

/**
 * Computes total tez rolled into the grand prize from Day 31's empty-day
 * rollover plus any forfeited prizes routed to the grand prize.
 */
export function computeGrandRolloverTez(resultsByDay = {}, forfeits = []) {
    let extra = 0;
    const day31 = resultsByDay[31] ?? resultsByDay["31"];
    if (day31?.rolledTo?.kind === "grand" && typeof day31.rolledTo.amountTez === "number") {
        extra += day31.rolledTo.amountTez;
    }
    const seen = new Set();
    for (const f of forfeits ?? []) {
        if (!f || typeof f.day !== "number" || seen.has(f.day)) continue;
        seen.add(f.day);
        if (f.destination?.kind === "grand" && typeof f.amountTez === "number") {
            extra += f.amountTez;
        }
    }
    for (const [k, r] of Object.entries(resultsByDay ?? {})) {
        const day = Number(k);
        if (!r?.forfeit || seen.has(day)) continue;
        seen.add(day);
        if (r.forfeit.destination?.kind === "grand" && typeof r.forfeit.amountTez === "number") {
            extra += r.forfeit.amountTez;
        }
    }
    return extra;
}

/**
 * Builds the batch payout transfer table for a weekly award (daily draw winners
 * in that week plus the weekly pick) or the grand prize (plus any Day 31 rollover
 * and grand-destined forfeits). When the jury declines to award a grand prize,
 * any kept rollover carries into `carryoverInTez` on the next payout batch.
 */
export function computeAwardPayoutTransfers({
    award,
    startDay,
    endDay,
    prizeTez,
    resultsByDay = {},
    pick = null,
    creatorsByGenerator = {},
    forfeits = [],
    carryoverInTez = 0,
}) {
    const transfers = [];
    const forfeitedDays = new Set();
    for (const f of forfeits ?? []) {
        if (f && typeof f.day === "number") forfeitedDays.add(f.day);
    }

    if (award !== "grand") {
        for (let day = startDay; day <= endDay; day++) {
            const res = resultsByDay[day] ?? resultsByDay[String(day)];
            if (!res || !res.winner || !res.prizeTez) continue;
            if (res.forfeit || forfeitedDays.has(day)) continue;
            const amountMutez = Math.round(res.prizeTez * MUTEZ_PER_TEZ);
            transfers.push({
                recipient: res.winner,
                amountMutez,
                amountTez: res.prizeTez,
                reason: `Day ${day} daily draw`,
                kind: "daily",
                day,
            });
        }
    }

    if (pick && !pick.declined) {
        let totalAwardTez = prizeTez;
        if (award === "grand") {
            totalAwardTez += computeGrandRolloverTez(resultsByDay, forfeits);
        } else if (typeof carryoverInTez === "number" && carryoverInTez > 0) {
            totalAwardTez += carryoverInTez;
        }
        const totalMutez = Math.round(totalAwardTez * MUTEZ_PER_TEZ);
        const baseLabel =
            award === "grand" ? "Grand prize" : `Week ${award.replace("week-", "")} pick`;
        const label =
            award !== "grand" && carryoverInTez > 0
                ? `${baseLabel} (includes ${carryoverInTez} tez Day 31 rollover)`
                : baseLabel;

        if (Array.isArray(pick.splitWinners) && pick.splitWinners.length > 1) {
            const perWinner = splitMutezEqually(
                totalMutez,
                pick.splitWinners.map((w) => w.generator),
            );
            for (let i = 0; i < pick.splitWinners.length; i++) {
                const sw = pick.splitWinners[i];
                const shareMutez = perWinner[i].amountMutez;
                const creators =
                    creatorsByGenerator[sw.generator]?.length > 0
                        ? creatorsByGenerator[sw.generator]
                        : [sw.wallet];
                for (const part of splitMutezEqually(shareMutez, creators)) {
                    transfers.push({
                        recipient: part.recipient,
                        amountMutez: part.amountMutez,
                        amountTez: part.amountMutez / MUTEZ_PER_TEZ,
                        reason: `${label} (split)`,
                        kind: award === "grand" ? "grand" : "weekly",
                        generator: sw.generator,
                    });
                }
            }
        } else {
            const creators =
                creatorsByGenerator[pick.generator]?.length > 0
                    ? creatorsByGenerator[pick.generator]
                    : [pick.wallet];
            for (const part of splitMutezEqually(totalMutez, creators)) {
                transfers.push({
                    recipient: part.recipient,
                    amountMutez: part.amountMutez,
                    amountTez: part.amountMutez / MUTEZ_PER_TEZ,
                    reason: label,
                    kind: award === "grand" ? "grand" : "weekly",
                    generator: pick.generator,
                });
            }
        }
    }

    return transfers;
}
