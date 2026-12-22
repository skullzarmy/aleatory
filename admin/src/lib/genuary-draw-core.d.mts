export declare const GENUARY_YEAR: 2027;
export declare const GENUARY_DAYS: 31;
export declare const GENUARY_TAG: "genuary27";
export declare const GENUARY_ENTRY_TAGS: readonly ["genuary27", "genuary2027"];
export declare const GENUARY_MAX_WINS: 2;
export declare const GENUARY_DAILY_PRIZE_TEZ: 31;
export declare const GENUARY_WEEKLY_PRIZE_TEZ: 250;
export declare const GENUARY_GRAND_PRIZE_TEZ: 1000;
export declare const MUTEZ_PER_TEZ: 1000000;
export declare const GENUARY_START_ISO: string;
export declare const GENUARY_END_ISO: string;

export interface DrawSeedBlock {
    readonly level: number;
    readonly hash: string;
    readonly timestamp: string;
}

export interface PublishedEntryInput {
    readonly address: string;
    readonly name?: string;
    readonly sealedAt: string | null | undefined;
    readonly tagsAtCutoff: unknown;
    readonly creators: readonly string[];
}

export interface FreeEntryInput {
    readonly address: string;
    readonly workUrl?: string;
    readonly receivedAt?: string;
}

export interface DrawEntrant {
    readonly address: string;
    readonly source: "Published" | "Free entry";
    readonly generators: string[];
}

export interface DrawExclusion {
    readonly kind: "generator" | "wallet";
    readonly address: string;
    readonly reason: "Blocklisted" | "Ineligible" | "max-wins";
}

export interface DrawMatchingEntry {
    readonly address: string;
    readonly name?: string;
    readonly sealedAt: string;
    readonly tags: string[];
    readonly creators: string[];
}

export type DrawRolloverTarget =
    | { readonly kind: "day"; readonly day: number; readonly amountTez: number }
    | { readonly kind: "grand"; readonly amountTez: number };

export type ForfeitCategory = "unclaimed" | "ineligible";

export interface DrawForfeitDestination {
    readonly kind: "day" | "grand";
    readonly day?: number;
}

export interface DrawForfeitRecord {
    readonly day: number;
    readonly originalWinner: string;
    readonly amountTez: number;
    readonly category: ForfeitCategory;
    readonly reason: string;
    readonly forfeitedAt: string;
    readonly destination:
        | { readonly kind: "day"; readonly day: number }
        | { readonly kind: "grand" };
}

export interface FrozenDrawResultBase {
    readonly day: number;
    readonly cutoff?: string;
    readonly closedAt?: string | null;
    readonly recordedAt?: string;
    readonly factories?: string[];
    readonly matchingEntries?: DrawMatchingEntry[];
    readonly entrants?: DrawEntrant[];
    readonly exclusions?: DrawExclusion[];
    readonly eligible?: string[];
    readonly winnerSource?: "Published" | "Free entry" | null;
    readonly winnerGenerator?: string | null;
    readonly prizeTez?: number;
    readonly rolloverInTez?: number;
    readonly freeEntriesHash?: string;
    readonly appliedBlocklist?: string[];
    readonly appliedIneligible?: string[];
    readonly note?: string;
    readonly forfeit?: Omit<DrawForfeitRecord, "day">;
}

export type FrozenDrawResult =
    | (FrozenDrawResultBase & {
          readonly winner: string;
          readonly rolledTo?: null;
      })
    | (FrozenDrawResultBase & {
          readonly winner: null;
          readonly rolledTo: DrawRolloverTarget;
      });

export interface JuryBallotInput {
    readonly juror?: string;
    readonly ranking: readonly string[];
    readonly conflicts: readonly string[];
}

export interface JuryEntryInput {
    readonly address: string;
    readonly name?: string;
    readonly creators?: readonly string[];
}

export interface JuryTallyRow {
    readonly address: string;
    readonly name: string;
    readonly creators: readonly string[];
    readonly rawPoints: number;
    readonly scaledPoints: number;
    readonly firstPlaceVotes: number;
    readonly conflictCount: number;
    readonly nonConflictedJurors: number;
}

export interface JuryTallyResult {
    readonly totalJurors: number;
    readonly rows: JuryTallyRow[];
    readonly tied: boolean;
    readonly tiedEntries: string[];
}

