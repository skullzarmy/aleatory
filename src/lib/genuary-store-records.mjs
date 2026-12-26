/**
 * Shared Genuary 2027 store layout and record parsing for the site and the
 * admin console. Both apps read and write the same Upstash keys, so they share
 * one key layout and one reading of every record on them.
 *
 * Pure and zero-dependency apart from the draw core. A byte-identical copy
 * lives at `admin/src/lib/genuary-store-records.mjs`; CI diffs the two.
 */
import { isTezosWalletAddress } from "./genuary-draw-core.mjs";

export const GENUARY_AWARD_IDS = Object.freeze(["week-1", "week-2", "week-3", "week-4", "grand"]);
export const GENUARY_PAYOUT_KEYS = Object.freeze([...GENUARY_AWARD_IDS, "cup"]);
const AWARD_SET = new Set(GENUARY_AWARD_IDS);
const PAYOUT_SET = new Set(GENUARY_PAYOUT_KEYS);
const PAYOUT_STATUSES = new Set([
    "awaiting-signature",
    "confirming",
    "paid",
    "needs-review",
    "cancelled",
]);

function isRecord(v) {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

function sanitizeScopePart(raw, fallback) {
    const clean = String(raw ?? "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "");
    return clean || fallback;
}

/**
 * The network and deploy context that scope every key, so mainnet, shadownet
 * and each deploy preview keep their own data in one Upstash database.
 */
export function genuaryStoreScope({ network, deployContext, reviewId } = {}) {
    const net = sanitizeScopePart(network, "shadownet");
    const rawCtx = String(deployContext ?? "")
        .trim()
        .toLowerCase();
    const review = String(reviewId ?? "").trim();
    let context;
    if (rawCtx === "deploy-preview" && review) {
        context = sanitizeScopePart(`deploy-preview-${review}`, "deploy-preview");
    } else if (rawCtx) {
        context = sanitizeScopePart(rawCtx, "local");
    } else {
        context = "local";
    }
    return { network: net, context };
}

export function genuaryStorePrefixFor(scope) {
    return `genuary27:${scope.network}:${scope.context}:`;
}

const KEY_SUFFIXES = Object.freeze({
    freeEntries: "free-entries",
    results: "results",
    forfeits: "forfeits",
    legacyBallots: "ballots",
    ballotsPrefix: "ballots:",
    saves: "saves",
    picks: "picks",
    payouts: "payouts",
    blocklist: "blocklist",
    ineligible: "ineligible",
    jurors: "jurors",
    audit: "audit",
    cupIneligible: "cup-ineligible",
    cupLinks: "cup-links",
    cupDisqualified: "cup-disqualified",
    cupExcluded: "cup-excluded",
    cupResult: "cup-result",
});

/** Every store key, read through `getPrefix` on each access so the scope follows the environment. */
export function createGenuaryStoreKeys(getPrefix) {
    const keys = {};
    for (const [name, suffix] of Object.entries(KEY_SUFFIXES)) {
        Object.defineProperty(keys, name, {
            enumerable: true,
            get: () => `${getPrefix()}${suffix}`,
        });
    }
    return Object.freeze(keys);
}

export function parseDayFreeEntries(v) {
    if (!isRecord(v)) return { entries: [] };
    const list = Array.isArray(v.entries)
        ? v.entries.filter(
              (e) =>
                  isRecord(e) &&
                  typeof e.address === "string" &&
                  isTezosWalletAddress(e.address) &&
                  typeof e.workUrl === "string" &&
                  typeof e.receivedAt === "string",
          )
        : [];
    const closedAt = typeof v.closedAt === "string" && v.closedAt ? v.closedAt : undefined;
    return closedAt ? { entries: list, closedAt } : { entries: list };
}

function isValidRolledTo(v) {
    if (!isRecord(v) || typeof v.amountTez !== "number" || !Number.isFinite(v.amountTez)) {
        return false;
    }
    if (v.amountTez < 0) return false;
    if (v.kind === "grand") return true;
    return (
        v.kind === "day" &&
        typeof v.day === "number" &&
        Number.isInteger(v.day) &&
        v.day >= 1 &&
        v.day <= 31
    );
}

/** A draw result requires `day` and `winner` (or `rolledTo` for a rollover). */
export function parseDrawResult(v) {
    if (
        !isRecord(v) ||
        typeof v.day !== "number" ||
        !Number.isInteger(v.day) ||
        v.day < 1 ||
        v.day > 31
    ) {
        return null;
    }
    const hasWinner = typeof v.winner === "string" && isTezosWalletAddress(v.winner);
    const isRollover = v.winner === null && isValidRolledTo(v.rolledTo);
    if (!hasWinner && !isRollover) {
        return null;
    }
    const { seedBlock: _seedBlock, digest: _digest, index: _index, ...rest } = v;
    return rest;
}

export function parseBallot(b) {
    if (
        !isRecord(b) ||
        !Array.isArray(b.ranking) ||
        !Array.isArray(b.conflicts) ||
        typeof b.signature !== "string" ||
        typeof b.signedAt !== "string"
    ) {
        return null;
    }
    return {
        ranking: b.ranking.filter((x) => typeof x === "string").slice(0, 3),
        conflicts: b.conflicts.filter((x) => typeof x === "string"),
        signature: b.signature,
        publicKey: typeof b.publicKey === "string" ? b.publicKey : undefined,
        ballotJson: typeof b.ballotJson === "string" ? b.ballotJson : undefined,
        signedMessage: typeof b.signedMessage === "string" ? b.signedMessage : undefined,
        signedAt: b.signedAt,
    };
}

/** What one juror saved for the grand prize ballot. */
export function parseSaves(v) {
    if (!isRecord(v) || !Array.isArray(v.generators)) return [];
    return [...new Set(v.generators.filter((g) => typeof g === "string" && g))];
}

export function parseForfeit(day, v) {
    if (
        !isRecord(v) ||
        typeof v.originalWinner !== "string" ||
        typeof v.amountTez !== "number" ||
        typeof v.reason !== "string" ||
        typeof v.forfeitedAt !== "string" ||
        !isRecord(v.destination)
    ) {
        return null;
    }
    const category = v.category === "ineligible" ? "ineligible" : "unclaimed";
    const destination =
        v.destination.kind === "day" && typeof v.destination.day === "number"
            ? { kind: "day", day: v.destination.day }
            : { kind: "grand" };
    return {
        day,
        originalWinner: v.originalWinner,
        amountTez: v.amountTez,
        category,
        reason: v.reason,
        forfeitedAt: v.forfeitedAt,
        destination,
    };
}

export function isGenuaryAwardId(v) {
    return typeof v === "string" && AWARD_SET.has(v);
}

export function isGenuaryPayoutKey(v) {
    return typeof v === "string" && PAYOUT_SET.has(v);
}

export function parsePick(p) {
    if (!isRecord(p) || typeof p.announcement !== "string" || typeof p.publishedAt !== "string") {
        return null;
    }
    const declined = p.declined === true;
    if (!declined && (typeof p.generator !== "string" || typeof p.wallet !== "string")) {
        return null;
    }
    return {
        generator: typeof p.generator === "string" ? p.generator : "",
        wallet: typeof p.wallet === "string" ? p.wallet : "",
        ...(Array.isArray(p.creators)
            ? { creators: p.creators.filter((c) => typeof c === "string") }
            : {}),
        announcement: p.announcement,
        publishedAt: p.publishedAt,
        ...(declined ? { declined: true } : {}),
        ...(Array.isArray(p.splitWinners)
            ? {
                  splitWinners: p.splitWinners.filter(
                      (w) =>
                          isRecord(w) &&
                          typeof w.generator === "string" &&
                          typeof w.wallet === "string",
                  ),
              }
            : {}),
    };
}

export function parsePayout(p) {
    if (!isRecord(p) || !Array.isArray(p.transfers)) return null;
    const status = PAYOUT_STATUSES.has(p.status) ? p.status : "paid";
    return { ...p, status };
}
