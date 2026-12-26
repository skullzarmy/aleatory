import type { JuryTallyResult } from "@/lib/genuary-draw-core.mjs";
import { pickedGenerators } from "@/lib/genuary-jury-core";
import type { StoredBallot, StoredPick } from "@/lib/genuary-store";

const PLACES = ["1st", "2nd", "3rd"] as const;

/** Whether a juror's vote is in the count, and what keeps it out where it is not. */
export type VoteStatus = "counted" | "missing" | "unverified";

export interface TallyJuror {
    readonly address: string;
    readonly name: string;
    readonly status: VoteStatus;
}

/** Where one juror placed a piece. Null where they left it out of their three. */
export type TallyCell = (typeof PLACES)[number] | null;

export type Standing = "winner" | "leading" | "tied" | null;

export interface TallyLine {
    readonly address: string;
    readonly name: string;
    /** One for each juror, in the jurors' order. */
    readonly cells: readonly TallyCell[];
    /** "7 points". */
    readonly total: string;
    readonly standing: Standing;
    /** True where 1st picks put it ahead of a piece with the same points. */
    readonly moreFirsts: boolean;
}

export interface TallyView {
    readonly jurors: readonly TallyJuror[];
    /** Names of people whose ballot is on file and whose seat is gone. */
    readonly offJury: readonly string[];
    readonly scored: readonly TallyLine[];
    readonly unscored: readonly TallyLine[];
}

/** "5 points". */
export function pointsLabel(points: number): string {
    return `${points} ${points === 1 ? "point" : "points"}`;
}

/** The count laid out as each juror's picks, beside the points they add up to. */
export function tallyView({
    tally,
    ballots,
    verified,
    seated,
    nameOf,
    pieceName,
    votingClosed,
    published,
}: {
    tally: JuryTallyResult;
    ballots: Readonly<Record<string, StoredBallot>>;
    verified: Readonly<Record<string, boolean>>;
    seated: readonly string[];
    nameOf: (juror: string) => string;
    pieceName: (address: string) => string | undefined;
    votingClosed: boolean;
    published?: StoredPick;
}): TallyView {
    const jurors = seated.map((address): TallyJuror => {
        const status = !ballots[address] ? "missing" : verified[address] ? "counted" : "unverified";
        return { address, name: nameOf(address), status };
    });
    const { rows, tied, tiedEntries } = tally;
    const winners = pickedGenerators(published);

    const lines = rows.map((r, i): TallyLine => {
        const top = i === 0 && r.points > 0;
        const standing: Standing = published
            ? winners.includes(r.address)
                ? "winner"
                : null
            : tied
              ? tiedEntries.includes(r.address)
                  ? "tied"
                  : null
              : top
                ? votingClosed
                    ? "winner"
                    : "leading"
                : null;
        return {
            address: r.address,
            name: pieceName(r.address) ?? r.name,
            cells: jurors.map(({ address, status }): TallyCell => {
                if (status !== "counted") return null;
                return PLACES[ballots[address].ranking.indexOf(r.address)] ?? null;
            }),
            total: pointsLabel(r.points),
            standing,
            moreFirsts: top && !tied && !!standing && rows[1]?.points === r.points,
        };
    });

    return {
        jurors,
        offJury: Object.keys(ballots)
            .filter((juror) => !seated.includes(juror))
            .map(nameOf),
        scored: lines.filter((_, i) => rows[i].points > 0),
        unscored: lines.filter((_, i) => rows[i].points <= 0),
    };
}