export interface PayoutTransfer {
    readonly recipient: string;
    readonly amountMutez: number;
    readonly amountTez: number;
    readonly reason: string;
    readonly kind: "daily" | "weekly" | "grand" | "cup";
    readonly day?: number;
    readonly generator?: string;
}

export declare function isTezosWalletAddress(value: unknown): boolean;
export declare function compareAddresses(a: string, b: string): number;
export declare function computeFreeEntriesHash(
    freeEntries?: readonly (FreeEntryInput | string)[],
): string;
export declare function filterActiveEntriesAt(
    entries?: readonly (
        | string
        | {
              readonly address: string;
              readonly addedAt?: string | null;
              readonly removedAt?: string | null;
          }
    )[],
    atIso?: string | null,
): string[];
export declare function stateLevelForCutoff(cutoffLevel: number): number;
export declare function compareDrawResults(
    computed: FrozenDrawResult | null | undefined,
    published: FrozenDrawResult | null | undefined,
): { matches: boolean; diffs: string[] };
export declare function normalizeWindowStartIso(windowStartIso?: string): string;
export declare function eventWindowEndIso(windowStartIso?: string): string;
export declare function dayCutoffIso(day: number, windowStartIso?: string): string;
export declare function genuaryEntryDayCore(
    sealedAtIso: string | null | undefined,
    windowStartIso?: string,
): number | null;
export declare function cleanTagsCore(raw: unknown): string[];
export declare function isGenuaryEntryTagCore(tag: unknown): boolean;
export declare function hasGenuaryTagCore(rawTags: unknown): boolean;
export declare function computeDigestAndIndex(
    seed: string,
    day: number,
    count: number,
): { digest: string; index: number | null };

export declare function buildDayEntrants(input: {
    day: number;
    publishedEntries?: readonly PublishedEntryInput[];
    freeEntries?: readonly (FreeEntryInput | string)[];
    blockedAddresses?: ReadonlySet<string> | readonly string[];
    windowStartIso?: string;
}): {
    entrants: DrawEntrant[];
    exclusions: DrawExclusion[];
    matchingEntries: DrawMatchingEntry[];
};

export declare function summarizePriorResults(
    priorResults: readonly FrozenDrawResult[],
    upToDay: number,
    forfeits?: readonly DrawForfeitRecord[],
    closedAt?: string | null,
): { winsByWallet: Map<string, number>; rolloverInTez: number };

export declare function computeDayDraw(input: {
    day: number;
    seedBlock: DrawSeedBlock;
    factories?: readonly string[];
    publishedEntries?: readonly PublishedEntryInput[];
    freeEntries?: readonly (FreeEntryInput | string)[];
    blockedAddresses?: ReadonlySet<string> | readonly string[];
    ineligibleAddresses?: ReadonlySet<string> | readonly string[];
    priorResults?: readonly FrozenDrawResult[];
    forfeits?: readonly DrawForfeitRecord[];
    closedAt?: string | null;
    windowStartIso?: string;
}): FrozenDrawResult;

export declare function computeJuryTally(input: {
    ballots?: readonly JuryBallotInput[];
    entries?: readonly JuryEntryInput[];
    ineligibleAddresses?: ReadonlySet<string> | readonly string[];
}): JuryTallyResult;

export declare function splitMutezEqually(
    totalMutez: number,
    recipients: readonly string[],
): { recipient: string; amountMutez: number }[];

export declare function computeGrandRolloverTez(
    resultsByDay?: Readonly<Record<string | number, FrozenDrawResult | undefined>>,
    forfeits?: readonly DrawForfeitRecord[],
): number;

export declare function computeAwardPayoutTransfers(input: {
    award: string;
    startDay: number;
    endDay: number;
    prizeTez: number;
    resultsByDay?: Readonly<Record<string | number, FrozenDrawResult | undefined>>;
    pick?: {
        readonly generator: string;
        readonly wallet: string;
        readonly declined?: boolean;
        readonly splitWinners?: readonly { readonly generator: string; readonly wallet: string }[];
    } | null;
    creatorsByGenerator?: Readonly<Record<string, readonly string[] | undefined>>;
    forfeits?: readonly DrawForfeitRecord[];
    carryoverInTez?: number;
}): PayoutTransfer[];
