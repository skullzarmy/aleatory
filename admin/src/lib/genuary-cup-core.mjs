/**
 * Pure, dependency-free Collector's Cup counting core shared by the public site
 * (`src/`), the standalone verification script (`scripts/genuary-cup.mjs`), and
 * the admin console (`admin/`).
 *
 * Uses only `node:crypto` so `node scripts/genuary-cup.mjs` runs on Node 20+
 * with no `npm install`.
 */
import { createHash } from "node:crypto";
import {
    compareAddresses,
    eventWindowEndIso,
    GENUARY_START_ISO,
    normalizeWindowStartIso,
} from "./genuary-draw-core.mjs";

export const CUP_PRIZE_TEZ = 400;
export const CUP_PRIZE_MUTEZ = 400_000_000;
export const CUP_ANNOUNCE_DATE_ISO = "2027-02-08T00:00:00.000Z";

export const CUP_EXCLUSION_CODES = [
    "own-generator",
    "self",
    "linked-wallet",
    "sold-back",
    "blocklisted",
    "ineligible",
    "disqualified",
    "excluded",
    "contract-sender",
];

/** Returns canonical alphabetical pair key `"addrA|addrB"` for two wallets. */
export function canonicalWalletPairKey(a, b) {
    const left = String(a ?? "").trim();
    const right = String(b ?? "").trim();
    return compareAddresses(left, right) <= 0 ? `${left}|${right}` : `${right}|${left}`;
}

/**
 * Canonical key for a transaction exclusion. When `contentIndex` is a non-negative
 * integer, scopes to that exact batch content; otherwise matches the whole op hash.
 */
export function cupTransactionKey(opHash, contentIndex = null) {
    const clean = String(opHash ?? "").trim();
    if (Number.isInteger(contentIndex) && contentIndex >= 0) {
        return `${clean}:${contentIndex}`;
    }
    return clean;
}

function toBigIntMutez(value) {
    if (typeof value === "bigint") return value >= 0n ? value : 0n;
    if (typeof value === "number" && Number.isFinite(value)) {
        return BigInt(Math.max(0, Math.trunc(value)));
    }
    if (typeof value === "string" && /^\d+$/.test(value.trim())) {
        return BigInt(value.trim());
    }
    return 0n;
}

/**
 * Returns true if a dated entry (with `periods` or top-level `addedAt`/`removedAt`)
 * was active during any part of `[windowStartMs, windowEndMs)`.
 */
export function isEntryActiveDuringWindow(entry, windowStartMs, windowEndMs) {
    if (!entry || typeof entry !== "object") return false;
    const periods =
        Array.isArray(entry.periods) && entry.periods.length > 0
            ? entry.periods
            : [
                  {
                      addedAt: entry.addedAt ?? null,
                      removedAt: entry.removedAt ?? null,
                  },
              ];

    for (const p of periods) {
        const addedMs = typeof p.addedAt === "string" ? Date.parse(p.addedAt) : Number.NEGATIVE_INFINITY;
        const removedMs =
            typeof p.removedAt === "string" ? Date.parse(p.removedAt) : Number.POSITIVE_INFINITY;
        const start = Number.isFinite(addedMs) ? addedMs : Number.NEGATIVE_INFINITY;
        const end = Number.isFinite(removedMs) ? removedMs : Number.POSITIVE_INFINITY;
        if (start < windowEndMs && end > windowStartMs) {
            return true;
        }
    }
    return false;
}

/**
 * Returns true when a console entry (disqualification, exclusion, or link)
 * is currently active (not removed/reinstated/restored/unlinked).
 */
function isCurrentlyActive(entry) {
    if (!entry || typeof entry !== "object") return false;
    return !entry.removedAt;
}

