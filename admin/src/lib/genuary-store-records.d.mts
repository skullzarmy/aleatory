import type { DrawForfeitRecord, FrozenDrawResult, PayoutTransfer } from "./genuary-draw-core.mjs";

export type GenuaryAwardId = "week-1" | "week-2" | "week-3" | "week-4" | "grand";
export type GenuaryPayoutKey = GenuaryAwardId | "cup";

export declare const GENUARY_AWARD_IDS: readonly GenuaryAwardId[];
export declare const GENUARY_PAYOUT_KEYS: readonly GenuaryPayoutKey[];

export interface GenuaryStoreScope {
    readonly network: string;
    readonly context: string;
}

export declare function genuaryStoreScope(env?: {
    readonly network?: string | null;
    readonly deployContext?: string | null;
    readonly reviewId?: string | null;
}): GenuaryStoreScope;

export declare function genuaryStorePrefixFor(scope: GenuaryStoreScope): string;

export interface GenuaryStoreKeys {
    readonly freeEntries: string;
    readonly results: string;
    readonly forfeits: string;
    readonly legacyBallots: string;
    readonly ballotsPrefix: string;
    readonly saves: string;
    readonly picks: string;
    readonly payouts: string;
    readonly blocklist: string;
    readonly ineligible: string;
    readonly jurors: string;
    readonly audit: string;
    readonly cupIneligible: string;
    readonly cupLinks: string;
    readonly cupDisqualified: string;
    readonly cupExcluded: string;
    readonly cupResult: string;
}

export declare function createGenuaryStoreKeys(getPrefix: () => string): GenuaryStoreKeys;

export interface StoredFreeEntry {
    readonly address: string;
    readonly workUrl: string;
    readonly receivedAt: string;
}

export interface StoredDayFreeEntries {
    readonly entries: StoredFreeEntry[];
    readonly closedAt?: string;
}

export interface StoredBallot {
    readonly ranking: string[];
    readonly conflicts: string[];
    readonly signature: string;
    readonly publicKey?: string;
    readonly ballotJson?: string;
    readonly signedMessage?: string;
    readonly signedAt: string;
}

export interface StoredPick {
    readonly generator: string;
    readonly wallet: string;
    readonly creators?: string[];
    readonly announcement: string;
    readonly publishedAt: string;
    readonly declined?: boolean;
    readonly splitWinners?: { readonly generator: string; readonly wallet: string }[];
}

export type PayoutStatus = "awaiting-signature" | "confirming" | "paid" | "needs-review" | "cancelled";

export interface StoredCancelledPayout {
    readonly transfers: PayoutTransfer[];
    readonly payoutWallet?: string;
    readonly preparedBy?: string;
    readonly preparedAt?: string;
    readonly cancelledAt: string;
    readonly cancelledBy?: string;
    readonly cancelledReason: string;
}

export interface StoredPayout {
    readonly status?: PayoutStatus;
    readonly transfers: PayoutTransfer[];
    readonly payoutWallet?: string;
    readonly externalSigning?: boolean;
    readonly includesGrandCarryoverTez?: number;
    readonly preparedBy?: string;
    readonly preparedAt?: string;
    readonly expiresAt?: string;
    readonly opHash?: string;
    readonly sender?: string;
    readonly paidAt?: string;
    readonly confirmedAt?: string;
    readonly mismatchDetails?: string[];
    readonly resolvedReason?: string;
    readonly resolvedAt?: string;
    readonly cancelledAt?: string;
    readonly cancelledBy?: string;
    readonly cancelledReason?: string;
    readonly history?: readonly StoredCancelledPayout[];
}

export declare function parseDayFreeEntries(v: unknown): StoredDayFreeEntries;
export declare function parseDrawResult(v: unknown): FrozenDrawResult | null;
export declare function parseBallot(b: unknown): StoredBallot | null;
export declare function parseSaves(v: unknown): string[];
export declare function parseForfeit(day: number, v: unknown): DrawForfeitRecord | null;
export declare function isGenuaryAwardId(v: unknown): v is GenuaryAwardId;
export declare function isGenuaryPayoutKey(v: unknown): v is GenuaryPayoutKey;
export declare function parsePick(p: unknown): StoredPick | null;
export declare function parsePayout(p: unknown): StoredPayout | null;
