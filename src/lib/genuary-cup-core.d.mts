export declare const CUP_PRIZE_TEZ: number;
export declare const CUP_PRIZE_MUTEZ: number;
export declare const CUP_ANNOUNCE_DATE_ISO: string;

export type CupExclusionCode =
    | "own-generator"
    | "self"
    | "linked-wallet"
    | "sold-back"
    | "blocklisted"
    | "ineligible"
    | "disqualified"
    | "excluded"
    | "contract-sender";

export declare const CUP_EXCLUSION_CODES: readonly CupExclusionCode[];

export type CupTransactionKind = "mint" | "buy" | "offer";

export interface CupDatedPeriod {
    readonly addedAt: string;
    readonly removedAt?: string | null;
}

export interface CupBlocklistInput {
    readonly address: string;
    readonly reason?: string;
    readonly addedAt?: string | null;
    readonly removedAt?: string | null;
    readonly source?: "code" | "console";
}

export interface CupIneligibleInput {
    readonly address: string;
    readonly reason?: string;
    readonly source?: "console" | "juror" | "cup";
    readonly addedAt?: string | null;
    readonly removedAt?: string | null;
    readonly periods?: readonly CupDatedPeriod[];
}

export interface CupLinkInput {
    readonly walletA: string;
    readonly walletB: string;
    readonly reason?: string;
    readonly addedAt?: string | null;
    readonly removedAt?: string | null;
}

export interface CupDisqualificationInput {
    readonly address: string;
    readonly reason?: string;
    readonly addedAt?: string | null;
    readonly removedAt?: string | null;
}

export interface CupExclusionInput {
    readonly opHash: string;
    readonly contentIndex?: number | null;
    readonly reason?: string;
    readonly addedAt?: string | null;
    readonly removedAt?: string | null;
}

export interface CupConsoleInputs {
    readonly blocklist?: readonly CupBlocklistInput[];
    readonly genuaryIneligible?: readonly CupIneligibleInput[];
    readonly cupIneligible?: readonly CupIneligibleInput[];
    readonly links?: readonly CupLinkInput[];
    readonly disqualified?: readonly CupDisqualificationInput[];
    readonly excluded?: readonly CupExclusionInput[];
}

export interface CupGeneratorInput {
    readonly address: string;
    readonly name?: string;
    readonly creators: readonly string[];
    readonly windowAdmins?: readonly string[];
    readonly blocklisted?: boolean;
}

export interface CupRawTransaction {
    readonly wallet: string;
    readonly generator: string;
    readonly tokenId: string | number;
    readonly kind: CupTransactionKind;
    readonly amountMutez: string | number | bigint;
    readonly feesMutez: string | number | bigint;
    readonly opHash: string;
    readonly opId: number;
    readonly contentIndex?: number;
    readonly timestamp: string;
    readonly level: number;
    readonly status?: string;
    readonly seller?: string;
    readonly offerOpHash?: string;
    readonly marketplace?: string;
}

export interface CupChainTransfer {
    readonly from: string;
    readonly to: string;
    readonly amountMutez: string | number | bigint;
    readonly opHash: string;
    readonly timestamp: string;
    readonly level?: number;
    readonly status?: string;
    readonly entrypoint?: string | null;
}

export interface CupChainLink {
    readonly source: "chain";
    readonly walletA: string;
    readonly walletB: string;
    readonly from: string;
    readonly to: string;
    readonly opHash: string;
    readonly timestamp: string;
    readonly amountMutez: string;
}

export interface CupTransactionRow {
    readonly wallet: string;
    readonly generator: string;
    readonly generatorName: string;
    readonly tokenId: string;
    readonly kind: CupTransactionKind;
    readonly amountMutez: string;
    readonly feesMutez: string;
    readonly totalMutez: string;
    readonly opHash: string;
    readonly opId: number;
    readonly contentIndex: number;
    readonly timestamp: string;
    readonly level: number;
    readonly seller?: string;
    readonly offerOpHash?: string;
    readonly marketplace?: string;
}

export interface CupExcludedRow extends CupTransactionRow {
    readonly code: CupExclusionCode;
    readonly reason: string;
    readonly evidence: Record<string, unknown>;
}

export interface CupStandingRow {
    readonly rank: number;
    readonly wallet: string;
    readonly totalMutez: string;
    readonly countedCount: number;
    readonly reachedAt: string;
    readonly reachedOpId: number;
    /** Other wallets linked to this one, counted with it as one participant. */
    readonly linkedWallets?: readonly string[];
}

export interface CupCountResult {
    readonly windowStartIso: string;
    readonly windowEndIso: string;
    readonly stateLevel: number | null;
    readonly inputsHash: string;
    readonly standings: CupStandingRow[];
    readonly counted: CupTransactionRow[];
    readonly excluded: CupExcludedRow[];
    readonly chainLinks: CupChainLink[];
}

export interface CupForfeitRecord {
    readonly wallet: string;
    readonly reason: string;
    readonly forfeitedAt: string;
    readonly actor?: string;
}

export interface CupFinalResult extends CupCountResult {
    readonly finalized: true;
    readonly finalizedAt: string;
    readonly finalizedBy?: string;
    readonly forfeits?: readonly CupForfeitRecord[];
    readonly payoutWallet?: string | null;
    /** The console inputs the Final Count used, frozen with it so the public script reproduces it later. */
    readonly inputs?: CupConsoleInputs;
}

export interface CupWalletComparison {
    readonly wallet: string;
    readonly matches: boolean;
    readonly computedRank: number | null;
    readonly publishedRank: number | null;
    readonly computedMutez: string;
    readonly publishedMutez: string;
    readonly diffMutez: string;
}

export interface CupComparisonResult {
    readonly matches: boolean;
    readonly diffs: string[];
    readonly walletDiffs: CupWalletComparison[];
}

export declare function canonicalWalletPairKey(a: string, b: string): string;
export declare function cupTransactionKey(opHash: string, contentIndex?: number | null): string;
export declare function isEntryActiveDuringWindow(
    entry: {
        readonly addedAt?: string | null;
        readonly removedAt?: string | null;
        readonly periods?: readonly CupDatedPeriod[];
    },
    windowStartMs: number,
    windowEndMs: number,
): boolean;
export declare function canonicalCupInputsPayload(
    consoleInputs?: CupConsoleInputs,
): Record<string, unknown>;
export declare function computeCupInputsHash(consoleInputs?: CupConsoleInputs): string;
export declare function computeCollectorsCup(input: {
    readonly windowStartIso?: string;
    readonly stateLevel?: number | null;
    readonly generators: readonly CupGeneratorInput[];
    readonly transactions: readonly CupRawTransaction[];
    readonly chainTransfers?: readonly CupChainTransfer[];
    readonly consoleInputs?: CupConsoleInputs;
}): CupCountResult;
export declare function compareCupResults(
    computed: CupCountResult,
    published: CupCountResult | CupFinalResult | null | undefined,
): CupComparisonResult;
export declare function activeCupWinner(
    frozenResult: {
        readonly standings?: readonly CupStandingRow[];
        readonly forfeits?: readonly CupForfeitRecord[];
    } | null,
): CupStandingRow | null;
export declare function cupAnnounceDateIso(windowStartIso?: string): string;
