import type {
    AuditLogEntry,
    EffectiveBlocklistEntry,
    EffectiveIneligibleEntry,
    GenuaryAwardId,
    GenuaryAwardSchedule,
    GenuaryPayoutKey,
    GenuaryRehearsalInfo,
    StoredBallot,
    StoredBlocklistEntry,
    StoredCupDisqualification,
    StoredCupExclusion,
    StoredCupFinalResult,
    StoredCupLink,
    StoredDayFreeEntries,
    StoredForfeit,
    StoredIneligibleEntry,
    StoredJurorEntry,
    StoredPayout,
    StoredPick,
    StoredPrompt,
} from "@/lib/genuary-store";
import type { AdminGenuaryEntry } from "@/lib/genuary-chain";
import type { AwardPayoutReadiness, CupPayoutReadiness } from "@/lib/genuary-rules";
import type { CupCountResult } from "@/lib/genuary-cup-core.mjs";
import type {
    DrawSeedBlock,
    FrozenDrawResult,
    JuryTallyResult,
    PayoutTransfer,
} from "@/lib/genuary-draw-core.mjs";

export interface AwardWithStatus extends GenuaryAwardSchedule {
    readonly votingOpen: boolean;
    readonly votingClosed: boolean;
}

export interface DrawComparison {
    readonly frozen: FrozenDrawResult;
    readonly live: FrozenDrawResult | null;
    readonly matches: boolean;
    readonly diffs: string[];
}

export interface CupConsoleState {
    readonly live: CupCountResult | null;
    readonly finalResult: StoredCupFinalResult | null;
    readonly finality:
        | { readonly settled: true; readonly seedBlock: DrawSeedBlock; readonly headLevel: number }
        | { readonly settled: false; readonly reason: string };
    readonly ineligible: Record<string, StoredIneligibleEntry>;
    readonly links: Record<string, StoredCupLink>;
    readonly disqualified: Record<string, StoredCupDisqualification>;
    readonly excluded: Record<string, StoredCupExclusion>;
    readonly payoutReadiness: CupPayoutReadiness;
}

export interface GenuaryConsoleState {
    readonly session: {
        readonly address: string;
        readonly role: "admin";
        readonly exp: number;
    };
    readonly nowIso: string;
    readonly windowStartIso: string;
    readonly rehearsal?: GenuaryRehearsalInfo;
    readonly payoutWallet?: string;
    readonly payoutWalletError?: string | null;
    readonly cupPayoutWallet?: string;
    readonly cupPayoutWalletError?: string | null;
    readonly pendingGrandCarryoverTez?: number;
    readonly todayDay: number | null;
    readonly nextAction?: string;
    readonly awards: AwardWithStatus[];
    readonly entries: AdminGenuaryEntry[];
    readonly prompts?: Record<number, StoredPrompt>;
    readonly themesPublished?: boolean;
    readonly freeEntries?: Record<number, StoredDayFreeEntries>;
    readonly results?: Record<number, FrozenDrawResult>;
    readonly forfeits?: Record<number, StoredForfeit>;
    readonly drawComparisons?: Record<number, DrawComparison>;
    readonly ballots?: Partial<Record<GenuaryAwardId, Record<string, StoredBallot>>>;
    /** Who has voted, for every award. What they said is in `ballots`, once it is not sealed. */
    readonly voted?: Partial<Record<GenuaryAwardId, string[]>>;
    /** Awards whose votes wait for the console's own juror, or for voting to close. */
    readonly sealed?: GenuaryAwardId[];
    readonly ballotVerifications?: Partial<Record<GenuaryAwardId, Record<string, boolean>>>;
    readonly tallies?: Partial<Record<GenuaryAwardId, JuryTallyResult>>;
    readonly picks?: Partial<Record<GenuaryAwardId, StoredPick>>;
    readonly payouts?: Partial<Record<GenuaryPayoutKey, StoredPayout>>;
    readonly payoutReadiness?: Partial<Record<GenuaryAwardId, AwardPayoutReadiness>>;
    readonly plannedPayouts?: Partial<Record<GenuaryPayoutKey, PayoutTransfer[]>>;
    readonly cup?: CupConsoleState;
    readonly blocklist?: Record<string, StoredBlocklistEntry>;
    readonly effectiveBlocklist?: EffectiveBlocklistEntry[];
    readonly ineligible?: Record<string, StoredIneligibleEntry>;
    readonly effectiveIneligible?: EffectiveIneligibleEntry[];
    readonly jurors?: string[];
    readonly jurorEntries?: Record<string, StoredJurorEntry>;
    readonly audit?: AuditLogEntry[];
}
