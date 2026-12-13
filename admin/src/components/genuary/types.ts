import type {
    AuditLogEntry,
    GenuaryAwardId,
    GenuaryAwardSchedule,
    StoredBallot,
    StoredBlocklistEntry,
    StoredDayFreeEntries,
    StoredPayout,
    StoredPick,
    StoredPrompt,
} from "@/lib/genuary-store";
import type { AdminGenuaryEntry } from "@/lib/genuary-chain";
import type {
    FrozenDrawResult,
    JuryTallyResult,
    PayoutTransfer,
} from "@/lib/genuary-draw-core.mjs";

export interface AwardWithStatus extends GenuaryAwardSchedule {
    readonly votingOpen: boolean;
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
    readonly todayDay: number | null;
    readonly nextAction?: string;
    readonly awards: AwardWithStatus[];
    readonly entries: AdminGenuaryEntry[];
    readonly myBallots?: Partial<Record<GenuaryAwardId, StoredBallot>>;
    readonly prompts?: Record<number, StoredPrompt>;
    readonly freeEntries?: Record<number, StoredDayFreeEntries>;
    readonly results?: Record<number, FrozenDrawResult>;
    readonly drawComparisons?: Record<number, DrawComparison>;
    readonly ballots?: Partial<Record<GenuaryAwardId, Record<string, StoredBallot>>>;
    readonly tallies?: Partial<Record<GenuaryAwardId, JuryTallyResult>>;
    readonly picks?: Partial<Record<GenuaryAwardId, StoredPick>>;
    readonly payouts?: Partial<Record<GenuaryAwardId, StoredPayout>>;
    readonly plannedPayouts?: Partial<Record<GenuaryAwardId, PayoutTransfer[]>>;
    readonly blocklist?: Record<string, StoredBlocklistEntry>;
    readonly jurors?: string[];
    readonly audit?: AuditLogEntry[];
}
