import type {
    AuditLogEntry,
    EffectiveBlocklistEntry,
    EffectiveIneligibleEntry,
    GenuaryAwardId,
    GenuaryAwardSchedule,
    GenuaryRehearsalInfo,
    StoredBallot,
    StoredBlocklistEntry,
    StoredDayFreeEntries,
    StoredForfeit,
    StoredIneligibleEntry,
    StoredJurorEntry,
    StoredPayout,
    StoredPick,
    StoredPrompt,
} from "@/lib/genuary-store";
import type { AdminGenuaryEntry } from "@/lib/genuary-chain";
import type { AwardPayoutReadiness } from "@/lib/genuary-rules";
import type {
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

export interface GenuaryConsoleState {
    readonly session: {
        readonly address: string;
        readonly role: "admin" | "juror";
        readonly exp: number;
    };
    readonly nowIso: string;
    readonly windowStartIso: string;
    readonly rehearsal?: GenuaryRehearsalInfo;
    readonly payoutWallet?: string;
    readonly payoutWalletError?: string | null;
    readonly pendingGrandCarryoverTez?: number;
    readonly todayDay: number | null;
    readonly nextAction?: string;
    readonly awards: AwardWithStatus[];
    readonly entries: AdminGenuaryEntry[];
    readonly myBallots?: Partial<Record<GenuaryAwardId, StoredBallot>>;
    readonly prompts?: Record<number, StoredPrompt>;
    readonly promptsPublishedAt?: string | null;
    readonly freeEntries?: Record<number, StoredDayFreeEntries>;
    readonly results?: Record<number, FrozenDrawResult>;
    readonly forfeits?: Record<number, StoredForfeit>;
    readonly drawComparisons?: Record<number, DrawComparison>;
    readonly ballots?: Partial<Record<GenuaryAwardId, Record<string, StoredBallot>>>;
    readonly ballotVerifications?: Partial<Record<GenuaryAwardId, Record<string, boolean>>>;
    readonly tallies?: Partial<Record<GenuaryAwardId, JuryTallyResult>>;
    readonly picks?: Partial<Record<GenuaryAwardId, StoredPick>>;
    readonly payouts?: Partial<Record<GenuaryAwardId, StoredPayout>>;
    readonly payoutReadiness?: Partial<Record<GenuaryAwardId, AwardPayoutReadiness>>;
    readonly plannedPayouts?: Partial<Record<GenuaryAwardId, PayoutTransfer[]>>;
    readonly blocklist?: Record<string, StoredBlocklistEntry>;
    readonly effectiveBlocklist?: EffectiveBlocklistEntry[];
    readonly ineligible?: Record<string, StoredIneligibleEntry>;
    readonly effectiveIneligible?: EffectiveIneligibleEntry[];
    readonly jurors?: string[];
    readonly jurorEntries?: Record<string, StoredJurorEntry>;
    readonly audit?: AuditLogEntry[];
}
