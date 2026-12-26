/** What a juror's ballot page and the server both know about its data. Free of server code. */
import type { GenuaryAwardId, GenuaryAwardSchedule } from "./genuary";
import type { TheaterEntry } from "./genuary-theater";

/** A juror's own signed vote. */
export interface CastBallot {
    readonly ranking: readonly string[];
    readonly conflicts: readonly string[];
    readonly signedAt: string;
}

/** A piece on the ballot, with what it can be searched and sorted by. */
export interface JuryPiece extends TheaterEntry {
    /** Its artists' wallets, in credit order. */
    readonly wallets: readonly string[];
    readonly publishedIso: string;
}

/** Everything one juror's ballot page shows, and nothing of anybody else's. */
export interface JuryDesk {
    readonly juror: string;
    readonly nowIso: string;
    readonly awards: readonly GenuaryAwardSchedule[];
    /** Every eligible piece of the month so far, by day. */
    readonly pieces: readonly JuryPiece[];
    /** The label of the week each published weekly winner won, by generator. */
    readonly weekWon: Readonly<Record<string, string>>;
    /** What this juror has starred. */
    readonly saves: readonly string[];
    readonly ballots: Partial<Record<GenuaryAwardId, CastBallot>>;
}

/** What a jury wallet is asked on /genuary. Null for every other wallet. */
export type JuryCall = "vote" | "watch" | null;

export type AwardPhase = "before" | "open" | "closed";

export function awardPhase(
    award: Pick<GenuaryAwardSchedule, "votingStartIso" | "votingEndIso">,
    nowMs: number,
): AwardPhase {
    if (nowMs < Date.parse(award.votingStartIso)) return "before";
    return nowMs < Date.parse(award.votingEndIso) ? "open" : "closed";
}

/** The award a juror most likely came for: the open vote, or the next one to open. */
export function currentAward(
    awards: readonly GenuaryAwardSchedule[],
    nowMs: number,
): GenuaryAwardSchedule {
    return (
        awards.find((a) => awardPhase(a, nowMs) === "open") ??
        awards.find((a) => awardPhase(a, nowMs) === "before") ??
        awards[awards.length - 1]
    );
}

/** "2 days 4 hours", down to the minute on the last day. */
export function timeLeft(ms: number): string {
    const minutes = Math.max(1, Math.ceil(ms / 60_000));
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const rest = minutes % 60;
    const say = (n: number, unit: string) => (n > 0 ? `${n} ${unit}${n === 1 ? "" : "s"}` : "");
    const parts =
        days > 0
            ? [say(days, "day"), say(hours, "hour")]
            : [say(hours, "hour"), say(rest, "minute")];
    return parts.filter(Boolean).join(" ");
}