function canonicalSortString(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Canonical JSON representation of the console inputs that influence a Cup count,
 * hashed with SHA-256 so the CLI script can confirm it used the exact same inputs.
 */
export function canonicalCupInputsPayload(consoleInputs = {}) {
    const blocklist = [...(consoleInputs.blocklist ?? [])]
        .filter((e) => e && typeof e.address === "string")
        .map((e) => ({
            address: e.address,
            reason: e.reason ?? "",
            addedAt: e.addedAt ?? null,
            removedAt: e.removedAt ?? null,
            source: e.source ?? "console",
        }))
        .sort((a, b) => canonicalSortString(a.address, b.address));

    const genuaryIneligible = [...(consoleInputs.genuaryIneligible ?? [])]
        .filter((e) => e && typeof e.address === "string")
        .map((e) => ({
            address: e.address,
            reason: e.reason ?? "",
            source: e.source ?? "console",
            addedAt: e.addedAt ?? null,
            removedAt: e.removedAt ?? null,
            periods: Array.isArray(e.periods)
                ? e.periods.map((p) => ({
                      addedAt: p.addedAt ?? null,
                      removedAt: p.removedAt ?? null,
                  }))
                : null,
        }))
        .sort(
            (a, b) =>
                canonicalSortString(a.address, b.address) ||
                canonicalSortString(a.source, b.source),
        );

    const cupIneligible = [...(consoleInputs.cupIneligible ?? [])]
        .filter((e) => e && typeof e.address === "string")
        .map((e) => ({
            address: e.address,
            reason: e.reason ?? "",
            addedAt: e.addedAt ?? null,
            removedAt: e.removedAt ?? null,
            periods: Array.isArray(e.periods)
                ? e.periods.map((p) => ({
                      addedAt: p.addedAt ?? null,
                      removedAt: p.removedAt ?? null,
                  }))
                : null,
        }))
        .sort((a, b) => canonicalSortString(a.address, b.address));

    const links = [...(consoleInputs.links ?? [])]
        .filter((e) => e && typeof e.walletA === "string" && typeof e.walletB === "string")
        .map((e) => {
            const pairKey = canonicalWalletPairKey(e.walletA, e.walletB);
            const [walletA, walletB] = pairKey.split("|");
            return {
                walletA,
                walletB,
                reason: e.reason ?? "",
                addedAt: e.addedAt ?? null,
                removedAt: e.removedAt ?? null,
            };
        })
        .sort((a, b) =>
            canonicalSortString(`${a.walletA}|${a.walletB}`, `${b.walletA}|${b.walletB}`),
        );

    const disqualified = [...(consoleInputs.disqualified ?? [])]
        .filter((e) => e && typeof e.address === "string")
        .map((e) => ({
            address: e.address,
            reason: e.reason ?? "",
            addedAt: e.addedAt ?? null,
            removedAt: e.removedAt ?? null,
        }))
        .sort((a, b) => canonicalSortString(a.address, b.address));

    const excluded = [...(consoleInputs.excluded ?? [])]
        .filter((e) => e && typeof e.opHash === "string")
        .map((e) => ({
            key: cupTransactionKey(e.opHash, e.contentIndex ?? null),
            opHash: e.opHash,
            contentIndex: Number.isInteger(e.contentIndex) ? e.contentIndex : null,
            reason: e.reason ?? "",
            addedAt: e.addedAt ?? null,
            removedAt: e.removedAt ?? null,
        }))
        .sort((a, b) => canonicalSortString(a.key, b.key));

    return {
        blocklist,
        genuaryIneligible,
        cupIneligible,
        links,
        disqualified,
        excluded,
    };
}

export function computeCupInputsHash(consoleInputs = {}) {
    const canonical = JSON.stringify(canonicalCupInputsPayload(consoleInputs));
    return createHash("sha256").update(canonical, "utf8").digest("hex");
}

function txOrderCompare(a, b) {
    const ta = Date.parse(a.timestamp);
    const tb = Date.parse(b.timestamp);
    if (ta !== tb) return ta - tb;
    if (a.level !== b.level) return a.level - b.level;
    if (a.opId !== b.opId) return a.opId - b.opId;
    const ca = Number.isInteger(a.contentIndex) ? a.contentIndex : 0;
    const cb = Number.isInteger(b.contentIndex) ? b.contentIndex : 0;
    return ca - cb;
}

/**
 * Pure Collector's Cup computation.
 *
 * Takes chain rows (Genuary generators with cutoff creators + window admins,
 * mint/buy/accepted-offer transactions, and pairwise plain tez transfers inside
 * the window) plus console exclusion inputs, and returns deterministic standings,
 * counted transactions, and excluded transactions with reason codes and evidence.
 */
export function computeCollectorsCup({
    windowStartIso = GENUARY_START_ISO,
    stateLevel = null,
    generators = [],
    transactions = [],
    chainTransfers = [],
    consoleInputs = {},
}) {
    const normStartIso = normalizeWindowStartIso(windowStartIso);
    const normEndIso = eventWindowEndIso(normStartIso);
    const windowStartMs = Date.parse(normStartIso);
    const windowEndMs = Date.parse(normEndIso);

    const inputsHash = computeCupInputsHash(consoleInputs);

    // 1. Index Genuary generators: cutoff creators + any wallet that held admin during the window.
    const generatorMap = new Map();
    for (const g of generators) {
        if (!g || typeof g.address !== "string") continue;
        const ownWallets = new Set();
        for (const c of g.creators ?? []) {
            if (typeof c === "string" && c.trim()) ownWallets.add(c.trim());
        }
        for (const a of g.windowAdmins ?? []) {
            if (typeof a === "string" && a.trim()) ownWallets.add(a.trim());
        }
        generatorMap.set(g.address, {
            address: g.address,
            name: typeof g.name === "string" ? g.name : g.address,
            ownWallets,
            blocklisted: Boolean(g.blocklisted),
        });
    }

    // Effective blocklist: generator.blocklisted flag OR active console/code blocklist entries.
    const blockedGenerators = new Map();
    for (const entry of consoleInputs.blocklist ?? []) {
        if (!entry || typeof entry.address !== "string") continue;
        if (!entry.removedAt) {
            blockedGenerators.set(entry.address, entry.reason || "Aleatory blocklist");
        }
    }
    for (const [addr, info] of generatorMap.entries()) {
        if (info.blocklisted && !blockedGenerators.has(addr)) {
            blockedGenerators.set(addr, "Aleatory blocklist");
        }
    }

    // 2. Effective ineligible wallets (during any part of the window):
    //    Genuary ineligible list (console + jurors with dated periods) + Cup's own ineligible list.
    const ineligibleMap = new Map();
    for (const entry of consoleInputs.genuaryIneligible ?? []) {
        if (!entry || typeof entry.address !== "string") continue;
        if (isEntryActiveDuringWindow(entry, windowStartMs, windowEndMs)) {
            ineligibleMap.set(entry.address, {
                source: entry.source === "juror" ? "juror" : "genuary",
                reason: entry.reason || (entry.source === "juror" ? "Genuary jury member" : "Genuary ineligible list"),
            });
        }
    }
    for (const entry of consoleInputs.cupIneligible ?? []) {
        if (!entry || typeof entry.address !== "string") continue;
        if (isEntryActiveDuringWindow(entry, windowStartMs, windowEndMs)) {
            if (!ineligibleMap.has(entry.address)) {
                ineligibleMap.set(entry.address, {
                    source: "cup",
                    reason: entry.reason || "Collector's Cup ineligible list",
                });
            }
        }
    }

    // 3. Active disqualifications (wallet -> reason).
    const disqualifiedMap = new Map();
    for (const entry of consoleInputs.disqualified ?? []) {
        if (!entry || typeof entry.address !== "string") continue;
        if (isCurrentlyActive(entry)) {
            disqualifiedMap.set(entry.address, entry.reason || "Disqualified by Aleatory");
        }
    }

    // 4. Active transaction exclusions (opHash or opHash:contentIndex -> reason).
    const excludedTxMap = new Map();
    for (const entry of consoleInputs.excluded ?? []) {
        if (!entry || typeof entry.opHash !== "string") continue;
        if (isCurrentlyActive(entry)) {
            const key = cupTransactionKey(entry.opHash, entry.contentIndex ?? null);
            excludedTxMap.set(key, entry.reason || "Excluded by Aleatory");
        }
    }

    // 5. Normalize and filter transactions to applied operations in the window on Genuary generators.
    const normalized = [];
    for (const raw of transactions) {
        if (!raw || typeof raw !== "object") continue;
        if (raw.status && raw.status !== "applied") continue;
        if (raw.kind !== "mint" && raw.kind !== "buy" && raw.kind !== "offer") continue;
        const ms = Date.parse(raw.timestamp);
        if (!Number.isFinite(ms) || ms < windowStartMs || ms >= windowEndMs) continue;
        if (stateLevel !== null && typeof raw.level === "number" && raw.level > stateLevel) {
            continue;
        }
        if (!generatorMap.has(raw.generator)) continue;

        const amount = toBigIntMutez(raw.amountMutez);
        const fees = toBigIntMutez(raw.feesMutez);
        const total = amount + fees;
        const contentIndex = Number.isInteger(raw.contentIndex) ? raw.contentIndex : 0;

        normalized.push({
            wallet: String(raw.wallet ?? "").trim(),
            generator: raw.generator,
            generatorName: generatorMap.get(raw.generator)?.name ?? raw.generator,
            tokenId: String(raw.tokenId ?? ""),
            kind: raw.kind,
            amountMutez: amount.toString(),
            feesMutez: fees.toString(),
            totalMutez: total.toString(),
            opHash: String(raw.opHash ?? "").trim(),
            opId: Number.isFinite(raw.opId) ? Number(raw.opId) : 0,
            contentIndex,
            timestamp: new Date(ms).toISOString(),
            level: Number.isFinite(raw.level) ? Number(raw.level) : 0,
            ...(raw.seller ? { seller: String(raw.seller).trim() } : {}),
            ...(raw.offerOpHash ? { offerOpHash: String(raw.offerOpHash).trim() } : {}),
            ...(raw.marketplace ? { marketplace: String(raw.marketplace).trim() } : {}),
        });
    }

    normalized.sort(txOrderCompare);

    // 6. Linked wallets. The field is every buyer, seller and creator in the
    //    transactions above. A direct tez transfer between two field wallets, or an
    //    active console link, links them, and links chain: wallets joined through
    //    any run of links form one group and are treated as one participant.
    const fieldWallets = new Set();
    for (const tx of normalized) {
        const gen = generatorMap.get(tx.generator);
        if (tx.wallet) fieldWallets.add(tx.wallet);
        if (tx.kind === "mint" && gen) {
            for (const creator of gen.ownWallets) fieldWallets.add(creator);
        } else if (tx.seller) {
            fieldWallets.add(tx.seller);
        }
    }

    const linkMap = new Map();
    const chainLinks = [];
    const seenChainLinkPairs = new Set();

    const sortedTransfers = [...chainTransfers]
        .filter((t) => {
            if (!t || typeof t.from !== "string" || typeof t.to !== "string") return false;
            if (t.from === t.to) return false;
            if (t.status && t.status !== "applied") return false;
            if (t.entrypoint && t.entrypoint !== "default") return false;
            const amt = toBigIntMutez(t.amountMutez);
            if (amt <= 0n) return false;
            const ms = Date.parse(t.timestamp);
            if (!Number.isFinite(ms) || ms < windowStartMs || ms >= windowEndMs) return false;
            if (stateLevel !== null && typeof t.level === "number" && t.level > stateLevel) {
                return false;
            }
            return fieldWallets.has(t.from) && fieldWallets.has(t.to);
        })
        .sort((a, b) => {
            const ta = Date.parse(a.timestamp);
            const tb = Date.parse(b.timestamp);
            if (ta !== tb) return ta - tb;
            return canonicalSortString(String(a.opHash ?? ""), String(b.opHash ?? ""));
        });

    for (const t of sortedTransfers) {
        const pairKey = canonicalWalletPairKey(t.from, t.to);
        const [walletA, walletB] = pairKey.split("|");
        if (!seenChainLinkPairs.has(pairKey)) {
            seenChainLinkPairs.add(pairKey);
            const evidence = {
                source: "chain",
                walletA,
                walletB,
                from: t.from,
                to: t.to,
                opHash: t.opHash,
                timestamp: t.timestamp,
                amountMutez: toBigIntMutez(t.amountMutez).toString(),
            };
            chainLinks.push(evidence);
            linkMap.set(pairKey, evidence);
        }
    }

    for (const entry of consoleInputs.links ?? []) {
        if (!entry || typeof entry.walletA !== "string" || typeof entry.walletB !== "string") {
            continue;
        }
        if (entry.walletA === entry.walletB) continue;
        if (!isCurrentlyActive(entry)) continue;
        const pairKey = canonicalWalletPairKey(entry.walletA, entry.walletB);
        if (!linkMap.has(pairKey)) {
            const [walletA, walletB] = pairKey.split("|");
            linkMap.set(pairKey, {
                source: "console",
                walletA,
                walletB,
                reason: entry.reason || "Linked by Aleatory",
            });
        }
    }

    // Group linked wallets (union-find over every link above).
    const groupParent = new Map();
    const findGroup = (w) => {
        let root = w;
        while (groupParent.has(root) && groupParent.get(root) !== root) root = groupParent.get(root);
        let cur = w;
        while (groupParent.has(cur) && groupParent.get(cur) !== root) {
            const next = groupParent.get(cur);
            groupParent.set(cur, root);
            cur = next;
        }
        return root;
    };
    const linkAdjacency = new Map();
    for (const pairKey of [...linkMap.keys()].sort(canonicalSortString)) {
        const [a, b] = pairKey.split("|");
        const ra = findGroup(a);
        const rb = findGroup(b);
        if (ra !== rb) {
            // Deterministic root: the smaller address.
            if (compareAddresses(ra, rb) <= 0) groupParent.set(rb, ra);
            else groupParent.set(ra, rb);
        }
        for (const [x, y] of [
            [a, b],
            [b, a],
        ]) {
            const list = linkAdjacency.get(x) ?? [];
            list.push(y);
            linkAdjacency.set(x, list);
        }
    }
    for (const list of linkAdjacency.values()) list.sort(compareAddresses);

    /** The run of links joining two wallets in one group, shortest first. */
    const linkPath = (from, to) => {
        const prev = new Map([[from, null]]);
        const queue = [from];
        while (queue.length > 0) {
            const cur = queue.shift();
            if (cur === to) break;
            for (const next of linkAdjacency.get(cur) ?? []) {
                if (!prev.has(next)) {
                    prev.set(next, cur);
                    queue.push(next);
                }
            }
        }
        if (!prev.has(to)) return [];
        const hops = [];
        for (let cur = to; prev.get(cur) !== null; cur = prev.get(cur)) {
            hops.unshift(linkMap.get(canonicalWalletPairKey(prev.get(cur), cur)));
        }
        return hops;
    };

    /** Link evidence when two wallets sit in one group, or null. */
    const linkEvidenceFor = (wallet, other) => {
        if (wallet === other || findGroup(wallet) !== findGroup(other)) return null;
        const direct = linkMap.get(canonicalWalletPairKey(wallet, other));
        if (direct) return { linkedTo: other, ...direct };
        const path = linkPath(wallet, other);
        if (path.length === 0) return null;
        return { linkedTo: other, source: "group", path };
    };

    // A juror's linked wallets are one participant with the juror, so the whole
    // group sits the Cup out. Keyed by group, with the juror who puts it there.
    const juryGroups = new Map();
    for (const [juror, { source }] of ineligibleMap) {
        const group = findGroup(juror);
        const known = juryGroups.get(group);
        if (source === "juror" && (known === undefined || compareAddresses(juror, known) < 0)) {
            juryGroups.set(group, juror);
        }
    }

    // 7. Detect sold-back pairs of the same token. A sale is a marketplace
    //    `buy` or `offer` from its seller, or a `mint`, which counts as a sale
    //    from the generator's creators. If wallet A got (generator, tokenId) from
    //    wallet B and later in the window sold the same token back to B, BOTH
    //    transactions carry `sold-back`.
    const soldBackEvidence = new Map();
    const salesByToken = new Map();
    const sellersOf = (tx) => {
        if (tx.kind === "mint") return generatorMap.get(tx.generator)?.ownWallets ?? new Set();
        return new Set(tx.seller ? [tx.seller] : []);
    };
    for (let i = 0; i < normalized.length; i++) {
        const tx = normalized[i];
        if (tx.kind === "mint") {
            if (!generatorMap.has(tx.generator) || !tx.tokenId) continue;
        } else if (!tx.seller || tx.seller === tx.wallet) {
            continue;
        }
        const tokenKey = `${tx.generator}:${tx.tokenId}`;
        const list = salesByToken.get(tokenKey) ?? [];
        list.push(i);
        salesByToken.set(tokenKey, list);
    }

    for (const indices of salesByToken.values()) {
        const unpaired = [];
        for (const idx of indices) {
            const cur = normalized[idx];
            // Find the earliest prior sale of this token in the reverse direction (cur.wallet -> cur.seller).
            const matchPos =
                cur.kind === "mint"
                    ? -1
                    : unpaired.findIndex((prevIdx) => {
                          const prev = normalized[prevIdx];
                          return sellersOf(prev).has(cur.wallet) && prev.wallet === cur.seller;
                      });
            if (matchPos !== -1) {
                const prevIdx = unpaired.splice(matchPos, 1)[0];
                const prev = normalized[prevIdx];
                soldBackEvidence.set(prevIdx, {
                    pairedOpHash: cur.opHash,
                    counterparty: cur.wallet,
                });
                soldBackEvidence.set(idx, {
                    pairedOpHash: prev.opHash,
                    counterparty: cur.seller,
                });
            } else {
                unpaired.push(idx);
            }
        }
    }

    // 8. Classify every transaction into `counted` or `excluded`.
    const counted = [];
    const excluded = [];

    for (let i = 0; i < normalized.length; i++) {
        const tx = normalized[i];
        const gen = generatorMap.get(tx.generator);

        let exclusion = null;

        if (blockedGenerators.has(tx.generator)) {
            exclusion = {
                code: "blocklisted",
                reason: "Generator on the Genuary blocklist",
                evidence: {
                    generator: tx.generator,
                    blocklistReason: blockedGenerators.get(tx.generator),
                },
            };
        } else if (tx.wallet.startsWith("KT1")) {
            exclusion = {
                code: "contract-sender",
                reason: "Sent from a contract address",
                evidence: { wallet: tx.wallet },
            };
        } else if (ineligibleMap.has(tx.wallet)) {
            const info = ineligibleMap.get(tx.wallet);
            exclusion = {
                code: "ineligible",
                reason: "Wallet not eligible for the Cup",
                evidence: { source: info.source, detail: info.reason },
            };
        } else if (juryGroups.has(findGroup(tx.wallet))) {
            exclusion = {
                code: "ineligible",
                reason: "Wallet not eligible for the Cup",
                evidence: {
                    ...linkEvidenceFor(tx.wallet, juryGroups.get(findGroup(tx.wallet))),
                    detail: "Linked to a jury member's wallet",
                },
            };
        } else if (disqualifiedMap.has(tx.wallet)) {
            const dqReason = disqualifiedMap.get(tx.wallet);
            exclusion = {
                code: "disqualified",
                reason: `Wallet disqualified: ${dqReason}`,
                evidence: { detail: dqReason },
            };
        } else {
            const exactKey = cupTransactionKey(tx.opHash, tx.contentIndex);
            const manualReason = excludedTxMap.get(exactKey) ?? excludedTxMap.get(tx.opHash);
            if (manualReason !== undefined) {
                exclusion = {
                    code: "excluded",
                    reason: `Excluded by Aleatory: ${manualReason}`,
                    evidence: { detail: manualReason },
                };
            } else if (gen && gen.ownWallets.has(tx.wallet)) {
                exclusion = {
                    code: "own-generator",
                    reason: "Piece from the collector's own generator",
                    evidence: { generator: tx.generator },
                };
            } else if (tx.seller && tx.seller === tx.wallet) {
                exclusion = {
                    code: "self",
                    reason: "Bought from the same wallet",
                    evidence: { seller: tx.seller },
                };
            } else if (soldBackEvidence.has(i)) {
                exclusion = {
                    code: "sold-back",
                    reason: "Sold back to its previous seller",
                    evidence: soldBackEvidence.get(i),
                };
            } else {
                // Check pairwise links between buyer and seller (for buy/offer)
                // or buyer and any creator/window-admin (for mint).
                let linkEvidence = null;
                if (tx.kind === "mint" && gen) {
                    const creatorsSorted = [...gen.ownWallets].sort(compareAddresses);
                    for (const creator of creatorsSorted) {
                        linkEvidence = linkEvidenceFor(tx.wallet, creator);
                        if (linkEvidence) break;
                    }
                } else if (tx.seller) {
                    linkEvidence = linkEvidenceFor(tx.wallet, tx.seller);
                }
                if (linkEvidence) {
                    exclusion = {
                        code: "linked-wallet",
                        reason: "Bought from a linked wallet",
                        evidence: linkEvidence,
                    };
                }
            }
        }

        if (exclusion) {
            excluded.push({
                ...tx,
                code: exclusion.code,
                reason: exclusion.reason,
                evidence: exclusion.evidence,
            });
        } else {
            counted.push(tx);
        }
    }

    // 9. Aggregate totals per wallet, then per participant (a group of linked
    //    wallets counts as one), and rank.
    const byWallet = new Map();
    for (const tx of counted) {
        const cur = byWallet.get(tx.wallet) ?? {
            wallet: tx.wallet,
            totalMutez: 0n,
            countedCount: 0,
            reachedAt: tx.timestamp,
            reachedOpId: tx.opId,
        };
        cur.totalMutez += BigInt(tx.totalMutez);
        cur.countedCount += 1;
        const curMs = Date.parse(cur.reachedAt);
        const txMs = Date.parse(tx.timestamp);
        if (txMs > curMs || (txMs === curMs && tx.opId > cur.reachedOpId)) {
            cur.reachedAt = tx.timestamp;
            cur.reachedOpId = tx.opId;
        }
        byWallet.set(tx.wallet, cur);
    }

    const rankRows = (a, b) => {
        if (a.totalMutez !== b.totalMutez) {
            return b.totalMutez > a.totalMutez ? 1 : -1;
        }
        const ta = Date.parse(a.reachedAt);
        const tb = Date.parse(b.reachedAt);
        if (ta !== tb) return ta - tb;
        if (a.reachedOpId !== b.reachedOpId) return a.reachedOpId - b.reachedOpId;
        return compareAddresses(a.wallet, b.wallet);
    };

    // The participant stands under its member with the highest own total, and
    // that wallet receives the prize.
    const byGroup = new Map();
    for (const row of [...byWallet.values()].sort(rankRows)) {
        const key = findGroup(row.wallet);
        const cur = byGroup.get(key);
        if (!cur) {
            byGroup.set(key, { ...row, linkedWallets: [] });
            continue;
        }
        cur.totalMutez += row.totalMutez;
        cur.countedCount += row.countedCount;
        cur.linkedWallets.push(row.wallet);
        const curMs = Date.parse(cur.reachedAt);
        const rowMs = Date.parse(row.reachedAt);
        if (rowMs > curMs || (rowMs === curMs && row.reachedOpId > cur.reachedOpId)) {
            cur.reachedAt = row.reachedAt;
            cur.reachedOpId = row.reachedOpId;
        }
    }

    const sorted = [...byGroup.values()].sort(rankRows);

    const standings = sorted.map((row, idx) => ({
        rank: idx + 1,
        wallet: row.wallet,
        totalMutez: row.totalMutez.toString(),
        countedCount: row.countedCount,
        reachedAt: row.reachedAt,
        reachedOpId: row.reachedOpId,
        ...(row.linkedWallets.length > 0
            ? { linkedWallets: [...row.linkedWallets].sort(compareAddresses) }
            : {}),
    }));

    return {
        windowStartIso: normStartIso,
        windowEndIso: normEndIso,
        stateLevel,
        inputsHash,
        standings,
        counted,
        excluded,
        chainLinks,
    };
}

/**
 * Compares a freshly computed Cup result against a published/frozen result.
 * Reports per-wallet mutez differences and metadata mismatches.
 */
export function compareCupResults(computed, published) {
    const diffs = [];
    const walletDiffs = [];
    if (!published || typeof published !== "object") {
        return {
            matches: false,
            diffs: ["Published result is missing."],
            walletDiffs: [],
        };
    }
    if (computed.windowStartIso !== published.windowStartIso) {
        diffs.push(`windowStartIso differs: ${computed.windowStartIso} vs ${published.windowStartIso}`);
    }
    if (computed.windowEndIso !== published.windowEndIso) {
        diffs.push(`windowEndIso differs: ${computed.windowEndIso} vs ${published.windowEndIso}`);
    }
    if (computed.inputsHash !== published.inputsHash) {
        diffs.push(`inputsHash differs: ${computed.inputsHash} vs ${published.inputsHash}`);
    }

    const compMap = new Map((computed.standings ?? []).map((s) => [s.wallet, s]));
    const pubMap = new Map((published.standings ?? []).map((s) => [s.wallet, s]));
    const allWallets = [...new Set([...compMap.keys(), ...pubMap.keys()])].sort((a, b) => {
        const ra = compMap.get(a)?.rank ?? pubMap.get(a)?.rank ?? Number.MAX_SAFE_INTEGER;
        const rb = compMap.get(b)?.rank ?? pubMap.get(b)?.rank ?? Number.MAX_SAFE_INTEGER;
        if (ra !== rb) return ra - rb;
        return compareAddresses(a, b);
    });

    for (const wallet of allWallets) {
        const c = compMap.get(wallet);
        const p = pubMap.get(wallet);
        const cMutez = BigInt(c?.totalMutez ?? "0");
        const pMutez = BigInt(p?.totalMutez ?? "0");
        const diffMutez = cMutez - pMutez;
        const rankMatches = (c?.rank ?? null) === (p?.rank ?? null);
        const matches = diffMutez === 0n && rankMatches;
        walletDiffs.push({
            wallet,
            matches,
            computedRank: c?.rank ?? null,
            publishedRank: p?.rank ?? null,
            computedMutez: cMutez.toString(),
            publishedMutez: pMutez.toString(),
            diffMutez: diffMutez.toString(),
        });
        if (!matches) {
            diffs.push(
                `${wallet}: computed ${cMutez.toString()} mutez (rank ${c?.rank ?? "-"}) vs published ${pMutez.toString()} mutez (rank ${p?.rank ?? "-"}), diff ${diffMutez.toString()} mutez`,
            );
        }
    }

    return {
        matches: diffs.length === 0,
        diffs,
        walletDiffs,
    };
}

/**
 * Returns the active Cup winner from a frozen result, skipping wallets that
 * forfeited the prize.
 */
export function activeCupWinner(frozenResult) {
    if (!frozenResult || !Array.isArray(frozenResult.standings)) return null;
    const forfeited = new Set(
        (frozenResult.forfeits ?? []).map((f) => f.wallet).filter((w) => typeof w === "string"),
    );
    return frozenResult.standings.find((row) => !forfeited.has(row.wallet)) ?? null;
}

/**
 * Computes the Collector's Cup announcement date ISO for a given window start
 * (February 8, 2027 in production; shifted by the same delta during rehearsal).
 */
export function cupAnnounceDateIso(windowStartIso = GENUARY_START_ISO) {
    const startMs = Date.parse(normalizeWindowStartIso(windowStartIso));
    const baseStartMs = Date.parse(GENUARY_START_ISO);
    const baseAnnounceMs = Date.parse(CUP_ANNOUNCE_DATE_ISO);
    return new Date(baseAnnounceMs + (startMs - baseStartMs)).toISOString();
}
